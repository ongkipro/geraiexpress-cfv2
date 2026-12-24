# Code Map — geraiexpress-cfv2

Repository index: where each host, module, table and job lives and the rule holding there. It holds no state or
decision: rules are in [AGENTS.md](AGENTS.md), state in [STATUS.md](STATUS.md), the queue in [TASKS.md](TASKS.md),
decisions in [DECISIONS.md](DECISIONS.md) and [docs/adr/](docs/adr), contracts in [ARCHITECTURE.md](ARCHITECTURE.md)
and [docs/spec/](docs/spec), procedure in [docs/WORKFLOW.md](docs/WORKFLOW.md). Hosts, bindings, storage and counts:
[docs/SYSTEM-MAP.md](docs/SYSTEM-MAP.md); diagrams: [docs/DIAGRAMS.md](docs/DIAGRAMS.md).

- **Find:** `codemap --find <terms>` ranks entries below.
- **Maintain:** `codemap --changed <base>` lists changed/uncovered paths; `codemap --check` verifies links and notes; `codemap` refreshes counts.
- **Shape:** list item linking a path to itself, then `:` and its rule. Describe code today.

<!-- codemap:coverage
# Every path a pattern selects must be linked below. `*` is one segment, `**` any depth,
# `!pattern` excludes a path and everything under it.
*
!**/.*
!**/*.md
!pnpm-lock.yaml
!docs/evidence
!docs/review
!docs/archive
apps/*
apps/worker/src/*
apps/worker/src/do/gerai-vault/*
apps/web-app/src/*
apps/web-app/src/routes/*
apps/web-app/src/components/*
apps/web-owner/src/*
apps/web-owner/src/routes/*
packages/*
packages/*/src/*
packages/db/migrations/*
scripts/*
infra/partner-relay/*
-->

<!-- codemap:inventory:start (rendered by codemap; do not edit) -->

| Coverage pattern | Members |
|---|---|
| `*` | 14 |
| `apps/*` | 3 |
| `apps/worker/src/*` | 34 |
| `apps/worker/src/do/gerai-vault/*` | 24 |
| `apps/web-app/src/*` | 11 |
| `apps/web-app/src/routes/*` | 16 |
| `apps/web-app/src/components/*` | 8 |
| `apps/web-owner/src/*` | 8 |
| `apps/web-owner/src/routes/*` | 8 |
| `packages/*` | 5 |
| `packages/*/src/*` | 31 |
| `packages/db/migrations/*` | 2 |
| `scripts/*` | 8 |
| `infra/partner-relay/*` | 7 |

<!-- codemap:inventory:end -->

## Quick find

- [apps/worker/src/host/classify.ts](apps/worker/src/host/classify.ts), [apps/worker/src/host/lookup.ts](apps/worker/src/host/lookup.ts): Tenant security boundary (R4): normalised Host → ineligible hosts refused → DCV pass-through (GET/HEAD, tenant candidates only) → exact platform match → authoritative D1 lookup (≤ 30 s in-isolate cache); never KV.
- [apps/worker/src/do/gerai-vault/stub.ts](apps/worker/src/do/gerai-vault/stub.ts): The only way to address a tenant object; `tenantId` comes from a verified host or session, never a request body.
- [apps/worker/src/dto/projection.ts](apps/worker/src/dto/projection.ts): `projectFor(role, value)` strips seller cost, discount, margin, cashback and Mengantar balance for `cashier` on the server.
- [apps/worker/src/do/gerai-vault/dispatch](apps/worker/src/do/gerai-vault/dispatch): Checkout and dispatch: write-ahead journal, provider call between two transactions, unknown outcome read back, never replayed (ADR-0004).
- [packages/domain/src/money](packages/domain/src/money): Integer Rupiah / bps math; every money function has a worked example in its unit test.
- [apps/worker/src/pricing/quote/engine.ts](apps/worker/src/pricing/quote/engine.ts), [apps/worker/src/pricing/quote/service.ts](apps/worker/src/pricing/quote/service.ts): Quote: one Non-COD `courier=all` estimate per weight, COD passes per service, Lion Minipack at the counter only (DEC-273).
- [apps/worker/src/webhooks/verify.ts](apps/worker/src/webhooks/verify.ts): HMAC-SHA256 of `{x-timestamp}.{raw body}`, constant-time compare, stale timestamps refused.
- [packages/mengantar-sdk](packages/mengantar-sdk): Mengantar client: Zod-parsed responses, keyed URL never logged; Partner routes go through the relay in production, direct elsewhere. The one call outside it is the keyless base-discount read in [apps/worker/src/pricing/base-discounts.ts](apps/worker/src/pricing/base-discounts.ts).
- [packages/db/src/tenant.ts](packages/db/src/tenant.ts): Tenant migration list (`TENANT_MIGRATIONS`), append-only; a bump makes the release roll-forward only (DEC-254).

## Root

- [apps](apps): The three deployables built into one Worker: `worker` (all hosts), `web-app` (`app.` SPA), `web-owner` (`owner.` SPA).
- [packages](packages): Shared libraries with no Worker bindings: db schema/migrations, domain rules, Mengantar SDK, telemetry, thermal print.
- [scripts](scripts): Node tooling run by `package.json` scripts and CI: gates, deploy, DO migrate, probes, guides; throwaway helpers stay outside the tree.
- [infra](infra): The only non-Cloudflare runtime: the stateless Partner-API egress relay (DEC-219/DEC-235).
- [e2e](e2e): Playwright specs (one per screen family) on `phone-390`, `tablet-768` and `desktop-1280`, with `iphone-webkit` for mobile-search, print and dashboard only, against a local `wrangler dev` with mock Mengantar; fresh `.wrangler/state-e2e-<run>` per run (DEC-249).
- [design](design): `admin-contract.json` (desk-scale size contract, DEC-239) read by the admin geometry check; `brief.md` and pattern refs.
- [docs](docs): Specs, visual contracts, ADRs, runbooks, research; `evidence/`, `review/` and `archive/` are immutable records, not maps.
- [wrangler.jsonc](wrangler.jsonc): One Worker, `env.staging` and `env.production`; bindings (D1, DOs, R2, Queues, KV area cache, send_email, ASSETS), crons and routes.
- [package.json](package.json): Root scripts: `check` (typecheck + lint + unit + build + worker + bundle audit), `check:fast`, `e2e`, `gate`, `deploy:*`, `do:migrate`.
- [pnpm-workspace.yaml](pnpm-workspace.yaml): Workspaces `apps/*`, `packages/*`; only esbuild and workerd may run build scripts.
- [vitest.config.ts](vitest.config.ts): Node unit project (packages, SPA `*.test.ts`, scripts, relay); Workers tests run from `apps/worker` (`pnpm test:worker`).
- [playwright.config.ts](playwright.config.ts): Starts `wrangler dev` on `GX_E2E_PORT` (default 8787; `GX_REUSE_SERVER` attaches to a running one), prunes stale e2e state, four projects.
- [eslint.config.js](eslint.config.js): One flat config, `--max-warnings=0`; minified public vendor files are ignored.
- [tsconfig.json](tsconfig.json), [tsconfig.base.json](tsconfig.base.json): Strict TypeScript base shared by every workspace; each workspace typechecks itself.
- [.github/workflows](.github/workflows): Hosted `ci.yml` and manual staging/production deploy workflows (DEC-253); local CI fallback per DEC-266/274.

## Worker — `apps/worker`

- [apps/worker](apps/worker): Worker package: `src/`, `test/` (own Vitest config for `workerd` pools), generated `worker-configuration.d.ts` is ignored.
- [apps/worker/src](apps/worker/src): The one Cloudflare Worker (Hono): host classifier, SPA serving, `/api/app`, `/api/owner`, `/api/v1`, MCP, `hooks.`, brand and mini-site SSR, crons, queues, two Durable Objects.
- [apps/worker/test](apps/worker/test): Workers Vitest in `workerd`, one folder per concern; `isolation/` is the R4 suite (spec 11 §8), `migrations/tenant.test.ts` the tenant upgrade proof.
- [apps/worker/src/index.ts](apps/worker/src/index.ts): Entry: `fetch` classifies the host and routes path families owned by one context (others are a neutral 404, ADR-0002); `scheduled` and `queue` fan-out.
- [apps/worker/src/env.d.ts](apps/worker/src/env.d.ts), [apps/worker/src/env-secrets.d.ts](apps/worker/src/env-secrets.d.ts): Binding types; optional secrets stay out of `secrets.required` so local dev and CI run in mock mode.
- [apps/worker/src/api](apps/worker/src/api): `app.ts` (`/api/app`, every route registered with an auth level and a projection; unsafe methods same-origin only), `owner.ts` (`/api/owner`), `registry.ts`.
- [apps/worker/src/api-v1](apps/worker/src/api-v1): Partner OpenAPI `/api/v1`: one route table drives Zod validation, scopes, handlers and `openapi.json`; Bearer `gx_live_…` only, cookies ignored.
- [apps/worker/src/mcp](apps/worker/src/mcp): Outlet MCP on `app.` `/mcp` (thin adapters over `/api/v1` through `invoke`, same scopes, cap and projection) and the public MCP.
- [apps/worker/src/auth](apps/worker/src/auth): Sign-in, sessions, host-only `__Host-` cookies, CSRF, throttles, Turnstile, TOTP, recovery codes and `Akun Saya`; never logs an address, code or token.
- [apps/worker/src/host](apps/worker/src/host): Host → context and tenant resolution from D1 (see Quick find).
- [apps/worker/src/hostnames](apps/worker/src/hostnames): Custom domains: D1 `tenant_hostnames` is the source; Cloudflare for SaaS driven only from here via Queue `gx-hostnames` (≤ 15 issuances/min) and a 10-min poll.
- [apps/worker/src/assets](apps/worker/src/assets): Serves each SPA from ASSETS strictly by verified host (`/app/*` vs `/owner/*`); source maps refused (DEC-210).
- [apps/worker/src/http](apps/worker/src/http): JSON envelope (user-safe Indonesian `message`), HSTS, static page helpers, request parsing.
- [apps/worker/src/dto](apps/worker/src/dto): Role projection (see Quick find).
- [apps/worker/src/admin](apps/worker/src/admin): Super Admin console APIs: overview, gerai, monitor (cross-tenant read with PII audit), audit + relay health + key rotation, Mengantar Partner config, legal profile.
- [apps/worker/src/onboarding](apps/worker/src/onboarding): `/daftar` → Mengantar seller provisioning through the Partner API, seller verification status, API-key change by emailed code (DEC-203/264/268/269/271).
- [apps/worker/src/mengantar](apps/worker/src/mengantar): Client factory (env + Super Admin D1 overrides): `mock` locally, sandbox on staging, Partner via relay on production; `mock.ts` is the in-process fake.
- [apps/worker/src/couriers](apps/worker/src/couriers): Area search with a KV cache (public, non-tenant data only; 7-day TTL) and the courier catalog/preferences.
- [apps/worker/src/pricing](apps/worker/src/pricing): Quote engine and service, discount rules + routes, Mengantar base discount monitor (DEC-268, reference only).
- [apps/worker/src/bulk](apps/worker/src/bulk): `Paket Massal`: parse/validate rows, area match and quote through Queue `gx-bulk` (never on the request path), serialized dispatch in the tenant object.
- [apps/worker/src/labels](apps/worker/src/labels): `LabelData` from an issued shipment's immutable snapshots (masking already resolved).
- [apps/worker/src/webhooks](apps/worker/src/webhooks): `hooks.` ingest: token hash → D1 route → tenant object verifies and stores the raw body in one transaction → Queue; partner webhook routes by seller (DEC-271).
- [apps/worker/src/cron](apps/worker/src/cron): Daily tenant-object backup export to R2 (02:00 WIB) and the finance sync fan-out and queue consumer; the `/invoices` read is `financeRun` in the vault `index.ts` (newest first every 15 min; `updatedSince` only in the daily rescan, DEC-273).
- [apps/worker/src/analytics](apps/worker/src/analytics): Dashboard SQL over the tenant's own tables with WIB bounds; `Estimasi Laba` and `Laba Kas` never summed.
- [apps/worker/src/status](apps/worker/src/status): `Status Operasional` verdict builder (setup vs problem), pure over gathered inputs, no PII.
- [apps/worker/src/telemetry](apps/worker/src/telemetry): Operator checks and owner alerts to `ALERT_WEBHOOK_URL` (one per key per 30 min, D1 `alert_state`).
- [apps/worker/src/email](apps/worker/src/email): Outbox with leased claims, Indonesian templates, the only caller of `env.EMAIL.send`; logs only `to_email_hash`.
- [apps/worker/src/notifications](apps/worker/src/notifications): In-app notifications stored in the tenant object; links must be same-origin app paths.
- [apps/worker/src/media](apps/worker/src/media): R2 keys `t/<tenant_id>/<purpose>/<uuid>`; reads via short-lived HMAC URLs bound to tenant, key and expiry.
- [apps/worker/src/minisite](apps/worker/src/minisite): `<slug>.geraimitra.com` SSR: Cek Ongkir (publish prices), `Kirim dari Rumah` 48 h QR pre-booking, masked public tracking.
- [apps/worker/src/brand](apps/worker/src/brand): `geraiexpress.com` multi-page SEO SSR with zero cookies, `/panduan` guide, legal footer from filled fields only (DEC-218), 3D hero source.
- [apps/worker/src/demo](apps/worker/src/demo): Read-only demo account: its own vault, simulated rates, zero live keys, POST allow-list.
- [apps/worker/src/ops](apps/worker/src/ops): `/internal/ops/*` on `owner.` with `OPS_TOKEN`: alert drill, backup restore, admin bootstrap, DO migrate, demo seed. Local only: `/internal/dev/last-mail`, and `/internal/dev/preview` (also on `app.`).
- [apps/worker/src/crypto](apps/worker/src/crypto): Web Crypto only: AES-256-GCM AEAD, constant-time compare, hashing.
- [apps/worker/src/lib](apps/worker/src/lib): Geocoding proxy that strips phones, RT/RW and house numbers before forwarding or caching.
- [apps/worker/src/do](apps/worker/src/do): Durable Objects: `gerai-vault` (tenant data, ADR-0006) and `partner-quota` (global Partner API quota: 60/min, 1,000 registrations/day WIB).

### `GeraiVaultDO` — `apps/worker/src/do/gerai-vault`

- [apps/worker/src/do/gerai-vault/index.ts](apps/worker/src/do/gerai-vault/index.ts): The RPC surface; feature folders are mostly synchronous SQL helpers the RPCs run inside `transactionSync`; `credentials/rotation.ts` runs in the Worker, and parts of `tickets` and `returns` are async.
- [apps/worker/src/do/gerai-vault/stub.ts](apps/worker/src/do/gerai-vault/stub.ts): Addressing only through here (see Quick find).
- [apps/worker/src/do/gerai-vault/core](apps/worker/src/do/gerai-vault/core): Explicit `migrate(target)` (never in the constructor), `schema_version` row, one transaction per step; outbox to D1 `shipment_index`, `recipient_risk_index` and `tenant_daily_stats`.
- [apps/worker/src/do/gerai-vault/connection.ts](apps/worker/src/do/gerai-vault/connection.ts): Seller key and webhook secret stored AES-256-GCM-encrypted; plaintext leaves only to the server-side SDK call.
- [apps/worker/src/do/gerai-vault/credentials](apps/worker/src/do/gerai-vault/credentials): Seller key rotation fence (ADR-0004 §5); every state change is an RPC into the object.
- [apps/worker/src/do/gerai-vault/dispatch](apps/worker/src/do/gerai-vault/dispatch): Checkout and dispatch (see Quick find).
- [apps/worker/src/do/gerai-vault/payment](apps/worker/src/do/gerai-vault/payment): Counter payment record: every money event appends `counter_receipts` in the shipment's transaction; the outlet holds the money.
- [apps/worker/src/do/gerai-vault/slug](apps/worker/src/do/gerai-vault/slug): CSPRNG `INV` slug, uniqueness by the object's PRIMARY KEY, regenerate on conflict.
- [apps/worker/src/do/gerai-vault/api-spend](apps/worker/src/do/gerai-vault/api-spend): Per-API-key daily Rupiah cap, written and released in the same transaction as the spend or non-issue.
- [apps/worker/src/do/gerai-vault/bulk](apps/worker/src/do/gerai-vault/bulk): `Paket Massal` rows: pending → needs_fix | ready → created (one INV each) | removed.
- [apps/worker/src/do/gerai-vault/status](apps/worker/src/do/gerai-vault/status): Observation, history row, projection and outbox row commit together (spec 01 §3).
- [apps/worker/src/do/gerai-vault/listing](apps/worker/src/do/gerai-vault/listing): `Kiriman` list: tab counts, search by INV/AWB/name/phone, WIB period; numbered pages for the screen, keyset cursor for CSV export and API v1.
- [apps/worker/src/do/gerai-vault/pickup](apps/worker/src/do/gerai-vault/pickup): `Surat Jalan`: one open batch per courier; scan guard refuses wrong courier, cancelled, AWB-less or already handed-over INVs.
- [apps/worker/src/do/gerai-vault/returns](apps/worker/src/do/gerai-vault/returns): Meja Retur: intake, audited sender reveal, one-time 4-digit `Kode Ambil`.
- [apps/worker/src/do/gerai-vault/tickets](apps/worker/src/do/gerai-vault/tickets): Mengantar ticket mirror (headers only, DEC-275): sync at most every 5 min per gerai (read, `POST /tickets/sync`, 30-min `ticket_sync` timer while a ticket is open), create by INV (courier/resi from the INV), reply never resent blindly.
- [apps/worker/src/do/gerai-vault/exceptions](apps/worker/src/do/gerai-vault/exceptions): `Kendala & Klaim`: six sub-filters (incl. `perlu_tindakan`), per-courier claim countdowns, claim packets, claim-expiry sweep; the stuck sweep (`flagStuck`) is in `status`.
- [apps/worker/src/do/gerai-vault/finance](apps/worker/src/do/gerai-vault/finance): Book 2 Mengantar mirror: `/invoices` upsert with PII stripped, reconcile to INVs, `Selisih` findings; never mixed with the counter book.
- [apps/worker/src/do/gerai-vault/shift](apps/worker/src/do/gerai-vault/shift): Cash drawer shifts and sender COD payout; money counts in the shift where its receipt was written.
- [apps/worker/src/do/gerai-vault/contacts](apps/worker/src/do/gerai-vault/contacts): Contacts with validation shared by every entry point.
- [apps/worker/src/do/gerai-vault/masking](apps/worker/src/do/gerai-vault/masking): Masking settings; platform kill-switch and daily quota come from D1 and are consumed in the same transaction.
- [apps/worker/src/do/gerai-vault/minisite](apps/worker/src/do/gerai-vault/minisite): Mini-site data projected inside the object: public tracking carries initials and district + city; the full recipient name only for a delivered INV after the 4-digit phone gate (5 wrong → 15 min lock).
- [apps/worker/src/do/gerai-vault/customer-display](apps/worker/src/do/gerai-vault/customer-display): Layar Pelanggan pairings: only SHA-256(token) stored, one live pairing per member, dies with its shift.
- [apps/worker/src/do/gerai-vault/settings](apps/worker/src/do/gerai-vault/settings): Settings forms with Indonesian field errors; NPWP encrypted.
- [apps/worker/src/do/gerai-vault/backup](apps/worker/src/do/gerai-vault/backup): Daily logical export to R2 on top of DO point-in-time recovery.

## Workspace SPA — `apps/web-app` (`app.`)

- [apps/web-app](apps/web-app): Vite + React 19 SPA; `public/` holds courier logos, `/panduan` screenshots and minified brand vendor JS.
- [apps/web-app/src](apps/web-app/src): Source root; Bahasa Indonesia copy only, desk-scale contract (DEC-239).
- [apps/web-app/src/main.tsx](apps/web-app/src/main.tsx), [apps/web-app/src/app.tsx](apps/web-app/src/app.tsx): Boot: no English browser validation bubble reaches an operator (DEC-247); query client and router.
- [apps/web-app/src/router.tsx](apps/web-app/src/router.tsx): Route tree with code splitting and hover preloading.
- [apps/web-app/src/index.css](apps/web-app/src/index.css), [apps/web-app/src/styles](apps/web-app/src/styles): Tailwind entry and `theme.css` (light-only palette, DEC-222), shared with the owner SPA.
- [apps/web-app/src/shell](apps/web-app/src/shell): App shell and sidebar (6 menu keys, 8 entries, DEC-241/DEC-275), page states, workspace session (already projected by role).
- [apps/web-app/src/lib](apps/web-app/src/lib): Same-origin `/api/app` client (Indonesian server messages), XLSX reader, POS config, Turnstile, stale-chunk recovery.
- [apps/web-app/src/hooks](apps/web-app/src/hooks): Viewport hooks (mobile breakpoint, visual viewport for the on-screen keyboard).
- [apps/web-app/src/print](apps/web-app/src/print): Print client: exact-size PDF in the browser print dialog, ESC/POS for 58 mm (DEC-224).
- [apps/web-app/src/components](apps/web-app/src/components): Shared components; `ui/` are shadcn primitives (re-adding overwrites edits: back up first).
- [apps/web-app/src/components/admin](apps/web-app/src/components/admin): Shared admin kit (DEC-236) used by both SPAs: PageHeader, SectionCard, states, DataTable, bar chart, courier logos.
- [apps/web-app/src/components/ui](apps/web-app/src/components/ui): shadcn primitives (Base UI).
- [apps/web-app/src/components/auth](apps/web-app/src/components/auth): Auth card layout for sign-in, reset and invitation screens.
- [apps/web-app/src/components/masking](apps/web-app/src/components/masking): Masking preset chooser for the counter.
- [apps/web-app/src/components/period-filter](apps/web-app/src/components/period-filter): `PeriodFilter` (WIB calendar days, DEC-221).
- [apps/web-app/src/components/area-picker.tsx](apps/web-app/src/components/area-picker.tsx): Mengantar area search; the value is set only by choosing a result row.
- [apps/web-app/src/components/location-pin-picker.tsx](apps/web-app/src/components/location-pin-picker.tsx): Zero-dependency slippy-map center-pin picker (`Lokasi Saya`).
- [apps/web-app/src/components/weight-input.tsx](apps/web-app/src/components/weight-input.tsx): Integer grams, default 1000, gram/kg toggle with unit-mistake guards (DEC-215).
- [apps/web-app/src/routes](apps/web-app/src/routes): One folder per URL family.
- [apps/web-app/src/routes/index](apps/web-app/src/routes/index): Beranda: period filter, KPI and charts (owner), Kasir view.
- [apps/web-app/src/routes/kasir](apps/web-app/src/routes/kasir): Counter: Kiriman Satuan, Paket Massal, Cek Ongkir, Cek Resi, Shift Loket, Layar Pelanggan.
- [apps/web-app/src/routes/kiriman](apps/web-app/src/routes/kiriman): Shipment hub: list, detail, pickup + Surat Jalan, Meja Retur, Kendala & Klaim, Riwayat Massal, Cetak Resi Massal.
- [apps/web-app/src/routes/kontak](apps/web-app/src/routes/kontak): Contacts with per-contact shipment history and risk.
- [apps/web-app/src/routes/keuangan](apps/web-app/src/routes/keuangan): Dual book; owner only (the API refuses Kasir).
- [apps/web-app/src/routes/pengaturan](apps/web-app/src/routes/pengaturan): Settings pages: profile, members, Mengantar key, printer, masking, mini-site, domain, API keys and more.
- [apps/web-app/src/routes/tiket](apps/web-app/src/routes/tiket): `Tiket` workstation (visual 06 §5): tab counts as the summary, split pane ≥ 1024, conversation route on phones, reply composer with attachments, `Buat Tiket` sheet; no browser polling.
- [apps/web-app/src/routes/status](apps/web-app/src/routes/status): `Status Operasional` (owner only).
- [apps/web-app/src/routes/notifikasi](apps/web-app/src/routes/notifikasi): Notifications grouped by WIB day.
- [apps/web-app/src/routes/akun](apps/web-app/src/routes/akun): `Akun Saya`: profile, password, email change by OTP, sessions.
- [apps/web-app/src/routes/bantuan](apps/web-app/src/routes/bantuan): Searchable counter guides.
- [apps/web-app/src/routes/daftar](apps/web-app/src/routes/daftar): Registration wizard: Gerai → Titik Jemput (kecamatan → kelurahan) → Akun (email + OTP; skipped when signed in), then `/daftar/status`.
- [apps/web-app/src/routes/masuk](apps/web-app/src/routes/masuk), [apps/web-app/src/routes/lupa-sandi](apps/web-app/src/routes/lupa-sandi), [apps/web-app/src/routes/atur-sandi](apps/web-app/src/routes/atur-sandi), [apps/web-app/src/routes/undangan](apps/web-app/src/routes/undangan): Sign-in, password reset request and set, invitation acceptance.

## Super Admin SPA — `apps/web-owner` (`owner.`)

- [apps/web-owner](apps/web-owner): Vite SPA reusing the web-app admin kit through the `@shared` alias (→ `apps/web-app/src`); theme CSS and `@source` use relative paths.
- [apps/web-owner/src](apps/web-owner/src): Source root; 5 menus; read and configure only, never acts on a gerai's shipments.
- [apps/web-owner/src/main.tsx](apps/web-owner/src/main.tsx), [apps/web-owner/src/app.tsx](apps/web-owner/src/app.tsx), [apps/web-owner/src/router.tsx](apps/web-owner/src/router.tsx): Boot and route tree; each console page is its own chunk (TASK-747).
- [apps/web-owner/src/index.css](apps/web-owner/src/index.css): Imports the web-app theme.
- [apps/web-owner/src/shell](apps/web-owner/src/shell): Console shell.
- [apps/web-owner/src/lib](apps/web-owner/src/lib): `/api/owner` client and console helpers.
- [apps/web-owner/src/components](apps/web-owner/src/components): Page helpers over the shared kit, reason dialog (TOTP + reason actions), recovery codes.
- [apps/web-owner/src/routes](apps/web-owner/src/routes): One folder per console page.
- [apps/web-owner/src/routes/index](apps/web-owner/src/routes/index): `Ringkasan` with the same kit as the gerai dashboard.
- [apps/web-owner/src/routes/gerai](apps/web-owner/src/routes/gerai): Gerai list and detail, custom-hostname states in operator words.
- [apps/web-owner/src/routes/pengawasan](apps/web-owner/src/routes/pengawasan): Cross-tenant read-only search and COD risk radar.
- [apps/web-owner/src/routes/tarif](apps/web-owner/src/routes/tarif): Discount rules, partner schedule, base discount monitor.
- [apps/web-owner/src/routes/sistem](apps/web-owner/src/routes/sistem): Integration and relay health, Mengantar Partner config, audit log, admin access, company profile.
- [apps/web-owner/src/routes/akun](apps/web-owner/src/routes/akun), [apps/web-owner/src/routes/masuk](apps/web-owner/src/routes/masuk), [apps/web-owner/src/routes/totp](apps/web-owner/src/routes/totp): Own profile and security, sign-in, TOTP challenge (enrolment QR shown once).

## Packages

- [packages/db](packages/db): Drizzle schema and the two forward-only migration tracks.
- [packages/db/src](packages/db/src): Schema and migration bundling.
- [packages/db/src/index.ts](packages/db/src/index.ts): Package exports.
- [packages/db/src/schema](packages/db/src/schema): Drizzle schemas mirroring the SQL: `control.ts` (D1 control plane) and `tenant.ts` (`GeraiVaultDO`).
- [packages/db/src/tenant.ts](packages/db/src/tenant.ts): Tenant migration list (see Quick find).
- [packages/db/src/sql.d.ts](packages/db/src/sql.d.ts): `.sql` Text module typing.
- [packages/db/migrations](packages/db/migrations): Never edit a migration any remote database or deployed object has seen.
- [packages/db/migrations/control](packages/db/migrations/control): D1 control plane, expand-only.
- [packages/db/migrations/tenant](packages/db/migrations/tenant): Every `GeraiVaultDO`; idempotent per object, expand then contract across releases.
- [packages/domain](packages/domain): Pure business rules, no I/O; unit-tested.
- [packages/domain/src](packages/domain/src): Rule modules.
- [packages/domain/src/index.ts](packages/domain/src/index.ts): Package exports.
- [packages/domain/src/money](packages/domain/src/money): Integer money math (see Quick find).
- [packages/domain/src/weight](packages/domain/src/weight): Integer gram and volumetric math (DEC-215).
- [packages/domain/src/cashback](packages/domain/src/cashback): Deferred cashback states: PENDING at dispatch → RELEASED 24 h after delivered.
- [packages/domain/src/status](packages/domain/src/status): Status = two order-independent projections + one pure combine.
- [packages/domain/src/claims](packages/domain/src/claims): Per-courier claim filing windows.
- [packages/domain/src/masking](packages/domain/src/masking): Three-way identity masking presets (ADR-0005).
- [packages/domain/src/contacts](packages/domain/src/contacts): Phone normalisation to `08…`, address sanity, text cleaning, recipient COD risk badge; COD fee rules are in `money`.
- [packages/domain/src/bulk](packages/domain/src/bulk): RFC 4180 CSV parsing for `Paket Massal` (BOM, `;` from Excel ID locale).
- [packages/domain/src/period](packages/domain/src/period): Asia/Jakarta calendar-day ranges.
- [packages/domain/src/slug](packages/domain/src/slug): 7-char INV slug alphabet without 0/O/1/I/L/U.
- [packages/domain/src/geo.ts](packages/domain/src/geo.ts): Indonesia coordinate parsing and map-link extraction.
- [packages/mengantar-sdk](packages/mengantar-sdk): Mengantar clients (see Quick find).
- [packages/mengantar-sdk/src](packages/mengantar-sdk/src): Client sources.
- [packages/mengantar-sdk/src/index.ts](packages/mengantar-sdk/src/index.ts): Package exports.
- [packages/mengantar-sdk/src/public](packages/mengantar-sdk/src/public): Public API v2 client and transport (timeouts, redacted errors).
- [packages/mengantar-sdk/src/partner](packages/mengantar-sdk/src/partner): Partner API client: four signed POST routes; transport `relay` in production, `direct` in staging and local.
- [packages/telemetry](packages/telemetry): Structured diagnostic events (OBSERVABILITY.md), never the audit trail.
- [packages/telemetry/src](packages/telemetry/src): Event sources.
- [packages/telemetry/src/index.ts](packages/telemetry/src/index.ts): `EVENTS` table and `emit()`, secret/PII redaction, Public API anomaly evaluators.
- [packages/thermal-print](packages/thermal-print): Labels, receipts and manifests; the only dependency is `uqr` (QR encoding).
- [packages/thermal-print/src](packages/thermal-print/src): Print sources.
- [packages/thermal-print/src/index.ts](packages/thermal-print/src/index.ts): Package exports.
- [packages/thermal-print/src/model.ts](packages/thermal-print/src/model.ts): Everything printed, already resolved by the server (masking applied, integer IDR).
- [packages/thermal-print/src/label.ts](packages/thermal-print/src/label.ts): 100 mm sticker PDFs and SVG previews (DEC-224).
- [packages/thermal-print/src/roll58.ts](packages/thermal-print/src/roll58.ts): 58 mm roll label + `Struk Jujur` in exactly 32 columns.
- [packages/thermal-print/src/escpos.ts](packages/thermal-print/src/escpos.ts): ESC/POS bytes with native Code 128 and QR.
- [packages/thermal-print/src/manifest.ts](packages/thermal-print/src/manifest.ts): A4 `Surat Jalan` PDF.
- [packages/thermal-print/src/pdf.ts](packages/thermal-print/src/pdf.ts): Minimal vector PDF writer at exact physical size.
- [packages/thermal-print/src/code128.ts](packages/thermal-print/src/code128.ts): Code 128 B/C module widths.
- [packages/thermal-print/src/poster.ts](packages/thermal-print/src/poster.ts): A4/A5 counter QR poster for the mini-site.
- [packages/thermal-print/src/qr-svg.ts](packages/thermal-print/src/qr-svg.ts): QR as one inline SVG path.
- [packages/thermal-print/src/courier-marks.ts](packages/thermal-print/src/courier-marks.ts): 1-bit vector courier marks.

## Scripts and infra

- [scripts/ci](scripts/ci): `integrated-gate.sh` (`pnpm gate`, nine fail-fast gates), bundle audit (no source maps or secrets, DEC-210), route scan.
- [scripts/deploy](scripts/deploy): Staging and production deploy pipeline; warns when a tenant DO migration is pending; `--local-ci` per DEC-266/274.
- [scripts/do-migrate](scripts/do-migrate): `pnpm do:migrate`: migrate every tenant object with stale-isolate retries.
- [scripts/probes](scripts/probes): Probes from OBSERVABILITY.md (`name|url|status|contains|latency`).
- [scripts/email](scripts/email): Read-only DNS deliverability gate (DoH).
- [scripts/backup](scripts/backup): Local D1 dump for the restore drill.
- [scripts/dev](scripts/dev): `clean:e2e-state` (prunes state folders older than 2 h), preview seeding.
- [scripts/panduan](scripts/panduan): Local `/panduan` screenshot capture on `wrangler dev` with mock data, then image optimisation.
- [infra/partner-relay](infra/partner-relay): Stateless static-egress forwarder for the 4 Partner routes, co-hosted on `99ribu-prod`.
- [infra/partner-relay/relay.mjs](infra/partner-relay/relay.mjs), [infra/partner-relay/relay.d.mts](infra/partner-relay/relay.d.mts): Forwarding core: allow-listed targets only, shared secret checked, nothing stored or logged.
- [infra/partner-relay/server.mjs](infra/partner-relay/server.mjs): HTTP entry, config only from the environment, `PORT` default 8080.
- [infra/partner-relay/verify.mjs](infra/partner-relay/verify.mjs): Spec 10 §6 checks against a running relay.
- [infra/partner-relay/Dockerfile](infra/partner-relay/Dockerfile), [infra/partner-relay/compose.yaml](infra/partner-relay/compose.yaml): Container build and deploy on the relay VPS.
- [infra/partner-relay/test](infra/partner-relay/test): Node tests for relay and server.
