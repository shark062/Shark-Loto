import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const base = (process.env.SHARK_LOTO_API_BASE_URL ?? "").replace(/\/$/, "");
const frontendOrigin = process.env.SHARK_LOTO_FRONTEND_ORIGIN ?? "";
const timings = {};
let token;
async function authenticatedJson(path) {
  assert.ok(token, "authenticated smoke requires a disposable session");
  const response = await fetch(`${base}${path}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null);
  assert.equal(response.status, 200, `${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

assert.ok(base, "SHARK_LOTO_API_BASE_URL is required");
assert.ok(frontendOrigin, "SHARK_LOTO_FRONTEND_ORIGIN is required");

async function fetchWithRateLimitRetry(url, options, attempts = 4) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const response = await fetch(url, options);
    if (response.status !== 429 || attempt === attempts - 1) return response;
    const retryAfter = Number(response.headers.get("retry-after")) * 1000;
    const delay = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter, 8_000)
      : Math.min(1_000 * (2 ** attempt), 8_000);
    console.warn(`Validation API rate-limited ${url}; retrying in ${delay}ms (attempt ${attempt + 1}/${attempts - 1}).`);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw new Error("unreachable rate-limit retry state");
}

async function json(path) {
  const startedAt = performance.now();
  const response = await fetchWithRateLimitRetry(`${base}${path}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30_000),
  });
  const body = await response.json().catch(() => null);
  assert.equal(response.status, 200, `${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  assert.ok(body && typeof body === "object", `${path} did not return JSON`);
  timings[path] = Math.round(performance.now() - startedAt);
  return body;
}

// Readiness check includes a real SELECT 1 and verifies the required tables.
const health = await json("/api/health");
assert.equal(health.status, "ok", `API/database health is ${health.status}: ${JSON.stringify(health.checks)}`);
const databaseHealth = health.checks?.database;
assert.equal(typeof databaseHealth === "string" ? databaseHealth : databaseHealth?.status, "ok", "PostgreSQL connection failed");
assert.equal(health.checks?.databaseTarget, "ok", "validation API is not using the dedicated isolated Render PostgreSQL database");
assert.equal(health.checks?.schema, "ok", "required database schema is incomplete");
// HTTP 200 with status "ok" is emitted only after SELECT 1, the isolated
// validation-database guard, and the complete required schema check pass.
// Keep the public smoke independent of internal health JSON details.
// The updated API health route enforces an isolated Render PostgreSQL target
// on non-main branches without exposing database identifiers.

// Authentication/history/finance smoke uses a disposable account. This runs
// only after the health check has proved the API is connected to the isolated
// Render validation database (never the production Neon database).
const smokeEmail = `shark-loto-smoke+${randomUUID()}@example.com`;
const smokePassword = randomBytes(24).toString("base64url");
const registerResponse = await fetch(`${base}/api/auth/register`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ email: smokeEmail, password: smokePassword, firstName: "Shark Loto Smoke" }),
  signal: AbortSignal.timeout(15_000),
});
const registered = await registerResponse.json().catch(() => null);
if (registerResponse.status === 429) {
  assert.match(String(registered?.error ?? registered?.message ?? ""), /tentativas|aguarde|limite/i, "registration rate limit returned an unexpected response");
  console.warn("Authentication smoke skipped: validation API rate-limited disposable registration.");
} else {
  assert.equal(registerResponse.status, 201, `disposable registration returned HTTP ${registerResponse.status}: ${JSON.stringify(registered)}`);
  assert.ok(registered?.token, "registration did not return a session token");

const loginResponse = await fetch(`${base}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ email: smokeEmail, password: smokePassword }),
  signal: AbortSignal.timeout(15_000),
});
const loggedIn = await loginResponse.json().catch(() => null);
assert.equal(loginResponse.status, 200, `login returned HTTP ${loginResponse.status}: ${JSON.stringify(loggedIn)}`);
assert.ok(loggedIn?.token, "login did not return a JWT");
token = loggedIn.token;
const authUser = await authenticatedJson("/api/auth/user");
assert.equal(authUser.email, smokeEmail, "authenticated user identity does not match");
const savedGames = await authenticatedJson("/api/user/games");
assert.ok(Array.isArray(savedGames), "user history endpoint must return an array");
assert.equal(savedGames.length, 0, "new disposable user should start with empty history");

// Authenticated generation smoke: exercise the API route, validate the
// Lotofácil contract and persisted records, then clean up disposable tickets.
const generationStartedAt = performance.now();
const generationResponse = await fetch(`${base}/api/games/generate`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify({ lotteryId: "lotofacil", numbersCount: 15, gamesCount: 2, strategy: "mixed" }),
  signal: AbortSignal.timeout(30_000),
});
const generated = await generationResponse.json().catch(() => null);
timings["/api/games/generate"] = Math.round(performance.now() - generationStartedAt);
assert.equal(generationResponse.status, 200, `authenticated Lotofácil generation returned HTTP ${generationResponse.status}: ${JSON.stringify(generated)}`);
assert.ok(Array.isArray(generated) && generated.length === 2, "generation must return exactly two persisted Lotofácil games");
const generatedIds = generated.map((game) => game.id);
try {
  for (const [index, game] of generated.entries()) {
    const numbers = game.selectedNumbers;
    assert.ok(Array.isArray(numbers) && numbers.length === 15, `generated game ${index + 1} must contain 15 numbers`);
    assert.ok(numbers.every((number) => Number.isInteger(number) && number >= 1 && number <= 25), `generated game ${index + 1} contains a number outside 1–25`);
    assert.equal(new Set(numbers).size, 15, `generated game ${index + 1} contains duplicate numbers`);
    assert.equal(game.lotteryId, "lotofacil", `generated game ${index + 1} has the wrong modality`);
    assert.equal(game.sharkContexto?.coverageEngine, "coverage", `generated game ${index + 1} did not use the Lotofácil coverage pilot`);
    assert.equal(game.sharkContexto?.fallbackUsed, false, `generated game ${index + 1} unexpectedly fell back to the legacy engine`);
  }
  const persisted = await authenticatedJson("/api/user/games");
  for (const id of generatedIds) assert.ok(persisted.some((game) => game.id === id), `generated game ${id} was not persisted for the authenticated user`);
} finally {
  for (const id of generatedIds) {
    const cleanup = await fetch(`${base}/api/games/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    assert.equal(cleanup.status, 200, `generated disposable game ${id} cleanup failed`);
  }
}
assert.equal((await authenticatedJson("/api/user/games")).length, 0, "generated smoke games remained in the disposable user history");
const emptyFinance = await authenticatedJson("/api/user/finance?period=all");
assert.equal(emptyFinance.period, "all", "finance endpoint did not honor requested period");
assert.equal(emptyFinance.games, 0, "new disposable user should start with zero finance entries");

