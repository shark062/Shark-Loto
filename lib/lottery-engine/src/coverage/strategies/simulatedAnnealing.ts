import { getLotteryRule } from "../../rules";
import { combinations, countHits } from "../metrics";
import { verifyGuarantee } from "../guarantee/verifier";
import { MODALITY_DIRECTIVES, getTicketCost } from "../directives";
import { pickGroup, runGreedy, seededRandom } from "./greedy";
import type { CoverageRequest, PortfolioResult, CoverageTicket } from "../types";

function sample<T>(values: T[], size: number, random: () => number): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, size);
}

function sampleDraws(group: number[], drawSize: number, size: number, random: () => number): number[][] {
  const draws: number[][] = [];
  const seen = new Set<string>();
  let attempts = 0;
  while (draws.length < size && attempts < size * 30) {
    attempts++;
    const draw = sample(group, drawSize, random).sort((a, b) => a - b);
    const key = draw.join(",");
    if (!seen.has(key)) { seen.add(key); draws.push(draw); }
  }
  return draws;
}

function toMask(numbers: number[], startNumber: number): number {
  let mask = 0;
  for (const number of numbers) mask |= 1 << (number - startNumber);
  return mask >>> 0;
}

function popcount(value: number): number {
  let x = value >>> 0;
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function scorePortfolio(drawMasks: Uint32Array, ticketMasks: number[], targetHits: number): number {
  let score = 0;
  for (const drawMask of drawMasks) {
    for (const ticketMask of ticketMasks) {
      if (popcount(drawMask & ticketMask) >= targetHits) {
        score++;
        break;
      }
    }
  }
  return score;
}

export function runSimulatedAnnealing(req: CoverageRequest): PortfolioResult {
  const start = Date.now();
  const seed = req.seed ?? 0x5a4b4c;
  const random = seededRandom(seed ^ 0x7f4a7c15);
  const rule = getLotteryRule(req.lotteryId);
  const directive = MODALITY_DIRECTIVES[req.lotteryId];
  if (!rule || !directive) throw new Error("MODALITY_UNSUPPORTED:" + req.lotteryId);
  if (req.lotteryId !== "lotofacil" && req.lotteryId !== "lotinha") {
    throw new Error("SA só é permitida para Lotofácil e Lotinha.");
  }

  const ticketSize = req.ticketSize ?? rule.minNumbers;
  const maxGames = Math.max(1, Math.min(req.maxGames ?? 10, 500));
  const ticketCost = getTicketCost(req.lotteryId, ticketSize, req.ticketCost);
  const budget = req.budget ?? Number.POSITIVE_INFINITY;
  if (!Number.isFinite(ticketCost) || ticketCost < 0 || Number.isNaN(budget) || budget < 0) {
    throw new Error("Orçamento ou ticketCost inválido.");
  }
  const affordableGames = ticketCost > 0 ? Math.floor(budget / ticketCost) : maxGames;
  const targetGames = Math.min(maxGames, affordableGames);
  const timeoutMs = Math.max(0, Math.min(req.timeoutMs ?? directive.timeoutMs, directive.timeoutMs));
  const proofHits = req.guarantee?.hits ?? directive.minGuarantee?.hits ?? rule.drawCount;
  const optimizationHits = req.guarantee?.hits ?? 11;

  // Sem grupo/garantia explícitos, otimiza a carteira no universo completo.
  // O grupo recomendado de 18 dezenas é aplicado quando o pedido é condicional.
  const conditionalGroup = Boolean(req.group || req.groupSize !== undefined || req.guarantee);
  const universe = Array.from({ length: rule.totalNumbers }, (_, i) => rule.startNumber + i);
  const group = conditionalGroup
    ? pickGroup(req.lotteryId, Math.max(req.groupSize ?? directive.recommendedGroupSize ?? rule.minNumbers, ticketSize), seed, req.group)
    : universe;

  if (directive.maxGroupSize !== undefined && conditionalGroup && group.length > directive.maxGroupSize) {
    throw new Error("groupSize excede o limite de " + directive.maxGroupSize + " para " + req.lotteryId + ".");
  }
  if (ticketSize < rule.minNumbers || ticketSize > rule.maxNumbers || ticketSize > group.length) {
    throw new Error("ticketSize fora do intervalo da modalidade ou maior que o grupo.");
  }
  if (targetGames === 0) {
    const proof = verifyGuarantee({ lotteryId: req.lotteryId, tickets: [], group, hits: proofHits }, { exhaustive: true, seed });
    return {
      tickets: [],
      coverage: { unionCoverage: 0, guaranteedHits: null, coveredSubsets: 0, totalSubsets: 0, meanPairOverlap: 0 },
      guaranteeProof: proof,
      cost: 0,
      stopReason: "budget",
      fallbackUsed: false,
      diagnostics: { elapsedMs: Date.now() - start, iterations: 0, seed },
      message: "Orçamento insuficiente para atingir a garantia " + proofHits + ". Nenhuma garantia de cobertura foi emitida.",
    };
  }

  // Ponto inicial Greedy limitado em tempo; completa-se a carteira com propostas uniformes.
  const initialBudgetMs = Math.min(600, Math.floor(timeoutMs * 0.2));
  const initial = runGreedy({
    ...req,
    group,
    groupSize: group.length,
    ticketSize,
    guarantee: { hits: optimizationHits },
    maxGames: Math.min(2, targetGames),
    timeoutMs: initialBudgetMs,
    strategy: "greedy",
  });

  const current: CoverageTicket[] = initial.tickets.map((ticket) => ({
    ...ticket,
    numbers: [...ticket.numbers],
    strategy: "sa",
  }));
  const seen = new Set(current.map((ticket) => ticket.numbers.join(",")));
  let fillAttempts = 0;
  while (current.length < targetGames && fillAttempts < targetGames * 100) {
    fillAttempts++;
    const numbers = sample(group, ticketSize, random).sort((a, b) => a - b);
    const key = numbers.join(",");
    if (!seen.has(key)) {
      seen.add(key);
      current.push({ numbers, strategy: "sa", cost: ticketCost });
    }
  }
  if (!current.length) {
    return {
      tickets: [],
      coverage: { unionCoverage: 0, guaranteedHits: null, coveredSubsets: 0, totalSubsets: 0, meanPairOverlap: 0 },
      guaranteeProof: verifyGuarantee({ lotteryId: req.lotteryId, tickets: [], group, hits: proofHits }, { exhaustive: true, seed }),
      cost: 0,
      stopReason: Date.now() - start >= timeoutMs ? "timeout" : "budget",
      fallbackUsed: false,
      diagnostics: { elapsedMs: Date.now() - start, iterations: 0, seed },
      message: "Nenhuma garantia de cobertura foi emitida.",
    };
  }

  const targets = group.length === rule.totalNumbers && !conditionalGroup
    ? sampleDraws(group, rule.drawCount, 5_000, random)
    : combinations(group, rule.drawCount, 100_000);
  const drawMasks = new Uint32Array(targets.map((draw) => toMask(draw, rule.startNumber)));
  let currentMasks = current.map((ticket) => toMask(ticket.numbers, rule.startNumber));
  let currentScore = scorePortfolio(drawMasks, currentMasks, optimizationHits);
  let best = current.map((ticket) => ({ ...ticket, numbers: [...ticket.numbers] }));
  let bestScore = currentScore;
  let temperature = 1;
  let iterations = 0;
  const maxIterations = Math.min(directive.maxIterations, req.timeoutMs === 0 ? 0 : directive.maxIterations);

  while (
    iterations < maxIterations &&
    temperature > 0.01 &&
    Date.now() - start < timeoutMs &&
    bestScore < targets.length
  ) {
    iterations++;
    const slot = Math.floor(random() * current.length);
    const numbers = sample(group, ticketSize, random).sort((a, b) => a - b);
    const proposal = current.map((ticket) => ({ ...ticket, numbers: [...ticket.numbers] }));
    proposal[slot] = { ...proposal[slot], numbers, strategy: "sa" };
    const proposalMasks = proposal.map((ticket) => toMask(ticket.numbers, rule.startNumber));
    const nextScore = scorePortfolio(drawMasks, proposalMasks, optimizationHits);
    const delta = nextScore - currentScore;

    if (delta >= 0 || random() < Math.exp(delta / temperature)) {
      current.splice(0, current.length, ...proposal);
      currentMasks = proposalMasks;
      currentScore = nextScore;
    }
    if (nextScore > bestScore) {
      best = proposal;
      bestScore = nextScore;
    }
    temperature *= 0.9995;
  }

  const proof = verifyGuarantee(
    { lotteryId: req.lotteryId, tickets: best.map((ticket) => ticket.numbers), group, hits: proofHits },
    { exhaustive: true, seed },
  );
  const union = new Set(best.flatMap((ticket) => ticket.numbers));
  const unionCovered = targets.filter((draw) => draw.every((number) => union.has(number))).length;
  const actualGuaranteedHits = proof.verified
    ? best.some((ticket) => group.every((number) => ticket.numbers.includes(number)))
      ? rule.drawCount
      : targets.reduce((minimum, draw) => Math.min(minimum, Math.max(0, ...best.map((ticket) => countHits(ticket.numbers, draw)))), rule.drawCount)
    : null;
  let overlap = 0, pairs = 0;
  for (let i = 0; i < best.length; i++) for (let j = i + 1; j < best.length; j++) {
    overlap += countHits(best[i].numbers, best[j].numbers);
    pairs++;
  }
  const elapsed = Date.now() - start;
  const stopReason: PortfolioResult["stopReason"] = elapsed >= timeoutMs ? "timeout"
    : best.length < maxGames && best.length === affordableGames ? "budget"
    : iterations >= maxIterations ? "iterations"
    : proof.verified ? "guaranteeMet" : "maxGames";

  return {
    tickets: best,
    coverage: {
      unionCoverage: targets.length ? unionCovered / targets.length : 0,
      guaranteedHits: actualGuaranteedHits,
      coveredSubsets: unionCovered,
      totalSubsets: conditionalGroup ? targets.length : rule.totalNumbers >= 0 ? targets.length : 0,
      meanPairOverlap: pairs ? overlap / pairs : 0,
    },
    guaranteeProof: proof,
    cost: best.reduce((sum, ticket) => sum + ticket.cost, 0),
    stopReason,
    fallbackUsed: false,
    diagnostics: { elapsedMs: elapsed, iterations, seed },
    message: proof.verified ? undefined
      : stopReason === "budget"
        ? "Orçamento insuficiente para atingir a garantia " + proofHits + ". Nenhuma garantia de cobertura foi emitida."
        : "Nenhuma garantia de cobertura foi emitida.",
  };
}
