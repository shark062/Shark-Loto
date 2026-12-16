import type { LotteryRule } from "../rules";
import type { CoverageTicket } from "./types";

export function combinations<T>(values: T[], size: number, limit = 100_000): T[][] {
  const out: T[][] = [], current: T[] = [];
  const walk = (start: number) => {
    if (out.length >= limit) return;
    if (current.length === size) { out.push([...current]); return; }
    for (let i = start; i <= values.length - (size - current.length); i++) {
      current.push(values[i]); walk(i + 1); current.pop();
      if (out.length >= limit) return;
    }
  };
  if (size >= 0 && size <= values.length) walk(0);
  return out;
}
export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let v = 1; for (let i=1;i<=Math.min(k,n-k);i++) v = v * (n - Math.min(k,n-k) + i) / i;
  return Math.round(v);
}
export function countHits(ticket: number[], draw: number[]): number {
  const set = new Set(ticket); return draw.reduce((n, value) => n + Number(set.has(value)), 0);
}
export function computeMetrics(rule: LotteryRule, tickets: CoverageTicket[], group: number[], targetDraws?: number[][]) {
  const totalPossible = choose(group.length, rule.drawCount);
  if (!targetDraws && totalPossible > 100_000) {
    throw new Error("METRICS_COMBINATION_LIMIT:" + totalPossible + " — forneça uma amostra explícita ou reduza o grupo.");
  }
  const draws = targetDraws ?? combinations(group, rule.drawCount);
  const union = new Set(tickets.flatMap((ticket) => ticket.numbers));
  let unionCovered = 0, guaranteedHits = draws.length ? Number.POSITIVE_INFINITY : 0;
  for (const draw of draws) {
    const best = tickets.reduce((max, ticket) => Math.max(max, countHits(ticket.numbers, draw)), 0);
    if (draw.every((number) => union.has(number))) unionCovered++;
    guaranteedHits = Math.min(guaranteedHits, best);
  }
  let overlap = 0, pairs = 0;
  for (let i=0;i<tickets.length;i++) for(let j=i+1;j<tickets.length;j++) {
    overlap += countHits(tickets[i].numbers, tickets[j].numbers); pairs++;
  }
  return {
    unionCoverage: draws.length ? unionCovered / draws.length : 0,
    guaranteedHits: draws.length ? guaranteedHits : null,
    coveredSubsets: unionCovered,
    totalSubsets: draws.length,
    meanPairOverlap: pairs ? overlap / pairs : 0,
  };
}
