import type { LotteryRule } from "./rules";
import type { GameObjective } from "./strategy";

/** Um sorteio: dezenas sorteadas (ordem irrelevante; o motor ordena internamente). */
export type Draw = number[];

export type Temperature = "hot" | "warm" | "cold";

/**
 * Perfil de ponderação dos sinais extras do motor (pares/trios, janela
 * recente, geometria, esqueleto posicional). Calibrável por backtest
 * walk-forward (calibrateSignalProfile em engine.ts) — é escolha de
 * CONSTRUÇÃO, não muda a probabilidade de nenhuma combinação.
 */
export type SignalProfile = "equilibrado" | "quente" | "frio" | "cobertura";
export const SIGNAL_PROFILES: SignalProfile[] = [
  "equilibrado",
  "quente",
  "frio",
  "cobertura",
];

export interface FrequencyEntry {
  number: number;
  /** Vezes que saiu nos sorteios analisados. */
  count: number;
  /** Vezes esperadas se o sorteio fosse uniforme. */
  expected: number;
  /** Desvio relativo: (count - expected) / expected. */
  deviation: number;
  /** Desvio normalizado (z-score binomial): (count - expected) / desvio-padrão. */
  z: number;
  /** Vezes nos últimos 10 sorteios. */
  recentCount: number;
  /** Frequência recente ponderada (sorteios mais recentes pesam mais). */
  recentWeighted: number;
  /** Concursos desde a última aparição (0 = saiu no último concurso). */
  delay: number;
  temperature: Temperature;
  rank: number;
}

export interface ParityStats {
  /** Média de pares por concurso. */
  meanEvens: number;
  meanOdds: number;
  minEvens: number;
  maxEvens: number;
  totalEvens: number;
  totalOdds: number;
  /** Distribuição: quantidade de pares no concurso → nº de concursos. */
  distribution: Record<number, number>;
}

export interface SumStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  p10: number;
  p90: number;
}

export interface GridStats {
  cols: number;
  rows: number;
  /** Média de dezenas por linha, por concurso. */
  byRow: Array<{ row: number; mean: number }>;
  /** Média de dezenas por coluna, por concurso. */
  byCol: Array<{ col: number; mean: number }>;
  /** Média por concurso nas diagonais (principal e anti-diagonal). */
  diagonals: { main: number; anti: number };
  /** Zonas da grade — média de dezenas por concurso em cada zona. */
  zones: {
    corners: number;
    center: number;
    frame: number;
    core: number;
    quadrants: [number, number, number, number];
  };
}

export interface SumPairStats {
  /** Alvo N (ex.: 26 na Lotofácil, 99 na Lotomania). */
  target: number;
  /** Média de pares que somam N por concurso. */
  meanPerDraw: number;
  /** Pares complementares mais frequentes. */
  mostFrequent: Array<{ a: number; b: number; count: number }>;
}

export interface CoOccurrence {
  numbers: number[];
  count: number;
}

/**
 * Estudo de sequências (números consecutivos) dentro do motor existente:
 * distribuição histórica dos blocos de dezenas coladas (pares, trios,
 * quadras, quintos+), faixa normal, regiões do volante e comparação com
 * o esperado pelo acaso puro (combinatória exata). É padrão de
 * CONSTRUÇÃO — sequência no histórico não prevê sequência no próximo
 * sorteio, que é independente.
 */
export interface SequenceStudy {
  /** false onde sequência não faz sentido (Super Sete: colunas independentes). */
  applicable: boolean;
  /** Explicação curta e honesta (inclusive quando não se aplica). */
  note: string;
  drawsAnalyzed: number;
  /** Média de pares colados (n, n+1) por concurso no histórico. */
  meanPairs: number;
  /** Pares colados esperados pelo acaso: k(k−1)/N. */
  expectedPairs: number;
  /** Faixa normal histórica de pares colados por concurso. */
  pairsRange: { p10: number; p90: number; min: number; max: number };
  /** Média de sequências (blocos de 2+) por concurso. */
  meanRuns: number;
  bySize: Array<{
    /** Tamanho do bloco; 5 significa "5 ou mais". */
    size: number;
    label: string;
    /** Blocos desse tamanho por concurso (média histórica). */
    meanPerDraw: number;
    /** Blocos desse tamanho por concurso esperados pelo acaso. */
    expectedPerDraw: number;
    /** % dos concursos com pelo menos um bloco desse tamanho. */
    pctDraws: number;
  }>;
  longest: { mean: number; p90: number; max: number };
  /** Onde os pares colados se formam: terços do volante. */
  regions: Array<{ label: string; meanPairs: number; share: number }>;
}

