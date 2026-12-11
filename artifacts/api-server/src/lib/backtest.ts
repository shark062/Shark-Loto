/**
 * Backtest walk-forward HONESTO do motor de jogos.
 *
 * Para cada concurso-alvo (dos mais recentes), gera os jogos com
 * analyzeDraws usando SOMENTE os `trainWindow` sorteios ANTERIORES a ele
 * — nunca o próprio alvo nem sorteios posteriores (sem lookahead) — e
 * confere os acertos contra o alvo. TODOS os jogos contam: não existe
 * "melhor de N" (isso inflaria o resultado; era o defeito do
 * core/backtestEngine.ts legado, que continua existindo só para o
 * ensemble interno e não é usado aqui).
 *
 * RNG semeado e determinístico (mulberry32, uma semente por concurso):
 * mesmo histórico + mesmos parâmetros = mesmo resultado, sempre. Trocar
 * o resultado do concurso-alvo não muda os jogos gerados para ele.
 *
 * HONESTIDADE: desempenho passado não prevê sorteio futuro; cada concurso
 * é independente. Os valores "esperados" são o acaso puro (PMF
 * hipergeométrica exata do formato) — é contra eles que o observado deve
 * ser lido. Se o observado ficar perto do esperado, é exatamente o que a
 * matemática prevê.
 */
import {
  analyzeDraws,
  buildWheel,
  calculateAlternativePrize,
  getAlternativeTable,
  probabilityAtLeastHits,
  probabilityExactlyHits,
  sanitizeDraws,
  suggestAnalysisPool,
  SIGNAL_PROFILES,
  type GameObjective,
  type LotteryRule,
  type SignalProfile,
} from "@workspace/lottery-engine";

export interface WalkForwardOptions {
  /** Quantos concursos recentes testar (alvos). */
  contests: number;
  /** Jogos gerados por concurso-alvo. */
  gamesPerContest: number;
  /** Dezenas por jogo. */
  gameSize: number;
  objective: GameObjective;
  /** Sorteios anteriores usados para gerar os jogos de cada alvo. */
  trainWindow: number;
  /** Semente do RNG (reprodutibilidade). */
  seed: number;
}

export interface WalkForwardResult {
  contestsTested: number;
  totalGames: number;
  /**
   * Distribuição por faixa: de minHits até drawCount (Lotomania inclui
   * também a faixa de 0 acertos, que premia). expectedGames = PMF
   * hipergeométrica exata × totalGames (null no Super Sete, cujo formato
   * de colunas independentes não é hipergeométrico).
   * Invariante: soma(distribution.games) + belowTierGames = totalGames.
   */
  distribution: Array<{ hits: number; games: number; expectedGames: number | null }>;
  /** Jogos fora de qualquer faixa premiada. */
  belowTierGames: number;
  /** Jogos em alguma faixa premiada (Lotomania: inclui 0 acertos). */
  tierGames: number;
  tierRate: number;
  /** Taxa de faixa esperada pelo acaso puro (null no Super Sete). */
  expectedTierRate: number | null;
  averageHits: number;
  /**
   * Média de acertos esperada pelo acaso: gameSize·drawCount/totalNumbers.
   * No Super Sete, calculada exatamente para a contagem por interseção de
   * dígitos usada aqui (ver expectedHitsSuperSete).
   */
  expectedAverageHits: number;
  /** Detalhe por concurso (não exposto na rota; usado em testes/auditoria). */
  perContest: Array<{ targetIndex: number; games: number[][]; hits: number[] }>;
}

/** RNG determinístico mulberry32 — mesma semente, mesma sequência. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Acertos de um jogo contra o sorteio (interseção; Super Sete: multiconjunto). */
function countHits(rule: LotteryRule, game: number[], draw: number[]): number {
  if (rule.id === "supersete") {
    // Colunas independentes e dígitos repetidos: conta a interseção de
    // multiconjuntos (quantos dígitos do jogo aparecem no sorteio, com
    // multiplicidade). A ordem das colunas não sobrevive à limpeza dos
    // sorteios, então acerto posicional não é mensurável aqui — a rota
    // avisa isso na nota.
    const remaining = new Map<number, number>();
    for (const d of draw) remaining.set(d, (remaining.get(d) ?? 0) + 1);
    let hits = 0;
    for (const g of game) {
      const left = remaining.get(g) ?? 0;
      if (left > 0) {
        hits++;
        remaining.set(g, left - 1);
      }
    }
    return hits;
  }
  const drawn = new Set(draw);
  return game.filter((n) => drawn.has(n)).length;
}

