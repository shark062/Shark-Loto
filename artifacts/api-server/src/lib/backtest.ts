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
  probabilityAtLeastHits,
  probabilityExactlyHits,
  sanitizeDraws,
  type GameObjective,
  type LotteryRule,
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
