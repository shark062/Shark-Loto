/**
 * Motor unificado: análise + fechamento trabalhando JUNTOS.
 *
 * Antes eram dois modos separados (botão "Gerador" × botão
 * "Fechamento"). Agora é um fluxo só:
 *   1. O motor de análise (frequência, atraso, quente/frio, geometria
 *      da grade, mistura aprendida, objetivo Faixas/Cravar) ordena as
 *      dezenas candidatas e sugere o GRUPO (pool).
 *   2. O motor de fechamento (wheeling.ts) cobre esse grupo com
 *      garantia verificada por exaustão — ou, com a garantia
 *      desligada, os jogos avulsos saem do mesmo grupo, diversificados.
 *
 * HONESTIDADE: a análise organiza a escolha do grupo a partir de
 * padrões históricos e o fechamento organiza a cobertura dentro dele.
 * Nenhum dos dois muda a probabilidade de qualquer combinação nem a
 * chance de as sorteadas caírem no grupo — cada sorteio é independente.
 */
import { getGridRows, getUniverseNumbers, type LotteryRule } from "./rules";
import { DEFAULT_MIX, type LearningState } from "./learning";
import {
  overlapCap,
  probabilityExactlyHits,
  selectDiversified,
  type GameObjective,
} from "./strategy";
import { getAlternativeRow } from "./alternative";
import type {
  CoOccurrence,
  FrequencyEntry,
  GameLogic,
  GridStats,
  RecentWindowShift,
  Temperature,
} from "./types";

/** Perfis de ponderação dos sinais (calibráveis pelo backtest). */
export type SignalProfile = "equilibrado" | "quente" | "frio" | "cobertura";
export const SIGNAL_PROFILES: SignalProfile[] = [
  "equilibrado",
  "quente",
  "frio",
  "cobertura",
];

export interface RankedCandidate {
  number: number;
  /** Pontuação composta da análise (maior = mais forte no histórico). */
  score: number;
  temperature: Temperature;
  count: number;
  delay: number;
  recentCount: number;
  /** Por que a dezena entrou no ranking, em linguagem simples. */
  reason: string;
}

export interface PoolSuggestion {
  /** Grupo sugerido, ordenado crescente. */
  pool: number[];
  /** Ranking completo do universo (melhor → pior), para troca manual. */
  ranked: RankedCandidate[];
  composition: Record<Temperature, number>;
  /** Resumo honesto de como o grupo foi montado. */
  summary: string;
}

