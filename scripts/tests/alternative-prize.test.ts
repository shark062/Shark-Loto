import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAlternativePrize,
  getAlternativeRow,
  getAlternativeTable,
} from "../../lib/lottery-engine/src/alternative";

test("alternative payout tables exist for all four SuperJogo modalities", () => {
  for (const id of ["super6", "super5", "lotinha", "chispaloto"]) {
    const table = getAlternativeTable(id);
    assert.ok(table, `missing alternative payout table: ${id}`);
    assert.equal(table.lotteryId, id);
    assert.equal(table.baseTicket, 1);
    assert.ok(table.rows.length > 0);
  }
});

test("Super 6 pays the published R$ 8,000 for a 14-number ticket with six hits", () => {
  const result = calculateAlternativePrize(
    "super6",
    Array.from({ length: 14 }, (_, i) => i + 1),
    [1, 2, 3, 4, 5, 6],
    1,
  );
  assert.equal(result.hits, 6);
  assert.equal(result.amount, 8000);
  assert.equal(result.tierHits, 6);
});

test("Super 5 pays the published R$ 10,000 for a 13-number ticket with five hits", () => {
  const result = calculateAlternativePrize(
    "super5",
    Array.from({ length: 13 }, (_, i) => i + 1),
    [1, 2, 3, 4, 5],
    1,
  );
  assert.equal(result.hits, 5);
  assert.equal(result.amount, 10000);
});

test("Lotinha pays the published R$ 75,000 for a 15-number ticket with fifteen hits", () => {
  const result = calculateAlternativePrize(
    "lotinha",
    Array.from({ length: 15 }, (_, i) => i + 1),
    Array.from({ length: 15 }, (_, i) => i + 1),
    1,
  );
  assert.equal(result.hits, 15);
  assert.equal(result.amount, 75000);
});

test("Chispaloto pays the published R$ 3,000 for a six-number ticket with five hits", () => {
  const result = calculateAlternativePrize(
    "chispaloto",
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 4, 5],
    1,
  );
  assert.equal(result.hits, 5);
  assert.equal(result.amount, 3000);
});

test("alternative tables do not pay incomplete hits or unlisted ticket sizes", () => {
  const missed = calculateAlternativePrize("super6", Array.from({ length: 14 }, (_, i) => i + 1), [1, 2, 3, 4, 5, 60], 1);
  assert.equal(missed.amount, 0);
  const unlisted = calculateAlternativePrize("super6", Array.from({ length: 21 }, (_, i) => i + 1), [1, 2, 3, 4, 5, 6], 1);
  assert.equal(unlisted.amount, 0);
  assert.equal(getAlternativeRow("chispaloto", 11), undefined);
});

test("alternative prize scaling respects the published maximum prize cap", () => {
  const result = calculateAlternativePrize(
    "super5",
    Array.from({ length: 13 }, (_, i) => i + 1),
    [1, 2, 3, 4, 5],
    20,
  );
  assert.equal(result.amount, 75000);
  assert.equal(result.capped, true);
});
