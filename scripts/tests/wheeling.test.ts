import test from "node:test";
import assert from "node:assert/strict";
import { LOTTERIES } from "../../lib/lottery-engine/src/rules";
import { buildFullWheel } from "../../lib/lottery-engine/src/wheeling";

test("full wheel covers every pair in the pool", () => {
  const rule = LOTTERIES.find((item) => item.id === "megasena")!;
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
});

test("full wheel refuses to imply coverage when the game limit is too low", () => {
  const rule = LOTTERIES.find((item) => item.id === "megasena")!;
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
  const rule = LOTTERIES.find((item) => item.id === "megasena")!;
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
