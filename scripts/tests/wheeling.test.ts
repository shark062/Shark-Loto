import test from "node:test";
import assert from "node:assert/strict";
import { LOTTERIES } from "../../lib/lottery-engine/src/rules";
import { buildFullWheel } from "../../lib/lottery-engine/src/wheeling";
import { fullWheelSchema } from "../../artifacts/api-server/src/lib/validation";

test("full wheel covers every pair in the pool", () => {
  const rule = { ...LOTTERIES.find((item) => item.id === "megasena")!, minNumbers: 3, maxNumbers: 3 };
  const result = buildFullWheel(rule, {
    poolNumbers: [1, 2, 3, 4, 5, 6],
    gameSize: 3,
    coverageStrength: 2,
    maxGames: 20,
    ticketCost: 1,
    budget: 20,
  });
  assert.equal(result.generated, true);
  assert.equal(result.requiredGames, 20);
  assert.equal(result.generatedGames, 20);
  assert.equal(result.coveragePercent, 100);
  assert.equal(result.coverageMultiplicity, 4);
  assert.equal(result.games.length, 20);

  // Verifica cobertura real, e não apenas a contagem teórica de jogos.
  const pairCounts = new Map<string, number>();
  for (const game of result.games) {
    for (let i = 0; i < game.length; i++) {
      for (let j = i + 1; j < game.length; j++) {
        const key = [game[i], game[j]].sort((a, b) => a - b).join(",");
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
  }
  assert.equal(pairCounts.size, 15);
  assert.ok([...pairCounts.values()].every((count) => count === 4));
});

test("full wheel refuses to imply coverage when the game limit is too low", () => {
  const rule = { ...LOTTERIES.find((item) => item.id === "megasena")!, minNumbers: 3, maxNumbers: 3 };
  const result = buildFullWheel(rule, {
    poolNumbers: [1, 2, 3, 4, 5, 6],
    gameSize: 3,
    coverageStrength: 2,
    maxGames: 19,
    ticketCost: 1,
    budget: 100,
  });
  assert.equal(result.generated, false);
  assert.equal(result.games.length, 0);
  assert.equal(result.requiredGames, 20);
  assert.equal(result.coveragePercent, 0);
});

test("full wheel respects the budget before generating games", () => {
  const rule = { ...LOTTERIES.find((item) => item.id === "megasena")!, minNumbers: 3, maxNumbers: 3 };
  const result = buildFullWheel(rule, {
    poolNumbers: [1, 2, 3, 4, 5, 6],
    gameSize: 3,
    coverageStrength: 2,
    maxGames: 20,
    ticketCost: 2,
    budget: 39,
  });
  assert.equal(result.generated, false);
  assert.equal(result.projectedCost, 40);
  assert.equal(result.games.length, 0);
});


test("full wheel rejects duplicate, out-of-range and malformed pool values", () => {
  const rule = { ...LOTTERIES.find((item) => item.id === "megasena")!, minNumbers: 3, maxNumbers: 3 };
  for (const poolNumbers of [[1, 2, 2, 3], [0, 1, 2, 3], [1, 2, 61, 3], [1, 2, 3.5, 4]]) {
    const result = buildFullWheel(rule, {
      poolNumbers,
      gameSize: 3,
      coverageStrength: 1,
      maxGames: 100,
      ticketCost: 1,
      budget: 100,
    });
    assert.equal(result.generated, false);
    assert.equal(result.games.length, 0);
    assert.equal(result.coveragePercent, 0);
  }
});

test("full wheel validates game size, coverage strength and game limit", () => {
  const rule = { ...LOTTERIES.find((item) => item.id === "megasena")!, minNumbers: 3, maxNumbers: 3 };
  const base = {
    poolNumbers: [1, 2, 3, 4],
    gameSize: 3,
    coverageStrength: 2,
    maxGames: 100,
    ticketCost: 1,
    budget: 100,
  };
  assert.equal(buildFullWheel(rule, { ...base, gameSize: 2 }).generated, false);
  assert.equal(buildFullWheel(rule, { ...base, gameSize: 5 }).generated, false);
  assert.equal(buildFullWheel(rule, { ...base, coverageStrength: 4 }).generated, false);
  assert.equal(buildFullWheel(rule, { ...base, maxGames: 0 }).generated, false);
  assert.equal(buildFullWheel(rule, { ...base, maxGames: 5001 }).generated, false);
});

test("full wheel supports zero-based lottery universes without changing number labels", () => {
  const rule = LOTTERIES.find((item) => item.id === "lotomania")!;
  const result = buildFullWheel(rule, {
    poolNumbers: Array.from({ length: 50 }, (_, i) => i),
    gameSize: 50,
    coverageStrength: 2,
    maxGames: 1,
    ticketCost: 1,
    budget: 10,
  });
  assert.equal(result.generated, true);
  assert.deepEqual(result.poolNumbers, Array.from({ length: 50 }, (_, i) => i));
  assert.equal(result.requiredGames, 1);
  assert.equal(result.coverageMultiplicity, 1);
});

test("full wheel returns no partial output when combinations exceed the configured ceiling", () => {
  const rule = LOTTERIES.find((item) => item.id === "megasena")!;
  const largeGameRule = { ...rule, minNumbers: 10, maxNumbers: 10 };
  const result = buildFullWheel(largeGameRule, {
    poolNumbers: Array.from({ length: 20 }, (_, i) => i + 1),
    gameSize: 10,
    coverageStrength: 2,
    maxGames: 5000,
    ticketCost: 1,
    budget: 100000,
  });
  assert.equal(result.generated, false);
  assert.equal(result.games.length, 0);
  assert.equal(result.coveragePercent, 0);
  assert.ok(result.requiredGames > 5000);
});


test("full-wheel API schema applies defaults and validates pool, cost and budget", () => {
  const parsed = fullWheelSchema.parse({
    poolNumbers: [1, 2, 3, 4, 5, 6],
    gameSize: 6,
    coverageStrength: 2,
    ticketCost: 2.5,
    budget: 50,
  });
  assert.equal(parsed.lotteryId, "megasena");
  assert.equal(parsed.maxGames, 5000);
  assert.equal(parsed.ticketCost, 2.5);
  assert.equal(fullWheelSchema.safeParse({
    lotteryId: "megasena",
    poolNumbers: [1, 2, 3],
    gameSize: 6,
    coverageStrength: 2,
    maxGames: 5001,
    ticketCost: 1,
    budget: 10,
  }).success, false);
  assert.equal(fullWheelSchema.safeParse({
    lotteryId: "megasena",
    poolNumbers: [1, 2, 3],
    gameSize: 6,
    coverageStrength: 2,
    maxGames: 100,
    ticketCost: 0,
    budget: 10,
  }).success, false);
  assert.equal(fullWheelSchema.safeParse({
    lotteryId: "megasena",
    poolNumbers: Array.from({ length: 100 }, (_, i) => i),
    gameSize: 6,
    coverageStrength: 2,
    maxGames: 100,
    ticketCost: 1,
    budget: 100,
  }).success, true);
  assert.equal(fullWheelSchema.safeParse({
    lotteryId: "super5",
    poolNumbers: Array.from({ length: 80 }, (_, i) => i + 1),
    gameSize: 60,
    coverageStrength: 60,
    maxGames: 1,
    ticketCost: 1,
    budget: 1,
  }).success, true);
});
