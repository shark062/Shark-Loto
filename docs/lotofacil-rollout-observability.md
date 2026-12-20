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

## SLO values requiring owner approval

The repository did not contain approved numerical SLOs at the time of the audit. Therefore this document intentionally does not invent thresholds. Before rollout approval, the service owner must record:

- Availability target and measurement window.
- Maximum HTTP 5xx rate.
- p95 and p99 latency targets for generation and health endpoints.
- Observation/stabilization window.
- Restart and resource saturation thresholds.

Until these values and complete telemetry exist, the pilot status remains **INCONCLUSIVE**. Render Free plan metrics limitations must not be interpreted as zero utilization or zero errors.