/**
 * Média de acertos esperada no Super Sete para a contagem por
 * interseção de multiconjuntos: para cada dígito d com g ocorrências no
 * jogo, E[min(g, X)] com X ~ Binomial(7, 1/10) (marginais bastam para a
 * esperança da soma). Média sobre todos os jogos gerados.
 */
function expectedHitsSuperSete(games: number[][]): number {
  if (games.length === 0) return 0;
  const binomPmf = (k: number): number => {
    // C(7,k) · 0,1^k · 0,9^(7-k)
    const c = [1, 7, 21, 35, 35, 21, 7, 1][k];
    return c * Math.pow(0.1, k) * Math.pow(0.9, 7 - k);
  };
  let total = 0;
  for (const game of games) {
    const counts = new Map<number, number>();
    for (const g of game) counts.set(g, (counts.get(g) ?? 0) + 1);
    for (const g of counts.values()) {
      let e = 0;
      for (let k = 0; k <= 7; k++) e += Math.min(g, k) * binomPmf(k);
      total += e;
    }
  }
  return total / games.length;
}

export function runWalkForwardBacktest(
  rule: LotteryRule,
  drawsNewestFirst: number[][],
  opts: WalkForwardOptions,
): WalkForwardResult {
  const draws = sanitizeDraws(rule, drawsNewestFirst);
  const trainWindow = Math.max(2, Math.floor(opts.trainWindow));
  // Só testa alvos que têm a janela completa de treino anterior.
  const contestsTested = Math.max(
    0,
    Math.min(Math.floor(opts.contests), draws.length - trainWindow),
  );
  const gamesPerContest = Math.max(1, Math.floor(opts.gamesPerContest));

  const hitsCount = new Map<number, number>();
  const perContest: WalkForwardResult["perContest"] = [];
  const allGames: number[][] = [];
  let totalHits = 0;
  let tierGames = 0;

  for (let i = 0; i < contestsTested; i++) {
    const target = draws[i];
    // SOMENTE sorteios anteriores ao alvo (índices maiores = mais antigos).
    const train = draws.slice(i + 1, i + 1 + trainWindow);
    // Semente por concurso: os jogos do alvo i dependem só do treino dele
    // e da semente — nem do alvo, nem dos sorteios mais recentes.
    const random = mulberry32((opts.seed ^ Math.imul(i + 1, 0x9e3779b9)) >>> 0);
    const analysis = analyzeDraws(rule, train, {
      gamesCount: gamesPerContest,
      gameSize: opts.gameSize,
      objective: opts.objective,
      diversify: true,
      random,
    });
    const games = analysis.suggestedGames.map((g) => g.numbers);
    const hits = games.map((g) => countHits(rule, g, target));
    for (const h of hits) {
      hitsCount.set(h, (hitsCount.get(h) ?? 0) + 1);
      totalHits += h;
      if (h >= rule.minHits || (rule.id === "lotomania" && h === 0)) tierGames++;
    }
    allGames.push(...games);
    perContest.push({ targetIndex: i, games, hits });
  }

  const totalGames = allGames.length;
  const distribution: WalkForwardResult["distribution"] = [];
  const tierHits: number[] = [];
  if (rule.id === "lotomania") tierHits.push(0);
  for (let h = rule.minHits; h <= rule.drawCount; h++) tierHits.push(h);
  for (const h of tierHits) {
    const pmf = probabilityExactlyHits(rule, opts.gameSize, h);
    distribution.push({
      hits: h,
      games: hitsCount.get(h) ?? 0,
      expectedGames: pmf === null ? null : pmf * totalGames,
    });
  }

  return {
    contestsTested,
    totalGames,
    distribution,
    belowTierGames: totalGames - tierGames,
    tierGames,
    tierRate: totalGames > 0 ? tierGames / totalGames : 0,
    expectedTierRate: probabilityAtLeastHits(rule, opts.gameSize),
    averageHits: totalGames > 0 ? totalHits / totalGames : 0,
    expectedAverageHits:
      rule.id === "supersete"
        ? expectedHitsSuperSete(allGames)
        : (opts.gameSize * rule.drawCount) / rule.totalNumbers,
    perContest,
  };
}

