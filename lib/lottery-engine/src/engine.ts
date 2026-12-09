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
  type SuggestedGame,
  type Temperature,
} from "./types";
import { gameOverlap, overlapCap } from "./strategy";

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
    const cleaned = allowRepeats ? [...nums].sort((a, b) => a - b) : [...new Set(nums)].sort((a, b) => a - b);
    if (cleaned.length === rule.drawCount) out.push(cleaned);
  }
  return out;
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

  const pools: Record<GameLogic, Array<{ number: number; weight: number }>> = {
    balanced: numbers.map((num) => {
      const f = freq.get(num)!;
      // Frequência perto da média + recente + pequeno bônus por atraso.
      const freqScore = 1 + Math.max(-0.5, Math.min(0.5, f.deviation));
      const recScore = 1 + (f.recentWeighted / 10) * 0.5;
      const delayScore = 1 + Math.min(f.delay, 10) * 0.02;
      return { number: num, weight: flatten(freqScore * recScore * delayScore) };
    }),
    hot: numbers.map((num) => {
      const f = freq.get(num)!;
      return { number: num, weight: flatten(f.temperature === "hot" ? 2 + f.recentWeighted : f.temperature === "warm" ? 1 : 0.25) };
    }),
    cold: numbers.map((num) => {
      const f = freq.get(num)!;
      return { number: num, weight: flatten(f.temperature === "cold" ? 2 + Math.min(f.delay, 15) * 0.15 : f.temperature === "warm" ? 1 : 0.25) };
    }),
  };

  const objectiveNote =
    objective === "faixas"
      ? " Objetivo: faixas de premiação — construção equilibrada; a probabilidade é a do formato, igual para qualquer jogo deste tamanho."
      : objective === "cravar"
        ? " Objetivo: cobrir todas as sorteadas dentro do jogo — pesos achatados para cobrir o universo e jogos menos sobrepostos; isso não muda a probabilidade, que depende só da quantidade de dezenas."
        : "";

  const explanations: Record<GameLogic, string> = {
    balanced: `Mistura números com frequência perto da média histórica, alguns quentes recentes e poucos atrasados, com soma e paridade dentro das faixas observadas nos últimos ${analysis.drawsAnalyzed} concursos.${objectiveNote}`,
    hot: `Prioriza as dezenas com maior frequência recente nos últimos concursos, mantendo soma e paridade dentro das faixas observadas.${objectiveNote}`,
    cold: `Prioriza as dezenas há mais concursos sem sair, mantendo soma e paridade dentro das faixas observadas.${objectiveNote}`,
  };

  function evensOf(game: number[]): number {
    return game.filter((n) => n % 2 === 0).length;
  }

  function fitScore(game: number[]): number {
    const sum = game.reduce((a, b) => a + b, 0);
    const sumTarget = analysis.sums.mean * scale;
    const sumSpan = Math.max(sumHi - sumLo, 1);
    const evTarget = analysis.parity.meanEvens * scale;
    const evSpan = Math.max(evHi - evLo, 1);
    const sumFit = 1 - Math.min(Math.abs(sum - sumTarget) / sumSpan, 1);
    const evFit = 1 - Math.min(Math.abs(evensOf(game) - evTarget) / evSpan, 1);
    return Math.round(((sumFit + evFit) / 2) * 100) / 100;
  }

  function inObservedRanges(game: number[], strict: boolean): boolean {
    const sum = game.reduce((a, b) => a + b, 0);
    const ev = evensOf(game);
    if (strict) return sum >= sumLo && sum <= sumHi && ev >= evLo && ev <= evHi;
    return sum >= sumMin && sum <= sumMax && ev >= 0 && ev <= size;
  }

  // Diversificação: teto de sobreposição par a par contra os jogos já
  // escolhidos (overlapCap; cravar aperta 1 a mais). O teto relaxa nas
  // tentativas finais para nunca travar nem devolver jogo inválido —
  // diversificar evita jogos quase iguais, não muda probabilidade.
  const baseCap = overlapCap(rule.totalNumbers, size);
  const cap = objective === "cravar" ? Math.max(0, baseCap - 1) : baseCap;
  const diversify = options.diversify === true;

  function makeGame(logic: GameLogic, chosenSoFar: number[][]): SuggestedGame {
    let best: number[] | null = null;
    let bestFit = -1;
    let bestWithinCap: number[] | null = null;
    let bestWithinCapFit = -1;
    const seenKeys = new Set(chosenSoFar.map((g) => g.join(",")));
    for (let attempt = 0; attempt < 200; attempt++) {
      const strict = attempt < 120;
      // Relaxamento progressivo do teto: cap até a tentativa 159,
      // cap+1 até 179, cap+2 depois (sempre respeitando duplicata exata
      // enquanto houver alternativa no universo).
      const effectiveCap = !diversify
        ? size
        : attempt < 160
          ? cap
          : attempt < 180
            ? cap + 1
            : cap + 2;
      let candidate: number[];
      if (allowRepeats) {
        // Super Sete: cada coluna é independente — dígitos podem repetir.
        const pool = pools[logic];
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
        candidate.sort((a, b) => a - b);
      } else {
        candidate = weightedSample(pools[logic], size, random);
      }
      // Antes de relaxar o teto (tentativa 160), prefere o melhor
      // candidato já visto DENTRO do teto — relaxar é último recurso.
      if (diversify && attempt === 160 && bestWithinCap) {
        return {
          numbers: bestWithinCap,
          logic,
          explanation: explanations[logic],
          fitScore: fitScore(bestWithinCap),
        };
      }
      if (candidate.length !== size) continue;
      const isDuplicate = seenKeys.has(candidate.join(","));
      const withinCap =
        !diversify ||
        chosenSoFar.every((sel) => gameOverlap(sel, candidate) <= effectiveCap);
      if (!isDuplicate && withinCap && inObservedRanges(candidate, strict)) {
        return { numbers: candidate, logic, explanation: explanations[logic], fitScore: fitScore(candidate) };
      }
      const fit = fitScore(candidate);
      if (!isDuplicate && withinCap && fit > bestWithinCapFit) {
        bestWithinCapFit = fit;
        bestWithinCap = candidate;
      }
      if (fit > bestFit) {
        bestFit = fit;
        best = candidate;
      }
    }
    const fallback = bestWithinCap ?? best ?? weightedSample(pools[logic], size, random);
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
  // teto de sobreposição quando diversify está ligado).
  const games: SuggestedGame[] = [];
  for (const logic of picked) {
    games.push(makeGame(logic, games.map((g) => g.numbers)));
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
  if (numbers.length !== rule.minNumbers) {
    issues.push(`O jogo deve ter ${rule.minNumbers} dezenas (tem ${numbers.length}).`);
  }
  const outOfRange = numbers.filter((n) => !Number.isInteger(n) || n < min || n > max);
  if (outOfRange.length) issues.push(`Dezenas fora do universo ${min}–${max}: ${outOfRange.join(", ")}.`);
  if (rule.id !== "supersete" && new Set(numbers).size !== numbers.length) {
    issues.push("O jogo tem dezenas repetidas.");
  }
  if (analysis && analysis.drawsAnalyzed >= 2 && numbers.length === rule.minNumbers) {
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
