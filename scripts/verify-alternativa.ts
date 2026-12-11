/**
 * Verificação da conferência alternativa (Lotofácil) + regressão oficial.
 * Rodar: esbuild scripts/verify-alternativa.ts --bundle --platform=node
 *        --format=esm --outfile=/tmp/verify-alternativa.mjs && node /tmp/verify-alternativa.mjs
 * (a partir da raiz do repo; esbuild está em artifacts/api-server/node_modules/.bin)
 */
import {
  buildWheel,
  calculateAlternativePrize,
  getAlternativeRow,
  getLotteryRule,
} from "@workspace/lottery-engine";
import {
  runStrategyComparison,
  runWalkForwardBacktest,
} from "../artifacts/api-server/src/lib/backtest";
import { calculateGamePrize, parsePrizeTiers } from "../artifacts/api-server/src/lib/prize";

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

const draw15 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

// ── Tabela completa (bilhete R$ 1) ──────────────────────────────────────
const expected: Record<number, Record<number, number>> = {
  6: { 0: 560 },
  7: { 0: 1801 },
  8: { 0: 5100 },
  9: { 0: 11000 },
  15: { 15: 120000, 14: 1750, 13: 31, 12: 2 },
  16: { 15: 50000, 14: 500, 13: 10 },
  17: { 15: 8500, 14: 20 },
  18: { 15: 1850, 14: 16 },
  19: { 15: 555 },
  20: { 15: 161 },
  21: { 15: 51 },
  22: { 15: 15 },
  23: { 15: 5 },
};
for (const [n, tiers] of Object.entries(expected)) {
  const row = getAlternativeRow("lotofacil", Number(n));
  check(
    `tabela ${n} dezenas`,
    !!row &&
      Object.keys(row.tiers).length === Object.keys(tiers).length &&
      Object.entries(tiers).every(([h, v]) => row.tiers[Number(h)] === v),
    JSON.stringify(row?.tiers),
  );
}
check("24 dezenas fora da tabela", getAlternativeRow("lotofacil", 24) === undefined);
check("10 dezenas fora da tabela", getAlternativeRow("lotofacil", 10) === undefined);
check("outra modalidade sem tabela", getAlternativeRow("megasena", 6) === undefined);

// ── Casos da tarefa ─────────────────────────────────────────────────────
// 19 dezenas com 12 acertos = R$ 0 (caso do Alex)
const game19hits12 = [...range(1, 12), ...range(16, 22)]; // 19 dezenas, 12 dentro
const r1 = calculateAlternativePrize("lotofacil", game19hits12, draw15, 1);
check("19 dezenas 12 acertos = R$ 0", r1.hits === 12 && r1.amount === 0, JSON.stringify(r1));
check("19/12 explicação honesta", r1.explanation.includes("não paga"), r1.explanation);

// 19 dezenas com os 15 dentro = R$ 555
const game19full = [...draw15, 16, 17, 18, 19];
const r2 = calculateAlternativePrize("lotofacil", game19full, draw15, 1);
check("19 dezenas 15 dentro = R$ 555", r2.hits === 15 && r2.amount === 555, JSON.stringify(r2));

// 15 dezenas 12 acertos alternativa = R$ 2; 11 acertos = 0 (fora da tabela)
const game15hits12 = [...range(1, 12), 16, 17, 18];
check(
  "15 dezenas 12 acertos = R$ 2",
  calculateAlternativePrize("lotofacil", game15hits12, draw15, 1).amount === 2,
);
const game15hits11 = [...range(1, 11), 16, 17, 18, 19];
check(
  "15 dezenas 11 acertos = R$ 0 na alternativa",
  calculateAlternativePrize("lotofacil", game15hits11, draw15, 1).amount === 0,
);

// 8 dezenas 0 acertos = R$ 5.100; 1 acerto = 0
check(
  "8 dezenas 0 acertos = R$ 5.100",
  calculateAlternativePrize("lotofacil", range(16, 23), draw15, 1).amount === 5100,
);
check(
  "8 dezenas 1 acerto = R$ 0",
  calculateAlternativePrize("lotofacil", [1, ...range(17, 23)], draw15, 1).amount === 0,
);

