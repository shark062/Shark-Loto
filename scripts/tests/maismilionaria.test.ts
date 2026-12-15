import test from "node:test";
import assert from "node:assert/strict";
import { getLotteryRule, objectiveProbability } from "../../lib/lottery-engine/src/index.ts";
import {
  calculatePrize,
  parsePrizeTiers,
  prizeExtrasFromDraw,
  type PrizeTier,
} from "../../artifacts/api-server/src/lib/prize";

test("+Milionária usa matriz principal 6–12 de 1 a 50 e sorteia 6 dezenas", () => {
  const rule = getLotteryRule("maismilionaria");
  assert.ok(rule);
  assert.equal(rule.minNumbers, 6);
  assert.equal(rule.maxNumbers, 12);
  assert.equal(rule.totalNumbers, 50);
  assert.equal(rule.startNumber, 1);
  assert.equal(rule.drawCount, 6);
  assert.equal(rule.minHits, 2);
  assert.deepEqual(rule.drawDays, ["Qua", "Sex"]);
  assert.equal(rule.drawTime, "21:00");
  assert.equal(rule.sundayDrawTime, undefined);
});

test("normaliza os dois trevos como matriz separada", () => {
  const extras = prizeExtrasFromDraw(
    "maismilionaria",
    { trevosSorteados: ["2", "5"] },
    JSON.stringify({ trevos: [2, 5] }),
  );
  assert.deepEqual(extras.drawnTrevos, [2, 5]);
  assert.deepEqual(extras.selectedTrevos, [2, 5]);
});

test("calcula a faixa fixa de 3 dezenas + 2 trevos (R$ 50)", () => {
  const result = calculatePrize(
    "maismilionaria",
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 7, 8, 9],
    [],
    { specialChoice: JSON.stringify({ trevos: [1, 2] }), drawnTrevos: [1, 2] },
  );
  assert.equal(result.hitsFirstDraw, 3);
  assert.equal(result.hitsTrevos, 2);
  assert.equal(result.amount, 50);
});

test("calcula a faixa fixa de 3 dezenas + 1 trevo (R$ 24)", () => {
  const result = calculatePrize(
    "maismilionaria",
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 7, 8, 9],
    [],
    { specialChoice: JSON.stringify({ trevos: [1, 2] }), drawnTrevos: [1, 3] },
  );
  assert.equal(result.hitsTrevos, 1);
  assert.equal(result.amount, 24);
});

test("não confere prêmio se os trevos do resultado estiverem ausentes", () => {
  const result = calculatePrize(
    "maismilionaria",
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 7, 8, 9],
    [],
    { specialChoice: JSON.stringify({ trevos: [1, 2] }) },
  );
  assert.equal(result.hitsTrevos, null);
  assert.equal(result.amount, 0);
});

test("interpreta as faixas variáveis pelo número de dezenas e trevos", () => {
  const tiers: PrizeTier[] = [{
    tier: 1,
    name: "6 acertos + 2 trevos",
    hits: 6,
    winners: 1,
    prizeAmount: 1000,
    drawIndex: null,
    special: null,
    trevos: [2],
  }];
  const result = calculatePrize(
    "maismilionaria",
    [1, 2, 3, 4, 5, 6, 7],
    [1, 2, 3, 4, 5, 6],
    tiers,
    { specialChoice: JSON.stringify({ trevos: [1, 2] }), drawnTrevos: [1, 2] },
  );
  assert.equal(result.amount, 1000);
});

test("parsePrizeTiers identifica 1 ou nenhum trevo", () => {
  const tiers = parsePrizeTiers({
    listaRateioPremio: [
      { faixa: 8, descricao: "3 acertos + 1 ou nenhum trevo", ganhadores: 2, valorPremio: "24,00" },
    ],
  });
  assert.deepEqual(tiers[0]?.trevos, [0, 1]);
  assert.equal(tiers[0]?.hits, 3);
});

test("aposta combinada com 3 trevos calcula duas combinações de 3+1", () => {
  const result = calculatePrize(
    "maismilionaria",
    [1, 2, 3, 4, 5, 6],
    [1, 2, 3, 7, 8, 9],
    [],
    { specialChoice: JSON.stringify({ trevos: [1, 2, 3] }), drawnTrevos: [1, 4] },
  );
  assert.equal(result.hitsTrevos, 1);
  assert.equal(result.amount, 48);
});

test("probabilidade da +Milionária inclui a segunda matriz", () => {
  const rule = getLotteryRule("maismilionaria");
  assert.ok(rule);
  const result = objectiveProbability(rule, "cravar", 6, 2);
  const expected = (1 / 15890700) * (1 / 15);
  assert.ok(result.probability !== null);
  assert.ok(Math.abs(result.probability - expected) < 1e-12);
});

test("parseia a nomenclatura oficial de prognósticos certos e trevos", () => {
  const tiers = parsePrizeTiers({
    listaRateioPremio: [
      { faixa: 1, descricao: "6 prognósticos certos + acerto de 2 trevos", ganhadores: 1, valorPremio: "1000000,00" },
      { faixa: 2, descricao: "6 prognósticos certos + acerto de 1 ou nenhum trevo", ganhadores: 3, valorPremio: "50000,00" },
    ],
  });
  assert.equal(tiers[0]?.hits, 6);
  assert.deepEqual(tiers[0]?.trevos, [2]);
  assert.equal(tiers[1]?.hits, 6);
  assert.deepEqual(tiers[1]?.trevos, [0, 1]);
});
