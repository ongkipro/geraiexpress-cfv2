# Tasks — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2026-12-24

Open and in-progress tasks only, newest milestone first. Finished contracts move to `docs/archive/TASKS-*.md` and
leave one index line. Hard limit 50 KB (`~/.config/ai/policies/planning-artifacts.md`).

**Gate:** no `TASK-1xx` starts until `STATUS.md` records (a) the owner's M0 sign-off **and** (b) an APPROVE from the
independent review of the current M0 documents (TASK-006). Both are recorded (2026-11-15).

Every task: one primary requirement (`PR-*` from `PRD.md`) or accepted decision (`DEC-*`), risk class, explicit
paths, runnable `Done when`. Tenant-owned data always carries the tenant constraint: tenant resolved server-side
from membership; tenant in every cache/queue/storage/rate-limit key; a negative test (tenant A gets not-found on
tenant B's record).

---

## Done (archived verbatim — nothing deleted)

- **M0 (TASK-001..006):** all DONE 2026-11-15 → `docs/archive/TASKS-M0-2026-11-15.md`.
- **M1–M5 (TASK-101..599) + TASK-701, TASK-705, DEC-245..251:** all code-complete / CLOSED 2026-11-16..19 (final
  reviewer-carbon + GPT-6.1/6.2 Sol APPROVE; live on staging & production since 2026-11-18) →
  `docs/archive/TASKS-M1-M5-2026-11-25.md`.
- **TASK-601 (Partner relay in production):** DONE 2026-11-23 — Coolify `partner-relay` co-hosted on `99ribu-prod`
  (`149.28.129.53`, DEC-235), `RELAY VERIFY PASS 6/6`, production `relay-health` probe PASS (`BUILD-LOG.md`,
  `docs/runbooks/production-zones.md` §6).
- **TASK-763 (repository-wide completion pass, DEC-283 to DEC-289, R4):**
  BUILT 2026-12-24. Requirement: fix the findings of the 2026-12-24 UI/UX and feature audits that need no migration and
  no owner decision, and follow Mengantar Public API 2.3.2. Done when: `pnpm check` passes, Playwright passes on
  390/768/1280 and WebKit in hosted CI, and staging probes pass. Not built, needs the owner: price difference on a paid
  INV, restore RPC, media backup, Turnstile widget sync, deposit method, counter scale photo.
- **TASK-716 to TASK-762:** finished and in production since 2026-12-20 → `docs/archive/TASKS-716-762-2026-12-25.md`.
  - TASK-762 2026-12-20 — DEC-282 Masuk/Daftar without tabs + action audit
  - TASK-761 2026-12-20 — sign-in and registration navigation, local benchmark
  - TASK-760 2026-12-20 — DEC-281 meaning icons + page audit
  - TASK-759 2026-12-20 — benchmark coverage on every Gerai list
  - TASK-758 2026-12-20 — DEC-280 Kasir progress + brand colour
  - TASK-757 2026-12-20 — DEC-277..279 polish
  - TASK-756 2026-12-20 — DEC-279 tablet Beranda + coloured MetricCard icons
  - TASK-755 2026-12-19 — DEC-278 brand-blue colour layer + phone Beranda
  - TASK-754 2026-12-19 — DEC-277 volum-admin visual system
  - TASK-753 2026-12-19 — DEC-276 slice 2: list freshness, slug params kept as typed
  - TASK-752 2026-12-19 — DEC-276 Kiriman list: side panel, bulk bar, `Arti status`
  - TASK-751 2026-12-19 — DEC-276 shell: `+ Buat`, bell pop-over, `?` cheat sheet, phone bottom bar
  - TASK-750 2026-12-19 — DEC-276 Beranda "Perlu dikerjakan"
  - TASK-749 2026-12-19 — Beranda queue accuracy: tickets, claims, stuck by age, read time, INV jump
  - TASK-748 2026-12-16 — Issue refusals visible to the operator; refusal copy that does not blame the recipient
  - TASK-747 2026-12-14 — Cloudflare precision and first-load weight: HSTS, apex CSP, D1 index, route splitting
  - TASK-746 2026-12-13 — Pengaturan › Mengantar: show the stored key for Partner-registered gerai
  - TASK-745 2026-12-20 — Tiket: Mengantar tickets and claims, DEC-275 (one real ticket round-trip still open, see `Owner actions`)
  - TASK-744 2026-12-11 — Follow Mengantar Public API 2.1.0–2.2.0: pay-unpaid key, invoices `updatedSince`, Lion Minipack
  - TASK-743 2026-12-10 — Cek Ongkir tidy-up: counter price, goods value in view, folded options, DEC-272
  - TASK-742 2026-12-10 — Mengantar partner webhook + seller verification, DEC-271
  - TASK-741 2026-12-09 — Pickup address: Kecamatan then Kelurahan, DEC-270
  - TASK-740 2026-12-09 — Mengantar own-key setup: nudge, tutorial, saved state, code to replace, DEC-269
  - TASK-739 2026-12-09 — Mengantar base discount monitor, owner discount line, registration account last, DEC-268
  - TASK-738 2026-12-09 — Scan fixes: unknown Mengantar answers, interrupted dispatches, copy and vocabulary, DEC-267
  - TASK-737 2026-12-08 — Phone choice lists and dates use shadcn components, DEC-265
  - TASK-736 2026-12-08 — Registration activates the gerai, DEC-264
  - TASK-735 2026-12-08 — Two flaky gates
  - TASK-734 2026-12-08 — Courier collection is one-way, DEC-261
  - TASK-733 2026-12-08 — Super Admin console, mini-site and customer display review fixes
  - TASK-732 2026-12-08 — Gerai workspace review fixes, desktop 1280 + tablet 768
  - TASK-731 2026-12-08 — Follow Mengantar docs 2.0.8 / 2.0.9
  - TASK-730 2026-12-08 — Kasir polish after TASK-729
  - TASK-729 2026-12-07 — Kasir declutter on desktop and phone + Mengantar return-address refusal
  - TASK-728 2026-12-07 — Sheets fit above the keyboard, WebKit iPhone project, auth brand tokens
  - TASK-727 2026-12-07 — Phone menu search as a page + whole-app phone scan
  - TASK-726 2026-12-07 — DEC-260 stage 4: pickup address
  - TASK-725 2026-12-06 — DEC-260 stage 3: inline new contact on /kasir, kiriman list and detail
  - TASK-724 2026-12-06 — DEC-260 stage 2: in-flow area search, chip choices, inline period
  - TASK-723 2026-12-06 — DEC-260 mobile input & overlay model: rules, phone header, list search, targets
  - TASK-722 2026-12-05 — One Wilayah field for every area picker
  - TASK-721 2026-12-05 — Phone contact form and popup polish
  - TASK-720 2026-12-04 — Phone sheets, keyboard fit and contact copy
  - TASK-719 2026-12-04 — Mobile area search and contact sheet
  - TASK-718 2026-12-04 — Mengantar Public docs 2.0.7 create-order refusals
  - TASK-717 2026-12-03 — `/daftar` area search on the shared Combobox picker
  - TASK-716 2026-12-03 — Admin UI anatomy polish + shadcn Combobox
- **TASK-706..TASK-713 (2026-11-25 docs-refresh findings F1–F8, DEC-255) + Kasir UX & `pollStatus` auto-reconcile:**
  all DONE 2026-11-25 (`c1f3221..4d0bafc`, live 2026-11-26 in `b923860`, `claude` + `cx/gpt-6.2-sol` R4 APPROVE) →
  `docs/archive/TASKS-706-713-2026-11-26.md`.
- **TASK-714 (`/panduan` illustrated user guide, R2):** DONE & LIVE 2026-11-26 (`b923860`, staging `ccbb248e`, prod
  `c603faca`, hosted `ci.yml` `45802206472` green, SEO 11/11 0 fail 0 warn, `cx/gpt-6.2-sol` R4 APPROVE in
  `docs/review/panduan/`).

## Agent-ready (handoff 2026-12-24, in this order)

Follow `docs/WORKFLOW.md` §2. Line numbers are as of `345cd93`; search the symbol when they moved.

- **TASK-764 (scheduled production probes really run, DEC-288, R1) — OPEN:** `.github/workflows/probes-production.yml`
  (cron `13,43 * * * *`) is active, but had 0 runs at 2026-12-24 13:22 UTC, about an hour after it reached `main`.
  Done when: `gh run list --workflow probes-production.yml` shows a green `schedule` run. If none appears, find out why;
  a manual `workflow_dispatch` proves the script, not the schedule.
- **TASK-765 (`/panduan` registration screenshots, DEC-282, R0) — OPEN:** `apps/web-app/public/panduan/daftar-*.webp` were
  last committed 2026-12-09, before Masuk and Daftar became two pages (2026-12-20). Recapture desktop and phone with
  synthetic data. Done when: each image matches the current `/daftar` step and its text on `/panduan`.
- **TASK-766 (areas without pickup for couriers other than SiCepat, R4) — OPEN, research first:** the quote card shows
  drop-off for any courier with `unsupportedPickup` (`pricing/quote/service.ts:124`), but the issue path switches to
  `dropOff` only for SiCepat (`do/gerai-vault/index.ts:1805`), so SPX still books a pickup. Read the current Mengantar
  create-order docs: which couriers accept `dropOff`? Done when: a worker test in `test/dispatch` proves that the booked
  type equals what the card said, or, if the docs do not settle it, the question is under `Owner decisions`.
- **TASK-767 (`exceptions.test.ts` CI flake, R1) — OPEN:** the claim-expiry part (from line 147) sets a deadline one
  second ahead and depends on a real alarm. That is a suspect, not a proven cause. Done when: the cause is shown by a
  failing repeat, and 20 repeats pass under load without weaker assertions.
- **TASK-768 (audit record for a proof reprint, R2) — OPEN:** `POST /print` with `part: "proof"` is not counted as a label
  print (`api/app.ts:1145`). Check whether it leaves any audit row; if not, add one with actor and INV, without personal
  data. Done when: a worker test finds that row and the label print count stays the same.
- **TASK-769 (`TASKS.md` over its 50 KB limit, R0) — DONE 2026-12-25:** TASK-716 to TASK-762 moved verbatim to the archive.

### Owner decisions (do not build before an answer)

- Who bears the difference when a paid INV can only be issued at a new price (DEC-285; today: void and record again).
- Restore procedure for a real gerai (R4). Today `restoreBackup` accepts only an empty `drill-*` object.
- A backup for uploaded media, for example a second bucket. Today there is none (`docs/runbooks/backups-and-restore.md`).
- Should a queued Paket Massal stop when its gerai is suspended? `bulk/service.ts` `consumeBulkBatch` reads no tenant
  status and no contract covers it. Suggested: stop, and leave the rows unissued.
- Retention for `invitations`, `known_devices` and `email_outbox` (`cron/prune/index.ts` keeps them on purpose).
- `Deposit Reseller` as a payment method: keep in the specs or drop. Discount edits on phones: visual 07 and DEC-244 differ.
- Counter scale or packing photo for weight disputes: build or remove from the specs.

### Owner actions (an agent cannot do these)

- TASK-604 courier pilot with real parcels, one real ticket round-trip, and one real cancel.
- `ALERT_WEBHOOK_URL` (TASK-602) and the repository secret `PROBES_ALERT_WEBHOOK_URL`.
- With Mengantar: the partner webhook secrets, and why one gerai's first order was refused five times (`STATUS.md` › Next 3).

## Open

No open feature task besides `Agent-ready` above and `Pending` below.

## Plan conventions

- **Vertical ownership:** each feature task owns its tables (tenant or control migrations in its own files under
  `packages/db/migrations/{control,tenant}/<task-id>-*.sql`), backend, UI, tests and telemetry for its surface.
- **Shared files** (`wrangler.jsonc`, `apps/*/src/router.*`, `packages/db/src/schema/{control,tenant}.ts`, root
  `package.json`) are edited only by the task that owns the change and are merged by the integrating session
  (`docs/WORKFLOW.md` §7); parallel writers never share a worktree.
- **Every task's Done when** also includes: `pnpm check` green (using `vitest.config.ts`); for UI,
  `dotuiux check --surface admin` and device-local `admin-geometry.mjs` 0 fail at 390/1366, plus Playwright at
  390/768/1280 (`ROADMAP.md`); for new signals, the `OBSERVABILITY.md` row emitted and redaction-tested.

---

## Pending — M6 remaining live owner items & Post-launch (P2)

### TASK-602: Production zones, SaaS setup, monitoring
- **Requirement:** DEC-228, spec 11 §2, `OBSERVABILITY.md` · **Risk Level:** R4 · **Depends On:** TASK-599
- **Status:** Live since 2026-11-18/23 (probes staging 5/5, production 6/6 PASS); remaining owner steps: set real
  `ALERT_WEBHOOK_URL` and confirm receipt of `alert-drill` messages.

### TASK-603: Backups and restore drill
- **Requirement:** ADR-0006 §7 · **Risk Level:** R3 · **Depends On:** TASK-602
- **Status:** **DONE 2026-11-26** — local drill (`2026-11-16`, `docs/evidence/TASK-603/drill.md`) + remote staging &
  production restore drill (`2026-11-26`, `docs/evidence/TASK-603/drill-remote-2026-11-26.md`: D1 Time Travel bookmarks
  verified on staging & prod, staging D1 exported & restored into APAC scratch D1 `geraiexpress-drill-20261126` with
  33/33 tables and exact row parity in 4.92 s, R2 daily backups restored into scratch DOs for 2 tenants on both staging
  and production with exact SHA-256 checksum matches and 422/409 refusals).

### TASK-604: Live courier pilot and open registration
- **Requirement:** ROADMAP M6 · **Risk Level:** R4 · **Depends On:** TASK-601..603, TASK-112, TASK-706..713
- **Status:** Live production Mengantar API behavioral checks & zero-debit unpaid probe executed `2026-11-26`
  (`docs/evidence/TASK-604/mengantar-prod-checks-2026-11-26.md`); all **6 discovered production contract drifts
  remediated** (`finance/index.ts`, `gerai-vault/index.ts`, `keuangan/page.tsx`, `mock.ts`, `0021_courier_rounding_live.sql`,
  `docs/spec/02` & `09`).
- **Done when:** one real parcel per active courier hub-scanned (incl. masked labels) + paid `pay-unpaid` repeat-call
  check on clean Rp0 pilot account; live invoice/balance match (0 `balance_gap`, 0 `unmatched`); `production-gate`
  PASS; owner opens registration.

### TASK-715: Mengantar docs refresh audit (Partner v2.0.0, Public v2.0.7) and fixes
- **Status:** DONE 2026-12-03 (LIVE 2026-12-04 `1db403c`; codex R1–R4 in `docs/review/TASK-715/`, owner accepted
  the R4 disposition, R4-2 fixed with an in-object key fence). Partner host closed by DEC-259 (stays `app.mengantar.com`).
- **Requirement:** spec 10 §4.3/§5, spec 09 §2.1, spec 01 §2 (provider status), PR-02b · **Risk Level:** R4 (seller key
  read-back, provider cancel/refund path) · **Depends On:** TASK-604
- **Allowed Paths:** `apps/worker/src/{cron/finance,do/gerai-vault,admin/mengantar,mengantar,onboarding}/`,
  `apps/worker/src/ops/alert-drill.ts`, `packages/domain/src/status/`, `packages/mengantar-sdk/test/`,
  `apps/web-app/src/routes/{pengaturan/mengantar,bantuan,daftar}/`, `apps/web-owner/src/routes/{sistem,gerai/detail.tsx}`,
  their tests, `e2e/auth-stage.spec.ts`, `wrangler.jsonc` (comment), `docs/{spec,runbooks,SYSTEM-MAP.md}`,
  `OBSERVABILITY.md`.
- **Scope:** (1) stale seller key self-heal from the finance cron (`healRejectedKey`, read-back only, ≤ 1 per tenant
  per 6 h, else alert `seller_key_rejected.<tenant>`); (2) Public API origin read-only in Super Admin (the D1 value was
  never used); (3) courier-canceled orders stay cancellable (Public v2.0.7: deleted and refunded once before pickup);
  (4) `paymentSettings` stripped from the invoice mirror; (5) forward-only and return-leg status categories from the
  Order Status Reference Sheet; (6) Mengantar menu path copy (`Pengaturan › Integrasi`, tabs API Key / Webhook); (7) Partner docs v2.0.0 re-read in
  full: relay host stays `app.mengantar.com` (`api-public` still 301s Partner routes), any Partner 3xx alerts
  `partner_api_redirect`, Partner error codes mapped to operator hints on the Super Admin gerai page, seller email
  capped at 254 characters, `/daftar` consent links Mengantar Terms and Privacy Policy.
- **Owner items:** Partner host question **closed 2026-12-04 (DEC-259):** the owner accepts `app.mengantar.com` as the
  production Partner host (`api-public` still 301s Partner routes to `app`, re-probed 2026-12-03); no relay switch.
- **Done when:** `pnpm check` green; `test/key-rotation/rotation.test.ts` self-heal cases fail when the cron wiring is
  disabled; spec 10/09/01, `OBSERVABILITY.md` and `docs/SYSTEM-MAP.md` updated in the same change.

### Post-launch (P2)
- **TASK-702** Sender stamp card (PR-23, P2, counsel first) · **TASK-703** Multi-outlet owner (PR-24, P2).
- **TASK-704** Shift & Laci Kasir UI (P2, DEC-241 — API, route, drawer math and tests kept; UI hidden until owner asks).

---

## Coverage map

| Milestone | Tasks | PRD requirements | Decisions / ADRs |
|---|---|---|---|
| **M1** | TASK-101..112, close 199 (archived) | PR-01, PR-04, PR-05 (math) | DEC-201, 202, 209–211, 215, 217, 227, 228; ADR-0001, 0002, 0006 |
| **M2** | TASK-201..208, close 299 (archived) | PR-02, PR-02b, PR-03, PR-11 | DEC-203–205, 209, 218, 219, 226, 230, 233; ADR-0003, 0004 |
| **M3** | TASK-301..311, close 399 (archived) | PR-05..10, PR-14, PR-15, PR-18 | DEC-206, 208, 212, 213, 218, 220–225, 229, 231; ADR-0004, 0005 |
| **M4** | TASK-401..405, close 499 (archived) | PR-12, PR-13, PR-16, PR-17, PR-20 | DEC-206, 216; ADR-0005 |
| **M5** | TASK-501..505, close 599 (archived) | PR-03, PR-19, PR-21 | DEC-202, 207, 214, 218, 228 |
| **M6** | TASK-601 (DONE), TASK-603 (DONE), TASK-602, TASK-604 | production readiness | DEC-219, 228, 232, 235; ADR-0006 §7 |
| **Follow-up / Post-launch** | TASK-701, 705, DEC-245..251, TASK-706..713 (archived); TASK-714 (`/panduan`); TASK-702..704 | PR-22..24, 2026-11-25 refresh F1–F8, `/panduan` | DEC-241–255 |
