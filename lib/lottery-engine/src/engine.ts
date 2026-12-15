/**
 * Motor estatístico do Loto-Shark (Fase 4).
 *
 * TypeScript puro, 100% OFFLINE, sem nenhuma dependência de rede, banco ou
 * modelo: recebe os sorteios como entrada e calcula tudo localmente.
 * Funções puras e testáveis — o mesmo código roda no servidor (Node) e no
 * navegador (via pacote workspace).
 *
 * HONESTIDADE: o motor descreve padrões HISTÓRICOS. Nenhum número, texto ou
 * jogo gerado aqui afirma prever sorteios ou aumentar a probabilidade de
 * acerto — cada combinação tem a mesma probabilidade de ser sorteada.
 */
import {
  getGridRows,
  getSumPairTarget,
  getUniverse,
  getUniverseNumbers,
  type LotteryRule,
} from "./rules";
import {
  GAME_LOGIC_LABELS,
  HONESTY_NOTE,
  type Draw,
  type EngineOptions,
  type FrequencyEntry,
  type GameLogic,
  type HeatmapCell,
  type LotteryAnalysis,
  type RecentWindowShift,
  type SequenceStudy,
  type SuggestedGame,
  type Temperature,
} from "./types";
import { SIGNAL_PROFILES, type SignalProfile } from "./types";
import { gameOverlap, overlapCap, type GameObjective } from "./strategy";
import { DEFAULT_MIX } from "./learning";

// ── Utilidades ───────────────────────────────────────────────────────────────

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function percentile(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.floor((p / 100) * s.length)));
  return s[idx];
}

function isPrime(n: number): boolean {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

/**
 * Limpa os sorteios: mantém só dezenas dentro do universo, sem repetição
 * (exceto Super Sete, onde cada coluna é independente e pode repetir dígito),
 * ordenadas. Descarta sorteios com tamanho diferente do esperado — um sorteio
 * incompleto não pode alimentar a análise.
 */
export function sanitizeDraws(rule: LotteryRule, draws: Draw[]): Draw[] {
  const { min, max } = getUniverse(rule);
  const allowRepeats = rule.id === "supersete";
  const out: Draw[] = [];
  for (const raw of draws) {
    if (!Array.isArray(raw)) continue;
    const nums = raw
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= min && n <= max);
    // Super Sete é posicional: não ordenar nem deduplicar os sete dígitos.
    const cleaned = allowRepeats ? nums : [...new Set(nums)].sort((a, b) => a - b);
    if (cleaned.length === rule.drawCount) out.push(cleaned);
  }
  return out;
}

// ── Estudo de sequências (dentro do motor existente) ─────────────────────────
//
// Sequências = blocos de dezenas coladas (ex.: 10-11-12 é um trio, com 2
// pares colados). O estudo descreve o HISTÓRICO e compara com o acaso
// puro (combinatória exata) — na Lotofácil, por exemplo, sequência é o
// normal, não exceção: sorteando 15 de 25, o acaso já espera vários
// pares colados por concurso. O sinal de consecutivos do motor passa a
// ser calibrado por essa faixa normal real da modalidade. HONESTIDADE:
// padrão de construção, não previsão — cada sorteio é independente.

/** Tamanhos dos blocos colados (≥2) de um conjunto ordenado de dezenas. */
export function runLengths(numbers: number[]): number[] {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const runs: number[] = [];
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) run++;
    else {
      if (run >= 2) runs.push(run);
      run = 1;
    }
  }
  if (run >= 2) runs.push(run);
  return runs;
}

/** Pares colados (n, n+1) de um conjunto de dezenas. */
export function countAdjacentPairs(numbers: number[]): number {
  const set = new Set(numbers);
  let pairs = 0;
  for (const n of set) if (set.has(n + 1)) pairs++;
  return pairs;
}

/**
 * Probabilidade de `a` dezenas específicas estarem no sorteio e `b`
 * específicas fora dele (hipergeométrica, produto exato).
 */
function probInOut(N: number, k: number, a: number, b: number): number {
  if (a > k || b > N - k || a + b > N) return 0;
  let p = 1;
  for (let i = 0; i < a; i++) p *= (k - i) / (N - i);
  for (let j = 0; j < b; j++) p *= (N - k - j) / (N - a - j);
  return p;
}

/**
 * Blocos colados de tamanho EXATO `size` esperados por concurso pelo
 * acaso: soma, sobre cada posição inicial possível, da probabilidade de
 * o bloco estar inteiro no sorteio com os vizinhos fora (bloco maximal).
 */
export function expectedRunsOfSize(N: number, k: number, size: number): number {
  let total = 0;
  for (let s = 0; s + size <= N; s++) {
    const neighborsOut = (s > 0 ? 1 : 0) + (s + size < N ? 1 : 0);
    total += probInOut(N, k, size, neighborsOut);
  }
  return total;
}

const SEQUENCE_SIZES = [2, 3, 4, 5] as const;
const SEQUENCE_LABELS: Record<number, string> = {
  2: "Pares colados (2)",
  3: "Trios (3)",
  4: "Quadras (4)",
  5: "Quintos ou mais (5+)",
};

/**
 * Estudo de sequências a partir dos sorteios (já limpos por
 * sanitizeDraws). Super Sete não se aplica: cada coluna é um dígito
 * independente, "colado" não significa nada ali.
 */
export function computeSequenceStudy(rule: LotteryRule, draws: Draw[]): SequenceStudy {
  const N = rule.totalNumbers;
  const k = rule.drawCount;
  const expectedPairs = Math.round(((k * (k - 1)) / N) * 100) / 100;
  if (rule.id === "supersete") {
    return {
      applicable: false,
      note: "No Super Sete cada coluna é um dígito independente (0–9) — sequência de números colados não se aplica a esta modalidade.",
      drawsAnalyzed: draws.length,
      meanPairs: 0,
      expectedPairs: 0,
      pairsRange: { p10: 0, p90: 0, min: 0, max: 0 },
      meanRuns: 0,
      bySize: [],
      longest: { mean: 0, p90: 0, max: 0 },
      regions: [],
    };
  }
  const n = Math.max(draws.length, 1);
  const { min } = getUniverse(rule);
  const pairsPerDraw = draws.map(countAdjacentPairs);
  const runsPerDraw = draws.map(runLengths);
  const longestPerDraw = runsPerDraw.map((runs) => (runs.length ? Math.max(...runs) : 1));

  const bySize = SEQUENCE_SIZES.map((size) => {
    const matches = (len: number) => (size === 5 ? len >= 5 : len === size);
    const totalBlocks = runsPerDraw.reduce(
      (s, runs) => s + runs.filter(matches).length,
      0,
    );
    const drawsWith = runsPerDraw.filter((runs) => runs.some(matches)).length;
    const expected =
      size === 5
        ? Array.from({ length: Math.max(k - 4, 0) }, (_, i) =>
            expectedRunsOfSize(N, k, 5 + i),
          ).reduce((a, b) => a + b, 0)
        : expectedRunsOfSize(N, k, size);
    return {
      size,
      label: SEQUENCE_LABELS[size],
      meanPerDraw: Math.round((totalBlocks / n) * 100) / 100,
      expectedPerDraw: Math.round(expected * 100) / 100,
      pctDraws: Math.round((drawsWith / n) * 1000) / 10,
    };
  });

  // Regiões: terços do volante, pelo início de cada par colado.
  const regionLabels = ["Início do volante", "Meio do volante", "Fim do volante"];
  const regionPairs = [0, 0, 0];
  for (const draw of draws) {
    const set = new Set(draw);
    for (const num of draw) {
      if (!set.has(num + 1)) continue;
      const idx = num - min;
      const region = Math.min(2, Math.floor(idx / (N / 3)));
      regionPairs[region]++;
    }
  }
  const totalRegionPairs = Math.max(regionPairs.reduce((a, b) => a + b, 0), 1);

  return {
    applicable: true,
    note: "Sequência é padrão de construção, não previsão: o histórico mostra o que é normal nesta modalidade, e o acaso puro já espera boa parte disso. Cada sorteio é independente.",
    drawsAnalyzed: draws.length,
    meanPairs: Math.round(mean(pairsPerDraw) * 100) / 100,
    expectedPairs,
    pairsRange: {
      p10: percentile(pairsPerDraw, 10),
      p90: percentile(pairsPerDraw, 90),
      min: pairsPerDraw.length ? Math.min(...pairsPerDraw) : 0,
      max: pairsPerDraw.length ? Math.max(...pairsPerDraw) : 0,
    },
    meanRuns:
      Math.round(mean(runsPerDraw.map((runs) => runs.length)) * 100) / 100,
    bySize,
    longest: {
      mean: Math.round(mean(longestPerDraw) * 100) / 100,
      p90: percentile(longestPerDraw, 90),
      max: longestPerDraw.length ? Math.max(...longestPerDraw) : 0,
    },
    regions: regionLabels.map((label, i) => ({
      label,
      meanPairs: Math.round((regionPairs[i] / n) * 100) / 100,
      share: Math.round((regionPairs[i] / totalRegionPairs) * 1000) / 10,
    })),
  };
}

