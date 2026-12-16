import { getLotteryRule } from "../rules";
import { MODALITY_DIRECTIVES, getTicketCost } from "./directives";
import { computeMetrics, choose } from "./metrics";
import { runGreedy, pickGroup, seededRandom } from "./strategies/greedy";
import { runSimulatedAnnealing } from "./strategies/simulatedAnnealing";
import { runWheeling } from "./strategies/wheeling";
import { runCartesianProduct } from "./strategies/cartesianProduct";
import { verifyGuarantee } from "./guarantee/verifier";
import type { CoverageRequest, CoverageStrategy, PortfolioResult } from "./types";

function sample<T>(values: T[], size: number, random: () => number): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, size);
}

export const COVERAGE_STRATEGIES: Record<string, (request: CoverageRequest) => PortfolioResult> = {
  greedy: runGreedy,
  sa: runSimulatedAnnealing,
  wheeling: runWheeling,
  cartesian: runCartesianProduct,
  random: (req) => {
    const start = Date.now();
    const rule = getLotteryRule(req.lotteryId);
    const dir = MODALITY_DIRECTIVES[req.lotteryId];
    if (!rule || !dir) throw new Error("MODALITY_UNSUPPORTED:" + req.lotteryId);
    const seed = req.seed ?? 0x5a4b4c;
    const random = seededRandom(seed);
    const requestedGroupSize = Math.max(req.groupSize ?? dir.recommendedGroupSize ?? rule.minNumbers, rule.minNumbers);
    const group = pickGroup(req.lotteryId, requestedGroupSize, seed, req.group);
    if (group.length < rule.minNumbers) throw new Error("groupSize menor que o tamanho mínimo do bilhete.");
    if (dir.maxGroupSize !== undefined && group.length > dir.maxGroupSize) {
      throw new Error("groupSize excede o limite de " + dir.maxGroupSize + " para " + req.lotteryId + ".");
    }
    const maxGames = Math.max(1, Math.min(req.maxGames ?? 10, 500));
    const ticketCost = getTicketCost(req.lotteryId, rule.minNumbers, req.ticketCost);
    const budget = req.budget ?? Number.POSITIVE_INFINITY;
    if (!Number.isFinite(ticketCost) || ticketCost < 0 || Number.isNaN(budget) || budget < 0) {
      throw new Error("Orçamento ou ticketCost inválido.");
    }
    const affordableGames = ticketCost > 0 ? Math.floor(budget / ticketCost) : maxGames;
    const gameCount = Math.min(maxGames, affordableGames);
    const tickets: Array<{ numbers: number[]; strategy: string; cost: number }> = [];
    const seen = new Set<string>();
    let attempts = 0;
    while (tickets.length < gameCount && attempts < gameCount * 100) {
      attempts++;
      const numbers = sample(group, rule.minNumbers, random).sort((a, b) => a - b);
      const key = numbers.join(",");
      if (!seen.has(key)) {
        seen.add(key);
        tickets.push({ numbers, strategy: "random", cost: ticketCost });
      }
    }
    const hits = req.guarantee?.hits ?? dir.minGuarantee?.hits ?? rule.drawCount;
    const proof = verifyGuarantee({ lotteryId: req.lotteryId, tickets: tickets.map((ticket) => ticket.numbers), group, hits }, { exhaustive: true, seed });
    let metrics = { unionCoverage: 0, guaranteedHits: null as number | null, coveredSubsets: 0, totalSubsets: 0, meanPairOverlap: 0 };
    try {
      metrics = computeMetrics(rule, tickets, group);
    } catch {
      // Espaços grandes sem enumeração exata não recebem estimativa fabricada.
      if (tickets.some((ticket) => group.every((number) => ticket.numbers.includes(number)))) {
        const total = choose(group.length, rule.drawCount);
        metrics = { unionCoverage: 1, guaranteedHits: rule.drawCount, coveredSubsets: total, totalSubsets: total, meanPairOverlap: 0 };
      }
    }
    const cost = tickets.reduce((sum, ticket) => sum + ticket.cost, 0);
    const stopReason: PortfolioResult["stopReason"] = tickets.length < gameCount ? "iterations"
      : gameCount < maxGames ? "budget" : proof.verified ? "guaranteeMet" : "maxGames";
    return {
      tickets,
      coverage: { ...metrics, guaranteedHits: proof.verified ? (metrics.guaranteedHits ?? rule.drawCount) : null },
      guaranteeProof: proof,
      cost,
      stopReason,
      fallbackUsed: false,
      diagnostics: { elapsedMs: Date.now() - start, iterations: gameCount, seed },
      message: proof.verified ? undefined
        : stopReason === "budget"
          ? "Orçamento insuficiente para atingir a garantia " + hits + ". Nenhuma garantia de cobertura foi emitida."
          : "Nenhuma garantia de cobertura foi emitida.",
    };
  },
};

export function runCoverage(req: CoverageRequest): PortfolioResult {
  const rule = getLotteryRule(req.lotteryId);
  const directive = MODALITY_DIRECTIVES[req.lotteryId];
  if (!rule || !directive) throw new Error("MODALITY_UNSUPPORTED:" + req.lotteryId);
  let strategy: CoverageStrategy = req.strategy ?? "auto";
  if (strategy === "auto") strategy = directive.defaultStrategy;
  if (strategy === "legacy") throw new Error("LEGACY_REQUESTED");
  if (!directive.allowedStrategies.includes(strategy as Exclude<CoverageStrategy, "auto">)) {
    if (req.strategy === "auto" && strategy === "sa" && COVERAGE_STRATEGIES.greedy) strategy = "greedy";
    else throw new Error("STRATEGY_NOT_ALLOWED:" + strategy + " for " + req.lotteryId);
  }
  const run = COVERAGE_STRATEGIES[strategy];
  if (!run) throw new Error("STRATEGY_UNAVAILABLE:" + strategy);
  return run({ ...req, strategy });
}
