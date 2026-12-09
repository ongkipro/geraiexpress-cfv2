# TASK-739 independent review (R3)

Reviewer: agy, Gemini 4 Neon XHigh, read-only (`git diff | sha256sum` unchanged before/after), one round, 2026-12-09.

## Resolution

| # | Finding | Resolution |
|---|---------|------------|
| 1 | P1 members reach `/daftar`; a Kasir could register a gerai inside the invited account | `/daftar` sends members to `/`; `submitApplication` refuses `ALREADY_MEMBER` (Worker test) |
| 2 | P1 a verified code plus a lost `complete` answer strands the applicant | the ticket is reused; after a failed `complete` a signed-in session continues to the application |
| 3 | P2 cargo discounts missing at 1 kg; a partial run narrows ranges into false changes | 1 kg + 10 kg per route; a run that misses a route stores nothing (Worker test) |
| 4 | P2 public area search writes throttle rows for short queries | under 3 characters answers `[]` before the limiter; the shared read key and KV cache are unchanged (same as the signed-in search) |
| 5 | P2 a courier toggle drops the discount lines; a promo above target read as waiting | lines kept on update; observed >= target shows no waiting status |
| 6 | P3 draft survives logout; stale step copy | draft removed on logout and never saved empty; auth panel and closing copy updated |

## Reviewer output

### Findings

1. **[P1] Signed-in owners trapped and Kasir sessions hijacked on `/daftar`** — [router.tsx:285-286](apps/web-app/src/router.tsx#L285-L286), [service.ts:114-150](apps/worker/src/onboarding/service.ts#L114-L150)
   - **Scenario:** `daftarRoute.beforeLoad` sets `signedIn: Boolean(me)` without checking `me.membership` (regressing old `/daftar-akun`'s `!me.membership` check). An active owner clicking `Daftar Gerai` fills 2 steps with no Account step or signed-in notice, hits `409 APPLICATION_EXISTS`, and [daftar/page.tsx:183-187](apps/web-app/src/routes/daftar/page.tsx#L183-L187) deletes their draft and redirects to their existing gerai's `/daftar/status`. Worse, an active Kasir has no `tenant_applications` row, so submitting skips OTP/Turnstile, creates a tenant under the Kasir's invited account, and `service.ts:150` rewrites `sessions.active_tenant_id` across all their active sessions.
   - **Fix:** Set `signedIn: true` only when `me` has no membership or a `rejected` application; redirect active members to `/` (or keep `signedIn: false` for new-account signup) and reject users with an active `tenant_members` row in `submitApplication`.

2. **[P1] Retrying after `signup/verify` succeeds and `signup/complete` fails deadlocks with `OTP_INVALID`** — [akun.tsx:43,79-87](apps/web-app/src/routes/daftar/akun.tsx#L43-L87)
   - **Scenario:** `verify` consumes the single-use OTP, saves `ticket`, then calls `/auth/signup/complete`. On any error without `fe.name`/`fe.password`/`SIGNUP_TICKET_INVALID` (5xx, mobile network drop, or `409 EMAIL_TAKEN`), `sub` stays `"otp"`. Retrying ignores `ticket` and re-posts `/auth/signup/verify` → `400 OTP_INVALID`. If `complete` succeeded server-side before a dropped response, the ticket is burned and requesting a new OTP sends no email ([flows.ts:68-71](apps/worker/src/auth/flows.ts#L68-L71)), stranding the user with an account and no gerai.
   - **Fix:** Reuse `ticket` in `verify` (`const t = ticket || (await api(...)).ticket`); on non-validation `complete` failure, probe `/auth/me` and call `onCreated()` if signed in.

3. **[P2] Base discount monitor misses cargo (`weight=1`) and fires false changes on partial route failure** — [base-discounts.ts:50-86](apps/worker/src/pricing/base-discounts.ts#L50-L86)
   - **Scenario:** Only `weight=1` is fetched, while live Mengantar omits cargo discounts below minimum weight (`observeRates` uses a 10 kg fallback), leaving all 4 cargo rows permanently `—`. Also, if 1 of 3 routes fails (`routes < BASE_ROUTES.length`), route-varying couriers (e.g. `anteraja` 0–20%) narrow to `20%`, overwriting `prev_min_bps`/`changed_at` and firing oscillating false alerts.
   - **Fix:** Run a `weight=10` pass when active cargo services are missing; skip narrowing existing ranges or flagging changes when `routes < BASE_ROUTES.length`.

4. **[P2] Public `GET /onboarding/areas` amplifies D1/KV writes and exposes shared `MENGANTAR_PUBLIC_READ_KEY`** — [app.ts:225-229](apps/worker/src/api/app.ts#L225-L229), [areas.ts:22-59](apps/worker/src/couriers/areas.ts#L22-L59)
   - **Scenario:** Every unauthenticated GET (including `q.length < 3` and 429 floods) writes unpruned `onboarding-areas:*` rows to D1 `auth_throttle`. Random `?q=` cache misses burn KV writes (caching `[]` for 1h) and the shared `MENGANTAR_PUBLIC_READ_KEY` also backing live cashier `/areas` searches.
   - **Fix:** Short-circuit `q.trim().length < 3`, throttle via `env.RATE_LIMITER` (no D1 writes), and cap unauthenticated cache misses (don't KV-cache empty misses).

5. **[P2] Courier toggle wipes discount display; `discountText` mislabels `observedBps > assignedBps`** — [catalog.ts:108](apps/worker/src/couriers/catalog.ts#L108), [ekspedisi/page.tsx:31-36,91-95](apps/web-app/src/routes/pengaturan/ekspedisi/page.tsx#L31-L36)
   - **Scenario:** `updateCourier` omits `discount`, and `ekspedisi/page.tsx:92` overwrites state and `settingsCache` with `next`, erasing discount lines on toggle/pickup change until reload. Also, when `observedBps > assignedBps` (e.g. `JT`/`spx` promo 30% vs 25% target → `selisih`), `discountText` misleadingly shows `menunggu penyesuaian`.
   - **Fix:** Preserve `discount` on update (or attach it in `updateCourier`); omit `menunggu penyesuaian` when `observedBps >= assignedBps`.

6. **[P3] Draft PII survives logout and stale step-order copy** — [daftar/page.tsx:83-90,108-133](apps/web-app/src/routes/daftar/page.tsx#L83-L90), [auth-card.tsx:23](apps/web-app/src/components/auth/auth-card.tsx#L23), [brand/pages.ts:58](apps/worker/src/brand/pages.ts#L58)
   - **Scenario:** `gx-daftar-draft` (WhatsApp, email, PIC, address) is never cleared on logout, leaking PII on shared tabs and blocking rejected-application prefill (`cur || ...`). `auth-card.tsx:23` and `brand/pages.ts:58` still describe the old account-first / titik-jemput-last flow.
   - **Fix:** Clear `gx-daftar-draft` on logout, skip saving an empty draft, and update both strings.

Verified clean: migration `0024` matches `control.ts`; `/settings/couriers` is `app_owner`-gated with `observedBps` in `OWNER_ONLY_KEYS` (no cashier leak); `POST /tarif/kebijakan/dasar-mengantar` is `owner_aal2`, throttled, and audited.
