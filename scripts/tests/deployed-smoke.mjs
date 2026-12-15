import assert from "node:assert/strict";

const base = (process.env.SHARK_LOTO_API_BASE_URL ?? "").replace(/\/$/, "");
const frontendOrigin = process.env.SHARK_LOTO_FRONTEND_ORIGIN ?? "";

assert.ok(base, "SHARK_LOTO_API_BASE_URL is required");
assert.ok(frontendOrigin, "SHARK_LOTO_FRONTEND_ORIGIN is required");

async function json(path) {
  const response = await fetch(`${base}${path}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => null);
  assert.equal(response.status, 200, `${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  assert.ok(body && typeof body === "object", `${path} did not return JSON`);
  return body;
}

// Readiness check includes a real SELECT 1 and verifies the required tables.
const health = await json("/api/health");
assert.equal(health.status, "ok", `API/database health is ${health.status}: ${JSON.stringify(health.checks)}`);
assert.equal(health.checks?.database?.status, "ok", "PostgreSQL connection failed");
assert.equal(health.checks?.["table:user_games"]?.status, "ok", "user_games table missing");
assert.equal(health.checks?.["table:ai_providers"]?.status, "ok", "ai_providers table missing");

// Browser cross-origin preflight must allow the deployed frontend.
const preflight = await fetch(`${base}/api/lotteries/latest-all`, {
  method: "OPTIONS",
  headers: {
    Origin: frontendOrigin,
    "Access-Control-Request-Method": "GET",
    "Access-Control-Request-Headers": "content-type",
  },
  signal: AbortSignal.timeout(15_000),
});
assert.ok([200, 204].includes(preflight.status), `CORS preflight returned HTTP ${preflight.status}`);
assert.equal(preflight.headers.get("access-control-allow-origin"), frontendOrigin, "CORS did not allow the deployed frontend");
assert.equal(preflight.headers.get("access-control-allow-credentials"), "true", "CORS credentials header missing");

// The consolidated feed must contain real, usable draw data for all four
// alternative modalities and the +Milionária's two independent matrices.
const latest = await json("/api/lotteries/latest-all");
assert.ok(Array.isArray(latest.lotteries), "latest-all.lotteries is missing");
const byId = new Map(latest.lotteries.map((item) => [item.lotteryId, item]));
for (const id of ["super6", "super5", "lotinha", "chispaloto", "maismilionaria"]) {
  const item = byId.get(id);
  assert.ok(item, `latest-all is missing ${id}`);
  assert.equal(item.available, true, `${id} has no available result (source: ${item.source})`);
  assert.ok(Number.isInteger(item.contestNumber) && item.contestNumber > 0, `${id} contest number is invalid`);
  assert.ok(Array.isArray(item.drawnNumbers) && item.drawnNumbers.length > 0, `${id} drawn numbers are missing`);
  assert.equal(typeof item.stale, "boolean", `${id} freshness flag is missing`);
  assert.equal(item.stale, false, `${id} is returning stale data from ${item.source}`);
  assert.ok(typeof item.source === "string" && item.source.length > 0, `${id} source is missing`);
}
const plus = byId.get("maismilionaria");
assert.equal(plus.drawnNumbers.length, 6, "+Milionária must have exactly six drawn numbers");
assert.equal(plus.drawnTrevos?.length, 2, "+Milionária must have exactly two drawn trevos");

const live = await json("/api/lotteries/live-status");
assert.equal(typeof live.isLive, "boolean", "live-status.isLive must be boolean");
assert.equal(typeof live.inWindow, "boolean", "live-status.inWindow must be boolean");
assert.ok(Array.isArray(live.windowLotteries), "live-status.windowLotteries is missing");

const trevos = await json("/api/lotteries/maismilionaria/trevos/frequency");
assert.equal(trevos.lotteryId, "maismilionaria");
assert.equal(trevos.matrix, "trevos");
assert.equal(trevos.frequencies?.length, 6, "Trevo frequency must contain all six trevos");

console.log(JSON.stringify({
  status: "passed",
  database: health.checks.database.status,
  cors: "passed",
  modalities: ["super6", "super5", "lotinha", "chispaloto", "maismilionaria"].map((id) => {
    const item = byId.get(id);
    return { id, contest: item.contestNumber, source: item.source, stale: item.stale, numbers: item.drawnNumbers.length };
  }),
  trevosAnalyzed: trevos.drawsAnalyzed,
  liveWindow: live.inWindow,
}, null, 2));