export interface SuggestPoolInput {
  rule: LotteryRule;
  frequencies: FrequencyEntry[];
  poolSize: number;
  objective?: GameObjective;
  /** Mistura aprendida (balanced/hot/cold); padrão: terços iguais. */
  mix?: LearningState["mix"];
  grid?: GridStats;
  drawsAnalyzed?: number;
  /** Sinais extras da análise completa (todos opcionais). */
  pairs?: CoOccurrence[];
  triples?: CoOccurrence[];
  recentShifts?: RecentWindowShift[];
  positional?: number[];
  signalProfile?: SignalProfile;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

/**
 * Pontuação por lógica — as MESMAS fórmulas que o motor de jogos
 * sugeridos usa (engine.ts), para os dois motores falarem a mesma
 * língua: balanced = frequência perto da média + recente + atraso;
 * hot = frequência recente; cold = atraso.
 */
function logicWeights(
  f: FrequencyEntry,
  objective?: GameObjective,
): Record<GameLogic, number> {
  const flatten = (w: number) =>
    objective === "cravar" ? Math.sqrt(Math.max(w, 0)) : w;
  const freqScore = 1 + clamp(f.deviation, -0.5, 0.5);
  const recScore = 1 + (f.recentWeighted / 10) * 0.5;
  const delayScore = 1 + Math.min(f.delay, 10) * 0.02;
  return {
    balanced: flatten(freqScore * recScore * delayScore),
    hot: flatten(
      f.temperature === "hot" ? 2 + f.recentWeighted : f.temperature === "warm" ? 1 : 0.25,
    ),
    cold: flatten(
      f.temperature === "cold" ? 2 + Math.min(f.delay, 15) * 0.15 : f.temperature === "warm" ? 1 : 0.25,
    ),
  };
}

function reasonFor(f: FrequencyEntry): string {
  if (f.temperature === "hot") {
    return `quente: ${f.recentCount}x nos últimos 10 concursos`;
  }
  if (f.temperature === "cold") {
    return `atrasada: há ${f.delay} concurso(s) sem sair`;
  }
  if (f.deviation > 0.1) return `frequência acima da média (${f.count}x no período)`;
  if (f.deviation < -0.1) return `frequência abaixo da média (${f.count}x no período)`;
  return `equilíbrio histórico (${f.count}x no período)`;
}

/**
 * Ordena o universo pela análise e sugere o grupo de `poolSize`
 * dezenas. A seleção é gulosa com penalidade de geometria: dezenas da
 * mesma linha/coluna da grade oficial rendem menos a cada escolha, para
 * o grupo não concentrar num canto do volante (a grade histórica entra
 * como bônus pequeno por linha/coluna acima da média).
 */
export function suggestAnalysisPool(input: SuggestPoolInput): PoolSuggestion {
  const { rule, frequencies, objective, grid } = input;
  const mix = input.mix ?? DEFAULT_MIX;
  const universe = getUniverseNumbers(rule);
  const poolSize = clamp(
    Math.floor(input.poolSize) || rule.minNumbers,
    1,
    universe.length,
  );
  const freq = new Map(frequencies.map((f) => [f.number, f]));

  const cols = rule.gridCols;
  const rows = getGridRows(rule);
  const rowMean = grid?.byRow.map((r) => r.mean) ?? [];
  const colMean = grid?.byCol.map((c) => c.mean) ?? [];
  const avg = (xs: number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  const rowAvg = avg(rowMean);
  const colAvg = avg(colMean);

  const ranked: RankedCandidate[] = universe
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
          reason: "sem dados no período",
        };
      }
      const w = logicWeights(f, objective);
      let score =
        mix.balanced * w.balanced + mix.hot * w.hot + mix.cold * w.cold;
      // Geometria: bônus pequeno (até ~±5%) por linha/coluna da grade
      // que historicamente concentra mais dezenas sorteadas.
      if (grid && rowAvg > 0 && colAvg > 0) {
        const idx = num - rule.startNumber;
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const geo =
          ((rowMean[r] ?? rowAvg) / rowAvg + (colMean[c] ?? colAvg) / colAvg) / 2;
        score *= 1 + clamp(geo - 1, -0.5, 0.5) * 0.1;
      }
      // Sinais extras: pares/trios que mais co-ocorrem, aceleração na
      // janela recente e ajuste ao esqueleto posicional. Pesos pequenos
      // e conservadores — quem calibra a ênfase é o perfil (backtest).
      const profile = input.signalProfile ?? "equilibrado";
      const pairStrength = (input.pairs ?? [])
        .filter((p) => p.numbers.includes(num))
        .reduce((acc, p) => acc + p.count, 0);
      const tripleStrength = (input.triples ?? [])
        .filter((p) => p.numbers.includes(num))
        .reduce((acc, p) => acc + p.count, 0);
      const maxPair = Math.max(1, ...(input.pairs ?? []).map((p) => p.count));
      const maxTriple = Math.max(1, ...(input.triples ?? []).map((p) => p.count));
      const shift =
        input.recentShifts?.find((x) => x.number === num)?.delta ?? 0;
      let positionalFit = 0;
      if (input.positional?.length) {
        const dist = Math.min(
          ...input.positional.map((m) => Math.abs(m - num)),
        );
        positionalFit = Math.max(0, 1 - dist / Math.max(rule.totalNumbers / 4, 1));
      }
      const emphasis =
        profile === "quente"
          ? { pair: 0.06, triple: 0.03, shift: 0.18, pos: 0.02 }
          : profile === "frio"
            ? { pair: 0.04, triple: 0.02, shift: -0.1, pos: 0.04 }
            : profile === "cobertura"
              ? { pair: 0.02, triple: 0.01, shift: 0.02, pos: 0.08 }
              : { pair: 0.05, triple: 0.025, shift: 0.08, pos: 0.04 };
      score *=
        1 +
        emphasis.pair * (pairStrength / (maxPair * 4)) +
        emphasis.triple * (tripleStrength / (maxTriple * 4)) +
        emphasis.shift * clamp(shift, -0.5, 0.5) +
        emphasis.pos * (positionalFit - 0.5);
      return {
        number: num,
        score: Math.round(score * 1000) / 1000,
        temperature: f.temperature,
        count: f.count,
        delay: f.delay,
        recentCount: f.recentCount,
        reason: reasonFor(f),
      };
    })
    .sort((a, b) => b.score - a.score || a.number - b.number);

  // Seleção gulosa com penalidade de concentração na grade.
  const byNumber = new Map(ranked.map((r) => [r.number, r]));
  const remaining = new Set(universe);
  const chosen: number[] = [];
  const rowCount = new Array<number>(rows).fill(0);
  const colCount = new Array<number>(cols).fill(0);
  const expectedPerRow = poolSize / Math.max(rows, 1);
  const expectedPerCol = poolSize / Math.max(cols, 1);
  while (chosen.length < poolSize && remaining.size > 0) {
    let best: number | null = null;
    let bestAdjusted = -Infinity;
    for (const num of remaining) {
      const idx = num - rule.startNumber;
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const penalty =
        0.06 * Math.max(0, rowCount[r] - expectedPerRow) +
        0.06 * Math.max(0, colCount[c] - expectedPerCol);
      const adjusted = (byNumber.get(num)?.score ?? 0) - penalty;
      if (adjusted > bestAdjusted) {
        bestAdjusted = adjusted;
        best = num;
      }
    }
    if (best === null) break;
    remaining.delete(best);
    chosen.push(best);
    const idx = best - rule.startNumber;
    rowCount[Math.floor(idx / cols)]++;
    colCount[idx % cols]++;
  }

  const pool = [...chosen].sort((a, b) => a - b);
  const composition: Record<Temperature, number> = { hot: 0, warm: 0, cold: 0 };
  for (const num of pool) {
    const t = byNumber.get(num)?.temperature ?? "warm";
    composition[t]++;
  }

  const drawsNote =
    input.drawsAnalyzed != null && input.drawsAnalyzed > 0
      ? ` dos últimos ${input.drawsAnalyzed} concursos`
      : "";
  const objectiveNote =
    objective === "cravar"
      ? " Objetivo Cravar: pesos achatados para cobrir o universo em vez de concentrar nas dezenas da moda."
      : objective === "faixas"
        ? " Objetivo Faixas: construção equilibrada para mirar as faixas de premiação."
        : "";
  const summary =
    `Grupo de ${pool.length} dezenas montado pela análise${drawsNote}: ` +
    `${composition.hot} quente(s), ${composition.warm} morna(s) e ${composition.cold} fria(s), ` +
    `ponderando frequência, atraso, geometria da grade e a mistura aprendida ` +
    `(equilibrado ${Math.round(mix.balanced * 100)}%, quentes ${Math.round(mix.hot * 100)}%, ` +
    `frias ${Math.round(mix.cold * 100)}%).${objectiveNote} ` +
    `A análise organiza a escolha a partir de padrões históricos — não muda a ` +
    `probabilidade de nenhuma combinação.`;

  return { pool, ranked, composition, summary };
}