/**
 * Ajuste de sequências de um jogo à faixa normal histórica (0–1; 1 =
 * dentro da faixa). A faixa de pares colados do sorteio é escalada para
 * o tamanho do jogo pela razão combinatória m(m−1) / k(k−1) — um jogo
 * de 19 dezenas naturalmente tem mais pares colados que o sorteio de 15.
 * Dentro da faixa não há penalidade; fora, ela cresce com a distância.
 */
export function sequenceFit(
  analysis: { rule: LotteryRule; sequences?: SequenceStudy; consecutives: { meanPairs: number } },
  game: number[],
): number {
  const study = analysis.sequences;
  if (!study?.applicable) return 1;
  const k = analysis.rule.drawCount;
  const m = game.length;
  const pairScale = k > 1 ? (m * (m - 1)) / (k * (k - 1)) : 1;
  const lo = study.pairsRange.p10 * pairScale;
  const hi = study.pairsRange.p90 * pairScale;
  const pairs = countAdjacentPairs(game);
  if (pairs >= lo && pairs <= hi) return 1;
  const distance = pairs < lo ? lo - pairs : pairs - hi;
  const width = Math.max(hi - lo, 1);
  return Math.max(0, 1 - Math.min(distance / width, 1));
}

// ── Frequência / atraso / quentes-frias ──────────────────────────────────────

function computeFrequencies(
  rule: LotteryRule,
  draws: Draw[],
  recentWindow: number,
): FrequencyEntry[] {
  const numbers = getUniverseNumbers(rule);
  const n = draws.length;
  const expected = n === 0 ? 0 : (n * rule.drawCount) / rule.totalNumbers;
  // Desvio-padrão binomial: sqrt(n * p * (1 - p)), p = drawCount / totalNumbers.
  const p = rule.drawCount / rule.totalNumbers;
  const sd = Math.sqrt(Math.max(n * p * (1 - p), 1e-9));

  const count = new Map<number, number>();
  const recentCount = new Map<number, number>();
  const recentWeighted = new Map<number, number>();
  for (const num of numbers) {
    count.set(num, 0);
    recentCount.set(num, 0);
    recentWeighted.set(num, 0);
  }

  draws.forEach((draw, i) => {
    for (const num of draw) count.set(num, (count.get(num) ?? 0) + 1);
    if (i < recentWindow) {
      // Peso linear: o sorteio mais recente pesa 2, o 10º pesa 1.
      const w = 1 + (recentWindow - 1 - i) / Math.max(recentWindow - 1, 1);
      for (const num of draw) {
        recentCount.set(num, (recentCount.get(num) ?? 0) + 1);
        recentWeighted.set(num, (recentWeighted.get(num) ?? 0) + w);
      }
    }
  });

  const delay = new Map<number, number>();
  for (const num of numbers) {
    const idx = draws.findIndex((d) => d.includes(num));
    delay.set(num, idx === -1 ? n : idx);
  }

  // Quentes: top 33% por frequência recente ponderada.
  // Frias: top 33% por atraso. (Mesmo espírito do computeFrequencies legado.)
  const byRecent = [...numbers].sort((a, b) => (recentWeighted.get(b) ?? 0) - (recentWeighted.get(a) ?? 0));
  const byDelay = [...numbers].sort((a, b) => (delay.get(b) ?? 0) - (delay.get(a) ?? 0));
  const cut = Math.max(1, Math.floor(numbers.length * 0.33));
  const hotSet = new Set(byRecent.slice(0, cut));
  const coldSet = new Set(byDelay.slice(0, cut));

  const byCount = [...numbers].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
  const rank = new Map<number, number>();
  byCount.forEach((num, i) => rank.set(num, i + 1));

  return numbers.map((num) => {
    const c = count.get(num) ?? 0;
    const isHot = hotSet.has(num);
    const isCold = coldSet.has(num);
    let temperature: Temperature;
    if (isHot && !isCold) temperature = "hot";
    else if (isCold && !isHot) temperature = "cold";
    else if (isHot && isCold) temperature = (recentCount.get(num) ?? 0) >= 2 ? "hot" : "cold";
    else temperature = "warm";
    return {
      number: num,
      count: c,
      expected,
      deviation: expected === 0 ? 0 : (c - expected) / expected,
      z: expected === 0 ? 0 : (c - expected) / sd,
      recentCount: recentCount.get(num) ?? 0,
      recentWeighted: Math.round((recentWeighted.get(num) ?? 0) * 100) / 100,
      delay: delay.get(num) ?? n,
      temperature,
      rank: rank.get(num) ?? 0,
    };
  });
}

// ── Grade do volante ─────────────────────────────────────────────────────────

