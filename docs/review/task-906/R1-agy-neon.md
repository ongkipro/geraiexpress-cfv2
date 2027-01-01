### Summary

**CHANGES REQUIRED** — TASK-906 introduces several contract and correctness defects against DEC-411 and R3 invariants: free-text error messages and arbitrary letter-only paths can leak PII/INV/user input into `action_failures`; `actionBroken` drops earlier same-day rows before summing; `listFailures` can hide `rusak` rows behind 5,000 `ditolak` rows; `counted()` is not isolated from failing or mutating error paths; `POST /monitoring/failure` enables single-cashier alert poisoning and PK row bloat; and the test suite misses all of these failure modes.

---

### Findings

#### 1. [HIGH] PII, INV slugs, and free-text messages reach `action_failures` via `crashText()` and `reported()` (Area 1 — DEC-411 §3 violation)
- **Evidence:** `apps/worker/src/monitoring/action-failures.ts:46,55-56`, `apps/web-app/src/lib/report-failure.ts:23`
- **Failing scenarios:**
  1. `crashText()` only runs `redactString()` plus `.replace(/"[^"]*"?/g, "…").replace(/\d{3,}/g, "#")`. Single-quoted or unquoted values in JS/browser errors (e.g., `SyntaxError: Unexpected token 'B', 'Budi Santoso' ...`, Firefox unquoted `URL constructor: https://.../kiriman/k9m2p4q?nama=Budi+Santoso`, or library errors quoting names/addresses/alphanumeric slugs like `a1b2c3d` or `zzzzzzz`) pass into `action_failures.code` unredacted.
  2. `reported()` validates `halaman` `at` with `/^\/[a-z$/A-Z-]{0,60}$/` instead of known SPA route patterns. Any all-letter shipment slug (such as `/kiriman/zzzzzzz`, used in the repo's own test) or arbitrary path like `/Budi-Santoso` is accepted and stored verbatim in `action_failures.action`.
  3. Any signed-in `app_member` (including a `cashier`) can directly `POST /api/app/monitoring/failure` with `{ kind: "halaman", at: "/Budi-Santoso", error: "Jl Sudirman INV-ab12cd" }` and persist free text to D1 for Super Admin to read, violating DEC-411 ("never input, INV, user or message").
- **Fix:**
  - Validate `halaman` `at` against an explicit shared allowlist of SPA route templates (matching `PAGES` and known `/pengaturan/*`, `/kontak/*` patterns), rejecting everything else.
  - Stop storing raw `err.message` in `action_failures.code`; map client crashes to a fixed allowlist of JS error classes/codes (e.g., `TypeError`, `ReferenceError`, `RangeError`, `SyntaxError`, `DOMException`, `CLIENT_ERROR`).

#### 2. [HIGH] `actionBroken` filters `last_at >= ?2` in `WHERE`, missing real 3-crash outages (Area 5)
- **Evidence:** `apps/worker/src/telemetry/checks.ts:162-167`
- **Failing scenario:**
  - At 09:00 WIB, Tenant A and Tenant B each hit 1 `rusak` crash on `/print` (or 1 gerai hits 2 `rusak` crashes on `/print`). At 10:00 WIB (60 minutes later), Tenant C hits 1 `rusak` crash on `/print` (or `/quotes` hits 1 `rusak` crash). Total `rusak` crashes today = 3, with the newest within 30 minutes (meeting DEC-411 §4).
  - Because `AND last_at >= ?2` is in `WHERE`, SQLite discards the 09:00 rows before `SUM(count)` and `COUNT(DISTINCT tenant_id)`, returning `n = 1` and suppressing `action_broken`.
- **Fix:** Aggregate across all of today's `rusak` rows (`WHERE day = ?1 AND kind = 'rusak'`) with `MAX(last_at) AS last_at`, and alert when `r && r.n >= 3 && r.last_at >= now - 30 * 60_000` (or use `HAVING COALESCE(SUM(count), 0) >= 3 AND MAX(last_at) >= ?2`).

#### 3. [HIGH] `listFailures()` `ORDER BY n DESC LIMIT 5000` hides `rusak` crashes and silently truncates totals (Area 7)
- **Evidence:** `apps/worker/src/monitoring/action-failures.ts:62-84`, `apps/web-owner/src/routes/pengawasan/tombol.tsx:24-28`
- **Failing scenario:**
  - Over 7 or 30 days across many gerai, >5,000 `(action, kind, code, tenant_id)` rows accumulate from common `ditolak` validation errors (`n >= 5` each). Three gerai then hit 1 `rusak` crash each (`n = 1` per tenant, `count = 3` total), firing `action_broken`.
  - `ORDER BY n DESC LIMIT 5000` drops all three `rusak` rows before JS groups them; Super Admin opens `Tombol Bermasalah` and sees `Rusak (0)` / "Tidak ada yang gagal." with no truncation signal. Likewise, high-tenant-count groups lose tail tenants, underreporting `count`, chip totals, and `+N gerai`.
- **Fix:** Compute exact group totals (`SUM(n)`, `COUNT(*)`, `MAX(last_at)`) and top-3 tenants per `(action, kind, code)` in SQL using a CTE + `ROW_NUMBER() OVER (PARTITION BY action, kind, code ORDER BY n DESC, last_at DESC)`, ordering groups by kind priority (`rusak`, `layanan`, `ditolak`) before any group limit, and return a `truncated` flag if a group cap is hit.

#### 4. [HIGH] `counted()` can turn 4xx/`AppError` responses into 500s and blocks on `>= 400` bodies (Area 3)
- **Evidence:** `apps/worker/src/api/app.ts:73-88`
- **Failing scenarios:**
  1. When `appApi()` is invoked without a Cloudflare `ExecutionContext` (e.g., Hono `app.request()` or `fetch(req, env)` tests), `c.executionCtx` throws `This context has no ExecutionContext`. Because `count()` runs inside `try` (line 81) and again inside `catch` (lines 84–85) without its own `try/catch`, a valid 404/422 response or `AppError(409)` is replaced by an unhandled `500 INTERNAL` response.
  2. If a `>= 400` `Response` has a locked/disturbed body or a large/streaming upstream error payload, `await res.clone().json()` (line 81) either throws (turning 4xx into 500 and re-entering `catch` to double-count as `500 INTERNAL`) or buffers the full error stream before returning `res`. (Note: `< 400` responses bypass `clone()` and preserve streaming/status/headers.)
  3. If a `>= 400` JSON response contains a non-string `error.code` (e.g., numeric `400` from a proxied payload) or `""`, `??` does not fall back to `HTTP_${res.status}`; a non-string throws on `f.code.slice(0, 120)` in `recordFailure` (dropping the count), and `""` writes an empty code.
- **Fix:**
  - Isolate telemetry outside the handler's error path in its own `try/catch` so it can never alter or replace `res` or rethrown `err`.
  - Guard `c.executionCtx` (`try { c.executionCtx.waitUntil(...) } catch {}`).
  - Only parse JSON when `content-type` includes `application/json`, validate `typeof code === "string" && code.length > 0`, and consider doing the clone parse inside `waitUntil` (after checking `!res.bodyUsed`) so returning `res` never awaits body parsing.

#### 5. [HIGH] Alert poisoning, PK row growth via `/monitoring/failure`, and unthrottled D1 write amplification in `counted()` (Area 2)
- **Evidence:** `apps/worker/src/api/app/monitoring.ts:8-12`, `apps/worker/src/monitoring/action-failures.ts:46,55-56`, `apps/worker/src/api/app.ts:74-81`
- **Failing scenarios:**
  1. **PK bloat & alert poisoning:** Any single `app_member` (including a `cashier`) can send 3 POSTs to `/api/app/monitoring/failure` (`{ kind: "halaman", at: "/kasir", error: "x" }`) to fire the platform-wide `action_broken` alert every 30 minutes, and up to 60 distinct `(at, error)` rows/hour (1,440/day, 43,200/30d per tenant) to bloat `action_failures` and crowd out `listFailures`.
  2. **Unthrottled control-D1 write amplification:** Every `>= 400` POST on `/api/app/*`—including `429` rate-limited responses and repeated `400` validation failures—issues an unthrottled D1 `INSERT ... ON CONFLICT DO UPDATE` from `counted()`. A retry loop or abusive cashier hammering any `app_member` POST endpoint turns rate-limited/rejected traffic into unbounded control-plane D1 writes.
- **Fix:**
  - Restrict `reported()` to allowlisted route templates and fixed error codes (bounding PK cardinality per tenant/day to a small constant).
  - Require stronger evidence before client-reported `halaman`/`jawaban` failures alone trigger `action_broken` (e.g., `>= 2` distinct gerai for browser-reported crashes, keeping the 3-hit threshold for server-side crashes), or clearly separate server vs client thresholds.
  - Skip `429` (or cap/sample `ditolak` writes per tenant) in `counted()` so rate limiting actually sheds D1 write load.

#### 6. [MEDIUM] `failureOf()` misclassifies non-`INTERNAL` 500s as `layanan` and counts non-`GET` reads as mutations (Areas 3 & 5)
- **Evidence:** `apps/worker/src/monitoring/action-failures.ts:19-25`
- **Failing scenario:**
  - A route returns HTTP `500` with any code other than exact `"INTERNAL"` (e.g., `fail(500, "PDF_RENDER_FAILED", ...)` or a non-JSON 500 response falling back to `"HTTP_500"`). `failureOf` marks it `kind: "layanan"` instead of `"rusak"`, so `actionBroken` never fires and Super Admin is misled into blaming an external service.
  - A failing `HEAD` request (`status >= 400`) falls past `method === "GET"` into the mutation branch and is recorded as `ditolak`.
- **Fix:** Classify `status === 500 || code === "INTERNAL"` (excluding explicit upstream error codes) as `"rusak"` and `502`/`503`/`504` as `"layanan"`. Gate the mutation branch on mutation methods (`POST`/`PUT`/`PATCH`/`DELETE`), ignoring `HEAD`/`OPTIONS`.

#### 7. [MEDIUM] `api()` drops `reportAnswer()` for body-less `POST` buttons; client telemetry creates 401 noise on unauthenticated/expired sessions (Areas 5 & 6)
- **Evidence:** `apps/web-app/src/lib/api.ts:45`, `apps/web-app/src/lib/report-failure.ts:14`, `apps/web-app/src/router.tsx:370`
- **Failing scenarios:**
  1. A button calls `api("/shift/close", { method: "POST" })` without `body` (`init.body === undefined`) and receives a non-JSON 502/500 HTML page. `if (!json && init.body !== undefined)` is `false`, so `reportAnswer()` never runs.
  2. `installFailureReports()` attaches globally in `router.tsx:370`, including on `/masuk`, `/daftar`, and after `sessionEnded()` becomes `true`. Any crash or non-JSON auth answer fires `POST /api/app/monitoring/failure` and generates noisy 401s.
  3. Also verify `apps/web-app/src/lib/report-failure.ts:14` against `sameOriginOk`: unlike `api.ts` (which sends `"x-gx-client": "2"`), `send()` omits `x-gx-client` (not verifiable from the packet alone whether `sameOriginOk` enforces it, but if it does, every browser report will 403 silently).
- **Fix:** Compute `const method = init.method ?? (init.body === undefined ? "GET" : "POST")` and call `reportAnswer(path)` when `!json && method === "POST"`. Skip `send()` when `sessionEnded()` is true or on public auth routes (`/masuk`, `/daftar`, `/atur-sandi`, `/undangan`). Send the same client header (`CLIENT`) as `api.ts` if `sameOriginOk` expects it.

#### 8. [MEDIUM] Migration/schema drift, FK deletion hazard on `tenants`, and deploy-order safety (Area 4)
- **Evidence:** `packages/db/migrations/control/0036_action_failures.sql:5`, `packages/db/src/schema/control.ts:598`, `apps/worker/src/index.ts:164`, `apps/worker/src/api/app/monitoring.ts:11`
- **Failing scenarios:**
  1. `0036_action_failures.sql:5` defines `tenant_id TEXT NOT NULL REFERENCES tenants(id)` without `ON DELETE CASCADE`, while `control.ts:598` omits `.references(...)` entirely (Drizzle schema drift). With D1 foreign keys enforced, any tenant deletion/cleanup fails with `FOREIGN KEY constraint failed` once a row exists in `action_failures` (including after a Worker rollback to an older version).
  2. Older Worker on new schema is safe (purely additive table, aside from the FK deletion hazard if rolled back after writes). However, newer Worker on old schema (code deployed before migration `0036`) throws unhandled rejections in `pruneFailures` (`index.ts:164`) and returns 500 on `POST /monitoring/failure` (`monitoring.ts:11`).
  3. Note: WIB day (`UTC+7`, no DST) and 30-day prune/read boundaries (`day < wibDay(now - 29 * DAY_MS)` at `0 19 * * *` UTC = 02:00 WIB) are arithmetically consistent.
- **Fix:** Add `ON DELETE CASCADE` to `tenant_id` in `0036_action_failures.sql` and match `.references(() => tenants.id, { onDelete: "cascade" })` in `control.ts`. Add a secondary index `(day, kind, last_at)` for `actionBroken`. Enforce migrate-before-deploy order, and add `.catch` logging on `pruneFailures` in `index.ts:164`.

#### 9. [MEDIUM] Tests pass even when core requirements are broken (Area 8)
- **Evidence:** `apps/worker/test/monitoring/action-failures.test.ts:24-85`, `apps/web-app/src/lib/report-failure.test.ts:4-25`
- **Failing scenarios:**
  1. `action-failures.test.ts:74-85` writes all 3 crashes to the same row at the same timestamp `now`: it passes despite the `WHERE last_at >= ?2` bug (fails for 2 crashes 60 min ago + 1 crash now) and would still pass if the 30-minute window check were removed entirely.
  2. `action-failures.test.ts:51-54` only tests double-quoted names and a digit-containing slug (`/kiriman/abc1234`), passing while single-quoted/unquoted PII and all-letter slugs (`/kiriman/zzzzzzz`) slip through.
  3. `action-failures.test.ts:62-72` only asserts `COUNT(*) === 1` after `pruneFailures`, so inverting `<` to `>` or deleting the newer day instead of the older day still passes.
  4. `action-failures.test.ts:24-38` never exercises `counted()` on 5xx responses, thrown unexpected `Error`s, `GET` 500s, non-JSON 4xx/5xx responses, streaming 200 responses, missing `executionCtx`, `cashier` hitting `app_owner` routes, or `listFailures` with >3 gerai / multi-kind sorting / truncation.
  5. `report-failure.test.ts:4-25` ignores URL, method, headers, and `keepalive` in its `fetch` mock, never asserts query-string stripping on `reportAnswer`, and never tests `api()` calling `reportAnswer` on a body-less `POST`.
- **Fix:** Add regression tests for split-time/split-row `actionBroken` + stale (>30m) non-alerting, single-quoted/unquoted/all-letter-slug rejection in `reported()`, exact surviving `day` assertion in `pruneFailures()`, full `counted()` error/5xx/streaming/no-`executionCtx` paths, multi-tenant/truncation `listFailures()`, and `api()` body-less `POST` non-JSON reporting with fetch metadata assertions.

REQUEST_CHANGES
