/**
 * Validação do motor contra DADOS REAIS (Fase 4).
 *
 * Lê os arquivos de sorteios reais do workspace e confere os valores
 * conhecidos. Se algum divergir, o motor está errado.
 *
 * Uso:
 *   esbuild scripts/validate-real-data.ts --bundle --platform=node \
 *     --format=esm --outfile=/tmp/validate-engine.mjs && node /tmp/validate-engine.mjs
 */
import { readFileSync } from "node:fs";
import {
  analyzeDraws,
  getLotteryRule,
  validateGame,
  type LotteryAnalysis,
} from "../src/index";

const LOTOFACIL_PATH = process.argv[2] ?? "/home/hatch/workspace/lotofacil/lotofacil-all.json";
const LOTOMANIA_PATH = process.argv[3] ?? "/home/hatch/workspace/lotomania/lotomania-all.json";

let failures = 0;

function check(label: string, actual: number, expected: number, tolerance = 0.05): void {
  const ok = Math.abs(actual - expected) <= tolerance;
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"} ${label}: obtido ${actual}, esperado ${expected}`);
}

function loadDraws(path: string, count: number): { draws: number[][]; contests: number[] } {
  const raw = JSON.parse(readFileSync(path, "utf-8")) as Array<{ concurso: number; dezenas: string[] }>;
  const slice = raw.slice(0, count);
  return {
    draws: slice.map((d) => d.dezenas.map(Number)),
    contests: slice.map((d) => d.concurso),
  };
}

function validateLottery(
  id: string,
  path: string,
  checks: (a: LotteryAnalysis) => void,
): LotteryAnalysis {
  const rule = getLotteryRule(id)!;
  const { draws, contests } = loadDraws(path, 30);
  console.log(`\n${rule.displayName} — últimos 30 concursos: ${contests[contests.length - 1]}–${contests[0]} (${draws.length} sorteios)`);
  const analysis = analyzeDraws(rule, draws);
  console.log(`  sorteios analisados: ${analysis.drawsAnalyzed}`);
  checks(analysis);

  // Jogos sugeridos: 3, válidos, tamanhos certos, dezenas únicas.
  const games = analysis.suggestedGames;
  const gamesOk = games.length === 3 && games.every((g) => validateGame(rule, g.numbers, analysis).valid);
  if (!gamesOk) failures++;
  console.log(`  ${gamesOk ? "PASS" : "FAIL"} 3 jogos sugeridos válidos (tamanhos ${games.map((g) => g.numbers.length).join(", ")})`);
  for (const g of games) {
    console.log(`    [${g.logic}] ${g.numbers.join(" ")} (fit ${g.fitScore})`);
  }
  const heatOk = analysis.heatmap.length === rule.totalNumbers;
  if (!heatOk) failures++;
  console.log(`  ${heatOk ? "PASS" : "FAIL"} heatmap com ${analysis.heatmap.length} células (esperado ${rule.totalNumbers})`);
  return analysis;
}

const lf = validateLottery("lotofacil", LOTOFACIL_PATH, (a) => {
  const freq = new Map(a.frequencies.map((f) => [f.number, f]));
  check("quente 15", freq.get(15)!.count, 23, 0);
  check("quente 13", freq.get(13)!.count, 22, 0);
  check("quente 23", freq.get(23)!.count, 21, 0);
  check("fria 19", freq.get(19)!.count, 13, 0);
  check("atraso da 19", freq.get(19)!.delay, 7, 0);
  check("soma média", a.sums.mean, 198.2);
  check("soma mediana", a.sums.median, 200, 0);
  check("paridade média (pares)", a.parity.meanEvens, 7.1);
  check("repetição do anterior", a.repeats.meanFromPrevious, 8.79);
});

validateLottery("lotomania", LOTOMANIA_PATH, (a) => {
  const freq = new Map(a.frequencies.map((f) => [f.number, f]));
  check("quente 85", freq.get(85)!.count, 12, 0);
  check("fria 88", freq.get(88)!.count, 1, 0);
  check("atraso da 27", freq.get(27)!.delay, 17, 0);
  check("soma média", a.sums.mean, 997.6);
  check("soma mediana", a.sums.median, 1000.5, 0);
  check("paridade média (pares)", a.parity.meanEvens, 10.43);
});

// Smoke: outras modalidades com sorteios sintéticos + casos-limite.
console.log("\nSmoke — outras modalidades e casos-limite:");
for (const id of ["megasena", "quina", "duplasena", "timemania", "diadesorte", "supersete"]) {
  const rule = getLotteryRule(id)!;
  const rng = (seed: number) => {
    let s = seed;
    return () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
  };
  const rand = rng(42);
  const draws: number[][] = Array.from({ length: 30 }, () => {
    const pool = Array.from({ length: rule.totalNumbers }, (_, i) => i + rule.startNumber);
    const out: number[] = [];
    while (out.length < rule.drawCount) {
      const n = pool.splice(Math.floor(rand() * pool.length), 1)[0];
      out.push(n);
    }
    return out.sort((x, y) => x - y);
  });
  const a = analyzeDraws(rule, draws, { random: rng(7) });
  const ok = a.drawsAnalyzed === 30 && a.suggestedGames.length === 3 &&
    a.suggestedGames.every((g) => validateGame(rule, g.numbers, a).valid);
  if (!ok) failures++;
  console.log(`  ${ok ? "PASS" : "FAIL"} ${rule.displayName}: 30 sorteios → 3 jogos válidos`);
}

const empty = analyzeDraws(getLotteryRule("megasena")!, []);
const emptyOk = empty.drawsAnalyzed === 0 && empty.suggestedGames.length === 0 && empty.explanations.length > 0;
if (!emptyOk) failures++;
console.log(`  ${emptyOk ? "PASS" : "FAIL"} 0 sorteios → análise vazia sem quebrar`);

const single = analyzeDraws(getLotteryRule("megasena")!, [[1, 2, 3, 4, 5, 6]]);
const singleOk = single.drawsAnalyzed === 1 && single.suggestedGames.length === 0;
if (!singleOk) failures++;
console.log(`  ${singleOk ? "PASS" : "FAIL"} 1 sorteio → sem jogos sugeridos (amostra insuficiente)`);

console.log(`\n${failures === 0 ? "TODAS AS CHECAGENS PASSARAM" : `${failures} FALHA(S)`}`);
console.log(`Lotofácil: soma média ${lf.sums.mean}, mediana ${lf.sums.median}; quentes: ${lf.hot.slice(0, 5).join(", ")}`);
process.exit(failures === 0 ? 0 : 1);
