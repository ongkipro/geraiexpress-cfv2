# TASK-903, round 2: agy (Gemini Neon High), 2027-01-01

**Verdict: REQUEST_CHANGES**

---

### Disposition Verification Summary
- **F1 (accepted)**: Verified in the attached files (`apps/web-owner/src/router.tsx:59-62, 196-197`, `apps/web-owner/src/lib/step-up.ts:44-45`, `apps/web-owner/src/components/page.tsx:108`, `apps/web-owner/src/routes/totp/page.tsx:26, 37-39`). `kembali` no longer travels in `/totp` search params, and `backUrl` is gated on `state.stepUp === true`.
- **F2 (partly accepted)**: The delta fixes double-`leave()` on normal unload, but introduces a new bfcache defect (Finding 2 below). The rejected `+1` justification is only partly valid (Finding 3 below).
- **F3 (partly accepted)**: Recovery/invitation paths (`/lupa-sandi`, `/atur-sandi`, `/undangan`) are now closed in `apps/web-app/src/lib/return-path.ts:8`. The rejected part (relying on `workspaceRoute` to redirect `NO_MEMBERSHIP` users and treating 404 targets as harmless) is reasonable *provided* no non-workspace route writes `state.kembali` (noted in "What I could not verify").
- **F4 (accepted)**: The `performance.now()` implementation introduces two concrete flaws (Finding 1 below).
- **F5 (accepted)**: Verified (`apps/web-app/src/lib/return-path.ts:24` rejects `/%2f/i` on `url.pathname` before decoding; encoded backslashes are already rejected by `unsafe(path)` after decoding).

---

### Findings (ordered by severity)

#### 1. [MEDIUM] `api.ts` session-ended tracking breaks under coarsened `performance.now()` and late pre-login `401`s
- **File:line**:
  - `apps/web-app/src/lib/api.ts:22-27, 42-44`
  - `apps/web-app/src/lib/api-session.test.ts:15, 27`
- **Concrete input**:
  - **Case A (coarsened clock)**: On browsers where `performance.now()` is coarsened to 1 ms (Firefox/Safari without cross-origin isolation), a `401 UNAUTHENTICATED` settles at coarsened timestamp `T` (`endedAt = T`), and a subsequent request starts within the same 1 ms tick (`started = T`) and returns `200 { ok: true }`. (Note `api-session.test.ts:15, 27` had to insert 5 ms sleeps to work around this.)
  - **Case B (late in-flight `401` after re-authentication)**: Request A starts at `t = 100` under an expired session. The user signs in (`t = 200` -> `200 OK` at `t = 210`, setting `endedAt = 0`), and post-login Request B starts at `t = 215`. Slow Request A then settles at `t = 220` with `401 UNAUTHENTICATED`, setting `endedAt = 220` (arrival time, not start time). Request B then returns `200 OK` at `t = 225`.
- **Wrong result**:
  - In Case A, `started > endedAt` (`T > T`) is `false`, so a request started *after* the 401 succeeds without clearing `endedAt`, leaving `sessionEnded() === true`.
  - In Case B, stale Request A marks the freshly authenticated session as ended (`endedAt = 220`), and post-login Request B (`started = 215 < 220`) fails to clear it, leaving `sessionEnded() === true` so a subsequent transient error shows `"Sesi berakhir."` + `Masuk` instead of retry.
- **Minimal fix**:
  - Replace wall-clock `performance.now()` with a monotonic request counter in `apps/web-app/src/lib/api.ts`:
    ```ts
    let seq = 0
    let endedAt = 0
    let okAt = 0
    export const sessionEnded = () => endedAt > okAt
    ```
    In `api()`, capture `const started = ++seq`; on `json.ok`, run `if (started > okAt) okAt = started`; on `401 UNAUTHENTICATED`, run `if (started > okAt) endedAt = ++seq`. (Using `++seq` on `401` ensures any earlier/concurrent in-flight request with `started < endedAt` cannot clear it, any request started after the `401` immediately gets `started > endedAt` without needing `setTimeout`, and any stale `401` from before a newer `okAt` is ignored.)

#### 2. [MEDIUM] Bfcache `pageshow` handler unconditionally republishes `"idle"`/`"paid"` states and can double-send `idle` on quick leave
- **File:line**:
  - `apps/web-app/src/routes/kasir/display-dialog.tsx:71-74, 102-112, 123-127`
