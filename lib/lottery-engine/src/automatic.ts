/**
 * Motor AUTOMÁTICO: análise + cobertura decidindo sozinhos.
 *
 * Pedido do Alex: "tem que ser de forma automática... na hora que
 * estiver fazendo análise a função já entra em ação e pega a melhor
 * opção". Zero decisão manual no caminho principal: ao abrir o
 * gerador, o sistema calibra o perfil de sinais por backtest
 * walk-forward, avalia configurações candidatas (objetivo, tamanho do
 * grupo, dezenas por jogo, condição/garantia do fechamento ou jogos
 * avulsos, quantidade de jogos) dentro do orçamento e escolhe a de
 * melhor custo-benefício pelo critério objetivo:
 *
 *   maior probabilidade de pelo menos uma faixa premiada por real gasto,
 *   com garantia de cobertura verificada quando houver fechamento.
 *
 * A probabilidade de "pelo menos um jogo em faixa premiada" do conjunto
 * é estimada por simulação determinística (seed fixa, mesmos sorteios
 * simulados para todas as candidatas — números aleatórios comuns), o
 * que torna a comparação justa e reproduzível com os mesmos dados.
 *
 * HONESTIDADE: automático otimiza construção e custo-benefício. Não
 * prevê sorteio nem muda a chance de cada jogo — cada combinação tem
 * a mesma probabilidade. A análise só organiza a escolha do grupo a
 * partir de padrões históricos.
 */
import { analyzeDraws } from "./engine";
import { getUniverseNumbers, type LotteryRule } from "./rules";
import {
  probabilityAtLeastHits,
  type GameObjective,
} from "./strategy";
import {
  buildWheel,
  wheelConditionProbability,
  type WheelResult,
} from "./wheeling";
import {
  alternativeExpectedReturn,
  buildLooseGamesFromPool,
  maxPrizeProbability,
  optimizeLooseGames,
  suggestAnalysisPool,
  SIGNAL_PROFILES,
  type MaxPrizeProbability,
  type PoolSuggestion,
  type SignalProfile,
} from "./unified";
import type { LearningState } from "./learning";
import type {
  CoOccurrence,
  FrequencyEntry,
  GridStats,
  RecentWindowShift,
} from "./types";

/** Orçamento padrão sensato (R$) quando o usuário não mexe em nada. */
export const DEFAULT_AUTO_BUDGET = 30;

/** RNG determinístico (mulberry32) — mesma seed, mesmos sorteios simulados. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const kk = Math.min(k, n - k);
  let result = 1;
  for (let i = 1; i <= kk; i++) result = (result * (n - kk + i)) / i;
  return result;
}

/**
 * Custo de UM jogo. Na oficial, o preço cresce combinatoriamente com
 * as dezenas extras (um jogo de 16 dezenas na Lotofácil custa 16× o
 * de 15) — ignorar isso faria o automático "achar" que dezena extra
 * é grátis. Na alternativa o bilhete é fixo (a tabela já precifica o
 * tamanho), então o custo é o valor do bilhete.
 */
export function automaticGameCost(
  rule: LotteryRule,
  gameSize: number,
  unitPrice: number,
  checkMode: "official" | "alternative",
): number {
  if (checkMode === "alternative") return unitPrice;
  const factor =
    binomial(gameSize, rule.minNumbers) /
    Math.max(1, binomial(rule.minNumbers, rule.minNumbers));
  return unitPrice * Math.max(1, factor);
}

export interface AutomaticInput {
  rule: LotteryRule;
  frequencies: FrequencyEntry[];
  /** Sorteios históricos (mais recente primeiro) p/ calibrar o perfil. */
  draws?: number[][];
  mix?: LearningState["mix"];
  grid?: GridStats;
  drawsAnalyzed?: number;
  pairs?: CoOccurrence[];
  triples?: CoOccurrence[];
  recentShifts?: RecentWindowShift[];
  positional?: number[];
  /** Orçamento total em R$ (padrão DEFAULT_AUTO_BUDGET). */
  budget?: number;
  /** Preço do jogo padrão / bilhete alternativo, em R$. */
  unitPrice?: number;
  checkMode?: "official" | "alternative";
  /** Sinais para otimizar jogos avulsos (opcionais). */
  fitness?: {
    sumMean?: number;
    evensMean?: number;
    consecutivesMean?: number;
    rangeMean?: number;
    repeatsMean?: number;
  };
}

