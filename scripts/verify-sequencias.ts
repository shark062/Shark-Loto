/**
 * Verificação do estudo de sequências dentro do motor existente.
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-sequencias.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-sequencias.mjs
 *        && node /tmp/verify-sequencias.mjs   (a partir da raiz do repo)
 */
import { readFileSync } from "node:fs";
import {
  analyzeDraws,
  computeSequenceStudy,
  countAdjacentPairs,
  expectedRunsOfSize,
  gameFitness,
  getLotteryRule,
  runLengths,
  sequenceFit,
} from "@workspace/lottery-engine";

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
const near = (a: number, b: number, tol = 0.011) => Math.abs(a - b) <= tol;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const rule = getLotteryRule("lotofacil")!;

// ── Amostra feita à mão, conferida por cálculo independente ─────────────────
// Concurso A: 1-2-3 (trio), 5-6 (par), 10-11-12-13 (quadra), resto solto.
// Pares colados: 2+1+3 = 6. Blocos: 3,2,4.
const drawA = [1, 2, 3, 5, 6, 8, 10, 11, 12, 13, 15, 17, 19, 21, 24];
// Concurso B: sem nenhum colado.
const drawB = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 24, 25, 2].sort((a, b) => a - b);
// B ordenado: 1,2,3,5,7,9,11,13,15,17,19,21,23,24,25 → trio 1-2-3, par 23-24, par 24-25
// na verdade 23-24-25 é trio. Pares: 2+2 = 4.
check("runLengths do concurso A", JSON.stringify(runLengths(drawA)) === "[3,2,4]");
check("pares colados do concurso A = 6", countAdjacentPairs(drawA) === 6);
check("pares colados do concurso B = 4", countAdjacentPairs(drawB) === 4);

const studyAB = computeSequenceStudy(rule, [drawA, drawB]);
check("média de pares (6+4)/2 = 5", studyAB.meanPairs === 5, `veio ${studyAB.meanPairs}`);
check(
  "esperado pelo acaso Lotofácil = 15*14/25 = 8.4",
  studyAB.expectedPairs === 8.4,
  `veio ${studyAB.expectedPairs}`,
);
const trioAB = studyAB.bySize.find((s) => s.size === 3)!;
check("trios: 3 em 2 concursos = 1.5/concurso, 100%", trioAB.meanPerDraw === 1.5 && trioAB.pctDraws === 100, `veio ${trioAB.meanPerDraw}`);
const quadraAB = studyAB.bySize.find((s) => s.size === 4)!;
check("quadras: 1 em 2 concursos = 0.5/concurso, 50%", quadraAB.meanPerDraw === 0.5 && quadraAB.pctDraws === 50);
check("faixa normal coerente (p10<=p90, dentro de min-max)",
  studyAB.pairsRange.p10 <= studyAB.pairsRange.p90 &&
    studyAB.pairsRange.min === 4 && studyAB.pairsRange.max === 6);
const shareSum = studyAB.regions.reduce((s, r) => s + r.share, 0);
check("regiões somam ~100%", near(shareSum, 100, 0.2), `soma ${shareSum}`);

// ── Esperado pelo acaso conferido por força bruta (universo pequeno) ────────
// N=8, k=3: enumerar C(8,3)=56 sorteios e contar blocos de cada tamanho.
{
  const N = 8, k = 3;
  const counts: Record<number, number> = { 2: 0, 3: 0 };
  let total = 0;
  for (let a = 0; a < N; a++)
    for (let b = a + 1; b < N; b++)
      for (let c = b + 1; c < N; c++) {
        total++;
        for (const len of runLengths([a + 1, b + 1, c + 1])) counts[len]++;
      }
  check("força bruta: blocos de 2 esperados bate com combinatória",
    near(counts[2] / total, expectedRunsOfSize(N, k, 2), 1e-9),
    `bruta ${counts[2] / total} vs fórmula ${expectedRunsOfSize(N, k, 2)}`);
  check("força bruta: blocos de 3 esperados bate com combinatória",
    near(counts[3] / total, expectedRunsOfSize(N, k, 3), 1e-9),
    `bruta ${counts[3] / total} vs fórmula ${expectedRunsOfSize(N, k, 3)}`);
}

// ── Histórico sintético determinístico (mecânica, não previsão) ─────────────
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