export interface RecentWindowShift {
  number: number;
  /** Taxa de aparição nos últimos 10 concursos. */
  recentRate: number;
  /** Taxa de aparição nos concursos anteriores da janela. */
  beforeRate: number;
  /** recentRate - beforeRate. */
  delta: number;
}

export type GameLogic = "balanced" | "hot" | "cold";

export const GAME_LOGIC_LABELS: Record<GameLogic, string> = {
  balanced: "Equilíbrio histórico",
  hot: "Quentes em alta",
  cold: "Frias atrasadas",
};

export interface SuggestedGame {
  numbers: number[];
  logic: GameLogic;
  /** Explicação em 1 frase — sempre honesta: padrões históricos, nunca previsão. */
  explanation: string;
  /** Ajuste do jogo às faixas observadas (0–1; 1 = soma e paridade na média histórica). */
  fitScore: number;
}

export interface HeatmapCell {
  number: number;
  frequency: number;
  expected: number;
  /** Desvio relativo vs esperado. */
  deviation: number;
  /** Desvio normalizado (z-score). */
  z: number;
  recentWeighted: number;
  delay: number;
  temperature: Temperature;
  /** Atraso bem acima do esperado (delay >= 2× o atraso médio esperado). */
  overdue: boolean;
  /** Intensidade 0–1 para a escala de cor (0 = muito abaixo do esperado, 1 = muito acima). */
  heat: number;
}

export interface LotteryAnalysis {
  lotteryId: string;
  rule: LotteryRule;
  /** Sorteios recebidos (antes da limpeza). */
  drawsReceived: number;
  /** Sorteios válidos usados na análise. */
  drawsAnalyzed: number;
  /** Nº do concurso mais recente, quando informado. */
  latestContest?: number;
  frequencies: FrequencyEntry[];
  hot: number[];
  warm: number[];
  cold: number[];
  parity: ParityStats;
  sums: SumStats;
  grid: GridStats;
  sumPairs: SumPairStats;
  primes: { primeNumbers: number[]; meanPerDraw: number; mostFrequent: Array<{ number: number; count: number }> };
  repeats: { meanFromPrevious: number; distribution: Record<number, number> };
  consecutives: { meanPairs: number; distribution: Record<number, number> };
  /** Estudo de sequências calibrado pelo histórico (ver SequenceStudy). */
  sequences: SequenceStudy;
  range: { mean: number; min: number; max: number };
  pairs: CoOccurrence[];
  triples: CoOccurrence[];
  recentWindow: { windowSize: number; heated: RecentWindowShift[]; cooled: RecentWindowShift[] };
  /** Média da 1ª ... n-ésima dezena ordenada (esqueleto posicional). */
  positional: number[];
  suggestedGames: SuggestedGame[];
  heatmap: HeatmapCell[];
  /** Explicações em linguagem natural — sempre honestas (ver engine.ts). */
  explanations: string[];
}

export interface EngineOptions {
  /** Tamanho da janela recente (padrão 10 concursos). */
  recentWindow?: number;
  /** Tamanho do jogo sugerido (padrão: rule.minNumbers). */
  gameSize?: number;
  /** Quantidade de jogos sugeridos (padrão 3, um por lógica). */
  gamesCount?: number;
  /** Lógicas a usar, na ordem (padrão: balanced, hot, cold, ciclando). */
  logics?: GameLogic[];
  /**
   * Objetivo do jogo (faixas × cravar — ver strategy.ts). Orienta a
   * CONSTRUÇÃO: faixas usa lógicas equilibradas (balanced predominante
   * quando logics não é passado); cravar achata os pesos rumo ao uniforme
   * (cobertura do universo) e aperta o teto de sobreposição em 1.
   * Não muda a probabilidade de nenhum jogo — só a quantidade de dezenas
   * e de jogos muda probabilidade.
   */
  objective?: GameObjective;
  /**
   * Diversificação entre os jogos sugeridos: teto de sobreposição par a
   * par (overlapCap, sem folga) contra os já escolhidos, com relaxamento
   * pelo menor excesso para nunca travar. O equilíbrio de frequência da
   * leva (cobertura de todo o volante) vale para qualquer leva > 1.
   */
  diversify?: boolean;
  /** Perfil de sinais extras (padrão "equilibrado"; ver SignalProfile). */
  signalProfile?: SignalProfile;
  /** Mistura aprendida das lógicas (aprendizado contínuo); padrão terços. */
  mix?: Record<GameLogic, number>;
  /** Gerador de aleatoriedade (padrão Math.random; injetável para testes). */
  random?: () => number;
}

/** Aviso de honestidade incluído em toda análise e em todo jogo sugerido. */
export const HONESTY_NOTE =
  "Jogos montados a partir de padrões históricos — nenhuma combinação tem probabilidade maior de ser sorteada; cada sorteio é independente.";
