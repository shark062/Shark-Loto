import test from "node:test";
import assert from "node:assert/strict";
import { runCoverage } from "../../lib/lottery-engine/src/coverage/registry";
import { generateWithFacade, FacadeGenerationError } from "../../lib/lottery-engine/src/coverage/facade";
import { validateGeneratedGames } from "../../lib/lottery-engine/src/coverage/validation";
import { runSimulatedAnnealing } from "../../lib/lottery-engine/src/coverage/strategies/simulatedAnnealing";
import { verifyGuarantee } from "../../lib/lottery-engine/src/coverage/guarantee/verifier";

test("SA respeita timeout forçado sem loop infinito", () => {
  const result = runSimulatedAnnealing({
    lotteryId: "lotofacil", strategy: "sa", ticketCost: 0, maxGames: 1,
    groupSize: 18, seed: 2, timeoutMs: 0,
  });
  assert.equal(result.stopReason, "timeout");
});

test("estratégia não permitida falha com mensagem explícita", () => {
  assert.throws(
    () => runCoverage({ lotteryId: "supersete", strategy: "sa", ticketCost: 0 }),
    /STRATEGY_NOT_ALLOWED/,
  );
});

test("modalidade fora da allowlist usa legado sem contabilizar fallback", async () => {
  let called = false;
  const out = await generateWithFacade(
    { lotteryId: "loteca", ticketCost: 0 },
    () => { called = true; return "legacy"; },
    undefined,
    { ENABLE_COVERAGE_ENGINE: "true", COVERAGE_ENGINE_MODALITIES: "lotofacil", COVERAGE_ENGINE_FALLBACK: "true" },
  );
  assert.equal(called, true);
  assert.equal(out.fallbackUsed, false);
  assert.equal(out.engine, "legacy");
  assert.equal(out.fallbackReason, undefined);
});

test("feature flag OFF preserva legado sem marcar fallback", async () => {
  const out = await generateWithFacade(
    { lotteryId: "lotofacil", ticketCost: 0 },
    () => "legacy",
    undefined,
    { ENABLE_COVERAGE_ENGINE: "false" },
  );
  assert.equal(out.result, "legacy");
  assert.equal(out.fallbackUsed, false);
  assert.equal(out.fallbackReason, undefined);
});

test("estratégia explicitamente legacy não aciona cobertura nem conta fallback", async () => {
  let coverageCalled = false;
  const out = await generateWithFacade(
    { lotteryId: "lotofacil", strategy: "legacy", ticketCost: 0 },
    () => "legacy",
    () => { coverageCalled = true; throw new Error("COVERAGE_SHOULD_NOT_RUN"); },
    { ENABLE_COVERAGE_ENGINE: "true", COVERAGE_ENGINE_MODALITIES: "lotofacil", COVERAGE_ENGINE_FALLBACK: "true" },
  );
  assert.equal(coverageCalled, false);
  assert.equal(out.engine, "legacy");
  assert.equal(out.fallbackUsed, false);
});

test("erro real de cobertura seguido de legado bem-sucedido conta um fallback", async () => {
  const out = await generateWithFacade(
    { lotteryId: "lotofacil", ticketCost: 0 },
    () => "legacy",
    () => { throw new Error("COVERAGE_TEST_FAILURE"); },
    { ENABLE_COVERAGE_ENGINE: "true", COVERAGE_ENGINE_MODALITIES: "lotofacil", COVERAGE_ENGINE_FALLBACK: "true" },
  );
  assert.equal(out.result, "legacy");
  assert.equal(out.fallbackUsed, true);
  assert.equal(out.fallbackReason, "COVERAGE_TEST_FAILURE");
});

test("falha da cobertura e do legado preserva as duas causas", async () => {
  await assert.rejects(
    generateWithFacade(
      { lotteryId: "lotofacil", ticketCost: 0 },
      () => { throw new Error("LEGACY_TEST_FAILURE"); },
      () => { throw new Error("COVERAGE_TEST_FAILURE"); },
      { ENABLE_COVERAGE_ENGINE: "true", COVERAGE_ENGINE_MODALITIES: "lotofacil", COVERAGE_ENGINE_FALLBACK: "true" },
    ),
    (error: unknown) => {
      assert.ok(error instanceof FacadeGenerationError);
      assert.equal(error.code, "COVERAGE_AND_LEGACY_FAILED");
      assert.match(String(error.coverageError), /COVERAGE_TEST_FAILURE/);
      assert.match(String(error.legacyError), /LEGACY_TEST_FAILURE/);
      return true;
    },
  );
});

test("validador exige quantidade solicitada, 15 dezenas únicas e faixa 1–25 na Lotofácil", () => {
  const validGames = [
    Array.from({ length: 15 }, (_, i) => i + 1),
    Array.from({ length: 15 }, (_, i) => i + 6),
  ];
  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: validGames, expectedGames: 2, expectedNumbers: 15,
  }).valid, true);

  const duplicate = [...validGames[0]];
  duplicate[14] = duplicate[13];
  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: [duplicate], expectedGames: 1, expectedNumbers: 15,
  }).valid, false);

  const outOfRange = [...validGames[0]];
  outOfRange[14] = 26;
  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: [outOfRange], expectedGames: 1, expectedNumbers: 15,
  }).valid, false);

  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: [validGames[0]], expectedGames: 2, expectedNumbers: 15,
  }).valid, false);
});

test("validador rejeita jogo vazio, tamanho incorreto e cardinalidade inesperada", () => {
  const valid = Array.from({ length: 15 }, (_, i) => i + 1);
  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: [[]], expectedGames: 1, expectedNumbers: 15,
  }).valid, false);
  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: [valid.slice(0, 14)], expectedGames: 1, expectedNumbers: 15,
  }).valid, false);
  assert.equal(validateGeneratedGames({
    lotteryId: "lotofacil", games: [valid, valid], expectedGames: 1, expectedNumbers: 15,
  }).valid, false);
});

test("validador preserva repetição posicional permitida no Super Sete", () => {
  const result = validateGeneratedGames({
    lotteryId: "supersete", games: [[0, 1, 1, 3, 4, 5, 9]],
    expectedGames: 1, expectedNumbers: 7,
  });
  assert.equal(result.valid, true);
});

test("verifier rejeita grupos fora do universo sem emitir prova falsa", () => {
  const group = Array.from({ length: 18 }, (_, i) => i + 1);
  group[17] = 99;
  const proof = verifyGuarantee(
    { lotteryId: "lotofacil", tickets: [group], group, hits: 13 },
    { exhaustive: true },
  );
  assert.equal(proof.verified, false);
  assert.equal(proof.checkedDraws, 0);
});

test("SA respeita orçamento e não completa jogos além do valor disponível", () => {
  const result = runSimulatedAnnealing({
    lotteryId: "lotofacil", ticketCost: 100, budget: 0, maxGames: 10,
    groupSize: 18, seed: 7, timeoutMs: 100,
  });
  assert.equal(result.tickets.length, 0);
  assert.equal(result.stopReason, "budget");
  assert.equal(result.cost, 0);
  assert.equal(result.guaranteeProof.verified, false);
  assert.match(result.message ?? "", /Orçamento insuficiente/);
});

test("estratégia random respeita orçamento e não emite garantia sem bilhetes", () => {
  const result = runCoverage({
    lotteryId: "megasena", strategy: "random", ticketCost: 100,
    budget: 0, maxGames: 10, seed: 5,
  });
  assert.equal(result.tickets.length, 0);
  assert.equal(result.stopReason, "budget");
  assert.equal(result.cost, 0);
  assert.equal(result.guaranteeProof.verified, false);
});
