import type { LotteryRule } from "./rules";

/** Métricas descritivas de uma carteira; não representam chance de prêmio. */
export interface PortfolioMetrics {
  gamesAnalyzed: number;
  gameSizeMin: number;
  gameSizeMax: number;
  uniqueNumbers: number;
  coveragePercent: number;
  numberUsage: Array<{ number: number; games: number }>;
  pairwiseComparisons: number;
  meanOverlap: number;
  maxOverlap: number;
  expectedMeanOverlap: number;
  duplicatePairs: number;
  suggestedOverlapCap: number;
  note: string;
}

/**
 * Mede cobertura e concentração de uma carteira de jogos.
 * A sobreposição esperada é apenas uma referência combinatória para jogos
 * uniformes de tamanhos equivalentes; não estima resultados futuros.
 */
export function analyzePortfolio(rule: LotteryRule, games: number[][]): PortfolioMetrics {
  const universe = Array.from(
    { length: rule.totalNumbers },
    (_, index) => rule.startNumber + index,
  );
  const normalized = games.map((game) =>
    [...new Set(game.filter((n) => Number.isInteger(n) && n >= rule.startNumber && n < rule.startNumber + rule.totalNumbers))]
      .sort((a, b) => a - b),
  );
  const usage = new Map(universe.map((number) => [number, 0]));
  const used = new Set<number>();
  for (const game of normalized) {
    for (const number of game) {
      used.add(number);
      usage.set(number, (usage.get(number) ?? 0) + 1);
    }
  }

  let comparisons = 0;
  let overlapTotal = 0;
  let expectedOverlapTotal = 0;
  let maxOverlap = 0;
  let duplicatePairs = 0;
  for (let i = 0; i < normalized.length; i++) {
    const left = new Set(normalized[i]);
    for (let j = i + 1; j < normalized.length; j++) {
      let overlap = 0;
      for (const number of normalized[j]) if (left.has(number)) overlap++;
      comparisons++;
      overlapTotal += overlap;
      expectedOverlapTotal += rule.totalNumbers > 0
        ? (normalized[i].length * normalized[j].length) / rule.totalNumbers
        : 0;
      maxOverlap = Math.max(maxOverlap, overlap);
      if (overlap === normalized[i].length && overlap === normalized[j].length) duplicatePairs++;
    }
  }

  const sizes = normalized.map((game) => game.length);
  const expectedMeanOverlap = comparisons ? expectedOverlapTotal / comparisons : 0;

  return {
    gamesAnalyzed: normalized.length,
    gameSizeMin: sizes.length ? Math.min(...sizes) : 0,
    gameSizeMax: sizes.length ? Math.max(...sizes) : 0,
    uniqueNumbers: used.size,
    coveragePercent: rule.totalNumbers ? Math.round((used.size / rule.totalNumbers) * 10000) / 100 : 0,
    numberUsage: universe.map((number) => ({ number, games: usage.get(number) ?? 0 })),
    pairwiseComparisons: comparisons,
    meanOverlap: comparisons ? Math.round((overlapTotal / comparisons) * 100) / 100 : 0,
    maxOverlap,
    expectedMeanOverlap: Math.round(expectedMeanOverlap * 100) / 100,
    duplicatePairs,
    suggestedOverlapCap: Math.max(0, Math.ceil(expectedMeanOverlap)),
    note: "Métricas de cobertura e semelhança entre os jogos desta carteira. Não alteram nem aumentam a probabilidade matemática individual de cada combinação.",
  };
}