function computeGrid(rule: LotteryRule, draws: Draw[]): LotteryAnalysis["grid"] {
  const cols = rule.gridCols;
  const rows = getGridRows(rule);
  const { min } = getUniverse(rule);

  const rowCounts = new Array<number>(rows).fill(0);
  const colCounts = new Array<number>(cols).fill(0);
  let mainDiag = 0;
  let antiDiag = 0;
  let corners = 0;
  let center = 0;
  let frame = 0;
  let core = 0;
  const quadrants: [number, number, number, number] = [0, 0, 0, 0];
  const midRow = (rows - 1) / 2;
  const midCol = (cols - 1) / 2;

  for (const draw of draws) {
    for (const num of draw) {
      const idx = num - min;
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      rowCounts[r]++;
      colCounts[c]++;
      if (r === c) mainDiag++;
      if (r + c === cols - 1) antiDiag++;
      const isCorner =
        (r === 0 || r === rows - 1) && (c === 0 || c === cols - 1);
      if (isCorner) corners++;
      // Centro: célula(s) central(is) da grade.
      if (Math.abs(r - midRow) < 1 && Math.abs(c - midCol) < 1) center++;
      const isFrame = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
      if (isFrame) frame++;
      else core++;
      const qRow = r < rows / 2 ? 0 : 1;
      const qCol = c < cols / 2 ? 0 : 1;
      quadrants[qRow * 2 + qCol]++;
    }
  }

  const n = Math.max(draws.length, 1);
  const div = (x: number) => Math.round((x / n) * 100) / 100;
  return {
    cols,
    rows,
    byRow: rowCounts.map((v, row) => ({ row: row + 1, mean: div(v) })),
    byCol: colCounts.map((v, col) => ({ col: col + 1, mean: div(v) })),
    diagonals: { main: div(mainDiag), anti: div(antiDiag) },
    zones: {
      corners: div(corners),
      center: div(center),
      frame: div(frame),
      core: div(core),
      quadrants: quadrants.map(div) as [number, number, number, number],
    },
  };
}

// ── Amostragem ponderada sem reposição ───────────────────────────────────────

function weightedSample(
  pool: Array<{ number: number; weight: number }>,
  size: number,
  random: () => number,
): number[] {
  const bag = pool.filter((p) => p.weight > 0);
  const picked: number[] = [];
  const used = new Set<number>();
  while (picked.length < size && bag.length > 0) {
    const total = bag.reduce((s, p) => s + (used.has(p.number) ? 0 : p.weight), 0);
    if (total <= 0) break;
    let r = random() * total;
    let chosen: number | null = null;
    for (const p of bag) {
      if (used.has(p.number)) continue;
      r -= p.weight;
      if (r <= 0) {
        chosen = p.number;
        break;
      }
    }
    if (chosen === null) {
      const rest = bag.filter((p) => !used.has(p.number));
      chosen = rest[Math.floor(random() * rest.length)].number;
    }
    picked.push(chosen);
    used.add(chosen);
  }
  // Completa com o resto do universo, se o pool era pequeno demais.
  if (picked.length < size) {
    const rest = pool.map((p) => p.number).filter((num) => !used.has(num));
    while (picked.length < size && rest.length > 0) {
      picked.push(rest.splice(Math.floor(random() * rest.length), 1)[0]);
    }
  }
  return picked.sort((a, b) => a - b);
}

// ── Escore único por dezena (reforço do motor existente) ─────────────────────
//
// Um motor só: o mesmo que já gerava os jogos. O reforço junta TODOS os
// sinais da análise num escore por dezena — frequência em várias janelas,
// atraso, quente/frio, pares/trios co-ocorrentes, geometria da grade,
// aceleração na janela recente, esqueleto posicional e a mistura do
// aprendizado contínuo — e usa esse escore na amostragem dos jogos
// sugeridos e na ordenação dos candidatos. O perfil de ponderação dos
// sinais extras pode ser calibrado por backtest walk-forward
// (calibrateSignalProfile). HONESTIDADE: escore organiza a CONSTRUÇÃO a
// partir de padrões históricos; não prevê sorteio nem muda a
// probabilidade de nenhuma combinação.

type AnalysisCore = Omit<
  LotteryAnalysis,
  "suggestedGames" | "heatmap" | "explanations"
>;

const clampNum = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

const PROFILE_EMPHASIS: Record<
  SignalProfile,
  { pair: number; triple: number; shift: number; pos: number }
> = {
  quente: { pair: 0.06, triple: 0.03, shift: 0.18, pos: 0.02 },
  frio: { pair: 0.04, triple: 0.02, shift: -0.1, pos: 0.04 },
  cobertura: { pair: 0.02, triple: 0.01, shift: 0.02, pos: 0.08 },
  equilibrado: { pair: 0.05, triple: 0.025, shift: 0.08, pos: 0.04 },
};

/**
 * Fator multiplicativo dos sinais extras (geometria, pares/trios, janela
 * recente, esqueleto posicional) para uma dezena. ~1 = neutro.
 */
function extraSignalFactor(
  rule: LotteryRule,
  analysis: AnalysisCore,
  num: number,
  profile: SignalProfile,
): number {
  let factor = 1;
  // Geometria: bônus pequeno (até ~±5%) por linha/coluna da grade que
  // historicamente concentra mais dezenas sorteadas.
  const grid = analysis.grid;
  const rowMean = grid?.byRow.map((r) => r.mean) ?? [];
  const colMean = grid?.byCol.map((c) => c.mean) ?? [];
  const avg = (xs: number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  const rowAvg = avg(rowMean);
  const colAvg = avg(colMean);
  if (grid && rowAvg > 0 && colAvg > 0) {
    const idx = num - rule.startNumber;
    const r = Math.floor(idx / rule.gridCols);
    const c = idx % rule.gridCols;
    const geo =
      ((rowMean[r] ?? rowAvg) / rowAvg + (colMean[c] ?? colAvg) / colAvg) / 2;
    factor *= 1 + clampNum(geo - 1, -0.5, 0.5) * 0.1;
  }
  const emphasis = PROFILE_EMPHASIS[profile];
  const pairStrength = (analysis.pairs ?? [])
    .filter((p) => p.numbers.includes(num))
    .reduce((acc, p) => acc + p.count, 0);
  const tripleStrength = (analysis.triples ?? [])
    .filter((p) => p.numbers.includes(num))
    .reduce((acc, p) => acc + p.count, 0);
  const maxPair = Math.max(1, ...(analysis.pairs ?? []).map((p) => p.count));
  const maxTriple = Math.max(
    1,
    ...(analysis.triples ?? []).map((p) => p.count),
  );
  const shift =
    [...analysis.recentWindow.heated, ...analysis.recentWindow.cooled].find(
      (x) => x.number === num,
    )?.delta ?? 0;
  let positionalFit = 0;
  if (analysis.positional?.length) {
    const dist = Math.min(...analysis.positional.map((m) => Math.abs(m - num)));
    positionalFit = Math.max(
      0,
      1 - dist / Math.max(rule.totalNumbers / 4, 1),
    );
  }
  factor *=
    1 +
    emphasis.pair * (pairStrength / (maxPair * 4)) +
    emphasis.triple * (tripleStrength / (maxTriple * 4)) +
    emphasis.shift * clampNum(shift, -0.5, 0.5) +
    emphasis.pos * (positionalFit - 0.5);
  return Math.max(0.5, factor);
}

export interface NumberScore {
  number: number;
  /** Escore composto da análise (maior = mais forte no histórico). */
  score: number;
  temperature: Temperature;
  count: number;
  delay: number;
  recentCount: number;
}

/**
 * Escore único por dezena, ordenado do maior para o menor. Determinístico
 * para a mesma análise/objetivo/mistura/perfil. As fórmulas por lógica são
 * as mesmas da amostragem dos jogos sugeridos — um motor só, uma língua só.
 */
export function scoreNumbers(
  analysis: AnalysisCore,
  opts: {
    objective?: GameObjective;
    mix?: Record<GameLogic, number>;
    signalProfile?: SignalProfile;
  } = {},
): NumberScore[] {
  const rule = analysis.rule;
  const mix = opts.mix ?? DEFAULT_MIX;
  const profile = opts.signalProfile ?? "equilibrado";
  const flatten = (w: number) =>
    opts.objective === "cravar" ? Math.sqrt(Math.max(w, 0)) : w;
  const freq = new Map(analysis.frequencies.map((f) => [f.number, f]));
  return getUniverseNumbers(rule)
    .map((num) => {
      const f = freq.get(num);
      if (!f) {
        return {
          number: num,
          score: 0,
          temperature: "warm" as Temperature,
          count: 0,
          delay: 0,
          recentCount: 0,
        };
      }
      const freqScore = 1 + clampNum(f.deviation, -0.5, 0.5);
      const recScore = 1 + (f.recentWeighted / 10) * 0.5;
      const delayScore = 1 + Math.min(f.delay, 10) * 0.02;
      const balanced = flatten(freqScore * recScore * delayScore);
      const hot = flatten(
        f.temperature === "hot"
          ? 2 + f.recentWeighted
          : f.temperature === "warm"
            ? 1
            : 0.25,
      );
      const cold = flatten(
        f.temperature === "cold"
          ? 2 + Math.min(f.delay, 15) * 0.15
          : f.temperature === "warm"
            ? 1
            : 0.25,
      );
      const score =
        (mix.balanced * balanced + mix.hot * hot + mix.cold * cold) *
        extraSignalFactor(rule, analysis, num, profile);
      return {
        number: num,
        score: Math.round(score * 1000) / 1000,
        temperature: f.temperature,
        count: f.count,
        delay: f.delay,
        recentCount: f.recentCount,
      };
    })
    .sort((a, b) => b.score - a.score || a.number - b.number);
}

/**
 * Penalidade de popularidade: sequências longas, só datas (≤31),
 * progressões aritméticas e múltiplos redondos são muito apostados — se
 * ganharem, dividem o prêmio com mais gente. Evitar não muda a chance de
 * sair; reduz a chance de DIVIDIR.
 */
export function popularityPenalty(game: number[]): number {
  const sorted = [...game].sort((a, b) => a - b);
  let penalty = 0;
  let run = 1;
  let maxRun = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = sorted[i] === sorted[i - 1] + 1 ? run + 1 : 1;
    maxRun = Math.max(maxRun, run);
  }
  if (maxRun >= 4) penalty += (maxRun - 3) * 0.15;
  if (sorted.length >= 5 && sorted.every((n) => n <= 31)) penalty += 0.1;
  const diffs = sorted.slice(1).map((n, i) => n - sorted[i]);
  if (diffs.length >= 4 && diffs.every((d) => d === diffs[0])) penalty += 0.3;
  const round = sorted.filter((n) => n % 5 === 0).length;
  if (round >= Math.ceil(sorted.length / 2)) penalty += 0.1;
  return penalty;
}

