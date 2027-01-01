### Round 2 Delta Re-Review (`TASK-906`, commit `9e890899`)

#### 1. Verification of Earlier Findings (F1–F9)

- **F1 — Closed.** `apps/web-app/src/lib/report-failure.ts:23` sends `err.name` only (no `err.message`). `apps/worker/src/monitoring/action-failures.ts:63-84` enforces a fixed `PAGES` allowlist (tested against `apps/web-app/src/router.tsx` in `apps/worker/test/monitoring/action-failures.test.ts:86-92`) and a fixed `ERRORS` allowlist (collapsing unknown names to `"Error"`). Trailing slashes are normalized without breaking `"/"`.
- **F2 — Closed.** `apps/worker/src/telemetry/checks.ts:166-172` aggregates over the whole WIB day (`WHERE day = ?1 AND kind = 'rusak' GROUP BY 1`), checks `x.last_at >= now - 30 * 60_000` on `MAX(last_at)` rather than filtering out earlier-in-day rows, and requires `x.gerai >= 2` for browser-reported failures (`REPORTED = "(action LIKE 'halaman:%' OR code = 'BAD_RESPONSE')"`).
- **F3 — Closed.** `apps/worker/src/monitoring/action-failures.ts:89-113` uses SQL window functions (`ROW_NUMBER`, `SUM`, `COUNT`, `MAX`) to compute exact group totals and `gerai` counts before slicing `place <= 3`, orders `rusak` → `layanan` → `ditolak`, and caps at `MAX_GROUPS = 200` (`LIMIT 601` guarantees all 200 returned groups have complete top-3 lists and accurate `more`). Wired through `apps/worker/src/admin/monitor/index.ts:76` to the footer in `apps/web-owner/src/routes/pengawasan/tombol.tsx:79`.
- **F4 — Closed.** `apps/worker/src/api/app.ts:73-85` and `apps/worker/src/monitoring/action-failures.ts:29-42` wrap counting in `try/catch`, only clone JSON `Response`s, and parse JSON asynchronously inside `waitUntil` with a `.catch` handler logging only `e.name`. (See minor non-blocking ordering nit below.)
- **F5 — Closed (refusal justified).** Cardinality is now bounded by fixed allowlists and `429` is excluded at `apps/worker/src/monitoring/action-failures.ts:24`. Refusing an extra 4xx upsert cap is reasonable: writes require an authenticated session (already hitting D1), cardinality is fixed so row count cannot grow unboundedly, and rate-limited bursts (`429`) are skipped. One caveat: on un-rate-limited POST routes, a misbehaving authenticated client can still generate D1 write ops (update contention on a single row), though that is a general rate-limiting concern rather than an `action_failures` cardinality flaw.
- **F6 — Closed.** `apps/worker/src/monitoring/action-failures.ts:22-26` maps `status === 500` to `"rusak"` regardless of `code`, `status > 500` to `"layanan"`, and treats `method !== "POST"` as reads (covering `HEAD` as well as `GET`).
- **F7 — Closed (refusal justified).** `apps/web-app/src/lib/api.ts:33,47` computes `method` once so body-less `POST`s are reported and suppresses `reportAnswer` once `sessionEnded()` is true. Refusing to suppress client reports on public pages is acceptable: unauthenticated calls are capped at 5 per load, only fire on actual crashes or non-JSON POST answers, and are rejected with 401 without touching D1 (and `sameOriginOk` does not require `x-gx-client`).
- **F8 — Closed (refusal justified).** `apps/worker/src/index.ts:164` attaches `.catch(...)` to `pruneFailures`. Refusing `ON DELETE CASCADE` and Drizzle `.references()` is justified by repo-wide parity with existing control-plane migrations/schema, absence of any tenant-deletion path, staging migration ordering, and deploy-before-Worker migration sequencing.
- **F9 — Closed.** Unit/integration tests cover body-less `POST`, `HEAD`/429/non-`INTERNAL` 500 classification, `countFailure` fault isolation, allowlists + router parity, retention boundary, SQL window aggregation/ordering/`more`, `actionBroken` same-day/recency/2-gerai rules, and `actionLabel` coverage for all `PAGES` (`apps/web-app/src/lib/report-failure.test.ts:19-37`, `apps/worker/test/monitoring/action-failures.test.ts:42-153`).

#### 2. New Defects in the Delta (Non-Blocking / Low Severity)

1. **Dangling cloned `Response` stream when `wait()` throws**
   - **Severity:** Low (non-blocking; affects test/non-`ExecutionContext` environments, not production Workers)
   - **Location:** `apps/worker/src/monitoring/action-failures.ts:32-38`
   - **Failing scenario:** In a test or runtime without an `ExecutionContext` (the exact case guarded by `wait` thunk and the comment at line 40), `countFailure` calls `res.clone()` at line 32—teeing `res.body` into two `ReadableStream` branches—before evaluating `wait()` at line 38. When `wait()` throws, `work()` never runs and `copy` is dropped unread/uncancelled, leaking an unconsumed teed branch that can retain buffers or stall reading large bodies from `res`.
   - **Fix:** Resolve `const schedule = wait()` before calling `res.clone()`, and call `schedule(work().catch(...))` (optionally cancelling `copy?.body?.cancel()` in `catch` if `schedule` throws).

2. **Unspecified bucket tie-break in `actionBroken` when both server and browser buckets qualify**
   - **Severity:** Low (non-blocking; alert still fires with the right key and severity)
   - **Location:** `apps/worker/src/telemetry/checks.ts:168-171`
   - **Failing scenario:** If a gerai hits 10 server 500s (`reported = 0`) and 2 gerai also hit 3 browser crashes (`reported = 1`) on the same WIB day within 30 minutes, `GROUP BY 1` has no `ORDER BY 1`. `.results.find(...)` relies on SQLite's implicit group order to pick which bucket's `n` and `gerai` populate the alert text, and omits the other qualifying bucket's count.
   - **Fix:** Add `ORDER BY 1` so server-observed crashes deterministically take precedence (or sum `n` across qualifying buckets).

No blocking defects remain in the delta.

APPROVE