export interface LooseGamesInput {
  rule: LotteryRule;
  /** Grupo do qual os jogos saem (o mesmo grupo da análise/fechamento). */
  pool: number[];
  ranked: RankedCandidate[];
  gameSize: number;
  count: number;
  objective?: GameObjective;
  random?: () => number;
}

/**
 * Jogos avulsos (garantia desligada) saindo do MESMO grupo da análise:
 * amostragem ponderada pela pontuação do ranking, com diversificação
 * entre os jogos do conjunto. É o mesmo fluxo — só não há garantia de
 * cobertura.
 */
export function buildLooseGamesFromPool(input: LooseGamesInput): number[][] {
  const { rule, gameSize, objective } = input;
  const random = input.random ?? Math.random;
  const pool = [...new Set(input.pool)].sort((a, b) => a - b);
  const count = Math.max(1, Math.floor(input.count) || 1);
  if (pool.length < gameSize) return [];

  const score = new Map(input.ranked.map((r) => [r.number, r.score]));
  const weights = pool.map((num) => ({
    number: num,
    weight: Math.max(0.05, score.get(num) ?? 0.5),
  }));

  const sample = (): number[] => {
    const bag = [...weights];
    const picked: number[] = [];
    while (picked.length < gameSize && bag.length > 0) {
      const total = bag.reduce((s, p) => s + p.weight, 0);
      let r = random() * total;
      let idx = bag.length - 1;
      for (let i = 0; i < bag.length; i++) {
        r -= bag[i].weight;
        if (r <= 0) {
          idx = i;
          break;
        }
      }
      picked.push(bag.splice(idx, 1)[0].number);
    }
    return picked.sort((a, b) => a - b);
  };

  if (count === 1) {
    // Um jogo só: as dezenas mais fortes do grupo, sem sorteio interno.
    return [
      [...pool]
        .sort(
          (a, b) =>
            (score.get(b) ?? 0) - (score.get(a) ?? 0) || a - b,
        )
        .slice(0, gameSize)
        .sort((a, b) => a - b),
    ];
  }

  const candidates: number[][] = [];
  const seen = new Set<string>();
  for (let i = 0; i < count * 40 && candidates.length < count * 10; i++) {
    const game = sample();
    const key = game.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(game);
  }
  const cap =
    objective === "cravar"
      ? Math.max(0, overlapCap(rule.totalNumbers, gameSize) - 1)
      : overlapCap(rule.totalNumbers, gameSize);
  return selectDiversified(candidates, count, (g) => g, cap);
}