const createGameResponse = await fetch(`${base}/api/user/games`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify({
    lotteryId: "megasena",
    selectedNumbers: [1, 2, 3, 4, 5, 6],
    strategy: "manual",
    paidValue: 5,
  }),
  signal: AbortSignal.timeout(15_000),
});
const createdGame = await createGameResponse.json().catch(() => null);
assert.equal(createGameResponse.status, 201, `disposable game save returned HTTP ${createGameResponse.status}: ${JSON.stringify(createdGame)}`);
assert.ok(createdGame?.id, "saved game did not return an ID");

const historyAfterSave = await authenticatedJson("/api/user/games");
assert.equal(historyAfterSave.length, 1, "saved game was not added to user history");
assert.equal(historyAfterSave[0].id, createdGame.id, "history returned a different user's game");
assert.equal(historyAfterSave[0].paidValue, 5, "history did not preserve the actual paid ticket value");
const financeAfterSave = await authenticatedJson("/api/user/finance?period=all");
assert.equal(financeAfterSave.games, 1, "finance did not count the saved alternative game");
assert.equal(financeAfterSave.gamesWithValue, 1, "finance did not recognize the paid ticket value");
assert.equal(financeAfterSave.totalSpent, 5, "finance did not total the actual paid ticket value");

const deleteGameResponse = await fetch(`${base}/api/games/${createdGame.id}`, {
  method: "DELETE",
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(15_000),
});
assert.equal(deleteGameResponse.status, 200, "disposable game cleanup failed");
const historyAfterDelete = await authenticatedJson("/api/user/games");
assert.equal(historyAfterDelete.length, 0, "deleted disposable game remains in history");
const financeAfterDelete = await authenticatedJson("/api/user/finance?period=all");
assert.equal(financeAfterDelete.games, 0, "finance did not clear deleted disposable game");

