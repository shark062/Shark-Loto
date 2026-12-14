import test from "node:test";
import assert from "node:assert/strict";
import { fetchLatestDraw } from "../../artifacts/api-server/src/lib/lotteryData";

test("concurrent latest-draw requests share one upstream lookup", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({
      numero: 4000,
      dezenas: ["01", "02", "03", "04", "05", "06"],
      dataApuracao: "14/12/2026",
      valorEstimadoProximoConcurso: 1_000_000,
      numeroConcursoProximo: 4001,
      dataProximoConcurso: "16/12/2026",
      valorAcumuladoConcursoEspecial: 1_000_000,
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;

  try {
    const [first, second] = await Promise.all([
      fetchLatestDraw("megasena"),
      fetchLatestDraw("megasena"),
    ]);
    assert.ok(first);
    assert.ok(second);
    assert.equal(calls, 1, "simultaneous callers must share the upstream request");

    await fetchLatestDraw("megasena");
    assert.equal(calls, 1, "the completed result must still use the existing cache");

    await fetchLatestDraw("megasena", { bypassCache: true });
    assert.equal(calls, 2, "an explicit cache bypass must still refresh the source");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