/**
 * Fitness de CONSTRUÇÃO de um jogo (maior = melhor construído): escore
 * médio das dezenas menos desvios de soma/paridade/consecutivos/amplitude/
 * repetições em relação às faixas históricas, menos popularidade.
 */
export function gameFitness(
  analysis: AnalysisCore,
  game: number[],
  opts: {
    objective?: GameObjective;
    mix?: Record<GameLogic, number>;
    signalProfile?: SignalProfile;
    lastDraw?: number[];
    /** Peso opcional do objetivo de moldura (0 desativa; não é previsão). */
    frameWeight?: number;
    /** Quantidade-alvo de dezenas na moldura; padrão: média histórica escalada. */
    frameTarget?: number;
  } = {},
): number {
  const rule = analysis.rule;
  const scores = new Map(
    scoreNumbers(analysis, opts).map((s) => [s.number, s.score]),
  );
  const sorted = [...game].sort((a, b) => a - b);
  const scale = sorted.length / Math.max(rule.drawCount, 1);
  let fit =
    sorted.reduce((s, n) => s + (scores.get(n) ?? 0.5), 0) /
    Math.max(sorted.length, 1);
  if (analysis.sums.mean > 0) {
    const sum = sorted.reduce((a, b) => a + b, 0);
    fit -=
      Math.min(
        Math.abs(sum - analysis.sums.mean * scale) /
          Math.max(analysis.sums.mean * scale, 1),
        1,
      ) * 0.15;
  }
  const evens = sorted.filter((n) => n % 2 === 0).length;
  fit -=
    Math.min(
      Math.abs(evens - analysis.parity.meanEvens * scale) /
        Math.max(sorted.length, 1),
      1,
    ) * 0.1;
  // Sinal de consecutivos calibrado pelo estudo de sequências: dentro da
  // faixa normal histórica (escalada p/ o tamanho do jogo) não penaliza;
  // fora dela, penaliza pela distância. Mesmo motor, faixa real.
  fit -= (1 - sequenceFit(analysis, sorted)) * 0.08;
  if (analysis.range.mean > 0 && sorted.length > 1) {
    const range = sorted[sorted.length - 1] - sorted[0];
    fit -=
      Math.min(
        Math.abs(range - analysis.range.mean) /
          Math.max(analysis.range.mean, 1),
        1,
      ) * 0.05;
  }
  if (opts.lastDraw?.length) {
    const last = new Set(opts.lastDraw);
    const repeats = sorted.filter((n) => last.has(n)).length;
    fit -=
      Math.min(
        Math.abs(repeats - analysis.repeats.meanFromPrevious * scale) / 5,
        1,
      ) * 0.05;
  }
  const frameWeight = Math.max(0, Math.min(1, opts.frameWeight ?? 0));
  if (frameWeight > 0 && rule.id !== "supersete") {
    const { min } = getUniverse(rule);
    const rows = getGridRows(rule);
    const cols = rule.gridCols;
    const frameCount = sorted.filter((number) => {
      const index = number - min;
      const row = Math.floor(index / cols);
      const col = index % cols;
      return row === 0 || row === rows - 1 || col === 0 || col === cols - 1;
    }).length;
    const historicalTarget = analysis.grid.zones.frame * (sorted.length / Math.max(rule.drawCount, 1));
    const target = opts.frameTarget ?? historicalTarget;
    const deviation = Math.min(Math.abs(frameCount - target) / Math.max(sorted.length, 1), 1);
    fit -= deviation * 0.1 * frameWeight;
  }
  fit -= popularityPenalty(sorted);
  return fit;
}

/**
 * Ordena jogos candidatos pelo fitness de construção (melhor primeiro),
 * preservando o objeto original. É a otimização do conjunto dentro do
 * motor existente: quem gera continua sendo o motor; isto só escolhe os
 * candidatos mais bem construídos antes da diversificação.
 */
export function rankGamesByConstruction<T extends { jogo: number[] }>(
  analysis: AnalysisCore,
  candidates: T[],
  opts: {
    objective?: GameObjective;
    mix?: Record<GameLogic, number>;
    signalProfile?: SignalProfile;
    lastDraw?: number[];
    frameWeight?: number;
    frameTarget?: number;
  } = {},
): T[] {
  return candidates
    .map((c, i) => ({ c, i, fit: gameFitness(analysis, c.jogo, opts) }))
    .sort((a, b) => b.fit - a.fit || a.i - b.i)
    .map((x) => x.c);
}

/**
 * Calibra o perfil de sinais por walk-forward INTERNO: para cada perfil,
 * monta o ranking só com sorteios anteriores a cada concurso de
 * calibração e conta quantas sorteadas ficaram entre as dezenas mais
 * fortes. Sem lookahead, determinístico. Poucos dados → "equilibrado".
 */
