import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_LOTTERY_RULES, type LotteryRule } from "../../lib/lottery-engine/src/rules";
import { analyzeDraws } from "../../lib/lottery-engine/src/engine";
import { gerarJogosMaster } from "../../artifacts/api-server/src/core/sharkEngine";

const SNAPSHOT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "__snapshots__/characterization.json");
const SEED = 0x5A4B4C;
const GAMES = 10;
const ENGINE_MODALITIES = new Set(["maismilionaria", "super6", "super5", "lotinha", "chispaloto"]);

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleWithoutReplacement(pool: number[], count: number, random: () => number): number[] {
  const values = [...pool];
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values.slice(0, count).sort((a, b) => a - b);
}

function buildDrawFixture(rule: LotteryRule, seed: number): number[][] {
  const random = mulberry32(seed);
  const universe = Array.from({ length: rule.totalNumbers }, (_, i) => rule.startNumber + i);
  return Array.from({ length: 30 }, () => {
    if (rule.id === "supersete") {
      return Array.from({ length: rule.drawCount }, () => Math.floor(random() * 10));
    }
    return sampleWithoutReplacement(universe, rule.drawCount, random);
  });
}

function captureLegacy(rule: LotteryRule): unknown {
  const draws = buildDrawFixture(rule, SEED ^ rule.id.split("").reduce((n, c) => n + c.charCodeAt(0), 0));
  const effectiveStrategy = ENGINE_MODALITIES.has(rule.id) ? "engine" : "mixed";
  if (effectiveStrategy === "engine") {
    const analysis = analyzeDraws(rule, draws, {
      gamesCount: GAMES,
      gameSize: rule.minNumbers,
      logics: Array.from({ length: GAMES }, (_, i) => (["balanced", "hot", "cold"] as const)[i % 3]),
      random: mulberry32(SEED),
      diversify: true,
    });
    return {
      lotteryId: rule.id,
      effectiveStrategy,
      games: analysis.suggestedGames.map((game) => ({
        numbers: game.numbers,
        strategy: game.logic,
        score: Math.round(game.fitScore * 100),
        confidence: Number(Math.min(0.95, 0.55 + Math.round(game.fitScore * 100) / 600).toFixed(2)),
      })),
    };
  }

  const originalRandom = Math.random;
  Math.random = mulberry32(SEED ^ rule.id.length);
  try {
    const output = gerarJogosMaster(draws, GAMES, rule.totalNumbers, rule.minNumbers, undefined, rule.id);
    return {
      lotteryId: rule.id,
      effectiveStrategy,
      games: output.jogos.map((game) => ({
        numbers: game.jogo,
        strategy: game.origem,
        score: game.score,
        confidence: Number(Math.min(0.95, 0.55 + game.score / 600).toFixed(2)),
      })),
    };
  } finally {
    Math.random = originalRandom;
  }
}

test("legacy characterization covers every registered official and alternative modality", () => {
  const modalities = ALL_LOTTERY_RULES.map((rule) => captureLegacy(rule));
  assert.equal(modalities.length, 13);
  assert.equal(new Set(modalities.map((entry) => (entry as { lotteryId: string }).lotteryId)).size, 13);

  const snapshot = {
    schemaVersion: 1,
    sourceCommit: "0388c38e7242b0ab2e431abb65efd4e5be24f6b7",
    seed: SEED,
    gamesPerModality: GAMES,
    note: "Deterministic characterization fixtures. These capture legacy generator behavior; they are not historical draw data or predictive evidence.",
    modalities,
  };

  const serialized = JSON.stringify(snapshot, null, 2) + "\n";
  const fingerprint = createHash("sha256").update(serialized).digest("hex");
  const baseline = {
    schemaVersion: 1,
    sourceCommit: snapshot.sourceCommit,
    seed: SEED,
    gamesPerModality: GAMES,
    sha256: fingerprint,
    note: "Post-ranking-removal SHA-256 fingerprint; the pre-change legacy fingerprint is preserved separately.",
  };

  if (process.env.UPDATE_CHARACTERIZATION === "1") {
    mkdirSync(dirname(SNAPSHOT_PATH), { recursive: true });
    writeFileSync(SNAPSHOT_PATH, JSON.stringify(baseline, null, 2) + "\n");
  }

  assert.ok(existsSync(SNAPSHOT_PATH), "Snapshot ausente. Execute UPDATE_CHARACTERIZATION=1 pnpm run test:characterization para gerar a referência inicial.");
  const committed = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8"));
  assert.deepEqual(baseline, committed, "A saída do motor mudou em relação ao fingerprint pós-remoção.");
  const preRanking = JSON.parse(readFileSync(resolve(dirname(SNAPSHOT_PATH), "characterization-pre-ranking.json"), "utf8"));
  assert.equal(preRanking.sha256, "5224e27c9248a78a426af086d655e1ac3524046b6bc105ecd87304224fc41c13", "O baseline legado anterior deve permanecer preservado.");
});
