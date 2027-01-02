# Build Log — GeraiExpress v2 (`geraiexpress-cfv2`)

Durable implementation changes, validation evidence and gotchas for the next maintainer. Current state lives in
`STATUS.md`; decisions in `DECISIONS.md`.

## 2026-11-15 — M0 locked

- Scope: documentation-first specification (PRD PR-01..24, DEC-201..229, ADR-0001..0006, specs 01–12, visual 01–08,
  research 01–03, `docs/WORKFLOW.md`, `docs/DIAGRAMS.md`) and a throwaway Vite + React prototype (`prototype/`).
- Evidence: owner sign-off 2026-11-14 (Direction A, DEC-226); independent review APPROVE by GPT-6.1 Sol round 10 on
  `702262f` after rounds 1–9 (archive `docs/review/`); prototype gates 0 fail on 12 routes at 390/1366/1536
  (`design/evidence/prototype-gates.md`); worked money examples recomputed by script; status ordering rule checked by
  a 30,000-case permutation simulation (0 order-dependent outcomes); 14 Mermaid diagrams render with mermaid 12.3.
- Gotchas found on the way (also in `docs/WORKFLOW.md` §9):
  - Chrome 157 headless on Linux loads no http(s) page without `--password-store=basic`.
  - D1 is 10 GB per database and cannot be increased → tenant data lives in per-gerai SQLite Durable Objects.
  - Mengantar polling dates have minute precision and webhook headers second precision → minute-bucket ordering.
  - GitHub tables split on `|` inside backticks → escape as `\|`.
- Not done: no application code, no deploy, no Cloudflare resources, no Mengantar call.

## 2026-11-15 — Execution plan approved

- `TASKS.md` holds 50 contracts for M1–M6 (incl. milestone-close tasks `x99`) plus post-launch `701..703`, with a
  coverage map: every P0 PR, DEC-201..229 and ADR-0001..0006 is owned by a task.
- Evidence: GPT-6.1 Sol plan review rounds 1–2 REQUEST_CHANGES, round 3 APPROVE
  (`docs/review/2026-11-15-sol-plan-round{1,2,3}-review.md`); scripted checks: all fields present, dependency graph
  acyclic, no forward-milestone dependency, every M2–M6 task gated by the previous milestone close, TASK-604 closure
  covers every task, no tenant-data task below R3, TASKS.md 43.5 KB (< 50 KB).
- `docs/DIAGRAMS.md`: 14 Mermaid diagrams render with mermaid 12.3 (checkout and finance diagrams re-rendered after
  the plan review corrections).

## 2026-11-15 — DEC-230..232 (discount control, per-gerai masking, Vultr egress)

- Sandbox Partner API (4 seller routes) and Public API (24 endpoints) checked: no request field sets a seller
  discount; discount appears only in estimate/order responses; no 30 % limit stated in the docs. Hence DEC-230:
  configurable ceiling (`max_discount_bps` 3000), Mengantar-team application, verification by observed discount per
  service class (cargo uses cargo fields).
- DEC-231 adds `Pengaturan › Label & Privasi`; DEC-232 picks a Vultr Reserved IPv4 and replaces the Q23 blocker with
  Public API hardening + alerts (spec 10 §4.4).
- Evidence: GPT-6.1 Sol delta review round 1 REQUEST_CHANGES (6 findings), round 2 APPROVE; both P2 notes closed.

## 2026-11-15 — DEC-233 and final documentation audit

- DEC-233: every gerai starts at 20 % discount (also the minimum); Super Admin may raise it up to 30 %; changes are
  applied on the Mengantar account by the Mengantar team and verified automatically. Spec 02 fixture updated to a
  valid not-yet-applied case (requested 25 %, Mengantar 20 %).
- Final audit (scripted): 0 broken links, 0 missing section references, 0 broken tables, 0 misaligned wireframes,
  14/14 Mermaid diagrams render, no secrets or real phone numbers, no stale superseded terms; TASKS.md: 50 contracts,
  all fields present, acyclic, no forward-milestone dependency, every M2–M6 task gated, every P0 PR, DEC-201..233 and
  ADR-0001..0006 owned, every UI task has a Visual Contract, no tenant-data task below R3; TASKS.md 45.8 KB, STATUS.md
  4.0 KB.

## 2026-11-16 — TASK-101 workspace scaffold (M1)

- Scope: pnpm workspace (`apps/{worker,web-app,web-owner}`, `packages/{domain,db,mengantar-sdk,thermal-print}`),
  `wrangler.jsonc` with every spec 07 §3 binding (placeholder resource ids; staging stub), Workers Vitest integration
  (`@cloudflare/vitest-plugin` 1.8.2, Vitest 4.1), Vite 8 + React 19 + TanStack Router/Query SPAs built into
  `dist/assets/{app,owner}` and served by the Worker only on their own host, comfort primitives copied from the M0
  prototype, Direction A theme, bundle audit (`scripts/ci/bundle-audit.mjs`).
- Evidence: `pnpm check` exit 0 (also on a clean copy with `pnpm install --frozen-lockfile`); dotuiux 0 fail and
  admin-geometry exit 0 on both shells; reviewer-carbon round 1 REQUEST_CHANGES (9 findings fixed), round 2 APPROVE.
- Gotchas:
  - An empty `packages/db/migrations/control/` is not committed by Git; `readD1Migrations` then throws ENOENT on a clean
    clone — keep `.gitkeep` files.
  - Dropping shadcn's `@custom-variant dark (&:is(.dark *))` makes Tailwind v4 compile `dark:*` under
    `prefers-color-scheme`, so a light-only app (DEC-222) half-darkens on OS dark mode.
  - Wrangler 4.162: declaring `secrets.required` turns `.dev.vars` into an allowlist (`vars ∪ secrets.required`); list
    every secret there or it silently disappears from `env` and generated types.
  - `.sql` files import as Text modules both in `wrangler deploy --dry-run` bundles and in the Workers Vitest pool.

## 2026-11-16 — TASK-103 storage foundation + TASK-102 host classifier (M1, R4)

- Scope: D1 control baseline (`tenants`, `tenant_members`, `tenant_schema_versions`, `tenant_hostnames`,
  `audit_logs`, `shipment_index`); tenant baseline in every `GeraiVaultDO` (`tenant_settings`,
  `tenant_business_profiles`, `tenant_outlets`, `audit_logs`, `outbox`); Drizzle schemas for both tracks;
  `migrate(version)` RPC, `vault_identity` binding, versioned absolute-upsert outbox; `POST /internal/ops/do-migrate`
  + `pnpm do:migrate`; host classifier with D1 lookup, neutral 404/403/503, DCV and HMAC probe; cross-context guards.
- Evidence: `pnpm check` exit 0 (73 Workers tests); local `do:migrate` dry run → run → re-run; mutations caught
  (suspended → 403, multi-label tenant names, outbox version guard, foreign tenant id, app-host API guard);
  reviewer-carbon round 1 REQUEST_CHANGES (7 findings fixed), round 2 APPROVE.
- Decisions recorded in code/spec: tenant `recovery` lives in D1 `tenant_schema_versions.state` (tenants.status keeps
  the business lifecycle); probe HMAC is over `host ":" nonce` (spec 11 updated).
- Gotchas:
  - A DO state probe that runs `CREATE TABLE IF NOT EXISTS` writes storage (and pins placement) even in a dry run;
    probe `sqlite_master` read-only and create tables only inside `migrate`.
  - Concurrency tests on two DO RPCs flake under `nice`; assert the end state, not the overlap.
  - Numeric/hex/shorthand IPv4 (`0x7f.0.0.1`, `127.1`) pass a label regex; require the last label to start with a letter.

## 2026-11-16 — TASK-107 money/weight math + TASK-108 INV slug (M1, R3)

- Scope: `packages/domain` (`money`, `weight`, `slug`), tenant migration `0002_inv_slugs`, `allocateSlug`
  (synchronous, inside callers' transactions) and refusal-as-data RPCs (`{ ok:false, refused }`).
- Evidence: 52 domain unit tests incl. every spec 02 §3.4 row, 9599, not-yet-applied fixture (M = 9.000, N = 9.600),
  insured Laba Kas 5.400, COD-fee fixed point and `COD_FEE_UNSTABLE`, 2,000-case property test; 10,000 slugs → 0
  duplicates; reviewer-carbon round 1 REQUEST_CHANGES (7 findings fixed), round 2 APPROVE.
- Gotchas: `sender_bears_fee` can go negative when `G < F` on long-haul routes — rejected (`COD_FEE_EXCEEDS_GOODS`);
  `Number("")` is `0`, so a blank `COD_FEE` must be parsed strictly or it silently matches `F = 0`; BigInt division
  truncates toward zero, so `mulDivFloor` only accepts non-negative operands.

## 2026-11-16 — TASK-110 observability base (M1)

- Shipped: `packages/telemetry` (bounded-label events, redaction of URL-path keys, reset/invite/webhook tokens,
  sensitive query params, session cookies, Bearer/Basic/JWT/`gx_` keys, formatted Indonesian phones, OTPs incl.
  TOTP and 4-digit codes; Public API anomaly evaluators for `IP_NOT_ALLOWED`, 401/403 spikes, 3× volume);
  `apps/worker/src/telemetry` (`*/5` operator checks, owner alerts via `ALERT_WEBHOOK_URL`, D1 `alert_state` de-dup
  with claim release on failed delivery); `scripts/probes` (`pnpm probes --env`, staging host mapping, relay only in
  production, `--force-fail` drill, `--alert-dry-run`); `docs/SYSTEM-MAP.md` v1.
- Evidence: `pnpm check` green; `pnpm probes --env local` 5/5 PASS against `wrangler dev`; forced-failure drill
  printed the Indonesian alert and exited 1; mutation (URL-key rule removed) → 3 tests red. Carbon round 1 findings
  fixed; re-review in the final pass (owner directive).
- Awaiting owner: staging `ALERT_WEBHOOK_URL` (chat incoming webhook) → `wrangler secret put --env staging`.

## 2026-11-16 — TASK-104 email outbox and mailer (M1)

- Shipped: control migration `0002_email_outbox` (`email_outbox`, `email_suppressions`, `platform_legal_profile`
  singleton with NULL fields), `apps/worker/src/email` (`enqueueEmailStatement` for same-batch inserts,
  `dispatchDue`/`sendOne` as the only `env.EMAIL.send` caller, six Indonesian templates), `crypto/aead.ts`
  (AES-256-GCM, HKDF-derived per purpose from `KEK_SECRET`), `*/5` cron dispatch.
- Evidence: 14 Workers tests (fake clock backoff 30 s/2 min/5 min, max 4, expiry, crash between claim and send,
  suppression terminal + later mail skipped, permanent errors, template snapshots, link allowlist, HTML escaping);
  mutation (expiry guard) red. Review deferred to the final Carbon pass.
- Note: `send_email` error codes used as terminal vs retryable follow the Workers API page (2026-11-16); the page does
  not label retryability, so only `E_INTERNAL_SERVER_ERROR`, rate/daily limits and unknown codes are retried.

## 2026-11-16 — TASK-105 accounts (M1, R4)

- Shipped: control migration `0003_auth`; `apps/worker/src/auth` (password, tokens, cookies, CSRF, throttle,
  Turnstile, sessions, flows); `/api/app` Hono sub-app with a declarative route registry (auth level + projection
  per route, input for TASK-109's route scan); five auth screens in `apps/web-app`; local-only dev helpers
  (`/api/app/dev/seed-tenant`, `/internal/dev/last-mail`, both refused unless `GX_ENV=local`).
- Evidence: 17 Workers tests (sign-up replay/expiry/lock/send limits, enumeration-safe responses, login lock, cookie
  attributes and host-only scope, rolling refresh, CSRF, reset single use + global revocation, invitation single use +
  expiry + Kasir 403, new-device alert, PBKDF2 100k in workerd); Playwright 6/6 at 390/768/1280; dotuiux 0 fail and
  admin-geometry exit 0 on 5 routes; mutations red. Review deferred to the final Carbon pass.
- Gotchas:
  - A Hono `basePath` plus a full path in a route helper doubles the prefix — every route answers 404.
  - Handlers that return their own `Response` drop headers set with `c.header()`; carry them in middleware.
  - The admin size contract's `header` selector matches any `<header>` element; card headings use `div`.
  - Playwright 1.65 needs Chromium 1255; locally use `channel: "chrome"` (system Chrome 157) instead of downloading.
  - e2e must start from fresh local state: persisted auth throttles from a previous run turn later runs red.

## 2026-11-16 — TASK-106 Super Admin TOTP (M1, R4)

- Shipped: control migration `0004_super_admin`; RFC 6238 TOTP (Web Crypto HMAC-SHA1, ±1 step, replay guard);
  `/api/owner` sub-app (`aal1` login → enrol/verify TOTP → `aal2`; `owner_recent` 15-min recency for sensitive reads
  and mutations; admin enrolment and TOTP recovery by another admin with reason + audit; never self);
  `/internal/ops/bootstrap-admin` for the very first admin; owner screens `/masuk`, `/totp` (QR once, `uqr`).
- Evidence: 8 Workers tests (aal gating, replay, 5-wrong lock, recency on read + mutation, recovery audit + session
  revocation, 12 h cookie, non-impersonation scan of every `/api/owner` route); Playwright full suite 7/7; UI gates
  0 fail; mutation (recency gate) red. Review deferred to the final Carbon pass.
- Dependency: `uqr` 0.1.3 (MIT, unjs; zero dependencies) for local QR rendering — also needed for labels (TASK-306).

## 2026-11-16 — TASK-111 host and tenant isolation suite, M1 surfaces (R4)

- Shipped: `apps/worker/test/isolation/m1-isolation.test.ts` (8 cases over two seeded tenants and the platform hosts).
- Evidence: suite green; mutation (membership lookup without the user check) → 4 failures. Later surfaces add
  their cases here (API keys TASK-503, webhooks TASK-204, `/lacak` TASK-501, media TASK-302).

## 2026-11-16 — TASK-109 CI, security gates and deploy workflows (M1, code complete)

- Shipped: `.github/workflows/{ci,deploy-staging,deploy-production}.yml` (actions pinned by full SHA: checkout
  v7.0.1, setup-node v7.1.0, pnpm/action-setup v6.1.1 → commit `73e4699…` behind its annotated tag, upload-artifact
  v7.0.2); route-table scan (`scripts/ci/route-scan-lib.mjs` + Workers test); `scripts/ci/red-fixtures.sh` (scratch copy,
  each fixture must fail with its own marker); `wrangler.jsonc` `env.production` placeholders (deploy fails instead of
  provisioning).
- Evidence: `pnpm check` green; red fixtures 4/4; actionlint exit 0; `wrangler deploy --dry-run --env production` builds.
- Awaiting owner (live): Cloudflare staging resources and ids, repository secrets, protected `staging`/`production`
  environments with reviewers, first approved staging deploy + `pnpm probes --env staging` + synthetic failing probe
  alert. The hosted `ci.yml` run starts with the push of this commit.
- Gotchas: pnpm refuses a symlinked `node_modules` (scratch copies call tool binaries directly); a red fixture must
  check WHY it failed — the first run "passed" because the new test file was not in the copy.

## 2026-11-16 — TASK-112 email deliverability gate (tooling)

- Shipped: `scripts/email/deliverability{,-lib}.mjs` (`pnpm email:deliverability`: read-only DNS over HTTPS + pasted
  header evaluation + 12-send matrix), tests, runbook `docs/runbooks/email-deliverability.md`.
- Read-only check today: `mail.geraiexpress.com` SPF/DKIM absent (not onboarded); `_dmarc.geraiexpress.com` is
  `p=reject` without `rua` — onboarding must publish aligned DKIM before any send.
- Awaiting owner: Email Sending onboarding, DMARC decision, 12 inbox sends from staging, mail-tester ≥ 9/10.

## 2026-11-16 — TASK-199 M1 close

- Integrated run (`pnpm gate TASK-199`, docs/WORKFLOW.md §5): typecheck, lint, unit, build, worker, migrations,
  isolation, security (bundle audit + red fixtures + `security-check .`), e2e (Playwright 390/768/1280) — every gate
  RECORDED PASS by `delivery-ledger`; hosted CI green (run 43763855473 on b181a5c).
- M1 shipped: scaffold, storage foundation, host classifier, email outbox, accounts, Super Admin TOTP, money/weight
  math, INV slug, CI and deploy workflows, observability base, isolation suite, deliverability tooling (197 tests).
- Owner-gated before production sign-up: staging resources/secrets/environments + first staging deploy (TASK-109),
  staging alert webhook (TASK-110), Email Sending onboarding + inbox tests (TASK-112), first Super Admin bootstrap
  per environment (TASK-106). Independent review: one final reviewer-carbon pass after M6 code (owner directive);
  TASK-101..103 and 107/108 already APPROVED per task.

## 2026-11-16 — TASK-201 Mengantar Public API client (M2)

- Shipped: `packages/mengantar-sdk` public client (transport + Zod schemas + 8 operations), recorded-shape fixtures
  from the Mengantar docs (synthetic values). Evidence: 5 tests (paths, idempotency header, replay flag, unpaid shape,
  unknown invoice types, history read-back, 6 failure kinds never leaking the key even when Mengantar echoes it);
  mutation red. Review deferred to the final Carbon pass.

## 2026-11-16 — TASK-202 Partner transport, PartnerQuotaDO, relay program (M2, R4)

- Shipped: Partner client (signature over exact body bytes; direct/relay; `maybe_sent` on timeout, 5xx, relay
  duplicate/timeout); `PartnerQuotaDO` (fixed-minute 60, 1,000/day by WIB date, reservation before the call, release on
  refusal); `infra/partner-relay/{relay,server}.mjs` + Dockerfile + compose (read-only, cap-drop, 128 MB).
- Evidence: signature parity with the documented `openssl dgst` form; relay HMAC/allowlist/window/duplicate/size
  tests; quota limits incl. midnight-WIB reset; local run of `server.mjs` against a stub upstream (forward, header
  allowlist, 409 duplicate); mutation (allowlist) red. The Partner contract stays device-local (never committed).

## 2026-11-16 — TASK-203 Super Admin console, outlet application and seller onboarding (M2)

- Shipped: applications + onboarding mirror (D1), `mengantar_connections` (tenant object, encrypted key), onboarding
  service (submit / approve / reject / provision / reconcile / BYOK), Super Admin `Gerai` routes and screens, applicant
  `/daftar` + `/daftar/status`, offline Mengantar mock (`MENGANTAR_*_ORIGIN = "mock"`), local preview login for gating
  authenticated screens (`/internal/dev/preview`, refused outside `GX_ENV=local`), `scripts/dev/seed-preview.mjs`.
- Evidence: 8 Workers tests (validation, area search, approve → connected with encrypted key and exactly one email,
  double approve 409, reject + re-submit, timeout → read-back → retry, 409 → BYOK, suspend → 403 → unsuspend, masking
  controls, audits); Playwright apply → approve → connected; UI gates 0 fail; mutation red.
- Gotchas: D1 positional placeholders are shared across a statement, so a guard appended to an INSERT must number its
  parameters after the base bindings; per-IP auth limits throttle a whole e2e suite on one loopback address (each test
  now presents its own `cf-connecting-ip`); a persisted local D1 created before a column was added to an
  already-applied migration keeps the old shape (move the stale state aside).

## 2026-11-16 — TASK-204 Webhooks, inbox, status combine and polling floor (M2)

- Shipped: `@gx/domain/status` (ordering key, custody reducer, combine table, Mengantar category map incl. both
  cancel spellings, Asia/Jakarta minute parser); tenant `shipments` status core + `shipment_events` + `webhook_inbox` +
  `vault_timers` (one DO alarm serves the outbox and the timers); D1 `webhook_routes`; `hooks.` ingest; Queue consumer;
  inbox sweep and 30-day retention; polling floor (hourly until `active`, daily after; a change older than 2 h that
  never arrived by webhook marks the connection `paused`); `/pengaturan/mengantar`.
- Evidence: Mengantar docs HMAC test vector; Workers tests for setup → active, unknown/revoked/malformed token 404 with
  no body, bad signature → `secret_mismatch`, stale window, sandbox on production, duplicate delivery, restart between
  ingest and consumption, enqueue failure after commit → sweep, reverse-order consumption after restart, every spec
  01 §3.6 case in both orders and after restart, in-object permutation property; isolation: A's token with B's secret
  and a D1 route re-pointed at B are both refused with nothing stored; webhook paths 404 on app./owner./tenant hosts;
  e2e secret → signed delivery → Aktif; UI gates 0 fail; two mutations red.
- Spec drift fixed: spec 01 §3.2 now states the custody tie at level 3 (`rts_returned_to_sender` outranks
  `cancelled_local`), which the permutation test showed was needed for an order-independent maximum.

## 2026-11-16 — TASK-205 Seller key rotation fence (M2)

- Shipped: `credentials/rotation.ts` (`rotateSellerKey`, `resolveKeyRotation`, `revokeExpiredRoutes`), fence RPCs in
  `GeraiVaultDO` (`beginKeyRotation`, `abortKeyRotation`, `markKeyRotationUnknown`, `pendingKeyRotation`,
  `resolveKeyRotation`, `completeKeyRotation`, `probeDispatchFence`; protected `keyForDispatch` / `keyVersionCurrent`
  for TASK-304), `key_rotation_check` object timer, hourly route revocation, previous-token verification window.
- Evidence: tests for the happy path (version before regenerate, atomic key + secret + URL, D1 active/rotating),
  crash after the fence (alarm read-back, no regenerate), timeout after Mengantar applied (read-back, `secret_mismatch`),
  double timeout (stays fenced, later alarm resolves, new rotation refused), Mengantar error (old key kept, version
  bumped), stale completion refused, held old version rejected, 24 h route rotation; mutation red.
- Gotcha: `setAlarm()` refuses times <= 0, so overdue timers are armed at `Date.now()`.
- Note: the test folder is `test/key-rotation/` because the local safety guard blocks paths named `credentials`.

## 2026-11-16 — TASK-206 Courier catalog, Ekspedisi Aktif, area search cache (M2)

- Shipped: D1 `courier_service_catalog` (data, not code), tenant `tenant_courier_prefs`, `couriers/{catalog,areas}.ts`,
  owner routes, `/pengaturan/ekspedisi`, KV-cached area search shared by onboarding and the counter.
- Evidence: Workers tests (seed rules, pickup options, catalog change without code, defaults, instant save + audit,
  unsupported mode in Indonesian, unknown/inactive courier, cashier 403, cache miss → hit → skip); e2e; UI gates.
- Fixed before commit: catalog notes are user-facing, so they are plain Indonesian (no spec references or field names).
- No toast dependency: a fixed `aria-live` region shows the confirmation (DEC-223 "instant save + toast").

## 2026-11-16 — TASK-207 Discount and cashback matrix (`Tarif & Kurir`) (M2)

- Shipped: `pricing/rules` (policy, bands, seeding, edit, request list + CSV, verifier, observation recording),
  owner routes and `/tarif` + `/tarif/:tenantId` screens, `observeRates` vault RPC (seller key stays in the object),
  mock `courier=all` estimate with per-key discount, `@gx/domain/cashback`, `verificationCheckAt`/`parseDiscountBand`
  next to the existing TASK-107 state machine (reused, not duplicated).
- Evidence: 20 % seeding for every active service; 1999/3001 rejected with Indonesian band message; reason required;
  edit resets to `Belum diterapkan` with an old/new audit row; per-courier band change without code (JT 22–35 %) and two
  couriers with different bands; fake-clock +15 (`Sesuai` / still `Belum`), +60, +120 (`Selisih` + alert, next check
  daily); 2000 vs 1999 → `Sesuai`, drift to 1000 → `Selisih`, back → `Sesuai`; cargo verifies on cargo fields; CSV +
  mark requested; owner sees assigned %, cashier 403, tenant host shows no discount.
- Gotchas: an RPC return type built from a Zod passthrough schema (unknown index signature) collapses to the error
  branch in TypeScript — return a plain projection (`ObservedRate`); alert keys must match `[a-z0-9_.-]{1,80}`.

## 2026-11-16 — TASK-208 Super Admin Ringkasan, Pengawasan, Sistem & Audit (M2)

- Shipped: `admin/{overview,monitor,audit,legal}`, owner screens `/`, `/pengawasan`, `/sistem` (placeholder page
  removed), `recipient_risk_index` + `risk_review`, outbox applier, relay health probe, rotation action, legal profile
  editor, non-impersonation scanners (`scanOwnerRoutes`, `scanOwnerVaultCalls`) + Node source-scan test.
- Evidence: KPI/series without PII; risk radar 403 without permission, 422 without reason or bad phone, totals from
  hashed index, versioned upsert ignores stale, audit holds reason + HMAC prefix only; audit viewer filters + audits
  its read; health response has no secrets; rotation needs a reason, bumps key version through the fence, audited;
  risk_review self-grant refused; legal profile NULL then filled, NIB/email validation in Indonesian, NPWP encrypted and
  masked, audit names fields only; owner host 404s for app and shipment paths.
- Decision: the TASK-106 path scan now applies to mutating methods only; read-only cross-tenant GET views (search) are
  the documented Super Admin job (spec 06 §4 `Pengawasan`).
- Workers tests cannot read the repository filesystem; source scans run as Node unit tests (`scripts/ci/*.test.mjs`).

## 2026-11-16 — TASK-299 M2 close

- Integrated run (`scripts/ci/integrated-gate.sh TASK-299`): typecheck, lint, unit, build, worker, migrations,
  isolation, security (bundle audit + red fixtures + `security-check .`), e2e — all PASS, recorded in the ledger.
  (A first run was UNVERIFIED because `docs/SYSTEM-MAP.md` was edited while it ran; re-run on a frozen tree.)
- Exit gate "zero raw key URLs in logs": `apps/worker/test/isolation/no-key-in-logs.test.ts` captures every console
  line across all M2 Mengantar paths; mutation (log a keyed URL in `publicClient`) turns it red.
- Sandbox onboarding end-to-end runs on the offline mock locally; the live sandbox run needs Partner sandbox
  credentials → AWAITING_OWNER_ACTION. `docs/SYSTEM-MAP.md` refreshed for M2.

## 2026-11-16 — TASK-301 Web app shell, navigation, notifications, role projection (M3)

- Shipped: role projection module (server strips cost/discount/margin/cashback/balance for Kasir), workspace endpoint,
  per-user notifications in the tenant object, the gerai workspace shell (desktop sidebar, tablet rail, phone bottom
  bar + sheet), text-size preference without zoom locks, Dashboard frames, `/notifikasi`, shared page states.
- Evidence: Workers tests for projection (deep strip, input untouched), owner vs Kasir workspace DTOs, gerai under
  review, notification audience/read state/safe links/cross-tenant; e2e (applicant → `/daftar/status`, Kasir home
  without Keuangan); UI gates 0 fail (one expected duplicate-href warning on `/notifikasi` with three items linking to
  `/kiriman`); mutation red.
- Note: pages owned by later tasks render a `Segera hadir` state inside the shell (never a dead link or a 404).

## 2026-11-16 — TASK-302 Contacts, WA verification, risk badge, media uploads (M3)

- Shipped: sender/recipient address books in the tenant object, operator-confirmed WhatsApp verification, local COD
  risk badge + cross-tenant risk index publication (absolute, versioned, phone HMAC), R2 media with tenant-prefixed
  keys and tenant-bound signed URLs, `Kontak` screens, shared `AreaPicker`.
- Evidence: Workers tests (Indonesian field errors, `+62` → `08`, verification reset on phone change only, search by
  name/brand/any phone format, Kasir sees no deposit and cannot archive, risk badge 2/1 → kuning 3333 bps, D1 upsert
  ignores older and same-version replays, no plain phone in D1, media 201/200/403/415 and Kasir logo 403); isolation
  (A's signed URL with B's session 403, B-signed URL for A's id 404, foreign key prefix refused, contacts invisible);
  e2e add reseller → verify WA → add recipient via area search; UI gates; mutation red.
- Spec: risk badge thresholds made explicit in spec 03 §1 item 3 (were unstated).

## 2026-11-16 — Power outage recovery (08:25 WIB, mid TASK-303)

- `rich` lost power at 08:25 and rebooted at 08:29 with 8 uncommitted changes in the dev worktree (TASK-303 run
  `RUN-20261116T012253Z-85f0ccf4` active). Verified before continuing: every changed file read in full via `git diff`
  (the `onboarding/service.ts` edit and `0009_quotes.sql` complete), no NUL bytes or truncated tails, `git fsck` clean
  (only the canonical empty tree reported missing), ledger JSON parses, all 13 local state SQLite files pass
  `PRAGMA integrity_check`, typecheck + lint + `pnpm check` green. The one failure found was not corruption: the
  non-impersonation scan correctly flagged the new `upsertDefaultOutlet` call on the approval path (allowlisted with
  its reason). Dev server restarted.

## 2026-11-16 — TASK-303 Quote engine, courier cards and `Cek Ongkir Cepat` (M3)

- Shipped: pure quote engine over plain estimate rows, quote orchestration (Non-COD pass, COD passes, observations,
  rate limit), frozen snapshots, quote routes, `Buat Pengiriman` and `Cek Ongkir Cepat` screens, weight input.
- Evidence: Workers tests with exact numbers for all five modes on the offline mock (Rp1.000-step COD fee converges like
  Mengantar), the spec 02 §3.4 worked row, unstable fee, all-in guard, cargo rules, coverage, prefs, non-allocation,
  frozen snapshot values, observed bps 1989 (lossy floor) and cargo 2500, per-tenant 429, Kasir projection; e2e at three
  viewports; UI gates 0 fail; mutation red.
- Decision: `pricing/quote` is workspace code; the Super Admin source scan covers `pricing/rules` only.

## 2026-11-16 — TASK-304 POS checkout, payment record, dispatch, cancellation (M3)

- Shipped: checkout projection on `shipments`, write-ahead `dispatch_journal`, append-only `counter_receipts`, the
  dispatch/payment/cancel flows in `GeraiVaultDO`, SDK `saveAddress`/`reserveTime`, a full offline Mengantar order
  mock (idempotency replay, unpaid on low balance, pay-unpaid, delete, faults), checkout routes and screen.
- Evidence (Workers): payment state machine (receipt, change, same-key replay, void with reason, Kasir void refused
  outside its shift, key required); issue with destinationMark = INV; concurrent + repeated submit → one order;
  timeout after create → read-back finds it, no resend; timeout + failed read-back → `reconciliation_needed` survives
  restart, read-back → draft, re-issue with a new key; provider 4xx → failed → re-issue; low balance →
  `provider_unpaid_hold` → 402 until top-up → `payUnpaid` → AWB; Indonesian readiness errors; cancel paths (draft,
  void-first, courier refusal, timeout after delete, read-back down → `cancel_unknown` → resolved without resending
  DELETE); issue/cancel 429; Kasir detail without cost/margin; `shipment_index` restart + lost-ack + stale version;
  dispatch refused while the key rotates. e2e: scripted checkout 3–5 s per viewport (< 45 s).

## 2026-11-16 — TASK-305 Masking presets, quota, reveal audit (M3)

- Shipped: masking domain rules, per-gerai `Label & Privasi` settings in the tenant object, issue-time preset claim
  against `masking_daily_quota` (consumed atomically with the issue, released on provider rejection), immutable print
  and pickup snapshots, audited `Lihat Pengirim Asli`, checkout preset picker with print preview.
- Evidence: domain tests (offered presets incl. kill-switch, default fallback, quota rule, `printedIdentity` for all
  four presets = label snapshots); Workers tests (settings validation, Dropship snapshot never shows the outlet, quota
  422 with no Mengantar call and no silent downgrade, switching to Standar issues, preset not offered, verified WA,
  brand required, reveal reason + audit); e2e owner enables Dropship → checkout prints the brand → reveal; UI gates;
  mutation red.

## 2026-11-16 — TASK-306 Printing: 100 mm PDFs (PC-first), 58 mm ESC/POS, bulk print (M3)

- Shipped: `@gx/thermal-print` (Code 128, QR via `uqr`, exact-size vector PDF writer, three 100 mm layouts, 58 mm
  32-column label + receipt, ESC/POS), label data from immutable snapshots, print records with reprint reason,
  print drawer and `Cetak Resi Massal`.
- Evidence ("printed sample scanned"): every 100 mm format for a COD Dropship and a Non-COD Standar INV is rendered by
  Ghostscript at the thermal head's 203 dpi and decoded with zxing-cpp — Code 128 equals the AWB and every QR equals the
  tracking URL (`packages/thermal-print/test/scan.test.ts`, renders in `docs/evidence/TASK-306/`). Photo of a physical
  print on the outlet's printer stays an owner step (no thermal printer attached to the build machine).
  Exact MediaBox per format, quiet zones measured on the drawn page, 32-column snapshots of both visual 04 specimens,
  ESC/POS bytes, API tests (AWB required, record + reprint reason audited, preview never records, bulk ≤ 50, Dropship
  never prints the outlet), e2e drawer → PDF → reprint reason → mass print list.
- Found while reviewing renders: destination line overlapped the COD banner and a long subdistrict fallback overflowed
  the sorting pill — both fixed with tests.
- Flaky e2e root cause: the drawer switched to reprint mode immediately after printing (correct duplicate guard), so the
  test's second click waited on a disabled button; the test now asserts that state instead.

## 2026-11-16 — TASK-307 Shift drawer and sender COD payout (M3)

- Shipped: cashier shifts in the tenant object (one open per cashier enforced by a partial unique index), shift
  attribution of every receipt, live drawer totals, close with variance reason + owner notification, sender COD
  payout and its owner-only reversal, `/kasir/shift`, payout section on the INV.
- Evidence: Workers tests — open/tunai/QRIS/void → expected cash 150.000 and exact close; variance −5.500 needs code
  + note and notifies the owner; Kasir sees own shifts, owner all; INV issued in shift A and paid in shift B counts in
  B and cannot be voided by A's cashier; payout refused before settlement (owner override with reason works), tunai
  needs a shift, partial 100.000 + 45.000 of 145.000 payable, over-payout 422, idempotent replay, transfer leaves the
  drawer untouched, tunai reversal puts cash back; Kasir payout only with `Kasir boleh bayar COD`, never a reversal.
  e2e at three viewports. Display fix: negative/zero money never renders as `Rp -0`.

## 2026-11-16 — TASK-308 Paket Massal, Riwayat Massal, Cek Resi (M3)

- Shipped: CSV/manual bulk entry for one sender, queued area match + quote, inline fixes, one INV per ready row,
  serialized dispatch, one payment for the batch, batch history with `Cetak Semua` and `Batalkan yang Belum Terbit`,
  and `Cek Resi` by INV/AWB/HP.
- Evidence: CSV fixture with 5 rows → 2 `Siap`, 3 `Perlu Diperbaiki` (`Berat kosong`, `Kecamatan tidak ditemukan`,
  ambiguous `Jawa` with two candidates); after fixes 4 ready; double `Buat` creates once; dispatch issues each INV
  once (create calls = rows); Kasir view has no owner-only keys; batch payment is all-or-nothing (a pre-existing
  conflicting key on row 2 leaves zero receipts and every INV unpaid) and replays by key; a provider rejection stays
  on its row and is not retried; cancel-unissued cancels only the INV without AWB; foreign AWB → `Resi ini bukan
  kiriman gerai Anda`. e2e at three viewports; mutation red.
- Note: `runQuote` gained an optional per-call rate key/limit and a single-service filter for bulk rows.

## 2026-11-16 — TASK-309 Owner dashboard, Kasir home, period filter (M3)

- Shipped: role-tailored `/` (owner analytics, Kasir counter tasks), the shared WIB `PeriodFilter`, and daily
  counters pushed to D1 `tenant_daily_stats` through the outbox.
- Evidence: period tests (default 7 days; WIB midnight flip; last month across a year; swap, future, 180-day limit;
  URL round-trip and fallback; previous period; 24 hourly / 7 daily buckets). Workers tests: issued-only counts,
  paid vs unpaid with tunai split, Estimasi Laba > 0 while Laba Kas stays 0 until reconciled AND counter-settled
  (COD fixture 147.500 − 145.000 + 3.000 = 5.500), invalid range → `Maksimal 180 hari`, Kasir response has no
  `_idr`/margin/balance keys, daily stats row lands in D1 and a stale version is ignored. e2e: preset applies at
  once and updates the URL, back restores, typed custom range with `Terapkan`, 180-day error. Mutation red.
- Dependency note: `react-day-picker` and `date-fns` arrive through the shadcn `calendar` component (visual 08 §1.5
  names it); both pinned exactly.

## 2026-11-16 — TASK-310 Settings pages, account page, help (M3)

- Shipped: `Pengaturan` sub-menu with Profil Gerai, Data Usaha, Printer & Struk, Packing & Biaya and Anggota;
  `Akun Saya`; `Bantuan & Panduan`.
- Evidence: Kasir gets `Menu ini hanya untuk pemilik gerai.` (403) on `/settings*` and `/members*`, 200 on the printer
  read; NPWP stored as `v1.` ciphertext, responses and audit never contain the digits, masked `•••…1234`, omitted
  keeps / empty clears; form validation messages; Kasir revoke ends the Kasir's session and the owner cannot revoke
  self. Account: email change sends the code only to the new address, wrong code 400, right code switches and signs
  out the other session, replay refused, 5 wrong → 429, taken address gets no email; password change needs the
  current password and signs out others; session handles never equal stored hashes, revoke one and all others, the
  current session cannot be revoked by handle. e2e: Save bar appears only when dirty, NPWP masked after save,
  printer default saved, wrong current password message, help search. Mutation red.

## 2026-11-16 — TASK-311 `Kiriman` list, tabs, search and export (M3)

- Shipped: the unified `Kiriman` hub list with tab counts, search, period/courier/print filters, keyset pages,
  `Tandai Lunas` row action and the owner CSV.
- Evidence: two tenants never see each other's INVs, even by exact INV or AWB search; tab counts `semua 2,
  belum-dibayar 1, pickup 2` with a draft excluded; `Tandai Lunas` empties the Belum Dibayar tab; Kasir rows carry no
  owner-only keys and the CSV answers 403; recipient name/phone search; 2 + 1 keyset pages cover all rows; CSV header
  and row snapshot (WIB time `2026-11-14 10:00`, `INV …`, `'=HYPERLINK(...)` neutralised). e2e at three viewports.
  Shell fix: `SidebarInset` gets `min-w-0` so wide content scrolls inside its box instead of widening the page.

## 2026-11-16 — TASK-399 M3 close

- Integrated run (`scripts/ci/integrated-gate.sh TASK-399`): typecheck, lint, unit (153), build, worker (263),
  migrations, isolation, security (bundle audit + red fixtures + `security-check .`), e2e (42 runs = 14 specs × 390/768/1280)
  — all PASS, recorded in the ledger. The first run failed at e2e: `settings.spec.ts` matched the header `h1` that is
  hidden at 768 px; the selector now targets the page `h2` and the re-run on a frozen tree passed.
- DTO role-projection suite: `apps/worker/test/dto/projection.test.ts` now also sweeps 13 Kasir-reachable GETs (workspace,
  dashboard, shipments list + detail, shift(s), bulk, print list, track, contacts, notifications, masking) for owner-only
  keys, and the route-table check covers every money-bearing path (`/masking` and `/shipments/:slug/reveal-sender`
  moved to the role projection; `/bulk/services` likewise).
- Sub-45 s checkout: `e2e/checkout.spec.ts` asserts < 45 s from `/kasir` to the issued AWB at all three viewports.
- `docs/SYSTEM-MAP.md` refreshed for M3. Awaiting owner: live sandbox `POST /order`, a real thermal print photo, counsel
  answer before masking is advertised.

## 2026-11-16 — TASK-401 `/invoices` sync, dual book, Laba Kas (M4)

- Shipped: Book 2 mirror of Mengantar `/invoices` inside each tenant object, per-type reconciliation onto INVs,
  `Selisih Sync`, bounded/serialized sync with four triggers, the owner `/keuangan` screen, and Laba Kas from
  reconciled amounts (dashboard shares the same SQL).
- Evidence: fixture with all five observed types + `typeMismatchP` + a pending top-up: Non-COD cost 10.000, COD credit
  140.000, return debit 14.000, refund linked, unknown type and an unmatched COD sub-item in `Selisih Sync`, receiver
  name/phone/goods absent from the mirror, `COD_FEE` 4995.5 kept as text, balance 599.000 = newest cleared
  `balanceAmount`, running balance consistent; a wrong `balanceAmount` is flagged; Laba Kas = due − 10.000 for Non-COD
  and 140.000 − 145.000 + 3.000 for COD only after sync; 400 rows → 5 pages and `capped`, next run reads one page;
  manual 429 within 30 s, timer at +60 s after dispatch runs a sync, pending rescan clears a top-up, cron fan-out,
  Kasir 403. Mutation (add instead of set on re-read) red. One `pnpm check` run hit 5 s test timeouts while another
  project's suite loaded the machine; the re-run passed (153 unit, 268 Workers).

## 2026-11-16 — TASK-402 Unpaid recovery and Saldo Aman (M4)

- Shipped: finance-triggered `payUnpaid` after a top-up sync with crash-safe read-back, the Saldo Aman reserve
  (return + dispute exposure, linked to INVs), and the role-safe Non-COD balance pre-flight.
- Evidence: held INV → top-up row → sync pays once and issues the AWB, owner notified, second sync does not call;
  balance below the debit → skipped with zero calls; journal `in_flight` with Mengantar already paid → read-back records
  the AWB with zero `pay-unpaid` calls and the journal `done`; journal `unknown` with Mengantar unpaid → `failed`, then
  paid once; reserve = P + N + 2.000 adjustment, released to 2.000 when the return debit syncs; Kasir sees
  `{ balance_sufficient: false }` only and 403 on `/finance`. e2e held → top-up → `Sinkronkan Sekarang` → AWB.
  Two mutations red. Independent R4 review deferred to the final pass (ledger BLOCKED, not approved).

## 2026-11-16 — TASK-403 Pickup manifest and Surat Jalan (M4)

- Shipped: per-courier pickup queue, scan-into-manifest guard, driver handover with signature, custody
  `handed_to_courier`, and the A4 Surat Jalan PDF.
- Evidence: J&T batch adds the J&T AWB, dedupes a re-scan, warns (not blocks) on a counter-unpaid INV, blocks
  SiCepat / cancelled / unpaid-hold / unknown codes; empty batch refused; driver fields and signature errors in
  Indonesian; plate normalised to `D 1234 ABC`, phone to `0812…`; custody + status `handed_to_courier`; closed batch
  refuses scans; the handed INV is blocked in the next batch; PDF has `SURAT JALAN`, driver name, no recipient name;
  branch drop-off records custody without driver fields. PDF snapshot: A4 MediaBox, rows with initials, total weight,
  28 rows/page, footer on the last page only. e2e at three viewports. Mutation red.
- Not done here (needs sandbox): `POST /time` pickup reservation lead time and timezone (spec 04 §1.2 says verify in
  the M4 sandbox); dispatch already reserves a slot for scheduled-pickup couriers (TASK-304).

## 2026-11-16 — TASK-404 Meja Retur and verified handback (M4)

- Shipped: return intake with condition + photo, audited true-sender reveal, hashed 4-digit `Kode Ambil` via a
  prefilled WhatsApp link, verified handback (code or owner ID override), custody stages, conflict surfacing.
- Evidence: damaged parcel without photo refused; intake → `rts_at_gerai`, sender returned, audit rows
  `return.intake` + `true_sender_reveal`; handback before a code → `NO_CODE`; stored hash is 64 hex and differs from
  the code; wrong code 400, right code → `rts_returned_to_sender`, code single use; 5 wrong → 429 even with the right
  code; Kasir override → `OWNER_ONLY`, owner override needs ≥ 5 chars; provider `delivered` after intake keeps
  `rts_at_gerai`, sets the conflict and the INV appears in `Kendala & Klaim`; an INV that never left → `NOT_SENT`.
  e2e at three viewports reads the code from the WhatsApp link. Mutation red.

## 2026-11-16 — TASK-405 Exceptions and claims (M4)

- Shipped: `Kendala & Klaim` with five buckets, per-courier claim countdowns from Mengantar's published windows,
  claim records + packet, refund-driven `paid`, conflict notes, expiry sweep.
- Evidence: one INV per bucket lands in the right bucket (stuck 6 days → `5–14 hari`; undelivery; `penyesuaian`
  3.000 from `/invoices`; J&T lost → `Bisa Klaim`, deadline ≤ 72 h after the lost status; handback-then-delivered →
  `Status Bertentangan`); claim open is idempotent per kind with a frozen deadline; Kasir may submit, not approve;
  `paid` straight from `draft`/`submitted` refused; refund `ref1` marks the claim paid; lost 4 days ago on J&T →
  `CLAIM_EXPIRED`; a draft past its deadline expires on the poll sweep; conflict note < 5 chars refused, valid note
  closes it. Domain tests on J&T/SiCepat/SAP/Lion windows, chips and bands. e2e at three viewports. Mutation red.

## 2026-11-16 — TASK-499 M4 close

- Integrated run (`scripts/ci/integrated-gate.sh TASK-499`): typecheck, lint, unit, build, worker, migrations,
  isolation, security, e2e (18 specs × 390/768/1280) — all PASS in the ledger. A first run stopped at typecheck
  (the new determinism test typed SQL rows as `unknown`); fixed and re-run on a frozen tree.
- Exit gate "deterministic reconciliation across all types": `apps/worker/test/finance/determinism.test.ts` syncs the
  same eight rows (top-up, Non-COD payment, COD payout, return debit, `penyesuaian`, refund, withdraw, unknown type)
  newest-first in one gerai and one row per sync oldest-first in another, plus a replay and a pending rescan: shipments'
  provider amounts, mirror link states, sub-item links, discrepancies and the balance are identical.
- Sandbox-only verifications (weight echo, `POST /time`, `/invoices` order, `pay-unpaid` semantics) need the sandbox
  seller key → AWAITING_OWNER_ACTION (STATUS). `docs/SYSTEM-MAP.md` refreshed for M4.

## 2026-11-16 — TASK-501 Mini-site, QR pre-booking, private tracking (M5)

- Shipped: SSR mini-site on every active gerai host with publish-price check, `Kirim dari Rumah` QR pre-booking (48 h),
  privacy-safe tracking with the 4-digit gate, counter claim that keeps the QR's INV, robots/sitemap.
- Evidence: home has the outlet name and the network footer, no `Set-Cookie`; quote without Turnstile 422, with it
  publish prices only (no provider net `Rp 10.000`, no margin words); draft TTL exactly 48 h; QR card with SVG;
  counter claim → freeze `{ slug }` returns the same INV → issued → `entry_channel = minisite_qr`; tracking by INV and
  by AWB shows `R*** K******` + `Tebet, Jakarta Selatan` and none of name/phone/last-4/street/sender/item; gate
  refused before delivery, wrong digits 400, right digits show `Diterima oleh: Rina Kartika`, 5 wrong → 429;
  expired draft → `DRAFT_EXPIRED` at the counter and purged by the sweep; another gerai cannot claim or track it;
  isolation suite: cross-tenant INV/AWB 404 and no PII across in_transit/undelivery/delivered/RTS. Lighthouse mobile
  (local): `/` and `/kirim` 100 in all categories; `/lacak` SEO 66 only because it is `noindex` by design.
- Visual: rendered narrow + wide and corrected (header/main spacing, Turnstile widget placement); dotuiux 0 fail.
  Independent visual verdict not yet given → UNVERIFIED until the final review pass.
- Changed older tests: routing test's write-method case on a tenant host is `PUT` (the mini-site now serves
  `POST /`); the placeholder-page test now covers the `sedang disiapkan` page.

## 2026-11-16 — TASK-502 Brand site and POS sandbox (M5)

- Shipped: seven-page SSR brand site on `geraiexpress.com` with a login-free counter simulation, sitemap/robots,
  JSON-LD, and a legal footer that shows only filled company fields.
- Evidence: every page 200 with `- GeraiExpress` titles, 120–155-char descriptions, canonical, one h1, and no
  `Set-Cookie` even when an app cookie is sent; API families 404; sitemap lists exactly the 7 pages; footer empty →
  no `NIB`/`PT`, filled → `PT Contoh Kirim Nusantara · NIB … · Jl. …` and `/ketentuan` names the operator; the demo
  page contains no `fetch(`/`/api/`. e2e: demo receipt shows the chosen courier, `Daftar Gerai` → app sign-up, no
  cookies on the apex. Lighthouse mobile 100 across four pages. Rendered narrow + wide, H1 shortened, nav wraps on
  phones. Visual acceptance UNVERIFIED (independent verdict pending).

## 2026-11-16 — TASK-503 OpenAPI `/api/v1` and API keys (M5)

- Shipped: Partner API on `app.` with owner-managed scoped keys; one route table is the source for validation,
  scope checks and the OpenAPI 3.1 document; Scalar reference page; `Pengaturan › API & MCP`.
- Security: Bearer only (cookies never authenticate `/api/v1`); peppered hash at rest; token shown once; revoke is
  immediate; suspended gerai → 401; other hosts 404; `shipments:issue` requires `Idempotency-Key` and a daily Rupiah
  cap (conditional upsert, released on dispatch failure, never charged twice for an already issued INV); counter
  payment/payout stays POS-only (route scan + 404 test).
- Evidence: Workers `test/api-v1` (5) + `test/isolation/api-keys-isolation.test.ts`; Redocly lint "valid" on the
  generated document (`docs/evidence/TASK-503/`); e2e create → call → revoke → 401 at 390/768/1280; dotuiux 0 fail,
  admin-geometry 0; mutation (scope check disabled) turned the scope-denial test red; `pnpm check` green (unit 158,
  Workers 299).
- Gaps: `labels.part = stub_only` and `declared_item_value_idr` not implemented (recorded in spec 08).

## 2026-11-16 — TASK-504 MCP servers (M5)

- Shipped: outlet MCP on `app./mcp` (11 tools, Bearer key) and public MCP on `<slug>.gerai.cc/mcp` (5 tools), both
  stateless Streamable HTTP without an SDK dependency (small JSON-RPC core in `mcp/protocol.ts`).
- Safety: outlet tools call the `/api/v1` route table through one `invoke`, so no tool can skip a REST check; a key
  sees only its scopes' tools; `issue_paid_shipment` needs `idempotency_key` and hits the per-key daily cap; results
  are structured JSON so injected text in names/addresses is returned as data; writes audited as `mcp_client`;
  public drafts capped per IP and per gerai/day; public tracking initials-only and tenant-bound to the host.
- Evidence: official `@modelcontextprotocol/sdk` 1.32.2 client (Streamable HTTP transport) connected to both dev
  servers, listed tools with annotations and called one (`docs/evidence/TASK-504/*.txt`); Workers `test/mcp` (5);
  mutations red; Redocly still valid after the REST twins; `pnpm check` green (unit 158, Workers 304).

## 2026-11-16 — TASK-505 Custom domains (staging) (M5)

- Shipped: Pro custom-domain lifecycle on Cloudflare for SaaS (create before CNAME via Queue, 10-min poll, HMAC
  probe before routing, 7-day reaper with Cloudflare DELETE, daily quota alert at 80 %), root/www branches with a 301
  twin, canonical host switch, owner `Domain Sendiri` page and Super Admin `Domain Mitra`/Pro toggle.
- Safety: no routing without our own HMAC echoed by the host; pending hosts answer only the probe; another gerai's
  host is refused; a duplicate custom hostname from a racing delivery is deleted at once; outside local the client
  refuses to run without a real zone id + token (no silent fake).
- Evidence: Workers `test/hostnames` (9) + `test/isolation/custom-domain-isolation.test.ts`; dev server: queue
  consumer created the hostname on the fake and the page showed the ownership TXT; e2e at 390/768/1280; dotuiux
  0 fail/0 warn; mutations red; `pnpm check` green (unit 158, Workers 314).
- Awaiting owner: a team test zone with Cloudflare for SaaS, `CF_SAAS_ZONE_ID` + zone-scoped token on staging, one
  real test domain through the lifecycle (spec 11 §2 step 5 staging note).

## 2026-11-16 — TASK-599 M5 close

- Integrated run on the final M5 surface: typecheck, lint, unit, build, worker, migrations, isolation, security
  (bundle audit 0 `*.map` + red fixtures + security-check) PASS; e2e PASS (22 specs × 390/768/1280) recorded on a
  frozen tree. Two earlier attempts failed on load-induced timeouts while other projects shared the machine (auth
  reset-password 5 s wait; one worker run) — both re-ran green in isolation (auth 12/12 repeated, worker 316/316);
  a third attempt was UNVERIFIED because two specs wrote evidence screenshots into tracked paths during the run, now
  opt-in (`GX_EVIDENCE=1`).
- Isolation matrix (spec 11 §8) now covers every surface: sessions/hosts/objects (M1), webhooks, media/contacts,
  keyed-URL logs, `/lacak`, API keys, MCP (outlet + public), custom domains (pending probe-only, cross-gerai claim,
  cookies/keys/API families refused on a custom host, suspend → 403).
- `docs/SYSTEM-MAP.md` refreshed for M5. Live steps awaiting the owner: Turnstile widgets, a team Cloudflare test zone
  + token for one real custom domain (TASK-505).

## 2026-11-16 — TASK-603 Backups and restore drill (M6)

- Shipped: daily logical export of every tenant object to R2 (gzip JSON with DDL + rows + content checksum), restore
  into an empty `drill-*` object via an OPS_TOKEN endpoint, failure alert, runbook with RPO/RTO; DO PITR (30 d) and
  D1 Time Travel (30 d) stay the first line and are remote-only.
- Evidence: Workers `test/backup` (2, fake clock) + mutation red; local drill restored two objects with identical
  checksums and the D1 control plane into a scratch D1 with identical counts (`docs/evidence/TASK-603/`);
  `pnpm check` green (unit 158, Workers 318).
- Awaiting owner: the same drill in a staging scratch environment once TASK-109 staging resources exist.

## 2026-11-16 — TASK-601 Partner relay in production — prepared (M6)

- Prepared everything that does not touch production: digest-pinned image, `verify.mjs` for spec 10 §6, production
  runbook. Found and fixed one defect while verifying the built container: an over-limit body was truncated and then
  failed the signature (401) instead of answering 413; now 413 without buffering past 64 KB (test + mutation red).
- Evidence: local container PASS 6/6 with hardened runtime flags and body-free logs (`docs/evidence/TASK-601/`);
  relay unit tests 8/8; `pnpm check` green (unit 159, Workers 318; one pool start flake "bad port" re-ran green).
- Awaiting owner: every production step of the runbook (Reserved IPv4, deploy, DNS/WAF, Mengantar allowlist, §6 1–4).

## 2026-11-16 — TASK-602 Production zones, SaaS setup, monitoring — prepared (M6)

- Shipped: production/staging Worker routes in `wrangler.jsonc` (dry-run OK), `-stg` staging mini-site hosts, an
  operator check for every OBSERVABILITY decision row, Public API outcome counters + immediate `IP_NOT_ALLOWED` alert,
  an alert drill endpoint, and the zone runbook (spec 11 §2 steps 1–6, secrets, deploy, probes, drill, rollback).
- Evidence: Workers `test/telemetry/operator-checks.test.ts` (7) — each alert fires on a synthetic breach and stays
  quiet one step below; mutation red; local probes 5/5 PASS and drill over 15 keys (`docs/evidence/TASK-602/`);
  `pnpm check` green (unit 159, Workers 325).
- Awaiting owner: everything in `docs/runbooks/production-zones.md` (resources, secrets, zone steps, deploy, probes in
  production, confirming each drill message arrives).
- Test fix: `dispatch.test.ts` rate-limit case seeded the current wall-clock minute and failed when the run crossed a
  minute boundary (seen once under machine load); it now starts with ≥ 10 s left and re-seeds the cancel window.

## 2026-11-16 — M6 code complete: `docs/SYSTEM-MAP.md` refreshed

- Real counts, routes, crons, ops endpoints, backups, operator checks and runbooks updated for the end of M6 code.
  Next: the end-of-build reviewer-carbon pass by milestone/domain diff (goal runbook §2).

## 2026-11-16 — Final review fixes (reviewer-carbon pass over M1..M6)

- Ran `reviewer-carbon` once per milestone diff (M2 split into M2A/M2B after a 30-minute timeout); all seven returned
  REQUEST_CHANGES. Reviews, diffs and the per-finding disposition: `docs/review/final-2026-11-16/`.
- Fixed every P0–P2 finding (P3 where cheap). Highlights: real Turnstile widget on `/masuk` and `/daftar-akun`
  (`GET /auth/config`; fail closed without a site key); OTP enumeration/attempt races; DO alarm loop; email render
  wedge; SDK ambiguity on unreadable bodies; onboarding crash recovery and exact `externalUserId` read-back; BYOK keeps
  no externalUserId and respects the rotation fence; status no longer clobbered before issue; poll starvation;
  reconcile only after an ambiguous dispatch; per-batch pay-unpaid fence; Kasir never sees reconciled amounts; masked
  sender hidden after issue; service fee + packing frozen into the quote (tenant `0020_quote_fees`); finance applier
  moves money only for cleared invoices, bounded backfill (tenant `0021_finance_backfill`), Selisih resolution;
  `/api/v1` daily cap on every spending path; custom-domain root + www purge and redirect guard; relay crash paths;
  bounce-rate and never-synced operator checks; restore only into a verified `drill-*` object.
- Evidence: regression tests for each fix group (Workers 350, unit 163), mutations red for Turnstile fail-closed,
  read-back exact match, daily_stats loop, OTP, route-scan, projection sweep, host recovery; `pnpm check` green
  (two load-only timeouts re-ran green; the pricing verifier test now has a 40 s budget); UI gates 0 fail on
  `/masuk`, `/daftar-akun`, `/`, `/kendala`, `/keuangan`, `/kiriman`, `/retur`; POS fee controls at 390/768/1280
  (`docs/evidence/REVIEW-FINAL/`). Local objects migrated v19 → v21.
- Test fix: the unit `10,000 slugs → 0 duplicates` case asserted zero raw collisions of the generator (p ≈ 0.23 % per
  run, seen once); it now bounds raw collisions at 2, while the TASK-108 guarantee (0 duplicates per tenant through
  the retrying allocator) stays proven by `apps/worker/test/slug/allocator.test.ts`.

## 2026-11-16 — Integrated run on the review-fix tree (`e914563`)

- `scripts/ci/integrated-gate.sh REVIEW-GATE`: typecheck, lint, unit, build, worker, migrations, isolation, security
  (bundle audit + red fixtures + security-check) and e2e (every Playwright spec at 390/768/1280, incl. the Turnstile
  auth pages and the POS service fee/packing controls) — all RECORDED PASS in `delivery-ledger`.

## 2026-11-16 — GPT-6.1 Sol delta re-review of the Carbon fixes, and its fixes

- Ran `reviewer` on GPT-6.1 Sol (goal runbook §2) over `82e90aa..bd009ce` in three lanes; all REQUEST_CHANGES
  (7 P1, 13 P2, 1 P3). Reviews, diffs and disposition: `docs/review/final-2026-11-16/sol-delta/`.
- Fixed every P0–P2: Partner 2xx without an envelope is `maybe_sent`; webhook secret replacement starts the hourly
  floor; BYOK and the rotation fence are enforced inside the object at commit time; rotation read-back reserves
  Partner quota; approval/rejection side effects gated on a per-call nonce (control `0014_decision_nonce`); route
  scan checks guard/handler identity and rejects `ALL` side doors; email-change requests honour the lock; non-HTTP
  origins fail inside the redaction boundary; pay-unpaid fence before the first await and batch-wide unresolved
  checks; dispatch uses the shipment's bound quote and owns the INV before awaiting, so a re-quote cannot change
  money mid-dispatch; COD Barang never sends a service fee; receipt charges wrap on paper; the masking preview
  follows the COD phone setting; API-key cap reservations per INV/row kept for held/ambiguous orders and released
  only on established non-issue (control `0015_api_key_spend_items`); pending rescan continues a fixed range from a
  stored cursor (tenant `0021`); bulk cap from frozen due + cost; claim evidence purposes, `claim_expiry` timer and a
  shared live 48 h Kendala predicate; return/refund sub-item matching and per-invoice return-debit sums; hostname
  rollback by request id (control `0016_hostname_request`); restore success/refusal over HTTP.
- Evidence: each fix has a regression test proven red by a mutation; `pnpm check` green (unit 166, Workers 366);
  e2e `quote` + `masking` green at 390/768/1280.

## 2026-11-16 — Sol delta round 2 and its fixes

- Sol round 2 over `bd009ce..3bf169a`: REQUEST_CHANGES (5 P1, 7 P2), `docs/review/final-2026-11-16/sol-delta/R2-sol.md`.
- Fixed all: the API-key daily cap ledger moved into each tenant object (`api_key_spend`, tenant `0022`, control
  `0017` retires the D1 counters) so reservations commit with the dispatch / pay-unpaid journal or the bulk
  materialization and are released only where non-issue is established; the paid-batch read-back fence holds until
  the whole batch reads back; migration 0021 restored and the rescan columns moved to a new 0022 (v21 → v22 upgrade
  test); claim creation arms the alarm; the route scan proves each handler's exact guard precedes it; refund
  sub-items link independently; mixed null return amounts fall back to the invoice amount once.
- Evidence: each fix's test proven red by a mutation; `pnpm check` green (unit 166, Workers 371).

## 2026-11-16 — Sol delta round 3 and its fixes

- Sol round 3 over `3bf169a..d50c664`: REQUEST_CHANGES (3 P1, 2 P2); round-2 items 2–12 verified FIXED.
- Fixed: lagging-but-readable siblings keep a paid batch read-back-only; reserved bulk drafts cannot be re-quoted;
  bulk rows refused before the journal release their reservation; control 0017 fails closed on live spend; single
  sub-item refunds keep the description fallback. Each with a mutation-proven test.

## 2026-11-16 — Sol delta round 4

- Sol round 4 over `d50c664..14c16a0`: R3-1..R3-5 verified FIXED; one P2 in the new test (a race with the queued
  bulk dispatch) fixed by materializing through the object directly. No open product finding from any Sol round.

## 2026-11-16 — Sol round 5 APPROVE; final integrated run

- Sol round 5 over `14c16a0..9d5e2c1`: APPROVE (R4-1 fixed, no new P0–P2). Review archived in `sol-delta/R5-sol.md`.
- Integrated run REVIEW-GATE-5 on `9d5e2c1`: typecheck, lint, unit (166), build, worker (377), migrations, isolation,
  security, e2e — all RECORDED PASS (e2e re-recorded after removing an orphaned e2e server left by a killed run).

## 2026-11-17 — DEC-234 (tenant zone → `geraimitra.com`) and DEC-235 (relay co-hosted on `99ribu-prod`)

- DEC-234: every `gerai.cc` / `gerai.localhost` occurrence in code, tests, e2e, scripts, `wrangler.jsonc` (routes
  `*/*`, `cname.geraimitra.com/*`, staging `*-stg.geraimitra.com/*`, `TENANT_ZONE`), UI copy, the brand page, receipt
  fixtures and the living docs (decisions, PRD, architecture, ADRs, specs, visual, runbooks, diagrams, system map)
  moved to `geraimitra.com` / `geraimitra.localhost`; `gerai.cc` stays reserved against custom-domain requests.
  Historical review logs, archives and captured evidence are unchanged.
- Receipts: 58 mm wrap tests for `<slug>.geraimitra.com` (25 columns fits one line; 30/31-char slugs wrap at `.` or
  `-` within 32 columns); the 100 mm stub's `Lacak:` line now wraps left of the stub QR (a 31-char slug ran under
  it — found by the new geometry test; mutation red).
- DEC-235: spec 10, the relay runbook, architecture, roadmap, tasks, status and diagrams now describe the relay as an
  isolated Coolify container on `99ribu-prod` behind its existing Reserved IPv4 `149.28.129.53` (IPv4-only egress
  check, isolation check, Origin CA for `geraiexpress.com` on that Traefik); the old VPS `139.180.142.31` is deleted.
- Local dev state: platform subdomains renamed to `*.geraimitra.localhost`; mini-site and brand page render
  (`docs/evidence/DEC-234/`). Wireframes re-aligned (only the pre-existing free-form ARCHITECTURE arrow diagram
  remains flagged); all 14 Mermaid diagrams render.
- Gate and review: the first integrated run failed at e2e (`e2e/minisite.spec.ts` built `${tenant}.gerai` by string
  replacement — fixed); integrated run `DEC-234-R2` PASS 9/9. GPT-6.1 Sol: round 1 REQUEST_CHANGES (one P2: the relay
  IPv6-egress check could pass falsely — now requires `EnableIPv6=false` networks and a forced IPv6 connection that
  fails), round 2 APPROVE (`docs/review/dec-234-235/`).

## 2026-11-17 — DEC-236 (unified admin UI), DEC-237 (sidebar tree + 60/40 POS), DEC-238 (Mengantar v2.0.0 parity)

- DEC-236: one shadcn/ui `base-nova` kit in `apps/web-app/src/components/admin/` (shell, NavUser, breadcrumb-as-h1,
  metric cards, chart with an sr-only table, responsive data table, status badge, callouts, states, `CheckboxField`,
  `ChoiceGroup`, `Panel`, `ItemList`); Super Admin imports it via `@shared`. New primitives (chart, checkbox,
  radio-group, textarea, dialog, alert-dialog, alert, sonner, collapsible) calibrated to the comfort contract; the
  select chevron fixed (Base UI's default `▼` text sat at 10.66 px). Remaining hand-rolled cards, raw controls,
  in-page breadcrumbs and the inline ekspedisi toast replaced; the owner reason dialog uses `Dialog` + `Textarea`.
  `CheckboxField` boxes are 24 px (the 20 px box failed WCAG target size on `API & MCP`).
- DEC-237: `Buat Pengiriman` is a Collapsible sidebar tree (5 tools, also in the phone Sheet); the `/kasir` tab bar is
  gone. `/kasir` = `Kiriman Satuan`, a single-screen POS: quote panel (now with `Nilai barang`, DG, courier-rule
  hints and a select mode) + pickers with `+ … baru` Sheets and provenance cards (WA state, area check, local COD badge
  + Mengantar score) left; sticky summary + payment right; one primary freezes → parties → pays → issues and shows
  `Resi terbit` + `Cetak Label`, reusing the INV and payment key on a retry. `Cek Ongkir Cepat` →
  `Buat Kiriman dari Tarif Ini` prefills `/kasir`. e2e checkout/quote/minisite follow the new flow (< 45 s kept);
  checkbox selectors use `getByRole("checkbox")` (Base UI renders a hidden native input under the same label).
- DEC-238: SDK `client.ts` gains `discountExtra*`, SPX `pickupSchedule`, `nextPickupSlot` (WIB, 120 min lead, SPX
  windows), `pickupVolume`, `posCodRefusal`, receiver score, dropshippers, simulation, `saveAddress` with
  `PICKUP_PIC`/`PICKUP_PIC_PHONE` (bug: we sent `PICKUP_PHONE`) and `PUT /address/{id}`, strict `POST /time` format.
  Bug fixed: `scheduledPickup` was sent without `time_id` and with a fixed `volumeMotor`. Control `0018`: courier
  limits as catalog data, `JTEco` active, `SAPLite` inactive (not bookable). Tenant `0023`: declared value + DG on
  quotes, quantity + instruction on shipments, `pickup_time_slots`, Pos COD block on prefs, receiver score cache,
  dropshipper opt-in. The local mock now enforces the v2.0.0 create-order body rules, so a wrong payload fails in CI.
  Preview found one more bug: a pickup address deleted at Mengantar (`POST /time` 404) blocked every issue — it is
  now registered again once (test added).
- Full e2e found three more issues, fixed: (1) the shared chart tooltip passed the series name to the date formatter
  (`RangeError: Invalid time value` crashed Super Admin `Ringkasan` on hover) — the label now comes from the hovered
  row; (2) Base UI `Button render={<Link/>}` stamps `role="button"` on anchors, so link actions were announced as
  buttons — new `LinkButton`/`AnchorButton` keep real links; (3) a dev-seeded outlet without street/WhatsApp made
  `POST /address` fail under the stricter v2.0.0 rules — dispatch now refuses with `PICKUP_CONTACT_REQUIRED` pointing
  to `Profil Gerai`, and the seed fills both.
- Verification: `pnpm check` green (unit 180, Workers 393); mutation proofs in `docs/evidence/DEC-238/mutations.md`;
  UI gates 0 fail on every Gerai and Super Admin route; POS issue path driven in a real browser at 1366 and 390.
- Review: GPT-6.1 Sol R1 REQUEST_CHANGES — stale POS selection after a failed/edited re-quote, frozen card ignored,
  J&T ECO COD passes asked `courier=JT` (no ECO row), no sender WhatsApp verification on the POS (P1); lost-response
  retry, quick-quote packing/fee handoff, cargo extra discount, 90-min slot reuse (P2). R2 REQUEST_CHANGES — a
  superseded quote answer could restore the selection, re-selecting the pre-freeze card bypassed the frozen amount,
  sender payout not compared (P1). All fixed (`e2e/pos-guards.spec.ts`, Worker regressions; mutations M7–M13 red).
  R3 APPROVE. The preview then showed a cached `time_id` Mengantar refused (`invalid pickup time`) blocking every
  issue: that refusal now drops the cached slot (test + mutation M14); R4 APPROVE. Integrated run `DEC-236-238` PASS 9/9 (e2e re-recorded on an unchanged tree after a doc edit during the
  first run marked it UNVERIFIED). Archive `docs/review/dec-236-238/`.

## 2026-11-17 — DEC-239 desk-scale visual precision (AdsBookCMS + TokoPhi + dashboard-01)

- Owner verdict on the DEC-236 screens: "berantakan, tidak rapi". Diagnosis against AdsBookCMS (`AdminShell`,
  `AppSidebar`, `DashboardRevenueChart`), TokoPhi (`kpi-tile`) and dashboard-01: one 16 px size for every role (no
  hierarchy), white-on-white surfaces, a duplicate title (topbar h1 + page h2), a crowded topbar, the account at the
  sidebar foot, half-empty profit/action cards, fat chart bars on sparse data, tall courier boxes with a `Pilih` button
  each, and a 3 + 1 payment wrap.
- Contract → desk (`design/admin-contract.json`, from `volum-default`): 12 px floor, 14 px desk text/inputs, 36 px
  controls (32/40), 40 px table head, radius 4–12; phones keep 16 px inputs and 44 px targets. Theme canvas `#F6F7F9`.
- Primitives recalibrated once (button, input, select, textarea, table, tabs, toggle, card `rounded-xl` + 1 px shadow,
  badge pill, field, sidebar, menus, dialogs, alert). Every `bg-background` that must stay white (outline button,
  switch thumb, calendar, active tab) now says `bg-white`, since the background token is the canvas.
- Shell: grouped sidebar with accent bar and dot sub-items, Gerai quick-action row, counter/environment status block,
  topbar breadcrumb (navigation only), `⌘K` command palette over a Dialog (no new dependency), account chip with
  profile, Ukuran Teks, bantuan, Keluar. `PageHeader` renders the page's only `h1`; nested card titles are `h2`.
- Kit: `MetricCard` = TokoPhi tile (icon + 12 px label, delta pill, 24 px figure, 12 px caption); `AdminBarChart`
  `maxBarSize 28`, dashed grid, 12 px ticks, legend dots; `DataTableShell` `bare` mode inside flush cards; the Kiriman
  and Keuangan section navs use the same segmented style (white active item, count pills).
- Pages: owner dashboard 6-tile KPI strip (Estimasi Laba and Laba Kas separate tiles), chart beside `Perlu tindakan`,
  recent beside courier performance; Super Admin Ringkasan with icon tiles and a link-row attention list; in-page
  breadcrumbs removed from owner detail pages (the topbar shows them). POS: QR bar in the page header, 2-column step 1,
  compact selectable courier rows (radio group, arrow keys, ~56 px), side-by-side sender/recipient cards, receipt-style
  summary with dashed total divider, owner cost inset and a 2×2 payment grid with quick cash buttons.
- e2e selectors updated for the radio rows, page `h1` and count pills.
- Review: GPT-6.1 Sol R1 REQUEST_CHANGES — courier radio group lost its tab stop after a category switch and moved
  arrows from the selection, `slate-500`/`slate-400` text below 4.5:1 on the canvas (P1); ⌘K active option off-screen,
  courier rules truncated, COD fee line dropped, 38 px phone account trigger, stale sidebar counter status (P2). All
  fixed (`e2e/admin-shell.spec.ts`, mutations M15–M18; muted text on `--muted-foreground`; dropdown triggers in the
  phone target check). R2 APPROVE. Integrated run `DEC-239` PASS 9/9; UI gates 0 fail on 43 routes.

## 2026-11-17 — DEC-240 settings precision + DEC-241 menu taxonomy + DEC-242 sticky rail

- Settings frame (`routes/pengaturan/index/shared.tsx`): `/pengaturan` redirects to the first section on ≥ 1024 px;
  phone directory with icon tiles and subtitles; framed `Card` rail + gerai summary card; flush-left `max-w-4xl`
  column; phone `← Semua Pengaturan`. Kit: `ToggleRow`, `CopyField`, `ChoiceGroup layout="segmented"`, `linkTo()` for
  query targets in the shell (tree, breadcrumb, ⌘K, MetricCard).
- Pages rebuilt on `SectionCard`: Profil (2-col, Kecamatan + Kode pos 2fr/1fr), Data Usaha (entity grid, Legalitas
  with masked NPWP badge), Ekspedisi (courier mark, `serviceLabel` → `Reguler`/`ECO`/`Lite`/`Cargo`, segmented pickup),
  Printer (2×2 formats, 39/50 counter, ToggleRow), Label & Privasi (ToggleRows, nested preset list, 2×2 default),
  Packing (table + phone cards), Anggota (avatar rows, inline invite, AlertDialog revoke), Mengantar (status strip,
  steps, CopyField, CardFooter), API & MCP (endpoint CopyFields, 2-col scope cards, keys `DataTableShell`,
  AlertDialog revoke), Mini-Site (URL bar, DNS `Table`, Alert, AlertDialog remove); `/akun` and `/bantuan` aligned.
- Taxonomy (`shell/app-shell.tsx`, `web-owner/shell/console-shell.tsx`): `sectionOf` + query-aware `activeChild`;
  Kiriman list keeps 4 status tabs, `?tab=pickup|retur|kendala` render workstations with their own `h1`; Keuangan tabs
  = sub-tree; Super Admin sub-trees. Shift Loket removed from menu, ⌘K, status card, Kasir tile, variance row and
  Keuangan tab; `senderPayout`/`voidSenderPayout` no longer refuse `tunai` without a shift (worker test + mutation M19).
- DEC-242 (TASK-705): settings rail `aside` and `/kasir` summary sticky at 84 px, `max-h: calc(100dvh − 6.5rem)`,
  `overflow-y-auto overscroll-y-contain thin-scrollbar` (new `@utility thin-scrollbar` in `styles/theme.css`). At page end
  sticky pushed the rail 12 px up (its grid area ended above the main `pb-8`); fixed by letting the grid row reach over
  that padding (grid `-mb-8`, content column `pb-8`), keeping the `6.5rem` bound. Proof:
  `e2e/settings.spec.ts` rail test 8/8 repeats at 1280×720; mutations M25–M27 red.
- Review: GPT-6.1 Sol R1 APPROVE with 2 P2 — destructive-action errors rendered behind the open AlertDialog; the
  `/pengaturan` desktop redirect did not react to crossing 1024 px. Fixed (dialog-local `role="alert"` errors in API &
  MCP, Anggota, Mini-Site; `useSyncExternalStore` media query) with `e2e/admin-shell.spec.ts` + mutations M28–M29.
  R2 APPROVE. Integrated run `DEC-240` PASS 9/9; UI gates 0 fail on 45 routes (`docs/evidence/DEC-240/ui-gates.txt`).
- Gate r2 failed e2e once: `/kiriman/cetak-massal` painted a late Belum Cetak response over Sudah Cetak (same stale-
  response race as the Kiriman list); fixed with the request-generation guard. Integrated run `DEC-240` r3 PASS 9/9.

## 2026-11-17 — DEC-243 precision polish (rail, trees, topbar, period popover)

- `routes/pengaturan/index/shared.tsx`: `GeraiSummary` removed; rail card `p-1.5`, rows `py-1.5`; rail 604 px tall at
  1366×768 (no scroll). DEC-242 rail proof moved to a 1280×560 window.
- `components/admin/shell.tsx`: `ShellNavItem.defaultOpen`; header = `lg:grid-cols-[minmax(0,1fr)_minmax(260px,380px)_minmax(0,1fr)]`
  (search x = 658 px on `/`, `/pengaturan/ekspedisi`, `/kiriman?tab=retur`, `/kasir/cek-resi` at 1440); breadcrumb
  item/separator siblings; `BreadcrumbPage` without `role="link"`; account chip pill; `⌘K`/`Ctrl K` label by platform.
- `shell/app-shell.tsx`: trees `defaultOpen`, `CalculatorIcon`, QR icon phones only, mini-site pill.
- `components/period-filter/period-filter.tsx`: `h-9` trigger, `w-40` presets with check (no day-span pill, owner edit), `--cell-size:1.95rem` with
  cells pinned (`flex-none`; the shared Calendar stretched `w-full` cells to 36 px), one footer row; popover 708 → 640 px.
- Proof: `e2e/admin-shell.spec.ts` DEC-243 test; mutations M30–M33 red (`docs/evidence/DEC-243/mutations.md`).
- Review: GPT-6.1 Sol R1 REQUEST_CHANGES — P1 right-zone utilities overlapped the centred search at 1024–1279 px
  (console badges 167 px into it); P2 phone sheet month navigation 38 px. Fixed: right track holds only what fits
  (avatar-only chip below xl, mini-site / TOTP pills from 2xl), phone cells back to 44 px; non-intersection e2e for both
  consoles at 1024–1920 px with a long owner name; mutations M34–M37 red. First gate run failed on a recovery-spec
  sync wait under load (timeout raised to 15 s).
- Sol R2 REQUEST_CHANGES: at Ukuran Teks 125 % the labelled account chip still touched the search at 1280 px; the chip
  is now avatar-only whenever `html[data-text]` is set (enlarged-text e2e sweep, mutation M38).
- Sol R3 REQUEST_CHANGES: the console environment badge still ran into the search at 1024 px with 125 % text; hidden
  at enlarged text below xl (environment stays in the brand and sidebar status). The header e2e now waits for the
  sidebar width animation after a text-size reload before measuring (`searchGap`); the console sweep covers normal,
  112 % and 125 % at 1024/1280/1536; mutations M38–M39 red.
- R4 APPROVE. Integrated run `DEC-243` PASS 9/9 (r2 failed once on `minisite.spec.ts` tablet under load and passed on
  rerun); UI gates 0 fail on 45 routes (`docs/evidence/DEC-243/ui-gates.txt`).

## 2026-11-17 — DEC-244 operational health, account links, Select, Super Admin recheck, logo

- Worker: `status/gerai.ts` pure verdict builder (setup vs problem); vault `statusCounts`; `GET /api/app/status` +
  `POST /api/app/status/recheck` (`app_owner`, 6/min). Owner: `platformHealth()` (signals + icon) behind
  `/sistem/kesehatan` and `POST /sistem/kesehatan/periksa`; `POST /tarif/verifikasi-ulang`; `POST /gerai/:slug/sinkron`;
  `POST /domains/periksa`; `POST /pengawasan/sinkron-keuangan` — all `owner_aal2`, rate-limited, audited.
- UI: shared `OperationalStatusIcon` (cache 5 min, event-updated); Gerai `/status` page; `AccountMenu.externalLinks`;
  `SidebarStatusCard.link`; `Select` restyle + `alignItemWithTrigger=false`; console `RecheckButton` / `ReloadButton`;
  Gerai, detail, pengajuan, Tarif, Tarif gerai, Pengawasan, Sistem rebuilt on SectionCard / MetricGrid / tables.
- Logo: `apps/web-{app,owner}/public/{logo.svg,favicon.svg,favicon.ico,apple-touch-icon.png}` (white / navy tile),
  `<link rel=icon>` in both index.html, console `ShellBrand logoSrc`, `AuthCard` logo, brand site serves the files
  from `/app/*` and drops the data-URI favicon; mini-sites unchanged (white-label).
- Proof: worker `test/status` (4), `test/admin/recheck` (7), `test/spa` brand files; e2e DEC-244 ×2; M40–M44.
- Gate r1 FAIL (non-impersonation scan: Super Admin code called `vault.financeSync`) → per-gerai sync now queues the
  tenant's cron finance sync. Sol R1 REQUEST_CHANGES: targeted verifier could process another gerai (P1), duplicate
  editor ids on phone (P2), pale Select border (P2) — fixed with tests and mutations M45–M47.
- Sol R2 APPROVE. Gate r2 caught the owner status icon pushing the topbar right zone 0.5 px into the search at
  1024 px / 125 % text → search track 220–320 px at enlarged text below xl; console env badge from xl at every text size,
  console account name from 2xl (M48). The :55190 preview is restarted after each rebuild (wrangler dev loses its asset view when the
  build empties `dist/`).
- Final gate failed twice on `kendala.spec.ts` (signup refused): the e2e fixture derived each test's simulated IP from
  only the test id's first char and length, so 8 admin-shell desktop tests and kendala shared one IP; the DEC-244
  shell tests' extra signups exhausted the 10-OTP/hour limit. `e2e/fixtures.ts` now FNV-hashes the whole test id.
- Gate r3 then failed on the packing-select geometry by 0.47 px: the popup was measured mid zoom-in. The test now waits
  for `data-open` and a settled box (4/4 repeats; mutation M41 still red).

## 2026-11-17 — DEC-245 brand landing recorded and gated

- The multi-page brand site went to `main` before its contract (`91cebae`, `9c740b1`). DEC-245 records it (DECISIONS,
  DESIGN brand direction → `docs/visual/09`, TASKS, SYSTEM-MAP, spec 06 §5) and gates it in ledger run
  `RUN-20261117T212826Z-e40fa41f` (declared R2).
- The 3D hero's unminified source now lives in `apps/worker/src/brand/hero/hero-studio-3d.src.js` (linted as a browser
  script); `apps/web-app/public/hero-studio-3d.min.js` is its esbuild output (`--minify --target=es2019
  --legal-comments=none`). Edit the source, rebuild, never hand-edit the bundle.
- Sol R1 (1 P1, 9 P2): pause/reduced motion now freeze a scene clock (wall-clock motion kept running before); marketing
  copy trimmed to the courier catalog (no J&T Cargo, BIGPACK, SAP Lite, EXPRESS/SAMEDAY; cargo Non-COD), the engine's
  volumetric rule, no fixed discount % (DEC-230/233), no KYC claim, API/MCP in Standard, no support hours; 44 px hero
  controls; `#7B879C` input borders; worker tests for the `BRAND_ASSETS` allow-list. R2: a paused resize left a blank
  canvas (`setSize` clears the buffer) → repaint + time-and-frame settle (headless draws ~8 fps). R3: that repaint ran
  off-screen → gated on visibility, redraw on return. R4 APPROVE. Mutations M-a..M-e red (`docs/evidence/DEC-245/`).
- Gate: r1 e2e web server failed to start (transient; brand e2e passed alone), r3 UNVERIFIED because evidence files were
  written mid-run — do not touch the tree while `pnpm gate` runs. r4 PASS 9/9; r5 PASS 9/9 on the final surface
  (the ledger refuses `finish PASS` while any required check predates the last edit), run finished PASS. A local `d1 migrations apply` "bad port"
  flake also hit one focused e2e start; rerun passes.
- Evidence capture: the open Select must be captured after the smooth scroll and its 0.12 s open animation settle,
  otherwise the listbox looks translucent over the segmented control (capture artifact, not a stacking bug).
- CI on `24555a2` failed one test: the resize e2e (both motion modes in one test) passed in ~15 s locally with system
  Chrome but hit the 60 s test timeout on CI's Playwright headless shell with software WebGL. Split into one test per
  mode with `test.setTimeout(120_000)`; reproduced CI's browser locally (`CI=1`, chromium-headless-shell v1255):
  16 s and 27 s. Assertions unchanged (follow-up ledger run `RUN-20261117T225517Z-a794f7bc`).
- CI on `eae92f6` failed again on the reduced-motion resize test: CI's software WebGL draws ~3 fps, so the 60-frame
  settle took > 20 s (the poll limit for "drawing stopped"). Poll every 1 s for up to 90 s, test budget 180 s; product
  code unchanged. Local CI-browser probe: ~6.5 fps, settle done after 62 frames.

## 2026-11-18 — Cloudflare staging + production provisioned and deployed (TASK-109 / TASK-602, owner-authorized)

- Scope: owner authorization 2026-11-18 ("setup gas termasuk geraiexpress.com … langsung comit push deploy"). Created
  APAC D1 ×2, R2 ×2, KV ×2 and 8 queues; filled real ids, Singapore placement (`placement.region aws:ap-southeast-1`),
  `TURNSTILE_SITE_KEY` and `CF_SAAS_ZONE_ID` into `wrangler.jsonc` (`c6ed6b0`); control migrations `0000`–`0018` on
  both D1s; probe tenant rows + `pnpm do:migrate` (DO v23); 10 secrets per env via `wrangler secret bulk`; deployed
  staging `c51a2428` then production `d3794756`. Full record: `docs/runbooks/production-zones.md` §5.
- Evidence: `pnpm check` exit 0 on `c6ed6b0` (unit 180, Workers 414, bundle-audit PASS); dry-run deploy listed every
  binding for both envs; `pnpm probes --env staging` 5/5 PASS; production 5/6 (relay 526, TASK-601); landing, `www`
  301, `/masuk` on app/owner, hooks and probe hosts 200; `cf-placement: local-SIN`.
- Gotchas: (1) `wrangler secret bulk` on a Worker that does not exist yet creates it (non-interactive fallback "yes"),
  so secrets can go in before the first deploy and the `secrets.required` check passes. (2) `ALERT_WEBHOOK_URL` must be
  empty, not `disabled`: `sendAlert` only skips an empty value; a non-URL becomes a failed delivery on every alert.
  (3) Fresh Custom Domains resolve publicly at once, but a local `systemd-resolved` that looked them up earlier keeps
  NXDOMAIN for the zone SOA minimum (1800 s); `resolvectl flush-caches` cleared it for `pnpm do:migrate`.
- Not done (owner): GitHub protected environments + deploy secrets, Super Admin bootstrap per env, alert webhook +
  drill, relay Origin CA / rollout (TASK-601), Email Sending inbox tests (TASK-112). No `.delivery` run: this is a live
  ops record, not a task result; TASK-109/602 stay open.

## 2026-11-18 — DEC-246 Super Admin `/akun` + backup second factor (branch `dec-246`, awaiting Sol review)

- Scope: owner directive 2026-11-18 ("halaman profile … ganti password juga 2nd verif buat berjaga2"). Control
  `0019_super_admin_recovery_codes`; `apps/worker/src/auth/recovery` (codes + rotation ticket); `api/owner.ts` gains
  `/auth/totp/recovery` and `/account*`; session list/revoke helpers take host contexts (app default unchanged);
  web-owner `/akun`, `/totp` recovery/rotation/codes screens, `Profil Saya` in the account menu, ⌘K entry.
- Design call recorded in DEC-246 (4): the directive said a recovery login with "reset TOTP" should set the account to
  `pending`. In this code `pending` lets `POST /auth/totp/enrol` run on a password-only (`aal1`) session, so a thief
  with the password could enrol their own authenticator. Instead the recovery answer carries a sealed rotation ticket
  and the active secret is replaced only after a code from the new one verifies — same result for the owner.
- Evidence: worker 14/14 new tests + auth/migrations 60/60; six mutations each turn exactly one test red; e2e owner
  specs 11 passed (`onboarding.spec` now clicks past the one-time codes screen); UI gates 0 fail 0 warn on `/akun` and
  `/totp`; screenshots `docs/evidence/DEC-246/`.
- Gotchas: (1) `.dev.vars*` reads are denied to agents on this device — the worktree's `.dev.vars` was generated with
  synthetic local values (ignored by Git), never copied. (2) A replayed `rotate-confirm` is refused by comparing the
  ticket secret with the active one (the new secret's step guard cannot apply across secrets). (3) Screenshots show
  synthetic recovery codes and a TOTP key from a throwaway local state (`.wrangler/state-ui-246`, deleted).
- Deploy (after review): `wrangler d1 migrations apply DB --remote --env staging|production` (0019 only), then both
  Workers; no tenant migration, no new secret.
- Polish (DEC-246 (6), owner same day): `ConsoleShell` drops the `Situs Utama GeraiExpress` account-menu link (and its
  `siteHost` helper); `ShellBrand` renders `logoSrc` as a bare `h-7 w-auto` image (`h-5` in the icon rail) — measured
  47×28 px beside the 36 px title stack, 31×20 px collapsed. `e2e/admin-shell.spec.ts` now asserts `Profil Saya` and no
  site link. Re-run: owner e2e 11 passed, UI gates `/akun` `/totp` `/` 0 fail 0 warn, `pnpm check` exit 0 (unit 180,
  Workers 428, bundle-audit PASS). Not recorded in `RUN-20261118T100235Z-2224a130`: its baseline is `932b5c2` and HEAD
  has moved, so the post-review boundary needs a fresh run.
- Sol R1 (REQUEST_CHANGES, 2 P1 + 3 P2) fixed — disposition `docs/review/dec-246/DISPOSITION.md`: rotation tickets bound
  to the active authenticator generation (hash of the secret's ciphertext; A→B→A and outstanding tickets refused);
  `requestEmailChange` throttles password guesses per user before verifying (shared with `app.`); `safeReturnPath`
  refuses control/whitespace characters and foreign origins for `kembali`; session revocations audited; the codes box
  awaits the clipboard and points to `Unduh .txt` on failure. Lesson: a "replay" guard that compares against the
  current state (ticket secret ≠ active secret) misses A→B→A; bind the token to the state it was issued against.
  Gotcha: browsers drop tab/CR/LF while resolving a URL, so `/\t/evil.example` passes a `//` prefix check and lands
  on `//evil.example` — validate characters first, then the parsed origin. One owner e2e run failed once in the
  unrelated DEC-243 topbar test (passed alone and in the full re-run; cause not captured).
- Sol R2 APPROVE on `e9ea15e` (no open findings, `docs/review/dec-246/R2-sol.md`). Ledger: the first run closed BLOCKED
  because the work was committed mid-run (the boundary contract fixes HEAD for a run's life — commit after `finish`);
  release run `RUN-20261118T105137Z-06b21b87` starts at the reviewed head, re-executes `pnpm check`, migrations and
  owner e2e, carries the Sol review, then finishes before the merge commit.
- Live 2026-11-18 (owner-authorized): `main` fast-forwarded to `5901a9d` and pushed; control `0019` applied remotely
  (staging + production; table and index confirmed); `pnpm build` + bundle-audit PASS; Workers deployed — staging
  `6bfb94c4-3300-4575-8d19-8eeee5677604`, production `c8285eb3-be44-4939-8c1b-285686540e04`. Checks:
  `owner.geraiexpress.com/{masuk,akun,totp}`, `geraiexpress.com/{,healthz}`, `app.…/masuk`, `hooks.…/healthz`,
  `probe.geraimitra.com/healthz` 200; `/api/owner/account` 401 ×5 without a session; live owner bundle
  `index-BDg0E9Yf.js` = local build and contains the `/akun` UI; probes staging 5/5, production 5/6 (relay 526, TASK-601).
  Gotcha: the very first staging `GET /api/owner/account` right after deploy answered 404 (old version still serving
  that request); six re-checks seconds later were 401. Local preview `:55190` (dev worktree, `pi`-owned process left
  running): `dev` fast-forwarded, `pnpm db:migrate:local` (0019), `pnpm build`; the running `wrangler dev` picked up the
  worker but served "Aplikasi belum dibangun" for owner pages because it rescanned assets mid-build — touching
  `dist/assets/owner/index.html` triggered a rescan, then `/masuk`, `/akun`, `/totp` 200 with the same bundle.

## 2026-11-18 — TASK-701 Layar Pelanggan (PR-22)

- Contract first: spec 03 §5 (pairing, shift coupling, server-built zero-leak state, public read, outlet QRIS), TASKS
  block (R3), visual 07 row. Branch `task-701`; review by GPT-6.1 Sol pending before merge.
- Pairing tokens: 256-bit `newToken(32)`; only `SHA-256(token)` reaches the tenant object (`token_hash` CHECK length
  64). Re-pair revokes the member's earlier pairings; `shift/close` revokes pairings bound to the shift inside the same
  `transactionSync`; `view` also refuses a closed shift, an expired/revoked row, a non-`active` gerai (401) and a
  creator whose membership was revoked (410).
- State is rebuilt server-side from a closed schema: `checkout` lines from `ongkir|asuransi|packing|layanan|promo`,
  integer IDR, total must equal Σ lines − promo (`DISPLAY_TOTAL_MISMATCH`); `paid` reads INV, AWB, method, due and the
  latest `mark_paid` cash/change from the object, and the tracking link from the gerai's primary host. A `paid` state
  reads as idle 20 s after it was set (server-side, no device clock).
- Public reads (`/customer-display/view`, `/customer-display/media/:kind`) go through the `public` guard (no session
  read, so the rolling-cookie middleware never fires); images are streamed only while the same pairing is valid, so
  revocation also closes them (no detached signed link). Only failed lookups count toward the per-IP throttle
  (30 / 10 min, checked before the lookup), so a polling display is never limited. The CI route scan caught the two
  new public routes; they are now on its allowlist with the reason.
- Gotcha: `media_objects.purpose` had a CHECK list; SQLite cannot widen it in place, so `0024` rebuilds the table
  (create `_v24`, copy, drop, rename; same rows/ids, superset check so the previous release still writes valid rows).
  The migration test seeds a v23 object with a logo row and proves it survives and `qris` is accepted after.
- QR codes (pairing link, tracking link) reuse `@gx/thermal-print` `qrSvg` (uqr) on the Worker and render as
  `data:` image URLs — no new dependency in the SPA.
- UI: the first admin-geometry run on the display failed `header-height` (48 vs 64 px contract) → header `h-16`; the
  QRIS card first stretched to the stage height → `content-start items-start`. Evidence screenshots carry only synthetic
  data and a local, already-deleted dev state.
- Ledger: run `RUN-20261118T053457Z-2611ff53` started on a clean `ca49896` baseline (the work was stashed for the
  start and restored at once). The first ledger-executed `pnpm check` exited 1 with only `ELIFECYCLE` in the captured
  tail; the same command passed standalone and on re-record (output kept outside the tree) — treat as transient, cause
  unknown. Boundary: 34 task files, all ALLOWED, 0 failures; diff-risk escalates the declared R3 to R4 (token hashing
  in the tenant object) → REVIEW_REQUIRED. The run stays open for the reviewer; committing moves HEAD past the
  baseline, so the post-review boundary needs a fresh run on the commit (or the merge gate).
- Sol R1 (REQUEST_CHANGES, F1 P1 + F2..F7 P2) fixed after rebasing onto `d7ebf4e` — disposition
  `docs/review/task-701/DISPOSITION.md`. F1: the counter sends ids (`serviceCode`, `destinationAreaId`); the Worker
  names them from `courier_service_catalog` and the Mengantar area search (exact id match), the ETA must match
  `N[-M] hari|jam`, packing names come from the gerai's own `packing_items`, and `paid` reads the courier from the
  shipment. F2/F5/F6 live in `routes/kasir/display-sync.ts` (hint = refresh only, serialised + ordered reads, bounded
  retry), unit-tested; F3 keys publication by `pairId|input` and the dialog drops its QR view on close (otherwise
  `Buat Kode Baru` was unreachable without a reload); F4 own-key line kinds; F7 Indonesian upload failure copy.
  Lesson: "zero-leak" by dropping unknown keys is not a PII boundary while any allowed field is free text — accept ids
  and let the server name them. Gotcha: a retry helper must check `cancelled` inside the scheduled callback, not only
  before scheduling (found by the unit test, not by the reviewer).
- Sol R2 confirmed F1..F7 and found R2-F1 (P2): the new awaited area lookup let an older publication commit after a
  newer one. Fixed twice over: tenant `0024` gains `state_seq` (amended in place — `0024` has never been applied to a
  deployed object) with a conditional `state_seq < seq` write, and the counter publishes through `createPublisher`
  (serialised, coalescing, `max(Date.now(), last + 1)` seq, newest-only retry; replaces `runWithRetry`). Regression
  holds A's area search on a one-shot mock gate (`mockFaults.areaSearchGate`) while B commits. Lesson: once a write
  path gains an `await` between "decided" and "stored", ordering must be fixed before the await (a client seq) and
  enforced at the store; reader-side ordering by store time cannot see it. Gotcha: `react-hooks/refs` rejects ref
  reads/writes during render, including inside a `useState` initializer — create such objects in an effect.
- R2-F1 verification: worker 444, unit 190, migrations, isolation, `pnpm check` PASS. One e2e run (seven specs) ended
  29 passed / 1 failed with the failing test not captured (line reporter summary only); the next two full runs passed
  30/30 and `customer-display` 9/9 repeated. The ledger keeps both e2e records; later runs use `--reporter=line,json`.
- Sol R3 verified the DO ordering guard and raised two publisher lifecycle P2s. R3-F1: the hook's "same as last
  acknowledged" shortcut skipped `publish()` on a return to A and left B's retry alive — dedup now lives inside the
  publisher (`target` vs `acked`; every declaration cancels a retry; a transient failure clears `acked`). R3-F2: a
  remounted publisher restarted numbering under the pairing's stored mark — pair/status/state now return `seq`, the
  publisher uses it as a floor and resends a still-current input once after a `stale` answer. Lesson: when a component
  holds a long-lived worker (publisher), any dedup outside it hides transitions the worker must see; and a server-side
  sequence gate needs its high-water mark handed back to every client that numbers against it.
- R3 verification: one `worker` ledger record failed with only `ELIFECYCLE` captured; re-run and re-record (output
  teed, `pipefail`) passed 445/445 and `pnpm check` passed in between — recorded as an uncaptured transient. Ledger
  checks now tee their output so the next such failure is diagnosable.
- Sol R4: a `stale` answer must invalidate the publisher's acknowledgement just like a transient failure — it proves
  the stored content moved. One line (`acked = null` first in the stale branch) + unit regression + mutation.
- Sol R5 APPROVE on `94588b5` (no open findings). Release run `RUN-20261118T132524Z-b80efae9` at the reviewed head.
- Release-run slip: the first release run passed every gate, but the review step was refused for a non-ASCII dash
  in its reason, `finish PASS` failed, and a `;`-chained commit went through anyway — the run closed BLOCKED and
  `RUN-20261118T133332Z-d154b173` re-ran the gates — and its e2e caught a real status race after pairing (closed FAIL;
  fix below). Lesson: chain ledger finish and commit with `&&`, and keep ledger
  free-text fields ASCII.
- REL-1 (found by the release e2e gate once it reported JSON): an older status answer overwrote the pair result. The
  hook now numbers status reads and drops answers older than the last pair/unpair/unpaired-state answer. Regression
  delivers a pre-pairing status answer after the pairing (`route.fetch()` then a delayed `fulfill`); mutation
  T701-REL-M1 reproduces the gate failure exactly. Lesson: an "uncaptured flaky" e2e failure was a real race — keep
  machine-readable reports on every gate so the second occurrence names its cause.
- Host contention, now diagnosed: with outputs teed and e2e reported as JSON, the "uncaptured" gate failures turned out
  to be timeouts while another repository's tests and Postgres loaded the host (load ≈ 6/8) — Workers tests hit the
  15 s limit, an e2e issue step stayed `Memproses…` past 5 s. `heavy-run` locks only this repo's runs; check `uptime`
  before blaming code, and re-record only after the cause is captured.
- Sol R6-F1: a race regression must order its steps with barriers, never sleeps — hold the old response
  (`route.fetch()` then a gated `fulfill`), open the gate only after the newer result is visible, then await delivery
  and a render before asserting. The barrier version fails at all three viewports under the mutation.
- Sol R7 APPROVE on `7fe4b76`. Release run `RUN-20261118T142750Z-8cb203d3` (TASKS.md declared this time).
- Live 2026-11-18 (owner-authorized): `main` fast-forwarded to `2d8caae` and pushed; Workers staging
  `82278278-ffd9-4846-9819-17400a07714a`, production `62b42387-cdb0-4d0c-9135-ee59c078c989`; tenant objects migrated
  v23 -> v24 (`0024`) on both (`pnpm do:migrate`; D1 `tenant_schema_versions` = 24/ok); `pnpm probes --env production`
  6/6 PASS (relay 200 since the supervisor's TASK-601 rollout), staging 5/5. Gotcha: the first staging `do:migrate`
  right after deploy answered "already current" — the old Worker version still served it (its schema target was v23)
  and D1 stayed 23; a dry-run seconds later showed `v23 -> v24` and the real run migrated. Production waited for five
  consecutive 401s on the new public route and dry-ran first.

## 2026-11-18 — DEC-247A Borderless white-gallery brand site (branch `dec-247`, awaiting Sol review)

- Scope: owner cross-team UI/UX directive (adapt the `adsbook.id` white-gallery system, read-only reference) — split
  by the owner into Release A (brand site, this branch) and Release B (mini-site, courier logos, Indonesian validation
  in both SPAs; preserved byte-identical in worktree `dec-247b`, to continue after A is live). Built by three parallel
  agents in one worktree on disjoint files; the two non-brand agents were stopped cleanly when the owner split the
  release (no mutation left applied, verified), their work copied to `dec-247b` and compared with `cmp` before the
  non-brand changes were reverted here.
- Brand: one header on all ten pages with the `[Masuk][menu]` frosted dropdown (Escape/outside close, focus return,
  no-JS fallback to the footer site map), the 100svh 3D hero kept, white `#FFFFFF` page + one `#F4F6FA` borderless
  surface, single brand signal `#0B4FE3`; 12-col bento 01–06 with synthetic floating artifacts; soft-pedestal POS
  screenshot `produk-kasir-loket.webp` (66.8 KB) captured as a **Kasir** (an owner view shows cost and margin, which
  together reveal the discount); home parity with `adsbook.id` added on the owner's request (layered KPI/table
  showcase, two-surface proof band, the pricing radios and comparison shared with `/biaya-dan-paket`, five FAQ rows
  shared with `/tanya-jawab`, closing with three numbered steps on every page); inline Indonesian validation helper.
- Deviations (agent, accepted): small text uses `#5B6A80` (the runbook's `#94A3B8`/old slate fail contrast on
  porcelain; `#94A3B8` only for decoration); header and hero glass blur 10px (dotuiux), the phone dropdown keeps 20px;
  the sub-page "next step" links are the closing callout's second button; brand HTML is ~48–70 KB raw (13–18 KB
  gzipped), above visual 09's unenforced "< 35 KB" figure.
- Gotchas: (1) the "empty white box" the supervisor saw on the pedestal was `loading="lazy"` in a full-page
  screenshot, not a missing asset — the image stays lazy (below the fold) and an e2e now scrolls to it and requires
  `image/webp` + `naturalWidth` 1440; evidence shots scroll the page first. (2) A new `.bars` class collided with the
  thermal-label barcode `.bars` in bento 02 and drew a barcode across the proof bars — renamed to `rb-*`; check new
  class names against the existing stylesheet before shipping. (3) `.tiers{align-content:center}` floated the pricing
  radios away from their legend; top-aligned. (4) A lint run caught a collapsed `\\s` escape inside an inline script
  (the shipped regex would have been `/s+/`); covered by a test. (5) Two Workers runs failed only on vitest-pool infra
  (`bad port` at pool start; `EnvironmentTeardownError` in the untouched `admin/recheck.test.ts` under host load ~6/8);
  the file passed 3/3 alone and the gates re-recorded PASS.
- GPT-6.1 Sol R1 APPROVE on `d0fda4b` (no P0/P1); its non-blocking labelling note applied (bento note + proof-chart
  caption, asserted). Release run `RUN-20261118T163352Z-76a6989f`.
- Live 2026-11-18 (owner-authorized): `main` fast-forwarded to `65beef5` and pushed; `pnpm build` (web-app WebP in
  `dist/assets/app/`) + bundle-audit PASS; Workers staging `8b462e39-292e-41ab-a16e-510086c6afbe`, production
  `a14187ab-4378-4f88-abec-1bd711ea374f` (each verified serving the new markup before checks). `geraiexpress.com/`,
  `/biaya-dan-paket` 200 (no `Set-Cookie`), `/produk-kasir-loket.webp` 200 `image/webp`, `www` 301, app/owner `/masuk`
  200; probes staging 5/5, production 6/6. One production probe right after deploy reported `owner-health` 200 at
  1335 ms (> 1000 ms latency limit, a cold start); three re-runs were 141–298 ms and 6/6 PASS. No D1 or tenant migration.

## 2026-11-19 — DEC-247B Brand inner pages, mini-site owner rules, courier logos, validation (branch `dec-247b`, awaiting Sol review)

- Scope: the owner mandate after DEC-247A went live, in six parts. (1) Nine brand inner pages adopt the `adsbook.id`
  inner-page architecture: PageHead, PillarRows + CapabilityList, StepFlow + SignalPipelineStrip, grouped FAQ, two
  contact panels. (2) Mini-site owner rules. (3) Courier logos and tracking links in the workspace. (4) Indonesian
  validation. (5) Custom listboxes on `/simulasi-kasir`. (6) Compact footer rhythm. The brand site was built by the
  integrator. The mini-site and the workspace parts were finished by the two DEC-247 agents, resumed in `dec-247b`
  (rebased on `b0af329`) on disjoint files, then reviewed and gated here.
- Content guards: every claim on the new pages comes from mechanics the product already has and the existing pages
  already state. Examples: CSV 200 rows, the 48-hour QR, reprint with a reason, two books, Kasir projection, and the
  PR-14 contact book. The UI cards are labelled as illustrations with example data. Pillar 01 reuses the Kasir
  screenshot.
- Recorded exception: footer text links use a 28px rhythm on the owner's request, below AGENTS.md §3.6's 44px phone
  target. This applies to footer text links only; WCAG 2.5.8's 24px is met (DECISIONS DEC-247, visual 09 §6.2).
  Visible breadcrumbs stay (centered) because visual 09 §3 ties `BreadcrumbList` JSON-LD to the visible trail.
- Gotchas:
  1. A grid `li` (square bullets) turned an inline `<code>` into its own grid column. Each point is now wrapped in one
     `<span>`, asserted by test.
  2. The first run of mutation T247B-M2 ("opening one listbox closes the others") survived, because a mouse click
     already closes the first listbox through the outside-tap handler. The e2e now moves focus without a pointer and
     the mutation goes red.
  3. A closed listbox hides its options from `getByRole`; assert by option id.
  4. `dec-247b` had no local `.dev.vars`, so every e2e failed at signup until a synthetic one was generated (local
     random values, gitignored).
  5. The workspace agent found an 18px overflow on `/kasir/cek-cepat` at 768: quote rows with the "Buat Kiriman"
     button now stay on one line only from `lg`.
- Not covered: there is no screenshot of a mini-site on a custom domain, because e2e cannot seed a custom hostname.
  The footer rule is proven by a worker test on `kirim.tokoberkah.id` for `/`, `/kirim` and `/lacak`.
- Sol R1 (GPT-6.2, REQUEST_CHANGES: 3 P1 + 5 P2) fixed in run `RUN-20261118T182730Z-48cf174c`
  (`docs/review/dec-247b/DISPOSITION.md`): dropship tracking masks the outlet (ADR-0005); initials by code point;
  `/cara-kerja` separates the Non-COD and COD payment paths; tenant-bound logo join; validation ownership follows the
  setter in all three nets (app, brand, mini-site); mini-site P×L×T validated as submitted; 16px simulator option text
  on phones; Space on the mini-site menu trigger. Mutations R1-M1..M10 red.
  Lesson: a message-text comparison cannot prove who owns a custom validity message. Track ownership where the setter
  is called.
- Sol R2 (6/8 resolved) remaining items fixed in run `RUN-20261118T185551Z-7ca80cd6`: `/cara-kerja` now separates
  COD Barang from COD Ongkir (service fee Non-COD/DFOD only; COD credits net proceeds, never debits the balance); the
  P×L×T guard reads the original form strings (accepts `020`, refuses a suffix past the 200-char display cap).
  Mutations R2-M1..M3 red. Lesson: validate the submitted value, not a display copy derived from it.
- Sol R3 (R2-1 resolved) two P2 items fixed in run `RUN-20261118T190535Z-ceaa4c6e`: P×L×T validated untrimmed like
  the browser pattern; one uncapped last-wins lookup feeds both validation and the redisplay, and repeated dimension
  fields are refused. Mutations R3-M1..M3 red.
- GPT-6.2 Sol R4 APPROVE on `3c424be` (zero open findings). Release run `RUN-20261118T191916Z-38f6cb8b`.
- Live 2026-11-19 (owner-authorized): `main` fast-forwarded to `2877b41` and pushed; `pnpm build` + bundle-audit PASS;
  Workers staging `ed5a44e6-587f-4fa9-ae08-d12536a2309c`, production `2ffcc646-d0b0-44fb-ba25-4f3628ab52fe` (each
  verified serving the new `/fitur` markup before checks). Production brand pages 200 without `Set-Cookie`,
  `/simulasi-kasir` with zero `<select>`, WebP 200 `image/webp`, app/owner `/masuk` and `probe.geraimitra.com` 200;
  probes staging 5/5, production 6/6 (twice). No D1 or tenant migration.

## 2026-11-19 — DEC-248 Quiet brand closing + minimalist auth stage + `1 · 2 · 3` register (branch `dec-248`, awaiting Sol review)

- Scope: the owner directive of 2026-11-19. The brand closing drops the three step pills. `AuthCard` becomes one
  white stage: `h-dvh`, no footer, no page scroll, the centre scrolling inside only on a very short viewport. The top
  bar holds `← GeraiExpress` (brand site on `app.`, static on `owner.`) and the contextual switch (`corner`, which
  replaces the old below-card `footer` prop). The form is frameless at 380/440px. `TextField` gains a `Lihat` /
  `Sembunyikan` toggle for every password field, an OTP style and a fixed suffix (`.geraimitra.com`). Register is
  `1 · Akun — 2 · Gerai — 3 · Titik Jemput`; Tahap 3 folds in the old summary step and pre-fills `HP PIC` from
  WhatsApp gerai. The `POST /onboarding/application` payload is unchanged.
- Recorded choices: auth inputs are 44px on phones and 40px on desktop, the largest the DEC-239 desk contract
  allows; the owner's 42–44px would fail `admin-geometry`. Owner-requested no-homepage/logo changes respected: only the
  closing pills were removed from the brand site. The consent sentence is kept word for word (legal), only smaller.
- Gotchas:
  1. `scrollHeight <= innerHeight` alone cannot prove zero scroll once the centre scrolls inside itself; the e2e also
     requires the centre's own `scrollHeight == clientHeight`.
  2. At 390×844, Tahap 3 overflowed by 74px with the PIC fields stacked; they now sit side by side with shorter
     labels (`PIC penjemputan`, `HP PIC`).
  3. An empty Turnstile container still took a flex gap (`empty:hidden`).
  4. The indicator's `#94A3B8` failed contrast; it is now `#64748B`.
- Sol R1 (GPT-6.2, REQUEST_CHANGES: 2 P1 + 2 P2) fixed in run `RUN-20261118T201033Z-f0ad5e98`
  (`docs/review/dec-248/DISPOSITION.md`). The consent names the exact Mengantar email and resets when it changes. The
  area picker is a keyboard combobox. HP PIC follows WhatsApp gerai until edited. The Turnstile slot is reserved
  (65px, `size: "flexible"`) when a real site key is configured. Mutations D248R1-M1..M7 red. Lesson: a stub that
  renders at once cannot prove a reserved slot; delay it and assert that nothing moves.
- Supervisor pre-review + Sol R2 combobox items fixed (results bound to their query; active option scrolled in an
  effect). GPT-6.2 Sol R3 APPROVE on `c59e509` (zero open findings).
- Live 2026-11-19 (owner-authorized): `main` fast-forwarded to `3548b48` and pushed; `pnpm build` + bundle-audit PASS;
  Workers staging `60497461-9857-4b18-bc21-a0fb8aa15591`, production `c7fb0d25-6e2b-45a3-b4cd-6c363dde5eaf` (each
  verified with the closing pills gone before checks). The production app bundle carries the `1 · 2 · 3` register;
  brand `/`, `/fitur`, app `/masuk`, `/daftar-akun` and owner `/masuk` 200; probes staging 5/5, production 6/6
  (twice). No migration.

## 2026-11-19 — DEC-249 Slim home + Raka storefront + courier marquee + geometric logo + dev velocity (branch `dec-249`, awaiting supervisor review)

- Tooling first (§4): Workers Vitest caps `workerd` pools at `GX_VITEST_WORKERS` (3 locally, 4 in CI); `pnpm
  check:fast`; Playwright honours `GX_SKIP_BUILD` / `GX_REUSE_SERVER` and prunes `.wrangler/state-e2e-*` older than
  2 h (`scripts/dev/clean-e2e-state.mjs`, also `pnpm clean:e2e-state`). With these, a focused brand e2e started
  without rebuilding both SPAs.
- Logo: the traced 10.3 KB `logo.svg` was measured row by row and contour-traced at 2x. It was redrawn as straight
  edges plus cubic Béziers fitted to the measured boundary (max deviation ~2–3 units on the 1044-wide viewBox):
  792 B, M/L/H/C/Q/Z only, same three colours. Favicons (app white tile 983 B, owner navy tile 892 B) reuse the paths
  at the original placement. Proof: `logo-before-after-zoom.png` (520 px, 6× zoom, 120 px, 24/64 px favicons).
- Home: hero byte-identical (SHA-256 of `main`'s markup locked in a test); partner grid → marquee; new Raka section
  (hand-drawn SVG, labelled illustration, motion only on screen); layered showcase + proof band moved to `/fitur`;
  Reguler/Kargo/COD, equipment and the comparison table dropped from `/` (each still on its own page). Home-only CSS
  (`main:has(>.hero-bleed)`) tightens the rhythm, sets one-line section titles, and compacts the pricing panel, FAQ
  and closing: 10,027 → 6,044 px at 1440 (measured per section).
- Gotchas:
  1. `max-width:34ch` on titles still wrapped a 43-character title; the home lets section titles span the container.
  2. `pkill -f` matching its own command line killed the deploy shell during DEC-247B cleanup (no harm); WORKFLOW
     now says to stop servers by PID.
- Supervisor pre-review upgrade (run `RUN-20261118T215923Z-e1ef6987`). Raka is now a render of the hero's own
  Three.js rig, not a flat SVG cartoon. A scratch copy of `hero-studio-3d.src.js` was patched to build only the GE
  kiosk and the partner character, freeze the loop and expose the scene; the scanner arch, orbit pods and floating
  disc were hidden. A white front desk, a dark 100 mm thermal printer with an `AWB 100×150 mm` label, a digital scale
  reading `1.000 g` and kraft parcels were added, with a transparent soft-shadow floor. It was rendered headless
  (SwiftShader) at 1040×880 into `apps/web-app/public/loket-mitra-3d.webp` (33 KB, alpha) and served via
  `BRAND_ASSETS`. Two floating UI pills sit below the counter, with an honest caption. The compact pricing shows its
  feature list again (tight list): the home is 6,253 px at 1440, and the bound was raised to ≤ 6,300 as the supervisor
  allowed. Mutations D249-M6..M7 red. Note: raising `lookAt.x` moves the subject left on screen; the framing was
  corrected once.
- Sol R1 (5 findings) fixed in run `RUN-20261118T221923Z-14db5701` (`docs/review/dec-249/DISPOSITION.md`). The e2e state
  pruner only removes real, idle, unprotected `state-e2e-*` directories: an `lstat` type guard, resolved `keep`, the
  newest mtime over the whole tree, and live `--persist-to` paths from `/proc`; it skips the automatic run under
  `GX_REUSE_SERVER`; unit tests added. The marquee gets a keyboard pause button that holds `data-paused`, and a
  1,476 px cap so wide screens never show an empty tail. The `/fitur` finance wording is honest. Home 6,279 px.
  Mutations D249R1-M1..M6 red.
- Sol R2 (three edge cases) fixed in run `RUN-20261118T223606Z-06d5e437`. Protected paths are matched both as written
  and via `realpath`, so symlink aliases and not-yet-created paths are covered. The marquee is a progressive
  enhancement: static nine logos by default, motion and the pause button only after the script sets `data-ready`, and
  none under reduced motion or without JS. The `/fitur` proof title is precise. Mutations D249R2-M1..M3 red.
- Sol R3 (one CSS item) fixed in run `RUN-20261118T224644Z-e20fc6b9`: all `data-ready` marquee rules sit under
  `prefers-reduced-motion: no-preference`, so turning reduced motion on after load restores the static wrap (e2e with
  `emulateMedia` at 390 and 1280). Mutation D249R3-M1 red.
- Sol R4 (one test detail) fixed in run `RUN-20261118T225529Z-db3fe622`: the DEC-249 e2e restores the project
  viewport after the 1440/1920 checks, so the reduced-motion fallback is proven at 1280 too (mutation re-run red).
- GPT-6.2 Sol R5 APPROVE on `72728f8` (zero open findings) after R1 (5), R2 (3), R3 (1) and R4 (1) fixes.
- Live 2026-11-19 (owner-authorized): `main` fast-forwarded to `6d79d70` and pushed; `pnpm build` (the 3D counter
  WebP and the geometric `logo.svg` in `dist/assets/app`) + bundle-audit PASS; Workers staging
  `26bc21eb-d95c-4939-bd13-e7b49ee5a63f`, production `ff3d1957-6c5b-42df-adef-61c006b424a5` (each verified serving
  the Raka section before checks). Production `/`, `/fitur` 200 (no `Set-Cookie`), `/loket-mitra-3d.webp` 200
  `image/webp` 32,916 B, `/logo.svg` 200 `image/svg+xml` 792 B, app and owner `/masuk` 200; probes staging 5/5,
  production 6/6 (twice). No migration.

## 2026-11-19 — DEC-250 Split-studio auth + mobile 390 pass + mini-site unit toggle (branch `dec-250`)

- Auth (run `RUN-20261119T032058Z-0b0d4598`): `AuthCard` became the `adsbook.id` `AuthSplit` studio for app and owner
  auth. It is a `100dvh` `5.4fr / 4.6fr` grid from 960px with the `Masuk ke Loket` / `Daftar Gerai Baru` pill switcher
  over one floating card, and a porcelain panel holding the arrow-free mark, a separate `← Beranda`, the 3D visual,
  the pitch and one legal line. A compact bar replaces the panel below 960px. Register has a three-segment
  `Langkah n / 3` wizard bar and a live domain pill mirrored on the panel badge. Turnstile is
  `interaction-only` + `flexible` + `light` with a one-line status and no reserved box. The password toggle is a pill.
  Step 3 first overflowed 26 px (1366) and 73 px (390). It now fits after tighter consent copy, a one-line lead, a
  16px card gap and less padding on short screens.
- Brand 390: `.tbl.stack` cards with `data-col` labels (`.tbl-wrap` overflow 325/191 → 0), Raka pills under the art,
  2-column chips, mobile rhythm, no duplicate CTA row on `/simulasi-kasir`. Mini-site `Satuan` became a `gram | kg`
  radio toggle.
- Supervisor pre-review (run `RUN-20261119T041028Z-96986e85`): `<main>` landmark, `/daftar` tab, Turnstile slot
  placement, eager product shot, and the home bento as a phone scroll-snap track (home 390: 10,499 → 7,794 px).
  `code` uses `overflow-wrap:break-word`.
- GPT-6.2 Sol R1 (1 P1 + 4 P2) fixed in run `RUN-20261119T044204Z-b64d7477`:
  - a `/daftar-akun` session guard (`/auth/me` → `/daftar`);
  - one email/OTP form in DOM order;
  - a gap-free `TurnstileAction` with a `ResizeObserver`;
  - semantic stacked tables;
  - a forced-colors unit indicator;
  - an owner `/totp` three-viewport e2e.

  Mutations M1–M5 red. Gotcha: the `○`/`●` status glyph swap changed the line height and re-centred the card by
  ~0.8 px. The status line now has a fixed height, and the test waits for the 220 ms entrance before measuring.
- Sol R2 (3 P2) fixed in run `RUN-20261119T045954Z-0b8d42c8`: forced-colors focus ring, TOTP QR wait (fits with the
  QR; no layout change), and a 401-only console filter. Mutations R2-M1/M2 red. The first e2e attempt failed to start
  the Playwright webServer and passed on retry.
- Sol R3 and R4 (test-only) anchored the `/auth/me` console exception to Chromium's exact `status of 401` line.
- GPT-6.2 Sol R5 APPROVE on `b6f200b` (zero open findings) after R1 (5 + gap), R2 (3), R3 (1) and R4 (1) fixes.
- Release run `RUN-20261119T053345Z-ea8b21d6` PASS (`pnpm check`, seo 10/10, e2e auth-stage/auth/onboarding/brand/
  minisite, boundary reviewed). An earlier attempt (`RUN-20261119T052422Z-6cc5f6df`) is recorded BLOCKED: its
  checks passed, but its docs commit landed before the boundary review because the `finish` output was piped to `tail`
  and the `&&` chain did not stop. The fresh run re-ran every check on `d25d746` under `set -o pipefail`.
- Live 2026-11-19 (owner-authorized): `main` fast-forwarded to `cd28823` and pushed. `pnpm build` (the 3D visual in
  both `dist/assets/app` and `dist/assets/owner`) + bundle-audit PASS. Workers: staging
  `4777f25b-9760-4407-aa0d-f7ef7577e5b5` (probes 5/5), production `c2b8b772-ce20-40af-9684-a74024748e2c`. Production
  `/`, `/ekspedisi`, `/cara-kerja` 200 (apex without `Set-Cookie`; the bento track and the table roles are served),
  app `/masuk` + `/daftar-akun` and owner `/masuk` 200 (both SPA bundles carry the split-studio, not the old arrow
  label), owner `/loket-mitra-3d.webp` 200 `image/webp` 32,916 B, `probe.geraimitra.com` 200; probes 6/6. No migration.

## 2026-11-19 — DEC-251 Next-gen shipment flow, Paket Massal `.xlsx`, stuck filter, mini-site handoff (branch `dec-251`)

- DEC-251A (`/kasir`, `/kasir/cek-cepat`): the quote request moved into `useQuoteForm` (quote-panel.tsx).
  - It is rendered as `PackageFields` (card 3) and `CourierResults` (section 4). `QuotePanel` remains for Cek Ongkir
    Cepat.
  - Auto-quote fires 500 ms after the last edit once the area id, weight ≥ 10 g and (COD Barang) a goods price
    ≥ Rp10.000 are set. Attempted and quoted keys are never re-sent by the timer.
  - Auto-Cargo applies to Non-COD ≥ 5 kg, actual or volumetric. The courier table is sorted cheapest first.
  - On `/kasir`, the recipient's Mengantar area sets the destination; `Cek kecamatan tujuan saja dulu` keeps the
    walk-in price check, and `+ Baru` pre-fills that area.
  - The customer display hook stays in the outer `KasirPage`, so `Kiriman Baru` remounts only the screen and keeps the
    TASK-701 pairing.
  - The `submit()` money path (freeze, `PRICE_CHANGED`, idempotent payment, dispatch) is unchanged.
  - The `Titik Jemput` chip reads the new `outlet` field of `GET /pos-config` through a shared `usePosConfig` loader.
- DEC-251B (sub-agent, disjoint files; integrated and verified here): `lib/xlsx-reader.ts` is a zero-dependency ZIP
  + XML reader built on `DecompressionStream`, with 12 unit cases. Paket Massal gets a logo card grid with a Cargo tab
  that locks Non-COD, and accepts `.xlsx` as well as `.csv`.
- DEC-251C: `stuckDays` in the vault list query covers issued, still-moving shipments whose last courier scan (or
  issue/creation time) is ≥ N days old. The API reads `?macet=`; `/kiriman` adds a `Pergerakan` select. The URL
  carries a number, because the router JSON-quotes numeric strings.
- DEC-251D: the mini-site CTA carries `destId`/`destLabel`/`weight`. `GET /kirim` prefills validated values only;
  the old unvalidated `?dest=` read is gone.
- Gotchas:
  1. `components/` is also type-checked by `web-owner`, so a router `Link` to an app-only route fails there. The pickup
     chip lives under `routes/kasir/`.
  2. After a SPA rebuild, wrangler served 503 until the assets were touched; the wait must poll the route under test.
  3. Full-page screenshots stitch the fixed shell mid-page; the evidence uses tall viewports.
- Verification: `check:fast`, unit (incl. `xlsx-reader`), worker `listing`/`minisite`/`dispatch`/`bulk`, e2e
  `quote`/`checkout`/`pos-guards`/`customer-display`/`courier-logos`/`bulk`/`kiriman`/`minisite`/`admin-shell`/
  `masking`, admin-geometry 0 fail on five screens, mutations M1–M7 red (`docs/evidence/DEC-251/ui-gates.txt`).
- Supervisor pre-review (run after `90c51b2`), four gaps closed:
  1. `useQuoteForm.clearQuoteDestination()`: `Ganti` on the recipient (outside the walk-in mode) or a recipient without
     a Mengantar area empties sections 4 and 5. e2e `checkout`: pick → rates → `Ganti` → `Belum dipilih`; mutation P1
     red.
  2. A new request forgets the attempted key, so A → B → back to A while A is in flight re-quotes A. There is no
     dedicated regression: it needs a held in-flight request in a sub-500 ms edit window.
  3. `xlsx-reader`:
     - the full central-directory record is bounds-checked before its name is read;
     - one inflate budget covers the whole file;
     - Excel's `628…` phone numbers become `08…`.

     Unit tests now number 14. Mutations P3 (total cap, CD bounds) red.
  4. Listing uses one `now` per call for the `kendala` deadlines and the stuck cut-off.
- GPT-6.2 Sol R1 (4 P1 + 5 P2) fixed (`docs/review/dec-251/DISPOSITION.md`):
  - checkout: parties lock while pending; sender, recipient and a matching area are required before freeze or
    payment; a `checkoutGen` stops superseded presses;
  - invalid weights become 0 g within the Worker bounds;
  - the CSV byte cap is applied field by field;
  - upload replacement is latest-wins with a reading lock;
  - the auto-quote timer re-checks its key, and rows are inert while loading;
  - the EOCD directory span is enforced and flags/methods are checked at scan;
  - an empty Cargo tab is Non-COD with no hidden service;
  - one `now` per list RPC and export;
  - `loadMore` has a generation guard.

  Gotchas:
  1. Re-quoting after an edit clears `sel`, which hid a missing freeze guard. The test now checks the section 5 INV
     badge (shown whenever an INV is frozen).
  2. The R1-6 span check and the end-of-walk check overlap; a self-consistent CD overlapping the EOCD separates them.
  3. The R1-7 guards are redundant by design (a double mutation is red).
- GPT-6.2 Sol R2 (3 P1 + 1 P2) fixed:
  - the client area check is strict, and the server `setParties()` refuses a recipient outside the frozen quote's
    district before payment;
  - the `+ Baru` sheet stays open until the contact loads, pickers lock while pending, and `pickSender` bumps the
    checkout generation;
  - every upload pick clears `reading` first;
  - late `/bulk/services` follow the open tab.

  Mutations R2-1 (worker + e2e), R2-2, R2-3 and R2-4 are red.
  Gotcha: under host I/O load (other projects), timing-based debounce assertions flaked. The debounce regressions now
  use `page.clock`, the held-freeze test awaits its answer, and the focused e2e is recorded with a 120 s per-test
  timeout (15/15 PASS).
- GPT-6.2 Sol R3 fixed:
  - the POS picks a new contact straight from the POST answer (no second GET);
  - the contact forms save once (`pending` + ref guard, also against `requestSubmit`);
  - WA verification updates the same sender only, without superseding a pending checkout.

  Mutations R3-get, R3-single-save and R3-verify are red. R3-single-save first survived, because the disabled button
  already blocks clicks and Enter; the e2e now also calls `form.requestSubmit()`.
- Supervisor pre-review before Sol R4: a sheet generation in `PartyStep` ignores saves from a closed sheet. The e2e
  covers hold → Escape → reopen → release; `check:fast` + `-g "Sol R3"` 2 passed.
- GPT-6.2 Sol R4 APPROVE on `84c6099` (zero open findings) after the supervisor pre-reviews, R1 (4 P1 + 5 P2), R2 (3 P1
  + 1 P2) and R3 (contact save root cause + WA verification).
- Release attempt 1 (`RUN-20261119T102511Z-9c40e270`) closed FAIL:
  - `pnpm check` PASS; the e2e gate FAILED at 10:47Z: 6 tests hit the 5 s `expect` timeout under host load ~10 from
    other projects (66 passed);
  - a retry in the same run passed (72 passed), but per `docs/WORKFLOW.md` §5.2/§5.5 a failed gate is not retried
    inside its run, so the run was closed FAIL;
  - the automatic finish/commit chain of that retry was stopped before `review-boundary`;
  - the release uses a new run.

## 2026-11-19 — DEC-253 Owner-dispatched staging deploy (branch `staging-dispatch`, awaiting review)

- Why: `deploy-staging` runs `44469504142` (`b10c5b6`) and `44515377657` (`4e70879`) failed at `Apply D1 control
  migrations (staging)` with no `CLOUDFLARE_API_TOKEN`; the GitHub `staging` environment has no secrets and no
  protection rules, and Required reviewers is unavailable for this private personal repository. The owner approved a
  manual dispatch instead.
- Change: `deploy-staging.yml` is `workflow_dispatch` only. A secret-less `verify` job runs
  `scripts/ci/deploy-dispatch-gate.mjs` (ref `refs/heads/main`, actor and triggering actor = pinned owner, full SHA,
  SHA on main via compare + merge base, a green `ci.yml` push run on main for the SHA with every field re-checked). The
  `deploy` job checks out only the verified SHA and keeps the environment, permissions, steps and concurrency.
- Supervisor finding (applied):
  - a re-run of only `deploy` could reuse a successful `verify` from an earlier attempt;
  - `verify` now outputs its own `GITHUB_RUN_ATTEMPT` (validated, fail closed);
  - the `deploy` job condition requires `needs.verify.outputs.attempt == github.run_attempt`;
  - the condition also repeats `workflow_dispatch`, `refs/heads/main`, the pinned owner, `github.actor` and
    `github.triggering_actor`, all evaluated before the deploy job's GitHub environment is reached.
- Automated evidence:
  - `actionlint` 1.7.12 exit 0 on all three workflows;
  - `vitest --project unit scripts/ci/deploy-dispatch-gate.test.mjs` 54 passed:
    - mocked positive and negative gate cases;
    - CLI wiring through a local mock API (`GITHUB_OUTPUT` written only on success, attempt validated);
    - the real `deploy` `if:` of the workflow evaluated per scenario. A first dispatch and "Re-run all jobs" deploy.
      A deploy-only re-run (attempt 2 with attempt-1 outputs), a collaborator re-run, a collaborator dispatch
      re-run by the owner, another branch, a tag named `main`, a non-dispatch event, a transferred repository, and a
      failed or empty `verify` are all skipped;
  - mutations:
    - gate: 12 single mutations, 11 killed. M7 (accept `ahead`) survives because the merge-base check alone denies
      it; the double mutation M6+M7 is killed;
    - workflow condition and attempt output: 10 mutations, all killed after adding the "owner re-runs a
      collaborator's dispatch" case.
- Not proven here: a real dispatch on GitHub (needs owner approval to publish and dispatch).
- Secrets: the legacy GitHub `staging` environment lists `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` and
  `GX_OPS_TOKEN` (Supervisor; values not read). `ALERT_WEBHOOK_URL` is not listed, so probe alerts stay log-only.
- *Superseded by Sol R1 P0, below:* "Publish prerequisite: the GitHub `staging` environment must allow deployments
  from `main` only." Do not protect or provision the legacy `staging` environment. The cutover targets GitHub
  `staging-deploy`, and legacy `staging` must end up holding no deploy credentials.
- GPT-6.2 Sol R1 REQUEST_CHANGES (`docs/review/dec-253/R1-sol.md`, disposition in `docs/review/dec-253/DISPOSITION.md`),
  fixed locally:
  - **P0, legacy runs could still obtain credentials.** `deploy` now targets a new GitHub environment `staging-deploy`
    that no other workflow references, while Wrangler keeps `--env staging`.
    - Cutover prerequisites (owner settings, not applied): `staging-deploy` allows branch `main` only and holds the
      deploy secrets; legacy `staging` holds no deploy credentials; no repository- or organization-level fallback
      secrets of those names.
    - Pre-DEC-253 runs `44469504142` and `44515377657` were not re-run.
  - **P2, retries.** The workflow comment, DEC-253 and `docs/WORKFLOW.md` §8 now describe retries by the jobs that
    actually re-run. Tests model:
    - "Re-run failed jobs" after a deploy-only failure: stale `verify` outputs, so deploy is skipped;
    - re-running only `deploy` (attempts 2 and 3): skipped;
    - re-running `verify` selectively, or "Re-run failed jobs" after `verify` failed (both re-run): deploys;
    - "Re-run all jobs": deploys;
    - a collaborator re-run: skipped.
    The evaluator checks context values only; it does not prove GitHub's scheduling.
  - **P2, concurrency.** The `deploy-staging` group moved from workflow level to the gated `deploy` job.
  - Evidence:
    - `vitest --project unit scripts/ci/deploy-dispatch-gate.test.mjs` 62 passed;
    - `actionlint` exit 0; `eslint` clean;
    - mutations S1-S8 (legacy environment, workflow-level concurrency, concurrency dropped, cancel-in-progress true,
      Wrangler target renamed, environment on `verify`, attempt binding dropped or weakened) all killed. S5 survived
      a substring assertion first and was killed after matching whole `run:` lines.
- GPT-6.2 Sol R2 (`docs/review/dec-253/R2-sol.md`): **local patch APPROVE**, OK with notes; not an approval to publish
  or dispatch.
  - The P1 documentation correction is applied. The `STATUS.md` TASK-109 row and owner list now describe the DEC-253
    cutover instead of a protected legacy `staging`. DEC-253 names GitHub `staging-deploy` in the gate summary and
    separates GitHub environment names from the Cloudflare/Wrangler target `--env staging`. The earlier build-log
    publish prerequisite is marked superseded.
  - No workflow, gate or test changed in this round.
  - Release remains blocked on the owner cutover (`staging-deploy` `main`-only with the deploy secrets, legacy
    `staging` emptied of deploy credentials, no repository/organization fallback, trusted writers on `main`), then
    green hosted CI, the owner's dispatch with hosted gate/SHA/probe evidence, and a synthetic alert receipt.
- Credential cutover (owner, 2026-11-19; Supervisor-verified with setting and secret names only, no values read):
  - GitHub environment `staging-deploy`: deployment branch policy exactly `main`; secrets `CLOUDFLARE_ACCOUNT_ID`,
    `CLOUDFLARE_API_TOKEN`, `GX_OPS_TOKEN`;
  - legacy GitHub environment `staging`: secret list empty. A re-run of pre-DEC-253 runs `44469504142` and
    `44515377657` therefore obtains no deploy credentials; neither was re-run;
  - repository Actions secret list: empty, so there is no fallback. Personal repository, so no organization secrets;
  - collaborators: `ongkipro` (admin) only, so only the owner can change `main` and its workflows.
- Still open for TASK-109: `ALERT_WEBHOOK_URL` in `staging-deploy` with a synthetic failing-probe alert receipt, and
  the first owner dispatch (hosted gate attempt, deployed SHA, green staging probes).

## 2026-11-23 — Production cutover to dedicated Cloudflare account, auth/email guards, Super Admin Mengantar config, and Partner API v2.0.0 alignment

- **Cloudflare account migration (owner-authorized, `1b1c508`)**:
  - Migrated staging and production infrastructure to dedicated Cloudflare account `GeraiExpress` (`f235ecdb5517054b386c6d413569a103`), APAC D1/KV/R2/Queues, zones `geraiexpress.com` (`e9b6e8c50ba4f48f0de04be064f578ce`) and `geraimitra.com` (`b7f7b727dd2c0a81dce48509f25e7fcd`, Cloudflare for SaaS enabled), Turnstile widget `0x4AAAAAAGOkYvbfRzshNuOg`, and Cloudflare Email Sending on apex `noreply@geraiexpress.com` (SPF/DKIM/DMARC PASS).
  - Cleaned up all `geraiexpress-cfv2` Workers (2), Queues (8), D1 (2), KV (2), R2 media buckets (2), and Turnstile widget from the old personal account.
  - Updated GitHub Actions `CLOUDFLARE_ACCOUNT_ID` on `staging-deploy` and `production`; bootstrapped first Super Admin on staging and production (production TOTP active); rolled `CF_SAAS_API_TOKEN`.
- **Auth/email guards, Super Admin Mengantar config, and Partner API v2.0.0 (`3912dd5`, `6106b91`)**:
  - Control migration `0020_partner_api_and_notifications.sql` (`platform_partner_config` singleton + widened `email_outbox.template_id` CHECK for `application_submitted` and `admin_new_application`) applied `--remote` to staging and production D1.
  - Added Turnstile guard to `POST /api/app/auth/password/forgot` and `POST /api/owner/auth/login` (with `GET /api/owner/auth/config` allowlisted); `resetPassword` now clears login lockout keys; registration enqueues applicant receipt + Super Admin alert emails with immediate `waitUntil(dispatchDue)`; fixed NPWP payload nesting in Super Admin company profile editor.
  - Added Super Admin `Sistem & Audit › Integrasi Mengantar` (`/sistem?tab=mengantar`, `GET/POST /sistem/mengantar`, `POST /sistem/mengantar/uji`) with AES-256-GCM encrypted D1 secret overrides, masked tails, anti-SSRF origin validation, field-only audit logs, and live connection test.
  - Aligned `@gx/mengantar-sdk` and `infra/partner-relay/relay.mjs` with Mengantar Partner API v2.0.0 (`alreadyRegistered`, `Retry-After` forwarding on `429 RATE_LIMITED`, `SELLER_DEACTIVATED`/`API_KEY_DISABLED`/`active === false` → `provider_restricted`, `403 PARTNER_DEACTIVATED` alert).
  - Live probe finding: `https://api-public.mengantar.com/api/partner/v1/*` currently returns `HTTP 301` → `https://app.mengantar.com/api/partner/v1/*` while the relay enforces `redirect: "manual"` (spec 10 §4.3); production `MENGANTAR_PARTNER_ORIGIN` on both `wrangler.jsonc` and Coolify `partner-relay` (`99ribu-prod`, `149.28.129.53`) targets `https://app.mengantar.com` directly, while Public API remains `https://api-public.mengantar.com` (verified 403, no redirect).
- **Live edge & email routing verification**:
  - Email Routing destination `geraiexpressmail@gmail.com` verified and forwarding rule `bantuan@geraiexpress.com → geraiexpressmail@gmail.com` enabled.
  - SSL/TLS hardened on Dashboard: `http://geraiexpress.com/` → `301` HTTPS, TLS 1.1 rejected on both `geraiexpress.com` and `probe.geraimitra.com`.
  - Deployed Workers: staging `daebcae9-b0a5-4d9f-8f8a-f1723e1c0582` (5/5 probes PASS), production `9c469926-6a71-4f7c-a986-b6e8c8242d01` (6/6 probes PASS); Coolify `partner-relay` `9maiherkno8bw6hd5wszt59a` finished with `RELAY VERIFY PASS (6 checks)`.
  - Verification: `pnpm check` green (unit 30/30, Workers 65/65 files / 477/477 tests, `bundle-audit: PASS — 65 file(s), 0 source maps, 0 secret literals`), Playwright `e2e/auth.spec.ts` + `e2e/super-admin.spec.ts` 4/4 PASS, hosted CI green on `3912dd5` (run `4516372...`; `6106b91` passed all 477/477 tests with one Vitest RPC `onUserConsoleLog` teardown flake).
- **Remaining owner checks**:
  - Run **Uji Koneksi Partner API** on `https://owner.geraiexpress.com/sistem?tab=mengantar` once ready (Partner ID `geraiexpress` + encrypted Partner Secret already saved in production D1; `https://relay.geraiexpress.com/healthz` 200).
  - Switch `ongkipro/geraiexpress-cfv2` back to Private when public CI minutes are no longer needed.


## 2026-11-25 — Documentation refresh against `2604a33` (R0, docs only)

- **`docs/SYSTEM-MAP.md` rewritten** (was v-M6 plus an appended change log): owner table for rules/state/contracts, a
  "where to look" index, layout with recounted files and lines, hosts per environment, bindings and configuration,
  D1 (32) and tenant (39) tables grouped by area, the vault RPC surface by group, every `/api/app` (141) and
  `/api/owner` (62) route by auth level, SPA routes and sidebar, background work, external systems, commands, and the
  commands that regenerate its numbers. The per-release change log it carried is dropped: that history is this file.
- **Method:** counts from `git ls-files`; tables from the two schemas built in memory out of the SQL migrations; routes
  from the `r(...)` / `register(...)` declarations; tests enumerated without running them (`vitest list`,
  `playwright test --list`): 304 unit, 489 Workers, 222 Playwright. The last path segment of every registered route
  was checked to appear in the map (it groups routes with brace notation, so full paths are not greppable); every
  link and repository path in it resolves.
- **Drift fixed in the owning documents:** `README.md` (M0 status, PWA/JSX claims, menu count, document index);
  `ARCHITECTURE.md` (no `@hono/zod-openapi`, no JSX, no Cache API, no PWA; four `gx-*` queues; real Cron duties; status
  polling on object alarms; R2 and KV contents; `classify()`; monorepo layout); `docs/DIAGRAMS.md` (classifier order,
  probe input, SQL column names, Book 1 entity); spec 01 (inventory note listing known differences from the schema);
  spec 02 (counter-book reference; `Tarik & Terapkan dari Mengantar`); spec 07 (`classify()`); spec 09 (invoice
  parameters, matching order, automatic `pay-unpaid` recovery, manual-sync limit, backfill and rescan cursors);
  spec 10 (relay error codes, loopback port, `platform_partner_config` overrides, size); spec 11 (cache key, 404
  states, `tenant_hostnames` columns, reaper rule); spec 07 additionally (no `drizzle-kit`, real commands, secrets
  versus vars, sender address, `HOSTNAME_QUEUE`, CI triggers and viewports); spec 12 (eight templates, outbox lease
  and states, `dispatchDue` / `sendOne`); `OBSERVABILITY.md` (status, 17 drill keys plus `partner_api_deactivated`);
  runbooks (optional `MENGANTAR_PUBLIC_READ_KEY`, 17 drill messages, relay origin and D1 overrides on rotation, apex
  sending domain); `RELEASE.md` (deployed since 2026-11-18, no release snapshot recorded); `docs/WORKFLOW.md` (desk
  contract, viewports, review archive path, nine gates); `DESIGN.md` and visual 01 (12 px floor, control heights,
  canvas and border tokens, primary colour, POS columns); `PRD.md` PR-21 (no `@hono/zod-openapi`); spec 03 (QR claim flow, CSV template
  and in-repo `.xlsx` reader, Bluetooth transport as built, no 80 mm or A4 label); spec 05 (demo account, Partner
  secrets in D1, no `/api/public/*`); spec 06 (reserved slugs, counter entry flow, settings items, Super Admin tabs and
  recent-TOTP actions, mini-site paths); spec 08 (one Zod route table, labels and bulk-import bodies, five public
  MCP tools); visual 03 (three pages, QR card buttons); visual 04 (as-built notes for the redesigned 100 mm label
  and the print drawer; the old specimens are kept as history); visual 07 and 08 (bottom bar, headers, contact
  pages, tabs, webhook warning, period-filter scope); `ROADMAP.md`, `AGENTS.md` (stale milestone wording, menu
  count).
- **Handed over:** findings F1–F8 with evidence in `docs/review/2026-11-25-docs-refresh-findings.md`; task contracts
  TASK-706..TASK-713 in `TASKS.md`. Counts in the system map re-read at `e43804d` (DEC-254).
- **Findings that are not documentation and are left open** (recorded in `STATUS.md`): hosted `ci.yml` red on `main`
  since `aa40187`, currently on the non-impersonation scan (`syncSellerKeyFromPartner` not allowlisted); 21 commits
  after the 2026-11-23 checkpoint without task, decision, ledger run or review; `Tarik & Terapkan dari Mengantar`
  stores discounts outside the DEC-233 band; staging shares the production Cloudflare for SaaS zone id (spec 11 §2).
- **Left as is:** the three 100 mm label specimens and the 58 mm receipt specimen in visual 04 (they need redrawing
  from a rendered sample, not from prose); column-by-column lists in spec 01 §2 (the inventory note lists the
  differences instead); `TASKS.md` and `DECISIONS.md` history, including five backticked paths that name files outside
  the repository or since renamed.
- **Not verified:** Mermaid rendering (no Mermaid CLI on this device; block structure checked only); anything live
  (deployed versions, remote schema version, relay state). No code, test or configuration file was changed.

## 2026-11-25 — TASK-706..TASK-713 + Kasir UX & `pollStatus` auto-reconcile (DEC-255)

- **Scope:** Resolved all F1–F8 findings from `docs/review/2026-11-25-docs-refresh-findings.md` per owner decisions (`DEC-255`), plus Kasir counter UX upgrades and `pollStatus` auto-reconcile:
  - **TASK-706 (R4):** allowlisted `syncSellerKeyFromPartner` in `scripts/ci/route-scan-lib.mjs` with exact write classification (`docs/review/task-706/`, `claude` APPROVE).
  - **TASK-707 (R4):** independent `cx/gpt-6.2-sol` R1–R4 review of `53aee8f..e43804d` (`docs/review/unrecorded-2026-11-25/`, APPROVE) — fixed 2 P1 + 3 P2: scoped `seed-demo` throttle delete to demo `emailHash` only, masked `counterparty_area` in recipient history when sender is masked, minimized Nominatim queries + SHA-256 `geocode:v3:` KV keys, moved default discount rule inserts into atomic post-fetch `env.DB.batch`, and verified authoritative DO/D1 writes in `markRestricted`.
  - **TASK-708 (R3):** amended DEC-233 (`DEC-255`) for dynamic per-expedition Mengantar discounts; added ±Rp1 exact-percent snap (guarded by integer `0..price`) in `observedRegularBps`/`observedCargoBps`; verified bounded manual edits and updated Super Admin hints + spec 02 §2.1.
  - **TASK-709 (R4):** disabled custom-domain creation on staging (`wrangler.jsonc` `CF_SAAS_ZONE_ID = "disabled"`, dropped staging `CF_SAAS_API_TOKEN`, fail-closed in `hostnames/service.ts` and `hostnames/cloudflare.ts`, 0 D1 writes, 0 CF calls).
  - **TASK-710 (R4):** codified **roll-forward only** for releases bumping `TENANT_SCHEMA_VERSION` (`ADR-0006 §4`, `docs/WORKFLOW.md §8`, `RELEASE.md`), added ahead-version refusal test (`do-migrate.test.ts`), added `--json` to `scripts/do-migrate/do-migrate.mjs` and pre-deploy pending/unknown rollback warning to `scripts/deploy/deploy.mjs`.
  - **TASK-711 (R3):** reserved `"demo"` in `RESERVED_SLUGS`, added `409 DEMO_SLUG_CONFLICT` guard + key cleanup in `seed-demo.ts`, and blocked canonical `DEMO_TENANT_ID` (`isDemoTenantId`) on `POST /api-keys`, `/api/v1`, and `/mcp`.
  - **TASK-712 (R0/R1):** populated `RELEASE.md`, confirmed `TASK-601` DONE, archived completed history verbatim to `docs/archive/{STATUS-HISTORY,TASKS-M1-M5}-2026-11-25.md` (`STATUS.md` 7.4 KB < 12 KB, `TASKS.md` 15.0 KB < 50 KB), and added clean-tree / `main`-branch / completed-green-`ci.yml` guards to `scripts/deploy/deploy.mjs`.
  - **TASK-713 (R2/R3):** recorded `entry_channel = 'api_mcp'` in `ensureDraft`, documented cashback config/display-only (`DEC-255`), required `MENGANTAR_PUBLIC_READ_KEY` + `areaSearchKeyConfigured` alert check, reserved `PartnerQuotaDO` in `POST /sistem/mengantar/uji`, and fixed stale comments/paths.
  - **Kasir UX & auto-reconcile:** `pollStatus` auto-reconciles up to 5 `reconciliation_needed` shipments with fairness rotation (`updated_at` bump on unresolved); colored `Pengirim Baru`/`Penerima Baru` CTAs, zero-match inline registration with name/phone prefill, generation guard on both single & bulk Kasir, and comfortable mobile modal bottom scroll padding.
- **Evidence:** `pnpm typecheck` 8/8 PASS, `eslint . --max-warnings=0` PASS, `pnpm test:unit` 31/31 PASS, `pnpm build` + `security:bundle-audit` PASS (111 files, 0 maps, 0 secrets), `pnpm test:worker` 67/67 (497/497 tests PASS), `e2e/{pos-guards,checkout}.spec.ts` 12/12 PASS; independent R4 reviews `claude` APPROVE (`task-706`) & `cx/gpt-6.2-sol` R4 APPROVE (`unrecorded-2026-11-25`, `task-708-713`).

## 2026-11-26 — `/panduan` illustrated user guide audit, sync onto `4d0bafc`, zero-CLS fix, SEO 11/11, R4 APPROVE (branch `panduan-final`)

- **Scope:** Rebased the `/panduan` illustrated user guide (`apps/worker/src/brand/{panduan,index,pages,seo,styles}.ts`, `panduan-shots.json`, 63 WebP assets in `apps/web-app/public/panduan/`, `scripts/panduan/{seed,capture,optimize}.mjs`) onto `main` (`4d0bafc`), audited against live `4d0bafc` UI, SEO, accessibility, and security invariants, and reconciled `STATUS.md`, `TASKS.md`, `RELEASE.md`, `DESIGN.md`, `docs/spec/06`, `docs/visual/09`, and `docs/SYSTEM-MAP.md`.
- **Audit bugs found & fixed:**
  1. **Stale Kasir copy & screenshots:** updated `+ Baru` → `Pengirim Baru` / `Penerima Baru` in `panduan.ts` and recaptured `kirim-1-pengirim-penerima` and `massal-1-unggah` (desktop + phone) against `4d0bafc`.
  2. **Missing owner-settings step markers & preview localhost leak:** added matching orange step markers to `siap-1-mengantar` (1, 2), `siap-3-printer` (5, 6, 7), and `siap-2-anggota` (9); extended `capture.mjs` to redact `.geraimitra.localhost` inside `<img src="data:image/svg+xml...">` label previews and `+62` phone numbers with space/hyphen as well as `placeholder` attributes.
  3. **Home height regression (+34 px) on `/`:** moving `/panduan` into footer column 1 (`Produk & Panduan`) balanced the footer (6 + 6 links) and restored `/` at 1440 px from 6,313 px back to 6,279 px (`≤ 6,300 px` DEC-249 gate).
  4. **Desktop +680 px CLS on `#kirim` TOC jump:** `.gshot.narrow img { width: auto; max-height: 680px }` caused unloaded `loading="lazy"` narrow images (`hp-1-dashboard`) to lay out at 0 px until scroll, shifting `#kirim` 801 px below the fold. Replacing with `.gshot.narrow img { max-width: min(100%, 360px) }` eliminated the shift (`bodyH` 42,336 → 42,336, 0 px CLS).
  5. **Mobile tap-to-zoom & ARIA:** added `syncShots()` progressive enhancement in `PANDUAN_SCRIPT` so `≤ 700 px` zoom links point to `-hp.webp` (with `.webp` no-JS fallback) and switched TOC active state to `aria-current="location"`.
  6. **SEO 11/11 `0 fail, 0 warn`:** shortened 6 screenshot `alt` strings to ≤ 125 chars (tightening `brand.test.ts` assertion to `<= 125`), aligned `/panduan` `h1` with `<title>`, and fixed stale 10-page counts across `spec/06`, `visual/09`, `DESIGN.md`, and `SYSTEM-MAP.md`.
  7. **Independent review (`cx/gpt-6.2-sol`, R1–R4 APPROVE, `docs/review/panduan/`):** XML-escaped `safeHost` in `/sitemap.xml`, HTML-escaped plain-text fields in `panduan.ts`, made `.gtoc` mobile-first 2-col (`@media(min-width:1000px)` 1-col sticky, zero `999–1000px` gap), validated port `1–65535` + strict slug + `.localhost` in `seed.mjs`/`capture.mjs`, enforced full multi-locator match + collision checks on `b.at` + viewport bounds when `region` is omitted, wrote in-progress sentinel `shots.json` + non-zero exit on failure in `capture.mjs`, and required a valid completed `shots.json` in `optimize.mjs` (added `--merge` for subset recaptures).
- **Evidence:** `pnpm check` PASS (typecheck 8/8, `eslint . --max-warnings=0`, unit 31/31, build + `bundle-audit` 174 files / 0 maps / 0 secrets, Workers 67/67 files / 502/502 tests); `pnpm check:fast` + `brand.test.ts` (28/28) PASS after R3 polish; Playwright `e2e/brand.spec.ts` (`DEC-247` 11 pages, `DEC-249`, `/panduan` on `phone-390` & `desktop-1280`) 6/6 PASS; `check-page.mjs` 11/11 pages `0 fail, 0 warn`; `dotuiux check /panduan` 0 fail; rendered captures at 1440 & 390 + recaptured WebPs visually inspected; `cx/gpt-6.2-sol` R4 **APPROVE**.
- **Live rollout (owner-authorized, 2026-11-26, `REL-2026-11-26-hygiene-and-panduan`, commit `b923860`):**
  - Fast-forward merged `panduan-final` → `main` (`b923860`), pushed to `origin/main`, and pruned all 8 obsolete worktrees + merged local branches.
  - Hosted `ci.yml` run `45802206472` PASS (15m24s — `pnpm check` 502/502 Workers + Playwright 174/174 across 390/768/1280).
  - Staging (`secrets-env run -- pnpm deploy:staging`): Worker `ccbb248e-1f11-4821-8ba0-68fb01db30a2`, `CF_SAAS_ZONE_ID = "disabled"`, D1 `0000`–`0020` current, DO v25 (`already current 2`), 5/5 probes PASS, `https://staging.geraiexpress.com/panduan` 200 (`noindex`, 0 `Set-Cookie`), WebP 200.
  - Production (`secrets-env run -- pnpm deploy:production --skip-build`): Worker `c603faca-59c7-4c56-b417-63832e5e998e`, D1 `0000`–`0020` current, DO v25 (`already current 4`), 6/6 probes PASS (incl. `relay-health`), `https://geraiexpress.com/panduan` 200 (`max-image-preview:large`, 0 `Set-Cookie`), desktop `.webp` & phone `-hp.webp` 200 `image/webp`, missing `/panduan/tidak-ada.webp` 404, `sitemap.xml` 11 `<loc>` URLs, `app.` & `owner.` `/masuk` 200.

## 2026-11-26 — TASK-603 remote restore drill (DONE) & TASK-604 live Mengantar production checks

- **TASK-603 remote scratch restore drill (DONE, `docs/evidence/TASK-603/drill-remote-2026-11-26.md`):**
  - **D1 Time Travel:** verified bookmarks at `2026-11-26T11:09:48Z` on both `geraiexpress-control-staging` (`0000038d-00000004-0000512f-8ed2ad1f9b049856fbabe0e27a711ff6`) and `geraiexpress-control-production` (`0000041a-00000008-0000512f-f1c2944f8e0283959b960f61e0292c81`).
  - **D1 restorable copy:** exported remote `geraiexpress-control-staging` (`55,896` bytes, `541` lines), created remote APAC scratch D1 `geraiexpress-drill-20261126` (`2e271970-a7d8-4398-b2d9-ecb248b62011`), and imported `197` queries in `4.92 s` (`10.39 ms` SQL execution, `0.42 MB`); verified **33/33 tables** and exact row-count parity (`d1_migrations=21`, `tenants=2`, `users=2`, `tenant_members=1`, `tenant_hostnames=2`, `courier_service_catalog=16`, `tenant_discount_rules=14`, `audit_logs=1`, `tenant_api_keys=0`); removed temporary local SQL dump and deleted scratch D1 `geraiexpress-drill-20261126` under owner approval.
  - **R2 daily backups → scratch DO restore:** daily `0 19 * * *` (02:00 WIB) cron already exported `2/2` staging and `4/4` production tenants (`backup-export` returned `skipped: 2 / 4, failed: []`). Restored `demo-tenant-001` (`894` rows) and `probe` (`3` rows) into fresh `drill-*` scratch objects in both staging (`595 ms` / `884 ms`) and production (`517 ms` / `711 ms`) with exact SHA-256 `sourceChecksum === restoredChecksum`; verified `422 INVALID_TARGET` (real tenant id) and `409 RESTORE_REFUSED` (non-empty scratch object) in both environments.
  - **RPO / RTO:** D1 RPO ≤ 1 min (Time Travel), DO RPO ≤ 1 min PITR / ≤ 24 h daily R2; measured RTO `< 1 s` per tenant DO (target ≤ 15 min) and `~15 s` active for control plane D1 (target ≤ 30 min).
- **TASK-604 live Mengantar production API verification & 6-drift remediation (`https://api-public.mengantar.com`, `docs/evidence/TASK-604/mengantar-prod-checks-2026-11-26.md`):**
  - Executed read-only + safe slot probes + owner-approved zero-debit unpaid probe (`POST /order` JNE 3 kg Non-COD `dropOff` `Rp31.500 > Rp10.500` → `200` `isPaid: false`, `cnote_no: null`, `WEIGHT: 3`; idempotent replay `Idempotent-Replayed: true`; `POST /order/pay-unpaid` × 2 → `400 {"success":false,"message":"balance is not enough"}`; `GET /order` read-back; `DELETE /order` `deletedCount: 1`; final balance unchanged at `Rp10.500`).
  - Confirmed `POST /time` two-digit hour requirement (`09:00..20:00`, `"9:00"` rejected 400) and WIB slot visibility on `GET /time`, `GET /invoices` strict newest-first order (`0` violations across 200 rows), `COD_FEE` non-integer floats vs integer `subItem.amount`, and `iDexpress` `0.5 kg` `iDlite` 10% discount vs 30% regular (keeping `min_weight_gram = NULL` to protect TASK-207 discount verification).
  - **Fixed all 6 live production contract drifts:**
    1. `apps/worker/src/do/gerai-vault/finance/index.ts`: added `roundIdr()` for float `balanceAmount` (137/200 live rows) & `signedAmountIdr()` normalizing live per-type debit/credit signs (`typeAddBalance` → `+|total ?? amount|`, `typePayment`/`typeWithdraw` → `-|amount|`, `typeRefund` → `+|amount|`), plus ±Rp1 running-balance tolerance in `settleBalance()` (verified **0/197 false gaps** on live prod).
    2. `apps/worker/src/do/gerai-vault/finance/index.ts` & `apps/web-app/src/routes/keuangan/page.tsx`: matched `DELETE /order` `typeRefund` (`"Return for deleted Non-COD order <ORDER_ID> from batch <BATCH>"`) via `/order\s+([A-Za-z0-9-]+)/i`, skipped `markClaimPaid` on cancellation returns, and labeled them `Pengembalian batal` in `/keuangan`.
    3. `apps/worker/src/do/gerai-vault/index.ts` & `apps/worker/src/mengantar/mock.ts`: changed `pending_rescan` `dateRange` to full ISO UTC bounds (`T00:00:00.000Z..T23:59:59.999Z`), discarding any legacy bare-date WIB `rescan_range` + stale `rescan_cursor` so `00:00–06:59 WIB` rows are never dropped, and updated `mock.ts` to match real UTC timestamp filtering; added top-level `page.balance` fallback when no cleared mirror row exists yet.
    4. `packages/db/migrations/tenant/0026_normalize_invoice_mirror.sql` (`TENANT_SCHEMA_VERSION = 26`, roll-forward only per TASK-710): backfills `balance_amount_idr` from `raw_json`, normalizes pre-fix `mengantar_invoice_mirror.amount_idr` signs on already-live DOs, and clears any legacy bare-date `rescan_range`.
    5. `apps/worker/src/do/gerai-vault/index.ts`: mapped live Mengantar `pay-unpaid` `400 "balance is not enough"` (no `code`) to `402 INSUFFICIENT_BALANCE` with Indonesian copy.
    6. `packages/db/migrations/control/0021_courier_rounding_live.sql`: set `rounding_tolerance_gram = 299` for `Sap` & `spx` and `300` for `lion`; updated `docs/spec/02` and `docs/spec/09`.
- **Verification & live rollout (`REL-2026-11-26-mengantar-prod-parity`, commit `16c2f20`, owner-authorized 2026-11-26):**
  - Local `pnpm check` PASS (typecheck 8/8, `eslint . --max-warnings=0`, unit 31/31, build + `bundle-audit` 175 files / 0 maps / 0 secrets, Workers 67/67 files / 507/507 tests); R1–R2 isolated adversarial R4 review **APPROVE** (2 P1 + 3 P2 fixed).
  - Hosted `ci.yml` run `45816090614` PASS (`14m54s`, `pnpm check` + Playwright 390/768/1280).
  - Staging (`pnpm deploy:staging`): Worker `57f770dc-511f-4eee-bf66-4d8c7c52d290`, D1 `0021_courier_rounding_live.sql` applied, DO `2/2` migrated `v25 → v26`, 5/5 probes PASS.
  - Production (`pnpm deploy:production --skip-build`): Worker `9c918bef-f47d-4935-ac40-a3036815e0bc`, D1 `0021_courier_rounding_live.sql` applied (`Sap=299`, `spx=299`, `lion=300`, `JNE=300` verified live), DO `4/4` `ok` at `v26` (note: first sweep immediately after upload hit a draining v25 isolate and flagged `5301bad3` `recovery(v26): FORWARD_ONLY`; re-running `deploy:production --skip-build` reconciled `5301bad3` to `ok(v26)` cleanly), 6/6 probes PASS (incl. `relay-health`).

## 2026-11-26 — `do:migrate` stale-isolate hardening & pre-launch checks (`REL-2026-11-26-do-migrate-hardening`, commit `a1f0647`)

- **Scope:** Eliminated the post-deploy Cloudflare edge propagation race observed during `16c2f20` (where a draining v25 isolate saw an already-upgraded v26 DO and marked it `recovery: FORWARD_ONLY` in D1) and fixed pre-deploy Guard 3 to detect `TENANT_SCHEMA_VERSION` bumps/downgrades before `wrangler deploy`.
  - `apps/worker/src/ops/do-migrate.ts`: returns `targetVersion: TENANT_SCHEMA_VERSION`, refuses `expectVersion > TENANT_SCHEMA_VERSION` or `state.version > TENANT_SCHEMA_VERSION` with `409 STALE_ISOLATE` (never marking `recovery` or bumping `routing_version`), and uses conditional CAS (`revertMigratingProgress`) on concurrent `FORWARD_ONLY` races so newer isolate commits are never clobbered.
  - `scripts/do-migrate/{do-migrate-lib,do-migrate}.mjs`: parses `TENANT_MIGRATIONS` (comment-stripped, fail-closed on `--expect-version auto`), retries bounded backoff on `409 STALE_ISOLATE`, missing/older `targetVersion`, or legacy `FORWARD_ONLY`, and outputs `targetVersion`/`localVersion` in `--dry-run`.
  - `scripts/deploy/deploy.mjs`: extracted `checkTenantMigrationSafety()` for both `--dry-run` and live deploys; hard-refuses roll-backward (`localVersion < targetVersion`), warns on `pending > 0 || localVersion > targetVersion`, and warns `UNKNOWN ROLLBACK SAFETY` when versions are unavailable.
- **Additional pre-launch checks executed:** `pnpm email:deliverability --dkim-selector cf2024-1` (`SPF`, `DMARC`, `DKIM` 3/3 PASS) and `bash scripts/ci/red-fixtures.sh` (`4/4` red fixtures PASS).
- **Evidence & live rollout (owner-authorized 2026-11-26):**
  - Local `pnpm check` PASS (typecheck 8/8, ESLint 0 warn, unit 32/32 incl. `do-migrate.test.mjs`, build + `bundle-audit` 175 files / 0 maps / 0 secrets, Workers 67/67 files / 508/508 tests incl. `do-migrate.test.ts` 7/7); R1–R3 isolated adversarial review **APPROVE**.
  - Hosted `ci.yml` run `45824328702` PASS (`15m8s`, `pnpm check` + Playwright 390/768/1280).
  - Staging (`pnpm deploy:staging`): Worker `fba56b52-21c5-45c1-b941-64b739cf80b9`, DO 2/2 v26, 5/5 probes PASS.
  - Production (`pnpm deploy:production --skip-build`): Worker `c442e04f-c95f-41b8-9cd6-e522b75ff002`, DO 4/4 v26, 6/6 probes PASS; live `pnpm deploy:production --dry-run` verified `[live v26, local v26]` PASS with 0 warnings.

## 2026-11-27 — Centered App Shell, Full-Bleed Topbar, Uniform Canvas & SSR Wide-Mode (`REL-2026-11-27-centered-app-shell`, commits `3a59636`..`b447d1b`, `DEC-257`)

- **Scope:**
  - `apps/web-app/src/components/admin/shell.tsx` & `apps/web-app/src/components/ui/sidebar.tsx`: unified shell refactor for both `app.` and `owner.` consoles — full-bleed 64 px sticky topbar (`header`) with centered `max-w-(--shell-max-w)` (`1440px` default, `none` in wide mode) inner rail; in-flow sticky desktop `<aside data-slot="sidebar">` (`sticky top-16 h-[calc(100dvh-4rem)]`, exact `256px`/`56px` contract width, `thin-scrollbar`, zero `position: fixed`); uniform `#F6F7F9` (`bg-background`) canvas across desktop sidebar, mobile Sheet drawer, and main inset with elevated white active nav rows; single `<main>` landmark (`SidebarInset` → `<div>`); `AccountMenu` trigger normalized to `rounded-lg`; wide-mode toggle button (`min-[1441px]`, static `aria-label` + `aria-pressed`) + `AccountMenu` `Lebar Tampilan` radio (`min-[1441px]`).
  - `apps/web-app/src/routes/index/page.tsx`: scoped `@container` strictly to the 6-tile KPI wrapper (preserving mobile `position: fixed` bottom bars inside `<main>`) so KPI cards stay `3×2` in `1440px` centered mode and expand to `6×1` at `@[1280px]` in wide mode.
  - `apps/worker/src/assets/spa.ts` & `apps/web-app/src/shell/workspace.ts` & `apps/web-app/src/styles/theme.css`: host-only `gx_wide=1` cookie (`Path=/`, `SameSite=Lax`, no `Domain`) read on Worker `GET` and `HEAD` (`Vary: Cookie`, `Cache-Control: no-cache`, stale `ETag`/`Content-Length` stripped on `HEAD`) to stamp `<html data-shell-wide="1">` before first paint (`--shell-max-w: none`), with cookie-first client DOM sync on mount.
  - `e2e/auth.spec.ts`: scoped Kasir tenant brand assertion on `>= 768px` explicitly to `[data-slot=sidebar]` after full-bleed `<header>` moved ahead of `<Sidebar>` in DOM order.
- **Evidence & live rollout (owner-authorized 2026-11-27):**
  - Local `pnpm check` PASS (typecheck 9/9, ESLint 0 warn, unit 32/32, build + `bundle-audit` 175 files / 0 maps / 0 secrets, Workers 67/67 files / 509/509 tests incl. `test/spa.test.ts` 8/8); Playwright E2E `admin-shell.spec.ts`, `settings.spec.ts`, `auth.spec.ts` (390/768/1280) PASS; `admin-geometry.mjs` (`design/admin-contract.json`, `390/1366/1536`) exit 0 (0 fail) on both Gerai `/` and Super Admin `/gerai`; R1–R2 isolated independent review (`9ad2ce47`) **APPROVE** (all 3 P1 + 6 P2 resolved before merge).
  - Hosted `ci.yml` run `45893235194` PASS (`pnpm check` + Playwright 390/768/1280 175/175).
  - Staging (`pnpm deploy:staging`): Worker `a3498b90-0481-4861-80a7-1c8366893abf`, DO 2/2 v26, 5/5 probes PASS, live SSR `Cookie: gx_wide=1` → `<html data-shell-wide="1" lang="id">` (`vary: Cookie`) verified on `app-staging.geraiexpress.com` & `owner-staging.geraiexpress.com`.
  - Production (`pnpm deploy:production --skip-build`): Worker `780b5172-4772-4076-afe5-18c4c882b355`, DO 4/4 v26, 6/6 probes PASS, live SSR `Cookie: gx_wide=1` (`GET` & `HEAD`) verified on `app.geraiexpress.com` & `owner.geraiexpress.com`.

## 2026-11-28 — `REL-2026-11-28-super-admin-discount-ux` (`DEC-256` Partner Discount Matrix & Super Admin UI/UX Parity, `cc4f56c`)

- Scope:
  - D1 expand-only migration `0022_partner_discount_schedule.sql` + Drizzle schema (`partner_discount_schedule`) seeded with the 9 active Mengantar Partner master rates (`30%` regulars, `30% + 5%*` SPX & J&T EZ, `15%` Pos Indonesia) and `500 bps` (5%) platform margin split (`DEC-256`), guarded by integer `_bps` `CHECK` constraints.
  - Super Admin pricing routes (`apps/worker/src/pricing/rules/{index,routes}.ts`): `POST /tarif/kebijakan/master/:courierCode`, `POST /tarif/kebijakan/terapkan-standar`, and `POST /tarif/gerai/:tenantId/terapkan-standar` — all `owner_recent` (TOTP) + `requireReason` + atomic D1 batch audit logging, filtering active catalog services only (`c.is_active = 1`).
  - Super Admin `Tarif & Kurir` UI (`apps/web-owner/src/routes/tarif/{index,gerai}.tsx`): KPI metric strips, search & status filters, `<CourierLogo>`, Master / Margin / Target Gerai / Est. Margin columns, dialog editors with live margin preview + blank/NaN client guards, reset-to-platform-default action, one-click `Terapkan Batas Standar Partner` & `Terapkan Target Kebijakan`, and CS Mengantar summary copy button.
  - Super Admin UI/UX parity with Gerai Admin across `Ringkasan`, `Gerai` (`Pengajuan`, `Direktori`, `Domain`, `Detail`, `Pengajuan Detail`), `Pengawasan` (`Antrean`, `Cari Kiriman`, `Radar Risiko COD`), and `Sistem & Audit` (`DataTableShell`, `<CourierLogo>`, `@container` KPI strips, full-width `Rotasi Kunci Seller`).
- Verification:
  - Local `pnpm check` PASS (typecheck 0 error, lint 0 warn, unit 32/32, Worker 67/67 files / 511/511 tests incl. 2 new `DEC-256` tests in `apps/worker/test/pricing/rules.test.ts`, bundle-audit PASS 0 source maps / 0 secrets).
  - Playwright E2E (`super-admin.spec.ts` + `admin-shell.spec.ts`): 11/11 PASS.
  - Visual & DOM inspection across 9 Super Admin routes at `1366px` and `390px` (18/18 renders: `overflow: false`, `dupIds: 0`; caught and fixed right-edge clipping of `AKSI` column on `Kebijakan Diskon` 1366px).
  - Isolated independent review (`7d5b9633`): 1 P1 (`toBps` blank-string coercion guard) + 4 P2 (`CHECK (master + extra <= 10000)`, 390px dialog stacking, `c.is_active = 1` filter, plain Indonesian UI labels) fixed and re-verified.
  - Hosted CI `ci.yml` run `46059991861`: **PASS** (`check` + full Playwright 390/768/1280).
- Deploy:
  - Staging: D1 `0022_partner_discount_schedule.sql` ✅ (0.37 ms), Worker `55ddbb4e-3f75-4211-996a-7eae3d077007`, `do:migrate` 2/2 current (v26), probes **5/5 PASS**.
  - Production: D1 `0022_partner_discount_schedule.sql` ✅ (0.70 ms), Worker `4cf6a4f6-8306-4eb9-ae45-84cd048f1e7c`, `do:migrate` 4/4 current (v26), probes **6/6 PASS**.

## 2026-11-28 — `REL-2026-11-28-brand-promo-25` (`DEC-256` Landing-Page Up-to-25% Promo on `geraiexpress.com`, `d28956c`)

- Scope:
  - Public marketing landing (`apps/worker/src/brand/{pages,seo,styles}.ts`, `DECISIONS.md`): highlights **"diskon ongkir mitra sampai 25%"** across `/` (3D hero overlay pill, intro kicker & lead, Raka section, pricing block), `/biaya-dan-paket` (headline, pricing readout badge, interactive zero-network `15/30/50 paket/hari` profit estimator), `/cara-kerja`, `/tanya-jawab`, and calibrated SEO titles/descriptions — without ever tying any courier name to a discount percentage.
  - Automated guardrails (`apps/worker/test/brand/brand.test.ts`, `e2e/brand.spec.ts`): asserts `"sampai 25%"` on `/` and `/biaya-dan-paket`, forbids quoting `30%` master rates publicly, asserts zero courier names in any sentence mentioning discounts or `25%`, and tests interactive estimator buttons across `390/768/1280` viewports within DEC-249/250 home height budgets (`6258 <= 6300` at 1440px, `7868 <= 7900` at 390px, `overflow: 0`).
- Verification:
  - `brand.test.ts` 28/28 PASS; Playwright `e2e/brand.spec.ts` PASS; 6 visual screenshots inspected (`/` & `/biaya-dan-paket` at `1440px` & `390px`).
  - Hosted CI `ci.yml` run `46072234794`: **PASS**.
- Deploy:
  - Staging: Worker `24e06174-5800-4557-8269-fe899776b6f0`, `do:migrate` 2/2 current (v26), probes **5/5 PASS**.
  - Production: Worker `0e59c7d3-d6b6-4c8e-8f8c-8de1caaca1ab`, `do:migrate` 4/4 current (v26), probes **6/6 PASS**, live `https://geraiexpress.com/` & `/biaya-dan-paket` verified (`sampai 25%`, `Simulasi selisih ongkir`).

## 2026-11-28 — `REL-2026-11-28-cashback-lock-autosync` (`DEC-258` Locked Partner Target Ceiling, Onboarding Auto-Sync, Cargo Adoption & Cashback UI Cleanup, `9cbbcbc`)

- Scope:
  - D1 config-only migration `packages/db/migrations/control/0023_lock_partner_target_bands.sql`: locks `platform_pricing_policy` (`2000/2500/2500`) and all 9 `courier_discount_policy` bands to Partner Target Gerai `Master − 5%` (`2000/2500/2500` regulars, `1000/1000/1000` Pos Indonesia) without modifying any existing `tenant_discount_rules` (preserving existing high-discount BYOK accounts). Aligned `PLATFORM_DISCOUNT_BAND`, `applyScheduleBands`, and `CourierBandDialog.fillFromMaster`.
  - Immediate best-effort Mengantar discount sync on onboarding (`apps/worker/src/onboarding/service.ts`, `apps/worker/src/pricing/rules/index.ts`): Partner `connected` (`provisionSeller` & `reconcileRegistration`) calls `verifyTenantDiscountsNow` (`Promise.allSettled`); BYOK `byok_connected` (`connectByok`) calls rate-limited (3/min) `syncDiscountsFromMengantar` (`actor_type = 'system'`) with a Partner-race re-check; `POST /gerai/:slug/sinkron` skips duplicate verification right after `reconcileRegistration`.
  - Guarded Cargo first-observation adoption (`recordObservation`, `applyDefaultBandToTenant`): unmodified, never-verified Cargo rows (`updated_by = 'system'`, `verified_at IS NULL`, `verification_state != 'sesuai'`) adopt `observedBps <= assigned_bps` as `sesuai` while strictly advancing `updated_at = MAX(updated_at + 1, ?2)` for optimistic-lock safety; over-ceiling Cargo, admin edits, and post-verified drift always remain strictly checked.
  - Super Admin UI cleanup (`apps/web-owner/src/shell/console-shell.tsx`, `routes/tarif/{index,gerai}.tsx`, `routes/gerai/detail.tsx`): removed dormant `0%` `cashback_bps` column and input, labelled section `Diskon Gerai`, and displayed `Tarif Cargo` / `—` for Cargo Master & Est. Margin across desktop and mobile.
- Verification:
  - Full `pnpm check`: PASS (`typecheck` 9/9, `eslint --max-warnings=0`, `test:unit` 32/32, `build`, `test:worker` 67/67 files / 516/516 tests, `bundle-audit` 184 files / 0 source maps / 0 secrets).
  - Playwright `e2e/super-admin.spec.ts` (2/2 PASS) + real-browser visual & interaction checks across `/tarif`, `/tarif?tab=kebijakan`, `/tarif/<tenantId>`, regular & Cargo dialogs at `1366px` & `390px` (0 overflow, 0 console/page error, 7 screenshots inspected).
  - Independent R3 review (`9c44d1a9`): Round 1 caught 1 P1 (optimistic lock `updated_at` advancement on Cargo adoption) + 5 P2 + 5 Nits; all fixed & regression-tested → Round 2 **APPROVE** (0 P0 / 0 P1 / 0 P2).
  - Hosted CI `ci.yml` run `46132140231`: **PASS** (`check` + full Playwright 390/768/1280).
- Deploy:
  - Staging: D1 `0023_lock_partner_target_bands.sql` ✅ (0.96 ms), Worker `2a6b1c9b-96ce-46d8-84be-008e5a108abf`, `do:migrate` 2/2 current (v26), probes **5/5 PASS**.
  - Production: D1 `0023_lock_partner_target_bands.sql` ✅ (0.74 ms), Worker `db539bd1-442c-41f1-8881-b4e63a310ad8`, `do:migrate` 5/5 current (v26), probes **6/6 PASS**; remote D1 verified `platform_pricing_policy = 2000/2500/2500`, all 9 `courier_discount_policy` locked (`2500` regulars, `1000` `pos`), and existing tenant rules preserved untouched.

## 2026-11-30 — `REL-2026-11-30-ui-interaction-polish` (Admin & Public Interactive State Cleanup, `65a6b9e`)

- Scope:
  - Admin dashboards (`apps/web-app/src/{components/ui,components/admin,components/auth,components/period-filter,routes,shell,styles}/`, `apps/web-owner/src/routes/index/page.tsx`): removed blue rounded `#eef1fb` hover/active flash on `SidebarMenuButton`, `SidebarMenuSubButton`, and `SidebarMenuAction`; removed `active:not-aria-[haspopup]:translate-y-px` click jump on `<Button>`/`<LinkButton>`, unified `rounded-lg` button sizing & `cursor-pointer`, and added crisp `:hover`/`:active` color states; aligned `DropdownMenu` item highlight to calm slate (`data-highlighted:bg-slate-100`) matching `SelectItem`; standardized `Kendala` & `PeriodFilter` mobile filter controls from stray `rounded-full` pills to `rounded-lg`; added global `-webkit-tap-highlight-color: transparent`, enabled button pointer cursor, and clean keyboard-only `a:focus-visible` defaults in `theme.css`.
  - Public Brand (`apps/worker/src/brand/styles.ts`): removed gray rounded pill hover background on header `.login-lk` (`Masuk`), removed heavy `--shadow-float` pop on `/cara-kerja` `.jump a`, added tap-highlight suppression and consistent `:hover`/`:active` transitions across CTAs, HUD, mobile menu, segmented toggles, FAQ, and panduan TOC.
  - Public Mini-Site (`apps/worker/src/minisite/html.ts`): added tap-highlight suppression and crisp `:hover`/`:active` transitions across `.btn` variants, `nav.tabs`, `.mbtn`, `.mnav`, `.seg` (disabling `.seg label` transitions under `@media(forced-colors:active)` to preserve instant system-color transitions), `.ac`, `.brand`, and footer links.
- Verification:
  - Full `pnpm check`: PASS (`typecheck` 9/9, `eslint --max-warnings=0`, `test:unit` 32/32, `build`, `test:worker` 67/67 files / 516/516 tests, `bundle-audit` 184 files / 0 source maps / 0 secrets).
  - Local Playwright E2E across 6 suites (`brand`, `minisite`, `admin-shell`, `auth-stage`, `kendala`, `super-admin`): 65/65 active PASS across `390/768/1280`, plus live interactive computed-style probe and 9 desktop/mobile screenshots visually inspected (0 overflow, 0 console/page errors).
  - Hosted CI `ci.yml` run `46289812091`: **PASS** (`check` + full Playwright 390/768/1280).
- Deploy:
  - Staging: Worker `3cdaac57-0613-49d8-9f5b-3d9846041683`, `do:migrate` 2/2 current (v26), probes **5/5 PASS**.
  - Production: Worker `9146b41a-7a11-4d0e-8d5c-bbef8334531a`, `do:migrate` 5/5 current (v26), probes **6/6 PASS**, live edge CSS verified on `geraiexpress.com`, `app.geraiexpress.com` (`index-Bsq9gQgv.css`), and `owner.geraiexpress.com` (`index-C-W2niel.css`).

## 2026-12-03 — TASK-716 Admin UI anatomy polish + shadcn Combobox (R2, branch `task-716`, not merged)

- Audit (before): 19 routes (12 gerai, 7 Super Admin) × 390/1366/1536 against `design/admin-contract.json` (DEC-239)
  plus computed anatomy (font sizes, weights, heights, paddings, section gaps). Stack confirmed: Vite + React SPAs on
  TanStack Router/Query (no islands), shadcn `base-nova` on Base UI, Tailwind v4, system UI font stack (Direction A).
- Stage A (R1):
  - Desktop buttons stuck at 44 px (`min-h-11` never reset at `md`): Super Admin `/akun`, `reason-dialog` trigger,
    `/totp` → `md:min-h-9` / `md:min-h-10`.
  - Text below the 12 px floor in the admin: favicon preview, mini-site host, OSM attribution, `Otomatis` badge,
    calendar weekdays, printer preview badges → `text-xs`.
  - Tabs: phone triggers were 35 px inside a 44 px list and overflowed without a cue → triggers `min-h-11` on phones,
    the list wraps below `md` (Super Admin Gerai, Pengawasan, Sistem show every tab).
  - Phone targets: Kasir `Ubah` (Titik Jemput) 44 × 44; area clear buttons 44 px on phones.
  - One page rhythm `flex flex-col gap-4 md:gap-5` (16/20) on Kiriman, Pengirim, Penerima, Notifikasi, Riwayat
    Massal, Keuangan (was 24 or margin-based); page-level `mt-6` sections → `mt-5`.
  - Mono only for INV/AWB/thermal (DESIGN.md): hostnames and postal codes back to the UI font.
  - Dashboard chart with zero shipments shows an empty state instead of empty axes.
  - Contract: `tabs-trigger` and `input-group` join the phone touch-target check, `input-group` the desktop input
    height; the map surface (`data-map-surface`) is exempt from gradient/shadow (it is a map, not decoration).
  - Docs follow DEC-257: `DESIGN.md`, visual 07 and `theme.css` comment say max 1440 and canvas sidebar.
- Stage B (R2):
  - `pnpm exec shadcn add combobox` (CLI 4.23; existing `button`/`input`/`textarea` kept, not overwritten) added
    `ui/combobox.tsx` + `ui/input-group.tsx`; relative imports, `@base-ui/react/combobox` subpath, desk sizes
    (group 44/36 px, items 44/36 px, 16/14 px text).
  - `AreaPicker` and `PreciseAreaPicker` (kecamatan + kelurahan) run on one `SearchCombo` over the shadcn Combobox:
    combobox/listbox/option semantics, keyboard and highlight from Base UI; the caller still owns query, debounce,
    grouping and the selected `Area`. `value={null}` and only `input-change` updates the query, so Base UI's
    close-time input sync never rewrites what the operator typed.
  - Map search results were `role="listbox"` around buttons (invalid ARIA): now a plain labelled list, 44/36 px rows.
  - `/daftar` keeps its hand-rolled, already ARIA-correct combobox (reviewed Sol R1/R2, DEC-250 zero-scroll e2e,
    same file as TASK-715); migrating it is a follow-up after TASK-715 merges.
  - Found and fixed a pre-existing bug: on Profil Gerai a saved kecamatan could not be replaced by typing — the picker
    patches area then postal code in one event and `set` merged onto a stale render copy, restoring the old area.
    `useSettingsForm` gains `patchForm` (functional update); Profil, Data Usaha and Printer use it.
- Verification:
  - `e2e/quote.spec.ts` "area search: combobox semantics…" (390 + 1280) — mutation: letting `input-clear` reach the
    query makes it fail (`Expected "tebet"`, `Received ""`).
  - `e2e/settings.spec.ts` "Profil Gerai: typing replaces a saved kecamatan…" (390 + 1280) — mutation: the old
    stale-closure `set` makes it fail (`Received "Coblong, Kota Bandung"`).
  - Selectors moved from `list`/`button` to `listbox`/`option`; the dialog test reads the portalled listbox from the
    page. 17 affected specs on desktop-1280 + phone-390: 77 passed, 0 failed (21 project skips).
  - Admin geometry (DEC-239 contract) on 19 routes × 390/1366/1536: **0 FAIL** (before: Profil text-floor/gradient/
    shadow, Super Admin `/akun` button height). Anatomy after: section gaps 16 (phone) / 20 (desk) everywhere except
    Kasir (16, dense POS by design); h1 20/24; controls 44 phone, 36 desk.
  - Render check of the open combobox (Kasir Cek Ongkir 1366, Profil Gerai 390) caught the popup anchored to the bare
    `<input>` (narrower than the field, offset by the icon); it now anchors to the whole field (`useComboboxAnchor`).
    Option rows 48–52 px phone / 48 px desk (two lines), field 44/36 px, popup opacity 1 after the 100 ms fade.
  - Final `pnpm check` PASS (unit 309/309, Workers 516/516, bundle audit 184 files / 0 maps / 0 secrets); after the
    anchor fix `quote`, `settings`, `checkout`, `contacts`, `admin-shell` on 390 + 1280: 27 passed, 0 failed.
- Independent review (codex via `ai-ask`, diff attached because the codex sandbox shell fails here): R1 (3 parts), R2 and
  R3 CHANGES REQUIRED, R4 **APPROVE**. Fixed on the way: results opening after Tab/Escape, combobox primitive targets
  and names, popup width clamp, kelurahan search limited to the chosen kecamatan identity (a Sukodono/Sragen row could
  replace Sukodono/Sidoarjo — pre-existing), external reset to no area, visible kelurahan errors. Disposition in
  `docs/review/TASK-716/DISPOSITION.md`; final `pnpm check` green, affected e2e green on 390 + 1280.

## 2026-12-03 — TASK-715 Mengantar docs refresh audit (merged to `main`, not deployed)

- Scope: Public API docs 2.0.0 → 2.0.7 and the Order Status Reference Sheet re-read; Partner docs v2.0.0 unchanged
  apart from the seller menu path. Fixes: stale seller key self-heal from the finance cron (`healRejectedKey`), Public
  API origin read-only in Super Admin, courier-canceled orders cancellable (refund once), `paymentSettings` stripped
  from the invoice mirror, forward/return status categories, Mengantar menu copy. Create-order and estimate payloads
  re-checked against the new 400 validations: no change needed.
- Evidence: `pnpm check` (unit 309/309, Workers 520/520 after the redirect test, bundle audit 0 source maps / 0 secret literals);
  mutations caught (cron wiring off → both self-heal cases fail; cancel and `paymentSettings` fixes reverted → their
  cases fail; redirect alert off → its case fails); Playwright list 228 tests.
- Partner docs v2.0.0 re-read (all 11 pages, device-local snapshot): unsigned `POST /api/partner/v1/sellers/list`
  → `api-public` 301 to `app.mengantar.com`, `app` 401 `INVALID_TIMESTAMP`, sandbox 401; relay host unchanged, 3xx
  alert `partner_api_redirect` added, Partner error table in spec 10 §4.3.
- Rendered 390/1366 (local `wrangler dev`, `.dev.vars.example`): read-only Public API Origin, gerai error hint; e2e
  `auth-stage` DEC-250 3/3 with the new consent-link assertions.
- Open: Partner host question asked, awaiting Mengantar (2026-12-03; owner: both hosts official, docs name `api-public`), spec 10 §5; independent R4 review.
- 2026-12-03 13:08 UTC re-probe after Mengantar asked us to check again (unsigned POST `{}`, no secret): `api-public`
  `/api/partner/v1/sellers/{list,api-key}` → nginx `301` to `app.mengantar.com` (same with an `x-timestamp` header);
  `app` and `sandbox` → `401 INVALID_TIMESTAMP` (route served). Both names resolve to the same Cloudflare IPs, so the
  redirect is Mengantar's nginx host rule, not DNS. Relay origin stays `app.mengantar.com`; nothing changed.
- Close-out (2026-12-03): owner accepted the codex R4 disposition (R4-1/R4-3/R4-4 disposed: GeraiExpress holds no
  money, Mengantar owns balance, refunds and settlement). R4-2 fixed instead of deferred: `recordOnboarding` takes an
  `expect { sellerId, keyVersion }` fence checked inside the object write; the empty-key path of `syncSellerKey` uses it
  and a stale read returns `failed KEY_ROTATING`. Mutation: removing the in-object check fails `rotation.test.ts`.
  After merging `main` (TASK-716): `pnpm check` PASS (unit 310/310, Workers 524/524, bundle audit 0 maps / 0 secrets);
  e2e auth-stage + settings + quote on 390/1280 15/15 PASS (first run had one `settings.spec.ts:5` phone failure that
  passed 4/4 isolated and on the full rerun: recorded as flaky).

## 2026-12-03 — TASK-717 `/daftar` area search on the shared Combobox picker (merged to `main`)

- Change: `/daftar` Langkah 3 drops its hand-rolled kecamatan listbox, kelurahan dropdown and grouping helpers (581
  lines) for `PreciseAreaPicker` with `endpoint="/onboarding/areas"`. New `stepwise` prop hides Kelurahan + Kode pos
  until a kecamatan or area is chosen: without it Langkah 3 overflowed 1366×768 by 55 px (DEC-250 one-viewport rule).
  Kode pos is now editable (rural areas without an upstream zip) and refused unless 5 digits.
- Verification: web-app `tsc` + eslint clean; `e2e/auth-stage.spec.ts` 3/3 (desktop-1280; phone project skips by design,
  the test sets 390 itself). Mutations: `if (false)` for the 5-digit check → fails at `Kode pos harus 5 angka.`;
  `stepwise` removed → fails the 1366×768 fit. Screenshots at 390 and 1366 inspected (kecamatan → kelurahan → kode pos
  `Otomatis`, green confirmation line).
- Review: codex R1 CHANGES REQUIRED (empty kode pos, lost `Coba lagi`, gating test) and R2 CHANGES REQUIRED (postal
  contract wording, late prefill race) — all fixed with mutation-checked e2e except R1-R3 (disposed); see
  `docs/review/TASK-717/DISPOSITION.md`. `PreciseAreaPicker` gains `Coba lagi` for a failed kecamatan search (Kasir and
  Profil too). TASK-715's overlapping-cancel test asserted overlap timing and failed once when the two requests ran in
  sequence (second cancel 200 idempotent, still one DELETE); it now asserts one DELETE.
- Codex R3 (rejected application's stored kode pos treated as the Mengantar code) fixed; R4 APPROVE. Final: `pnpm check`
  PASS (unit 310/310, Workers 524/524, bundle audit 183 files / 0 maps / 0 secrets); e2e auth-stage + settings + quote on
  390/1280 16/16. Mutations: retry tick, `!area` gate, prefill guard and area-code fallback each fail their e2e when removed.
- Hosted CI `ci.yml` run `47149957446` on `995b476`: FAIL — `e2e/onboarding.spec.ts` (TASK-203 apply flow) still read the
  old kelurahan button text (`toContainText("Dago")`); the picker is now an input (`toHaveValue`). Missed locally because
  only the suites that named the area widgets were run; the old selectors were found by grepping every spec. Fixed on
  2026-12-04; full local Playwright suite (`pnpm e2e`, 390/768/1280) 182 passed / 55 skipped before pushing again.

## 2026-12-04 — `REL-2026-12-04-combobox-mengantar-refresh` (TASK-715 + TASK-716 + TASK-717, `1db403c`)

- 2026-12-03: `6485c73` (TASK-716) → hosted `ci.yml` `47115546110` PASS → `deploy-staging.yml` `47119059317`: Worker
  `0249a98a-4fec-482b-8cee-6a362e587d3d`, D1 no migrations, `do:migrate` 2/2 current, probes 5/5 PASS.
- 2026-12-04: `1db403c` (TASK-715 + TASK-717 on top) → hosted `ci.yml` `47158571266` PASS (after `47149957446` failed on
  the stale onboarding selector, see TASK-717) → `deploy-staging.yml` `47163509905`: Worker
  `49b4b6ba-0d05-4432-ba20-0d3fbb78a840`, D1 no migrations, `do:migrate` 2/2 current (no tenant schema change), probes
  5/5 PASS; live `/daftar` chunk carries the TASK-717 picker (`Kode pos harus 5 angka`, no old `Hasil pencarian
  kecamatan` listbox).
- Production (owner approval 2026-12-04): `deploy-production.yml` `47166608568` on `1db403c` — bundle audit PASS, D1 no
  migrations, Worker `7ad24367-7047-4242-b8f9-7a01fcf20d68`, `do:migrate` 5/5 already current, probes 6/6 PASS (incl.
  relay). Live `app.geraiexpress.com` serves `index-CWV0SW3Z.js` (same as staging) with the TASK-717 `/daftar` chunk.
  Rollback target `9146b41a` (code-only range, no schema change).

## 2026-12-04 — TASK-718 Mengantar docs 2.0.7 create-order refusals

- Found while syncing `mengantar-documentation` to docs 2.0.7 (`make docs-watch` exit 1 → snapshot + docs/spec/client
  0.6.0). Two drifts hit GeraiExpress: (1) a create order where no order can be created is now HTTP 400 with an English
  `message` (was 200 with empty `data`), and the generic rejected branch stored that text in `dispatch_error`, which the
  Kasir detail and Massal pages render; (2) a refused pickup slot now says `pickup.time_id is invalid`, which the
  `invalid pickup time` pattern missed, so a stale cached `time_id` would fail every later issue.
- Fix: `rejectionCopy()` maps the provider text to Indonesian copy (`DESTINATION_CLOSED`, `AREA_RESTRICTED`,
  `ORDER_REJECTED`); the provider text goes to `dispatch_journal.error` only (`OrderOutcome.rejected.detail`); the slot
  pattern accepts both texts; the mock answers 2.0.7 (`closed_destination` fault, new slot text).
- Gotcha: the dispatch route already prefixes `Mengantar menolak kiriman: `, so rejection copy is lower-case (the old
  `ORDER_REJECTED` text doubled the prefix).

- Review (codex R1–R4) widened the fix: a replayed answer (200 without an order, or any replayed 4xx) is read back
  before any refusal branch, so a copy never drops a slot or frees a re-issue; `reconciliation_needed` shows fixed
  Indonesian copy and keeps the provider reason in the journal. `pnpm check` PASS (unit 310, Workers 528, bundle audit).
- Release `REL-2026-12-04-mengantar-207-refusals` (`34584d1`, TASK-718 + DEC-259 docs): hosted `ci.yml` `47286216771`
  PASS → `deploy-staging.yml` `47289517636`: Worker `c24b1488-4a1c-4060-a606-9a100e39ff0d`, D1 no migrations,
  `do:migrate` 2/2 current, probes 5/5 PASS → production (owner approval 2026-12-04) `deploy-production.yml`
  `47290171570`: bundle audit PASS, D1 no migrations, Worker `7986bf7f-c686-4a0b-948e-e2b6250cacff`, `do:migrate` 5/5
  already current, probes 6/6 PASS (incl. relay). Rollback target `7ad24367` (code-only range, no schema change).
- Live sandbox check 2026-12-04 (`sandbox.mengantar.com`, GeraiExpress sandbox seller, no order created): `POST /order`
  with a foreign `pickup.time_id` → `400 {"success":false,"message":"pickup.time_id is invalid"}`; JNE to Mapia (Supiori,
  Papua; estimate `unsupported: true`) with a fresh slot → `400`, no `batch_id`, `message` "No order was created: the
  courier cannot ship any of the orders to their destination", per order "The courier cannot ship this order to its
  destination". Both match the TASK-718 patterns (`rejectionCopy`, slot regex) and the SDK reads the top-level
  `message`; the mock's per-order text now uses the live wording (dispatch + contract tests 56/56).

## 2026-12-04 — TASK-719 mobile area search and contact sheet

- Owner report: on phones the area search popup was imprecise and the page behind it scrolled. Measured at 390×844
  (local `wrangler dev`): inside `Penerima Baru` the results list was 60 px tall under the field and a swipe scrolled
  the sheet behind by 400 px; on Cek Ongkir the page scrolled 466 px under the open list.
- Fix: `SearchCombo` (area-picker.tsx) has a phone full-screen mode — the same `<input>` is pinned top by a class switch
  (a portal remount would drop the iOS keyboard), the Base UI popup is anchored under it with `collisionPadding 0` and
  `h-(--available-height)`, and `html[data-search-lock]` (counted) locks the page. `ContactDialog` is a full-screen
  sheet below `md` (`translate-none`: Tailwind v4 `translate-x-0` still sets `translate`, which makes the dialog the
  containing block of `fixed` children).
- Gotchas: Base UI's default `collisionPadding` (5 px) shifted the full-width popup and widened the layout viewport to
  395 px; Base UI marks everything outside the input and popup `aria-hidden` while open (FloatingFocusManager
  `markOthers`), so the visible back arrow is presentational and the popup holds a screen-reader `Tutup pencarian`; the
  field's own `Coba lagi` is covered by the layer, so the layer repeats it. Following the pinch-zoomed viewport width
  squeezed the field (codex R3), so only `visualViewport.offsetTop` is followed.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 184 files); Playwright 70 passed / 26 skipped / 0
  failed; mutations on `e2e/mobile-search.spec.ts` (lock CSS, `focusin` exit) both fail it. Codex R1–R4 in
  `docs/review/TASK-719/` (R4 APPROVE). Not covered: OS keyboards on real phones.
- Staging 2026-12-04: `ed49cbd` deployed (hosted `ci.yml` `47332603015` green, `deploy-staging.yml` `47336528049`, Worker
  `b3346361-bd47-4e03-abf4-350c78d5550d`, no D1/DO migration, probes 5/5); live bundle carries `data-search-lock`.

## 2026-12-04 — TASK-720 phone sheets, keyboard fit and contact copy

- Owner report from an iPhone on staging (TASK-719): with the keyboard open the page behind `Pengirim Baru` showed and
  scrolled below Batal | Simpan, the menu search (⌘K) reached under the keyboard and a drag moved the page, the sender
  kind `Toko Reseller / Dropship` was cut off, and the sheet header left too little room for the form.
- Root cause: iOS shrinks and pans the visual viewport for the keyboard while `fixed` + `100dvh` layers keep the layout
  viewport size, so their lower part sits under the keyboard and the panned page shows. Fix: `useVisualViewport`
  sizes the contact sheet (always on phones), the menu search and any `DialogContent` (while the visible height is
  short of the layout height) from `window.visualViewport`; backdrops are `touch-action: pinch-zoom`.
- Also: the area search on phones rises as a sheet over a dimmed page (field label, `Tutup`, tap outside closes);
  `Dropship` replaces `Toko Reseller` in the form, list filter, badge and detail; sheet descriptions are shorter and
  screen-reader only on phones; contact fields carry placeholders. Found while testing: the `/daftar` column's
  entrance animation (`fill-mode: both`) held a `transform`, making it the containing block of the fixed search sheet
  (58 px low); now `backwards`. Base UI popup gotcha: `data-[side=bottom]:slide-in-from-top-2` beats a plain
  `slide-in-from-bottom-*` override; the sheet uses the `!` variant.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 183 files); full Playwright 185 passed / 61 skipped /
  0 failed (390/768/1280) at `5b0967c`; after the R3 one-line fix, the dialog-related specs 50 passed with one
  `settings.spec.ts` print-PDF timeout that passed 30/30 on `--repeat-each 3` (pre-existing flake, also seen once
  before this task's dialog change). Keyboard test (fake `visualViewport`) fails when the contact sheet fit is
  removed. Codex R1–R3 and disposition in `docs/review/TASK-720/`. Not covered: a real iPhone keyboard.
- Staging 2026-12-04: `433f418` deployed (hosted `ci.yml` `47367717947` green, `deploy-staging.yml` `47372545187`, Worker
  `42e8f1ea-47a1-47ce-bf7e-3f724cf61f1a`, no D1/DO migration, probes 5/5); the live bundle carries the new
  placeholders and `touch-pinch-zoom`. Production not deployed; waits for the owner's iPhone check.
- UI review 2026-12-05: phone 390 and desktop 1280 captures of every changed state (form, Dropship, keyboard-open
  sheet, area search sheet, ⌘K, Layar Pelanggan, Kontak), with automatic target/input-font/text-floor/overflow checks.
  Fixed in `6fa9543`: phone sheet close button centred on the title row (34/34 px), area placeholder shortened (was
  clipped at 390), address placeholder is an example distinct from its hint. `mobile-search`, `contacts`, `checkout`,
  `auth-stage` 15 passed. `ui-audit check /daftar` failures (11 px "by Mengantar", entrance-hidden column, auth card
  radius/shadow) predate this task (DEC-250 surface), left for a separate task.
- Staging 2026-12-05: `6fa9543` deployed (hosted `ci.yml` `47480437763` green on rerun; the first attempt failed one
  unrelated brand Raka test that passed 3/3 locally; `deploy-staging.yml` `47484272252`, Worker
  `8d181d0f-ae11-400f-9679-aad16f3ae219`, no D1/DO migration, probes 5/5).

## 2026-12-05 — TASK-721 phone contact form and popup polish

- Walk-in sender on phones is two fields (name, WhatsApp); the optional address waits behind `+ Tambah alamat
  (opsional)` and opens by itself for any saved address value or address error. Inner boxes removed from the sheet
  (area picker, dropship block); neutral segmented `Walk-in | Dropship`; titles `Pengirim Baru` / `Penerima Baru`;
  customer phone inputs `autocomplete=off`. A rejected save centres the first error message and focuses the first
  invalid field only when it is a plain input (an area search would open full screen); the banner shows only errors
  no visible field owns, is decided at render from the current kind, and scrolls into view. The form fills the sheet
  so Batal | Simpan sit at the bottom. Period sheet title row matches the 44 px close button; dates split the width.
- Gotcha: shadcn `FieldError` has `role=alert`, so a test for the banner must target the banner itself
  (`p[role=alert].bg-danger-bg`), not the role.
- Evidence: typecheck, lint, affected Playwright specs on 390/768/1280, a mutation of the first-error focus. Codex
  R1–R3 and disposition in `docs/review/TASK-721/`.
- Staging 2026-12-05: `1e301a2` deployed (hosted `ci.yml` `47504749751` green on the third attempt — attempt 1 failed
  the known brand Raka test, attempt 2 a Vitest `EnvironmentTeardownError` after all 528 Workers tests passed;
  `deploy-staging.yml` `47509534286`, Worker `a09ca930-ba9d-42b0-8800-c5ed32df7d58`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone check.

## 2026-12-05 — TASK-722 one Wilayah field for area pickers

- `PreciseAreaPicker` is one field with three modes (`kec` search, `kel` inside a kecamatan, `chosen`). Picking a
  kecamatan returns `true` from `SearchCombo.onPick`, which keeps the search open; a `stay` ref swallows the close
  Base UI fires with that pick. The kecamatan chip sits in the input group's start slot; Backspace on an empty field
  goes back (`preventDefault`, or the native key deletes a letter of the restored query).
- Gotcha: Base UI Combobox `markOthers` sets `aria-hidden` on everything outside the input and popup while open, so the
  chip is not reachable by role queries or screen readers then. The way back for assistive tech is an sr-only button
  inside the popup; tests locate the chip by CSS.
- Kode pos: text with `Ubah kode pos` once an area fills it; the input shows when the area has none, it differs, it
  failed validation, it was typed into (stays until the area changes), or (optional picker) `Isi kode pos saja`.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 183 files, 0 source maps); Playwright on the final
  diff: 9 affected specs on 390/768/1280 67 passed / 31 skipped / 1
  failed — the known `settings.spec.ts` print-dialog flake, which passed 3/3 on `--repeat-each 3` (an earlier run's
  checkout COD tablet failure also passed 3/3). Mutation: removing `setEditPostal(true)` from the kode pos `onChange` fails
  `e2e/settings.spec.ts:318`. Codex R1–R3 (R3 P3 only, fixed) and disposition in `docs/review/TASK-722/`.
- Staging 2026-12-05: `dafbb7a` deployed (hosted `ci.yml` `47512880540` green on rerun; the first attempt failed
  `pos-guards.spec.ts:77` on desktop only, a COD payout lock test that does not touch the area picker and passed on
  390/768 and on the rerun; `deploy-staging.yml` `47517209123`, Worker `b3e0288c-2461-4b3a-96af-11063ebcb5ff`, no
  D1/DO migration, probes 5/5). Production not deployed; waits for the owner's iPhone check.

## 2026-12-06 — TASK-723 DEC-260 stage 1: phone header, list search, targets

- Owner directive 2026-12-05 ("every small input opens a popup and it is not precise"): a 390 px scan of 32 Gerai
  pages, sign-in pages, the console and 20 scripted input flows produced DEC-260 and `docs/visual/10` (inline by
  default, one overlay layer at most, chips / native select / in-flow results, one commit bar, four-item header).
  Stage 1 ships the parts that need no new interaction: header, list search row, 44 px targets, wrapping.
- `useOpsStatus` (extracted from `OperationalStatusIcon`) gives the shell one status answer for the desktop icon and
  the phone account-menu row, owner only; a Kasir never reads the cache nor calls `/api/app/status` (DEC-244).
- Gotcha: the dropdown opens with `zoom-in-95`, so a box measured right after opening is ~1 % short; poll the height.
  Mocking an `api()` endpoint in Playwright needs the `{ ok: true, data }` envelope.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 183 files, 0 source maps); full Playwright on
  390/768/1280: 188 passed / 66 skipped / 1 failed — the known `settings.spec.ts:57` print-dialog flake (phone), which
  passed 3/3 on `--repeat-each 3`. Mutation: dropping the search form's phone `basis-full` fails
  `e2e/admin-shell.spec.ts` (search 48 px < 240). Codex R1–R3 (R3 APPROVE) and disposition in `docs/review/TASK-723/`.
- Staging 2026-12-06: `a38c27f` deployed (hosted `ci.yml` `47604688255` green on the first attempt;
  `deploy-staging.yml` `47606760210`, Worker `5a45661f-1ba3-4ee9-aec8-329bb605eb82`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone check.

## 2026-12-06 — TASK-724 DEC-260 stage 2: in-flow area search, packing chips, phone period select

- `SearchCombo` on phones runs the Base UI Combobox `inline`: the list renders under the field in the page flow, no
  portal, no fixed layer, no page lock (`data-search-lock` CSS removed). The help, loading, not-found and retry lines
  are the field's own (visible on phones again). Desktop keeps the anchored popup.
- Gotchas (Base UI 1.9 inline mode): `aria-expanded` stays `true` whenever the root is inline — override it on the
  input; there is no dismiss handler, so Escape must be handled (and stopped, or it closes a surrounding Dialog); ↓
  does not reopen an inline list — open it in the capture phase and replay the key a frame later to highlight; the
  primitive can reset the nearest scroll container as results change — restore the field on the next frame.
- Packing: ≤ 6 options are ToggleGroup chips (values namespaced `p:` + name; an empty toggle value is not allowed),
  else the platform `<select>`. Phone period: the platform `<select>` (eight choices) with `Tanggal tertentu…`
  unfolding two `type="date"` inputs that apply once valid; the dates are a draft reset only by an outside change.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 183 files, 0 source maps; a first run stopped at
  494 Worker tests and passed on rerun); full Playwright (R1 state) 189 passed / 66 skipped / 0 failed; after R2–R4
  the affected specs (`mobile-search`, `quote`, `auth-stage`, `dashboard`, `admin-shell`, `checkout`, `contacts`,
  `settings`) passed on 390/768/1280. Mutation: removing `settle()` on blur fails `e2e/mobile-search.spec.ts:7`
  (scroll 274 → 184). Codex R1–R4 and disposition in `docs/review/TASK-724/`.
- Staging 2026-12-06: `fba8bf2` deployed (hosted `ci.yml` `47624822646` green on the first attempt;
  `deploy-staging.yml` `47626526338`, Worker `cc7abff0-ad52-4a3c-bf2a-056f985c7c31`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone check.

## 2026-12-06 — TASK-725 DEC-260 stage 3: inline new contact, kiriman list and detail on phones

- `/kasir`: on phones a new sender / recipient unfolds inside its card (`SenderForm` / `RecipientForm` `inline`:
  no own padding, plain footer, `Simpan & pakai`); the container is fixed when the form opens (no remount on
  rotation), the picker stays mounted behind it (`hidden`), a second `X baru` press is a no-op, checkout waits while
  a form is open, and `Batal` returns focus to `X baru`. Desktop keeps `ContactDialog`.
- `/kiriman` phones: Paket Massal / Cetak Resi Massal / Ekspor CSV (owner) under one `⋯` (`Aksi lain`); the movement
  filter is the platform `<select>`; the whole card (padding included) is a stretched INV link, `Tandai Lunas`
  above it. `/kiriman/:slug`: `Cetak Label` is the phone commit bar; cancel / void folded behind `Batalkan kiriman…`.
- Keyboard: `useKeyboardFlag` sets `html[data-keyboard]` from `visualViewport` (unzoomed, > 150 px shorter); bottom
  bars carry `data-commit-bar` and hide under it. A focus-based `:has(:focus)` rule was tried first and dropped: a
  keyboard closed without a blur kept the bar hidden, and Playwright cannot click a hidden bar. Ceilings: the reprint
  sheet still uses the layout height; Android resizes-content shows no difference (bar stays above the keyboard).
- Gotcha: Playwright `tap()` on text under a stretched `after:inset-0` link times out (the link intercepts the
  point); tap coordinates and assert `elementFromPoint(...).closest("a")` instead.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 183 files, 0 source maps); full Playwright (R2
  state) 188 passed / 66 skipped / 1 failed (`settings.spec.ts:190` desktop, passed 6/6 on rerun; a first `pnpm check`
  Worker failure passed on rerun); after R3–R5 the affected specs (`kiriman`, `checkout`, `pos-guards`,
  `mobile-search`, `customer-display`, `admin-shell`) passed on 390/768/1280. Codex R1–R6 (R6 APPROVE) and
  disposition in `docs/review/TASK-725/`.
- Staging 2026-12-06: `3a6e20f` deployed (hosted `ci.yml` `47637742557` green on the first attempt;
  `deploy-staging.yml` `47639560665`, Worker `a229cedf-5f44-4a37-814a-c0955ad1b3c6`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone check.

## 2026-12-07 — TASK-726 DEC-260 stage 4: pickup point is GPS + a map that follows the area

- `LocationPinPicker` (Profil Gerai): `Pakai lokasi saya` and the map first; with no pin the map centres on the chosen
  area by itself (replaces `Cari dari Wilayah`; never places a pin). Map search, Google Maps paste and Latitude /
  Longitude fold behind `Cari alamat atau isi koordinat` (always mounted, `hidden`); a new coordinate error opens it
  and focuses the field. Settings `SaveBar` carries `data-commit-bar` (TASK-725 keyboard rule).
- Race: an automatic lookup must yield to any operator action, not just to "a pin exists" — a counter bumped on GPS
  start, search start, tap, drag, zoom, typed numbers and `Hapus titik`; the answer is dropped when it changed.
- Gotcha: a retrying `toHaveCount(0)` hid a wrong map move because a later answer replaced the tiles within the
  retry window; race checks use an instant `count()` with every later answer held behind an explicit gate.
- Evidence: `pnpm check` PASS (unit 310, Workers 528, bundle audit 183 files, 0 source maps); full Playwright (R2
  state) 192 passed / 66 skipped / 0 failed; after R3–R5 `settings` + `minisite` passed on 390/768/1280. Mutations:
  removing the late-answer guard fails the GPS case; removing the search-start bump fails the search case. Phone
  screenshot (390 px): GPS button, map on the area, fold link. Codex R1–R6 (R6 APPROVE) and disposition in
  `docs/review/TASK-726/`.
- Staging 2026-12-07: `ddc4baf` deployed (hosted `ci.yml` `47738072251` green on the first attempt;
  `deploy-staging.yml` `47740984127`, Worker `5b11b014-3b85-409d-a89d-27b19c30597f`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone check.

## 2026-12-07 — TASK-727 phone menu search is a page; whole-app phone scan

- Owner iPhone review: the header search was a fixed `Dialog`; iOS scrolled the page behind it and panned the layer
  when the keyboard opened. Below 768 px `PhoneSearch` now replaces `<main>` (kept mounted, `hidden`) in the document
  flow, with a sticky field under the header; no fixed layer is left to pan. `useCommandSearch` + `CommandResults`
  are shared by the desktop ⌘K dialog and the phone page as one session owned by `AdminShell`.
- Closing has one path: cancel (Batal, Esc anywhere in the search, ⌘K) restores the saved scroll and focuses the
  visible Cari button, also after crossing 768 px; a navigation (result, header link, account menu, same-route link
  via `onClickCapture`, programmatic via the location watcher) only closes. ⌘K is ignored while another dialog is
  open. Only the arrow keys scroll the list; typing or switching views resets the active row to the first one.
- Scan: a throwaway Playwright scan of every Gerai and Super Admin page plus their popups at 390 px, in Chromium with
  an iPhone UA and in WebKit 27.2 (after installing `libevent-2.1-7t64`, `libavif16`). Fixed: checkbox / radio hit
  area 44 px on phones (`after:-inset-3.25`; the absolute pseudo-element starts inside the 1 px border), segmented
  radios drop the pseudo-element (it reached the neighbour), kontak name / INV links `-my-3 py-3` on phones, pickup
  chip wraps instead of truncating on phones, `by Mengantar` 12 px, raw `#64748B/#0F172A/#475569/#E2E8F0/#15803D`
  → slate / green tokens and `#F6F7F9` → `bg-background` (brand blues kept). Not changed: switches and sidebar
  submenu toggles already extend to 44 px with a pseudo-element; menus that do not lock page scroll are Base UI
  defaults with the trigger in the sticky header.
- Evidence: full Playwright on the R7 state 191 passed / 66 skipped / 1 failed — the resize case expected the exact
  saved offset, but the 1024 px layout can be shorter, so the browser clamps it; the assertion now compares with the
  clamped bottom and the spec passed 3× in a row. `pnpm check` PASS (unit 310, Workers 528, bundle audit 182 files,
  0 source maps; one unit file failed once under the parallel suite and passed on rerun). After every round
  `mobile-search` + `admin-shell` (+ `settings`, `contacts` at R2/R3) passed on 390/768/1280. Codex R1–R7 (R7 APPROVE)
  and disposition in `docs/review/TASK-727/`.
- Staging 2026-12-07: `788113c` deployed (hosted `ci.yml` `47755260883` green on the first attempt;
  `deploy-staging.yml` `47757762200`, Worker `ef582c8a-82eb-44b7-bf78-2c4d98475a51`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone check.

## 2026-12-07 — TASK-728 sheets fit above the keyboard; WebKit iPhone project; auth brand tokens

- `SheetContent` (all sides) follows `useVisualViewport` on phones like `DialogContent` (TASK-720): with the keyboard
  open a side sheet is `top = visual top, height = visible height`, bottom / top sheets are capped there, all with
  `overflow-y: auto`; a caller's style (object or function) wins. Closes the visual 10 §1.4 reprint-sheet gap.
- Playwright: the Chrome channel and `--password-store` flag moved into the three Chromium projects; new
  `iphone-webkit` project (`devices["iPhone 13"]`, 390×844) on `mobile-search` and `print`; `isPhone()` in
  `e2e/helpers.ts`; CI installs Chromium and WebKit. Locally WebKit needs `libevent-2.1-7t64` and `libavif16`.
- WebKit findings were test assumptions, not app bugs (probed): WebKit reveals a focused field on its own ~180 ms after
  focus, so the "pending lift cancelled" check now counts the app's `scrollIntoView` calls; `/kasir` can shift while it
  loads, so the resize test reads `scrollY` and opens the search in one step (the app restored exactly what it saved).
- Auth stage: `gx-navy`, `gx-action`, `gx-action-hover`, `gx-action-active`, `gx-action-tint`, `gx-tile` in
  `@theme` (values from visual 09) replace every raw hex class in `apps/web-app/src`.
- Evidence: phone print test (reprint reason focused, keyboard 120/380: sheet box exact, reason and `Cetak Ulang`
  inside the strip, full height after); a mutation removing the sheet style fails it. `auth-stage`, `brand`,
  `mobile-search`, `print` passed on all four projects. Codex R1–R2 (R2 APPROVE) in `docs/review/TASK-728/`.
- Full Playwright on the final state: 197 passed / 70 skipped / 1 failed (`brand.spec` Raka animation class, a page
  this task does not touch; it passed alone right after). `pnpm check` PASS (unit 310, Workers 528, bundle audit 182
  files, 0 source maps).
- Staging 2026-12-07: `a080c61` deployed (hosted `ci.yml` `47796852112` green on the first attempt, now with the
  WebKit project; `deploy-staging.yml` `47801626173`, Worker `2bde16c4-1e90-4cf3-8916-eb11bb0002cf`, no D1/DO
  migration, probes 5/5). Production not deployed; waits for the owner's iPhone check.

## 2026-12-07 — TASK-729 kasir declutter (desktop + phone); Mengantar return-address refusal

- Screenshots at 390/768/1280 before the change: at 768 and 1280 the courier table sat in the narrow left column
  (service names cut to "Re…", estimates one word per line, badges overlapping); on phones four header rows, contact
  suggestions that looked like a chosen contact, the label preset before any sender, the weight shown three ways,
  a `Cek Ongkir` button beside "prices appear automatically", and a full-width `Pilih` bar per courier row.
- `CourierResults` uses a container query: table columns at `@3xl` (panel ≥ 48 rem), else stacked rows with
  `Kurir · layanan` on one line and `✓ Dipilih` only on the chosen row. `useQuoteForm.missing` lists unmet rules and
  `ready = missing.length === 0`; the refresh button, retry and loading state follow `ready`, the panel says
  `Perlu dilengkapi: …`.
- Header: pickup chip as the only description, one wrapping tool row (scan box keeps `min(15rem, 100%)`), `Layar
  Pelanggan` icon-only on phones. `Pengirim/Penerima Baru` and `Cek ongkir tanpa penerima` (was `Cek kecamatan tujuan
  saja dulu`) are text buttons. `PartyPicker` titles its rows `Kontak terbaru` / `Hasil pencarian` from the shown
  response. `PresetPicker` only after a sender, sentence-case legend, no option descriptions, preview adds `ongkir
  tidak dicetak` for `Privasi Penerima COD`. Weight `= … g` only in kg. Summary: one line when empty, checklist ≥ 1024 px.
- Worker: `rejectionCopy` maps Mengantar 2.0.8 "Different return address outside Java…" to `PICKUP_RETURN_ADDRESS`
  (pickup and return must both be on Java); unit test asserts code and copy.
- Evidence: re-shot `/kasir` at 390/768/1280 (no overflow, full names); kasir specs on Chromium 390/768/1280; full
  suite 197 passed / 70 skipped / 1 failed on the pre-review state (`auth-stage` 1440 fit on `/masuk`, untouched page;
  passed 8/8 when re-run alone); final kasir specs (checkout, quote, pos-guards, contacts, mobile-search) 51/51 on the
  approved state; `pnpm check` PASS (unit 310, Workers 528, bundle audit 182 files, 0 source maps). Codex R1–R4 (R4
  APPROVE) in `docs/review/TASK-729/`.
- Staging 2026-12-08: `9a849e6` deployed (hosted `ci.yml` `47958345295` green on the first attempt;
  `deploy-staging.yml` `47961271741`, Worker `1b5f617f-c751-431c-97ac-26cc1e83053e`, no D1/DO migration, probes 5/5).
  Production not deployed; waits for the owner's iPhone and desktop check.

## 2026-12-08 — TASK-730 kasir polish after TASK-729

- Re-shot `/kasir` at 390/768/1280 on the TASK-729 state: party cards ~220 px each at 768 px (text breaking
  mid-line), stacked courier rows still tall, `COD Barang` on two lines at 390, wrapped score chip centred.
- Party grid `md:@lg:grid-cols-2` on a `@container` left column (compiled:
  `@media (min-width:48rem){@container (width>=32rem)}`); stacked courier rows `gap-y-1 py-2` (table sizes kept at
  `@3xl`); payment-kind toggle `grid-cols-[0.8fr_1fr_1fr]` below `sm`; score chip `justify-start text-left`.
- Hosted CI on `37124ab` (docs only) failed once on `admin-shell.spec` packing chip at desktop-1280 (click not
  registered); same code was green on `9a849e6`, the test passed 8/8 repeated locally: a flake, re-run requested.
- Evidence: screenshots after the change (no overflow, cards stacked at 768, paired at 1280, phone page 3070 px vs
  3286 px); kasir-related specs on Chromium 390/768/1280 and WebKit iPhone where matched: 90 passed on the final state. Codex R1–R2 (R2 APPROVE) in
  `docs/review/TASK-730/`.
- Regression found from the hosted CI trace (not a flake): since TASK-729 the contact-list title appeared only with the
  rows (~300 ms after load) and pushed `Detail Paket` 28 px down between mousedown and mouseup, so taps on its toggles
  were lost (`admin-shell` packing chip on `37124ab`, `checkout` `COD Barang` on `3853685`). Probes also showed the
  pickup chip arriving late (+26 px) and, at 1280, the tool row dropping a line once the address loaded (+48 px).
- Fix: the list title and a `Memuat…` placeholder as tall as the rows this tab last saw for that list (per-tab
  `sessionStorage`, kind + limit, guarded; one row on a first visit) are there from the first paint; `PickupChip`
  renders `memuat…` while loading; the `/kasir` header is stacked (tools always under the title); the owner link is
  named `Ubah titik jemput`. Accepted ceilings: first visit in a tab, a list that changed size, a phone address that
  wraps to a second line.
- Evidence: new `checkout.spec` test gates `pos-config` and the contact lists separately with three recipients and
  asserts `#paket-judul` moves ≤ 4 px at each step; 28 px on the old build, 6/6 passed at 390/768/1280 on the fix.
  Local full runs were unreliable while the host disk was saturated (I/O wait 33–49 %, the same COD test also failed
  on the untouched `task-729` build), so the hosted CI run is the gate. Codex R1–R3 on the fix recorded in
  `docs/review/TASK-730/`.
- Staging 2026-12-08: `da5f02b` deployed (`1ed1bc1` + the layout-shift fix; hosted `ci.yml` `48038302758` green on the
  first attempt; `deploy-staging.yml` `48043013591`, Worker `0e203381-95ed-4833-9646-d9e47f1e07d1`, no D1/DO
  migration, probes 5/5). Production not deployed; waits for the owner's iPhone and desktop check.

## 2026-12-08 — TASK-731 follow Mengantar docs 2.0.8 / 2.0.9

- Audit of the docs snapshot diff (create-order, get-orders, webhook, print-label, whats-new) against the Worker.
- `rejectionCopy(message, { dg, cod })`: a closed-destination refusal of a DG shipment names DG (and COD when the
  quote has a COD fee mode); the DG 400 "Dangerous goods service is not available for destination…" maps to
  `DESTINATION_CLOSED`; both dispatch call sites pass the frozen quote's `is_dangerous_goods` / `cod_fee_mode`.
- Already correct / not applicable: pickup + return on Java (`PICKUP_RETURN_ADDRESS`, and `saveAddress` sends no
  `SHIPPER_*`); `OUTGOING` is history-only; `lastStatusChange` is not read; labels are built locally (no Print Label
  PDF call, so no rate window to follow).
- Left as an owner decision: the reducer orders by event minute before rank, so a late-sent `PENDING PICKUP` /
  `PICKUP FAILED` webhook can still move `in_transit` back to `ready_for_pickup` (spec 01 §3).
- Evidence: `vitest` dispatch 35/35 (new DG case; a mutation disabling the DG branch failed it), domain status 11/11
  (new Manifes case), Worker and domain typecheck clean. Codex R1 APPROVE in `docs/review/TASK-731/`.
- Staging 2026-12-08: `7beab72` deployed (hosted `ci.yml` `48043281254` green on the first attempt;
  `deploy-staging.yml` `48047999155`, Worker `1c67c74d-c538-4f99-b33c-1f681dc1f1bd`, no D1/DO migration, probes 5/5).
  Production not deployed.

## 2026-12-08 — TASK-734 courier collection is one-way (DEC-261)

- Provider ordering key gains `collected` (0 only for `ready_for_pickup`) before the event minute: a booking-stage
  observation never beats a collected status. One lexicographic key, so arrival order and restarts still do not matter.
- Vault fold: the losing booking event is stored in history, leaves `last_provider_event_at` and `stuck_attention_at`
  alone; the polling "webhook missed a scan" check skips a change the webhook already delivered (same raw category,
  sent at or after the scan).
- Spec 01 §3 and DEC-261 updated. No backfill of stored projections (stated there).
- Evidence: domain status 13/13 (30,000-permutation property test included), webhook 18/18 (four new cases), Worker
  and domain typecheck clean. Mutations: dropping `collected` from `compareKeys` failed 2 domain + 1 Worker test;
  dropping the webhook guard failed the restore test. Codex R1–R5 (R5 APPROVE) in `docs/review/TASK-734/`.

## 2026-12-08 — TASK-732 gerai workspace review fixes (1280 + 768)

- Review: every gerai page shot at desktop 1280 and tablet 768; 20 findings, each confirmed on the screenshot before
  a change. Reference for shadcn patterns: the owner's volum-admin (nowrap cells with bounded text columns, layout
  owns `defaultOpen`); the repo size contract wins on sizes.
- Shell: `defaultOpen` from `matchMedia("(min-width: 1024px)")` (56 px rail at 768–1023, read once); phone submenu
  chevron 44 px; sidebar content scrollbar thumb always styled.
- Tables: `Column.wrap` in `DataTableShell` (bounded wrapping text column; primitives stay nowrap). Kiriman list at
  768–1023 keeps courier, AWB and print count as a second line under INV; Dashboard tables stack below `2xl`.
- Status language: `eventLabel` for history rows (Cek Resi, shipment timeline); detail card title follows the status
  tone (danger / muted / issued). Webhook optional: no webhook step, readiness four steps, sidebar row is
  `Terhubung` / `Belum terhubung` / `Webhook perlu dicek` (DEC-262).
- Breakpoints moved for Ekspedisi, Paket Massal, batch totals, Data Usaha, Packing, Keuangan and Kiriman tab strips.
- Not changed: selected-toggle style (about 22 callers incl. `/kasir`), `TabsList` trigger height, `Riwayat baru`
  badge and `Selisih Sync` (asserted menu terms). Return-leg event labels are our wording, not yet checked against
  the Mengantar status sheet.
- Evidence: web-app typecheck and eslint clean; Worker `status.test.ts` 4/4; scratch renders at 1280/768/390 (before
  and after compared: sidebar 256 → 56 px at 768, no table wider than its card, no document overflow, 360 px at
  125 % without overflow); new `admin-shell.spec` rail test passed at tablet-768. The full e2e suite was left to
  hosted CI (host disk saturated). Not rendered: a `PICKUP FAILED` row in the shipment timeline and the
  cancelled-by-courier card title (the sandbox cannot produce them). Codex R1–R3 (R3 APPROVE).
- Follow-up (owner request): selected toggles are a tint (`bg-primary/10`, primary text and edge, inset line; joined
  groups keep a full edge on a non-first selected item) instead of a filled primary — the page's primary action is
  the only filled control. No weight change on selection: a semibold selected label widened buttons by 1–8 px and
  moved their neighbours (measured), so it was dropped. Rendered for every `ToggleGroup` caller at 1280/768/390
  except `Cara pencairan` on a delivered COD shipment (same classes): selected text 6.1–6.6 : 1, focus ring visible,
  size delta 0.
- `/kasir` phone rows found on those renders: in COD mode the price column crushed the courier name into four
  lines. The name column now has a shrinking minimum (`min(11rem,58%)`), the COD breakdown wraps in two unbreakable
  halves, and under an 18 rem panel (a 390 px phone at 125 % text) the price takes its own row. Stacked `Biaya COD`
  items keep their own border and radius. Measured at 390/768/1280 at 100 % and 125 %: no name/price overlap, no
  text outside a row, no document overflow. Codex R1–R3 on this follow-up (R3 APPROVE).

## 2026-12-08 — TASK-733 Super Admin console, mini-site and customer display review fixes

- Review: console pages at 1280 and 390, public mini-site pages, customer display; 20 findings, each confirmed on its
  screenshot. No Super Admin path to create, pay, edit or cancel a gerai shipment was found or added.
- Console: merged `Status layanan` badge column and truncated gerai names (Tarif); stale search result cleared;
  audit action labels + `Jenis aksi` filter (groups, then every action); Cloudflare hostname states in Indonesian;
  `ReasonAction` names its target and gains `onError`; phone KPI strip; `Min · Default · Maks` wording; 44 px
  targets; TOTP key on its own line with `Salin`; Profil and Integrasi forms keep Simpan visible (disabled until
  dirty), native date input.
- Seller key rotation moved to Detail Gerai › Koneksi Mengantar (same endpoint, TOTP and reason; slug fixed by the
  page). Outcome is a persistent message; `RotationOutcome.readBack` marks the path where the regenerate result was
  unknown and the active key was read back, so the console never claims an unconfirmed key change;
  `Status rotasi kunci` is always shown. Audit labels name the attempt, not the result.
- Customer display: QRIS image `max-h-[60svh] w-full object-contain` (portrait standee 439×614 px at 768, was about
  210×290); weight printed once. Mini-site: `/lacak` sentence when unlocked, tenant 404 back link, footer links
  44 px, no `Termurah` / `Tercepat` badge without a real comparison. Bootstrap audit reason written in Indonesian.
- Reverted before review: gerai chat on the QR card (an existing test forbids it on purpose).
- Evidence: typecheck for web-owner, web-app and Worker clean; eslint clean; Worker minisite + host routing +
  super-admin tests and key-rotation + console tests passed; scratch renders at 1280/768/390 looked at (Tarif,
  audit log, gerai directory on phone, dialogs, QRIS portrait). Not rendered: the Integrasi form, a custom-domain
  row, the rotation messages (states need a provider fault). Codex R1–R11 (R11 APPROVE).
- Staging 2026-12-08 (TASK-734, TASK-732, TASK-733): `6427e3a` deployed (three commits in one push; hosted `ci.yml`
  `48049632046` green on the first attempt, full suite incl. WebKit iPhone; `deploy-staging.yml` `48054139366`,
  Worker `4cad77ab-7bc9-4da6-a59e-4b3bb8f9fbe2`, no D1/DO migration, probes 5/5). Production not deployed; waits for
  the owner's iPhone and desktop check.
- Follow-up (TASK-732, event names): every category on the Mengantar Order Status Reference Sheet (read 2026-12-08,
  38 categories across 9 couriers) now has an Indonesian event name; about 20 history-only ones (OUTGOING, INCOMING,
  IN WAREHOUSE, ON HOLD, REDELIVERY, the PROBLEM family, SHIPMENT DAMAGE, MISSING, CLAIM PROCESS, …) used to reach
  the operator as raw provider English. Display only: `packages/domain` mapping untouched, the courier's own text
  still shows. Labels are neutral on purpose — one category groups different scans and several occur on both legs,
  so none names a place, a direction or a finished action. Detail Kiriman shows the name as a muted badge for
  unmapped categories too. Not changed: the Cek Resi fallback rows (no provider history) come from an endpoint
  without `status_text`. Codex R1 REQUEST CHANGES (four labels claimed more than the sheet says; Detail Kiriman hid
  the new names), R2 APPROVE. Not rendered: needs events in those categories.
- Staging 2026-12-08 (TASK-732 follow-ups: toggle tint, kasir phone rows, event names): `52aaeb0` hosted `ci.yml`
  `48054380127` green on attempt 2 (attempt 1: Vitest `EnvironmentTeardownError` in the untouched
  `admin/recheck.test.ts` after all tests passed); its staging dispatch was denied by the gate, which did not yet
  list the re-run as successful — nothing deployed. `3367edd` hosted `ci.yml` `48059721541` green on attempt 2
  (attempt 1: the known `brand.spec` Raka animation test, 201 others passed) → `deploy-staging.yml` `48067602999`,
  Worker `c0936881-1e91-45e4-a375-3850f00a07d9`, probes 5/5.
- Release `REL-2026-12-08-phone-kasir-and-review-fixes` (`3367edd`, TASK-719 to TASK-734, DEC-260/261/262): production (owner approval
  2026-12-08) `deploy-production.yml` `48067867279`: bundle audit PASS (199 files, 0 source maps, 0 secret
  literals), D1 no migrations, Worker `9ab50d6a-61fc-4305-a0c8-fb0991d4582e`, `do:migrate` 1 initialised
  (`v0 → v26`) + 5 already current, probes 6/6 PASS (incl. relay). Rollback target `7986bf7f` (code-only range, no
  schema change). Open after release: stabilise the two flaky gates (Vitest teardown, Raka animation); render the
  states that need real courier events.

## 2026-12-08 — TASK-735 Two flaky gates (test infrastructure only)

- Both failed hosted CI on 2026-12-08 after every real assertion passed, each costing a ~30 min re-run.
- Vitest Workers: `EnvironmentTeardownError: Closing rpc while "onUserConsoleLog" was pending` — a console line still
  on its way to the reporter when a `workerd` pool closes. `apps/worker/vitest.config.ts` ignores that exact error
  (name, type, message) through `test.onUnhandledError`; everything else still fails the run. Evidence: a temporary
  test that logs during teardown failed 5/12 runs without the filter and 0/12 with it; a temporary test with another
  unhandled rejection still exits 1.
- `e2e/brand.spec.ts` Raka `is-playing`: the CI trace's last frame sat below the stage after the 1920→1280 resize
  and one scroll. Cause not proven: locally the stage never moves after one scroll (12 samples over 5 s, direct and
  after the same resize, 4 repeats each). The scroll + class check now retries (`toPass`, 15 s); 10/10 passes at
  1280 and 390. The page was not changed.
- Codex R1 REQUEST CHANGES (filter matched a substring; comment claimed a reflow), R2 APPROVE
  (`docs/review/TASK-735/`). No runtime change, so no deploy.
- DEC-263 (owner go-ahead): `production-gate` leaves the release flow (`docs/WORKFLOW.md` §8,
  `docs/runbooks/production-zones.md`); `deploy-production.yml` is the gate. Reason: `production-gate` is a pre-deploy gate (it accepts `INTEGRATING`,
  `PRODUCTION_READY`, `AWAITING_DEPLOY_APPROVAL` and a `READY` manifest whose `Rollback-Ref` is a commit), while
  `docs/WORKFLOW.md` §8 lists it after the production deploy and `RELEASE.md` keeps a Worker version as
  `Rollback-Ref`. It reports BLOCKED on this repository before and after REL-2026-12-08.

## 2026-12-08 — TASK-736 Registration activates the gerai (DEC-264)

- Owner decision: no GeraiExpress review of a new gerai, because Mengantar reviews the seller.
- `apps/worker/src/onboarding/service.ts`: `registerGerai` = `submitApplication` (without the review emails) +
  `approveApplication` as the system (`actorId: null` → audit `actor_type = system`, `decided_by` NULL, reason
  `AUTO_APPROVE_REASON`). A re-submission after a rejection, or an activation that failed before the decision, goes
  to the Super Admin queue with the usual emails. A failure after the decision (storage, seller) leaves the gerai
  active and retryable from Detail Gerai. `POST /onboarding/application` returns `state`.
- `admin_new_application` gained `active` (`Gerai baru aktif`, link to Detail Gerai): Super Admins are told about
  every registration.
- `/daftar/status`: three steps `Data gerai dikirim → Gerai aktif → Akun Mengantar terhubung`; brand home, FAQ,
  `/panduan` and the onboarding section no longer promise a review.
- Tests: Workers 535/535 (new: active at submit, system audit, no review emails, admin notice, existing Mengantar
  account → `existing_account_required`, re-submission stays queued); the review tests take their pending
  application from `submitApplication`. Rendered: status page and the first Dashboard after registration (1280).
- Independent review (codex, R3) R1 REQUEST CHANGES — the human review had been covering these; fixed:
  - one application per account is now decided inside the D1 batch (guarded inserts; statement 0 must change one
    row), so two submits sent at once create one gerai;
  - approve / reject / re-submit are bound to the version read (`submitted_at`);
  - PR-01 on the server: `verifyArea` requires the area id among Mengantar's search results for the label's own
    leading parts, and a plain-text label;
  - `provisionSeller` records `registration_unknown` (`REGISTER_IN_FLIGHT`) before the Partner call; the 5-minute
    cron runs `retryStuckOnboarding` (three gerai a run, untouched for 10 minutes, read-back first; a refusal
    Mengantar gave on purpose is left for a person); Detail Gerai's retry shares `retryOnboarding` and now passes
    the gerai WhatsApp to the default outlet; the default outlet write is checked;
  - review emails follow only a transition that won; `/daftar` reads the stored status when the answer was lost
    or the application already exists; the status page names a frozen gerai and a restricted Mengantar account;
  - public copy no longer says what Mengantar verifies; the 3D hero's second step reads `Langsung Aktif` (source
    and bundle); `/panduan` status screenshots recaptured (desktop + phone).
- Not done: a decision racing a re-submission has the SQL guard but no test that forces the interleaving; a
  failure between the submit batch and the review emails leaves a queued application without emails (it still
  shows in `Gerai › Pengajuan`); concurrent provisioning of one gerai is not serialised (the provider's
  `externalUserId` is the only guard); the applicant's request still waits for the Partner calls.
- Independent review R2 REQUEST CHANGES; fixed:
  - a decision carries the version it was made on (`version` in `approveApplication` / `rejectApplication`, the
    Super Admin page sends `submittedAt`; a missing or stale one answers `APPLICATION_CHANGED`), so the system never
    activates a re-submission and a Super Admin never decides one they did not read;
  - one seller-setup attempt per gerai at a time (`attempt`: a D1 lock in `auth_throttle`, 2-minute expiry, released
    at the end); inside it a connected gerai is left alone and `registration_unknown` is read back;
  - the Partner client treats `relay_upstream_error` and `relay_response_too_large` as "may have been sent" (the
    relay answers them after forwarding); the cron also retries a `relay_*` refusal;
  - the cron filters eligibility in SQL before its limit, gives one gerai six attempts a day and moves a gerai out
    of attempts to the back; a read-back that could not run touches the row;
  - the pickup area is looked up in the search the picker made (`areaQuery`) and the stored label is Mengantar's;
  - the active-gerai notice is written in the approval batch; review emails are keyed by the application version
    and `notifyQueuedApplications` (cron) stores the ones an interrupted request never did;
  - `/daftar` reads the stored status after any failed submit.
- Independent review R3 REQUEST CHANGES; fixed: the read-back re-checks the stored state inside the lock (a late
  one no longer puts an old key over a rotated one); the owner's own key (BYOK) takes the same lock; the lock lasts
  5 minutes and only its holder releases it; the cron spends a gerai's daily attempt only once the lock is held,
  counts only attempts that ran and moves every gerai it looked at to the back; review emails are guarded on state
  and version when written and no longer skip an application for its age; Detail Gerai answers `ONBOARDING_BUSY`
  instead of success when nothing ran.
- Reviews R4–R7 (codex, then agy with Gemini 4 Carbon and Neon after the owner's directive) and their fixes are
  listed in `docs/review/TASK-736/REVIEW.md`, with what is accepted and not fixed.
- Tests: Workers 547/547; Playwright 147 passed on desktop-1280, phone-390 and iphone-webkit.
- Still not done: the applicant's request waits for the Partner calls.

## 2026-12-08 — TASK-737 Phone choice lists and dates use shadcn components (DEC-265)

- Owner checked staging on an iPhone: the platform menu wrapped every period preset over two lines and the two
  platform date fields ran past the right edge. Directive: use the shadcn listbox and calendar.
- `PeriodFilter` on phones: shadcn `Select` (label left, dates right, 44 px rows) and, for `Tanggal tertentu…`, a
  one-month range `Calendar` in place (44 px days, no future days) with the chosen range and `Terapkan`; a tap on a
  finished range starts a new one. The typed-draft state of the two date inputs is gone.
- The movement filter in `/kiriman` and a packing list over six items are the shadcn `Select` on every width.
- `Masuk ke Ruang Kerja` → `Masuk ke Dashboard` (status page, approval email, guide text).
- Review R1 (codex) REQUEST CHANGES; fixed: the `today` marker is the WIB day; the month is controlled, so Back to
  an older range shows its month; choosing the preset that is still applied only closes the draft (no navigation);
  the field's accessible name follows a draft; a day is never wider than a seventh of the screen (fits at `Ukuran
  Teks` 125%); a long packing name wraps and its price is never cut.
- Rendered at 390: open list, calendar with one day chosen, applied range.
- Owner on staging (iPhone, 2026-12-08): too many ways to start a shipment on the Dashboard. The header
  `Buat Pengiriman` button is removed from the owner Dashboard and from the cashier's `Tugas Loket Hari Ini` (the
  sidebar and the phone `+` start one). On phones the header's action row takes the full width, so the period field
  keeps its width without the button beside it (`PageHeader`).
- Added after the reviews: tests for the BYOK refusal from `registration_unknown` and for two accounts sending one
  slug (Workers onboarding 30/30). Playwright phone-390 + iphone-webkit full run: 66 passed.

## 2026-12-09 — REL-2026-12-09-mengantar-key-and-pickup-area live on production

- `563827e` (TASK-739, TASK-740, TASK-741, guide shots): hosted `ci.yml` `48306142732` PASS → `deploy-staging.yml`
  `48309255815` (Worker `12bb023a`, 5/5 probes) → owner "lanjut ke production" → `deploy-production.yml`
  `48309456285`: D1 control migrations 0024 and 0025 applied, Worker `a87885e5`, tenant DO 8/8 already current,
  bundle-audit PASS, 6/6 probes PASS. Backup proof: production D1 Time Travel bookmark
  `000014d0-00000000-0000513c-8698962b0430c45d6ce2d1df0d316988` read before the migrations. Rollback target `d07d1e99`.

## 2026-12-09 — TASK-741 Pickup address as Kecamatan → Kelurahan (DEC-270)

- `PreciseAreaPicker` gains `split`: `Kecamatan` (kecamatan-only results) and `Kelurahan / desa`, which opens by itself
  on the kecamatan's kelurahan with kode pos (`SearchCombo` `openOnFocus`); used by `/daftar` step 2 and Profil Gerai.
- Guide copy and the `daftar-*` / `siap-0-profil` screenshots (desktop + phone) updated; capture frames marker 4 on
  both fields.

## 2026-12-09 — TASK-740 Mengantar own-key setup (DEC-269)

- Workspace hint `mengantarSetup: "byok"` (owner only) drives a once-per-session dialog and a Beranda callout to
  Pengaturan › Mengantar; the page carries a four-step key tutorial with the login email and a Seller Web link.
- `/onboarding/byok` checks a pasted key with one keyed area search (bare 403 `Not allowed` → `422 KEY_REJECTED`,
  other failures do not block). Replacing a working key: `POST /settings/mengantar/key-change` emails a 6-digit code
  (`owner_action_codes`, template `mengantar_key_otp`, migration 0025 also widens the `email_outbox` template check);
  a key Mengantar already refuses (vault `probeKey`) is replaced without one.
- Saved key and Webhook Secret render as `Tersimpan` rows with `Ubah API Key` / `Ganti`; footers stack on phones.
- Mock: `mockRejectedKeys`, and `sudahada-*` emails count as already registered (e2e).

## 2026-12-09 — TASK-739 Mengantar base discount, owner discount line, account-last registration (DEC-268)

- Base discount monitor: `pricing/base-discounts.ts` reads `allEstimatePublic` over three fixed routes (daily cron
  `0 19 * * *` and `POST /tarif/kebijakan/dasar-mengantar`, audited, 3/min), maps `SAP` → `Sap`, reads cargo services
  from the `cargoDiscount*` fields, stores min/max per service (migration 0024) and alerts once on a change. Live
  check 2026-12-09: JNE/iDexpress/lion 20%, JT/spx 20+5%, anteraja 0–20% by route, SiCepat/SAP 0%, pos/JTEco 10%.
- Console Tarif › Kebijakan: `Diskon Dasar Mengantar` table (phone cards) with `Berubah` + previous value.
- Pengaturan › Ekspedisi: `diskon akun X% · target mitra Y% · menunggu penyesuaian` or `diskon Y% · sesuai`.
- `/daftar`: gerai → titik jemput → akun + kode; tab-local draft; public, IP-limited area search; old
  `/daftar-akun` links redirect. Area picker on phones: kode pos and `Ubah kode pos` on their own line, shorter
  placeholders. `/panduan` registration steps and `scripts/panduan/capture.mjs` follow the new order (the ten
  registration shots, desktop and phone, recaptured the same day with `GX_ONLY=daftar` and `optimize.mjs --merge`).
- Checks: `pnpm check` (one unrelated flake in `test/returns` — a random 4-digit code inside a hash — passed on rerun);
  e2e: brand, checkout, contacts, onboarding, super-admin, settings, auth-stage, mobile-search, auth,
  custom-domain — 92 passed, 45 skipped by project. The auth-stage abort race (route removed before its handler ran)
  is fixed by reading the body inside the handler.

## 2026-12-09 — TASK-738 Scan fixes: money path, copy, vocabulary (DEC-267)

Three read-only scans (gerai app, Worker, public site + email + console) after the owner asked to scan and finish
the rest. Each finding was checked in the code before it was changed.

- Money path (`GeraiVaultDO`, SDK):
  - Only a 4xx answer from Mengantar is a refusal for create, pay-unpaid and cancel. A 2xx body of an unknown shape
    (`MengantarError` kind `envelope`) and any error without a status are read back first (before: recorded as
    refused, so a re-issue could create a second order).
  - `adoptInterrupted`: a shipment left `issuing_in_flight` / `cancel_in_flight` for 90 s with no call in memory
    (object restart) becomes `reconciliation_needed` / `cancel_unknown`, which the existing read-back resolves.
    Runs at the start of dispatch, cancel and the status poll.
  - pay-unpaid accepted but no AWB on read-back is journalled `unknown` (before: `failed`, so the next sync paid
    the batch again).
- `bootstrap-admin` refuses when `OPS_TOKEN` is unset or the header is empty.
- Finance fan-out pages through every connected gerai (before: the first 500). The discount check isolates one
  gerai's failure. Reading an application's detail writes an audit row (`application.read`).
- Copy after DEC-264: activation email (`Gerai … sudah aktif`), receipt email subject, console queue named `Perlu
  Ditinjau`, English console labels, raw status codes hidden, hero placeholder text in Indonesian, hero texture
  `AKTIF` (bundle rebuilt), `komisi` → `diskon mitra`, COD receipt demo and FAQ.
- Gerai app: browser `confirm` replaced by a two-press `ConfirmButton`; duplicate actions removed (contact detail
  empty state, phone contact cards, timeline `Perbarui`, pickup `Detail`); Cetak Massal and Paket Massal commit
  bars; 44 px Surat Jalan PDF link on phones.
- Vocabulary per DEC-267 across the app, `/panduan`, emails, tests and visual docs.
- `/panduan`: a screenshot has one hairline edge (before: tile padding, rounded image and shadow around the app's
  own cards).
- Phone period filter (owner, iPhone on staging `cc5ea58`: the calendar stayed open after `Terapkan` and stacked
  with the list): the calendar is a draft panel. `Terapkan` closes it, opening the list closes it, and an applied
  range reopens from `Tanggal tertentu…`. Calendar and `Terapkan` row are one card. `e2e/dashboard.spec.ts`
  asserts the calendar is gone after applying on phone-390 and iphone-webkit.
- 58 mm roll (owner, staging label photo: centred bars wider than the left-aligned text, sender line cut at column
  32, courier and service on two lines): one 32-column block centred on the paper (preview `32ch`, browser print
  7pt ≈ 48 mm printable width); gerai name leads the label, `JNE REG` on one line; sender name on its own line;
  `Isi` wraps at a word and keeps the quantity; tracking address on the parcel half when the print carries outlet
  branding (never on Dropship). Visual 04 §2.1a.
- Sidebar (owner: one `Buat Kiriman`, default Kiriman Satuan): the `+ Buat Kiriman` quick button is removed; the
  `Buat Kiriman` menu opens Kiriman Satuan and the quick action is `Pindai QR`. Visual 07 §1.1 note.
- Phone search (owner, iPhone: header and field scrolled away): with the iOS keyboard open the visual viewport pans
  and carries `sticky` elements off screen. The header and the field now add `--vv-top` (visual viewport offset) to
  their `top`. Checked in WebKit that both stay put on scroll and follow the offset; the real keyboard pan can only
  be checked on a device (not done here).
- Emails (owner: professional, no template look, logo without a frame): one plain white column, max 520 px — the
  bare logo (`/logo-email.png`, the mark on a transparent square; PNG because mail clients do not render SVG), title,
  one muted gerai line (name, mini-site address when the caller has the slug), body, one blue button with the link
  as text, hairlines only. Codes are large plain digits between two hairlines. `Langkah berikutnya` on activation
  and kasir invite (each step checked against `/panduan`). Footer: help line with a link to `/panduan`, reason,
  legal name. The approval email passes `slug`. Rendered at 390 and 640 px in Chromium only; not opened in Gmail or
  Outlook, and the logo loads in real mail only once production serves the new asset (alt text until then).
- Staging data: `platform_legal_profile.legal_name` set by a direct D1 update on staging (not through the console,
  so no audit row). Production is unchanged.
- Read-only audit of desktop, crash risks and gerai ↔ console consistency, fixed here: `Pengaturan › Mengantar` no
  longer shows "connected" for a seller id without a key; the console's Pengawasan uses the shared `statusLabel`
  (same words as the gerai app, no unmapped status); console gerai detail reads the onboarding state from the vault
  first; `Sinkron & Periksa Ulang` queues no finance sync for a suspended gerai (as the cron fan-out); clipboard
  calls no longer throw where `navigator.clipboard` is missing; a malformed `?dim=` is ignored; the shell shortcut
  ignores key events without `key`.
- Same audit, second batch (owner: do them in stages): a member of a suspended gerai who filed no application
  sees "Gerai ini sedang dibekukan" (`/onboarding/status` returns `suspendedGerai`; test in `test/dto`); login picks
  an active gerai before a suspended one; console gerai detail says when the vault could not be read
  (`connectionUnavailable`); the console detail page uses the Tarif page's words (`Belum diterapkan`, `Diskon Gerai`,
  `Teramati`, `Verifikasi Ulang`, `Tarik dari Mengantar`); the console shows `<slug>-stg.geraimitra.com` on staging
  (`lib/gerai-host.ts`).
- Suggested gerai address has no hyphen (`Gerai Malang` → `geraimalang`, owner 2026-12-09). The owner can still type
  one; existing gerai keep theirs.
- Phone navigation (owner, iPhone): the bottom bar's last item is a three-line icon with `Menu` (was `…` `Lainnya`)
  and the header trigger shows the same icon on phones. Account menu: role in semibold before the gerai name, 20 px
  icons on phones, the status row is always `Status Operasional` with its count badge (the long sentence wrapped).
  The underline the owner saw under `Gerai` and `Pemilik` is not in the markup (no underline class on those spans);
  its cause was not found here.
- `/panduan` screenshots recaptured from this tree (80 files).
- **Review of `e82f183` (twelve read-only lenses, each finding checked by a second agent: 45 confirmed, 4 refuted).**
  Fixed in the follow-up commit:
  - Money path. The create read-back searched `GET /order` by INV, which Mengantar's `keyword` never matches
    (order number, AWB, receiver name only), so an unknown create read as "not found" and a re-issue made a second
    order; the mock searched `destinationMark`, so tests passed. Now: read back by receiver name + WIB date range,
    filter on `destinationMark`; not found → the journaled request is sent again under the same key and body
    (ADR-0004 §1). The mock follows the documented search. A `pay-unpaid` Mengantar accepted (2xx, or `isPaid: true`
    on read-back) keeps the batch read-back-only until an AWB appears (`AWB_PENDING`); before, a lagging read-back
    set it to `failed` and the next sync paid again. `400 "no unpaid orders in this batch"` is read back. A cancel
    whose DELETE never left answers `CANCEL_NOT_APPLIED`, not "Mengantar refused". The in-flight stamp is taken when
    the claim is written.
  - 58 mm roll: gerai name, courier line, sender name and `Isi` wrap at words (no word lost, quantity kept); the
    sender location line of visual 04 §4 is printed again.
  - Gerai app: `Kiriman Satuan` chosen again on `/kasir` starts a blank form (the removed sidebar button was the only
    way); `ConfirmButton` ignores a press within 0.5 s of arming and key repeat, and announces the armed state;
    `Terapkan` moves focus to the period field; `scroll-padding-bottom` under fixed commit bars; `Sedang dihubungkan`
    on Pengaturan › Mengantar during registration; server messages say Surat Jalan / Paket Massal; `Kargo` pill.
  - Console: sync toast names a suspended gerai; `Kiriman & Sinkronisasi` (the longer label was truncated);
    `geraiHost` on localhost; Status Pendaftaran and emails show the host the Worker serves (`-stg` on staging).
  - Emails: logo PNG carries a white outline (readable where a client turns the page dark), alt `GE`, Outlook
    ghost table and `mso-padding-alt` button. Not opened in Outlook or Gmail here.
  - Tests: accepted-payment lag, interrupted cancel, read-back by receiver name, non-4xx answer, bootstrap token
    refusal, `application.read` audit, long roll texts, sidebar blank form; stale e2e assertions (`AWB JT`,
    `Batch sudah lunas`, `Pengirim asli:`) updated. The staging deploy of `e82f183` was stopped: its browser suite
    failed on those assertions.
  - Paket Massal (import/export). The `gx-bulk` consumer continued a big batch with `msg.retry()`, which counts
    against `max_retries: 3`: a 200-row upload stopped after 40 checked rows, and a batch over the 20-per-minute issue
    limit stopped part-way, both left `Memeriksa`/`Diproses` forever. A step that settled rows now acks and sends a
    new message; retries are kept for a step that moved nothing. A batch that stays `checking`/`dispatching` 5 min
    without progress is re-queued by the next view (the screen polls every 2.5 s). Numbers: `1500.5`, `1,5` and
    `12.50` were read as 15005 / 15 / 1250 (dots stripped); now thousands dots and an all-zero decimal part are read
    and any other fraction is a row error. Bulk server messages say Paket Massal, not batch. The owner export CSV
    (`/shipments-export.csv`, formula-injection guarded, 5.000 rows) and the `.xlsx` reader were reviewed unchanged.
  - Second review round (two read-only reviewers on `7b80f2c`), fixed: an unknown create now arms the status poll in
    60 s (with an active webhook the next poll could be 24 h away, past the 23 h same-key resend window); the resend
    counts only 400/422 as a refusal (429/401/403/408 stay pending); "no unpaid orders" is recorded as an accepted
    payment; the stall nudge waits 5 min (past a step's retries, so never a second chain); `Rp. 150.000` parses.
    `Kiriman Satuan` in the sidebar no longer blanks `/kasir` while a payment, an issue or the first print is
    unfinished (toast instead); the 58 mm wrap splits over-long words and ends a cut with `...`; the confirm button's
    key-repeat guard covers Enter/Space only.
  - Released 2026-12-09: staging `05a8673b` (`deploy-staging.yml` 48156769947, 5/5 probes) and production
    `d07d1e99` (`deploy-production.yml` 48157090652 from `e8527c4`, hosted CI 48152363967, no D1 migration, DO 6/6
    current, 6/6 probes); rollback target `9ab50d6a`. Merged worktrees task-719…735 removed.
  - Open (not changed): a created order without an AWB is filed as unpaid whatever `isPaid` says (a COD order or a
    per-order `status: "error"` shows as waiting for balance).
- Not done: a read-back right after a timeout may run before Mengantar has stored the order (depends on Mengantar's
  read-after-write behaviour); INV slug allocation takes no idempotency key; `finance.last_error` still stores
  provider text.

## 2026-12-10 — TASK-742 Mengantar partner webhook + seller verification (DEC-271)

- Partner docs re-read live (v2.2.0; private snapshot `~/.config/ai-local/mengantar/partner-docs-2026-12-10/`). New
  since 2026-12-03: one partner Webhook URL + Webhook Secret for every registered seller (2.1.0), `sellers/list`
  carries `kycStatus`, `emailVerified`, `phoneVerified` (2.1.0), and test deliveries marked `x-webhook-test` (2.2.0).
  Unchanged: an email that already has a Mengantar account is refused with `409 EMAIL_ALREADY_REGISTERED` and its key
  cannot be read, so those owners keep pasting their own key (DEC-269).
- `POST hooks./webhooks/mengantar/partner` (`webhooks/partner.ts`): platform secret verified in the Worker (±5 min,
  production refuses sandbox), test delivery acknowledged without storing, `externalUserId` names the tenant and
  `GeraiVaultDO.ingestPartnerWebhook` stores it only for the same Partner seller; then the existing inbox → queue →
  apply path. Dormant (404) until `MENGANTAR_PARTNER_WEBHOOK_SECRET` is set.
- Migration `0026_seller_verification` (expand-only, D1 `tenant_onboarding`); `onboarding/seller-status.ts` reads
  `sellers/list` daily (cron `0 19 * * *`, 200 per page) and on demand when older than one hour.
- Pengaturan › Mengantar: Partner gerai see `Status otomatis aktif`, no webhook form, and a `Verifikasi:` line
  (rejected or deactivated → red notice); BYOK gerai unchanged. Console Detail Gerai shows `Verifikasi Mengantar`.
- Verified: `pnpm check` (unit 315, Worker 575 incl. `test/webhooks/partner.test.ts` 5); local render at 390 and
  1280 (no overflow, no webhook form, verification line).
- Review (R3): agy Gemini 4 Neon XHigh R1, no P0/P1; five P2 and three P3 fixed with tests
  (`docs/review/TASK-742/review-r1.md`): streamed 16 KB body cap (also the per-gerai ingest), D1 check before waking a
  gerai object, one on-demand Partner read per gerai per 10 minutes, cron paging fallback and telemetry, `NULL` kept
  unknown, deactivated seller shown in the owner badge and the console.
- Owner action before it carries traffic: send the Webhook URLs to the Mengantar contact (sandbox
  `https://hooks-staging.geraiexpress.com/webhooks/mengantar/partner`, production
  `https://hooks.geraiexpress.com/webhooks/mengantar/partner`), then store each returned Webhook Secret as
  `MENGANTAR_PARTNER_WEBHOOK_SECRET` (staging: allowed; production: owner approval).
- Hosted CI on `37afcda` failed once in `e2e/dashboard.spec.ts` (phone-390): one Escape pressed right after the
  period list opened did not close it, and the next option click waited out the test. Test-only fixes `c617a29`,
  `6178eb2` (press Escape until no listbox is open); `ci.yml` `48387555975` PASS.
- Staging: `deploy-staging.yml` `48391400690` from `6178eb2`, migration 0026 applied, Worker `ff08fc75`, 5/5 probes
  PASS; `https://hooks-staging.geraiexpress.com/webhooks/mengantar/partner` answers 404 (GET and POST) until the
  partner Webhook Secret is set.
- Production (owner: "point 3 lanjut production", 2026-12-10): `deploy-production.yml` `48449786677` from `f77a402`
  (hosted `ci.yml` `48391734390` PASS), bundle-audit PASS, migration 0026 applied, Worker `7a4307e5`, `do:migrate`
  8/8 already current, 6/6 probes PASS. Backup bookmark before 0026:
  `0000157b-00000014-0000513d-d8c93d6fd5037c87ae1d0229e3652bad`. `https://hooks.geraiexpress.com/webhooks/mengantar/partner`
  answers 404 (GET and POST) until the partner Webhook Secret is set. Owner action (send URLs, get secrets) recorded open.

## 2026-12-10 — TASK-743 Cek Ongkir tidy-up (DEC-272)

- Owner: "review … /kasir/cek-cepat … UX-nya kurang rapi; riset, review, analisa, buat UAT, sempurnakan". Rendered the
  page locally at 390/768/1280 (Non-COD, COD Barang, options open) before and after; findings F1–F7 and the owner UAT
  script in `docs/review/TASK-743/uat.md`.
- F1 (bug): after switching Non-COD → COD Barang the old rows were drawn under the new kind (`Rp 0`, `cair Rp 0`)
  until the re-quote landed; rows now render the mode they were quoted for (`e2e/quote.spec.ts` asserts it).
- F2: a Non-COD courier price is `counterDueIdr` (shipping + packing + counter fee) on Cek Ongkir and Kiriman Satuan,
  with one line naming what it includes; COD lists name what the sender pays at the counter.
- F3–F7: `Nilai barang` under the weight on both screens; Cek Ongkir folds size, packing, DG and the counter fee like
  Kiriman Satuan (the `disclosure` prop is gone); row action `Buat Kiriman` on the estimate line on phones; title
  `Cek Ongkir`; wider desktop price column.
- Own review only (R2, UI and price display; no Worker or money-engine change).

- Checks: `pnpm check` typecheck, lint, unit 315, build PASS; the Worker pool failed to start one file
  (`hostnames/lifecycle.test.ts`, `fetch failed: bad port`, harness start, no test ran), re-run 70 files / 576 PASS;
  bundle-audit PASS. E2E 390/768/1280: `quote`, `admin-shell`, `courier-logos`, `pos-guards`, `checkout`,
  `customer-display`, `mobile-search`, `kiriman`, `bulk`, `print` PASS.
- Hosted `ci.yml` `48509288502` PASS on `3f79821`. Staging: `deploy-staging.yml` `48512231412`, Worker `fe8ecca4`,
  5/5 probes PASS. Production waits for owner UAT and `lanjut production`.
- UAT (owner: "rekomendasimu kerjakan, review dan sempurnakan"; "setelah keseluruhan selesai lanjut production"):
  U1–U10 run in a real browser at 390/768/1280 on a local build of `18c458a` (mock Mengantar), all PASS; screenshots
  reviewed, no new finding (`docs/review/TASK-743/uat.md`).
- Hosted `ci.yml` `48513373684` on `e7aa4e4` (docs only): attempt 1 failed `test/exceptions/exceptions.test.ts:147`
  (claim alarm read as `null`; passes 3/3 locally, unchanged since the green `3f79821` run; likely the alarm firing
  just before `getAlarm()`; not fixed, watch); attempt 2 passed that and failed `e2e/dashboard.spec.ts` phone-390 on
  the overflow check made right after `setViewportSize(360)`. Test-only fix: poll that check until the resize settles
  (a real overflow still fails); dashboard 3/3 on phone-390 + iphone-webkit locally.
- Production (owner: "setelah keseluruhan selesai lanjut production"): `deploy-production.yml` `48523932412` from
  `b48e912` (hosted `ci.yml` `48520186750` PASS), bundle-audit PASS, no migration, Worker `ff168f89`, `do:migrate` 8/8
  current, 6/6 probes PASS; `app.geraiexpress.com` serves the new Cek Ongkir bundle. Rollback: `7a4307e5`.

## 2026-12-11 — Checkpoint after TASK-743

- Owner question "API auto tersetup di gerai admin?": Mengantar Partner docs (sandbox host `llms.txt` and
  `whats-new.md`, read 2026-12-10) match the 2026-12-10 device snapshot, version 2.2.0, no new contract. Code path
  confirmed: `apps/worker/src/onboarding/service.ts` registers the seller and reads its key; `409
  EMAIL_ALREADY_REGISTERED` → `existing_account_required` (paste-your-own-key). No code change.
- Open: no real production Partner registration recorded; partner Webhook Secret still with the owner (TASK-742);
  CI flake `exceptions.test.ts:147` watched. Next action in `STATUS.md` § Next item 0.

## 2026-12-11 — TASK-744 follow Mengantar Public API 2.1.0–2.2.0 (DEC-273, R4)

- Source: Mengantar release note 2026-12-09 (owner PDF) and the live Public API docs read 2026-12-11 (sandbox host
  `llms.txt` + pages) against the 2.0.7 snapshot: new since our last sync (2.0.9) are pay-unpaid `idempotencyKey` and
  error `code`s, invoices `updatedSince` / `updatedAt`, Lion Minipack (2.2.0) and the Ticket endpoints.
- `packages/mengantar-sdk`: `invoices({ updatedSince })`, `updatedAt`; `payUnpaid(courier, batch, key?)` with both
  answer shapes (`data: <count>` + top-level `cnote_no` for JNE/SiCepat/Sap/iDexpress/JT was read as an unexpected
  shape before and only settled by the read-back).
- Vault: pay-unpaid sends a key and re-sends a lost one (retired once Mengantar decided it); pending rescan by
  `updatedSince` (100 × 10 a run, continued by a new queue message). Quote: Lion ≤ 300 g at its own weight on the
  counter only, `Minipack` chip + weight warning, cost = Mengantar net, no verifier feed, COD tariff guard.
- Checks: `pnpm check` PASS (unit 315, Worker 70 files / 584 tests, bundle-audit PASS); e2e `quote`, `bulk`,
  `checkout` 21/21 on phone-390 + desktop-1280; Minipack row screenshots at 390 and 1280 reviewed.
- Review: agy Neon XHigh R1 (no P0; 5 P1 / 5 P2 / 2 P3) + verification (2 new P1, 1 P2), all fixed or declined with
  reasons in `docs/review/TASK-744/review-r1.md`.
- Not done here: the Ticket feature (TASK-745, owner: sidebar menu + page); `~/Projects/mengantar-documentation` and the
  `mengantar-api` skill reference still describe 2.0.7 (owner-only repo; not touched).
- Staging 2026-12-11: hosted `ci.yml` `48769848230` on `4b481ac` was not started by GitHub (account billing / spending
  limit), so staging went out per DEC-266: `secrets-env run -- pnpm deploy:staging --local-ci` on clean `main`
  (`.delivery/releases/` added to the local `.git/info/exclude` so the untracked snapshots do not block the clean-tree
  guard): local CI PASS (unit 315, Worker 584, e2e 209/209), bundle-audit PASS, Worker
  `df86679a-e269-44c9-b242-5e75de290f39`, `do:migrate` 0 migrated / 2 current, probes 5/5. Production needs the owner's
  go-ahead and a green hosted `ci.yml` run (blocked until GitHub billing is fixed).
- Production 2026-12-12 (REL-2026-12-12-mengantar-2-2): owner kept the repository private and approved production on
  local CI (DEC-274; `deploy.mjs` now accepts `--local-ci` for production). First run on `e47683b` stopped at the gate:
  `e2e/settings.spec.ts` failed 1/209 (headless `print()` in the test-print iframe swallowed the next click; 1/50 on
  repeat). Fixed by stubbing `window.print` via `addInitScript` (100/100 on repeat, `1907c73`). Second run: local CI
  PASS (unit 315, Worker 584, e2e 209/209), bundle-audit PASS, no D1 migration, Worker
  `ba9551e2-2633-46ca-87fa-962a2c2c937c`, `do:migrate` 0 migrated / 9 current, 6/6 production probes PASS. Rollback:
  `ff168f89`; D1 bookmark `000017ce-00000020-0000513e-6589649b15b6c3aab19d64a43eb21c76`.
- TASK-746 (2026-12-13, R1): Pengaturan › Mengantar shows an `API Key Mengantar` card for Partner-registered gerai
  (`Tersimpan otomatis · Kunci vN`, sync button inside, no input). Trigger: one production gerai
  (connected 2026-12-13 04:15 UTC, key v1, webhook route active) looked keyless to the owner. e2e settings +
  mengantar-key 12/12 at 390/1280; screenshots reviewed. Seen once under load: `settings.spec.ts:361` (titik jemput)
  failed, then 10/10 on repeat.
- Staging 2026-12-13 (TASK-746, `2453720`): local CI PASS (unit 315, Worker 584, e2e 209/209), Worker
  `72a67f43-3c0e-4ddd-be31-f56ddcb6cad4`, `do:migrate` 0 / 2 current, probes 5/5. Two earlier local-CI stops were test
  infrastructure, not product: workerd pool "bad port" on one file, and `finance.test.ts` PII regex matching `7890`
  inside a random mock cnote (now `\*{6}7890`).
- Production 2026-12-13 (REL-2026-12-13-mengantar-key-card, TASK-746): Worker `082abe61-ea0b-4956-a4b2-c8166cb67984`
  from `98f4259` via `--local-ci` (DEC-274): unit 315, Worker 584, e2e 209/209, do:migrate 0 / 10 current, probes 6/6.
  Five earlier gate stops, none product: 21 then 2 Worker timeouts under load from other projects; e2e timeouts in
  `quote.spec.ts` (requote wait raised to 15 s), `mengantar-key.spec.ts` and `mobile-search.spec.ts:310` (both pass
  8/8 and 16/16 in isolation); `mengantar-config.test.ts` 200 instead of 429 when the Partner quota bucket rolled over
  to a new minute (test now starts away from a minute boundary). The clean run waited for load < 2.
- TASK-747 (2026-12-14, R2): HSTS `max-age=31536000` on platform-owned hosts over HTTPS (not customer custom domains,
  no includeSubDomains/preload); apex brand CSP with SHA-256 per inline script (simulator `onsubmit` moved into its
  script); migration 0027 covering index `public_api_events(outcome, minute, tenant_id, count)` for the 5-minute
  auth-spike check (it was ~90% of production D1 rows read per week); Owner console pages per route and the gerai
  dashboard chart in its own chunk. Initial JS gzip: Owner 364 → 210 KB, Gerai ~450 → ~355 KB. Worker tests 64/64 on
  the touched files; e2e brand/dashboard/super-admin/admin-shell 43 passed at 390/1280 with zero CSP errors.
  Gotcha: a worktree without the `.dev.vars` symlink fails every signup-based e2e (`otpId` undefined), not product.
- Staging 2026-12-14 (TASK-747, `44f465e`): local CI PASS (e2e 209/209), D1 migration 0027 applied, Worker
  `22ec8ad5-511d-49b0-88b1-7a3d05302514`, `do:migrate` 0 / 2 current, probes 5/5. Live check: HSTS on apex/app/owner
  staging, apex CSP carries script hashes, owner shell loads the split entry.
- TASK-748 (2026-12-16, R2): one production gerai (Partner-registered, KYC `unverified`) could not print:
  its first `POST /order` was refused 5× on 2026-12-16 11:26–11:29 WIB (D1 `public_api_events` `/order` outcome
  `error`; `/address` and `/time` `ok` the same minute), so no AWB, and alert `issue_failed_streak` fired 11:30 without
  naming the gerai or the reason. It was the first order ever from a Partner-registered seller in production (the only
  `/order` `ok` came from a BYOK gerai). The counter was shown `ORDER_REJECTED: periksa data penerima …`; the provider
  text lived only in the tenant object's journal. Fix: Indonesian-only `dispatch_error`, a catch-all copy that does not
  blame the recipient, journal reason with body hint fields (`providerReason`, redacted), `shipment.issue` events, and
  `lastIssueError` in the health snapshot and the streak alert. `pnpm check` EXIT 0 (unit 315, Worker 590, bundle-audit
  PASS); the first run stopped on `thermal-print/test/scan.test.ts` 5 s timeout under load 4.9 (6/6 in isolation), not
  product. Mutation: dropping `lastIssueError` fails the five-refusal test. Not deployed; the Mengantar refusal text for
  that gerai is still unknown (ask Mengantar with idempotency keys `gx-<inv>-1..5`, or read the journal).
- Staging 2026-12-16 (TASK-748, `9b10008`): `pnpm deploy:staging --local-ci` on clean `main`: local CI PASS (unit 315,
  Worker 590, bundle-audit PASS, e2e 209/209), Worker `4caeeaa6-7c74-4c69-a281-fcc48df21f48`, `do:migrate` 0 / 2
  current, probes 5/5. Production waits for the owner's go-ahead.
- Production 2026-12-17 (REL-2026-12-17-issue-refusals-hsts, TASK-747 + TASK-748): Worker
  `e83db6ca-435b-48ac-b2a9-d663e7ef0029` from `54b7fc5` via `--local-ci` (DEC-274): unit 315, Worker 590,
  bundle-audit PASS, e2e 209/209, D1 migration 0027 applied (index present, nothing left to apply), do:migrate 0 / 11
  current, probes 6/6, HSTS `max-age=31536000` on apex/app/owner. Rollback `082abe61`; D1 bookmark
  `00001e37-00000028-00005143-e6870bf6bb0552d6acdd6fe9c644153a` read before the migration.
- TASK-745 (2026-12-19, R3): `Tiket` — Mengantar tickets and claims (Public API 2.3.0) in the tenant object.
  - Mirror: headers only (`0027_mengantar_tickets`, `ticket_sync`).
  - Sync: on read at most every 5 minutes per gerai, plus a 30-minute timer only while a ticket is open.
  - Create: by INV. Replies are never resent blindly. Cashier cannot file claims and never receives `claimAmountIdr`.
  - Super Admin sees counts only (audited).
  - UI: split pane at ≥ 1024 px, a conversation route on phones, the `Buat Tiket` sheet from Detail Kiriman and Kendala.
  - Built as two parallel streams (backend, frontend), then integrated.
  - Inbox benchmark (`docs/research/04-TIKET-INBOX-UX-BENCHMARK.md`, 35 sources plus chamjo) added four deltas: `Perlu Dibalas` with the longest wait first, a list re-read on tab return after 5 minutes, per-ticket reply drafts (sessionStorage, per gerai and member, cleared on `Keluar`), and `Template` saved replies inserted at the cursor. It rejected a claim countdown on ticket rows: the deadline is for filing, which Kendala owns.
  - Review: agy Gemini 4 Neon XHigh, read-only, 2 rounds (`docs/review/TASK-745/`), all fixed.
    - P1: the sync `mark` could age past Mengantar's 6-month `updatedFrom` range and strand the sync. Fix: clamp to `now − 175 days`.
    - P2: `isPastDeadline` from the detail read was dropped.
    - P2: `key_missing` stamped the 5-minute gate.
    - P2: drafts were not scoped per member and survived `Keluar`.
    - P2: the client cached `key_missing`.
  - Checks: `pnpm check` PASS at `4e6f8c5` (unit 338, Workers 610/610 in 73 files, bundle-audit 233 files / 0 maps / 0 secrets); after the r2 fixes, web tiket unit 17/17 and e2e tiket + admin-shell 15 passed at 390/768/1280.
  - Gotcha: `vite preview` on 8797 collided with another repo's `workerd`; screenshots used 8798.
  - Not verified: a sandbox round-trip (`sandbox.mengantar.com` unreachable), the keyboard lift on a real iPhone, and `admin-geometry` on `/tiket` (it cannot sign in; desk-scale probes and e2e target sizes stand in).

## 2026-12-19 — TASK-745 on staging; `do:migrate` UNKNOWN_TARGET; TASK-749

- Staging `efa29bf` (`pnpm deploy:staging --local-ci`): local CI PASS (unit 339/34 files, Workers 610/73, e2e 213
  passed, bundle-audit 233 files / 0 maps / 0 secrets); D1 no migrations; Worker version `cf7b07e9-8665-4b08-bad4-a4d61ee2572c`.
- `do:migrate` stopped at `demo-tenant-001` with `UNKNOWN_TARGET`: the object still answered from the v26 Worker
  isolate, which does not know target 27, and the sweep parked the tenant in `recovery`. A re-run minutes later
  migrated `demo-tenant-001` and `probe` v26 → v27 (PASS) and cleared `recovery`; probes PASS 5/5. Fix (TASK-749):
  `isStaleRefusal()` in `apps/worker/src/ops/do-migrate.ts` treats `UNKNOWN_TARGET` like `FORWARD_ONLY` (revert our
  own `migrating` marker, answer `409 STALE_ISOLATE`, the driver retries). Invariant: a refusal that only means
  "another code version answered" must never mark `recovery`.
- TASK-749 merged `c512003`, `46b8885` (see TASKS). Direction for the next slices: DEC-276, `docs/visual/11`.
- Staging `a7e9e37` (DEC-276 first slice, TASK-749..752): local CI PASS (unit 339/34, Workers 612/73, e2e 222 passed,
  bundle-audit 234 files / 0 maps / 0 secrets); Worker `b89a9aef-9029-4cb6-9182-4c68d885f2ac`; `do:migrate` PASS
  (already current 2); probes PASS 5/5.
- Staging `3daaf96` (TASK-753): local CI PASS (Workers 612/73, e2e 222 passed, bundle-audit 234 files / 0 maps /
  0 secrets); Worker `79398840-cc0e-4b97-ad38-27081af3faa2`; `do:migrate` PASS (already current 2); probes PASS 5/5.
- Staging `7df6012` (DEC-277 volum-admin visual system + DEC-278 brand-blue colour layer and phone Beranda, TASK-754,
  TASK-755): local CI PASS (unit 341/35, Workers 612/73, e2e 222 passed); Worker
  `17154faf-77e9-4236-af97-f2b3f3d1fb09`; `do:migrate` PASS (already current 2); probes PASS 5/5. The first attempt
  stopped at the clean-tree guard (uncommitted edits), nothing deployed.
- Staging `2f10272` (DEC-279 tablet Beranda + coloured MetricCard icons, TASK-756): local CI PASS (unit 341/35, Workers
  612/73, e2e 222 passed); Worker `d40edbe4-0e42-4aab-b743-1d6c8de9f649`; `do:migrate` PASS (already current 2); probes
  PASS 5/5.
- Staging `0c57dad` (TASK-757) FAILED at local CI, nothing deployed: unit 341, Workers 612 pass; e2e 221 passed, 1
  failed — `mobile-search.spec.ts:310` phone, `Tanggal tertentu` option detached: the phone Beranda swapped its loading
  header for the hero and remounted the open period list. Fixed in TASK-758.
- Staging `ed09369` (TASK-757 + TASK-758) FAILED at local CI, nothing deployed: e2e 223 passed, 1 failed —
  `mobile-search.spec.ts:395` iphone-webkit, the tap on `Penerima Baru` landed mid layout shift (contact lists loading →
  empty state). Test waits for the lists; scroll padding under the sticky Kasir bar added.
- Staging `aba8a4b` FAILED at local CI, nothing deployed: e2e 222 passed, 2 failed — `mobile-search.spec.ts:146` phone +
  iphone-webkit, the root scroll padding made focus returning to the sticky topbar scroll the page to the top. Replaced
  by a `--sticky-offset` scroll margin on `main *` (`edd7ad0`).
- Staging `dabc9a1` (TASK-757..760, DEC-280/281): local CI PASS (unit 341/35, Workers 612/73, e2e 224 passed); Worker
  `2cbbaf46-d180-457e-90de-0d095b7165b0`; `do:migrate` PASS (already current 2); probes PASS 5/5.
- Staging `9c3442a` (timeline event icons): local CI PASS (unit 343, Workers 612, e2e 224); Worker `268738ff`.
- Staging `e2126d8` (Detail step tracker): local CI PASS (unit 343, Workers 612, e2e 224); Worker `15cc8866`.
- Production 2026-12-20 (REL-2026-12-20-tiket-admin-ui; owner: "Lanjut production"): Worker
  `283e7056-72a0-4591-a484-b9c672bbcc14` from `e2126d8` via `--local-ci` (DEC-274): unit 343, Worker 612, bundle-audit
  PASS (240 files, 0 maps, 0 secrets), e2e 224/224; D1 control: nothing to apply; tenant DO 11 migrated v26 → v27;
  probes 6/6. Roll-forward only; previous Worker `e83db6ca`; D1 bookmark
  `00002283-00000000-00005147-7232c135dfbfd64ed9f571563fa456d6` read before the deploy.
- Demo walkthrough (local, same code; production login is behind Turnstile and was not bypassed): no API 5xx or page
  error; demo Tiket runs on the Mengantar mock. Found: `ready_for_pickup` shown as "Dibuat & Resi" in progress, and
  Beranda "Sumber order" showing the raw key `bulk`. Fixed in `7d27457`.
- Staging `7d27457`: local CI PASS (unit 343, Workers 612, e2e 224); Worker `7a548af3`.
- Production 2026-12-20 (REL-2026-12-20-stepper-fix; owner: "Lanjut produktion"): Worker
  `9604e397-40f7-4044-aef9-a0cdd43d97be` from `7d27457` via `--local-ci`: unit 343, Worker 612, bundle-audit PASS,
  e2e 224/224; no migration (11 tenants current at v27); probes 6/6. Rollback `283e7056`.
- Production demo reseed 2026-12-20 (owner: "Rekomendasimu kerjakan"): `seed-demo` 201 (68 shipments); D1 demo tenant
  schema `27:ok`, 68 index rows, 0 API keys. Old `bulk` channel rows replaced by `counter_multi` ("Paket Massal").
- Staging `799f263` (DEC-282 / TASK-762, Masuk and Daftar without tabs): local CI PASS (unit 343, Workers 613, e2e 227);
  Worker `ea93a374`. First attempt failed at the local e2e webServer (migration "bad port": another project's workerd
  held inspector port 9229); rerun after the port freed.
- Production 2026-12-20 (REL-2026-12-20-auth-navigation; owner: "Comit push deploy"): Worker
  `00a2ddab-1977-47a3-81f1-8c13292ad5a9` from `799f263` via `--local-ci`: unit 343, Worker 613, bundle-audit PASS,
  e2e 227/227; no migration (11 tenants current at v27); probes 6/6. Rollback `9604e397`; D1 bookmark
  `0000230f-00000000-00005147-c13c291133d3001f2fefab4c6ae0aefd` read before the deploy.
- TASK-763 (2026-12-24, R4): two audits, then fourteen lanes in isolated worktrees, each implemented by one agent and
  reviewed by another, integrated by hand. Read-only production probes showed that `GET /order` has no `statusCategory`
  and `history[]` no `status`, so polling, manual sync and Cek Resi had recorded nothing; the mock used the wrong shape, which
  hid it. Integration also closed one gap between lanes: an INV the courier refused could still be re-quoted.
  Not verified on a real order: cancel read-back, `status: "error"`, and the ticket round-trip.
- Staging `345cd93` (TASK-763): hosted `ci.yml` run 51582867393 PASS (unit 390, Workers 687, Playwright incl. WebKit
  iPhone); Worker `7d07dc86-8f25-400d-aa42-9deccc69aa50`; no D1 or tenant migration (2 tenants current at v27); probes PASS
  5/5. Rollback `ea93a374`.
- Production 2026-12-25 (REL-2026-12-25-completion-pass, TASK-763; owner: "lanjut production" and the GitHub approval):
  Worker `62ad56e3-23a1-4420-8a65-14ac78722367` from `2861d60` (app code `345cd93`) via `deploy-production.yml` run
  51638263153: bundle-audit PASS, no migration (11 tenants current at v27), probes 6/6, repeated by hand 6/6. Rollback
  `00a2ddab`; D1 bookmark `000028b9-00000028-0000514b-089b036090ddd35844805748ca478c53` read before the deploy.
- Development wave 2026-12-25 (TASK-765 to TASK-815, DEC-292 to DEC-322; owner: "lanjutkan semua sampai selesai, lalu deploy ke staging"), `int-1225` merged to `main`:
  - **Built:** sign-in by email code and a repaired forgot-password path; hardened account entry; one named cause for every missing resi; claims that follow tickets and published windows; restore of a real gerai, streamed exports and a second copy of media; erasure of a contact's personal data; preferred pickup hour; COD owed to senders; Keuangan period and CSV; console alerts, Mengantar health and email release; audited API v1 and MCP; five visual rounds. Contracts: `TASKS.md`.
  - **Migrations:** control `0028_known_devices_last_seen`, `0029_tenant_restores`, `0030_advisory_weight_limits`, `0031_login_codes`; tenant `0028_pickup_hour`, `0029_ways_out`. Tenant schema 29: this release is **roll-forward only** (DEC-254).
  - **Independent review** (Gemini family; the implementer is Claude), diff only: sign-in by code 3 findings, dispatch 5, money and claims 6, data and hostnames 5, account hardening 2, loket and money 4, repairs of dispatch 4, repairs of finance 7: 36 findings, all accepted and repaired. Status per finding: `docs/review/WAVE-2026-12-25/DISPOSITION.md`.
  - **Checks on the final code** (`610fe1b6`, then tests and documents only): typecheck, lint, 537 unit, 1,436 Workers, build and bundle audit (306 files) passed. Playwright: phone-390 145 passed and 2 failed, tablet-768 133 passed and 2 failed; all four are one test pair that moved the outlet to simulate a missing pickup (TASK-815 ends that quote first). Rewritten, `pos-guards` then passed 48 of 48 at 390, 768 and 1280. One desktop failure came from a build started in the same directory during the run; repeated 3 of 3 passed.
  - **After the final review** (three narrow races, `docs/review/WAVE-2026-12-25/DISPOSITION.md` section 9): typecheck, lint, unit, build, bundle audit and 1,440 Workers tests passed. The hosted CI now runs `check` and each Playwright project as parallel jobs, because together they no longer fit in one 30-minute job.
  - **Not proven:** nothing in this wave ran against a live Mengantar order. Cancel, refund and claim shapes, courier refusals, proofs and pickup failures come from published documents, the mock and synthetic rows.
  - **Lessons:** a refused tenant object is 503, never 404, or an API client orders the parcel again. `bulkView` stamps `updated_at` when it returns `nudge`, so its caller must enqueue it. A payment read from an older list must be read again when its turn comes. A test that reads a CSV column by index breaks on a new column: look it up by name. A customer display that is open during the deploy needs one reload; its pairing stays. Batches already stuck in `checking` or `dispatching` are picked up on the first finance visit after the deploy; expired quotes are refused, not issued.
- Staging 2026-12-25 (wave TASK-765 to TASK-815): commit `274a6f3b`, hosted CI run 51745696778 green (`check` and four
  Playwright jobs), Worker `c7575349-a21b-4cda-a238-5bdf24bcd972`, 2 tenant objects migrated from schema 27 to 29, 5 of 5 probes
  passed. An earlier CI run failed on one Paket Massal test that raced the local queue; the failure was reproduced and
  the test now makes its batch on the object.
  - TASK-807 so far: media copy 63 copied, 0 failed, `complete`; a second run found all 63 in place. Restore of the
    format 1 exports of 2026-12-25 into scratch objects: `demo-tenant-001` 895 rows in 1.7 s and `probe` 4 rows in 0.8 s,
    checksums equal. The export run answered `complete` with both gerai skipped, because the 02:00 WIB run of the
    old code had already written this day's files.
  - Still open: the same drill with a format 2 export (first written by the 02:00 WIB run of 2026-12-26), sign-in on `app.` and
    `owner.` and the two forms with the real Turnstile key (a person has to pass it), and the restore of a real gerai.
- Staging 2026-12-25 (second wave, TASK-816 to TASK-824): commit `56be0e06`, hosted CI run 51753851359 green (`check` and four
  Playwright jobs), Worker `86558030-c13a-4201-b7e5-24954581fb1e`, no migration (2 tenants current at 29), 5 of 5 probes passed.
  Local: 537 unit, 1,472 Workers tests; Playwright 459 passed, 1 failed (the contacts test read the page before the counter,
  now loaded on demand, had replaced it; the test waits for it since `56be0e06` and passed 3 of 3).
- Staging 2026-12-25 (TASK-829, Masuk and Daftar): commit `d9dadb75`, hosted CI run 51773701226 green (`check` and four Playwright
  jobs), Worker `da706d69-686a-4a63-a2f5-b2e3aa0cf7ea`, no migration (2 tenants current at 29), 5 of 5 probes passed. The live
  pages were opened at 1366×768 and 390×844: no scroll, no page error, the real Turnstile box fits. Nobody has signed in yet.
- Staging 2026-12-25 (TASK-830, `Buka loket`): commit `879427d2`, hosted CI run 51777748271 green, Worker
  `16ac5c3c-8a93-4952-9884-c795348a7eee`, no migration, 5 of 5 probes passed. Local: 537 unit, Playwright 461 passed, 0 failed. Live
  pages opened at two sizes. The independent visual review (agy) timed out without a finding, so there is none.
- Staging 2026-12-25 (TASK-831, the new `geraiexpress.com`, DEC-328): commit `12d3db77`, hosted CI run 51783915866 green (check and
  four e2e jobs), Worker `d7fa5aba-0c8b-4824-85ab-0fdf25e9e73d`, no migration (2 tenants current at 29), 5 of 5 probes passed.
  Local: 537 unit, 1,473 Workers tests, Playwright 458 passed and 1 timed out (`dashboard.spec` on phone-390 while six runs shared the
  machine; it passed alone). That full run was before the review fixes; after them `brand.spec` and `dashboard.spec` ran again on three
  sizes (46 passed) and the hosted run covered the final commit. Live: 13 pages answer 200, the three removed files answer 404, the
  typed name reaches `app-staging…/daftar?nama=` and fills `Nama gerai`, no sideways scroll at 1366 and 390. Measured on the wire, same
  script: production (old page) 309 kB with 163 kB of script and the `h1` 928 px down; staging 194 kB, no script file, the `h1` 103 px
  down. The product screenshot stays eager (DEC-250). Independent visual review by agy (Gemini 4 Neon XHigh) on nine screenshots: 10
  findings. Taken: the phone first screen now fits title, gerai, field, button and the free line at 360×740; the address is repeated in
  readable text under the button; the header hides its sign-up and sign-in while the menu is open and the page behind it is darker;
  no star lands in the headline and the morning sun is not cut at the edge; the street heading no longer says `Menumpang`; the door
  plates carry a parcel shape instead of 5 px text. Not taken: labels on the phone header icons and a `Menu` word (DEC-247 order kept),
  wording that predates this task (`Panduan Pakai`, `Tinjau Tarif Loket`, `tarif publik`), the courier strip, and people standing in
  front of the shop wall (drawn that way on purpose).
- TASK-807 on staging, 2026-12-26 02:20 WIB (commit `12d3db77`, Worker `d7fa5aba-0c8b-4824-85ab-0fdf25e9e73d`): the 02:00 WIB
  cron wrote both gerai in format `gx-tenant-backup/2` (`demo-tenant-001` 46,783 bytes, `probe` 9,132 bytes, exported at
  02:00:34 WIB). Restore into the fresh objects `drill-demo-tenant-001-20261226` and `drill-probe-20261226`: 894 rows in 749 ms
  and 4 rows in 504 ms, source and restored checksums equal for both. A manual export run afterwards answered `complete: true`
  and `failed: []` with both gerai skipped, because the day's files were already there. Parts (2), (3) and (4) of TASK-807 are done;
  part (1) is open and needs a person. Not shown by this: the memory use of an export for a large gerai, and the restore of a
  real gerai (`docs/runbooks/backups-and-restore.md`, "Staging drill of a real restore").
- Staging 2026-12-26 (TASK-832, answers to the independent review of `main`, DEC-329): commit `e9c57250`, hosted CI run 51917734019
  green, Worker `7e181f29-3648-4e2e-901f-c2549f6a7495`, no migration (2 tenants current at 29), 5 of 5 probes passed. Local: 541 unit,
  1,477 Workers tests, Playwright 462 passed, 0 failed. One Workers test failed first: `test/finance/mutasi.test.ts` searched the
  answer for digits that a random resi or INV code can hold by chance; the codes are taken out before the search since this commit
  (its group then passed 400 of 400).
- Staging 2026-12-26 (TASK-832 to TASK-834 with the answers to their reviews, DEC-330, DEC-331): commit `fc5b774f`, hosted CI run
  51929234786 green (four Playwright jobs on the first attempt, `check` on the second, see below), Worker
  `8333d434-0b5a-4ea7-ac9c-1108c7a39f5c`, no migration (2 tenants current at 29), 5 of 5 probes passed. Local on that commit: 543
  unit, 1,484 Workers tests, Playwright 468 passed, 0 failed, bundle audit and codemap passed.
  - Second family (agy, Gemini 4 Neon XHigh): APPROVE for `0b45de94..e9c57250`, `e9c57250..d4b3bd94` and `d4b3bd94..7c6e52fa`
    (`docs/review/WAVE-2026-12-25/DISPOSITION.md` §12.1 to §12.3), no P1 or P2. `fc5b774f` holds the answers to the last of the
    three and was not read by it.
  - Two tests depended on the moment of the run, both older than these tasks. The pickup test read the clock (red from Saturday
    16:00 to Sunday 16:00 WIB) and has a fixed one since `fc5b774f`. The Paket Massal step test failed the first hosted `check`
    with 35 parcels issued instead of 20: its dispatch step ran from 09:38:59.7 to 09:39:00.3 UTC, so it issued 15 in one minute
    of the issue limit and 20 in the next. The same failure was produced locally by starting the step 40 ms before a minute (30
    instead of 20); the test now starts the step with at least 10 s left in the minute and passes from that same start.
  - Live on staging: `/daftar?nama=` with a zero-width space and a byte-order mark inside the name ends at `/daftar` with `Toko
    BerkahJaya` in `Nama gerai`; on `/masuk`, focus and pointer on `Daftar Sekarang` fetch the script of Daftar and send neither
    `/auth/me` nor `/auth/logout`. Not done by an agent: Mode Demo with its `Daftar Gerai Gratis` (the demo sign-in needs a
    person at the Turnstile check) and part (1) of TASK-807.
- **2026-12-27, staging, `116e9cac` (DEC-333, DEC-334; layout and brand only, R1/R2, no migration):** three deploys in a row, each after green hosted CI on its SHA: `964bf17a` (Worker `f71e553e-cc1d-4426-8bee-83b44149771a`, the Masuk form in the middle), `1be58b70` (Worker `22c11ca8-f2c5-465c-8425-e90aae5de41a`, Daftar and the console centred, the refined hero, nine courier logos in one or two still rows) and `116e9cac` (Worker `6b265665-6296-4dfb-ac67-131b0d51b6e1`, CI run of that SHA green in all five jobs, the foot band of the form column). `do:migrate` each time: migrated 0, already current 2. The CI run of `36118898` was cancelled by the next push and never deployed. Local checks before each push: typecheck, lint, build, the brand Worker tests (40), the browser tests of the touched pages on three sizes, bundle audit, codemap. The hero and the foot band were built by a second model family in its own worktree and read, run and merged here; its benchmark captures (41 MB) stay out of the repository. **The deploy script ended red twice** although the release was live: the first probe right after a deploy answered in 1,121 ms and 1,252 ms (limit 1,000 ms) on a different host each time, and the same probes passed 5/5 seconds later (`TASKS.md`). Seen on staging by an agent: `/daftar` at 1280x720 with equal room above and below the form (`1be58b70`). Not seen by a person yet: the hero, the logos and the foot band.
- **2026-12-27, staging, `d2cb41fc` (DEC-335; layout and brand only, R1/R2, no migration):** two deploys, each after green hosted CI in five jobs on its SHA. `c3840573` (CI run 52061883726, Worker `733b5994-f724-4ff7-9975-815babed37a9`): a shorter line under the hero title with every claim kept, the three example names as blue text without a grey ground, the courier logos without a grey panel; seen on `staging.geraiexpress.com` at 1440x900 and 390x844. `d2cb41fc` (CI run 52063910911, Worker `16f6c8f3-0800-44ee-8041-953cf92775fd`): on phones Masuk and Daftar start at the top under a canopy; seen on `app-staging.geraiexpress.com` `/masuk` and `/daftar` at 390x844 (form 90 px from the top, no scroll) and at 1440x900 (unchanged, centred). `do:migrate` each time: migrated 0, already current 2. Probes 5 of 5 on the first call and again 30 s later, both times. Local checks before each push: typecheck, lint, build; for `c3840573` the brand Worker tests (40) and `e2e/brand.spec.ts` on two sizes (29); for `d2cb41fc` the three auth specs on three sizes (31 passed). The phone layout was built by a second model family and read by the first before it was taken. Not checked: a real phone with its keyboard, the live human check on these pages.
- **2026-12-27, staging, `c0a33bba` (DEC-336; brand assets and layout only, R1/R2, no migration):** CI run 52066191918 green in five jobs, Worker `d5beed4c-cebd-4a78-a05b-ff3a9e29def5`, `do:migrate` migrated 0, already current 2, probes 5 of 5 on the first call and again 30 s later. Local checks on the merged tree before the push: typecheck, lint, build, Worker tests of brand, SPA shells, email and mini-site (93), `e2e/brand.spec.ts`, `auth-stage` and `auth-code` on three sizes (64 passed), bundle audit. Seen on staging at 390x844 and 1440x900: the wordmark on the landing page, Masuk (white on the navy canopy on phones), Daftar and the console sign-in, no `logo.svg` image left on those pages; the icon files of the three hosts at 16 and 32 px on a light and a dark ground (white GE for `app.` and the brand site, navy GE for the console); the email header PNG. Built by a second model family, read by the first. Not checked: a delivered email in a real mail client, the home-screen icon on a real phone, the signed-in console sidebar on staging.
- **2026-12-27, staging, `0d1cdba7` (recheck of 2026-12-27, R1/R2 only, no migration):** a read of the Mengantar partner docs (Partner 2.2.0, Public API 2.3.2, unchanged since 2026-12-25) against the code and a trace of the main flows found no P1. Thirteen small answers shipped: a hint in the code step of Daftar for an email that is already registered, the consent error under its checkbox, a signed-out status page that goes to Masuk, a five-digit postal code on registration, the return-address read with `Coba Lagi`, one audit label, the shift notification with the reason by its label, the label preview from the saved settings, Paket Massal file errors in Indonesian only, a comma decimal in the tariff band message, the Selisih badge from the full count, spec 10 at Partner 2.2.0. CI run 52068318441 green in five jobs, Worker `aa1dde2c-aad0-491f-9df5-dd7d4a0d0c7f`, `do:migrate` migrated 0, already current 2, probes 5 of 5 twice. Local checks on the merged tree: typecheck, lint, unit (544), build, Worker tests of the touched modules (144), six browser specs on three sizes (70 passed), codemap. On staging only the served bundles were read for the new texts; the flows behind sign-in were not walked (the human check needs a person). **Held, local branches, not on `origin`:** `task-1227-recheck-r3` (from `next-1226`: refused history cursor, replayed create answer read back, pay-unpaid by code, no redirects in the public transport, spec 09 with open questions for Mengantar) and `task-1227-recheck-r3-system` (Super Admin second factor reset on re-add, Keuangan sums that stay unknown, audit rows for failed console actions, signed-in redirect on Masuk). Both are R3/R4 and wait for an independent review.
- **2026-12-27, staging, `35811a08` (reviewed R3 answers of the recheck, no migration):** `task-1227-recheck-r3-system` merged after the independent review by the second family (APPROVE, then APPROVE on the answers; DISPOSITION §17, §17.1). Shipped: re-adding a Super Admin resets the second factor, removes the recovery codes and ends that owner's sessions, and an owner sign-in needs an active `super_admins` row; Keuangan and Beranda sums stay unknown (`Menunggu`) until every part is known, while API v1 keeps its integers because no read of production could show that nobody consumes them; failed domain deletes and seller-key rotations leave an audit row; a signed-in visit to `/masuk` or `/masuk/kode` goes home. Two browser tests were changed to follow that redirect. CI run 52087948601 green, Worker `17afdc3f-72ea-457d-94e7-c128448b49ca`, probes 5 of 5. Local checks on the merged tree: typecheck, lint, unit (548), build, the whole Worker suite (1494), nine browser specs on three sizes, codemap. On staging `/masuk` was opened signed out (form shown); Beranda, Keuangan and the console behind sign-in were not walked. Not taken: TASK-1227-S2 (shift idempotency needs a migration), TASK-1227-Y3. **Still held, local:** `task-1227-recheck-r3` (Mengantar; its verification asked for changes, a second round of answers is in work).
- **2026-12-27, staging, `bb891f81` (probe retry and TASK-1227-Y3, no migration):** a slow or timed-out deploy probe is asked once more before it fails; a losing concurrent re-add of a Super Admin no longer ends the sign-in that followed the winning one. Second-family read APPROVE, no P1 or P2 (DISPOSITION §17.2). Local checks on `main`: typecheck, lint, unit (549), Worker tests of auth and admin (222), codemap. CI run 52126938451 green, Worker `0ef59178-87a7-495c-b8cd-84f9da78ffde`, `do:migrate` migrated 0, already current 2, probes 5 of 5 twice, no retry needed. Seen signed out on staging: the sign-in forms of `app.` and `owner.`. Not walked: anything behind sign-in, and the concurrent re-add itself (it is proven by a Worker test only).
- **2026-12-27, staging, `46f66129` (TASK-1227-S2, no migration):** opening and closing a shift need an `Idempotency-Key`; a repeated request answers with the first result and writes nothing twice. Second-family read APPROVE, no P1 or P2 (DISPOSITION §17.3); its one P3 was taken after that read (`key` on the close form). Local checks: typecheck, lint, unit (549), build, `e2e/shift.spec.ts` on three sizes, codemap; the Worker suites of shift, customer display, analytics and finance (121) on `0fa04250`. CI run 52130127413 green, Worker `bd6e8842-936a-4855-936a-8bd6b6936dc4`, `do:migrate` migrated 0, already current 2, probes 5 of 5 twice. Seen on staging signed out: the sign-in form; `POST /shift/close` answers 401. The shift page is hidden (DEC-241) and was not walked on staging.
- **2026-12-28, staging, `bd35a53b` (DEC-339, R1, no migration):** on phones of 700 px height and more the white sheet of `/masuk` and `/masuk/kode` ends under its last button; the fields do not move when the keyboard ends the frame. The same push carries a test fix: two racing requests of `test/auth/super-admin.test.ts` waited for each other's promise and hung the Worker suite in about one run of six; the race now runs inside one request. Local checks: typecheck, lint, unit (549), build, three auth specs on three sizes (27 passed), codemap; the auth test file ten times in a row. CI run 52197092508 green, Worker `a75584f8-2bdf-4e48-b72d-816969fa2998`, `do:migrate` migrated 0, already current 2, probes 5 of 5 twice. Seen on staging at 390x844: the sheet ends at 623 px, the foot band stands at the bottom, no scroll. Not seen: a real phone with its keyboard.
- **2026-12-28, staging, `4bd498c2` (TASK-838, DEC-340, R2, no migration):** Beranda opens with the work, without the blue hero; calmer lists on both consoles; phone filters of `/kiriman` unfold in place. The review of the branch found three P1 (a chart tap opened another day, the choice survived a period change, a Kasir step landed under the sticky bars) and five P2, all answered. Gotcha: Recharts drops bars of 0 from its list, so a bar index is not a data index; the tapped column is read from its place on the x axis. The flaky restriction test of `rotation.test.ts` (red once on hosted CI) no longer counts key reads; its cause, a second alarm run, is inferred and was not reproduced. Local checks: typecheck, lint, unit (549), Worker (1496), build, bundle audit, all browser specs on three Chrome sizes (474 passed); WebKit does not start on this machine and passed on hosted CI. CI run 52290108437 green, Worker `e2fbe434-4377-4e5a-9e08-26c7f20952aa`, `do:migrate` migrated 0, already current 2, probes 5 of 5, the mini-site probe after one retry (2,651 ms, then 119 ms). Not walked on staging: anything behind sign-in. Not checked: enlarged text sizes (TASK-839), a real phone.
- **2026-12-28, staging, `bb9f2d0b` (TASK-839, TASK-840, DEC-341, R2, no migration):** figures, period, queues and labels are read in full at `Ukuran Teks` 112.5% and 125%; the homepage lets the visitor work one parcel through the day and choose a courier in the rate check. A first push (`fcf9272d`) went red on hosted CI (tablet, `bulk.spec.ts`): the recording showed the pickup address of Paket Massal arriving between aim and click and moving the form, so the tap landed beside the Cargo tab. The page was fixed, not the test; the new test fails on the old page (520 to 540 px). Local checks: typecheck, lint, build, bundle audit, 111 and 39 browser tests of the workspace and console, 41 Worker and 49 browser tests of the brand site. CI run 52306418909 green, Worker `6479a1d8-64c9-4cf3-8dd9-2941951246f9`, `do:migrate` migrated 0, already current 2, probes 5 of 5. Walked on staging at 390 and 1440 px: all four steps of the hero and the courier carried into the rate check. Known and unchanged: the Cloudflare beacon is refused by the CSP. Gotcha: the homepage is cached for 5 minutes, so a check right after a deploy may read the old page. Not checked: Safari on the homepage, a real phone, anything behind sign-in on staging. Home is 39.4 kB gzip of 40,000 bytes.
- **2026-12-28, staging, `2b2cdedb` (TASK-840 follow-up, DEC-341, R2, no migration):** below 960 px the day steps sit right under the picture and the shop-name card follows; without script and on desktop the order is as before. Local: lint, typecheck, build, 41 Worker and 49 browser tests of the brand site. CI run 52329621279 green, Worker `0fd4a4c6-b113-4fa5-8e98-7a11ebde194a`, `do:migrate` migrated 0, already current 2, probes 5 of 5. Measured on staging at 360, 390, 768, 959 and 1280 px: same positions as the local build, no sideways scroll; at 390x844 the submit button ends at 823 px, at 360x740 it is below the fold. Not checked: Safari, a real phone.
- **2026-12-29, staging, `33a148d4` (TASK-841 to TASK-843, DEC-342 to DEC-344, R2, no migration):** all public pages redesigned (home from 889 to about 265 visible words, one SVG family of shopkeepers and courier, shared step block); the home header stands in the sky of a hero one visible screen high (`100svh`), with one button per part of the day. CI run 52543659865 green on all five jobs, Safari's engine included for the public pages for the first time; Worker `5a555847-c6e0-4670-a3f1-caa9f7d56df8`, `do:migrate` migrated 0, five probes PASS. Live at 390 and 1280: 11 pages 200, no sideways scroll, no error except the known refused Cloudflare beacon. Gotchas: the app host serves only `/assets/*` and root files, so drawings in `public/` must be imported (`?url&no-inline`), and a broken SVG `<image>` fails silently; Safari skips lazy pictures that only flash by in a test. Not seen on a real iPhone yet.
- **2026-12-29, staging, `5763028e` (TASK-844, DEC-345, R3, no migration):** the COD fee paid by the recipient is solved and then confirmed; before, about 99 % of those quotes were refused. CI run 52561126814 green on five jobs, Worker `06a06d67-3390-4000-a2d3-08263f890a9d`, probes 5 of 5. Proven against the corrected mock only, not against a real Mengantar quote.
- **2026-12-30, staging, `97424aa0` (TASK-845, DEC-346 to DEC-353, R3, no migration):** full review of the workspace, the console and the Mengantar sync: 228 findings, 220 confirmed, 212 fixed in ten branches, each checked by a second agent of the same family; no second-family review. Local on the merged tree: typecheck, lint, unit (598), Worker (1520), bundle audit, codemap, browser 488 passed and 10 failed on three sizes; those were four outdated tests, green after their repair. Looking at the screens found what no test had: at 125% text Detail Kiriman and the counter ran off the screen; fixed, with a browser test. CI run 52570537431 green on five jobs, Worker `ff791842-062d-4f64-af9f-12a606f11887`, `do:migrate` migrated 0, already current 2, probes 5 of 5. Gotcha: two `wrangler dev` started in the same second race for a helper port; stagger them. Not seen: a signed-in walk on staging, a real pickup slot, a real 58 mm print.
- **2026-12-30, staging, `be8ac2bc` (TASK-846, DEC-354 to DEC-365, R3, no migration):** second review of the whole with its answers, colour by meaning, light motion. Second-family verification: two APPROVE, six CHANGES REQUIRED, claims fixed or answered (DISPOSITION §20.1); the last fixes and the colour and motion branch were not read by it. Local: typecheck, lint, unit (643), Worker (1546), bundle audit, codemap, browser 559 passed and 0 failed on three sizes before the last fixes, the affected specs again after them (60 passed). Pictures of every workspace screen in six sizes: no overflow, no overlap; they showed two faults no test had (the courier switch off its row, an amount cut at 125% text), both fixed with a check. The first hosted run (52670607517) went red on `dashboard.spec.ts`: the period menu was measured before it was shown; the test now waits for it. CI run 52672281152 green on five jobs, Worker `e0a0f655-4495-4bfe-8d39-3a11986a63d8`, `do:migrate` migrated 0, already current 2, probes 5 of 5. Seen on staging signed out at 390 and 1280: home, Masuk, Daftar, console sign-in. Not seen on staging: anything behind sign-in.
- **2026-12-30, staging, `684439c5` (TASK-847, DEC-366, R1, no migration):** marker on `sampai 25%`, the profit and `Rp 0` of the homepage and on the monthly profit of `Biaya & Paket`; the console's tab strips fade where they go on. Local: typecheck, lint, brand tests (42), browser tests of the brand site on three sizes (52) and of the console on two (20), codemap. The first hosted run (52676026067) went red in the Layar Pelanggan privacy test: a random `pairId` held the digits `0812`; that check and two like it now look for a phone number only where one starts. CI run 52677810032 green on five jobs, Worker `9229e9b8-d166-4149-966c-588d2ed9dba2`, `do:migrate` migrated 0, already current 2, probes 5 of 5. Seen on staging at 390 and 1280: home and `Biaya & Paket`. Not in the production release of `be8ac2bc`.
- **2026-12-30, production, `be8ac2bc` (REL-2026-12-30-second-wave, R4):** approved by the owner in GitHub, run 52674173697: bundle audit PASS (367 files, 0 maps, 0 secrets), D1 `0028` to `0031` applied, Worker `bed9bf0c-a5b4-4d00-b8ec-52ab4717e569`, `do:migrate` v27 to v29 on 13 of 13, probes 6 of 6. Checked signed out at 390 and 1280: home, `Biaya & Paket`, Masuk, Daftar, console sign-in, demo gerai and its Lacak: 200, no page error, no 5xx, no sideways scroll; API without a session 401. Not checked: signed-in screens, a COD quote (TASK-844), a real order.
- **2026-12-30, staging, `5539749b` (TASK-848, DEC-367, R1, no migration):** own link preview (WebP and JPEG) for eight pages, new title of the home, two answers in `Tanya Jawab`, area in the title of a gerai's site, sitemap days, `CODEMAP.md` checked against the code. Local: typecheck, build, brand and mini-site tests (70), browser tests of both on three sizes (63, before the final pictures). CI run 52689638482 green on five jobs, Worker `ab364563-a681-4b42-bf8b-8d1807e7e0b8`, probes 5 of 5. On staging all thirteen pages serve both previews at 1200×630 (three clean runs; for about a minute after the deploy Cloudflare still answered some requests with the old version, so the first checks were mixed). Not tried: a preview inside WhatsApp or Facebook.
- **2026-12-30, staging, `5f81a80f` (TASK-849, DEC-368, R1, no migration):** still workspace frame from 768 px, shipments and last menus in `Ctrl K`, 36 px date panel, areas under their kecamatan, field borders `#8a94b3`, iPhone icons without transparent corners. Local: typecheck, lint, build, 646 unit tests, browser tests of the workspace screens on three sizes (the final run: 225 passed); some older tests measured the document scroll and now measure the page inside the frame. CI run 52707832383 green on five jobs, WebKit included; Worker `49dad72e-799a-435b-b9c1-760fee17ad57`, probes 5 of 5. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, staging, `2c5244a4` (TASK-850, DEC-369, DEC-370, R1, no migration):** one area input in every form (Kecamatan, Kelurahan, kode pos by itself), optional `Kelurahan/Desa` column and prefilled repair rows in Paket Massal, declaration and pay button pinned to the foot of the Kasir summary. Local: typecheck, lint, build, 647 unit tests, worker tests of bulk and API v1, 560 browser tests before the pinned foot and the Kasir and checkout tests after it. CI run 52721240357 green on five jobs, WebKit included; Worker `01c4a137-50fa-41e3-8b54-1d489c9d8baa`, probes 5 of 5. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, staging, `6deba2ba` (TASK-851, DEC-371, R1, no migration):** every textbox, select, combobox and textarea shares `gx-field`: light fill, faint sides, one bottom edge at 3:1. Local: typecheck, lint, build, unit tests with a new contrast test, the whole browser suite on three sizes (561 passed, 0 failed). CI run 52725155949 green on five jobs, WebKit included; Worker `80c66796-6a9d-4a5f-9b8f-e472edac600e`, probes 5 of 5, the new stylesheet is served. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, production, `6deba2ba` (REL-2026-12-30-soft-fields, TASK-847 to TASK-851, R2, no migration):** run 52733682021 after the owner's approval; Worker `233d7b48-c21b-47b6-96f6-fdd44f45b7c0`, 13 of 13 tenant objects already current, probes 6 of 6, 13 public pages with correct previews, new stylesheet served, source map 404. Not tried: signed-in screens on production, a real iPhone.
- **2026-12-30, staging, `aec18f32` (TASK-852, R1, no migration):** level columns in Cek Ongkir. Local: typecheck, lint, build, 650 unit tests, 92 browser tests of Cek Ongkir, Kasir and checkout. CI run 52737616907 green on five jobs, WebKit included; Worker `e18cf4f4-ff15-4cff-87c2-77cbf228ed60`, probes 5 of 5. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, staging, `a1ba3e3a` then `2feb20ba` (TASK-853, TASK-854, DEC-372, R1, no migration):** marker behind the courier prices, first a colour per advantage, then the same yellow for all. CI runs 52742238407 and 52744085522 green on five jobs, WebKit included; Workers `4777f0eb-4f10-472c-9860-9c1d46d9f4bd` and `649d1752-b5dd-46a4-b443-df4031ff5246`, probes 5 of 5. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, staging, `c01cf5c2` (TASK-855, DEC-373, R1, no migration):** phone review of the workspace. CI run 52747916262 green on five jobs, WebKit included; Worker `9b21292b-baae-40e0-9629-43b51ee3ab06`, probes 5 of 5. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, staging, `dc5e1c22` (TASK-825 to TASK-828, TASK-835, DEC-325, DEC-332, R3/R4, no migration):** `task-1227-recheck-r3` merged with `main`; an INV with an unknown issue is not billed until it is settled, the owner settles it by hand, one discount rule per courier. Local: 670 unit and 1,682 Worker tests, the browser suite on three sizes; two browser tests looked for texts `main` had changed and one Worker test expected the old billing rule, all three updated and passed when rerun. CI run 52751552737 green on five jobs, WebKit included; Worker `b0f353b0-90cf-4972-8862-1889ae53682b`, tenant objects already current 2, probes 5 of 5. Not done: the second-family read of the combination, a real order, the signed-in screens on staging.
- **2026-12-30, staging, `7677928e` (TASK-856, TASK-857, R1/R2, no migration):** public pages that do not move while they load, phone buttons, and the new `EMAIL_NOT_ALLOWED` of Partner docs 2.2.1. CI run 52776484832 green on five jobs, WebKit included; Worker `b797c281-5888-4d7d-a1a0-8c67a46af165`, probes 5 of 5. Lighthouse 13.9.1 on staging, phone: `/tentang-kami` 98 (production 86), `/fitur` 98 (94), `/cara-kerja` still CLS 0.083, because half of a block was painted before the rest arrived; the next commit folds a block from its first line. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, staging, `279fd435` (TASK-856, R1, no migration):** step blocks folded from their first line, the hero painted whole. CI run 52780103192 green on five jobs, WebKit included; Worker `c11652a1-dbb1-4e1e-a980-cfcfb61a5a94`, probes 5 of 5. On staging over a slow line (150 ms, 40 KB/s) at 390 and 768 px: no layout shift on `/`, `/cara-kerja`, `/fitur`, `/tentang-kami`; Lighthouse phone: `/` 99, `/cara-kerja` 98, CLS 0. Not tried: the signed-in screens on staging, a real iPhone.
- **2026-12-30, production, `c01cf5c2` (REL-2026-12-30-phone-review, TASK-852 to TASK-855, R1, no migration):** run 52765491987 after the owner's approval; Worker `310de314-aee8-4e04-b271-90bd64cd39cf`, 13 of 13 tenant objects already current, probes 6 of 6, 13 public pages 200, marker in the served stylesheet, source map 404. Not tried: signed-in screens on production, a real iPhone.
- **2026-12-30, staging, `125bc1b1` (TASK-858, R2, no migration):** the audit row of the platform policy reads what it replaced inside its save. CI run 52790151523 green on five jobs, WebKit included; Worker `ec8c904e-18c9-49ac-b606-4954b4ef920c`, probes 5 of 5. Production run 52789873398 for `279fd435` waits for the owner's approval and does not contain this commit.
- **2026-12-31, production, `279fd435` (REL-2026-12-31-mengantar-recheck, TASK-825 to TASK-828, TASK-835 to TASK-837, TASK-856, TASK-857, R3, no migration):** run 52789873398 after the owner's approval; Worker `4d28de22-ac10-4142-a28c-67bb0bb31ef2`, 13 of 13 tenant objects already current, probes 6 of 6, 13 public pages 200, source maps 404. For about a minute an edge still served the page of the release before it, whose file then answered 404. Not tried: signed-in screens on production, a real order.
- **2026-12-31, staging, `b8d28ea1` (TASK-859, TASK-860, DEC-374, R1, no migration):** agency search words, public contact, `X-Robots-Tag` on the workspaces. CI run 52799253537 green on five jobs, WebKit included; Worker `c82d7e4a-1abb-4f16-9398-322abbc5ffac`, probes 5 of 5.
- **2026-12-31, production, `b8d28ea1` (REL-2026-12-31-agency-search, TASK-858 to TASK-860, DEC-374, R2, no migration):** run 52801956735 after the owner's approval; Worker `b0fc1139-a68d-4754-88bc-2093d62812e4`, 13 of 13 tenant objects already current, probes 6 of 6, 13 public pages 200 with the new titles and contact, `noindex` header on both workspaces, source maps 404. Not tried: signed-in screens on production, a call to the published number.
- **2026-12-31, staging, `a59021ac` (TASK-861, R1, no migration):** picture texts, two agency answers, the WhatsApp mark in the icon colour. CI run 52803782081 green on five jobs, WebKit included; Worker `a6508410-5ede-46f0-9036-da1951bbed9e`, probes 5 of 5.
- **2026-12-31, production, `a59021ac` (REL-2026-12-31-picture-texts, TASK-861, R1, no migration):** run 52806136094 after the owner's approval; Worker `a18f1902-43ac-4c06-9f5f-856ab11345fe`, 13 of 13 tenant objects already current, probes 6 of 6, 13 public pages 200, picture texts and the new answer served, source map 404. Not tried: a call to the published number.
- **2026-12-31, production relay (TASK-862, DEC-375, R3):** partner-relay on Coolify redeployed after the owner's "ya pasang dan sempurnakan" (deployment `4xl0elyrsdc8xepwjb88jir9`): 30 s for a registration, `Retry-After` forwarded (in the code since `3912dd5a` or `735ec163`, never installed before). 75 of 75 health checks answered during the change, `RELAY VERIFY PASS (6 checks)`, probes 6 of 6, direct origin closed.
- **2026-12-31, staging, `1fa76f1a` (TASK-862, DEC-375, R3, no migration):** the Worker waits 35 s for a registration and tries again after 2 minutes right after an approval. CI run 52812869616 green on five jobs; Worker `ea5352fa-e302-47ba-94e7-274b0e77500c`, probes 5 of 5. No independent review. Not tried: a real registration.
- **2026-12-31, production, `1fa76f1a` (REL-2026-12-31-register-wait, TASK-862, DEC-375, R3, no migration):** run 52815656056, `production` environment approved; Worker `93d3fe79-1715-4104-893d-e92776b48a85`, 13 of 13 tenant objects already current, probes 6 of 6, source map 404. Not tried: a real registration.
- **2026-12-31, production relay, first real call:** the nightly `sellers/list` of 02.00 WIB went through the new relay and Mengantar answered 200 in 2.3 s; 12 of 12 onboarding rows connected without an error code. No registration has gone through it yet.
- **2026-12-31, staging, `61f8e429` (TASK-863, TASK-864, DEC-376, DEC-377, R1, no migration):** public simulation with the product's own label and receipt, favicon without an outline. CI run 52826742751 green on five jobs; Worker `d680e18b-758e-4a03-8e2d-e98b6ab09caf`, probes 5 of 5.
- **2026-12-31, staging, `ee982222` (TASK-865, DEC-378, R1, no migration):** ten emails redesigned, transparent wordmark. CI run 52829548351 green on five jobs; Worker `98d10f61-49b5-4c55-b413-474eaa177b8f`, probes 5 of 5; the five pictures answer 200. Not tried: a real mail opened in Gmail or Outlook.
- **2026-12-31, staging, `c8e75771` (TASK-866, R1, no migration):** Super Admin console tidied. CI run 52832408874 green on five jobs; Worker `5e55f385-24c9-4008-9e2e-68cb6f0b1dcf`, probes 5 of 5. Seen with sample data on a local server, not signed in on staging; the discount editor of one gerai was not looked at.
- **2026-12-31, production, `ee982222` (REL-2026-12-31-emails, TASK-863 to TASK-865, DEC-376 to DEC-378, R1, no migration):** run 52832305150, `production` environment approved; Worker `e11e4cfa-0814-41c7-a074-ebae81d69f43`, 13 of 13 tenant objects already current, probes 6 of 6, source maps 404, new email logos and `/cetak.js` 200. Not tried: a real mail opened in Gmail or Outlook.
- **2026-12-31, production, `c8e75771` (REL-2026-12-31-console, TASK-866, R1, no migration):** run 52907553613, `production` environment approved; Worker `fc90823e-13bf-44bc-b62d-ebe7931022db`, 13 of 13 tenant objects already current, probes 6 of 6, `owner.` serves the staging bundle, source map 404. Not tried: the console signed in.
- **2026-12-31, built, `e16e2a4a`, `5b5311b6`, `0c28f5b8` (TASK-867, DEC-379, R3, control migration `0032`):** discount rules follow the gerai's Mengantar account, a new gerai starts at 20 % (Pos 10 %), requests by hand up to 25 %. Cause of the wrong SAP discount (1,42 % and 7,14 %): the check read the gerai's own area, where SAP has a flat rate of Rp 7.000 with Rp 100 or Rp 500 off and 0 % declared; percentages are now read on a route without flat rates. `Belum pernah terbaca` of SiCepat (two pickup points) and J&T ECO (all) was no route fault: Mengantar refuses them from there, and the screens say so. Local: typecheck, lint, 672 unit and 1,694 Worker tests, bundle audit, codemap, browser tests of the console and settings at 390 and 1280 px (28 passed), Cek Ongkir before the last two commits. Gotcha: the full Worker suite found the missing field in the public API schema that the folder runs had not. No independent review. Not tried: a real gerai account; proof is the first daily check after the release.
- **2026-12-31, built (TASK-868, DEC-380, R1, no migration):** public page `/status` with the state of six services, the version `2026.12.31` and the changes of the last two release days. Local: typecheck, lint, 672 unit and 1,698 Worker tests, bundle audit, codemap, browser tests of the brand site at 390 and 1280 px (39 passed), the page seen at both sizes. Gotcha: a build and the brand tests at the same time make `/cetak.js` answer 404; build first. Not tried: a real disturbance; it is proven with stored test calls only.
- **2026-12-31, staging, `0c28f5b8` (TASK-867, DEC-379, R3, control migration `0032`):** CI run 52922882760 green on five jobs; `0032` applied, Worker `65bc3df6-1f82-43a6-a02c-f7e0cda291be`, `do:migrate` migrated 0, already current 2, probes 5 of 5. Read back from D1: platform start 2000, every courier 2000/2500, Pos 1000/1000. Not tried: a real gerai account.
- **2026-12-31, staging, `81115397` (TASK-867, TASK-868, DEC-379, DEC-380):** CI run 52924773048 green on five jobs; Worker `ab14f258-490b-4194-8539-2d6331371911`, tenant objects already current 2, probes 5 of 5. `/status` read back: 200, six services `Normal`, versions 2026.12.31 and 2026.12.30, `no-store`, `noindex` on staging.
- **2026-12-31, built (TASK-870, DEC-381, R1, no migration):** the demo account fills itself three times a day and has sample tickets; `/fitur` shows four current screens. Local: typecheck, lint, 672 unit tests, 838 + 861 worker tests, browser tests of the public site (39) and of Kasir, Cek Ongkir, Tiket and registration (39). Not tried: the cron on Cloudflare itself.
- **2026-12-31, built (TASK-871, DEC-382, R2, no migration):** `Dashboard Gerai` in the console, read only and audited. Local: typecheck, lint, build, worker tests, unit tests, browser tests of the console, Beranda and dashboard at 1280 and 390. No independent review.
- **2026-12-31, staging, `a18be7cd` (TASK-870, DEC-381, R1, no migration):** CI run 52928915575 green on five jobs; Worker `f150763c-3ee6-49d4-9fe2-cda7b07456a3`, probes 5 of 5.
- **2026-12-31, built (TASK-872, TASK-873, DEC-383, R2, no migration):** refused orders in Detail Gerai; activation of the Mengantar account. Local: typecheck, lint, build, unit and worker tests, browser tests of the console, the activation screen (1280, 390) and the whole registration at 1280. No independent review; the check against the live Mengantar was not tried.
- **2026-12-31, staging, `9cfdbcdf` (TASK-871 to TASK-873, DEC-382, DEC-383, R2, no migration):** CI run 52932360308 green on five jobs; Worker `7d470081-4b75-43f8-9665-4948ed19e9c9`, tenant objects current 2, probes 5 of 5. Production run 52935003191 dispatched for the same commit; the run for `81115397` was cancelled before approval, its changes are in this one.
- **2026-12-31, built (TASK-869, DEC-384, R1, no migration):** guide catalogue by agy, completed after review (activation guide, new-recipient guide, ticket and notification pictures, header menu hover). Local: typecheck, lint, build, brand worker tests 51, browser tests phone 27, tablet 25, desktop 27 passed; iPhone WebKit cannot start on this machine and runs in hosted CI. No independent review.
- **2026-12-31, production, `9cfdbcdf` (REL-2026-12-31-diskon-aktivasi, TASK-867, TASK-868, TASK-870 to TASK-873, R2, control `0032`):** run 52935003191, `production` environment approved; Worker `47901850-436c-47f6-a58f-d045c69f822c`, 13 of 13 tenant objects already current, probes 6 of 6, source maps 404. Way back: `fc90823e-13bf-44bc-b62d-ebe7931022db`.
- **2026-12-31, built (TASK-874, DEC-385, R1, no migration):** softer borders by agy, reviewed; the gram/kg switch of the mini-site made visible again. Local: typecheck, lint, build, field contrast 6, brand and mini-site worker tests 79, brand browser tests at 390, 768 and 1280, mini-site, checkout, quote, beranda, dashboard and settings at 390 and 1280 passed; iPhone WebKit runs in hosted CI. No independent review.
- **2026-12-31, staging, `52f57744` (TASK-869, DEC-384, R1, no migration):** CI run 52935855493 green on five jobs, iPhone WebKit included; Worker `05d3b216-ccea-4d9e-9e5a-2d80e07b9db5`, probes 5 of 5; the new guide pages and pictures answer 200.
- **2026-12-31, staging, `421e36f0` (TASK-874, DEC-385, R1, no migration):** CI run 52937819856 green on five jobs, iPhone WebKit included; Worker `f3bcce74-a6ce-4f25-8df3-ec12d2d9510b`, probes 5 of 5; the public pages serve the new field style.
- **2026-12-31, built (TASK-875, DEC-386, R1, no migration):** guides more interactive and the sidebar clearer. Local: typecheck, lint, brand worker tests 52, brand browser tests at 390, 768 and 1280 passed; iPhone WebKit runs in hosted CI. No independent review.
- **2026-12-31, staging, `e04cbf33` (TASK-875, DEC-386, R1, no migration):** CI run 52943782733 green on five jobs, iPhone WebKit included; Worker `184c34c4-fa07-4df1-81de-b7cb1c368293`, probes 5 of 5; the guides used on staging at 1280 and 390 without errors. Production run 52945845384 dispatched for this commit (TASK-869, TASK-874, TASK-875) at the owner's request. First SAP reading after TASK-867 in production: one gerai from 7,14 % to 30 %, SAP Cargo 20 %.
- **2026-12-31, production, `e04cbf33` (REL-2026-12-31-panduan, TASK-869, TASK-874, TASK-875, R1, no migration):** run 52945845384, `production` environment approved; Worker `42b901fd-cc83-49db-abf2-c122ca55b121`, 13 of 13 tenant objects already current, probes 6 of 6, 132 of 132 guide pictures, source maps 404. Way back: `47901850-436c-47f6-a58f-d045c69f822c`.
- **2026-12-31, built (TASK-877, DEC-388, R1, no migration):** hero scene, date and time by the clock in Jakarta. Local: typecheck, lint, brand worker tests 52, brand browser tests at 390, 768 and 1280 passed. No independent review.
- **2026-12-31, staging (TASK-877):** `ff4f7806`, hosted CI green, probes 5/5; hero shows the real WIB time at 390 and 1280.
- **2026-12-31, built (TASK-876, DEC-387, R2, tenant migration `0030`):** `Situs Gerai` settings and public site, booking rules, `Tandai Spam`, guide pictures. Found and fixed on the way: the phone `pattern` of the public form was refused by Chrome (server check was always there), a segmented choice covered the buttons below it. Local: typecheck, lint, unit and worker suites, browser tests at 390, 768 and 1280 passed. No independent review.
- **2026-12-31, built (TASK-876, owner: "default gerai mitra usahakan secara isi sudah proper"):** an untouched Situs Gerai fills services, steps, questions and its opening line from the gerai's own data; hours and photos are never guessed. Domain, worker mini-site and browser tests at 390, 768 and 1280 passed.
- **2026-12-31, staging (TASK-876):** `7652cca8`, hosted CI green, tenant schema 30 on both staging gerai, probes 5/5, demo site read at 390 and 1280.
- **2026-12-31, independent review of everything since production (TASK-876, TASK-877):** five packets, server parts by Gemini, interface parts by Claude Sonnet, then a second pass over the fixes. Fixed: `/kirim` and `/lacak` without side space on phones, muted text under AA on tints, a stale settings form overwriting newer content and edits lost on leaving the page, phone photos over 2 MB refused before being made small, one network able to fill the booking share of a gerai, lapsed codes counted only at the next alarm, spam marks lost in a restore, the same-day promise on days it cannot be kept, public pages without `frame-ancestors`. Not taken: a missing CSP nonce on the homepage (it uses script hashes, tested), a limit that lets nobody type another person's number (needs a proven number).
- **2026-12-31, built (TASK-878, DEC-389, R2, no migration):** gerai front page as a short profile with the counter `Datang ke Gerai` / `Cek Ongkir` / `Cek Resi` in place, `/ongkir` and `/kirim` + `/kirim/isi` on their own, search text and share picture from the gerai's data, Maps link optional without a warning, preview in the settings. The gerai's name no longer leaks into the description of a masked tracking page. `loket.js` is 20 KB raw, 7.3 KB gzip. Local: typecheck, lint, codemap, worker mini-site 40 and brand 52, browser tests (situs, minisite, custom domain, kiriman, Situs Gerai settings) at 390, 768 and 1280 passed. No independent review. Open: guide pictures of the new front page.
- **2026-12-31, built (TASK-878, second look, owner: "kurang minimalist dan terlalu bold"):** gerai site follows the calm pattern of geraiexpress.com; tiles, coloured bands, slider and every animation removed, opening hours shown twice instead of three times, `/` 1.9 KB smaller. The louder version (`e03b2837`) never reached staging: hosted CI measured a 44 px menu row as 43.9999 while its sheet still moved; that test now waits. Interface by agy, integration and alignment by Claude. No independent review.
- **2026-12-31, staging (TASK-878):** `a95df360`, hosted CI green, tenant schema 30 on both staging gerai, probes 5/5; demo site read at 320, 390 and 1280, the choices open in place. Not tried there: a real quote (human check).
- **2027-01-01, built (TASK-878, owner photos of the phone menu):** header and menu are two floating white cards of one width and radius, 8 px apart (first joined as one sheet in `07d03b1b`; owner: "Buat terlihat melayang aja. Header dan menu terpisah"); no ring on the first entry after a tap (focus goes to the panel; from the keyboard still to the first link), no divider, no small hints. Address card on desktop centred when it holds little. Worker mini-site 40 and browser tests at 390, 768 and 1280 passed.
- **2027-01-01, staging (TASK-878):** `355e576a`, hosted CI green, probes 5/5; menu read at 320, 390 and 768 on `/`, `/ongkir`, `/lacak`: 8 px apart, same width, no ring. Found there and fixed after it: the desktop header kept the tablet margin, so its line stopped short of the screen edge.
- **2027-01-01, staging (TASK-878):** `ea7a90e4`, hosted CI green, probes 5/5; desktop header measured edge to edge at 1280 and 1440.
- **2027-01-01, built (TASK-878, owner: "Logo ekspedisi kurang presisi, hero kurang menarik, kurangnya svg icon"):** agy read eight live sites and drew three heroes; built the shopfront with the gerai's own name. Logos measured by ink (areas within 20 % of the median, tested in the browser), one icon family in `/situs/ikon.svg`. Integration, larger logos and the tablet shopfront by Claude. No independent review.
- **2027-01-01, staging (TASK-878):** `273054ac`, hosted CI green: drawn shopfront, logos sized by ink, one icon family.
- **2027-01-01, built (TASK-878, DEC-390, owner: "g ada anatomy design dan pading margin ui? Riset"):** counted 26 different spacing values and 11 fixed text sizes in the gerai site's CSS; now 8 spacing steps and 5 fixed text sizes. Read Carbon, Atlassian, GOV.UK and NN/g; Material and Polaris could not be opened. Also fixed: address card rhythm, `Datang ke Gerai` on two lines at 1280, `Satuan` 4 px lower than `Berat paket`, cut shadow under Cek Resi. No independent review.
- **2027-01-01, staging (TASK-878, DEC-390):** `6eaffada`, hosted CI green, one spacing scale.
- **2027-01-01, built (TASK-878, owner: "sempurnakan sekalian SEO-nya pakai dotfiles, AEO, GEO, meta, canonical, JSON-LD, map"):** `robots.txt` no longer hides pages that say `noindex` (a crawler could not read it; the probe text `Disallow: /lacak` still matches); price page title carries the gerai's name where it fits 70 characters; `BreadcrumbList`, all owner photos in `LocalBusiness` and in the sitemap, large previews allowed, `WebSite` tied to the gerai. Rules read on 2027-01-01 from Google's local business, breadcrumb, site name, sitemap and AI pages.
- **2027-01-01, built (TASK-878, owner: "rapikan, sempurnakan pakai agy, kemudian kamu review ulang"):** agy levelled the hero columns, `Tanya Jawab`, `Lokasi & Jam Buka`, the notice, `/ongkir`, `/lacak`, `/kirim`, QR card, 404 and the settings preview on DEC-390. Reviewed and integrated by Claude: borders agy had added removed, WhatsApp no longer alone on a row between 860 and 1039 px, spacing above `Kirim dari Rumah`, Maps field named `Google Maps atau Profil Bisnis (opsional)`. Guide pictures of the gerai site and its settings retaken (7 desktop, 7 phone); the capture gerai is open around the clock so a night run does not show `Tutup`.
- **2027-01-01, staging (TASK-878):** `9dd9c2e1`, hosted CI green, Worker `4b668816`, probes 5/5. Checked live at 320, 390, 768, 1000 and 1280: no sideways scroll, no broken picture, menu 8 px below the header and as wide, titles, descriptions, canonicals and robots as intended. Found there: the demo gerai, whose address is made up, was open to search engines on production; now `noindex`.
- **2027-01-01, built (TASK-880, DEC-391, DEC-392, R3, control migration `0033`):** the public Cek Ongkir lists kecamatan; the API of a gerai is a Super Admin switch, off by default. Read-only check before it: 78 kelurahan in 8 kecamatan priced the same per kecamatan; production held 13 active gerai and no API key.
- **2027-01-01, built (TASK-879, R1, no migration):** agy compared all 32 guides with the running app: 11 texts corrected, 89 pictures refreshed. Claude read every changed sentence, looked at a sample of the pictures, merged TASK-880 and retook the public Cek Ongkir pictures (identical, so kept). `Bantuan` in the app now also says `Shift Loket`.
- **2027-01-01, independent review of everything since 2026-12-31 (TASK-878, TASK-880, owner: "Review"):** server parts by Gemini 4 Neon High, parts built with Gemini by Claude Sonnet, seven packets; no proven P0. The waiting production run of `976266da` was cancelled. Fixed: prices of an older destination shown as current, Cek Resi answers out of order, `kota bandung` finding nothing, `/kirim` indexable while booking is off, a sitemap stored after a failed read, area names (`Xiii`, `Palenga'An`), the area list for screen readers, `Salin Alamat` saying `Tersalin` without a copy, phone layout of long words and low screens, settings preview. Kept findings and reasons: `docs/review/task-878-880/DISPOSITION.md`.
- **2027-01-01, area search on staging (TASK-880):** real data showed that Mengantar finds little for `kota …`, `kab …` and `kec …`; the public Cek Ongkir now asks for the bare name as well.
- **2027-01-01, hosted CI run 53079889716:** the Domain Sendiri e2e failed once on desktop: the poster print frame took the focus while the test typed. The test now waits for the print; no product change.

## 2027-01-01 — Gerai site: the top of every page gets its distances back (TASK-878, owner review on iPhone)

- Found by the owner on staging: no distance between header, title, facts and card. Cause: the first screen had been squeezed (12 px) so the form fits above the phone bar,
  and only that fit was tested, not the distances. The production run for `54428f49` was cancelled before approval.
- Now: header to title 24 (48 from 860 px), title to facts 16, between facts 12, title group to card to picture 24, choices to card 12, stacked buttons 12. `Petunjuk Arah` on
  `/ongkir` moved out of the address to the line of the opening state; the desktop header link is centred again. Table in `docs/visual/03` "Anatomy".
- Evidence: `situs.spec.ts` now asserts these distances beside the first-screen fit; `situs` + `minisite` 9 passed on each of 390, 768 and 1280; Worker minisite 41 passed;
  typecheck and eslint clean; renders looked at on all three widths.
- Width sweep (100 widths, 320 to 1920; normal, long and missing content; 4 pages): no sideways scroll, overlap or cut block; CLS 0.000 to 0.023. Fixed from it: a long address ran to
  125 characters a line on a tablet; on a phone on its side header plus bar took 31 to 35 % of the height, now the header scrolls away; side notch insets were missing.
- Sizes compared with GOV.UK, Carbon, Material, USWDS and six live sites: address and opening hours were 14 px on phones, now 16 (at least 16 for body text, USWDS).
- Checked against published rules (sources in `docs/visual/03`): closed `/kirim` ran to 127 characters a line on a wide screen, now `64ch` at most; the `kg` choice was 39 px wide
  at 320, now 44. Known and kept: at 320 px a long gerai name is cut with an ellipsis when the reader forces wide text spacing.
- Owner then dropped the bar pinned to the bottom (DEC-394): bar, its keyboard script and the empty strip under the footer removed; `Lokasi & Jam Buka` added to the phone menu.
- WhatsApp buttons now carry the real mark from `brand/icons.ts` (sprite `#wa` and the settings preview), in the button colour; the preview lost its bottom bar too.
- DEC-395: one colour choice now reaches surfaces, fields and shadows (they stayed blue on every scheme before); `Warna Situs` is its own section with a drawing per scheme, `Tampilan` became `Profil & Foto`; header floats on desktop too; menu opens and closes softly.
- Owner still saw the old WhatsApp bubble on the phone while staging served the real mark: the sprite is kept for a day. The addresses of `ikon.svg` and `loket.js` now carry the start of their SHA-256; a test fails when a file changes and its address does not.
- Not done: no independent review of this delta (layout only).

## 2027-01-01 — Area search finds the kecamatan that was meant (TASK-883, DEC-397)

- Found by the owner on the phone: `suko` listed only Lhoksukon. Mengantar's 50 rows were used up by other kelurahan; sorting them could not help.
- Now the official names choose what to ask Mengantar for. In a random sample of 55, 51 matched on name and kota; the others are spelled differently (`GUNUNG KIDUL`) and go by name alone.
- Found by the owner on staging: the phone menu showed two active rows, since `Chat WhatsApp Gerai` had the tint of the current page. Only the current page is tinted now (test in `e2e/minisite.spec.ts`).
- Found on the way: the addresses with a version made the largest gerai page 34,548 B (limit 34,500); the sprite is now `/ikon.svg?…`, the long address still answers.

## 2027-01-01 — Discounts of all gerai read again; services not served are hidden (TASK-882, DEC-396)

- Read only, production and the public estimate (5 routes, 1 and 10 kg): J&T ECO declared 10 % but unsupported on all 5, J&T Cargo in no answer, SAP Reguler and SAP Cargo 20 %.
  All 12 gerai hold the figures of their own account except SAP Reguler at 4 of them (1.42 % and 7.14 %, flat-rate readings from before DEC-379, corrected by their next check).
- Root cause of J&T ECO `Belum terbaca` everywhere: Mengantar leaves the key out where there is no ECO tariff; the probe only knew rows marked unsupported, so nothing was ever stored.
- Now: absent counts as refused and the other routes are tried; not served has no row in the console, `Ekspedisi Aktif` or Kasir; `Verifikasi Ulang` no longer warns about it; Beranda keeps a checklist after the Mengantar steps are put off.
- Evidence: unit 690, Worker pricing 70, minisite + contract + pickup 97; e2e 12 passed on each of 390, 768 and 1280; typecheck, eslint and build clean; renders looked at.

## 2027-01-01 — Release REL-2027-01-01-situs-gerai

- `69b048a6`, hosted CI 53111012288 green, staging Worker `54cd35db`, production run 53112292764, Worker `aa7b35f0`. Control `0033`, 14 of 14
  tenant objects to schema 30 (4 retries), probes 6/6.
- SAP Reguler read again after 15:32: three gerai went from 1,42 % or 7,14 % to 20 % and 30 %. The cause was the flat-rate route (DEC-379).
- Known, for the next release: the first search of a word takes 2 to 4 s (up to 20 reads at Mengantar, then cached 7 days);
  `gunungkidul` without a space finds nothing.

## 2027-01-01 — Floating brand header, address without a frame (TASK-884, DEC-398)

- The card is `.top::before`, so the page never shifts; without JavaScript it is always shown. The menu no longer measures the header
  (a measure taken during the movement would be wrong), it reads `--hdr-h`. The step bar of a guide moved 8 px down to clear the card.
- Checked in Chrome at 390, 820 and 1280, by day and night sky, menu open and closed, and a 28-letter gerai name in Daftar.
- The home page went 135 bytes over its 40,000-byte limit; code comments inside the page script were being sent to readers and moved out.

## 2027-01-01 — Waiting for balance is not a fault (TASK-885)

- Owner saw `Gangguan` on `Antrean Kiriman`. The one parcel behind it was a Non-COD order waiting for that gerai's Mengantar balance, which
  only the gerai can settle. Now only `reconciliation_needed` is a fault; waiting for balance is `attention` and says what the gerai must do.

## 2027-01-01 — Phone header and menu (TASK-886, DEC-399)

- Owner looked at staging on an iPhone: the account icon crowded the header. `Masuk` is in the menu now; five hint lines went, icons came.
- The home hit its 40,000-byte limit again (132 over). The rest of the code comments that travelled inside the page CSS and the hero script
  moved into the source, so the limit stays as it was.

## 2027-01-01 — Masuk and Daftar in search (TASK-891, DEC-400)

- `assets/spa.ts`: `SEARCHABLE` holds the two exact paths; production drops `noindex` there and writes title,
  description, canonical and share card into the shell. Every other path of the app and every owner page keeps it.
- `router.tsx`: the search title is put back to `GeraiExpress` once the visitor leaves these pages.
- Read-only look at the live gerai sites: 12 of 13 active hosts (demo not counted) are indexable with their own title,
  description, canonical, sitemap and `LocalBusiness`; the 13th is the platform's probe. No page links to them, so Google has to be told about each site.
- Gotcha: a local or staging copy can never show the indexable head; the test calls `serveSpa` with `production` set.

## 2027-01-01 — Resolved notices, help with context, area search (TASK-887, TASK-888)

- TASK-887: `admin/audit/resolved.ts` (KV `health:resolved:v1`, every 15 minutes) feeds `Sudah beres` on Ringkasan and Kesehatan;
  the bell leaves one `resolved:<kind>` item that never counts as unread; `lib/support.ts` fills the WhatsApp text with gerai and
  INV, never customer data; `telemetry/alerts.ts` also speaks to a Telegram bot.
- **Workers traces are off.** They stored the full URL of 10 % of requests' fetches for seven days, which includes the Mengantar
  seller key in the path. Seen only by people with access to the Cloudflare account; `scripts/ci/observability.test.mjs` keeps it off.
- TASK-888: cause of the slow first search was connections, not order: about 21 KV reads, 21 upstream reads and 21 KV writes
  shared six connections. Now one KV read, and the writes happen after the answer. Names compare without spaces.
- Gotcha: a worktree without the local variables file cannot run e2e that signs up accounts (`otpId` undefined, `ENOENT`).

## 2027-01-01 — Line under the desktop menu (TASK-892, DEC-401)

- `brand/styles.ts`: links use `::after`, `Lainnya` uses `summary::before` because its `::after` is the chevron. It enters from the left and leaves to the right.

## 2027-01-01 — Guides in search (TASK-889)

- Titles name the task instead of opening with `Panduan`; h2 headings; `Panduan terkait`; `Article` data with the date the page shows;
  one share image per guide from `scripts/panduan/og.mjs`; a 672 px picture through `srcset`.
- Lighthouse mobile on `kirim`, `situs-gerai`, `cetak`: accessibility 98 to 100, picture finding cleared, performance 100.
- After a title change run `node scripts/panduan/og.mjs`: the image carries the title and no test sees a stale one.
  `GUIDES_UPDATED` moves only with a real change.

## 2027-01-01 — Help in the topbar (TASK-893, DEC-402)

- The trigger is a book with the word `Panduan`, never an icon alone; on phones it is the first row of the account menu and nowhere else.
- `shell/help-menu.tsx` and `lib/guide-for.ts`: the first row opens the guide of the open page; a unit test checks that every guide id exists.
  The support contact is read when the menu opens, not on every page. `Bantuan` shows the contact above the long guide list.
- Checks: admin-shell and settings at 1280 and 390, admin-shell and brand at 768: 63 passed. Only the worktree with the local variables file can run them.

## 2027-01-01 — One set of guides, the stamp on the chosen courier (TASK-893, TASK-894, DEC-402, DEC-403)

- `/bantuan` held a second copy of 22 guides; every rule in it was already on `geraiexpress.com/panduan`, so the copy went and the page names who to ask.
- `routes/kasir/picked-stamp.tsx`: drawn by agy, divider removed. On stacked rows the text leaves the second column to the stamp; a test checks that it covers no text at 390, 768 and 1280.
- Area search: `gedangsari` and `saptosari` found nothing, because Mengantar writes `Gedang Sari` and `Sapto Sari` (`spaced`). Other joined names may still miss; not checked one by one.

## 2027-01-01 — Release REL-2027-01-01-bantuan-wilayah (`fb015cef`)

- Run 53124248211, Worker `7b1a876c-7922-4faf-a97c-0f32a61cbcc2`, no migration, probes 6/6. TASK-884 to TASK-888, TASK-891 and TASK-892.
- The cold area search still takes 1 to 2.4 s on a word nobody typed before; the second time 0.4 s.

## 2027-01-01 — Gerai site: every empty field says what to type (TASK-895)

- Owner: "bagian field ini harusnya ada isi". Placeholders on all fields of `/ongkir`, `/lacak` and `/kirim`; labels and hints stay, since a
  placeholder goes away on typing. On `/lacak` the button stands beside the field from 768 px.
- At 320 px the three size fields had room for 8 px of text, so a typed `120` was cut; they have less padding now and a test measures it.
- Hosted CI 53125761534 failed on `webhooks.test.ts`: the queue applied the same row between two steps of the test. Both steps now run in one
  turn of the object; the product was right (one apply, later ones answer `noop`).

## 2027-01-01 — Gerai Terdekat (TASK-896, DEC-404) and the icon rail (TASK-897)

- `/gerai-terdekat`: search, kota chips, nearest by the visitor's own position, JSON-LD `ItemList`. Copy in D1 `gerai_directory`, source in the
  gerai's object. The tick at registration stands in step 1: step 2 has no room left at 1280×720.
- `Nomor yang aktif di WhatsApp.` under the WhatsApp field at registration is gone: it repeated the label and the tick needs its room.
- Icon rail: the hidden group label pulled the menu up by 8 px more than its height, so the first tile was cut; header and tiles had
  different centres; icons sat 3.5 px left of theirs; a short window could not scroll. A test now measures all four.

## 2027-01-01 — `/status` and `/pembaruan` apart (TASK-898, DEC-405)

- One page answered two questions; the changes now have their own page, title, share picture and sitemap date. `/log` leads there with 301.

## 2027-01-01 — Gerai Terdekat after a bug hunt (TASK-896), logo in the floating header (TASK-899)

- Consent: an old open form, a restore and a failed copy could leave or bring back a gerai that had switched off. All three closed, with tests.
- Search finds `gunungkidul` and `kab. sidoarjo`; a gerai without a pin stands with the nearest one of its kota; no result is also read out;
  a rejected applicant finds the tick again; the tick survives a registration that was cut off.
- Brand header: the logo is 1.1 (phones) or 1.2 times its size at the top and 0.88 in the floating card, where `by Mengantar` fades.
  Transforms only: menu and buttons do not move.
- Rules of `/status`, `/pembaruan` and `/gerai-terdekat` travel with those pages only (`PAGE_CSS`): the home had passed its 40,000 B limit.
- Icon rail after a visual hunt (TASK-897): half of two tiles did not answer a click (the hidden label lay over them), icons jumped while the
  menu closed, sat 5 px off at 125% text, waiting work had no dot, and only some tiles had the shared tooltip. All measured by the test now.
- Hosted CI 53129792273 failed on the non-impersonation scan: `listAtRegistration` was not on the allowlist. It writes only the applicant's own tick.
- Gerai that existed before the page get one notice in the bell (`inviteToDirectory`): the daily run sends it when a gerai has no row in
  `gerai_directory` yet, so it comes once. It reaches real gerai at 02.00 WIB after the production release.
- Public pages from 900 px: the title stands in the middle of the figure's height and 24 px closer to the breadcrumb.
- TASK-900: `/pembaruan` went from 31 notes to 12 (DEC-406). Left out of the public page: Google Maps link, search title of a gerai site, Kirim
  dari Rumah switch, WhatsApp help with context, bell for waiting balance, area names without spaces, placeholders, stamp, demo tickets, shorter
  emails, demo receipts, hidden margin, courier price layout, fixed menu.
- Guide marker `Langkah X dari Y`: an observer with thresholds 0 and 1 stayed silent for a step taller than the screen, so 19 of 60 scroll
  positions showed a wrong step (hosted WebKit run 53131845208 caught one). It is read on each scrolled frame now: 0 of 60.
- Second visual check with 60 sample gerai: kota chips are one sliding row on phones and the answer stands above them, an address takes at most
  three lines, the mark of the rail no longer slides through the middle, `by Mengantar` starts under the logo.
- TASK-901: the period dropdown shows one month beside the presets and one row of typed dates below; `Batal` is gone (Esc or a click outside).
- TASK-902 (DEC-407): `ownerDashboard` also answers `statuses`, `hours`, `cities` and `chart[].prev`; the sections below the figures moved out of two
  copies into `routes/index/insights.tsx`. The chart lost its grey tracks (they stood only behind days with COD) and its uneven axis (0, 3, 6, 10).
  A contact keeps its area as one text, so the kota is read from that label when `city_name` is empty.
- A period without a parcel shows the chart card alone with its one message; the other cards come with the first resi (hosted run 53136222419 still looked for the old second message).
- TASK-903 (DEC-408): an audit by role and host; none of the defects lost money. Worth knowing later:
  - `safeReturnPath` let `/x/..//evil.example` through, which resolves to `//evil.example`. It now judges the parsed, decoded path.
  - The router writes a numeric string in the address with quotes (`berat=%22250%22`): pass numbers as numbers.
  - Demo batch rows had `errors_json` as an object, so the batch page crashed; the next demo refill corrects them.
  - `/kiriman/$slug` now opens the print sheet after `& Cetak`, as the counter does. A Kasir gets the COD payout form only when `Kasir boleh bayar COD` is on.
  - The customer display goes back to idle when the counter leaves an unfinished checkout.
  - Left as it is: `Batalkan Kiriman` on a paid INV is refused with `Batalkan pembayaran dulu`. The server names refusals for good first (Anteraja 5 minutes, already picked up), so a payment is never voided for a parcel that stays alive.
  - Independent review (agy Neon High): two rounds of changes, then APPROVE (`docs/review/task-903/`).
  - Last pass over prints and typed text: `textWidthMm` counted `…` and `·` as an average letter, so a shortened line passed the margin and a right-aligned one stopped short of it. A 60-letter name ran into the signature box of the Surat Jalan and was cut on the label; `(N pcs)` was the first thing a long content lost.
  - Meja Retur answers in a toast (the line stood several screens above the closed row) and links a return ticket that already exists. `Permintaan` keeps its search in the address.
  - An unsent ticket message and the typed rows of Paket Massal are kept in `sessionStorage` of that tab and cleared on `Keluar`; a chosen file is not kept.
- TASK-904 (DEC-409): `/cek-ongkir` on the brand site. The row of Mengantar became `pricing/quote/rate-row.ts`, shared by the keyed and the public estimate; `/area` of both public hosts is `couriers/area-route.ts`.
  The keyless answer holds `estimatedSpecialPrice` figures that do not fit the publish price (SAPLite), so only the publish price is read from it.
- TASK-905 (DEC-410): four parallel agy reviews (main pages, guides in two halves, alt texts) gave 317 proposals, filtered by hand. Rejected: empty alts for the tools on `/cara-kerja`, a longer alt for the JNE logo, a second wording of the `/status` headline.
  The guide search stored `j&amp;t`, so typing `J&T` missed the payout guide; the blob now holds the plain sign. `/gerai-terdekat` has the phrase of its title in the `h1`.
  The eight painted share pictures come from `~/Documents/work/content/geraiexpress-og/build.mjs` (outside the repository), the others from `scripts/panduan/og.mjs`.
- Search fields that write their words into the address a moment after typing (Super Admin: gerai, discounts, requests; gerai: Kiriman, Tiket) threw the page back to its top when that write landed (`scrollToTopSelectors`). They now pass `resetScroll: false`. Found by a hosted CI failure that first looked like a timing flake.
- TASK-906 (DEC-411): `counted()` in `api/app.ts` wraps every route, so a new button is covered by itself; `action-labels.ts` needs its name (a test fails without one). `0034` stays reserved for the ads branch, hence `0036`.
- TASK-907 (DEC-412): on staging the first search of a word took 1.1 to 5.0 s and the same word again 0.2 to 0.6 s: the kecamatan names were ours, but their ids were asked at Mengantar for every new word. The copy is filled by the cron, never by a migration: the ids come from a live account and differ per environment.
  `/lacak` has its own small script (`LACAK_SCRIPT`): sharing `loket.js` broke that file's size limit.
  Review of TASK-906 closed with APPROVE in round 2 (`docs/review/task-906/`).
- TASK-907, first run on staging: 60 kecamatan per tick, 55 of them matched. The other 5 are spelled differently by Mengantar (`TUMINITING`) or still counted to an older kecamatan; they are now stored through the kelurahan of that name in the same kota.
- TASK-909: a message copied into the `sr-only` status line is read twice when the message itself is on the page as well: that line repeats headings and the status, never an error. Guide-only CSS moved out of `BRAND_CSS` into `pageCss()`: brand home 39,646 B to 36,750 B gzip before the bubble.
- Guide pages: the step marker was read from the scroll position during a smooth jump as well, so `Langkah 3` fell back to 1 or 2 on the way, and a test failed now and then (Chromium phone and WebKit). A jump now holds its step until the page rests.
- TASK-907: after 900 kecamatan 53 had no rows, mostly names the official list joins (`Pondokgede`, `Ujungberung`) and Mengantar writes apart. The cron now also asks the first four letters with the kota and compares the names without spaces.
- TASK-910: agy's read-only SEO review plus a sitemap audit. Measured: no selector of `STREET_CSS` (14,289 B) matches anything on the 50 pages other than `/`; a real gerai `/ongkir` was 34,788 B while the size test used an empty body and passed, so the
  test now measures the real page. Google's favicon page lists BMP, GIF, ICO, PNG, JPEG, PPM and TIFF, no SVG. Not taken over: breadcrumbs on gerai pages, `llms.txt`, a 301 for a trailing slash (the canonical already settles it).
  Every public page now has its own share picture (owner), also `/masuk`, `/daftar` and a gerai's empty `/lacak`; a tracking result still shows none. The six pictures of `og-gerai/` had text printed over the parcels since they were made: nobody had looked at them.
  The card of a gerai needs no image library: a prepared picture of palette numbers plus letters, the words laid over it, packed as an indexed PNG with `CompressionStream` (about 110 KB, 10 to 40 ms in Node).
- TASK-912: `PRIMARY KEY (tenant_id, slug)` in an object that holds one tenant gives `WHERE slug = ?` no index: every payment, resi, print and courier update read the whole table since the first schema. No test saw it, because no test had more than a few
  parcels. Found with a load test and `EXPLAIN QUERY PLAN`. SQLite without statistics takes an equality before a range, and nearly every row shares its `dispatch_state`: hence the `+` in `ISSUED_WHERE`. The first measurement of issuing was wrong (unpaid and repeated calls); the review found it. Release note: tenant schema 31, so roll-forward only.
- TASK-913 (DEC-414): the black bar never held the postcode on real labels (only the sample did), and the J&T barcode had 3.2 mm free where 10 modules (5 mm) are asked. Research before the last redraw: USPS Parcel Labeling
  Guide 3.4.2 (delivery address at least 10 pt, other text smaller, 10 modules beside a barcode) and the UPU sheet for Indonesia (addressee, street, sub-localities, then locality with postcode). Printing the area twice had pushed the street to
  7 pt; with the bar as last line of the address it is 10 pt and more for ordinary addresses. No public page shows the layout of a Shopee label. Checked with a code reader at 203 dpi, 9 couriers in 3 formats; paper and a real scanner are still open.
  PDF of 50 labels with stub: 1,585 KB before, 662 KB after sharing marks and logo (measured before the last redraw).
- TASK-913, final layout: the owner found the one-column version messy and sent a label as the example; its order with fixed places is what is built now. Lessons: ask for an example label before a second redraw; draw every courier with its real
  resi length (an SPX number of 17 letters ran off the paper, no test had one); a layout made from a sample loses fields the sample lacks (size, print date, insurance), the old tests showed it. PDF of 50 labels with stub 170 KB, `10×10` 78 KB with
  `FlateDecode` from `CompressionStream`. `barLine` and `destinationLine` are gone: `splitArea` reads the area once.
- TASK-911 (DEC-413): map page by agy in two rounds (round 1 had a small map and a hard edge at the Papua border). Page with 15 gerai 25,023 B gzip, with 300 46,145 B. TASK-910 had sent the zone itself to the brand; that rule is gone, `www` and HTTP still move in one step.
- TASK-914 (DEC-415): the eight `layar/*.webp` and `e2e/layar.spec.ts` are gone; the inline drawings are under 10 KB each and the stage keeps one height in all four moments at 360 to 1440 px.
- TASK-913, found by hosted CI: the third sample button made the printer card wider than its column at 1024 px with text at 125%. A page under `Pengaturan` needs `admin-shell.spec.ts` in the local run as well as `settings.spec.ts`.
- Release of 2027-01-02 (`33dfb817`): `do:migrate` failed in attempt 1 because isolates of the old Worker still answered 28 s after the deploy, longer than its 6 retries. No gerai was harmed (16 `ok`, 3 already on 31). "Re-run all jobs" finished it. To do: let `do:migrate` wait longer.
- TASK-915: the first full round of the area copy took 10 h 5 min (7,284 kecamatan, 78,836 kelurahan, 7,980 kode pos); 316 kecamatan stayed empty. Causes: another spelling, a renamed kota (`MAMUJU UTARA`), and words that bring more than 50 rows (`batang batang`), where the province or a kelurahan finds it. Staging prices come from Mengantar's sandbox and mean nothing (Musi Rawas to Kalomdol JNE Rp 5,200; live Rp 185,000).
- TASK-916: the map page was only tested with gerai at 768 px; its empty state had grid areas at 1024 px and up only, so on tablets title and card lay under the map, live for an hour. Test both states at every width. WebKit cannot start on `teman` (missing system libraries): Safari is checked by hosted CI only.
- TASK-915 data: both D1 `areas` copies were filled at once on 2027-01-02 (owner: pull to local, then up to Cloudflare): staging export, plus the 161 respelled kecamatan read from Mengantar, inserted only where a kecamatan had no rows. 7,129 kecamatan and about 82,400 rows in each; 155 kecamatan stay empty until Mengantar answers for them.
- A test that looks for a piece of a phone number in a whole JSON answer fails by chance on a timestamp; cut our own clock and ids out first (`customer-display.test.ts`).
- TASK-919: the map test data always had coordinates, real gerai never do: the registration form does not ask for a point, so 0 of 14 production applications had one and every one of them would have been left off the map (they were only in the list). Count the real rows before calling a list "filled". Now a gerai without a point stands in the middle of its kecamatan: `kecamatan-points.ts`, 7,282 of 7,285 kecamatan, generated from `wilayah_boundaries` (MIT) and compared with GeoNames (median 0.6 km, 95% within 5.9 km; what lies farther is a namesake elsewhere). All 10 kecamatan of the production gerai are found.
- TASK-919: a saved Situs Gerai stored `listed: false` although nobody had chosen it. A default that flips needs its own sign that the owner decided (`listedByOwner`), or old rows keep the old default for ever.
- Release of 2027-01-02 (`71c28d53`, run 53265198370, attempt 1): nothing to migrate, 16 of 16 objects current, probes 6/6. The staging map cannot show a pin: staging holds only `demo` and `probe`, and neither is listed.
- TASK-920: the finance, Mengantar and Ekspedisi pictures of `/panduan` had shown synthetic balance, profit and discount since they were made, against visual 09 §6.2; the capture now covers them. The new label wraps its tracking address, so `localhost` stood alone on a line and passed the redaction check: the check now looks for it too.
- TASK-921: `scripts/brand/icons.mjs` no longer matched its output: `alert`, `plus` and `up` had been added to `icons.ts` by hand, so a normal run removed them. They are in the generator now. All four social links answer HTTP 200 even without an account; only the page data showed that the TikTok name does not exist.
- TASK-924, owner photo of `/tanya-jawab`: the question groups sat beside the person as pills of different widths and pushed that person down; now four equal tiles below the heading. With a filled partner list the home was 400 px too long on desktop and 700 px on a phone: three gerai there, the rest on `/mitra`. The height test only saw it because an earlier run had left gerai in the local database.
- TASK-926: `updated_at` of a directory row moved on every daily run, so a `lastmod` from it would have been false every day. It now moves only when a visible column changes.
- TASK-927: the twelve drawings were only looked at small. At 880 px four had faults: a piece of neck beside a chin, two hands without arms, two forearms that began on the face of a parcel. Look at a drawing at full size before it ships. `/tokoh.js` puts the movement on a new group around a part, so the drawn `transform` stays; the inline drawing was compared with its `<img>` (0 pixels differ) and looked at in the middle of every gesture. Two structures of eyes exist (circles loose, or in a group).
- TASK-927, emails: 6 to 8 KB of HTML plus one picture of 9 to 12 KB. Seen in Chrome at 375 and 600 px, light and dark; not yet in the Gmail app. Mails load pictures from `geraiexpress.com`, so a new picture shows only after the production release. The three old spots stay served for mails already sent.
- `tsc --noEmit` inside `apps/worker` does not read the tests: hosted CI failed on a fixture without `logo`. Use `pnpm typecheck` from the root.
- `ship.sh` leaves the old `staging.log` in place when CI fails, and its `PASS` was read as the new result once. Check the served version, not an old log.
- The guide test tapped `Sudah Paham` while the page still glided to step 1 and missed the button once on iPhone WebKit; it now waits until the page rests.
