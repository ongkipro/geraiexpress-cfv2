# TASK-903, round 1: agy (Gemini Neon High), 2027-01-01

**Verdict: REQUEST_CHANGES**

---

### Findings (ordered by severity)

#### 1. [HIGH] `kembali` still travels in the URL on Super Admin `/totp` redirects
- **File:line**:
  - `apps/web-owner/src/router.tsx:60-62`
  - `apps/web-owner/src/components/page.tsx:107`
  - `apps/web-owner/src/routes/totp/page.tsx:38-40`
- **Concrete input**:
  - A Super Admin with a pre-TOTP session (`401 TOTP_REQUIRED` or `TOTP_ENROL_REQUIRED`) navigates to `/gerai?tab=direktori&q=toko+rahasia` (note `q` was added to `/gerai` and `/tarif` URLs in this diff).
  - Or a Super Admin on `/tarif?q=rahasia` clicks `RecheckButton` and gets `TOTP_RECENT_REQUIRED`.
- **Wrong result**:
  - `loadMe` throws `redirect({ to: "/totp", search: { mode: "required", kembali } })` (and likewise for `"enrol"`), and `RecheckButton` calls `window.location.assign("/totp?mode=required&kembali=...")`. This places `kembali` (including search words) into the URL and Worker invocation logs, violating Contract 1 ("The path travels only in history state (`state.kembali`), never in a URL").
  - Because `loadMe` puts `kembali` in `search` for sign-in TOTP gates, `TotpPage` sets `backUrl = safeReturnPath(kembali, window.location.origin)` — contradicting its own comment on line 37 ("A step-up starts on a page the admin may go back to; a sign-in does not, so only `kembali` in the URL is a link here").
  - Keeping URL `?kembali=` active and prioritizing `backUrl ?? signInFrom` also leaves a link-triggerable URL parameter feeding `window.location.assign`.
- **Minimal fix**:
  - In `apps/web-owner/src/router.tsx:61-62`, move `kembali` out of `search` and into `state`:
    `throw redirect({ to: "/totp", search: { mode: "required" }, state: kembali === "/" ? {} : { kembali } })` (and same for `"enrol"`).
  - In `apps/web-owner/src/components/page.tsx:107`, use `navigate({ to: "/totp", search: { mode: "required" }, state: { kembali, stepUp: true } })` (using a history-state flag to show the step-up back link), and remove URL `kembali` parsing from `apps/web-owner/src/routes/totp/page.tsx:38`.

