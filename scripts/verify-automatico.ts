/**
 * Verificação do motor AUTOMÁTICO (decisão sem escolha manual).
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-automatico.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-automatico.mjs
 *        && node /tmp/verify-automatico.mjs
 */
import {
  analyzeDraws,
  automaticGameCost,
  buildLooseGamesFromPool,
  buildWheel,
  calibrateSignalProfile,
  decideAutomaticGames,
  getLotteryRule,
  probabilityAnyPrizeTier,
  seededRandom,
  suggestAnalysisPool,
  SIGNAL_PROFILES,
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

const rule = getLotteryRule("lotofacil")!;
// Histórico sintético determinístico (60 sorteios, mais recente primeiro).
const rng = seededRandom(1234);
const draws: number[][] = [];
for (let d = 0; d < 60; d++) {
  const universe = Array.from({ length: 25 }, (_, i) => i + 1);
  for (let s = universe.length - 1; s > 0; s--) {
    const j = Math.floor(rng() * (s + 1));
    [universe[s], universe[j]] = [universe[j], universe[s]];
  }
  draws.push(universe.slice(0, 15).sort((a, b) => a - b));
}
const analysis = analyzeDraws(rule, draws.slice(0, 30), { gamesCount: 0 });
const input = {
  rule,
  frequencies: analysis.frequencies,
  draws,
  grid: analysis.grid,
  drawsAnalyzed: analysis.drawsAnalyzed,
  pairs: analysis.pairs,
  triples: analysis.triples,
  recentShifts: [
    ...analysis.recentWindow.heated,
    ...analysis.recentWindow.cooled,
  ],
  positional: analysis.positional,
  budget: 30,
  unitPrice: 1,
  checkMode: "official" as const,
  fitness: {
    sumMean: analysis.sums.mean,
    evensMean: analysis.parity.meanEvens,
    consecutivesMean: analysis.consecutives.meanPairs,
    rangeMean: analysis.range.mean,
    repeatsMean: analysis.repeats.meanFromPrevious,
  },
};

// Decisão automática sem nenhuma escolha manual
const decision = decideAutomaticGames(input);
check("gerou jogos sozinho", decision.games.length > 0, JSON.stringify(decision.config));
check(
  "jogos dentro do grupo e do tamanho escolhido",
  decision.games.every(
    (g) =>
      g.length === decision.config.gameSize &&
      g.every((n) => decision.pool.includes(n)),
  ),
);
check(
  "orçamento respeitado",
  decision.totalCost <= decision.budget + 1e-9,
  `${decision.totalCost} > ${decision.budget}`,
);
check(
  "avaliou várias configurações",
  decision.candidatesEvaluated >= 5,
  String(decision.candidatesEvaluated),
);
check(
  "explicação em uma frase com o critério",
  decision.explanation.includes("por real") &&
    decision.explanation.includes(String(decision.config.poolSize)),
  decision.explanation,
);
check(
  "perfil calibrado é um perfil válido",
  SIGNAL_PROFILES.includes(decision.config.signalProfile),
);
check(
  "probabilidade de faixa do conjunto entre 0 e 1",
  decision.probabilityAnyPrize > 0 && decision.probabilityAnyPrize <= 1,
  String(decision.probabilityAnyPrize),
);

// Determinístico: mesmos dados + orçamento = mesma decisão e jogos
const again = decideAutomaticGames(input);
check(
  "decisão determinística",
  JSON.stringify(decision.config) === JSON.stringify(again.config) &&
    JSON.stringify(decision.games) === JSON.stringify(again.games) &&
    decision.totalCost === again.totalCost,
);

// Garantia do fechamento verificada por exaustão (quando escolhido)
if (decision.wheel) {
  check("fechamento com garantia verificada", decision.wheel.guaranteed);
  const pool = decision.pool;
  const m = decision.wheel.conditionHits;
  const t = decision.wheel.guaranteeHits;
  let ok = true;
  const idx = Array.from({ length: m }, (_, i) => i);
  for (;;) {
    const subset = new Set(idx.map((i) => pool[i]));
    const best = Math.max(
      ...decision.games.map((g) => g.filter((n) => subset.has(n)).length),
    );
    if (best < t) ok = false;
    let i = m - 1;
    while (i >= 0 && idx[i] === pool.length - m + i) i--;
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < m; j++) idx[j] = idx[j - 1] + 1;
  }
  check("garantia confirmada por força bruta independente", ok);
} else {
  check("sem fechamento: jogos avulsos do grupo", decision.games.length > 0);
}