// ── Comparação de estratégias (mesmos concursos, sem lookahead) ────────────
// Faixas, Cravar (2 tamanhos), Fechamento e aleatório puro lado a lado,
// gerados só com os sorteios anteriores a cada alvo, RNG semeado por
// concurso+estratégia (reprodutível). TODOS os jogos contam.
//
// Custo/retorno SIMULADOS com bilhete de R$ 1,00: o retorno alternativo
// usa a tabela fixa (Lotofácil); o retorno oficial exigiria o rateio de
// cada concurso passado, que a fonte histórica não traz — fica null com
// nota honesta, nunca inventado.
export interface StrategyComparisonRow {
  id: string;
  label: string;
  gameSize: number;
  totalGames: number;
  averageHits: number;
  expectedAverageHits: number;
  tierGames: number;
  tierRate: number;
  expectedTierRate: number | null;
  distribution: Array<{ hits: number; games: number; expectedGames: number | null }>;
  /** Custo simulado: totalGames × bilhete de R$ 1,00. */
  simulatedCost: number;
  /** Retorno simulado na tabela alternativa (null sem tabela). */
  simulatedReturnAlternative: number | null;
  /** Retorno oficial: null — sem rateio histórico na fonte. */
  simulatedReturnOfficial: number | null;
  note: string | null;
}

export interface StrategyComparisonResult {
  contestsTested: number;
  strategies: StrategyComparisonRow[];
}

function summarizeStrategy(
  rule: LotteryRule,
  id: string,
  label: string,
  gameSize: number,
  games: number[][],
  hitsList: number[],
  note: string | null,
): StrategyComparisonRow {
  const totalGames = games.length;
  const totalHits = hitsList.reduce((a, b) => a + b, 0);
  const tierGames = hitsList.filter(
    (h) => h >= rule.minHits || (rule.id === "lotomania" && h === 0),
  ).length;
  const hitsCount = new Map<number, number>();
  for (const h of hitsList) hitsCount.set(h, (hitsCount.get(h) ?? 0) + 1);
  const tierHits: number[] = [];
  if (rule.id === "lotomania") tierHits.push(0);
  for (let h = rule.minHits; h <= rule.drawCount; h++) tierHits.push(h);
  const distribution = tierHits.map((h) => {
    const pmf = probabilityExactlyHits(rule, gameSize, h);
    return {
      hits: h,
      games: hitsCount.get(h) ?? 0,
      expectedGames: pmf === null ? null : pmf * totalGames,
    };
  });
  return {
    id,
    label,
    gameSize,
    totalGames,
    averageHits: totalGames > 0 ? totalHits / totalGames : 0,
    expectedAverageHits:
      rule.id === "supersete"
        ? expectedHitsSuperSete(games)
        : (gameSize * rule.drawCount) / rule.totalNumbers,
    tierGames,
    tierRate: totalGames > 0 ? tierGames / totalGames : 0,
    expectedTierRate: probabilityAtLeastHits(rule, gameSize),
    distribution,
    simulatedCost: totalGames,
    simulatedReturnAlternative: null, // preenchido pelo chamador quando há tabela
    simulatedReturnOfficial: null,
    note,
  };
}