#### 2. [MEDIUM] Customer display `leave()` can fire more than once and sends a future `Date.now() + 1` sequence
- **File:line**: `apps/web-app/src/routes/kasir/display-dialog.tsx:97-105`
- **Concrete input**:
  - **Scenario A (double-send + overwrites newer checkout)**: Counter tab A is paired (`pairId` set) and in `kind: "checkout"`. User navigates away and the browser fires `pagehide` with bfcache (`persisted: true`), running `leave()` (#1, sends `idle`). Another tab/counter starts a new checkout at `t2`. User navigates Back to tab A (bfcache restore leaves the component mounted with `shown.current.kind === "checkout"`) and navigates to another route at `t3 > t2`: unmount cleanup runs `leave()` (#2) with `seq = Math.max(t3, serverSeq.current + 1) + 1`, sending `idle` a second time and overwriting the checkout from `t2`.
  - **Scenario B (same-ms / clock-skew overwrite)**: Counter leaves checkout at timestamp `T`. `leave()` computes `Math.max(T, serverSeq.current + 1) + 1 = T + 1` and sends `idle` via async `keepalive: true`. A new checkout starts within the same millisecond `T` (or on another counter whose clock is `<= T`) with `seq = T`; the delayed `idle` (`T + 1 > T`) overwrites the newer checkout.
- **Wrong result**: Violates Contract 6 — the display can receive `idle` twice for a single checkout and can overwrite a newer checkout.
- **Minimal fix**:
  - In `leave()`, immediately reset `shown.current = { pairId: "", kind: "idle" }` (or guard with a ref cleared only when a new checkout is published) so `leave()` sends at most once per checkout.
  - Replace `Math.max(Date.now(), serverSeq.current + 1) + 1` with `Math.max(Date.now(), serverSeq.current + 2)` (or track the last dispatched checkout `seq` in a ref and send `lastSentSeq + 1`) so `Date.now()` is not bumped +1 ms into the future.

#### 3. [MEDIUM] `signedInGoesHome` can bypass the unusable-gerai redirect when `state.kembali` targets a non-workspace path (including `/lupa-sandi`)
- **File:line**:
  - `apps/web-app/src/lib/signed-in-home.ts:15-19`
  - `apps/web-app/src/lib/return-path.ts:8`
  - `apps/web-app/src/routes/masuk/page.tsx:45`, `apps/web-app/src/routes/masuk/kode/page.tsx:135`
- **Concrete input**:
  - A signed-in user without an active/usable gerai (`NO_MEMBERSHIP`) lands on `/masuk` with `location.state.kembali = "/lupa-sandi"` (referenced in `apps/web-app/src/router.tsx:374` and `masuk/kode/page.tsx:48`, not in `CLOSED`) or any other non-workspace / 404 path (e.g. `"/tidak-ada"`).
  - Separately, calling `signedInGoesHome` with `location.state.kembali` in a non-browser context where `window` is undefined throws `ReferenceError` on `window.location.origin` (`signed-in-home.ts:16`).
- **Wrong result**:
  - Before this diff, `signedInGoesHome` always redirected to `/`, which ran `workspaceRoute`'s loader and redirected `NO_MEMBERSHIP` users to `/daftar/status`.
  - With `kembali` pointing outside `workspaceRoute`, `signedInGoesHome` throws `redirect({ href: back, replace: true })`, skipping `workspaceRoute` and stranding the user on `/lupa-sandi` or a 404 page instead of `/daftar/status` (violating Contract 3, and allowing return to an auth-recovery page under Contract 1).
- **Minimal fix**:
  - Add `/lupa-sandi` (and any other password-reset / invite auth routes) to `CLOSED` in `apps/web-app/src/lib/return-path.ts:8`.
  - In `apps/web-app/src/lib/signed-in-home.ts:15-19`, only redirect to `back` when the user's gerai is usable (e.g., checked from `/auth/me` or after confirming workspace access); otherwise fall back to `redirect({ to: "/", replace: true })`. Guard `window.location.origin` if `typeof window === "undefined"`.

#### 4. [MEDIUM] Module-global `ended` flag in `api.ts` can hide `Masuk` on `RefreshFailed` or misreport network errors
- **File:line**:
  - `apps/web-app/src/lib/api.ts:21-23, 40`
  - `apps/web-app/src/routes/index/work-cards.tsx:26-27`
- **Concrete input**:
  - Session ends while on `/`: dashboard refresh returns `401 UNAUTHENTICATED` (`ended = true`), then any concurrent or subsequent `api()` call settles with a non-401 JSON response (an in-flight `200`, a public endpoint `200`, or a `403`/`500` error).
  - Or `ended` is `true` from an earlier `401`, and a subsequent call fails with `NETWORK` or `BAD_RESPONSE` (throwing at lines 36/39 before line 40).
- **Wrong result**:
  - Line 40 unconditionally overwrites `ended = false`, so `RefreshFailed` shows `"Gagal memperbarui."` + `"Coba lagi"` instead of `"Sesi berakhir."` + `Masuk` (violating Contract 2).
  - Conversely, a stale `ended = true` causes a network/bad-response failure to display `"Sesi berakhir."` + `Masuk`.
- **Minimal fix**:
  - Remove module-global `ended`/`sessionEnded()` from `apps/web-app/src/lib/api.ts` and pass `ended: boolean` (or the failed refresh's `error` compared against `SESSION_ENDED`, matching `ErrorState` and `ReloadFailed`) directly as a prop to `RefreshFailed`.

#### 5. [LOW] `safeReturnPath` leaves decoded `%2f` dot-segments unnormalized before checking `CLOSED`
- **File:line**: `apps/web-app/src/lib/return-path.ts:23-30`
- **Concrete input**: `safeReturnPath("/x/..%2fmasuk", "https://app.geraiexpress.com")` or `safeReturnPath("/x/..%2fapi/app/auth/logout", "https://app.geraiexpress.com")`.
- **Wrong result**:
  - `new URL("/x/..%2fmasuk", origin)` does not collapse `..%2f` (since `%2f` is not a URL path separator), leaving `url.pathname = "/x/..%2fmasuk"`. `decodeURIComponent(url.pathname)` yields `"/x/../masuk"`, which has no `"//"`, passes `unsafe(path)`, and bypasses the anchored `CLOSED` regex, returning `"/x/..%2fmasuk"`. While browsers preserve `%2f` during `window.location.assign`, any router or proxy layer that decodes `%2f` before dot-segment normalization resolves it to `/masuk` or `/api/app/auth/logout`.
  - (Note: protocol-relative `//`, backslashes, `%5c`, leading `/%2f`, control/whitespace chars, `%2e%2e`, `http://`, userinfo `@`, and double-encoded paths were tested and do not produce an open redirect in `safeReturnPath`.)
- **Minimal fix**: Reject encoded slashes in `url.pathname` (`/%2f/i.test(url.pathname)`) or re-parse `new URL(path, origin).pathname` after `decodeURIComponent` before testing `//` and `CLOSED`.

---

### Notes on Verified Contract Items
- **Contract 4 (`cashier_may_pay_cod`)**: `checkout.ts:119` exports only a strict boolean (`=== 1`, fail-closed to `false`), `context.ts:110` passes it through `projectFor(m.role, ...)` without adding seller money fields, and `cod-payout.tsx:62-64, 107` uses `d.cashier_may_pay_cod === true` strictly as a UI hint.
- **Contract 5 (`listSessions`)**: `apps/worker/src/auth/account/index.ts:141-145` keeps `WHERE user_id = ? AND host_context IN (...) AND revoked_at IS NULL AND expires_at > ? AND absolute_expires_at > ?` and orders by `token_hash = ? DESC, last_seen_at DESC LIMIT 100` with matching bind order `(userId, now, now, currentHash)`, keeping the current live session first without weakening user/host scoping.

---

### What I Could Not Verify (not in packet)
1. **Full `apps/web-app/src/router.tsx`**:
   - Whether `/masuk` and `/masuk/kode` pass `{ preload, location }` to `signedInGoesHome` (vs. only `{ preload }`).
   - Which routes in `web-app` sit outside `workspaceRoute` (and what other auth/recovery/invite paths should be in `CLOSED`).
   - How unusable gerai states other than `403 NO_MEMBERSHIP` (e.g., suspended/pending/disabled) are redirected, and what fields `GET /api/app/auth/me` returns.
2. **`apps/web-app/src/components/admin/link-button.tsx`**: Whether `LinkButton` forwards `state` to TanStack Router's `Link` in both consoles.
3. **Full `apps/web-owner/src/routes/totp/page.tsx`, `apps/web-owner/src/lib/step-up.ts`, and `web-owner` `/masuk` route config**: How `backUrl` is rendered in JSX, whether `step-up.ts` also puts `kembali` in URLs, whether `web-owner` `/masuk` has a signed-in redirect, and whether React 19.2+ is installed for `useEffectEvent`.
4. **Full `apps/web-app/src/routes/kasir/display-dialog.tsx` (lines 65-91) and Worker `/api/app/customer-display/state`**: How normal checkout publishes compute `seq`, whether `pairId` is required in the payload, and how the server arbitrates `seq` across multiple counters.
5. **`projectFor` implementation and server-side COD payout handler**: Confirming `projectFor` preserves `cashier_may_pay_cod` for `cashier` while still stripping all seller money fields, and that the server-side COD payout authorization check is unchanged.
6. **All callers of `RefreshFailed`, `ReloadFailed`, `ErrorState`, and form submit handlers across both consoles**: Confirming no other 401 handler triggers an automatic redirect that drops typed input and that callers pass `e.body.message` verbatim for `=== SESSION_ENDED` matching.
7. **Callers of `listSessions`**: Confirming API/UI consumers handle up to 100 sessions and pass only valid host contexts.
