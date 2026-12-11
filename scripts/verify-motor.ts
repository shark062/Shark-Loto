/**
 * Verificação do motor existente reforçado + gerador no modelo antigo.
 * Rodar: artifacts/api-server/node_modules/.bin/esbuild scripts/verify-motor.ts
 *        --bundle --platform=node --format=esm --outfile=/tmp/verify-motor.mjs
 *        && node /tmp/verify-motor.mjs   (a partir da raiz do repo)
 */
import { readFileSync } from "node:fs";
import {
  analyzeDraws,
  calibrateSignalProfile,
  gameFitness,
  gameOverlap,
  getLotteryRule,
  objectiveProbability,
  overlapCap,
  popularityPenalty,
  rankGamesByConstruction,
  scoreNumbers,
  selectDiversified,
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

// ── Escore único determinístico ──────────────────────────────────────────
const analysis = analyzeDraws(rule, draws, { gamesCount: 0 });
const scores1 = scoreNumbers(analysis, { objective: "faixas" });
const scores2 = scoreNumbers(analysis, { objective: "faixas" });
check(
  "escore único determinístico e cobre o universo",
  JSON.stringify(scores1) === JSON.stringify(scores2) &&
    scores1.length === 25 &&
    scores1.every((s) => s.score > 0),
);
check(
  "escore ordenado do maior para o menor",
  scores1.every((s, i) => i === 0 || scores1[i - 1].score >= s.score),
);
const profile1 = calibrateSignalProfile(rule, draws);
const profile2 = calibrateSignalProfile(rule, draws);
check(
  "calibração de perfil walk-forward determinística",
  profile1 === profile2 &&
    ["equilibrado", "quente", "frio", "cobertura"].includes(profile1),
  profile1,
);
check(
  "calibração com poucos dados cai no equilibrado",
  calibrateSignalProfile(rule, draws.slice(0, 5)) === "equilibrado",
);

// ── Geração pelo motor existente: N jogos de M dezenas ───────────────────
for (const size of [15, 17, 19, 25]) {
  const a = analyzeDraws(rule, draws, {
    gamesCount: 5,
    gameSize: size,
    objective: size > 15 ? "cravar" : "faixas",
    diversify: true,
    signalProfile: profile1,
    random: mulberry(42),
  });
  check(
    `motor gera 5 jogos de ${size} dezenas válidos`,
    a.suggestedGames.length === 5 &&
      a.suggestedGames.every(
        (g) =>
          g.numbers.length === size &&
          new Set(g.numbers).size === size &&
          g.numbers.every((n) => n >= 1 && n <= 25),
      ),
  );
}

// ── Diversificação respeitada ────────────────────────────────────────────
{
  const a = analyzeDraws(rule, draws, {
    gamesCount: 30,
    gameSize: 15,
    objective: "faixas",
    diversify: true,
    signalProfile: profile1,
    random: mulberry(7),
  });
  const ranked = rankGamesByConstruction(
    a,
    a.suggestedGames.map((g) => ({ jogo: g.numbers })),
    { objective: "faixas", signalProfile: profile1, lastDraw: draws[0] },
  );
  const cap = overlapCap(rule.totalNumbers, 15);
  const chosen = selectDiversified(ranked, 5, (c) => c.jogo, cap);
  let maxOverlap = 0;
  for (let i = 0; i < chosen.length; i++) {
    for (let j = i + 1; j < chosen.length; j++) {
      maxOverlap = Math.max(
        maxOverlap,
        gameOverlap(chosen[i].jogo, chosen[j].jogo),
      );
    }
  }
  check(
    "diversificação: sobreposição par a par dentro do teto",
    chosen.length === 5 && maxOverlap <= cap,
    `maxOverlap=${maxOverlap} cap=${cap}`,
  );
  const rankedAgain = rankGamesByConstruction(
    a,
    a.suggestedGames.map((g) => ({ jogo: g.numbers })),
    { objective: "faixas", signalProfile: profile1, lastDraw: draws[0] },
  );
  check(
    "ordenação por fitness determinística",
    JSON.stringify(ranked) === JSON.stringify(rankedAgain),
  );
}

// ── Popularidade penalizada ──────────────────────────────────────────────
check(
  "sequência 1-15 penalizada mais que jogo espalhado",
  popularityPenalty(range(1, 15)) >
    popularityPenalty([2, 4, 6, 9, 11, 13, 15, 17, 19, 20, 22, 23, 24, 25, 3]),
);
{
  const popular = range(1, 15);
  const spread = [1, 3, 4, 6, 8, 10, 12, 13, 15, 17, 19, 20, 22, 24, 25];
  check(
    "fitness prefere jogo espalhado ao popular",
    gameFitness(analysis, spread, { lastDraw: draws[0] }) >
      gameFitness(analysis, popular, { lastDraw: draws[0] }),
  );
}

// ── Probabilidade exata da faixa principal ───────────────────────────────
{
  const cravar19 = objectiveProbability(rule, "cravar", 19);
  check(
    "cravar 19 dezenas = 1 em 843 (exato)",
    cravar19.probability != null &&
      Math.abs(1 / cravar19.probability - 843) < 1,
    String(cravar19.probability),
  );
  const faixas15 = objectiveProbability(rule, "faixas", 15);
  check(
    "faixas 15 dezenas: pelo menos 11 acertos ≈ 1 em 9,4",
    faixas15.probability != null &&
      Math.abs(1 / faixas15.probability - 9.4) < 0.2,
    String(faixas15.probability),
  );
}

// ── Interface: gerador no modelo antigo, sem bagunça ─────────────────────
const generator = readFileSync(
  "artifacts/loto-shark/src/pages/Generator.tsx",
  "utf8",
);
check(
  "gerador tem campo Quantidade de dezenas",
  generator.includes("Quantidade de dezenas") &&
    generator.includes('data-testid="numbers-count-input"'),
);
check(
  "gerador tem campo Quantidade de jogos",
  generator.includes("Quantidade de jogos") &&
    generator.includes('data-testid="games-count-input"'),
);
check(
  "campos começam em branco e dezenas limpa ao trocar de modalidade",
  generator.includes("numbersCount: undefined") &&
    generator.includes("gamesCount: undefined") &&
    generator.includes("form.setValue('numbersCount', undefined)"),
);
check(
  "sem painel automático/grupo/garantia/orçamento/ajuste manual",
  !/UnifiedPanel|WheelPanel|generatorMode|Fechamento|orçamento|Ajustar manualmente|grupo de dezenas|garantia/i.test(
    generator,
  ),
);
check(
  "objetivo Faixas/Cravar e conferência Oficial/Alternativa presentes",
  generator.includes("ObjectiveSelector") &&
    generator.includes("CheckModeSelector"),
);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
