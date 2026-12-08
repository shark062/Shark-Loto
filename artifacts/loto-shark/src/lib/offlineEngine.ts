/**
 * Análise offline no navegador (Fase 4).
 *
 * O motor estatístico (@workspace/lottery-engine) é o MESMO código do
 * servidor. O app guarda os últimos sorteios buscados da API em cache local;
 * se a API ficar indisponível, a análise (e o mapa de calor) continua
 * funcionando com os dados em cache — sempre marcados como "em cache".
 */
import {
  analyzeDraws,
  getLotteryRule,
  type LotteryAnalysis,
} from "@workspace/lottery-engine";

const CACHE_PREFIX = "shark.draws.";

export interface CachedDraws {
  lotteryId: string;
  draws: number[][];
  latestContest: number | null;
  fetchedAt: string;
}

export function saveCachedDraws(
  lotteryId: string,
  draws: number[][],
  latestContest: number | null,
): void {
  try {
    const payload: CachedDraws = {
      lotteryId,
      draws,
      latestContest,
      fetchedAt: new Date().toISOString(),
    };
    localStorage.setItem(CACHE_PREFIX + lotteryId, JSON.stringify(payload));
  } catch {
    /* armazenamento indisponível — ignora */
  }
}

export function loadCachedDraws(lotteryId: string): CachedDraws | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + lotteryId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedDraws;
    if (!Array.isArray(parsed.draws) || parsed.draws.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Roda o motor localmente sobre os sorteios em cache. */
export function analyzeOffline(lotteryId: string): { analysis: LotteryAnalysis; cached: CachedDraws } | null {
  const rule = getLotteryRule(lotteryId);
  const cached = loadCachedDraws(lotteryId);
  if (!rule || !cached) return null;
  const analysis = analyzeDraws(rule, cached.draws);
  return { analysis, cached };
}