// Bilhete R$ 10 escala e respeita teto
check(
  "19 dezenas bilhete R$ 10 = R$ 5.550",
  calculateAlternativePrize("lotofacil", game19full, draw15, 10).amount === 5550,
);
const capped = calculateAlternativePrize("lotofacil", [...draw15, 16], draw15, 10);
check(
  "16 dezenas bilhete R$ 10 limitado ao teto R$ 75.000",
  capped.amount === 75000 && capped.capped,
  JSON.stringify(capped),
);
const capped15 = calculateAlternativePrize("lotofacil", draw15, draw15, 10);
check(
  "15 dezenas bilhete R$ 10 limitado ao teto R$ 120.000",
  capped15.amount === 120000 && capped15.capped,
  JSON.stringify(capped15),
);

// Fora da tabela: 24 dezenas com 15 dentro = 0 com aviso
const out = calculateAlternativePrize("lotofacil", range(1, 24), draw15, 1);
check(
  "24 dezenas fora da tabela = R$ 0 com aviso",
  out.amount === 0 && !out.inTable && out.explanation.includes("não há cotação"),
  JSON.stringify(out),
);

// ── Despacho por modo + regressão oficial (stage 1/2) ───────────────────
const tiers = parsePrizeTiers([
  { descricao: "15 acertos", ganhadores: 1, valorPremio: 1000000 },
  { descricao: "14 acertos", ganhadores: 100, valorPremio: 1000 },
  { descricao: "13 acertos", ganhadores: 1000, valorPremio: 25 },
  { descricao: "12 acertos", ganhadores: 10000, valorPremio: 10 },
  { descricao: "11 acertos", ganhadores: 100000, valorPremio: 5 },
]);

// Oficial: 16 dezenas 15 acertos = 1×15 + 15×14 (soma combinatória)
const official = calculateGamePrize({
  lotteryId: "lotofacil",
  selectedNumbers: [...draw15, 16],
  drawNumbers: draw15,
  tiers,
  checkMode: "official",
});
check(
  "oficial 16 dezenas 15 acertos = 1.000.000 + 15×1.000",
  official.mode === "official" && official.amount === 1015000,
  JSON.stringify(official),
);

// Jogo antigo sem modo = oficial
const legacy = calculateGamePrize({
  lotteryId: "lotofacil",
  selectedNumbers: game15hits12,
  drawNumbers: draw15,
  tiers,
  checkMode: null,
});
check(
  "sem modo = oficial (12 acertos paga rateio)",
  legacy.mode === "official" && legacy.amount === 10,
  JSON.stringify(legacy),
);

// Alternativa ignora rateio: 15 dezenas 12 acertos = R$ 2 da tabela
const alt = calculateGamePrize({
  lotteryId: "lotofacil",
  selectedNumbers: game15hits12,
  drawNumbers: draw15,
  tiers,
  checkMode: "alternative",
  ticketValue: "1",
});
check(
  "alternativa 15 dezenas 12 acertos = R$ 2 (ignora rateio)",
  alt.mode === "alternative" && alt.amount === 2 && alt.alternativeTierHits === 12,
  JSON.stringify(alt),
);

// Dupla Sena oficial intacta: terno nos dois sorteios soma
const duplaTiers = parsePrizeTiers([
  { descricao: "Terno - 1º sorteio", ganhadores: 10, valorPremio: 2.92 },
  { descricao: "Terno - 2º sorteio", ganhadores: 10, valorPremio: 3.35 },
]);
const dupla = calculateGamePrize({
  lotteryId: "duplasena",
  selectedNumbers: [1, 2, 3, 4, 5, 6],
  drawNumbers: [1, 2, 3, 10, 11, 12],
  tiers: duplaTiers,
  extras: { secondDrawNumbers: [4, 5, 6, 13, 14, 15] },
  checkMode: "official",
});
check(
  "oficial Dupla Sena terno nos dois = R$ 6,27",
  dupla.amount === 6.27 && dupla.hits === 3,
  JSON.stringify(dupla),
);

// ── Fechamento: garantia verificada por força bruta independente ────────
function bruteForceGuarantee(
  pool: number[],
  games: number[][],
  conditionHits: number,
): number {
  // Pior caso do melhor jogo sobre todo subconjunto da condição.
  let worst = Infinity;
  const idx = Array.from({ length: conditionHits }, (_, i) => i);
  for (;;) {
    const subset = new Set(idx.map((i) => pool[i]));
    let best = 0;
    for (const game of games) {
      const hits = game.filter((n) => subset.has(n)).length;
      if (hits > best) best = hits;
    }
    if (best < worst) worst = best;
    let i = conditionHits - 1;
    while (i >= 0 && idx[i] === pool.length - conditionHits + i) i--;
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < conditionHits; j++) idx[j] = idx[j - 1] + 1;
  }
  return worst;
}