const analysis = analyzeDraws(rule, draws, { gamesCount: 20, random: mulberry(42) });
const study = analysis.sequences;
check("estudo presente na análise e aplicável", study.applicable && study.drawsAnalyzed === 60);
check("média histórica de pares perto do acaso (8.4 ± 1.5)",
  near(study.meanPairs, 8.4, 1.5), `veio ${study.meanPairs}`);
check("faixa normal contém a média",
  study.pairsRange.p10 <= study.meanPairs && study.meanPairs <= study.pairsRange.p90 + 1);
check("distribuição por tamanho completa (2,3,4,5+)",
  study.bySize.length === 4 && study.bySize.every((s) => s.expectedPerDraw >= 0));
check("trio é comum na Lotofácil (>50% dos concursos)",
  study.bySize.find((s) => s.size === 3)!.pctDraws > 50,
  `veio ${study.bySize.find((s) => s.size === 3)!.pctDraws}%`);

// Determinismo: mesma entrada, mesmo estudo.
const again = computeSequenceStudy(rule, draws);
check("estudo determinístico", JSON.stringify(again) === JSON.stringify(study));

// ── Calibração na construção ────────────────────────────────────────────────
// Jogo dentro da faixa não é penalizado; jogo todo colado e jogo todo
// espaçado ficam abaixo no sequenceFit.
const insideGame = analysis.suggestedGames[0].numbers;
check("sequenceFit dentro da faixa = 1 ou perto",
  sequenceFit(analysis, insideGame) >= 0.99,
  `veio ${sequenceFit(analysis, insideGame)} pares=${countAdjacentPairs(insideGame)} faixa=${study.pairsRange.p10}-${study.pairsRange.p90}`);
const allGlued = range(1, 15);
const allSpaced = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 24, 25, 2].sort((a, b) => a - b);
check("jogo todo colado (14 pares) fora da faixa",
  sequenceFit(analysis, allGlued) < 1, `veio ${sequenceFit(analysis, allGlued)}`);
check("fitness prefere jogo na faixa ao todo colado",
  gameFitness(analysis, insideGame) > gameFitness(analysis, allGlued));
// Escala: jogo de 19 dezenas tem faixa escalada (mais pares são normais).
const game19 = [1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 15, 17, 18, 19, 20, 22, 23];
check("jogo de 19 dezenas usa faixa escalada (14 pares é normal p/ 19)",
  game19.length === 19 && countAdjacentPairs(game19) === 14 && sequenceFit(analysis, game19) >= 0.99,
  `fit=${sequenceFit(analysis, game19)} faixa=${study.pairsRange.p10}-${study.pairsRange.p90}`);

// Jogos gerados pelo motor: maioria dentro da faixa normal.
{
  const fits = analysis.suggestedGames.map((g) => sequenceFit(analysis, g.numbers));
  const inside = fits.filter((f) => f >= 1).length;
  check("maioria dos jogos gerados dentro da faixa normal",
    inside > fits.length / 2, `${inside}/${fits.length} dentro`);
}

// ── Outras modalidades ──────────────────────────────────────────────────────
const mega = getLotteryRule("megasena")!;
const megaDraws = draws.map((d) => d.slice(0, 6).map((n) => n * 2));
const megaStudy = computeSequenceStudy(mega, megaDraws);
check("Mega-Sena: esperado pelo acaso = 6*5/60 = 0.5", megaStudy.expectedPairs === 0.5);
const superSete = getLotteryRule("supersete")!;
const ssStudy = computeSequenceStudy(superSete, [[1, 2, 3, 4, 5, 6, 7]]);
check("Super Sete: não aplicável com aviso honesto",
  !ssStudy.applicable && ssStudy.note.includes("coluna"));

// ── Interface: painel existe, gerador intocado ──────────────────────────────
const card = readFileSync("artifacts/loto-shark/src/components/SequenceStudyCard.tsx", "utf8");
check("painel Estudo de sequências existe com termômetro",
  card.includes("Estudo de sequências") && card.includes("Termômetro"));
const aiPage = readFileSync("artifacts/loto-shark/src/pages/AIAnalysis.tsx", "utf8");
check("painel ligado na tela de Análise", aiPage.includes("SequenceStudyCard"));
const generator = readFileSync("artifacts/loto-shark/src/pages/Generator.tsx", "utf8");
check("gerador continua modelo antigo (dezenas/jogos, sem painel de sequências)",
  !generator.includes("SequenceStudy") && !generator.includes("Estudo de sequências"));

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) process.exit(1);