export function calibrateSignalProfile(
  rule: LotteryRule,
  drawsNewestFirst: Draw[],
): SignalProfile {
  const draws = sanitizeDraws(rule, drawsNewestFirst);
  const targets = Math.min(8, Math.max(0, draws.length - 12));
  if (targets === 0) return "equilibrado";
  const topK = Math.min(rule.totalNumbers, rule.minNumbers + 3);
  let best: SignalProfile = "equilibrado";
  let bestScore = -Infinity;
  for (const profile of SIGNAL_PROFILES) {
    let score = 0;
    for (let c = 0; c < targets; c++) {
      const train = draws.slice(c + 1, c + 1 + 20);
      if (train.length < 10) continue;
      const analysis = analyzeDraws(rule, train, { gamesCount: 0 });
      const top = new Set(
        scoreNumbers(analysis, { signalProfile: profile })
          .slice(0, topK)
          .map((s) => s.number),
      );
      score += draws[c].filter((n) => top.has(n)).length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = profile;
    }
  }
  return best;
}

// ── Jogos sugeridos ──────────────────────────────────────────────────────────

function buildSuggestedGames(
  rule: LotteryRule,
  analysis: Omit<LotteryAnalysis, "suggestedGames" | "heatmap" | "explanations">,
  options: EngineOptions,
): SuggestedGame[] {
  const random = options.random ?? Math.random;
  const size = options.gameSize ?? rule.minNumbers;
  const allowRepeats = rule.id === "supersete";
  const scale = size / rule.drawCount;

  // Faixas observadas (p10–p90), escaladas para o tamanho do jogo pedido.
  const sumLo = analysis.sums.p10 * scale;
  const sumHi = analysis.sums.p90 * scale;
  const sumMin = analysis.sums.min * scale;
  const sumMax = analysis.sums.max * scale;
  const evLo = Math.max(0, Math.floor(percentileEvensLo(analysis) * scale));
  const evHi = Math.min(size, Math.ceil(percentileEvensHi(analysis) * scale));

  const freq = new Map(analysis.frequencies.map((f) => [f.number, f]));
  const numbers = getUniverseNumbers(rule);

  // Objetivo (strategy.ts): escolha de CONSTRUÇÃO, não de probabilidade.
  // - faixas: lógicas equilibradas (balanced predominante — ver abaixo).
  // - cravar: pesos achatados rumo ao uniforme (w^0.5) para cobrir o
  //   universo em vez de concentrar nas dezenas "da moda", e teto de
  //   sobreposição 1 menor entre os jogos do conjunto.
  // Nenhum dos dois muda a probabilidade de um jogo com o mesmo tamanho.
  const objective = options.objective;
  const flatten = (w: number) => (objective === "cravar" ? Math.sqrt(Math.max(w, 0)) : w);

  // Reforço do motor: os pesos de cada lógica recebem o fator dos sinais
  // extras (geometria, pares/trios, janela recente, esqueleto posicional)
  // com o perfil calibrado — mesmo motor, construção melhor.
  const signalProfile = options.signalProfile ?? "equilibrado";
  const signalFactor = new Map(
    numbers.map((num) => [
      num,
      extraSignalFactor(rule, analysis, num, signalProfile),
    ]),
  );
  const pools: Record<GameLogic, Array<{ number: number; weight: number }>> = {
    balanced: numbers.map((num) => {
      const f = freq.get(num)!;
      // Frequência perto da média + recente + pequeno bônus por atraso.
      const freqScore = 1 + Math.max(-0.5, Math.min(0.5, f.deviation));
      const recScore = 1 + (f.recentWeighted / 10) * 0.5;
      const delayScore = 1 + Math.min(f.delay, 10) * 0.02;
      return { number: num, weight: flatten(freqScore * recScore * delayScore) * (signalFactor.get(num) ?? 1) };
    }),
    hot: numbers.map((num) => {
      const f = freq.get(num)!;
      return { number: num, weight: flatten(f.temperature === "hot" ? 2 + f.recentWeighted : f.temperature === "warm" ? 1 : 0.25) * (signalFactor.get(num) ?? 1) };
    }),
    cold: numbers.map((num) => {
      const f = freq.get(num)!;
      return { number: num, weight: flatten(f.temperature === "cold" ? 2 + Math.min(f.delay, 15) * 0.15 : f.temperature === "warm" ? 1 : 0.25) * (signalFactor.get(num) ?? 1) };
    }),
  };

  const objectiveNote =
    objective === "faixas"
      ? " Objetivo: faixas de premiação — construção equilibrada; a probabilidade é a do formato, igual para qualquer jogo deste tamanho."
      : objective === "cravar"
        ? " Objetivo: cobrir todas as sorteadas dentro do jogo — pesos achatados para cobrir o universo e jogos menos sobrepostos; isso não muda a probabilidade, que depende só da quantidade de dezenas."
        : "";

  const coverageNote =
    (options.gamesCount ?? 3) > 1 && !allowRepeats
      ? " Na leva, o uso das dezenas é equilibrado entre os jogos para cobrir todo o volante sem repetir o mesmo núcleo — isso organiza a cobertura, não aumenta a chance de um jogo específico ser sorteado."
      : "";
  const explanations: Record<GameLogic, string> = {
    balanced: `Mistura números com frequência perto da média histórica, alguns quentes recentes e poucos atrasados, com soma e paridade dentro das faixas observadas nos últimos ${analysis.drawsAnalyzed} concursos.${objectiveNote}${coverageNote}`,
    hot: `Prioriza as dezenas com maior frequência recente nos últimos concursos, mantendo soma e paridade dentro das faixas observadas.${objectiveNote}${coverageNote}`,
    cold: `Prioriza as dezenas há mais concursos sem sair, mantendo soma e paridade dentro das faixas observadas.${objectiveNote}${coverageNote}`,
  };

  function evensOf(game: number[]): number {
    return game.filter((n) => n % 2 === 0).length;
  }

  function fitScore(game: number[]): number {
    // No Super Sete as posições são colunas independentes: soma/paridade
    // do vetor não são critérios de construção combinatória.
    if (allowRepeats) return 0.5;
    const sum = game.reduce((a, b) => a + b, 0);
    const sumTarget = analysis.sums.mean * scale;
    const sumSpan = Math.max(sumHi - sumLo, 1);
    const evTarget = analysis.parity.meanEvens * scale;
    const evSpan = Math.max(evHi - evLo, 1);
    const sumFit = 1 - Math.min(Math.abs(sum - sumTarget) / sumSpan, 1);
    const evFit = 1 - Math.min(Math.abs(evensOf(game) - evTarget) / evSpan, 1);
    // Reforço: sequências dentro da faixa normal do estudo histórico,
    // amplitude nas faixas observadas e penalidade de combinação
    // popular (divide prêmio) entram no ajuste.
    const sortedGame = [...game].sort((a, b) => a - b);
    const consecFit = sequenceFit(analysis, sortedGame);
    const rangeFit =
      analysis.range.mean > 0 && sortedGame.length > 1
        ? 1 -
          Math.min(
            Math.abs(
              sortedGame[sortedGame.length - 1] - sortedGame[0] -
                analysis.range.mean,
            ) / Math.max(analysis.range.mean, 1),
            1,
          )
        : 1;
    const fit =
      (sumFit + evFit + consecFit + rangeFit) / 4 -
      popularityPenalty(sortedGame) * 0.5;
    return Math.round(Math.max(0, Math.min(1, fit)) * 100) / 100;
  }

  function inObservedRanges(game: number[], strict: boolean): boolean {
    if (allowRepeats) return true;
    const sum = game.reduce((a, b) => a + b, 0);
    const ev = evensOf(game);
    if (strict) return sum >= sumLo && sum <= sumHi && ev >= evLo && ev <= evHi;
    return sum >= sumMin && sum <= sumMax && ev >= 0 && ev <= size;
  }

  // Diversificação + cobertura de TODO o volante na leva.
  //
  // Falha corrigida: antes, cada jogo era sorteado dos pesos da lógica e
  // o PRIMEIRO candidato dentro das faixas e do teto era aceito. Como os
  // pesos concentram nas dezenas fortes, a leva repetia o mesmo núcleo
  // (medido numa leva real de 10 jogos de 15 dezenas: sobreposição média
  // 9,3 entre pares, dezena em 9 de 10 jogos e outra em 1 só).
  //
  // Agora a leva é tratada como conjunto:
  // 1. Equilíbrio de frequência — dezena já muito usada nos jogos
  //    anteriores da leva perde força nos pesos dos próximos; dezena
  //    pouco usada ganha espaço. Meta: uso equilibrado de todo o
  //    volante (10 jogos × 15 dezenas = 150 vagas p/ 25 dezenas, média
  //    6 por dezena — nenhuma abandonada nem onipresente).
  // 2. Escolha do candidato — em vez do primeiro válido, avalia vários
  //    candidatos e fica com o melhor equilíbrio entre construção
  //    (fitScore), ganho de cobertura e sobreposição com a leva.
  // 3. Teto de sobreposição par a par (overlapCap, sem folga; cravar
  //    aperta 1 a mais). Se nenhum candidato respeitar o teto, relaxa
  //    pelo menor excesso — nunca trava nem devolve jogo inválido.
  // Cobertura organiza a aposta e cobre cenários; NÃO aumenta a chance
  // de um jogo específico ser sorteado.
  const baseCap = overlapCap(rule.totalNumbers, size);
  const cap = objective === "cravar" ? Math.max(0, baseCap - 1) : baseCap;
  const diversify = options.diversify === true;
  const batchCount = options.gamesCount ?? 3;
  const coverageActive = batchCount > 1 && !allowRepeats;
  const usage = new Map<number, number>(numbers.map((n) => [n, 0]));
  const avgFinalUsage = (batchCount * size) / Math.max(rule.totalNumbers, 1);

  function adjustedPool(logic: GameLogic) {
    if (!coverageActive) return pools[logic];
    return pools[logic].map((p) => ({
      number: p.number,
      weight:
        p.weight *
        Math.pow((avgFinalUsage + 1) / ((usage.get(p.number) ?? 0) + 1), 1.5),
    }));
  }

  function coverageGain(game: number[]): number {
    if (!coverageActive || game.length === 0) return 0;
    // Penalidade linear no uso médio: candidato cheio de dezenas já
    // onipresentes na leva perde feio para um que cobre as abandonadas.
    const meanUsage =
      game.reduce((s, n) => s + (usage.get(n) ?? 0), 0) / game.length;
    return -meanUsage / Math.max(avgFinalUsage, 1);
  }

  function makeGame(logic: GameLogic, chosenSoFar: number[][]): SuggestedGame {
    const seenKeys = new Set(chosenSoFar.map((g) => g.join(",")));
    const pool = adjustedPool(logic);
    let bestStrict: number[] | null = null;
    let bestStrictScore = -Infinity;
    let bestWithinCap: number[] | null = null;
    let bestWithinCapScore = -Infinity;
    let bestOverall: number[] | null = null;
    let bestOverallScore = -Infinity;

    // Avalia um lote de candidatos e escolhe o melhor do conjunto —
    // não o primeiro que passa. 160 candidatos por jogo é barato e muda
    // o resultado: é onde a cobertura da leva é decidida.
    for (let attempt = 0; attempt < 160; attempt++) {
      let candidate: number[];
      if (allowRepeats) {
        // Super Sete: cada coluna é independente — dígitos podem repetir.
        const total = pool.reduce((s, p) => s + p.weight, 0);
        candidate = [];
        for (let i = 0; i < size; i++) {
          let r = random() * total;
          let pick = pool[pool.length - 1].number;
          for (const p of pool) {
            r -= p.weight;
            if (r <= 0) {
              pick = p.number;
              break;
            }
          }
          candidate.push(pick);
        }
        // A ordem representa as sete colunas oficiais; não ordenar os dígitos.
      } else {
        candidate = weightedSample(pool, size, random);
      }
      if (candidate.length !== size) continue;
      if (seenKeys.has(candidate.join(","))) continue;

      const overlaps = chosenSoFar.map((sel) => gameOverlap(sel, candidate));
      const maxOverlap = overlaps.length ? Math.max(...overlaps) : 0;
      const meanOverlapRatio =
        overlaps.length === 0
          ? 0
          : overlaps.reduce((a, b) => a + b, 0) / overlaps.length / size;
      const withinCap = !diversify || maxOverlap <= cap;
      const score =
        fitScore(candidate) +
        1.2 * coverageGain(candidate) -
        0.3 * meanOverlapRatio -
        0.6 * (maxOverlap / size);

      if (withinCap && inObservedRanges(candidate, true) && score > bestStrictScore) {
        bestStrictScore = score;
        bestStrict = candidate;
      }
      if (withinCap && score > bestWithinCapScore) {
        bestWithinCapScore = score;
        bestWithinCap = candidate;
      }
      // Fora do teto só entra como último recurso, penalizado pelo
      // excesso — relaxamento progressivo pelo menor excesso possível.
      const overallScore = score - Math.max(0, maxOverlap - cap) * 0.1;
      if (overallScore > bestOverallScore) {
        bestOverallScore = overallScore;
        bestOverall = candidate;
      }
    }

    const chosen = bestStrict ?? bestWithinCap;
    if (chosen) {
      return {
        numbers: chosen,
        logic,
        explanation: explanations[logic],
        fitScore: fitScore(chosen),
      };
    }
    const fallback =
      bestOverall ?? weightedSample(pools[logic], size, random);
    return {
      numbers: fallback,
      logic,
      explanation: `${explanations[logic]} (não foi possível ajustar soma/paridade às faixas observadas nesta tentativa — o jogo continua válido dentro do universo da modalidade.)`,
      fitScore: fitScore(fallback),
    };
  }

  const logics: GameLogic[] = ["balanced", "hot", "cold"];
  const count = options.gamesCount ?? 3;
  // faixas sem logics explícito: balanced predominante (3 em cada 5),
  // com hot/cold como variação — construção equilibrada para mirar as
  // faixas. cravar mantém o ciclo padrão (o achatamento de pesos e o
  // teto menor é que fazem o trabalho de cobertura).
  const faixasPattern: GameLogic[] = ["balanced", "balanced", "hot", "balanced", "cold"];
  const picked: GameLogic[] =
    options.logics?.length
      ? Array.from({ length: count }, (_, i) => options.logics![i % options.logics!.length])
      : objective === "faixas"
        ? Array.from({ length: count }, (_, i) => faixasPattern[i % faixasPattern.length])
        : count <= 3
          ? logics.slice(0, count)
          : [...logics, ...Array.from({ length: count - 3 }, (_, i) => logics[i % 3])];
  // Geração sequencial: cada jogo enxerga os anteriores (dedupe sempre;
  // teto de sobreposição quando diversify está ligado) e alimenta o
  // equilíbrio de cobertura da leva.
  const games: SuggestedGame[] = [];
  for (const logic of picked) {
    const game = makeGame(logic, games.map((g) => g.numbers));
    games.push(game);
    for (const n of new Set(game.numbers)) {
      usage.set(n, (usage.get(n) ?? 0) + 1);
    }
  }
  return games;
}