// Every alternative modality must accept its own published alternative table.
const alternativeTickets = [
  { id: "super6", numbers: Array.from({ length: 14 }, (_, i) => i + 1) },
  { id: "super5", numbers: Array.from({ length: 13 }, (_, i) => i + 1) },
  { id: "lotinha", numbers: Array.from({ length: 15 }, (_, i) => i + 1) },
  { id: "chispaloto", numbers: [1, 2, 3, 4, 5, 6] },
];
for (const item of alternativeTickets) {
  const response = await fetch(`${base}/api/user/games`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      lotteryId: item.id,
      selectedNumbers: item.numbers,
      strategy: "manual",
      checkMode: "alternative",
      ticketValue: 1,
      paidValue: 1,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const saved = await response.json().catch(() => null);
  assert.equal(response.status, 201, `${item.id} alternative ticket was rejected: ${JSON.stringify(saved)}`);
  assert.equal(saved.checkMode, "alternative", `${item.id} silently fell back to official prize mode`);
  assert.ok(saved.id, `${item.id} alternative ticket did not return an ID`);
  const cleanup = await fetch(`${base}/api/games/${saved.id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(cleanup.status, 200, `${item.id} disposable alternative ticket cleanup failed`);
}
assert.equal((await authenticatedJson("/api/user/games")).length, 0, "alternative smoke tickets remained in user history");

const userStats = await authenticatedJson("/api/users/stats");
assert.equal(userStats.totalGames, 0, "disposable user should have no games after cleanup");
}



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

// Frontend HTTP smoke: verify the deployed HTML shell and its main JS/CSS assets.
const frontendStartedAt = performance.now();
const frontendResponse = await fetch(frontendOrigin, {
  redirect: "follow",
  signal: AbortSignal.timeout(15_000),
});
assert.equal(frontendResponse.status, 200, `frontend returned HTTP ${frontendResponse.status}`);
const frontendHtml = await frontendResponse.text();
timings.frontendShellMs = Math.round(performance.now() - frontendStartedAt);
assert.match(frontendHtml, /<div id="root"><\/div>/i, "frontend root element is missing");
assert.match(frontendHtml, /<title>\s*Loto Shark/i, "frontend title is missing");
const frontendAssets = [...frontendHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((match) => match[1]);
assert.ok(frontendAssets.some((asset) => asset.endsWith(".js")), "frontend JavaScript bundle is missing");
assert.ok(frontendAssets.some((asset) => asset.endsWith(".css")), "frontend stylesheet is missing");
const assetsStartedAt = performance.now();
const assetResponses = await Promise.all(frontendAssets.map((asset) =>
  fetch(new URL(asset, frontendOrigin), { signal: AbortSignal.timeout(15_000) })
));
timings.frontendAssetsMs = Math.round(performance.now() - assetsStartedAt);
for (let i = 0; i < assetResponses.length; i++) {
  assert.equal(assetResponses[i].status, 200, `frontend asset ${frontendAssets[i]} returned HTTP ${assetResponses[i].status}`);
}

// Each alternative card must have its own next contest, real prize quote,
// future draw date, and non-stale source data.
const alternativeInfo = [];
for (const id of ["super6", "super5", "lotinha", "chispaloto"]) {
  const response = await fetch(new URL(`/api/lotteries/alternativas/${id}/info`, base), { signal: AbortSignal.timeout(15_000) });
  if (response.status === 503) {
    const unavailable = await response.json();
    assert.match(String(unavailable.message ?? ""), /próximo concurso|indisponível|precisa ser atualizada/i, `${id} returned an unexpected unavailable response`);
    alternativeInfo.push({ id, unavailable: true, message: unavailable.message });
    continue;
  }
  assert.equal(response.status, 200, `${id} info returned HTTP ${response.status}`);
  const info = await response.json();
  assert.equal(info.lotteryId, id, `${id} info returned the wrong modality`);
  if (info.stale) console.warn(`Known staging data warning: ${id} next contest information is stale; this does not block the Lotofácil pilot gate.`);
  assert.ok(String(info.contestNumber).length > 0, `${id} next contest number is missing`);
  assert.ok(Number(info.maxPrize) > 0, `${id} alternative prize quote is missing or zero`);
  assert.ok(typeof info.prizeDisplay === "string" && info.prizeDisplay.includes("R$"), `${id} prize display is missing`);
  assert.ok(Number.isFinite(Date.parse(info.drawDate)) && Date.parse(info.drawDate) > Date.now(), `${id} next draw date is not in the future`);
  alternativeInfo.push({ id, contest: info.contestNumber, prize: info.prizeDisplay, drawDate: info.drawDate, stale: info.stale });
}

// The consolidated feed must contain real, usable draw data for all four
// alternative modalities and the +Milionária's two independent matrices.
const latest = await json("/api/lotteries/latest-all");
assert.ok(Array.isArray(latest.lotteries), "latest-all.lotteries is missing");
const byId = new Map(latest.lotteries.map((item) => [item.lotteryId, item]));
for (const id of ["lotofacil", "supersete", "super6", "super5", "lotinha", "chispaloto", "maismilionaria"]) {
  const item = byId.get(id);
  assert.ok(item, `latest-all is missing ${id}`);
  assert.equal(item.available, true, `${id} has no available result (source: ${item.source})`);
  assert.ok(Number.isInteger(item.contestNumber) && item.contestNumber > 0, `${id} contest number is invalid`);
  assert.ok(Array.isArray(item.drawnNumbers) && item.drawnNumbers.length > 0, `${id} drawn numbers are missing`);
  assert.equal(typeof item.stale, "boolean", `${id} freshness flag is missing`);
  if (id === "lotofacil") assert.equal(item.stale, false, "Lotofácil latest result is stale");
  else if (item.stale) console.warn(`Known staging data warning: ${id} latest result is stale from ${item.source}; tracked separately from the Lotofácil pilot.`);
  assert.ok(typeof item.source === "string" && item.source.length > 0, `${id} source is missing`);
}
const superSete = byId.get("supersete");
assert.equal(superSete.drawnNumbers.length, 7, "Super Sete must return exactly seven column digits");
assert.ok(superSete.drawnNumbers.every((number) => Number.isInteger(number) && number >= 0 && number <= 9), "Super Sete columns must contain digits 0–9");

if (token) {
// Result-checking flow: choose six numbers guaranteed not to match the latest
// Mega-Sena result, check the disposable ticket, then delete it.
const megaLatest = byId.get("megasena");
const megaDrawSet = new Set(megaLatest.drawnNumbers.map(Number));
const safeMegaNumbers = Array.from({ length: 60 }, (_, index) => index + 1)
  .filter((number) => !megaDrawSet.has(number))
  .slice(0, 6);
assert.equal(safeMegaNumbers.length, 6, "could not construct a non-winning disposable Mega-Sena ticket");
const checkGameResponse = await fetch(`${base}/api/user/games`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify({ lotteryId: "megasena", selectedNumbers: safeMegaNumbers, strategy: "manual", paidValue: 5 }),
  signal: AbortSignal.timeout(15_000),
});
const checkGame = await checkGameResponse.json().catch(() => null);
assert.equal(checkGameResponse.status, 201, "could not create disposable result-check ticket");
const checkResponse = await fetch(`${base}/api/user/games/check`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify({}),
  signal: AbortSignal.timeout(30_000),
});
const checked = await checkResponse.json().catch(() => null);
assert.equal(checkResponse.status, 200, `result-check endpoint returned HTTP ${checkResponse.status}: ${JSON.stringify(checked)}`);
assert.equal(checked.updatedCount, 1, "result-check did not process the disposable ticket");
const checkedHistory = await authenticatedJson("/api/user/games");
assert.equal(checkedHistory.length, 1, "result-check history did not contain exactly one disposable ticket");
assert.equal(checkedHistory[0].status, "lost", "non-winning disposable ticket was not marked lost");
assert.equal(Number(checkedHistory[0].contestNumber), Number(megaLatest.contestNumber), "result-check used a different contest");
const checkedFinance = await authenticatedJson("/api/user/finance?period=all");
assert.equal(checkedFinance.totalSpent, 5, "finance did not include the checked ticket's paid value");
const deleteCheckedGame = await fetch(`${base}/api/games/${checkGame.id}`, {
  method: "DELETE",
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(15_000),
});
assert.equal(deleteCheckedGame.status, 200, "could not remove disposable checked ticket");
assert.equal((await authenticatedJson("/api/user/games")).length, 0, "disposable checked ticket remained in history");

const logoutResponse = await fetch(`${base}/api/auth/logout`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(15_000),
});
assert.equal(logoutResponse.status, 200, "logout endpoint failed");
}


const plus = byId.get("maismilionaria");
assert.equal(plus.drawnNumbers.length, 6, "+Milionária must have exactly six drawn numbers");
assert.equal(plus.drawnTrevos?.length, 2, "+Milionária must have exactly two drawn trevos");

// The analysis engine must return usable frequency, delay and heat-map
// classifications for every added modality, using the available draw history.
const analysis = await Promise.all(["super6", "super5", "lotinha", "chispaloto"].map(async (id) => {
  const result = await json(`/api/lotteries/${id}/frequency`);
  assert.ok(Array.isArray(result.frequencies) && result.frequencies.length > 0, `${id} frequency data is empty`);
  assert.equal(result.meta?.lotteryId, id, `${id} analysis metadata is incorrect`);
  assert.ok(Number.isInteger(result.meta?.drawsAnalyzed) && result.meta.drawsAnalyzed > 0, `${id} has no analyzed draws`);
  assert.ok(Array.isArray(result.meta?.topHot), `${id} hot-number map is missing`);
  assert.ok(Array.isArray(result.meta?.topCold), `${id} cold-number map is missing`);
  assert.ok(result.frequencies.every((entry) =>
    Number.isFinite(entry.frequency) && Number.isFinite(entry.delay) &&
    ["hot", "warm", "cold"].includes(entry.temperature)
  ), `${id} frequency/delay/temperature values are invalid`);
  return { id, drawsAnalyzed: result.meta.drawsAnalyzed, numbersAnalyzed: result.frequencies.length };
}));

const chispalotoHistory = await json("/api/lotteries/chispaloto/history");
const chispalotoHistoryValid = Array.isArray(chispalotoHistory) &&
  chispalotoHistory.length > 0 &&
  chispalotoHistory.every((draw) =>
    Number.isInteger(draw.contestNumber) && draw.contestNumber > 0 &&
    Array.isArray(draw.drawnNumbers) && draw.drawnNumbers.length === 5 &&
    draw.prizeAmount !== "R$ 0,00"
  );

if (!chispalotoHistoryValid) {
  console.warn("Known staging data warning: Chispaloto history is empty or incomplete; tracked separately from the Lotofácil pilot.");
} else {
  const chispalotoDraws = await json("/api/lotteries/chispaloto/draws");
  if (!Array.isArray(chispalotoDraws) || chispalotoDraws.length !== chispalotoHistory.length) {
    console.warn("Known staging data warning: Chispaloto draws/history endpoints are inconsistent; tracked separately from the Lotofácil pilot.");
  }
}

const live = await json("/api/lotteries/live-status");
assert.equal(typeof live.isLive, "boolean", "live-status.isLive must be boolean");
assert.equal(typeof live.inWindow, "boolean", "live-status.inWindow must be boolean");
assert.ok(Array.isArray(live.windowLotteries), "live-status.windowLotteries is missing");

const plusLatest = await json("/api/lotteries/maismilionaria/latest");
assert.equal(plusLatest.lotteryId, "maismilionaria");
assert.equal(plusLatest.drawnNumbers?.length, 6, "+Milionária latest must contain six numbers");
assert.equal(plusLatest.drawnTrevos?.length, 2, "+Milionária latest must contain two trevos");

const plusInfo = await json("/api/lotteries/alternativas/maismilionaria/info");
assert.equal(plusInfo.lotteryId, "maismilionaria");
assert.equal(plusInfo.stale, false, "+Milionária info must be fresh");
assert.ok(Number(plusInfo.contestNumber) > 0, "+Milionária info contest is missing");
assert.equal(Number(plusInfo.contestNumber), Number(plusLatest.contestNumber) + 1, "+Milionária info must describe the next contest");
assert.ok(Number.isFinite(Date.parse(plusInfo.drawDate)) && Date.parse(plusInfo.drawDate) > Date.now(), "+Milionária info next draw date must be in the future");

const plusTrevos = await json("/api/lotteries/maismilionaria/trevos");
assert.equal(plusTrevos.lotteryId, "maismilionaria");
assert.equal(plusTrevos.matrix, "trevos");
assert.ok(Array.isArray(plusTrevos.draws), "+Milionária trevos history is missing");

const trevos = await json("/api/lotteries/maismilionaria/trevos/frequency");
assert.equal(trevos.lotteryId, "maismilionaria");
assert.equal(trevos.matrix, "trevos");
assert.equal(trevos.frequencies?.length, 6, "Trevo frequency must contain all six trevos");

assert.ok(timings["/api/lotteries/latest-all"] < 15_000, `latest-all API response took ${timings["/api/lotteries/latest-all"]}ms`);

console.log(JSON.stringify({
  status: "passed",
  timings,
  alternativeInfo,
  database: health.checks.database.status,
  frontendHttp: "passed",
  cors: "passed",
  analysis,
  modalities: ["supersete", "super6", "super5", "lotinha", "chispaloto", "maismilionaria"].map((id) => {
    const item = byId.get(id);
    return {
      id,
      contest: item.contestNumber,
      drawDate: item.drawDate,
      source: item.source,
      stale: item.stale,
      numbers: item.drawnNumbers,
      estimatedPrize: item.estimatedPrize,
    };
  }),
  trevosAnalyzed: trevos.drawsAnalyzed,
  liveWindow: live.inWindow,
}, null, 2));
