import test from "node:test";
import assert from "node:assert/strict";
import { LOTTERIES } from "../../lib/lottery-engine/src/rules";
import { sanitizeDraws, validateGame } from "../../lib/lottery-engine/src/engine";
import { buildFullWheel } from "../../lib/lottery-engine/src/wheeling";

test("Super Sete preserva posição e repetição dos dígitos no histórico", () => {
  const rule = LOTTERIES.find((item) => item.id === "supersete")!;
  const draw = [9, 1, 9, 2, 8, 0, 3];
  assert.deepEqual(sanitizeDraws(rule, [draw]), [draw]);
});

test("Super Sete valida sete colunas sem impor soma ou paridade combinatória", () => {
  const rule = LOTTERIES.find((item) => item.id === "supersete")!;
  const result = validateGame(rule, [9, 1, 9, 2, 8, 0, 3]);
  assert.equal(result.valid, true);
});

test("Super Sete rejeita fechamento combinatório", () => {
  const rule = LOTTERIES.find((item) => item.id === "supersete")!;
  const result = buildFullWheel(rule, {
    poolNumbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    gameSize: 7,
    coverageStrength: 1,
    maxGames: 5000,
    ticketCost: 1,
    budget: 5000,
  });
  assert.equal(result.generated, false);
  assert.match(result.reason ?? "", /Super Sete/);
  assert.equal(result.games.length, 0);
});

test("Lotomania aceita o tamanho oficial de 50 dezenas", () => {
  const rule = LOTTERIES.find((item) => item.id === "lotomania")!;
  const game = Array.from({ length: 50 }, (_, index) => index);
  assert.equal(validateGame(rule, game).valid, true);
});