// ── Otimização do conjunto (busca local / simulated annealing) ────────

export interface GameFitnessContext {
  rule: LotteryRule;
  ranked: RankedCandidate[];
  /** Faixas históricas observadas (opcionais). */
  sumMean?: number;
  evensMean?: number;
  consecutivesMean?: number;
  rangeMean?: number;
  /** Último sorteio, para o sinal de repetições. */
  lastDraw?: number[];
  repeatsMean?: number;
}

/**
 * Penalidade de popularidade: sequências longas, só datas (≤31),
 * progressões aritméticas e múltiplos redondos são muito apostados —
 * se ganharem, dividem o prêmio com mais gente. Evitar não muda a
 * chance de sair; reduz a chance de DIVIDIR.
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

const scoreMapCache = new WeakMap<RankedCandidate[], Map<number, number>>();

/** Fitness de construção de um jogo (maior = melhor construído). */
export function gameFitness(game: number[], ctx: GameFitnessContext): number {
  let score = scoreMapCache.get(ctx.ranked);
  if (!score) {
    score = new Map(ctx.ranked.map((r) => [r.number, r.score]));
    scoreMapCache.set(ctx.ranked, score);
  }
  const sorted = [...game].sort((a, b) => a - b);
  let fit = sorted.reduce((s, n) => s + (score.get(n) ?? 0.5), 0) / Math.max(sorted.length, 1);
  const scale = sorted.length / Math.max(ctx.rule.drawCount, 1);
  if (ctx.sumMean) {
    const sum = sorted.reduce((a, b) => a + b, 0);
    fit -= Math.min(Math.abs(sum - ctx.sumMean * scale) / Math.max(ctx.sumMean * scale, 1), 1) * 0.15;
  }
  if (ctx.evensMean != null) {
    const evens = sorted.filter((n) => n % 2 === 0).length;
    fit -= Math.min(Math.abs(evens - ctx.evensMean * scale) / Math.max(sorted.length, 1), 1) * 0.1;
  }
  if (ctx.consecutivesMean != null) {
    let consec = 0;
    for (let i = 1; i < sorted.length; i++) if (sorted[i] === sorted[i - 1] + 1) consec++;
    fit -= Math.min(Math.abs(consec - ctx.consecutivesMean * scale) / 5, 1) * 0.05;
  }
  if (ctx.rangeMean && sorted.length > 1) {
    const range = sorted[sorted.length - 1] - sorted[0];
    fit -= Math.min(Math.abs(range - ctx.rangeMean) / Math.max(ctx.rangeMean, 1), 1) * 0.05;
  }
  if (ctx.lastDraw?.length && ctx.repeatsMean != null) {
    const last = new Set(ctx.lastDraw);
    const repeats = sorted.filter((n) => last.has(n)).length;
    fit -= Math.min(Math.abs(repeats - ctx.repeatsMean * scale) / 5, 1) * 0.05;
  }
  fit -= popularityPenalty(sorted);
  return fit;
}

