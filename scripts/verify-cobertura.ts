/**
 * Verificação de diversificação + cobertura de TODO o volante na leva.
 *
 * Contexto (2026-12-11): o Alex gerou 10 jogos de Lotofácil de uma vez e
 * todos repetiam as mesmas dezenas — sobreposição média medida 9,3 entre
 * pares, núcleo em 9 de 10 jogos, dezena em 1 só. Causas corrigidas:
 * teto de sobreposição com folga (+1), primeiro candidato válido aceito,
 * seleção final só por ranking de fitness, filtro Jaccard frouxo e
 * cobertura que parava ao tocar o volante uma vez.
 *
 * Este teste mede levas reais dos três caminhos de geração e exige
 * sobreposição média bem abaixo dos 9,3 e frequência equilibrada.
 * Mínimo teórico da média com frequência perfeita (6× cada dezena):
 * 25·C(6,2)/C(10,2) = 8,33 — não existe média abaixo disso com
 * 10 jogos de 15 dezenas em 25; a meta é chegar perto.
 *
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-cobertura.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-cobertura.mjs
 *        && node /tmp/verify-cobertura.mjs   (a partir da raiz do repo)
 */
import {
  analyzeDraws,
  gameOverlap,
  getLotteryRule,
  overlapCap,
  rankGamesByConstruction,
  selectDiversified,
} from "@workspace/lottery-engine";
import { gerarJogosMaster } from "../artifacts/api-server/src/core/sharkEngine";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name} ${detail}`);
  }
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const rule = getLotteryRule("lotofacil")!;

// Histórico sintético determinístico (mecânica, não previsão).
const draws: number[][] = [];
{
  let seed = 987654321;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let c = 0; c < 60; c++) {
    const universe = range(1, 25);
    for (let i = universe.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [universe[i], universe[j]] = [universe[j], universe[i]];
    }
    draws.push(universe.slice(0, 15).sort((a, b) => a - b));
  }
}
const mulberry = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function stats(games: number[][], totalNumbers: number, start = 1) {
  const ov: number[] = [];
  for (let i = 0; i < games.length; i++)
    for (let j = i + 1; j < games.length; j++)
      ov.push(gameOverlap(games[i], games[j]));
  const freq = new Map(
    range(start, start + totalNumbers - 1).map((n) => [n, 0]),
  );
  for (const g of games)
    for (const n of new Set(g)) freq.set(n, (freq.get(n) ?? 0) + 1);
  const f = [...freq.values()];
  const meanFreq = f.reduce((a, b) => a + b, 0) / f.length;
  return {
    meanOv: ov.reduce((a, b) => a + b, 0) / ov.length,
    maxOv: Math.max(...ov),
    freqMin: Math.min(...f),
    freqMax: Math.max(...f),
    uncovered: f.filter((x) => x === 0).length,
    freqStd: Math.sqrt(
      f.reduce((s, x) => s + (x - meanFreq) ** 2, 0) / f.length,
    ),
  };
}

function aggregate(runs: Array<ReturnType<typeof stats>>) {
  const keys = ["meanOv", "maxOv", "freqMin", "freqMax", "uncovered", "freqStd"] as const;
  const out = {} as Record<(typeof keys)[number], number>;
  for (const k of keys)
    out[k] = runs.reduce((s, r) => s + r[k], 0) / runs.length;
  return out;
}
const fmt = (a: ReturnType<typeof aggregate>) =>
  Object.fromEntries(Object.entries(a).map(([k, v]) => [k, +v.toFixed(2)]));

// ── Teto apertado, calibrado por modalidade/tamanho ─────────────────────
check(
  "teto Lotofácil 15/25 = 9 (sem folga; era 10)",
  overlapCap(25, 15) === 9,
  String(overlapCap(25, 15)),
);
check(
  "tetos por modalidade: Mega 6/60=1, Lotofácil 19/25=15, Lotomania 50/100=25",
  overlapCap(60, 6) === 1 && overlapCap(25, 19) === 15 && overlapCap(100, 50) === 25,
);
check(
  "teto nunca abaixo do mínimo geométrico (20/25 → 15)",
  overlapCap(25, 20) === 16 && overlapCap(25, 25) === 25,
);

// ── Caminho 1: motor direto, leva de 10 ─────────────────────────────────
{
  const runs = [];
  for (let s = 1; s <= 12; s++) {
    const a = analyzeDraws(rule, draws, {
      gamesCount: 10,
      gameSize: 15,
      objective: "faixas",
      diversify: true,
      random: mulberry(s * 1000 + 7),
    });
    runs.push(stats(a.suggestedGames.map((g) => g.numbers), 25));
    if (s === 1) {
      check(
        "explicação honesta: cobertura não aumenta chance do jogo",
        a.suggestedGames[0].explanation.includes(
          "não aumenta a chance de um jogo específico",
        ),
      );
    }
  }
  const agg = aggregate(runs);
  console.log("motor direto 10 jogos:", fmt(agg));
  check(
    "motor: sobreposição média bem abaixo dos 9,3 (meta ≤ 8,65; mínimo teórico 8,33)",
    agg.meanOv <= 8.65,
    `meanOv=${agg.meanOv.toFixed(2)}`,
  );
  check(
    "motor: nenhuma dezena abandonada nem onipresente (freq média mín ≥ 4, máx ≤ 8)",
    agg.uncovered === 0 && agg.freqMin >= 4 && agg.freqMax <= 8,
    JSON.stringify(fmt(agg)),
  );
}

// ── Caminho 2: app (30 candidatos → rank → seleção de 10) ───────────────
{
  const runs = [];
  for (let s = 1; s <= 12; s++) {
    const a = analyzeDraws(rule, draws, {
      gamesCount: 30,
      gameSize: 15,
      objective: "faixas",
      diversify: true,
      random: mulberry(s * 1000 + 7),
    });
    const ranked = rankGamesByConstruction(
      a,
      a.suggestedGames.map((g) => ({ jogo: g.numbers })),
      { objective: "faixas", lastDraw: draws[0] },
    );
    const games = selectDiversified(ranked, 10, (c) => c.jogo, overlapCap(25, 15)).map(
      (c) => c.jogo,
    );
    runs.push(stats(games, 25));
  }
  const agg = aggregate(runs);
  console.log("app 30 candidatos -> 10 jogos:", fmt(agg));
  check(
    "app: sobreposição média ≤ 8,75 e volante inteiro coberto",
    agg.meanOv <= 8.75 && agg.uncovered === 0,
    JSON.stringify(fmt(agg)),
  );
  check(
    "app: frequência equilibrada (mín médio ≥ 3,5, máx médio ≤ 8,5)",
    agg.freqMin >= 3.5 && agg.freqMax <= 8.5,
    JSON.stringify(fmt(agg)),
  );
}

// ── Caminho 3: estratégia shark (a que o Alex usa no gerador) ───────────
{
  const runs = [];
  for (let s = 0; s < 4; s++) {
    const r = gerarJogosMaster(
      draws,
      30,
      25,
      15,
      { frequencia: 0.4, atraso: 0.3, repeticao: 0.3 },
      "lotofacil",
    );
    const a = analyzeDraws(rule, draws, { gamesCount: 0 });
    const ranked = rankGamesByConstruction(a, r.jogos, {
      objective: "faixas",
      lastDraw: draws[0],
    });
    const games = selectDiversified(ranked, 10, (c) => c.jogo, overlapCap(25, 15)).map(
      (c) => c.jogo,
    );
    runs.push(stats(games, 25));
  }
  const agg = aggregate(runs);
  console.log("shark 30 candidatos -> 10 jogos:", fmt(agg));
  check(
    "shark: sobreposição média ≤ 8,85 (era 9,1 medido / 9,3 na leva real)",
    agg.meanOv <= 8.85,
    JSON.stringify(fmt(agg)),
  );
  check(
    "shark: frequência equilibrada e volante coberto",
    agg.uncovered === 0 && agg.freqMin >= 3 && agg.freqMax <= 8.5,
    JSON.stringify(fmt(agg)),
  );
}

// ── Outras modalidades e cravar continuam válidos ───────────────────────
{
  const mega = getLotteryRule("megasena")!;
  const megaDraws = draws.map((d) => d.slice(0, 6).map((n) => n * 2));
  const a = analyzeDraws(mega, megaDraws, {
    gamesCount: 10,
    gameSize: 6,
    objective: "faixas",
    diversify: true,
    random: mulberry(99),
  });
  const st = stats(a.suggestedGames.map((g) => g.numbers), 60);
  console.log("mega-sena 10 jogos:", fmt(aggregate([st])));
  check(
    "mega-sena: 10 jogos válidos, sobreposição máxima ≤ 2",
    a.suggestedGames.length === 10 &&
      a.suggestedGames.every((g) => new Set(g.numbers).size === 6) &&
      st.maxOv <= 2,
    JSON.stringify(fmt(aggregate([st]))),
  );
}
{
  const a = analyzeDraws(rule, draws, {
    gamesCount: 5,
    gameSize: 19,
    objective: "cravar",
    diversify: true,
    random: mulberry(123),
  });
  const st = stats(a.suggestedGames.map((g) => g.numbers), 25);
  console.log("cravar 19 dezenas x5:", fmt(aggregate([st])));
  check(
    "cravar 19: jogos válidos e volante coberto",
    a.suggestedGames.length === 5 &&
      a.suggestedGames.every(
        (g) => g.numbers.length === 19 && new Set(g.numbers).size === 19,
      ) &&
      st.uncovered === 0,
    JSON.stringify(fmt(aggregate([st]))),
  );
}

// ── Seleção não trava com teto inviável ─────────────────────────────────
{
  const items = Array.from({ length: 20 }, (_, i) => ({
    jogo: range(1, 15).map((n) => ((n + i - 1) % 25) + 1),
  }));
  const chosen = selectDiversified(items, 10, (c) => c.jogo, 5);
  check(
    "teto inviável relaxa e entrega os 10 jogos",
    chosen.length === 10 &&
      new Set(chosen.map((c) => c.jogo.join(","))).size === 10,
  );
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
