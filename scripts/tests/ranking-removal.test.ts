import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(process.cwd(), "..");

test("API candidate ranking no longer recalibrates historical hot/cold signals",()=>{
 const source=readFileSync(resolve(root,"artifacts/api-server/src/routes/index.ts"),"utf8");
 const start=source.indexOf("function rankCandidates<");
 const end=source.indexOf('router.post("/lottery/generate"',start);
 assert.ok(start>=0&&end>start);
 const body=source.slice(start,end);
 assert.match(body,/return candidatos/);
 assert.doesNotMatch(body,/calibrateSignalProfile|rankGamesByConstruction|analyzeDraws/);
});
test("Generator UI labels frequency and delay as descriptive only",()=>{
 const source=readFileSync(resolve(root,"artifacts/loto-shark/src/pages/Generator.tsx"),"utf8");
 assert.match(source,/indicadores descritivos do histórico; não têm efeito preditivo/);
});

test("motor estatístico usa apenas penalidade de popularidade no score de ranking",()=>{
 const source=readFileSync(resolve(root,"artifacts/api-server/src/core/statisticalEngine.ts"),"utf8");
 const start=source.indexOf("export function computeMasterScore(");
 const end=source.indexOf("// ============================================================",start);
 const body=source.slice(start,end);
 assert.match(body,/const raw = dims\.humanPattern/);
 assert.doesNotMatch(body,/const raw =[\s\S]*dims\.(frequency|delayAdjusted|sum|volante|entropy|parity|pairDiversity|gapFit|positionFit|momentum)/);
});
test("motor avançado e ensemble não ranqueiam por tendência ou confiança histórica",()=>{
 const advanced=readFileSync(resolve(root,"artifacts/api-server/src/core/advancedEngine.ts"),"utf8");
 const ensemble=readFileSync(resolve(root,"artifacts/api-server/src/core/sharkEnsembleEngine.ts"),"utf8");
 assert.match(advanced,/function scoreGame\(jogo: number\[\]\): number[\s\S]*return -popularityPenalty\(jogo\)/);
 assert.match(ensemble,/return Math\.max\(0, Math\.min\(100, 100 - c\.penaltyScore\)\)/);
});
test("motor compartilhado usa pools uniformes e popularidade, não histórico, no fitScore",()=>{
 const source=readFileSync(resolve(root,"lib/lottery-engine/src/engine.ts"),"utf8");
 const start=source.indexOf("function buildSuggestedGames(");
 const end=source.indexOf("function buildHeatmap",start);
 const body=source.slice(start,end);
 assert.match(body,/balanced: numbers\.map\(\(number\) => \(\{ number, weight: 1 \}\)\)/);
 assert.match(body,/return Math\.round\(Math\.max\(0, Math\.min\(1, 1 - popularityPenalty\(game\)\)\)/);
});

test("Shark master usa amostragem uniforme, não pools quente/fria ou pesos históricos",()=>{
 const source=readFileSync(resolve(root,"artifacts/api-server/src/core/sharkEngine.ts"),"utf8");
 const start=source.indexOf("function gerarCandidatos(");
 const end=source.indexOf("function combinacoes(",start);
 const body=source.slice(start,end);
 assert.match(body,/shuffle\(universe\)\.slice\(0, ctx\.minNumbers\)/);
 assert.doesNotMatch(body,/ESTRATEGIAS_BASE|gerarPorPeso|ctx\.hot|ctx\.cold|recentFrequency|delay/);
 assert.doesNotMatch(source,/function scoreCompleto\(/);
});

test("Advanced e Ensemble propõem jogos uniformemente, sem escolher por sinais históricos",()=>{
 const advanced=readFileSync(resolve(root,"artifacts/api-server/src/core/advancedEngine.ts"),"utf8");
 const ensemble=readFileSync(resolve(root,"artifacts/api-server/src/core/sharkEnsembleEngine.ts"),"utf8");
 assert.match(advanced,/const probs = Array\.from\(\{ length: totalNumbers \}, \(\) => 1 \/ totalNumbers\)/);
 const start=ensemble.indexOf("// Propostas uniformes:");
 const end=ensemble.indexOf("// 9. Calcular scores",start);
 const proposal=ensemble.slice(start,end);
 assert.match(proposal,/pickN\(nums, minNumbers\)/);
 assert.doesNotMatch(proposal,/rankedFreq|rankedDelay|rankedNet|rankedAdaptive|generateWithStrategy|intelligentMutate/);
});

test("gameFitness não usa frequência, atraso, geometria, paridade ou repetição",()=>{
 const source=readFileSync(resolve(root,"lib/lottery-engine/src/engine.ts"),"utf8");
 const start=source.indexOf("export function gameFitness(");
 const end=source.indexOf("export function rankGamesByConstruction",start);
 const body=source.slice(start,end);
 const logic=body.slice(body.indexOf("): number {"));
 assert.match(logic,/return 1 - popularityPenalty\(game\)/);
 assert.doesNotMatch(logic,/scoreNumbers|analysis\.sums|analysis\.parity|sequenceFit|lastDraw|analysis\.repeats/);
});

test("evolução genética não usa frequência, atraso ou momentum no crossover/mutação",()=>{
 const source=readFileSync(resolve(root,"artifacts/api-server/src/core/statisticalEngine.ts"),"utf8");
 const start=source.indexOf("export function evolvePopulation(");
 const end=source.indexOf("//  18. MAXIMIZAÇÃO DE COBERTURA",start);
 const body=source.slice(start,end);
 assert.match(body,/scoreHumanPatternPenalty\(jogo\)/);
 assert.doesNotMatch(body,/compositeWeights\[|adjustedDelay\[|momentumScores\?\.\[/);
 assert.match(body,/Crossover uniforme/);
 assert.match(body,/Mutação uniforme/);
});

test("Shark Master valida somente estrutura e não elimina paridade ou sequências",()=>{
 const source=readFileSync(resolve(root,"artifacts/api-server/src/core/sharkEngine.ts"),"utf8");
 const start=source.indexOf("function validarJogo(");
 const end=source.indexOf("//  Estratégias clássicas",start);
 const body=source.slice(start,end);
 assert.match(body,/Number\.isInteger/);
 assert.match(body,/new Set/);
 assert.doesNotMatch(body,/parFactor|minPares|maxPares|maxSeq|seqFactor|% 2/);
});
