/**
 * Aprendizado contínuo (Fase 4).
 *
 * Ideia: o motor gera jogos com 3 lógicas (balanced / hot / cold). Quando o
 * resultado sai, cada jogo gerado é conferido e seus acertos são comparados
 * com o número ESPERADO de acertos (hipergeométrico: tamanho do jogo ×
 * dezenas sorteadas / universo). A mistura (mix) das lógicas é então
 * re-pesada — devagar, com passos pequenos — na direção das lógicas que
 * ficaram acima do esperado no histórico.
 *
 * HONESTIDADE: isso NUNCA afirma aumentar a chance de acerto futuro. Cada
 * sorteio é independente e cada combinação tem a mesma probabilidade. O
 * aprendizado só ajusta os pesos dos padrões históricos — é um registro do
 * que aconteceu, não uma previsão.
 */
import type { LotteryRule } from "./rules";
import type { GameLogic } from "./types";

export interface LogicStats {
  games: number;
  hits: number;
  expectedHits: number;
}

export interface LearningState {
  lotteryId: string;
  /** Mistura das lógicas na próxima geração (soma 1). */
  mix: Record<GameLogic, number>;
  gamesScored: number;
  totalHits: number;
  expectedHits: number;
  perLogic: Record<GameLogic, LogicStats>;
  updatedAt: string;
}

export const GAME_LOGICS: GameLogic[] = ["balanced", "hot", "cold"];

export const DEFAULT_MIX: Record<GameLogic, number> = {
  balanced: 1 / 3,
  hot: 1 / 3,
  cold: 1 / 3,
};

export function defaultLearningState(lotteryId: string): LearningState {
  const perLogic = {} as Record<GameLogic, LogicStats>;
  for (const logic of GAME_LOGICS) perLogic[logic] = { games: 0, hits: 0, expectedHits: 0 };
  return {
    lotteryId,
    mix: { ...DEFAULT_MIX },
    gamesScored: 0,
    totalHits: 0,
    expectedHits: 0,
    perLogic,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Acertos esperados de um jogo contra um sorteio (média hipergeométrica):
 * tamanho do jogo × dezenas sorteadas / universo.
 * Ex.: Lotofácil 15×15/25 = 9; Lotomania 50×20/100 = 10; Mega-Sena 6×6/60 = 0,6.
 */
export function expectedHitsForGame(rule: LotteryRule, gameSize?: number): number {
  const size = gameSize ?? rule.minNumbers;
  return (size * rule.drawCount) / rule.totalNumbers;
}

export interface ScoredResult {
  logic: GameLogic;
  hits: number;
  expectedHits: number;
}

const MIN_MIX = 0.15;
const MAX_MIX = 0.6;

/**
 * Re-pesa a mistura a partir dos resultados conferidos.
 * Passo pequeno (10% da distância para a razão observada), com travas, para
 * o aprendizado não oscilar com poucos jogos. Devolve o novo estado + um
 * relato legível do que mudou (para a rota de leitura e o log de eventos).
 */
export function reweightLearning(
  state: LearningState,
  results: ScoredResult[],
): { state: LearningState; events: string[] } {
  const events: string[] = [];
  if (results.length === 0) return { state, events };

  const next: LearningState = {
    ...state,
    mix: { ...state.mix },
    perLogic: {
      balanced: { ...state.perLogic.balanced },
      hot: { ...state.perLogic.hot },
      cold: { ...state.perLogic.cold },
    },
  };

  let totalHits = 0;
  let totalExpected = 0;
  for (const r of results) {
    const stats = next.perLogic[r.logic];
    stats.games += 1;
    stats.hits += r.hits;
    stats.expectedHits = Math.round((stats.expectedHits + r.expectedHits) * 100) / 100;
    totalHits += r.hits;
    totalExpected += r.expectedHits;
  }
  next.gamesScored += results.length;
  next.totalHits += totalHits;
  next.expectedHits = Math.round((next.expectedHits + totalExpected) * 100) / 100;

  // Re-peso por lógica: razão acertos/esperado, travada em [0,5; 2],
  // com passo de 10% — ajuste lento e estável.
  for (const logic of GAME_LOGICS) {
    const stats = next.perLogic[logic];
    if (stats.games === 0 || stats.expectedHits <= 0) continue;
    const ratio = Math.max(0.5, Math.min(2, stats.hits / stats.expectedHits));
    const factor = 1 + 0.1 * (ratio - 1);
    next.mix[logic] = next.mix[logic] * factor;
  }

  // Normaliza e trava cada peso em [0,15; 0,6].
  const rawSum = GAME_LOGICS.reduce((s, l) => s + next.mix[l], 0);
  for (const logic of GAME_LOGICS) next.mix[logic] /= rawSum;
  for (const logic of GAME_LOGICS) {
    next.mix[logic] = Math.max(MIN_MIX, Math.min(MAX_MIX, next.mix[logic]));
  }
  const clampedSum = GAME_LOGICS.reduce((s, l) => s + next.mix[l], 0);
  for (const logic of GAME_LOGICS) {
    next.mix[logic] = Math.round((next.mix[logic] / clampedSum) * 1000) / 1000;
  }

  next.updatedAt = new Date().toISOString();

  const overall = totalExpected > 0 ? totalHits / totalExpected : 1;
  events.push(
    `${results.length} jogo(s) conferido(s): ${totalHits} acertos no total vs ${totalExpected.toFixed(1)} esperados ` +
      `(razão ${overall.toFixed(2)}). Mistura atual — equilibrado ${(next.mix.balanced * 100).toFixed(0)}%, ` +
      `quentes ${(next.mix.hot * 100).toFixed(0)}%, frias ${(next.mix.cold * 100).toFixed(0)}%. ` +
      `Isso ajusta os pesos dos padrões históricos; não aumenta a probabilidade de acerto futuro.`,
  );
  return { state: next, events };
}

/** Taxa de acerto histórica dos jogos gerados (acertos / esperado). */
export function hitRateRatio(state: LearningState): number {
  if (state.expectedHits <= 0) return 1;
  return Math.round((state.totalHits / state.expectedHits) * 100) / 100;
}

/** Escolhe uma lógica segundo a mistura aprendida (para gerar N jogos). */
export function pickLogic(mix: Record<GameLogic, number>, random: () => number = Math.random): GameLogic {
  const r = random();
  let acc = 0;
  for (const logic of GAME_LOGICS) {
    acc += mix[logic];
    if (r <= acc) return logic;
  }
  return "balanced";
}
