import test from "node:test";
import assert from "node:assert/strict";
import { ALL_LOTTERY_RULES, LOTTERIES } from "../../lib/lottery-engine/src/rules";
import { analyzeDraws, sanitizeDraws } from "../../lib/lottery-engine/src/engine";
import { analyzePortfolio } from "../../lib/lottery-engine/src/portfolio";
import { parseHistoryWindow } from "../../artifacts/api-server/src/lib/historyWindow";
import { overlapCap, probabilityExactlyHits, probabilityAtLeastHits, selectDiversified } from "../../lib/lottery-engine/src/strategy";

test("all modalities have unique IDs and valid number ranges", () => {
  const ids = ALL_LOTTERY_RULES.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const rule of ALL_LOTTERY_RULES) {
    assert.ok(rule.totalNumbers > 0, rule.id);
    assert.ok(rule.drawCount > 0 && rule.drawCount <= rule.totalNumbers, rule.id);
    assert.ok(rule.minNumbers >= rule.drawCount, rule.id);
    assert.ok(rule.maxNumbers >= rule.minNumbers, rule.id);
    assert.ok(rule.startNumber >= 0, rule.id);
  }
});

test("draw sanitization rejects incomplete draws and preserves Super Sete repeated digits", () => {
  const mega = LOTTERIES.find((rule) => rule.id === "megasena")!;
  assert.deepEqual(sanitizeDraws(mega, [[1, 2, 3, 4, 5, 6], [1, 1, 2, 3, 4, 5]]), [[1, 2, 3, 4, 5, 6]]);
  const superSete = LOTTERIES.find((rule) => rule.id === "supersete")!;
  assert.deepEqual(sanitizeDraws(superSete, [[1, 1, 2, 3, 4, 5, 6]]), [[1, 1, 2, 3, 4, 5, 6]]);
});

test("hypergeometric probabilities sum to one for standard lottery formats", () => {
  for (const rule of LOTTERIES.filter((item) => item.id !== "supersete")) {
    const chosen = rule.minNumbers;
    const total = Array.from(
      { length: Math.min(rule.drawCount, chosen) + 1 },
      (_, hits) => probabilityExactlyHits(rule, chosen, hits) ?? 0,
    ).reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(total - 1) < 1e-9, `${rule.id}: probability total ${total}`);
    const tier = probabilityAtLeastHits(rule, chosen);
    assert.ok(tier === null || (tier >= 0 && tier <= 1), rule.id);
  }
});

test("diversified selection avoids exact duplicates when alternatives exist", () => {
  const candidates = [[1, 2, 3], [1, 2, 3], [4, 5, 6], [7, 8, 9]];
  const selected = selectDiversified(candidates, 3, (game) => game, 1);
  const keys = selected.map((game) => [...game].sort((a, b) => a - b).join(","));
  assert.equal(selected.length, 3);
  assert.equal(new Set(keys).size, 3);
  assert.equal(overlapCap(60, 6), 1);
});

test("portfolio reports coverage, per-number use and mixed-size expected overlap", () => {
  const rule = {
    id: "test", displayName: "Test", emoji: "", minNumbers: 2, maxNumbers: 3,
    totalNumbers: 5, startNumber: 1, drawCount: 2, drawDays: [], drawTime: "00:00",
    isActive: true, gridCols: 5, minHits: 1,
  };
  const result = analyzePortfolio(rule, [[1, 2], [2, 3, 4]]);
  assert.equal(result.gamesAnalyzed, 2);
  assert.equal(result.uniqueNumbers, 4);
  assert.equal(result.coveragePercent, 80);
  assert.equal(result.numberUsage.find((entry) => entry.number === 2)?.games, 2);
  assert.equal(result.meanOverlap, 1);
  assert.equal(result.expectedMeanOverlap, 1.2);
  assert.equal(result.duplicatePairs, 0);
});

test("empty portfolio returns finite zero metrics", () => {
  const rule = LOTTERIES.find((item) => item.id === "megasena")!;
  const result = analyzePortfolio(rule, []);
  assert.equal(result.gamesAnalyzed, 0);
  assert.equal(result.coveragePercent, 0);
  assert.equal(result.meanOverlap, 0);
  assert.ok(Number.isFinite(result.expectedMeanOverlap));
});


test("analysis, heatmap and suggested games run for every official and alternative modality", () => {
  for (const rule of ALL_LOTTERY_RULES) {
    const draws = Array.from({ length: 5 }, (_, drawIndex) =>
      Array.from({ length: rule.drawCount }, (_, numberIndex) =>
        rule.startNumber + ((drawIndex * rule.drawCount + numberIndex) % rule.totalNumbers),
      ),
    );
    const result = analyzeDraws(rule, draws, {
      gamesCount: 2,
      gameSize: rule.minNumbers,
      random: () => 0.42,
    });
    assert.equal(result.drawsAnalyzed, 5, rule.id);
    assert.equal(result.frequencies.length, rule.totalNumbers, rule.id);
    assert.equal(result.heatmap.length, rule.totalNumbers, rule.id);
    assert.equal(result.suggestedGames.length, 2, rule.id);
    for (const game of result.suggestedGames) {
      assert.equal(game.numbers.length, rule.minNumbers, rule.id);
      assert.ok(game.numbers.every((number) =>
        number >= rule.startNumber && number < rule.startNumber + rule.totalNumbers,
      ), rule.id);
    }
  }
});


test("historical window parser accepts only supported window values", () => {
  for (const value of ["10", "20", "30", "50", "100"]) {
    assert.equal(parseHistoryWindow(value), Number(value));
  }
  for (const value of ["", "0", "15", "101", "10abc", "10.5", " 20x "]) {
    assert.equal(parseHistoryWindow(value), 30);
  }
  assert.equal(parseHistoryWindow(undefined), 30);
  assert.equal(parseHistoryWindow("invalid", 50), 50);
});