// Caso pequeno: grupo 9, jogo 6, se 5 no grupo garante 4+
const small = buildWheel({
  pool: range(1, 9),
  gameSize: 6,
  guaranteeHits: 4,
  conditionHits: 5,
  maxGames: 50,
});
check(
  "fechamento pequeno monta e garante",
  !("error" in small) && small.guaranteed,
  JSON.stringify(small),
);
if (!("error" in small)) {
  check(
    "fechamento pequeno: força bruta confirma garantia 4",
    bruteForceGuarantee(small.pool, small.games, 5) >= 4,
  );
  check(
    "fechamento pequeno: jogos dentro do grupo, tamanho 6",
    small.games.every(
      (g) => g.length === 6 && g.every((n) => small.pool.includes(n)),
    ),
  );
}

// Caso do Alex: Lotofácil grupo 18, se 14 no grupo garante 13+
const wheel18 = buildWheel({
  pool: range(1, 18),
  gameSize: 15,
  guaranteeHits: 13,
  conditionHits: 14,
  maxGames: 50,
});
check(
  "fechamento Lotofácil 18/14/13 garantido",
  !("error" in wheel18) && wheel18.guaranteed && wheel18.deliveredGuarantee === 13,
  "error" in wheel18 ? wheel18.error : `${wheel18.games.length} jogos`,
);
if (!("error" in wheel18)) {
  check(
    "fechamento 18/14/13: força bruta confirma",
    bruteForceGuarantee(wheel18.pool, wheel18.games, 14) >= 13,
  );
}

// Limite apertado: honestidade sobre a garantia entregue
const tight = buildWheel({
  pool: range(1, 18),
  gameSize: 15,
  guaranteeHits: 14,
  conditionHits: 14,
  maxGames: 5,
});
check(
  "fechamento com limite apertado não promete o que não cobre",
  !("error" in tight) &&
    !tight.guaranteed &&
    tight.deliveredGuarantee ===
      bruteForceGuarantee(tight.pool, tight.games, 14),
  JSON.stringify(tight),
);

// ── Backtest comparativo: reprodutível + sem lookahead ──────────────────
const rule = getLotteryRule("lotofacil")!;
// Histórico sintético determinístico (só para o teste de mecânica).
const synthDraws: number[][] = [];
{
  let seed = 12345;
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
    synthDraws.push(universe.slice(0, 15).sort((a, b) => a - b));
  }
}
const compareOpts = { contests: 10, gamesPerContest: 3, trainWindow: 30, seed: 42 };
const compare1 = runStrategyComparison(rule, synthDraws, compareOpts);
const compare2 = runStrategyComparison(rule, synthDraws, compareOpts);
check(
  "comparação reproduzível com a mesma seed",
  JSON.stringify(compare1) === JSON.stringify(compare2),
);
check(
  "comparação tem Faixas, Cravar x2, Fechamento, Unificado e Aleatório",
  compare1.strategies.map((s) => s.id).join(",") ===
    "faixas,cravar-17,cravar-19,fechamento,unificado,aleatorio",
  compare1.strategies.map((s) => s.id).join(","),
);
check(
  "comparação: retorno alternativa calculado, oficial null honesto",
  compare1.strategies.every(
    (s) =>
      s.simulatedReturnAlternative != null &&
      s.simulatedReturnOfficial === null &&
      s.simulatedCost === s.totalGames,
  ),
);
check(
  "comparação: fechamento joga mais jogos que faixas (cobertura custa)",
  (compare1.strategies.find((s) => s.id === "fechamento")?.totalGames ?? 0) >
    (compare1.strategies.find((s) => s.id === "faixas")?.totalGames ?? 0),
);

// Sem lookahead (walk-forward): trocar o resultado do alvo não muda os
// jogos gerados para ele.
const wfOpts = {
  contests: 5,
  gamesPerContest: 3,
  gameSize: 15,
  objective: "faixas" as const,
  trainWindow: 30,
  seed: 42,
};
const wf1 = runWalkForwardBacktest(rule, synthDraws, wfOpts);
const changedTarget = [range(11, 25), ...synthDraws.slice(1)];
const wf2 = runWalkForwardBacktest(rule, changedTarget, wfOpts);
check(
  "backtest sem lookahead: jogos do alvo não dependem do resultado dele",
  JSON.stringify(wf1.perContest[0].games) ===
    JSON.stringify(wf2.perContest[0].games),
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