function setFitness(games: number[][], ctx: GameFitnessContext): number {
  if (games.length === 0) return -Infinity;
  let fit = games.reduce((s, g) => s + gameFitness(g, ctx), 0) / games.length;
  const cap = overlapCap(ctx.rule.totalNumbers, games[0].length);
  for (let i = 0; i < games.length; i++) {
    for (let j = i + 1; j < games.length; j++) {
      const setJ = new Set(games[j]);
      const overlap = games[i].filter((n) => setJ.has(n)).length;
      if (overlap > cap) fit -= (overlap - cap) * 0.02;
      if (overlap === games[i].length) fit -= 1; // duplicata exata
    }
  }
  return fit;
}

/**
 * Simulated annealing sobre jogos AVULSOS: troca dezenas dentro do
 * grupo para maximizar fitness de construção + diversificação e
 * minimizar popularidade. Determinístico com a seed (random injetável).
 * NUNCA aplicar sobre jogos de fechamento — mexer neles quebraria a
 * garantia verificada; no fechamento otimiza-se o GRUPO antes de cobrir.
 */
export function optimizeLooseGames(
  games: number[][],
  pool: number[],
  ctx: GameFitnessContext,
  opts: { iterations?: number; random?: () => number } = {},
): number[][] {
  const random = opts.random ?? Math.random;
  const iterations = opts.iterations ?? 400;
  let current = games.map((g) => [...g].sort((a, b) => a - b));
  let currentFit = setFitness(current, ctx);
  let best = current.map((g) => [...g]);
  let bestFit = currentFit;
  for (let it = 0; it < iterations; it++) {
    const temperature = 0.05 * (1 - it / iterations) + 0.001;
    const gi = Math.floor(random() * current.length);
    const game = current[gi];
    const outIdx = Math.floor(random() * game.length);
    const candidates = pool.filter((n) => !game.includes(n));
    if (candidates.length === 0) continue;
    const incoming = candidates[Math.floor(random() * candidates.length)];
    const next = current.map((g, i) =>
      i === gi
        ? g.map((n, j) => (j === outIdx ? incoming : n)).sort((a, b) => a - b)
        : [...g],
    );
    const nextFit = setFitness(next, ctx);
    if (nextFit >= currentFit || random() < Math.exp((nextFit - currentFit) / temperature)) {
      current = next;
      currentFit = nextFit;
      if (nextFit > bestFit) {
        best = next.map((g) => [...g]);
        bestFit = nextFit;
      }
    }
  }
  return best;
}