- **Concrete input**:
  - **Case A (unsolicited `"paid"` or `"idle"` republish)**: A paired `/kasir` tab is in `input.kind === "paid"` (whose 20 s confirmation already ended on the display) or `input.kind === "idle"`. User navigates away (`pagehide` with `persisted: true` — `leave()` sends nothing) and later navigates Back (`pageshow` with `persisted: true`).
  - **Case B (duplicate `idle` within 250 ms)**: A paired `/kasir` tab in `kind === "checkout"` leaves via bfcache (`pagehide` -> `leave()` sends `idle`, `left = true`), restores via Back (`pageshow` -> `back()` sets `left = false` and bumps `visit`), and immediately navigates away within `< 250 ms` before the debounced `publish()` runs.
- **Wrong result**:
  - In Case A, `back()` unconditionally runs `setVisit((n) => n + 1)`. Because `keyOf` includes `visit` (`${pid}|${v}|${k}`), `createPublisher` treats the unchanged `"paid"` or `"idle"` state as a new key and sends `POST /customer-display/state` after 250 ms — either re-displaying an expired `"paid"` screen or pushing `"idle"` and clearing an active checkout published by another tab/counter sharing the pairing.
  - In Case B, `leave()` sends a second `idle` even though no checkout was republished on the restored visit.
- **Minimal fix**:
  - In `leave()`, only set `left = true` when it actually sends `idle` (`if (left || !shown.current.pairId || shown.current.kind !== "checkout") return; left = true; ...`).
  - In `back(e)`, only bump `visit` when `shown.current.kind === "checkout"` (`if (!e.persisted || shown.current.kind !== "checkout") return; setVisit((n) => n + 1)`).
  - Reset `left = false` (via a ref or shared flag) only when the publishing effect actually calls `publisher.current?.publish(...)` for `kind === "checkout"` (after the 250 ms debounce).

#### 3. [LOW] Rejected F2 `+1` still allows a delayed `keepalive` `idle` to overwrite a same-ms checkout and can tie/lose to retried in-flight checkouts
- **File:line**:
  - `apps/web-app/src/routes/kasir/display-dialog.tsx:106`
  - `apps/web-app/src/routes/kasir/display-sync.ts:135`
- **Concrete input**:
  - **Case A (delayed `keepalive` overwrite)**: Tab A leaves at `T` and queues `keepalive` `idle` with `seq = T + 1`. Another counter/tab starts a newer checkout at `seq = T` (same ms or slight clock skew) whose request reaches the server *first* and receives `{ applied: true, seq: T }`. Tab A's delayed `idle` (`T + 1 > T`) then arrives.
  - **Case B (in-flight retry beats `leave()`)**: Server clock is ahead (`serverSeq.current = 5000`, `Date.now() = 1000`). A checkout fails transiently at `lastSeq = 5001` and retries in flight at `lastSeq = 5002` (or `5003` on retry 2) while `serverSeq.current` is still `5000`. User leaves: `leave()` sends `Math.max(1000, 5001) + 1 = 5002`.
- **Wrong result**:
  - Contrary to the disposition rationale, `createPublisher` only rebases and resends a newer checkout if it gets a `stale` response; in Case A the newer checkout already received `applied: true`, so the delayed `idle` (`T + 1`) silently overwrites it.
  - In Case B, `leave()` sends `5002 <= 5002` (or `< 5003`) and fails to beat the retried checkout still in flight from the same tab.
- **Minimal fix**:
  - Record the highest `seq` dispatched by `send` in a ref (e.g. `lastSentSeq.current = Math.max(lastSentSeq.current, seq)` inside `send` before `api(...)`) and have `leave()` send `seq: Math.max(Date.now(), serverSeq.current + 1, lastSentSeq.current + 1)`. That always beats any in-flight checkout (including retries) from the same tab without adding `+1 ms` into the future when no checkout was sent in the same millisecond.

---

### What I Could Not Verify
- **Other `/totp` redirects and `totp/page.tsx` JSX**: Only `apps/web-owner/src/routes/totp/page.tsx:1-70`, partial `apps/web-owner/src/components/page.tsx`, `apps/web-owner/src/lib/step-up.ts`, and `apps/web-owner/src/router.tsx` diffs were attached. I could not verify whether any other callers in `apps/web-owner` still navigate to `/totp?kembali=...`, how `kembali` is constructed in `RecheckButton`, or how `backUrl` is rendered after line 70 of `totp/page.tsx`.
- **All `web-app` routes and `state.kembali` writers (F3 premise)**: Only the `workspaceRoute` snippet was attached, not the full `apps/web-app/src/router.tsx` or callers of `navigate({ to: "/masuk", state: { kembali } })`. I could not independently verify that no non-workspace route writes `state.kembali` or that no other auth/recovery/invite route is missing from `CLOSED`.
- **Test execution**: No tools were used, so unit tests (`api-session.test.ts`, `return-path.test.ts`, `display-sync.test.ts`), typecheck, and E2E specs (`konsol-gerai.spec.ts`, `konsol-sistem.spec.ts`) were not executed.
