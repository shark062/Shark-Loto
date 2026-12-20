# Lotofácil coverage pilot — operational acceptance

## Scope

This document defines the evidence required before expanding the Lotofácil coverage pilot. It does not activate flags, change Render configuration, or authorize a production rollout.

## Structured generation events

The API emits one `generation.completed` event only after the generated games have passed the shared contract validator and the database insert has completed. The event includes:

- `lotteryId`
- `engine` (`coverage` or `legacy`)
- `fallbackUsed` (true only when coverage failed and legacy recovery succeeded)
- `fallbackReason` (null unless a real fallback occurred)
- `requestedGames`, `returnedGames`, `validGames`
- `durationMs`
- `historicalDrawsUsed`

Failed requests emit `generation.failed`; rejected output emits `generation.contract_rejected`. Events intentionally exclude ticket numbers, credentials, user identifiers, and personal data.

## Required calculations

For a complete observation window:

`fallback rate (%) = count(generation.completed where lotteryId=lotofacil and fallbackUsed=true) / count(generation.completed where lotteryId=lotofacil) × 100`

The denominator counts successful, contract-valid, persisted generation requests once each—not tickets and not planned legacy routing. Failed generations must be reported separately and must not silently disappear from operational reporting.

HTTP error rate and latency percentiles must be calculated from complete request telemetry for the same time window. CPU, memory, restart events, and availability must come from an observable source; missing metrics are not zero.

## Acceptance gates

Do not expand the allowlist until all of the following are evidenced:

1. API contract validation rejects wrong game count, wrong ticket size, duplicates (except positional Super Sete digits), and out-of-range values before persistence.
2. Coverage success, real fallback, legacy-only routing, coverage failure, and double failure have separate tested outcomes.
3. At least one complete staging smoke test verifies authenticated generation and persistence using a disposable account, followed by confirmed cleanup.
4. A complete observation window is available and the fallback rate is below 1%.
5. HTTP error rate, p50/p95/p99 latency, availability, CPU, memory, and restarts are compared against approved SLOs.
6. No regression is observed in other modalities.

## Provisional pilot SLOs

The repository did not contain owner-approved numerical SLOs. The following conservative engineering gates are therefore proposed for this pilot and must be treated as provisional until explicitly ratified:

| Signal | Pilot gate | Window / sample |
|---|---:|---|
| API availability | >= 99.0% | rolling 7 days |
| HTTP 5xx rate on generation endpoints | <= 1.0% | rolling 7 days |
| Generation latency | p95 <= 5 s; p99 <= 15 s | at least 500 successful requests |
| Readiness latency | p95 <= 1 s | rolling 7 days |
| Real coverage fallback | < 1.0% | at least 500 successful Lotofácil generations |
| CPU and memory | p95 below 80% of plan limit | rolling 7 days |
| Invalid or partial persisted tickets | 0 | every request |
| P1/P2 regressions in other modalities | 0 | full observation window |

A request counts as a successful Lotofácil generation only when the exact requested number of tickets is validated and persisted. A fallback is counted only when the coverage engine fails and the legacy engine successfully recovers. Planned legacy routing is not a fallback. Failed requests are reported separately.

If fewer than 500 successful Lotofácil generations occur during the seven-day window, the fallback SLO is **not demonstrated**; extend the observation window rather than treating a small sample as proof. The 500-request gate is a minimum sample rule, not a claim that the application will receive that traffic.

## Telemetry sources

- API request latency/status: existing `pino-http` request logs (`responseTime`, HTTP status and method/path); never log query strings, authorization headers, ticket numbers or user identifiers.
- Generation outcome and engine/fallback: `generation.completed`, `generation.failed`, and `generation.contract_rejected` events.
- CPU, memory, restarts and deploy state: Render service metrics/events.
- Missing or incomplete series are **unknown**, never zero.

Until a complete staging smoke test runs against this exact candidate commit, and the seven-day production observation window meets these gates, the pilot remains **INCONCLUSIVE**. Render Free plan metrics limitations must not be interpreted as zero utilization or zero errors.