export function runStrategyComparison(
  rule: LotteryRule,
  drawsNewestFirst: number[][],
  opts: { contests: number; gamesPerContest: number; trainWindow: number; seed: number },
): StrategyComparisonResult {
  const draws = sanitizeDraws(rule, drawsNewestFirst);
  const trainWindow = Math.max(2, Math.floor(opts.trainWindow));
  const contestsTested = Math.max(
    0,
    Math.min(Math.floor(opts.contests), draws.length - trainWindow),
  );
  const gamesPerContest = Math.max(1, Math.floor(opts.gamesPerContest));
  const hasAlternative = !!getAlternativeTable(rule.id);

  interface Acc {
    id: string;
    label: string;
    gameSize: number;
    games: number[][];
    hits: number[];
    returnAlternative: number;
    note: string | null;
  }
  const accs: Acc[] = [];
  const addAcc = (id: string, label: string, gameSize: number, note: string | null = null) => {
    const acc: Acc = { id, label, gameSize, games: [], hits: [], returnAlternative: 0, note };
    accs.push(acc);
    return acc;
  };

  const faixas = addAcc("faixas", `Faixas (${rule.minNumbers} dezenas)`, rule.minNumbers);
  const cravarSizes = [rule.minNumbers + 2, rule.minNumbers + 4].filter(
    (size) => size <= rule.totalNumbers && size > rule.minNumbers,
  );
  const cravars = cravarSizes.map((size) =>
    addAcc(`cravar-${size}`, `Cravar (${size} dezenas)`, size),
  );
  const wheelPoolSize = Math.min(rule.totalNumbers, rule.minNumbers + 3);
  const wheelCondition = rule.drawCount - 1;
  const wheelGuarantee = Math.max(1, rule.minNumbers - 2);
  const fechamento =
    rule.id !== "supersete" && rule.id !== "lotomania"
      ? addAcc(
          "fechamento",
          `Fechamento (grupo ${wheelPoolSize}, garante ${wheelGuarantee}+ se ${wheelCondition} no grupo)`,
          rule.minNumbers,
          "Grupo = dezenas mais frequentes dos sorteios anteriores a cada concurso; jogos por concurso variam com a cobertura.",
        )
      : null;
  const unificado =
    rule.id !== "supersete" && rule.id !== "lotomania"
      ? addAcc(
          "unificado",
          `Motor unificado reforçado (análise + fechamento, grupo ${wheelPoolSize})`,
          rule.minNumbers,
          "Grupo montado por todos os sinais da análise (frequência, atraso, pares/trios, geometria, janela recente, esqueleto posicional) com perfil de ponderação calibrado por walk-forward interno só com sorteios anteriores a cada alvo; cobertura com garantia verificada. Jogos por concurso variam — compare também o custo.",
        )
      : null;
  const aleatorio = addAcc("aleatorio", `Aleatório puro (${rule.minNumbers} dezenas)`, rule.minNumbers);

  const record = (acc: Acc, games: number[][], target: number[]) => {
    for (const game of games) {
      acc.games.push(game);
      acc.hits.push(countHits(rule, game, target));
      if (hasAlternative) {
        acc.returnAlternative += calculateAlternativePrize(
          rule.id,
          game,
          target,
          1,
        ).amount;
      }
    }
  };

  for (let i = 0; i < contestsTested; i++) {
    const target = draws[i];
    const train = draws.slice(i + 1, i + 1 + trainWindow);
    const seedFor = (salt: number) =>
      mulberry32((opts.seed ^ Math.imul(i + 1, 0x9e3779b9) ^ Math.imul(salt, 0x85ebca6b)) >>> 0);

    const generate = (objective: GameObjective, gameSize: number, salt: number) =>
      analyzeDraws(rule, train, {
        gamesCount: gamesPerContest,
        gameSize,
        objective,
        diversify: true,
        random: seedFor(salt),
      }).suggestedGames.map((g) => g.numbers);

    record(faixas, generate("faixas", rule.minNumbers, 1), target);
    cravars.forEach((acc, idx) =>
      record(acc, generate("cravar", cravarSizes[idx], 2 + idx), target),
    );

    if (fechamento) {
      // Grupo pelas frequências do TREINO (anterior ao alvo) — sem lookahead.
      const freq = new Map<number, number>();
      for (const draw of train) {
        for (const n of draw) freq.set(n, (freq.get(n) ?? 0) + 1);
      }
      const pool = Array.from(
        { length: rule.totalNumbers },
        (_, idx) => rule.startNumber + idx,
      )
        .sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0) || a - b)
        .slice(0, wheelPoolSize)
        .sort((a, b) => a - b);
      const wheel = buildWheel({
        pool,
        gameSize: rule.minNumbers,
        guaranteeHits: wheelGuarantee,
        conditionHits: wheelCondition,
        maxGames: 30,
      });
      if (!("error" in wheel)) record(fechamento, wheel.games, target);
    }

    if (unificado) {
      // Calibração do perfil de sinais: walk-forward INTERNO usando só
      // o treino (anterior ao alvo) — para cada perfil, monta o grupo
      // com os sorteios anteriores a cada concurso de calibração e
      // conta quantas sorteadas caíram no grupo. Sem lookahead.
      const calibTargets = Math.min(8, Math.max(0, train.length - 12));
      let bestProfile: SignalProfile = "equilibrado";
      let bestScore = -Infinity;
      for (const profile of SIGNAL_PROFILES) {
        let score = 0;
        for (let c = 0; c < calibTargets; c++) {
          const calibTrain = train.slice(c + 1, c + 1 + 20);
          if (calibTrain.length < 10) continue;
          const calibAnalysis = analyzeDraws(rule, calibTrain, { gamesCount: 0 });
          const calibPool = suggestAnalysisPool({
            rule,
            frequencies: calibAnalysis.frequencies,
            poolSize: wheelPoolSize,
            objective: "faixas",
            grid: calibAnalysis.grid,
            pairs: calibAnalysis.pairs,
            triples: calibAnalysis.triples,
            recentShifts: [
              ...calibAnalysis.recentWindow.heated,
              ...calibAnalysis.recentWindow.cooled,
            ],
            positional: calibAnalysis.positional,
            signalProfile: profile,
          }).pool;
          const poolSet = new Set(calibPool);
          score += train[c].filter((n) => poolSet.has(n)).length;
        }
        if (score > bestScore) {
          bestScore = score;
          bestProfile = profile;
        }
      }
      const analysis = analyzeDraws(rule, train, { gamesCount: 0 });
      const pool = suggestAnalysisPool({
        rule,
        frequencies: analysis.frequencies,
        poolSize: wheelPoolSize,
        objective: "faixas",
        grid: analysis.grid,
        pairs: analysis.pairs,
        triples: analysis.triples,
        recentShifts: [
          ...analysis.recentWindow.heated,
          ...analysis.recentWindow.cooled,
        ],
        positional: analysis.positional,
        signalProfile: bestProfile,
      }).pool;
      const wheel = buildWheel({
        pool,
        gameSize: rule.minNumbers,
        guaranteeHits: wheelGuarantee,
        conditionHits: wheelCondition,
        maxGames: 30,
      });
      if (!("error" in wheel)) record(unificado, wheel.games, target);
    }

    // Aleatório puro: referência do acaso, mesma seed-base por concurso.
    const random = seedFor(99);
    const randomGames: number[][] = [];
    for (let g = 0; g < gamesPerContest; g++) {
      const universe = Array.from(
        { length: rule.totalNumbers },
        (_, idx) => rule.startNumber + idx,
      );
      for (let s = universe.length - 1; s > 0; s--) {
        const j = Math.floor(random() * (s + 1));
        [universe[s], universe[j]] = [universe[j], universe[s]];
      }
      randomGames.push(
        universe.slice(0, rule.minNumbers).sort((a, b) => a - b),
      );
    }
    record(aleatorio, randomGames, target);
  }

  return {
    contestsTested,
    strategies: accs.map((acc) => {
      const row = summarizeStrategy(
        rule,
        acc.id,
        acc.label,
        acc.gameSize,
        acc.games,
        acc.hits,
        acc.note,
      );
      row.simulatedReturnAlternative = hasAlternative
        ? Math.round(acc.returnAlternative * 100) / 100
        : null;
      return row;
    }),
  };
}