function percentileEvensLo(analysis: { parity: { meanEvens: number; minEvens: number } }): number {
  return Math.max(analysis.parity.minEvens, Math.floor(analysis.parity.meanEvens - 2));
}

function percentileEvensHi(analysis: { parity: { meanEvens: number; maxEvens: number } }): number {
  return Math.min(analysis.parity.maxEvens, Math.ceil(analysis.parity.meanEvens + 2));
}

// ── Análise completa ─────────────────────────────────────────────────────────

export function analyzeDraws(
  rule: LotteryRule,
  rawDraws: Draw[],
  options: EngineOptions = {},
): LotteryAnalysis {
  const recentWindow = options.recentWindow ?? 10;
  const draws = sanitizeDraws(rule, rawDraws);
  const n = draws.length;
  const numbers = getUniverseNumbers(rule);

  const frequencies = computeFrequencies(rule, draws, recentWindow);
  const hot = frequencies.filter((f) => f.temperature === "hot").map((f) => f.number);
  const warm = frequencies.filter((f) => f.temperature === "warm").map((f) => f.number);
  const cold = frequencies.filter((f) => f.temperature === "cold").map((f) => f.number);

  // Paridade
  const evensPerDraw = draws.map((d) => d.filter((x) => x % 2 === 0).length);
  const totalEvens = evensPerDraw.reduce((a, b) => a + b, 0);
  const totalDrawn = draws.reduce((s, d) => s + d.length, 0);
  const parityDist: Record<number, number> = {};
  for (const e of evensPerDraw) parityDist[e] = (parityDist[e] ?? 0) + 1;
  const parity: LotteryAnalysis["parity"] = {
    meanEvens: Math.round(mean(evensPerDraw) * 100) / 100,
    meanOdds: Math.round((rule.drawCount - mean(evensPerDraw)) * 100) / 100,
    minEvens: evensPerDraw.length ? Math.min(...evensPerDraw) : 0,
    maxEvens: evensPerDraw.length ? Math.max(...evensPerDraw) : 0,
    totalEvens,
    totalOdds: totalDrawn - totalEvens,
    distribution: parityDist,
  };

  // Soma
  const sums = draws.map((d) => d.reduce((a, b) => a + b, 0));
  const sumStats: LotteryAnalysis["sums"] = {
    min: sums.length ? Math.min(...sums) : 0,
    max: sums.length ? Math.max(...sums) : 0,
    mean: Math.round(mean(sums) * 100) / 100,
    median: median(sums),
    p10: percentile(sums, 10),
    p90: percentile(sums, 90),
  };

  // Grade
  const grid = computeGrid(rule, draws);

  // Pares que somam N
  const target = getSumPairTarget(rule);
  const pairCount = new Map<string, number>();
  let pairsPerDraw = 0;
  for (const draw of draws) {
    const set = new Set(draw);
    let perDraw = 0;
    for (const a of draw) {
      const b = target - a;
      if (b > a && set.has(b)) {
        perDraw++;
        const key = `${a}-${b}`;
        pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
      }
    }
    pairsPerDraw += perDraw;
  }
  const sumPairs: LotteryAnalysis["sumPairs"] = {
    target,
    meanPerDraw: Math.round((pairsPerDraw / Math.max(n, 1)) * 100) / 100,
    mostFrequent: [...pairCount.entries()]
      .map(([key, count]) => {
        const [a, b] = key.split("-").map(Number);
        return { a, b, count };
      })
      .sort((x, y) => y.count - x.count)
      .slice(0, 10),
  };

  // Primos
  const primes = numbers.filter(isPrime);
  const primeSet = new Set(primes);
  const primesPerDraw = draws.map((d) => d.filter((x) => primeSet.has(x)).length);
  const primeCount = new Map<number, number>();
  for (const d of draws) for (const x of d) if (primeSet.has(x)) primeCount.set(x, (primeCount.get(x) ?? 0) + 1);

  // Repetição do concurso anterior
  const repeatCounts: number[] = [];
  for (let i = 1; i < draws.length; i++) {
    const prev = new Set(draws[i - 1]);
    repeatCounts.push(draws[i].filter((x) => prev.has(x)).length);
  }
  const repeatDist: Record<number, number> = {};
  for (const r of repeatCounts) repeatDist[r] = (repeatDist[r] ?? 0) + 1;

  // Consecutivos
  const consecPerDraw = draws.map((d) => {
    let c = 0;
    for (let i = 1; i < d.length; i++) if (d[i] === d[i - 1] + 1) c++;
    return c;
  });
  const consecDist: Record<number, number> = {};
  for (const c of consecPerDraw) consecDist[c] = (consecDist[c] ?? 0) + 1;

  // Amplitude
  const ranges = draws.map((d) => (d.length ? d[d.length - 1] - d[0] : 0));

  // Duplas e trios mais frequentes (co-ocorrência)
  const pairOcc = new Map<string, number>();
  const tripleOcc = new Map<string, number>();
  for (const d of draws) {
    for (let i = 0; i < d.length; i++) {
      for (let j = i + 1; j < d.length; j++) {
        const key = `${d[i]}-${d[j]}`;
        pairOcc.set(key, (pairOcc.get(key) ?? 0) + 1);
        for (let k = j + 1; k < d.length; k++) {
          const tkey = `${d[i]}-${d[j]}-${d[k]}`;
          tripleOcc.set(tkey, (tripleOcc.get(tkey) ?? 0) + 1);
        }
      }
    }
  }
  const topOcc = (m: Map<string, number>, limit: number): Array<{ numbers: number[]; count: number }> =>
    [...m.entries()]
      .map(([key, count]) => ({ numbers: key.split("-").map(Number), count }))
      .sort((a, b) => b.count - a.count || a.numbers.join(",").localeCompare(b.numbers.join(",")))
      .slice(0, limit);

  // Janela recente: últimos 10 vs anteriores
  const recent = draws.slice(0, recentWindow);
  const before = draws.slice(recentWindow);
  const shifts: RecentWindowShift[] = numbers.map((num) => {
    const rc = recent.filter((d) => d.includes(num)).length;
    const bc = before.filter((d) => d.includes(num)).length;
    const recentRate = recent.length ? rc / recent.length : 0;
    const beforeRate = before.length ? bc / before.length : 0;
    return {
      number: num,
      recentRate: Math.round(recentRate * 100) / 100,
      beforeRate: Math.round(beforeRate * 100) / 100,
      delta: Math.round((recentRate - beforeRate) * 100) / 100,
    };
  });
  const heated = [...shifts].sort((a, b) => b.delta - a.delta).slice(0, 5);
  const cooled = [...shifts].sort((a, b) => a.delta - b.delta).slice(0, 5);

  // Esqueleto posicional
  const positional: number[] = [];
  for (let pos = 0; pos < rule.drawCount; pos++) {
    positional.push(Math.round(mean(draws.map((d) => d[pos])) * 10) / 10);
  }

  // Mapa de calor
  const expectedDelay = rule.totalNumbers / rule.drawCount;
  const heatmap: HeatmapCell[] = frequencies.map((f) => ({
    number: f.number,
    frequency: f.count,
    expected: Math.round(f.expected * 100) / 100,
    deviation: Math.round(f.deviation * 100) / 100,
    z: Math.round(f.z * 100) / 100,
    recentWeighted: f.recentWeighted,
    delay: f.delay,
    temperature: f.temperature,
    overdue: f.delay >= 2 * expectedDelay,
    heat: Math.max(0, Math.min(1, (f.z + 2) / 4)),
  }));

  const partial = {
    lotteryId: rule.id,
    rule,
    drawsReceived: rawDraws.length,
    drawsAnalyzed: n,
    frequencies,
    hot,
    warm,
    cold,
    parity,
    sums: sumStats,
    grid,
    sumPairs,
    primes: {
      primeNumbers: primes,
      meanPerDraw: Math.round(mean(primesPerDraw) * 100) / 100,
      mostFrequent: [...primeCount.entries()]
        .map(([number, count]) => ({ number, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
    },
    repeats: {
      meanFromPrevious: Math.round(mean(repeatCounts) * 100) / 100,
      distribution: repeatDist,
    },
    consecutives: {
      meanPairs: Math.round(mean(consecPerDraw) * 100) / 100,
      distribution: consecDist,
    },
    sequences: computeSequenceStudy(rule, draws),
    range: {
      mean: Math.round(mean(ranges) * 100) / 100,
      min: ranges.length ? Math.min(...ranges) : 0,
      max: ranges.length ? Math.max(...ranges) : 0,
    },
    pairs: topOcc(pairOcc, 10),
    triples: topOcc(tripleOcc, 10),
    recentWindow: { windowSize: recentWindow, heated, cooled },
    positional,
  };

  const suggestedGames = n >= 2 ? buildSuggestedGames(rule, partial, options) : [];
  const explanations = buildExplanations(rule, partial, suggestedGames);

  return { ...partial, suggestedGames, heatmap, explanations };
}

// ── Explicações em linguagem natural (sempre honestas) ───────────────────────

function buildExplanations(
  rule: LotteryRule,
  a: Omit<LotteryAnalysis, "suggestedGames" | "heatmap" | "explanations">,
  games: SuggestedGame[],
): string[] {
  const out: string[] = [];
  out.push(
    `Análise de ${a.drawsAnalyzed} sorteios da ${rule.displayName}. ${HONESTY_NOTE}`,
  );
  if (a.drawsAnalyzed === 0) {
    out.push("Sem sorteios suficientes para calcular padrões — tente novamente quando houver dados.");
    return out;
  }
  const topHot = a.frequencies
    .filter((f) => f.temperature === "hot")
    .sort((x, y) => y.count - x.count)
    .slice(0, 3)
    .map((f) => `${f.number} (${f.count}x)`);
  const topCold = a.frequencies
    .filter((f) => f.temperature === "cold")
    .sort((x, y) => y.delay - x.delay)
    .slice(0, 3)
    .map((f) => `${f.number} (há ${f.delay} concursos)`);
  if (topHot.length) out.push(`Mais frequentes no período: ${topHot.join(", ")}.`);
  if (topCold.length) out.push(`Há mais tempo sem sair: ${topCold.join(", ")} — atraso não aumenta a probabilidade de saída no próximo concurso.`);
  out.push(
    `Soma das dezenas: média ${a.sums.mean}, mediana ${a.sums.median} (faixa observada ${a.sums.min}–${a.sums.max}). Paridade média: ${a.parity.meanEvens} pares por concurso.`,
  );
  out.push(
    `Em média, ${a.repeats.meanFromPrevious} dezenas do concurso anterior se repetem no seguinte, e há ${a.consecutives.meanPairs} pares de dezenas consecutivas por concurso.`,
  );
  if (a.sequences?.applicable) {
    const trio = a.sequences.bySize.find((s) => s.size === 3);
    out.push(
      `Estudo de sequências: faixa normal de ${a.sequences.pairsRange.p10} a ${a.sequences.pairsRange.p90} pares colados por concurso (o acaso puro já espera ${a.sequences.expectedPairs})` +
        (trio ? `; trio colado aparece em ${trio.pctDraws}% dos concursos` : "") +
        `. Sequência é o normal nesta modalidade — padrão de construção, não previsão.`,
    );
  }
  const heated = a.recentWindow.heated.filter((h) => h.delta > 0).slice(0, 3);
  if (heated.length) {
    out.push(
      `Esquentaram na janela recente (últimos ${a.recentWindow.windowSize} concursos): ${heated.map((h) => `${h.number}`).join(", ")}.`,
    );
  }
  for (const g of games) {
    out.push(`Jogo "${GAME_LOGIC_LABELS[g.logic]}": ${g.numbers.join("-")}. ${g.explanation}`);
  }
  return out;
}

// ── Validação de jogo ────────────────────────────────────────────────────────

/**
 * Valida um jogo contra a regra da modalidade e, quando houver análise,
 * contra as faixas observadas (soma e paridade). Nunca afirma que o jogo
 * "tem mais chance" — só que ele é válido e coerente com o histórico.
 */
export function validateGame(
  rule: LotteryRule,
  numbers: number[],
  analysis?: LotteryAnalysis,
): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  const { min, max } = getUniverse(rule);
  if (numbers.length < rule.minNumbers || numbers.length > rule.maxNumbers ||
      (rule.id === "supersete" && numbers.length !== rule.minNumbers)) {
    issues.push(`O tamanho do jogo deve respeitar ${rule.minNumbers} a ${rule.maxNumbers} dezenas (tem ${numbers.length}).`);
  }
  const outOfRange = numbers.filter((n) => !Number.isInteger(n) || n < min || n > max);
  if (outOfRange.length) issues.push(`Dezenas fora do universo ${min}–${max}: ${outOfRange.join(", ")}.`);
  if (rule.id !== "supersete" && new Set(numbers).size !== numbers.length) {
    issues.push("O jogo tem dezenas repetidas.");
  }
  if (rule.id !== "supersete" && analysis && analysis.drawsAnalyzed >= 2 && numbers.length === rule.minNumbers) {
    // O jogo pode ter tamanho diferente do sorteio (ex.: Lotomania: jogo de
    // 50 dezenas, sorteio de 20). Escala as faixas observadas pelo tamanho.
    const scale = numbers.length / rule.drawCount;
    const sum = numbers.reduce((a, b) => a + b, 0);
    const sumLo = Math.floor(analysis.sums.min * scale);
    const sumHi = Math.ceil(analysis.sums.max * scale);
    if (sum < sumLo || sum > sumHi) {
      issues.push(`Soma ${sum} fora da faixa observada (${sumLo}–${sumHi}).`);
    }
    const evens = numbers.filter((n) => n % 2 === 0).length;
    const evLo = Math.floor(analysis.parity.minEvens * scale);
    const evHi = Math.ceil(analysis.parity.maxEvens * scale);
    if (evens < evLo || evens > evHi) {
      issues.push(`Paridade ${evens} pares fora da faixa observada (${evLo}–${evHi}).`);
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Reexporta o construtor de heatmap a partir de uma análise pronta. */
export function buildHeatmap(analysis: LotteryAnalysis): HeatmapCell[] {
  return analysis.heatmap;
}