// A escolhida é a melhor pelo critério entre candidatas reconstruídas
// independentemente (mesmos sorteios simulados, mesma seed do motor).
{
  const simRng = seededRandom(20261211);
  const simDraws: number[][] = [];
  for (let d = 0; d < 2500; d++) {
    const bag = Array.from({ length: 25 }, (_, i) => i + 1);
    for (let i = 0; i < 15; i++) {
      const j = i + Math.floor(simRng() * (bag.length - i));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    simDraws.push(bag.slice(0, 15));
  }
  const rebuilt: Array<{ perReal: number; total: number }> = [];
  for (const objective of ["faixas", "cravar"] as const) {
    for (const gameSize of [15]) {
      const cost = automaticGameCost(rule, gameSize, 1, "official");
      const maxGames = Math.min(60, Math.floor(30 / cost));
      if (maxGames < 1) continue;
      for (const poolSize of [gameSize + 2, gameSize + 3]) {
        const suggestion = suggestAnalysisPool({
          rule,
          frequencies: input.frequencies,
          poolSize,
          objective,
          grid: input.grid,
          pairs: input.pairs,
          triples: input.triples,
          recentShifts: input.recentShifts,
          positional: input.positional,
          signalProfile: decision.config.signalProfile,
        });
        const pool = suggestion.pool;
        for (const [condition, guarantee] of [
          [14, gameSize - 2],
          [15, gameSize - 2],
        ] as Array<[number, number]>) {
          if (guarantee < rule.minHits) continue;
          const wheel = buildWheel({
            pool,
            gameSize,
            guaranteeHits: guarantee,
            conditionHits: condition,
            maxGames,
          });
          if ("error" in wheel || !wheel.guaranteed) continue;
          const total = wheel.games.length * cost;
          if (total > 30) continue;
          const p = probabilityAnyPrizeTier(rule, wheel.games, simDraws);
          rebuilt.push({ perReal: p / total, total });
        }
        const loose = buildLooseGamesFromPool({
          rule,
          pool,
          ranked: suggestion.ranked,
          gameSize,
          count: Math.min(maxGames, 30),
          objective,
          random: seededRandom(20261211 + poolSize * 100 + gameSize),
        });
        const total = loose.length * cost;
        if (total <= 30 && loose.length > 0) {
          const p = probabilityAnyPrizeTier(rule, loose, simDraws);
          rebuilt.push({ perReal: p / total, total });
        }
      }
    }
  }
  const maxCost = Math.max(...rebuilt.map((r) => r.total));
  const floor = Math.min(0.7 * 30, 0.7 * maxCost);
  const bestPerReal = Math.max(
    ...rebuilt.filter((r) => r.total >= floor - 1e-9).map((r) => r.perReal),
  );
  check(
    "escolhida é a melhor pelo critério (reconstrução independente)",
    decision.prizeProbabilityPerReal >= bestPerReal - 1e-12,
    `escolhida ${decision.prizeProbabilityPerReal} vs melhor reconstruída ${bestPerReal}`,
  );
}

// Custo oficial combinatório: 16 dezenas = 16x o jogo de 15
check(
  "custo oficial 16 dezenas = 16x",
  automaticGameCost(rule, 16, 1, "official") === 16 &&
    automaticGameCost(rule, 15, 1, "official") === 1 &&
    automaticGameCost(rule, 19, 2, "alternative") === 2,
);

// Orçamento menor: respeita e ainda entrega jogos
const small = decideAutomaticGames({ ...input, budget: 5 });
check(
  "orçamento de R$ 5 respeitado",
  small.totalCost <= 5 + 1e-9 && small.games.length > 0,
  `${small.totalCost} com ${small.games.length} jogos`,
);
// Orçamento maior: usa mais, sem passar do teto
const big = decideAutomaticGames({ ...input, budget: 100 });
check(
  "orçamento de R$ 100 respeitado",
  big.totalCost <= 100 + 1e-9 && big.games.length > 0,
  `${big.totalCost} com ${big.games.length} jogos`,
);
// Alternativa: bilhete fixo, retorno esperado honesto presente
const alt = decideAutomaticGames({
  ...input,
  checkMode: "alternative",
  budget: 30,
});
check(
  "alternativa respeita orçamento e traz EV",
  alt.totalCost <= 30 + 1e-9 &&
    alt.expectedReturn != null &&
    alt.expectedReturn < alt.totalCost,
  `custo ${alt.totalCost} EV ${alt.expectedReturn}`,
);

// Calibração de perfil: sem histórico = equilibrado; com histórico = válido
check(
  "sem histórico, perfil equilibrado",
  calibrateSignalProfile(rule, undefined, 18) === "equilibrado" &&
    calibrateSignalProfile(rule, draws.slice(0, 10), 18) === "equilibrado",
);
check(
  "com histórico, perfil calibrado válido e determinístico",
  calibrateSignalProfile(rule, draws, 18) ===
    calibrateSignalProfile(rule, draws, 18),
);

// Outra modalidade (Mega-Sena) também decide sozinha
const mega = getLotteryRule("megasena")!;
const megaRng = seededRandom(99);
const megaDraws: number[][] = [];
for (let d = 0; d < 40; d++) {
  const universe = Array.from({ length: 60 }, (_, i) => i + 1);
  for (let s = universe.length - 1; s > 0; s--) {
    const j = Math.floor(megaRng() * (s + 1));
    [universe[s], universe[j]] = [universe[j], universe[s]];
  }
  megaDraws.push(universe.slice(0, 6).sort((a, b) => a - b));
}
const megaAnalysis = analyzeDraws(mega, megaDraws.slice(0, 30), { gamesCount: 0 });
const megaDecision = decideAutomaticGames({
  rule: mega,
  frequencies: megaAnalysis.frequencies,
  draws: megaDraws,
  grid: megaAnalysis.grid,
  budget: 30,
  unitPrice: 1,
});
check(
  "Mega-Sena decide sozinha dentro do orçamento",
  megaDecision.games.length > 0 && megaDecision.totalCost <= 30 + 1e-9,
  JSON.stringify(megaDecision.config),
);

console.log(
  `\nDecisão Lotofácil: ${JSON.stringify(decision.config)} jogos=${decision.games.length} custo=R$${decision.totalCost.toFixed(2)} P(faixa)=${(decision.probabilityAnyPrize * 100).toFixed(1)}% candidatas=${decision.candidatesEvaluated}`,
);
console.log(`${passed} PASS, ${failed} FAIL`);
process.exit(failed > 0 ? 1 : 0);