export interface AutomaticConfig {
  objective: GameObjective;
  signalProfile: SignalProfile;
  poolSize: number;
  gameSize: number;
  /** true = fechamento com garantia verificada; false = jogos avulsos. */
  guaranteed: boolean;
  conditionHits: number | null;
  guaranteeHits: number | null;
}

export interface AutomaticDecision {
  config: AutomaticConfig;
  pool: number[];
  games: number[][];
  wheel: WheelResult | null;
  /** Custo total estimado em R$ (sempre <= orçamento). */
  totalCost: number;
  budget: number;
  /** P(ao menos um jogo em faixa premiada), estimada por simulação. */
  probabilityAnyPrize: number;
  /** Critério de escolha: probabilidade de faixa premiada por real. */
  prizeProbabilityPerReal: number;
  maxPrize: MaxPrizeProbability | null;
  /** Retorno esperado do conjunto na alternativa (null na oficial). */
  expectedReturn: number | null;
  conditionProbability: number | null;
  /** Quantas configurações candidatas foram avaliadas. */
  candidatesEvaluated: number;
  /** Explicação da escolha em uma frase simples. */
  explanation: string;
  /** Resumo honesto da análise que montou o grupo. */
  summary: string;
  suggestion: PoolSuggestion;
}

/**
 * Calibra o perfil de sinais por backtest walk-forward: para cada
 * perfil, monta o grupo usando só sorteios anteriores a cada concurso
 * de calibração e conta quantas sorteadas caíram no grupo. Sem
 * histórico suficiente, o perfil equilibrado é o padrão honesto.
 */
export function calibrateSignalProfile(
  rule: LotteryRule,
  draws: number[][] | undefined,
  poolSize: number,
): SignalProfile {
  if (!draws || draws.length < 22) return "equilibrado";
  const calibTargets = Math.min(5, draws.length - 21);
  let best: SignalProfile = "equilibrado";
  let bestScore = -Infinity;
  for (const profile of SIGNAL_PROFILES) {
    let score = 0;
    for (let c = 0; c < calibTargets; c++) {
      const train = draws.slice(c + 1, c + 21);
      const analysis = analyzeDraws(rule, train, { gamesCount: 0 });
      const pool = suggestAnalysisPool({
        rule,
        frequencies: analysis.frequencies,
        poolSize,
        objective: "faixas",
        grid: analysis.grid,
        pairs: analysis.pairs,
        triples: analysis.triples,
        recentShifts: [
          ...analysis.recentWindow.heated,
          ...analysis.recentWindow.cooled,
        ],
        positional: analysis.positional,
        signalProfile: profile,
      }).pool;
      const poolSet = new Set(pool);
      score += draws[c].filter((n) => poolSet.has(n)).length;
    }
    if (score > bestScore) {
      bestScore = score;
      best = profile;
    }
  }
  return best;
}

const SIMULATED_DRAWS = 2500;
const SIMULATION_SEED = 20261211;