// ── Prêmio máximo: probabilidade exata do conjunto + retorno esperado ─

function binomialBig(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) result = (result * (n - kk + i)) / i;
  return result;
}

export interface MaxPrizeProbability {
  /** Probabilidade de pelo menos um jogo atingir a faixa máxima. */
  probability: number;
  /** true quando o cálculo é exato (sem aproximação). */
  exact: boolean;
  /** Total de combinações do sorteio, ex.: C(25,15) = 3.268.760. */
  totalCombinations: number;
  /** Combinações do sorteio cobertas pelo conjunto. */
  coveredCombinations: number;
}

/**
 * Probabilidade da faixa máxima do CONJUNTO. Exata quando os jogos têm
 * o tamanho do sorteio (cada jogo cobre 1 combinação: N distintos de
 * C(total, sorteadas)) ou com até 16 jogos maiores (inclusão-exclusão
 * sobre as combinações cobertas). Acima disso, aproximação por
 * Bonferroni de 2ª ordem, rotulada como não exata.
 */
export function maxPrizeProbability(
  rule: LotteryRule,
  games: number[][],
): MaxPrizeProbability | null {
  if (rule.id === "supersete" || games.length === 0) return null;
  const total = binomialBig(rule.totalNumbers, rule.drawCount);
  const distinct = [
    ...new Map(games.map((g) => [[...g].sort((a, b) => a - b).join(","), g])).values(),
  ];
  if (distinct.every((g) => g.length === rule.drawCount)) {
    return {
      probability: distinct.length / total,
      exact: true,
      totalCombinations: total,
      coveredCombinations: distinct.length,
    };
  }
  if (distinct.some((g) => g.length < rule.drawCount)) {
    // Jogo menor que o sorteio não cobre a faixa máxima (ex.: linhas
    // de 0 acertos da alternativa têm outra faixa principal).
    return { probability: 0, exact: true, totalCombinations: total, coveredCombinations: 0 };
  }
  const coveredBy = (subset: number[][]): number => {
    let intersection = new Set(subset[0]);
    for (const g of subset.slice(1)) {
      intersection = new Set(g.filter((n) => intersection.has(n)));
    }
    return binomialBig(intersection.size, rule.drawCount);
  };
  if (distinct.length <= 16) {
    let covered = 0;
    for (let mask = 1; mask < 1 << distinct.length; mask++) {
      const subset = distinct.filter((_, i) => mask & (1 << i));
      const bits = subset.length;
      covered += (bits % 2 === 1 ? 1 : -1) * coveredBy(subset);
    }
    return {
      probability: covered / total,
      exact: true,
      totalCombinations: total,
      coveredCombinations: covered,
    };
  }
  let covered = distinct.reduce((s, g) => s + coveredBy([g]), 0);
  for (let i = 0; i < distinct.length; i++) {
    for (let j = i + 1; j < distinct.length; j++) {
      covered -= coveredBy([distinct[i], distinct[j]]);
    }
  }
  return {
    probability: Math.max(0, covered / total),
    exact: false,
    totalCombinations: total,
    coveredCombinations: Math.max(0, covered),
  };
}

/**
 * Retorno esperado honesto de UM jogo na tabela alternativa:
 * Σ probabilidade exata da faixa × prêmio da faixa (bilhete dado).
 * null sem tabela/linha. Na oficial o rateio varia — não inventamos.
 */
export function alternativeExpectedReturn(
  rule: LotteryRule,
  gameSize: number,
  ticketValue: number,
): number | null {
  const row = getAlternativeRow(rule.id, gameSize);
  if (!row) return null;
  let ev = 0;
  for (const [hitsRaw, amount] of Object.entries(row.tiers)) {
    const p = probabilityExactlyHits(rule, gameSize, Number(hitsRaw));
    if (p == null) return null;
    ev += p * Math.min(amount * ticketValue, row.maxPrize);
  }
  return ev;
}
