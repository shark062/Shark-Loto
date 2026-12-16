import { getLotteryRule } from "../../rules";
import { combinations, countHits, choose } from "../metrics";
import { verifyGuarantee } from "../guarantee/verifier";
import { MODALITY_DIRECTIVES, getTicketCost } from "../directives";
import type { CoverageRequest, PortfolioResult, CoverageTicket } from "../types";

export function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

export function pickGroup(id: string, size: number, seed: number, provided?: number[]) {
  const rule = getLotteryRule(id);
  if (!rule) throw new Error("MODALITY_UNSUPPORTED:" + id);
  const universe = Array.from({ length: rule.totalNumbers }, (_, i) => rule.startNumber + i);
  if (provided) {
    const group = [...new Set(provided)].sort((a, b) => a - b);
    if (group.length !== provided.length || group.some((n) => !universe.includes(n))) throw new Error("Grupo inválido.");
    return group;
  }
  return sample(universe, Math.min(size, universe.length), seededRandom(seed)).sort((a, b) => a - b);
}

export function isSubset(a: number[], b: number[]) {
  const set = new Set(b);
  return a.every((n) => set.has(n));
}

export function runGreedy(req: CoverageRequest): PortfolioResult {
  const start = Date.now();
  const seed = req.seed ?? 0x5a4b4c;
  const rule = getLotteryRule(req.lotteryId);
  const directive = MODALITY_DIRECTIVES[req.lotteryId];
  if (!rule || !directive) throw new Error("MODALITY_UNSUPPORTED:" + req.lotteryId);

  const ticketSize = req.ticketSize ?? rule.minNumbers;
  const requestedGroupSize = Math.max(req.groupSize ?? directive.recommendedGroupSize ?? rule.minNumbers, ticketSize);
  const group = pickGroup(req.lotteryId, requestedGroupSize, seed, req.group);
  const isFullUniverse = group.length === rule.totalNumbers &&
    group[0] === rule.startNumber &&
    group[group.length - 1] === rule.startNumber + rule.totalNumbers - 1;
  if (directive.maxGroupSize !== undefined && group.length > directive.maxGroupSize && !isFullUniverse) {
    throw new Error("groupSize excede o limite de " + directive.maxGroupSize + " para " + req.lotteryId + ".");
  }
  if (!Number.isInteger(ticketSize) || ticketSize < rule.minNumbers || ticketSize > rule.maxNumbers || ticketSize > group.length) {
    throw new Error("ticketSize fora do intervalo da modalidade ou maior que o grupo.");
  }

  const maxGames = Math.max(1, Math.min(req.maxGames ?? 10, 500));
  const targetHits = req.guarantee?.hits ?? directive.minGuarantee?.hits ?? rule.drawCount;
  const budget = req.budget ?? Number.POSITIVE_INFINITY;
  const cost = getTicketCost(req.lotteryId, ticketSize, req.ticketCost);
  if (!Number.isFinite(cost) || cost < 0) throw new Error("ticketCost inválido.");

  const random = seededRandom(seed ^ 0x12345678);
  const targetTotal = choose(group.length, rule.drawCount);
  const targets = targetTotal <= 100_000
    ? combinations(group, rule.drawCount, 100_000)
    : sampleDraws(group, rule.drawCount, 2_500, random);
  const candidateTotal = choose(group.length, ticketSize);
  const candidates = candidateTotal <= 5_000
    ? combinations(group, ticketSize, 5_000)
    : (() => {
        const output: number[][] = [];
        const seen = new Set<string>();
        let attempts = 0;
        while (output.length < 1_200 && attempts < 30_000) {
          attempts++;
          const candidate = sample(group, ticketSize, random).sort((a, b) => a - b);
          const key = candidate.join(",");
          if (!seen.has(key)) { seen.add(key); output.push(candidate); }
        }
        return output;
      })();
  if (!candidates.length || !targets.length) throw new Error("Não foi possível construir o espaço de busca.");

  const uncovered = new Set(targets.map((_, index) => index));
  const tickets: CoverageTicket[] = [];
  let iterations = 0;
  const timeoutMs = Math.max(0, Math.min(req.timeoutMs ?? directive.timeoutMs, directive.timeoutMs));

  while (tickets.length < maxGames && tickets.length * cost + cost <= budget &&
    Date.now() - start < timeoutMs && iterations < directive.maxIterations) {
    let best: number[] | null = null;
    let bestGain = 0;
    for (const candidate of candidates) {
      if (Date.now() - start >= timeoutMs || iterations >= directive.maxIterations) break;
      iterations++;
      let gain = 0;
      const candidateSet = new Set(candidate);
      for (const index of uncovered) {
        let hits = 0;
        for (const number of targets[index]) if (candidateSet.has(number)) hits++;
        if (hits >= targetHits) gain++;
      }
      if (gain > bestGain) { bestGain = gain; best = candidate; }
    }
    if (!best || bestGain === 0) break;
    tickets.push({ numbers: best, strategy: "greedy", cost });
    const bestSet = new Set(best);
    for (const index of [...uncovered]) {
      let hits = 0;
      for (const number of targets[index]) if (bestSet.has(number)) hits++;
      if (hits >= targetHits) uncovered.delete(index);
    }
  }

  const proof = verifyGuarantee(
    { lotteryId: req.lotteryId, tickets: tickets.map((ticket) => ticket.numbers), group, hits: targetHits },
    { exhaustive: true, seed },
  );
  const ticketUnion = new Set(tickets.flatMap((ticket) => ticket.numbers));
  const unionCovered = targets.filter((draw) => draw.every((number) => ticketUnion.has(number))).length;
  const actualGuaranteedHits = proof.verified
    ? tickets.some((ticket) => group.every((number) => ticket.numbers.includes(number)))
      ? rule.drawCount
      : targets.reduce((minimum, draw) => Math.min(minimum, Math.max(0, ...tickets.map((ticket) => countHits(ticket.numbers, draw)))), rule.drawCount)
    : null;
  const totalCost = tickets.reduce((sum, ticket) => sum + ticket.cost, 0);
  let overlap = 0, pairs = 0;
  for (let i = 0; i < tickets.length; i++) for (let j = i + 1; j < tickets.length; j++) {
    overlap += countHits(tickets[i].numbers, tickets[j].numbers);
    pairs++;
  }

  const stopReason: PortfolioResult["stopReason"] = proof.verified ? "guaranteeMet"
    : Date.now() - start >= timeoutMs ? "timeout"
    : tickets.length >= maxGames ? "maxGames"
    : tickets.length * cost + cost > budget ? "budget"
    : iterations >= directive.maxIterations ? "iterations" : "maxGames";

  return {
    tickets,
    coverage: {
      unionCoverage: targets.length ? unionCovered / targets.length : 0,
      guaranteedHits: actualGuaranteedHits,
      coveredSubsets: unionCovered,
      totalSubsets: targets.length,
      meanPairOverlap: pairs ? overlap / pairs : 0,
    },
    guaranteeProof: proof,
    cost: totalCost,
    stopReason,
    fallbackUsed: false,
    diagnostics: { elapsedMs: Date.now() - start, iterations, seed },
    message: proof.verified ? undefined
      : stopReason === "budget"
        ? "Orçamento insuficiente para atingir a garantia " + targetHits + ". Nenhuma garantia de cobertura foi emitida."
        : "Nenhuma garantia de cobertura foi emitida.",
  };
}