/** Sorteios simulados determinísticos, compartilhados entre candidatas. */
function simulatedDraws(rule: LotteryRule): number[][] {
  const random = seededRandom(SIMULATION_SEED);
  const universe = getUniverseNumbers(rule);
  const draws: number[][] = [];
  for (let d = 0; d < SIMULATED_DRAWS; d++) {
    if (rule.id === "supersete") {
      // 7 colunas independentes, dígitos podem repetir.
      draws.push(
        Array.from({ length: rule.drawCount }, () =>
          Math.floor(random() * 10),
        ),
      );
      continue;
    }
    const bag = [...universe];
    for (let i = 0; i < rule.drawCount; i++) {
      const j = i + Math.floor(random() * (bag.length - i));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    draws.push(bag.slice(0, rule.drawCount));
  }
  return draws;
}

/**
 * P(pelo menos um jogo em faixa premiada) do conjunto, estimada nos
 * sorteios simulados. Lotomania: 0 acertos também é faixa premiada.
 */
export function probabilityAnyPrizeTier(
  rule: LotteryRule,
  games: number[][],
  draws: number[][],
): number {
  if (games.length === 0 || draws.length === 0) return 0;
  // Caminho rápido por máscara de bits (universo até 31 dezenas:
  // Lotofácil, Dia de Sorte) — a simulação roda no celular.
  if (rule.id !== "supersete" && rule.totalNumbers <= 31) {
    const maskOf = (nums: number[]) =>
      nums.reduce((m, n) => m | (1 << (n - rule.startNumber)), 0);
    const gameMasks = games.map(maskOf);
    let hitDraws = 0;
    for (const draw of draws) {
      const drawMask = maskOf(draw);
      let any = false;
      for (const gm of gameMasks) {
        let x = gm & drawMask;
        let count = 0;
        while (x) {
          x &= x - 1;
          count++;
        }
        if (count >= rule.minHits) {
          any = true;
          break;
        }
      }
      if (any) hitDraws++;
    }
    return hitDraws / draws.length;
  }
  const gameSets = games.map((g) => new Set(g));
  let hits = 0;
  for (const draw of draws) {
    let any = false;
    for (let gi = 0; gi < games.length && !any; gi++) {
      let count = 0;
      if (rule.id === "supersete") {
        const game = games[gi];
        for (let i = 0; i < Math.min(game.length, draw.length); i++) {
          if (game[i] === draw[i]) count++;
        }
      } else {
        const set = gameSets[gi];
        for (const n of draw) if (set.has(n)) count++;
      }
      if (count >= rule.minHits || (rule.id === "lotomania" && count === 0)) {
        any = true;
      }
    }
    if (any) hits++;
  }
  return hits / draws.length;
}

interface Candidate {
  config: AutomaticConfig;
  suggestion: PoolSuggestion;
  games: number[][];
  wheel: WheelResult | null;
  totalCost: number;
  probabilityAnyPrize: number;
  perReal: number;
  key: string;
}

/**
 * Decide e monta os jogos automaticamente. Determinístico: mesmos
 * dados + mesmo orçamento = mesma decisão e mesmos jogos.
 */
export function decideAutomaticGames(
  input: AutomaticInput,
): AutomaticDecision {
  const { rule } = input;
  const budget = Math.max(
    0.01,
    Number.isFinite(input.budget) && (input.budget ?? 0) > 0
      ? (input.budget as number)
      : DEFAULT_AUTO_BUDGET,
  );
  const unitPrice =
    Number.isFinite(input.unitPrice) && (input.unitPrice ?? 0) > 0
      ? (input.unitPrice as number)
      : 1;
  const checkMode = input.checkMode ?? "official";
  const wheelApplicable = rule.id !== "supersete" && rule.id !== "lotomania";
  const draws = simulatedDraws(rule);

  const basePoolSize = Math.min(rule.totalNumbers, rule.minNumbers + 3);
  const signalProfile = calibrateSignalProfile(rule, input.draws, basePoolSize);

  const suggestionFor = (
    poolSize: number,
    objective: GameObjective,
  ): PoolSuggestion =>
    suggestAnalysisPool({
      rule,
      frequencies: input.frequencies,
      poolSize,
      objective,
      mix: input.mix,
      grid: input.grid,
      drawsAnalyzed: input.drawsAnalyzed,
      pairs: input.pairs,
      triples: input.triples,
      recentShifts: input.recentShifts,
      positional: input.positional,
      signalProfile,
    });

  const candidates: Candidate[] = [];
  const consider = (
    config: AutomaticConfig,
    suggestion: PoolSuggestion,
    games: number[][],
    wheel: WheelResult | null,
  ) => {
    if (games.length === 0) return;
    const costPerGame = automaticGameCost(
      rule,
      config.gameSize,
      unitPrice,
      checkMode,
    );
    const totalCost = games.length * costPerGame;
    if (totalCost > budget + 1e-9) return;
    const probability = probabilityAnyPrizeTier(rule, games, draws);
    candidates.push({
      config,
      suggestion,
      games,
      wheel,
      totalCost,
      probabilityAnyPrize: probability,
      perReal: probability / Math.max(totalCost, 0.01),
      key: [
        config.objective,
        config.poolSize,
        config.gameSize,
        config.guaranteed ? "fechamento" : "avulsos",
        config.conditionHits ?? "-",
        config.guaranteeHits ?? "-",
        games.length,
      ].join(":"),
    });
  };

  const gameSizes = [rule.minNumbers];
  // Dezena extra só entra como candidata na alternativa (bilhete
  // fixo). Na oficial ela custa combinatoriamente mais (16x na
  // Lotofácil) e nunca vence no critério por real — avaliar seria
  // gastar o celular do usuário à toa.
  if (checkMode === "alternative" && rule.maxNumbers > rule.minNumbers) {
    gameSizes.push(rule.minNumbers + 1);
  }

  for (const objective of ["faixas", "cravar"] as GameObjective[]) {
    for (const gameSize of gameSizes) {
      const costPerGame = automaticGameCost(rule, gameSize, unitPrice, checkMode);
      const maxGames = Math.min(60, Math.floor(budget / costPerGame));
      if (maxGames < 1) continue;
      const poolSizes = [gameSize + 2, gameSize + 3].filter(
        (p) => p <= Math.min(rule.totalNumbers, 30) && p > gameSize,
      );
      for (const poolSize of poolSizes) {
        const suggestion = suggestionFor(poolSize, objective);
        const pool = suggestion.pool;

        // Fechamento com garantia verificada (condições sensatas).
        if (wheelApplicable) {
          const combos: Array<[number, number]> = [
            [rule.drawCount - 1, gameSize - 2],
            [rule.drawCount, gameSize - 2],
          ];
          const seenCombo = new Set<string>();
          for (const [condition, guarantee] of combos) {
            const comboKey = `${condition}:${guarantee}`;
            if (seenCombo.has(comboKey)) continue;
            seenCombo.add(comboKey);
            if (guarantee < rule.minHits || guarantee > gameSize) continue;
            if (condition < guarantee || condition > poolSize) continue;
            const wheel = buildWheel({
              pool,
              gameSize,
              guaranteeHits: guarantee,
              conditionHits: condition,
              maxGames,
            });
            // Só entra candidata com garantia REAL verificada.
            if ("error" in wheel || !wheel.guaranteed) continue;
            consider(
              {
                objective,
                signalProfile,
                poolSize,
                gameSize,
                guaranteed: true,
                conditionHits: condition,
                guaranteeHits: guarantee,
              },
              suggestion,
              wheel.games,
              wheel,
            );
          }
        }

        // Jogos avulsos do mesmo grupo, otimizados e diversificados.
        const looseCount = Math.min(maxGames, 30);
        const loose = buildLooseGamesFromPool({
          rule,
          pool,
          ranked: suggestion.ranked,
          gameSize,
          count: looseCount,
          objective,
          random: seededRandom(SIMULATION_SEED + poolSize * 100 + gameSize),
        });
        // Na avaliação, jogos avulsos sem otimização (a otimização muda
        // construção, não a distribuição de acertos do grupo); só a
        // configuração vencedora é otimizada, no fim.
        const optimized = loose;
        consider(
          {
            objective,
            signalProfile,
            poolSize,
            gameSize,
            guaranteed: false,
            conditionHits: null,
            guaranteeHits: null,
          },
          suggestion,
          optimized,
          null,
        );
      }
    }
  }

  if (candidates.length === 0) {
    // Orçamento menor que um jogo: entrega 1 jogo padrão do grupo da
    // análise (custo pode passar do orçamento — dito na explicação).
    const suggestion = suggestionFor(basePoolSize, "faixas");
    const games = buildLooseGamesFromPool({
      rule,
      pool: suggestion.pool,
      ranked: suggestion.ranked,
      gameSize: rule.minNumbers,
      count: 1,
      objective: "faixas",
      random: seededRandom(SIMULATION_SEED),
    });
    const totalCost = automaticGameCost(rule, rule.minNumbers, unitPrice, checkMode);
    const probability = probabilityAnyPrizeTier(rule, games, draws);
    return {
      config: {
        objective: "faixas",
        signalProfile,
        poolSize: basePoolSize,
        gameSize: rule.minNumbers,
        guaranteed: false,
        conditionHits: null,
        guaranteeHits: null,
      },
      pool: suggestion.pool,
      games,
      wheel: null,
      totalCost,
      budget,
      probabilityAnyPrize: probability,
      prizeProbabilityPerReal: probability / Math.max(totalCost, 0.01),
      maxPrize: maxPrizeProbability(rule, games),
      expectedReturn:
        checkMode === "alternative"
          ? (alternativeExpectedReturn(rule, rule.minNumbers, unitPrice) ?? 0) *
            games.length
          : null,
      conditionProbability: null,
      candidatesEvaluated: 0,
      explanation:
        "O orçamento não cobre nem um jogo completo, então montei 1 jogo " +
        "padrão do grupo da análise — aumente o orçamento para o motor " +
        "comparar configurações com cobertura.",
      summary: suggestion.summary,
      suggestion,
    };
  }

  // Melhor custo-benefício DENTRO do orçamento: sem piso de gasto, o
  // critério "por real" degenera para 1 jogo só (retorno decrescente),
  // o que desperdiça o orçamento que o usuário definiu. Primeiro
  // filtramos configurações que usam o orçamento de forma sensata
  // (>= 70% dele; se nenhuma chega lá, >= 70% do maior gasto possível),
  // depois vence a maior probabilidade de faixa por real. Desempate
  // determinístico: menor custo, depois chave da configuração.
  const maxCost = Math.max(...candidates.map((c) => c.totalCost));
  const floor = Math.min(0.7 * budget, 0.7 * maxCost);
  const eligible = candidates.filter((c) => c.totalCost >= floor - 1e-9);
  eligible.sort(
    (a, b) =>
      b.perReal - a.perReal ||
      a.totalCost - b.totalCost ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  const best = eligible[0];
  const { config } = best;
  if (!best.wheel) {
    best.games = optimizeLooseGames(
      best.games,
      best.suggestion.pool,
      {
        rule,
        ranked: best.suggestion.ranked,
        sumMean: input.fitness?.sumMean,
        evensMean: input.fitness?.evensMean,
        consecutivesMean: input.fitness?.consecutivesMean,
        rangeMean: input.fitness?.rangeMean,
        repeatsMean: input.fitness?.repeatsMean,
      },
      { random: seededRandom(SIMULATION_SEED + 7) },
    );
  }

  const guaranteeNote = config.guaranteed
    ? `com garantia ${config.guaranteeHits}+ se ${config.conditionHits} caírem no grupo`
    : "com jogos avulsos otimizados do grupo";
  const explanation =
    `Escolhi sozinho grupo de ${config.poolSize} dezenas ${guaranteeNote} ` +
    `(${best.games.length} jogos de ${config.gameSize} dezenas, objetivo ` +
    `${config.objective === "cravar" ? "Cravar" : "Faixas"}, perfil ` +
    `${config.signalProfile}) porque, entre ${candidates.length} ` +
    `configurações avaliadas dentro do orçamento, é a maior probabilidade ` +
    `de faixa premiada por real gasto.`;

  return {
    config,
    pool: best.suggestion.pool,
    games: best.games,
    wheel: best.wheel,
    totalCost: best.totalCost,
    budget,
    probabilityAnyPrize: best.probabilityAnyPrize,
    prizeProbabilityPerReal: best.perReal,
    maxPrize: maxPrizeProbability(rule, best.games),
    expectedReturn:
      checkMode === "alternative"
        ? (alternativeExpectedReturn(rule, config.gameSize, unitPrice) ?? 0) *
          best.games.length
        : null,
    conditionProbability:
      best.wheel != null
        ? wheelConditionProbability(
            rule,
            best.wheel.pool.length,
            best.wheel.conditionHits,
          )
        : null,
    candidatesEvaluated: candidates.length,
    explanation,
    summary: best.suggestion.summary,
    suggestion: best.suggestion,
  };
}

/** Probabilidade de faixa de um jogo só (referência honesta na tela). */
export function singleGamePrizeProbability(
  rule: LotteryRule,
  gameSize: number,
): number | null {
  return probabilityAtLeastHits(rule, gameSize);
}
