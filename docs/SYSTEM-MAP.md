# System Map — GeraiExpress v2 (`geraiexpress-cfv2`)

Navigation map of what exists **in code today**: where each concern lives, which host serves what, what is stored
where, and which command proves it. It states facts read from the tree; it owns no contract, decision or status.

| Need | Owner |
|---|---|
| Rules and invariants | [`AGENTS.md`](../AGENTS.md) |
| Current state, evidence, blockers | [`STATUS.md`](../STATUS.md) |
| Work queue | [`TASKS.md`](../TASKS.md) |
| Decisions | [`DECISIONS.md`](../DECISIONS.md), [`docs/adr/`](adr/) |
| Contracts | [`ARCHITECTURE.md`](../ARCHITECTURE.md), [`docs/spec/`](spec/), [`docs/visual/`](visual/) |
| Diagrams (context, ERD, sequences, state machines) | [`docs/DIAGRAMS.md`](DIAGRAMS.md) |
| Change history per release | [`BUILD-LOG.md`](../BUILD-LOG.md) |
| How to change, verify, review, release | [`docs/WORKFLOW.md`](WORKFLOW.md) |

**Verified against** `610fe1b6` (2026-12-25): files, lines, tests, migrations, bindings, tables, vault RPC methods, routes,
crons and queues were counted in the code (§10). The prose of §3, §8 and §9 was not re-read line by line. File-level
index: [`CODEMAP.md`](../CODEMAP.md) (`codemap --find`, `codemap --check`).
When the map and the code disagree, the code wins: fix the map in the same change. Refresh it at every milestone close
and whenever a host, binding, migration, route family or script is added or removed. §10 lists the commands that
regenerate the numbers.

## 1. Where to look

| Task | Start here |
|---|---|
| Which host serves a request | `apps/worker/src/index.ts` → `host/classify.ts`, `host/lookup.ts` |
| Add or change a workspace API route | `apps/worker/src/api/app.ts` (`r(method, path, auth, projection, handler)`), `api/registry.ts`, `dto/projection.ts` |
| Add or change a Super Admin API route | `apps/worker/src/api/owner.ts`, `admin/{overview,gerai,monitor,audit,mengantar,legal}/`, `pricing/rules/routes.ts` |
| Sign-in, sessions, cookies, CSRF, TOTP, recovery codes | `apps/worker/src/auth/` (`flows.ts`, `session.ts`, `cookies.ts`, `csrf.ts`, `throttle.ts`, `turnstile.ts`, `account/`, `totp/`, `recovery/`) |
| Tenant data and every balance-affecting step | `apps/worker/src/do/gerai-vault/index.ts` (RPC surface) and its feature folders; address it only through `do/gerai-vault/stub.ts` |
| Mengantar calls (Public API, Partner API, relay, mock) | `packages/mengantar-sdk/`, `apps/worker/src/mengantar/{factory,mock}.ts`, `do/partner-quota/` |
| Webhook ingest and status combination | `apps/worker/src/webhooks/{ingest,verify,settings}.ts`, `do/gerai-vault/status/`, `packages/domain/src/status/` |
| Quotes, discount rules, cashback | `apps/worker/src/pricing/quote/{engine,service,messages}.ts`, `pricing/rules/`, `packages/domain/src/{money,cashback,weight}/` |
| Mengantar base discount monitor (DEC-268, reference only) | `apps/worker/src/pricing/base-discounts.ts`, `pricing/rules/routes.ts` (`/tarif/kebijakan*`), `apps/web-owner/src/routes/tarif/index.tsx` |
| Gerai registration wizard | `apps/web-app/src/routes/daftar/{page,akun,status}.tsx`, `apps/worker/src/onboarding/service.ts` |
| Labels, receipts, printing | `packages/thermal-print/`, `apps/worker/src/labels/build.ts`, `apps/web-app/src/print/` |
| Finance sync and reconciliation | `apps/worker/src/cron/finance/`, `do/gerai-vault/finance/` |
| Mini-site and brand site (public SSR) | `apps/worker/src/minisite/{index,html}.ts`, `do/gerai-vault/minisite/`, `apps/worker/src/brand/` |
| Custom domains (Cloudflare for SaaS) | `apps/worker/src/hostnames/{service,cloudflare}.ts` |
| Partner API and MCP | `apps/worker/src/api-v1/{index,keys}.ts`, `mcp/{protocol,outlet,public}.ts` |
| Transactional email | `apps/worker/src/email/{templates,outbox,mailer}.ts` |
| Operator checks, alerts, probes | `apps/worker/src/telemetry/{checks,alerts}.ts`, `packages/telemetry/`, `scripts/probes/` |
| Backups and restore | `apps/worker/src/cron/backup/`, `cron/media-backup/` (second bucket), `do/gerai-vault/backup/`, `ops/backup.ts`; restore of a real gerai: `ops/tenant-restore.ts`, `do/gerai-vault/restore/{state,merge}.ts` |
| Outlet map pin and geocoding | `apps/web-app/src/components/location-pin-picker.tsx`, `apps/worker/src/lib/geocode.ts`, `packages/domain/src/geo.ts` |
| Read-only demo account | `apps/worker/src/demo/{constants,seed-vault}.ts`, `ops/seed-demo.ts` |
| Schema change | `packages/db/migrations/{control,tenant}/`, `packages/db/src/tenant.ts` (`TENANT_MIGRATIONS`) |
| Workspace screens, sidebar, shared admin kit | `apps/web-app/src/router.tsx`, `shell/app-shell.tsx`, `components/admin/`, `lib/api.ts` |
| Super Admin screens | `apps/web-owner/src/router.tsx`, `shell/console-shell.tsx` (reuses the admin kit from `apps/web-app`) |

## 2. Repository layout

Tracked `ts`, `tsx`, `mjs`, `mts`, `sql`, `sh` files.

| Path | What | Files · lines |
|---|---|---|
| `apps/worker/src` | the one Cloudflare Worker: host classifier, SPA serving, `/api/app`, `/api/owner`, `/api/v1` Partner API + API keys, MCP (outlet + public), `hooks.` ingest, auth + `Akun Saya`, email outbox, onboarding, couriers + area search, pricing (rules + quote engine), labels, bulk queue, finance cron fan-out, daily prune, analytics, operational status, mini-site + brand SSR, custom domains, Super Admin console APIs (incl. Mengantar Partner config), demo seeder, ops (migrate, bootstrap, backup export/restore, alert drill), operator checks, geocoding (`lib/geocode.ts`), `GeraiVaultDO`, `PartnerQuotaDO` | 139 · 34,639 |
| `apps/worker/test` | Workers Vitest in `workerd`, one folder per concern (auth, account, admin, host, isolation, migrations, storage, slug, onboarding, partner, webhooks, status, key-rotation, couriers, pricing, contacts, dispatch, masking, labels, shift, bulk, listing, finance, pickup, returns, exceptions, minisite, brand, api-v1, mcp, mengantar-v2, hostnames, backup, telemetry, notifications, email, settings, analytics, customer-display, demo, dto, lib, ci route scan) | 106 · 29,429 |
| `apps/web-app/src` | Vite + React 19 SPA for `app.`: shell, Dashboard + `PeriodFilter`, `/kasir` (Kiriman Satuan, Paket Massal, Cek Ongkir, Cek Resi, Shift Loket, Layar Pelanggan), `/kiriman` hub (list, pickup + Surat Jalan, Meja Retur, Kendala & Klaim, Riwayat Massal, Cetak Resi Massal, detail), Kontak (+ per-contact shipment history), Keuangan (dual book), Pengaturan (10 pages), Status Operasional, Akun Saya, Bantuan, print client, admin kit (`components/admin/`, incl. `PageNav` pagination), stale-chunk recovery (`lib/chunk-recovery.ts`, shared with the owner SPA) | 179 · 32,939 |
| `apps/web-owner/src` | Vite + React 19 SPA for `owner.`: login, TOTP, console shell, Ringkasan, Gerai, Tarif & Kurir (incl. partner discount schedule and `Diskon Dasar Mengantar`), Pengawasan, Sistem & Audit, Akun | 56 · 7,193 |
| `packages/domain` | pure functions: integer money, weight, INV slug, status combine, cashback, contacts, masking, bulk CSV, WIB period, courier claim windows, geo (`geo.ts`: coordinate parsing, Indonesia bounds, pin validation) | 28 · 2,593 |
| `packages/db` | forward-only SQL: `migrations/control` (D1), `migrations/tenant` (every `GeraiVaultDO`); Drizzle schemas in `src/schema/` mirror every migrated table and `test/migrations/schema-drift.test.ts` compares both; the SQL is the reference | 66 · 3,175 |
| `packages/mengantar-sdk` | Public API client (Public API up to 2.3.0: `updatedSince`, `idempotencyKey`, tickets; Partner docs 2.1.0; redacting transport, Zod passthrough, order/address/time slots, receiver score, dropshippers, sandbox simulation, Pos COD refusal parser) + Partner client (direct or relay, `maybe_sent`) | 10 · 1,505 |
| `packages/telemetry` | structured events, redaction, Public API anomaly evaluators | 2 · 282 |
| `packages/thermal-print` | Code128, QR (PDF and SVG), label pages as PDF and SVG preview (`label_10x15_with_stub`, `label_10x10`, `label_10x15`), vector courier marks, 58 mm ESC/POS roll, A4 Surat Jalan, A4/A5 QR poster | 15 · 1,948 |
| `infra/partner-relay` | stateless static-egress relay (Node: `relay.mjs` + `server.mjs`), digest-pinned `Dockerfile`, `compose.yaml`, `verify.mjs` (spec 10 §6) | 6 · 347 |
| `scripts/` | `ci/` (bundle audit, route scan library, non-impersonation scan, red fixtures, integrated gate, `deploy-dispatch-gate`), `do-migrate/`, `probes/`, `email/` deliverability, `dev/` (`seed-preview`, `clean-e2e-state`), `deploy/` (`deploy.mjs`, `roll-forward-check.mjs`), `backup/d1-local-dump`, `panduan/` (seed, capture, optimize the `/panduan` screenshots) | 32 · 3,380 |
| `infra/prober` | separate Worker `geraiexpress-prober`: the `OBSERVABILITY.md` production probes every 10 minutes, one alert per outage and one on recovery | 2 · 223 |
| `e2e/` | Playwright, 40 specs + `fixtures.ts` + `helpers.ts`, four projects (`phone-390`, `tablet-768`, `desktop-1280`, `iphone-webkit`) | 42 · 10,396 |
| `.github/workflows` | `ci.yml` (push to `main` and every PR: `pnpm check` + `pnpm e2e`), `deploy-staging.yml` (owner-dispatched, secret-less `verify` gate, environment `staging-deploy`, DEC-253), `deploy-production.yml` (owner-dispatched, same `verify` gate, environment `production`), `probes-production.yml` (scheduled `OBSERVABILITY.md` probes, no deploy secret) | 4 |

Tests (2026-12-25 at `610fe1b6`, listed with the §10 commands, not run): **537** unit cases in 68 files, **1,436** Workers
cases in 98 files, **554** Playwright tests in 40 files over four projects.

Migrations — control (D1): `0000_baseline` … `0031_login_codes` (32 files). Tenant: `0001_baseline` …
`0029_ways_out` (`0028_pickup_hour` before it); `TENANT_SCHEMA_VERSION` = 29 (the length of `TENANT_MIGRATIONS`).

## 3. Runtime hosts

One Worker (`wrangler.jsonc`: top level = local, `env.staging`, `env.production`), pinned to `aws:ap-southeast-1`
on the remote environments.

| Host (production · staging · local) | Context | Audience | Served |
|---|---|---|---|
| `geraiexpress.com` · `staging.geraiexpress.com` · `geraiexpress.localhost:8787` | `MARKETING_APEX` | public | brand SSR, eleven pages: `/`, `/fitur`, `/ekspedisi`, `/cara-kerja`, `/biaya-dan-paket`, `/panduan`, `/simulasi-kasir`, `/tanya-jawab`, `/hubungi-kami`, `/ketentuan`, `/privasi`; `sitemap.xml`, `robots.txt`; static files from `ASSETS /app/*` through the `BRAND_ASSETS` allow-list (incl. `/panduan/*.webp`); no cookies, no `/api`. `www.geraiexpress.com` (production only) → 301 to the apex |
| `app.` · `app-staging.` · `app.geraiexpress.localhost` | `GERAI_WORKSPACE` | gerai owner, Kasir; integrations | SPA + `/api/app/*`; `/api/v1/*` and `POST /mcp` (Bearer `gx_live_` keys only) |
| `owner.` · `owner-staging.` · `owner.geraiexpress.localhost` | `PLATFORM_OWNER` | Super Admin | SPA + `/api/owner/*` + `/internal/ops/*` |
| `hooks.` · `hooks-staging.` · `hooks.geraiexpress.localhost` | `WEBHOOK_INGEST` | Mengantar | `POST /webhooks/mengantar/:token` (BYOK and pre-DEC-271 sellers) and `POST /webhooks/mengantar/partner` (every Partner-registered seller, DEC-271); everything else is a bodiless 404 |
| `<slug>.geraimitra.com` or an active custom domain · `<slug>-stg.geraimitra.com` · `<slug>.geraimitra.localhost` | tenant (`TENANT_MINISITE`) | public | mini-site SSR: `/` (Cek Ongkir), `/kirim` (form), `/kirim/:slug` (QR card), `/lacak?q=<INV or AWB>`, `/lacak/:slug` (302 → `/lacak?q=`), `POST /lacak/:slug/buka`, `/area` (JSON area search), `/logo`, `/favicon.ico`, `/couriers/<code>.svg`, `robots.txt`, `sitemap.xml`; public `POST /mcp`; a custom `www` twin → 301 to the root once the root is active; canonical = the active custom host |
| `relay.geraiexpress.com` | — | Worker → relay container (DEC-235, `docs/runbooks/partner-relay-production.md`) | never served by the Worker (404, including `/healthz`) |

Request order (`apps/worker/src/index.ts`): `GET|HEAD /healthz` on eligible hosts, no storage → `classify` (normalise,
shape, DCV pass-through, HMAC probe, platform match, D1 `tenant_hostnames` with a ≤ 30 s per-isolate cache; outcomes
404, 403 suspended, 503 recovery) → context router. A path family that belongs to another context (`/api/`,
`/webhooks/`, `/internal/`, `/mcp`) is a neutral 404.

## 4. Bindings and configuration

| Binding | Kind | Used for |
|---|---|---|
| `DB` | D1 | control plane (§5) |
| `GERAI_VAULT` | Durable Object `GeraiVaultDO` (SQLite) | one object per gerai: all tenant data |
| `PARTNER_QUOTA` | Durable Object `PartnerQuotaDO` (SQLite) | global Partner API quota: 60 calls/min, 1,000 registrations per WIB day |
| `BUCKET` | R2 | tenant media, daily backups and pre-restore snapshots, all under `t/<tenant>/…`; raw keys never leave the Worker |
| `MEDIA_BACKUP` | R2 | daily copy of `BUCKET`: `media/t/<tenant>/…` and `exports/t/<tenant>/…`; create-only, the Worker never deletes from it |
| `CACHE_KV` | KV | read-through caches only: Mengantar area search, and geocode results (7 days for a hit, 1 hour for a miss). Never host → tenant, sessions, rate limits or suspension |
| `EMAIL` | `send_email` | transactional mail from `MAIL_FROM` |
| `WEBHOOK_QUEUE`, `BULK_QUEUE`, `FINANCE_SYNC_QUEUE`, `HOSTNAME_QUEUE` | Queues | §7 |
| `RATE_LIMITER` | rate limit (60 per 60 s) | `/api/v1` per key and IP |
| `ASSETS` | static assets, `run_worker_first` | both SPAs (`/app/*`, `/owner/*`), served only on their own verified host; `*.map` refused |

Vars: `GX_ENV` (`local` · `staging` · `production`), `PLATFORM_APEX`, `TENANT_ZONE`, `MENGANTAR_PUBLIC_ORIGIN`,
`MENGANTAR_PARTNER_ORIGIN` (`mock` locally), `PARTNER_TRANSPORT` (`relay` is mandatory in production),
`MENGANTAR_PARTNER_ID`, `MAIL_FROM`, `TURNSTILE_SITE_KEY`, `CF_SAAS_ZONE_ID` (`mock` locally),
`TENANT_RESTORE` (`on` allows the restore of a real gerai; `off` in production).

Required secrets (names only; values in `.dev.vars` locally, `wrangler secret` remotely): `AUTH_SESSION_PEPPER`,
`KEK_SECRET`, `PROBE_SECRET`, `TURNSTILE_SECRET_KEY`, `MENGANTAR_PARTNER_SECRET`, `MENGANTAR_PUBLIC_READ_KEY`
(required in `env.staging` / `env.production` `secrets.required`, optional only in local mock mode; without it outside
mock mode, area search answers `503 AREA_SEARCH_UNAVAILABLE` and `areaSearchKeyConfigured` alerts),
`PARTNER_RELAY_URL`, `PARTNER_RELAY_SECRET`, `CF_SAAS_API_TOKEN` (production only; staging omits it and sets
`CF_SAAS_ZONE_ID = "disabled"` per DEC-255), `OPS_TOKEN`, `ALERT_WEBHOOK_URL`.
Optional, not in `secrets.required`: `MENGANTAR_PARTNER_WEBHOOK_SECRET`; without it `POST /webhooks/mengantar/partner`
answers 404. `MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS` holds the old value only while that secret is being replaced.

Mengantar Partner settings resolve in `mengantar/factory.ts`: the singleton D1 row `platform_partner_config` (Super
Admin `Sistem & Audit › Integrasi Mengantar`; secrets encrypted with `KEK_SECRET`, only a tail is ever returned)
overrides the environment per field (Partner ID, Partner secret, Partner origin for direct transport, relay URL, relay
secret), with a 30 s per-isolate cache that is cleared on save. In relay transport the upstream host is the relay's own
`MENGANTAR_PARTNER_ORIGIN`. The Public API origin is `MENGANTAR_PUBLIC_ORIGIN` only: the form shows it read-only and a
save is refused (`public_origin` stays in D1 unused).

## 5. Storage: control plane (D1) and tenant data (`GeraiVaultDO`)

**D1 `DB` — 37 tables**

| Area | Tables |
|---|---|
| Identity | `users`, `sessions`, `email_otps`, `login_codes` (sign-in by email code), `password_resets`, `invitations`, `auth_throttle`, `owner_action_codes` (TASK-740: emailed code to replace a working Mengantar key), `known_devices`, `super_admins`, `super_admin_recovery_codes` |
| Tenancy | `tenants`, `tenant_members`, `tenant_hostnames`, `custom_hostname_quota`, `tenant_schema_versions`, `tenant_applications`, `tenant_onboarding` |
| Routing and keys | `webhook_routes`, `tenant_api_keys` |
| Pricing | `courier_service_catalog`, `platform_pricing_policy`, `courier_discount_policy`, `tenant_discount_rules`, `partner_discount_schedule` (DEC-256/258: per-courier partner rate, platform share, locked gerai target), `mengantar_base_discounts` (DEC-268: Mengantar's public regular-seller discount per service, min/max bps + previous values; never writes a gerai rule or partner default) |
| Cross-tenant indexes (written only by the vault outbox) | `shipment_index`, `recipient_risk_index`, `tenant_daily_stats` |
| Platform config | `platform_partner_config`, `platform_legal_profile` |
| Operations | `tenant_restores` (one row per restore of a gerai), `audit_logs`, `alert_state`, `public_api_events`, `email_outbox`, `email_suppressions` |

**`GeraiVaultDO` — 41 migrated tables per object**, plus `schema_version`, `vault_identity` and `vault_rate`, which
the object creates itself.

| Area | Tables |
|---|---|
| Profile and settings | `tenant_settings`, `tenant_business_profiles`, `tenant_outlets`, `tenant_courier_prefs`, `packing_items`, `media_objects` |
| Mengantar connection | `mengantar_connections` (encrypted seller key + webhook secret, rotation fence, previous token for 24 h), `pickup_time_slots`, `receiver_score_cache` |
| Shipments | `inv_slugs`, `shipments`, `shipment_events` (incl. `status_text`), `quote_snapshots`, `dispatch_journal`, `counter_receipts`, `masking_usage` |
| Status intake | `webhook_inbox`, `vault_timers` |
| Contacts | `sender_contacts`, `recipient_contacts` |
| Counter | `cashier_shifts`, `customer_display_sessions` (token hash only) |
| Bulk | `bulk_import_batches`, `bulk_import_rows` |
| Finance (Mengantar mirror book) | `mengantar_invoice_mirror`, `mengantar_invoice_subitems`, `finance_discrepancies`, `finance_sync_state` |
| Pickup, returns, claims | `pickup_batches`, `pickup_batch_items`, `return_intakes`, `shipment_claims` |
| Tickets (DEC-275) | `mengantar_tickets`, `ticket_sync` |
| Mini-site | `minisite_drafts`, `tracking_unlocks` |
| Platform plumbing | `outbox`, `audit_logs`, `notifications`, `notification_reads`, `api_key_spend` |

`GeraiVaultDO` (`apps/worker/src/do/gerai-vault/`): reached only through `vaultFor(env, tenantId)`
(`getByName`, `locationHint: apac`); it binds its tenant on the first `migrate`. Since DEC-254 a provisioned, healthy
object that is behind `TENANT_SCHEMA_VERSION` applies the pending migrations itself on its first RPC; an unprovisioned
object, one in `recovery`, or one **ahead** of the deployed code refuses with `TENANT_NOT_READY`. It answers refusals as data
(`{ ok: false, refused }`), never by throwing. 136 public methods, grouped:

| Group | Methods |
|---|---|
| Core | `migrate`, `schemaState`, `flushOutbox`, `runTimers`, `alarm`, `healthSnapshot`, `consoleHealth`, `statusCounts` |
| Slugs | `allocateSlug`, `slugExists` |
| Mengantar connection and key rotation | `connectionView`, `recordOnboarding`, `syncSellerKeyFromPartner`, `beginKeyRotation`, `abortKeyRotation`, `markKeyRotationUnknown`, `pendingKeyRotation`, `completeKeyRotation`, `resolveKeyRotation`, `probeDispatchFence`, `probeKey` |
| Webhooks and status | `ensureWebhookToken`, `saveWebhookSecret`, `webhookStatus`, `ingestWebhook`, `ingestPartnerWebhook`, `applyWebhook`, `sweepInbox`, `pollStatus`, `syncShipmentStatus` |
| Couriers and rates | `courierPrefs`, `setCourierPref`, `pickupHour`, `setPickupHour`, `observeRates`, `estimateRates`, `freezeQuote`, `defaultOutlet`, `upsertDefaultOutlet`, `shippingReadiness` (states only) |
| Checkout | `shipmentDetail`, `setShipmentParties`, `recordPayment`, `dispatchShipment`, `reconcileDispatch`, `payUnpaid`, `cancelShipment`, `balanceCovers`, `refreshBalance`, `shipmentProof` |
| Contacts and media | `contacts`, `eraseContact`, `receiverScore`, `receiverScoreAccess`, `receiverScoreRetry`, `recordRecipientCodOutcome`, `registerMedia`, `mediaIdsForKeys`, `mediaKey`, `outletQris`, `outletLogo` |
| Masking and printing | `maskingState`, `maskingSettings`, `saveMaskingSettings`, `revealTrueSender`, `printSettings`, `preparePrint`, `printableList` |
| Shift and COD payout | `shiftOp`, `payoutOp` |
| Customer display | `customerDisplayOp`, `customerDisplayView` |
| Paket Massal and Cek Resi | `bulkCreate`, `bulkView`, `bulkList`, `bulkPending`, `bulkApplyCheck`, `bulkEditRow`, `bulkRemoveRow`, `bulkMaterialize`, `bulkDispatch` (serialized), `bulkPay` (atomic), `bulkCancelUnissued`, `bulkResume`, `trackLookup` |
| Lists and settings | `shipmentList`, `shipmentCsv`, `dashboard`, `settingsView`, `settingsWrite`, `addNotification`, `listNotifications`, `markNotificationsRead` |
| Finance | `financeSync` (bounded, serialized), `recoverUnpaid`, `financeView`, `financeRows`, `financePayable`, `financeMutation`, `financeCsv`, `memberActivity`, `accessLog`, `resolveDiscrepancy` |
| Pickup, returns, exceptions | `pickupOp`, `manifestData`, `returnsOp`, `returnPhotoKey`, `returnsNotice`, `returnsElsewhere`, `returnAddressOff`, `exceptionsOp`, `claimPacket` |
| Tickets | `ticketsOp`, `ticketBadge`, `ticketCounts` (with sync state), `devTicketAnswer` (mock Mengantar only) |
| Mini-site | `minisiteProfile`, `minisiteShell`, `minisiteLogo`, `createMinisiteDraft`, `minisiteTrack`, `minisiteUnlock`, `claimMinisiteDraft` |
| Backups | `exportBackup`, `restoreBackup` (into an empty `drill-*` object only) |
| Restore of a real gerai (ops route only) | `enterHold`, `holdSnapshot`, `restartInto`, `finishRestart`, `repairRestore`, `leaveHold`, `restoreStatus` |
| Demo and simulation | `seedDemo`, `simulateProviderStatus`, `devMockSellerKey`, `devProviderStatus` |

Tenant → D1 goes only through the versioned absolute-upsert `outbox` (`shipment_index`, `recipient_risk_index`,
`tenant_daily_stats`). Status = provider maximum (terminal, minute bucket, rank) + monotone custody + `combine`
(`@gx/domain/status`).

## 6. Routes

Every `/api/app/*` and `/api/owner/*` route is registered through `register()` with an auth level and a DTO
projection; the CI route scan fails on any handler mounted another way.

### 6.1 Outside the two session APIs

| Host | Routes | Auth |
|---|---|---|
| any eligible host | `GET /healthz` | none, no storage |
| tenant candidates | `/.well-known/{acme-challenge,pki-validation}/*` (passed to Cloudflare), `GET /.well-known/geraiexpress-probe/:nonce` | none (HMAC probe) |
| `hooks.` | `POST /webhooks/mengantar/:token` → token hash → the tenant object verifies (token, HMAC, ±5 min, environment) and stores before 200 → `WEBHOOK_QUEUE` → `applyWebhook` | path token + signature |
| `hooks.` | `POST /webhooks/mengantar/partner` → platform secret HMAC (±5 min, environment) in the Worker → `externalUserId` names the tenant → `ingestPartnerWebhook` stores only for the same Partner seller → `WEBHOOK_QUEUE` → `applyWebhook` | platform Webhook Secret + seller id match |
| `app.` | `/api/v1/*`: 24 operations from one route table — `areas`, `quotes`, `shipments` (draft, list, detail, `issue`, `pay-unpaid`, `labels`), `labels/bulk`, `bulk-imports` (create, view, `commit`), `contacts/{senders,recipients}` (list, create, update), `contacts/recipient-risk`, `exceptions`, `returns`, `finance/{summary,analytics,sync}`; plus `openapi.json` (OpenAPI 3.1) and `docs` | Bearer key + scope (`rates:read`, `shipments:draft`, `shipments:issue`, `tracking:read`, `contacts:read`, `contacts:write`, `finance:read`, `finance:sync`); `issue` needs `Idempotency-Key` and stays under the key's daily Rupiah cap |
| `app.` | `POST /mcp`: 11 outlet tools, adapters over the `/api/v1` table | same Bearer key and scopes |
| tenant hosts | `POST /mcp`: 5 public tools (outlet info, areas, publish-price quote, pre-booking, privacy-safe tracking) | none; per-IP and per-gerai daily caps |
| `owner.` | `POST /internal/ops/{do-migrate,bootstrap-admin,seed-demo,backup-export,backup-restore,media-copy,media-restore,alert-drill}` | Bearer `OPS_TOKEN` |
| `owner.` | `POST /internal/ops/tenant-restore` | Bearer `OPS_TOKEN` + `TENANT_RESTORE = "on"`; every action except `status` also a Super Admin's fresh TOTP code |
| `owner.` (+ `app.` for `preview`) | `GET /internal/dev/last-mail`, `GET /internal/dev/preview` | `OPS_TOKEN`, `GX_ENV = local` only |
| `app.`, `owner.` | any other `GET` | SPA shell + hashed assets |

### 6.2 `/api/app/*` — 180 routes

| Auth | Routes |
|---|---|
| `public` (16) | `GET /auth/config` · `GET /onboarding/areas` (DEC-268: per-IP 60/min, queries under 3 characters answer empty uncounted; on the route-scan public allowlist) · `GET /onboarding/slug` (TASK-761: step 1 address check, per-IP 60/min, answers only `available` + an Indonesian reason; slugs are public subdomains already) · `POST /auth/{signup/request,signup/verify,signup/complete,login,login/code/request,login/code/verify,password/forgot,password/reset}` · `POST /auth/invitations/{inspect,accept}` (token in the body) · `POST /customer-display/{view,media/:kind}` (paired display: `{ gerai, kode }` in the body, never in the address; token hash in that gerai's object, no session, no cookie) · `GET /customer-display/view` (only `410 DISPLAY_RELOAD` for a page from before that) |
| `app_session` (13) | `GET /auth/me`, `POST /auth/logout` · `GET /account`, `POST /account/{profile,password,email/request,email/confirm,sessions/revoke}` · `GET /onboarding/status`, `POST /onboarding/application` (refuses `409 ALREADY_MEMBER` for an active member of another gerai) · `GET /geocode` · `GET /support` · `POST /dev/seed-tenant` |
| `app_member` (94) | `GET /workspace`, `/pos-config`, `/areas`, `/dashboard`, `/track`, `/masking`, `/exceptions` · `/notifications`, `/notifications/read` · `/contacts/{senders,recipients}` (list, create, `:id`, `:id/shipments`), `/contacts/senders/:id/verify-wa`, `/contacts/{receiver-score,recent-inv,risk-badge}` · `/media`, `/media/:id` · `POST /quotes`, `/quotes/freeze` · `GET /shipments`, `/shipments/:slug`, `POST /shipments/:slug/{parties,requote,payment,dispatch,reconcile,pay-unpaid,cancel,reveal-sender,cod-payout,sync,proof,claim}` · `/claims/:id/{packet,status}` · `/shift`, `/shifts`, `/shift/{open,close}` · `/print`, `/print/{settings,list}` · `/customer-display/{status,pair,state,unpair}` · `GET /settings/{qris,logo}` · `/bulk`, `/bulk/{services,template.csv}`, `/bulk/:batch{,/recheck,/rows/:row,/create,/pay,/cancel-unissued}` · `/pickup`, `/pickup/{history,open}`, `/pickup/:batch{,/scan,/unscan,/handover,/surat-jalan.pdf,/bukti/:jenis}` · `/returns`, `/returns/{elsewhere,intake}`, `/returns/:slug/{condition,foto,code,handback}` · `POST /minisite-drafts/:slug/claim` · `GET` + `POST /tickets`, `GET /tickets/:ticketId`, `POST /tickets/{sync,attachments,:ticketId/reply,:ticketId/handled}`, `GET /shipments/:slug/tickets` · `POST /dev/{notify,provider-status,ticket-reply}` |
| `app_owner` (57) | `GET /members`, `POST /members/invitations`, `/members/invitations/cancel`, `/members/:userId/revoke` · `POST /onboarding/byok` · `GET /settings`, `POST /settings/{profile,business,receipt,packing,cashier-payout}` · `GET` + `POST /settings/masking` · `GET /settings/mengantar`, `/settings/mengantar/return-address`, `POST /settings/mengantar/{registration,webhook-secret,key-change,sync-key,poll,return-address/off,receiver-score/retry}` · `GET /settings/couriers` (per service `discount.{assignedBps,observedBps,state}`), `POST /settings/couriers/:code`, `/settings/pickup-hour` · `POST /settings/{qris,logo}` · `GET /shipments-export.csv`, `POST /shipments/:slug/{conflict-note,claim/close,still-here}`, `/returns/:slug/elsewhere` · `GET /finance`, `/finance/{rows,payable,mutasi/:invoiceId,activity,access-log}`, `/finance-export.csv`, `POST /finance/sync`, `/finance/discrepancies/:id/resolve`, `/balance/refresh` · `POST /contacts/{senders,recipients}/:id/{archive,erase}` · `GET` + `POST /api-keys`, `POST /api-keys/:id/revoke` · `GET` + `POST /custom-domain`, `POST /custom-domain/{check,remove}` · `GET /status`, `POST /status/recheck` · `POST /dev/{mock-invoices,simulate-status}` |

Role projection strips seller cost, discount, margin and Mengantar balance from `Kasir` responses on the server.

`/dev/*` guards: `seed-tenant` and `notify` answer only when `GX_ENV = local`; `mock-invoices`, `provider-status`
and `ticket-reply` need the mock Mengantar origin; `simulate-status` answers everywhere except production, so it is live on
staging.

Demo account: a session of the demo user, or any member of the `demo` tenant, gets `403 DEMO_READ_ONLY` on every
non-`GET` except login, logout, `POST /quotes` and `POST /print`. The demo mini-site's `Kirim dari Rumah` form, its public MCP
pre-booking tool and a password-reset request for the demo email are refused with the same message.

A gerai in `pending_review` or `draft_application`: every `app_member` / `app_owner` route answers `403 NO_MEMBERSHIP`;
its applicant keeps the `app_session` routes.

### 6.3 `/api/owner/*` — 77 routes

| Auth | Routes |
|---|---|
| `public` (2) | `GET /auth/config`, `POST /auth/login` |
| `owner_aal1` (4) | `POST /auth/totp/{enrol,verify,recovery}`, `POST /auth/logout` |
| `owner_aal2` (34) | `GET /auth/me`, `GET /account`, `POST /account/{profile,sessions/revoke}` · `GET /overview` · `GET /gerai`, `/gerai/summary`, `/gerai/applications`, `/gerai/applications/:id`, `/gerai/:slug`, `/gerai/:slug/tickets`, `/gerai/:slug/alamat-retur`, `POST /gerai/:slug/sinkron` · `GET /domains`, `POST /domains/periksa` · `GET /tarif/{gerai,gerai/:tenantId,permintaan,permintaan.csv,kebijakan}` (`kebijakan` adds `base` per courier and `baseObservedAt`), `POST /tarif/verifikasi-ulang`, `POST /tarif/kebijakan/dasar-mengantar` (3 per minute per admin, audited `pricing.base_discount_check`) · `GET /pengawasan/{kiriman,antrean}`, `GET /pengawasan/kondisi` (reads every active gerai object, at most 10 at once, 3 s each and 20 s in all; 2 per minute for all admins, audited `tenant.conditions_read`), `POST /pengawasan/sinkron-keuangan` · `GET /sistem/{kesehatan,peringatan,api-mengantar,email,admin,mengantar,profil-perusahaan}`, `POST /sistem/kesehatan/periksa` |
| `owner_recent` (37; TOTP ≤ 15 min, reason + audit on changes) | `POST /account/{password,email/request,email/confirm,recovery-codes,totp/rotate-start,totp/rotate-confirm}` · `POST /gerai/applications/:id/{approve,reject}`, `POST /gerai/:slug/{status,masking,custom-domain,onboarding/retry,sinkron-kunci}`, `GET /gerai/:slug/kontak` (audited `tenant.contact_read`, 20 per minute) · `POST /domains/:hostname/delete` · `POST /tarif/gerai/:tenantId/:serviceCode`, `/tarif/gerai/:tenantId/{tarik-mengantar,terapkan-standar}`, `/tarif/kebijakan/{platform,kurir/:courierCode,master/:courierCode,terapkan-standar}`, `/tarif/permintaan/tandai` · `POST /pengawasan/risiko` · `GET /sistem/audit` (`dari`, `sampai` = WIB days), `GET /audit` · `POST /sistem/{peringatan/uji,email/cari,email/buka-blokir,mengantar,mengantar/uji,profil-perusahaan,admin/:userId/risk-review,rotasi-kunci/:slug}` · `POST /admins`, `/admins/:userId/{totp-reset,disable}` |

Super Admin modules are scanned for shipment and money vault RPCs by `scripts/ci/non-impersonation.test.mjs`
(DEC-209); a vault method they call must be on the allowlist in `scripts/ci/route-scan-lib.mjs`.

### 6.4 SPA routes

**`app.`** — outside the shell: `/masuk`, `/masuk/kode` (8-digit email code), `/daftar` (wizard `Gerai → Titik jemput → Akun`: email, name, password, OTP; signed-in applicant without a gerai ends with the application; a member → `/`; gerai and pickup fields kept in session storage `gx-daftar-draft`, cleared on success and logout), `/daftar-akun` (→ `/daftar`), `/daftar/status`, `/lupa-sandi`,
`/atur-sandi`, `/undangan` (token in the fragment, spec 05 §2), `/kasir/layar-pelanggan` (paired display, no sign-in). Inside the shell:
`/`, `/notifikasi`, `/kasir`, `/kasir/{multi,cek-cepat,cek-resi,shift}`, `/kiriman`,
`/kiriman/{:slug,massal,massal/:batch,cetak-massal,pickup/:batch}`, `/tiket`, `/tiket/:ticketId`, `/kontak` (→ `/kontak/pengirim`),
`/kontak/{pengirim,penerima}`, `/kontak/{pengirim,penerima}/:id`, `/keuangan`, `/pengaturan` (desktop → first page),
`/pengaturan/{profil,mini-site,data-usaha,ekspedisi,printer,label-privasi,packing,anggota,mengantar,api-mcp}`,
`/status`, `/akun`, `/bantuan`. Owner-only screens: `/keuangan`, `/status`, every `/pengaturan/*` page except
`printer`.

Sidebar (DEC-241, DEC-275), eight entries over the six server menu keys — `Cek Ongkir & Resi` shares the
`Buat Kiriman` key and `Tiket` the `Kiriman` key: **Utama** `Beranda` · `Buat Kiriman` (Kiriman Satuan, Paket Massal) · `Cek Ongkir & Resi`; **Operasional**
`Kiriman` (Daftar Kiriman, Pickup & Surat Jalan, Cetak Resi Massal, Riwayat Massal, Meja Retur, Kendala & Klaim) ·
`Tiket` · `Kontak`; **Administrasi** `Keuangan` · `Pengaturan`. `/kasir/shift` is routed but not linked (TASK-704).

**`owner.`** — `/masuk`, `/totp`, then `/` (Ringkasan), `/gerai`, `/gerai/pengajuan/:id`, `/gerai/:slug`, `/tarif`,
`/tarif/:tenantId`, `/pengawasan`, `/sistem`, `/akun`. Five menus; sub-trees are `?tab=` views of the same page.

## 7. Background work

| Trigger | Work |
|---|---|
| Cron `*/5 * * * *` | email outbox dispatch (retries, expiry), operator checks + alerts, discount verifier, stuck-onboarding retry (DEC-264), queued-application notices, per-object R2 backup export from 02:00 to 06:00 WIB until every gerai is done, copy of media and exports to `MEDIA_BACKUP` from 02:30 WIB (≤ 500 files per tick until the day is complete); on minutes divisible by 15: finance sync fan-out (one message per connected gerai); on minutes divisible by 10: custom-hostname status poll |
| Cron `0 * * * *` | revoke rotated webhook routes past their grace window |
| Cron `0 19 * * *` (02:00 WIB) | finance pending-row rescan, hostname reaper + Cloudflare quota check, Mengantar base discount refresh (`refreshBaseDiscounts`: 3 fixed routes at 1 kg and 10 kg; a run missing a route stores nothing; a change alerts `mengantar_base_discount_changed`), Partner seller verification refresh (DEC-271), prune `public_api_events` older than 2 days, and expired sign-in rows, finished emails, old invitations and unused devices (`cron/prune`, spec 05 §2) |
| Queue `gx-mengantar-webhooks` (batch 10, 5 retries) | apply stored webhook events (`applyWebhook`) |
| Queue `gx-bulk` (batch 1, 3 retries) | Paket Massal row checks and serialized dispatch |
| Queue `gx-mengantar-finance-sync` (batch 5, 3 retries) | per-tenant finance sync; the 15-minute message also re-queues lost Paket Massal steps (`resumeBulk`); a `403 "Not allowed"` answer triggers `healRejectedKey` (Partner key read-back, ≤ 1 per tenant per 6 h, else alert `seller_key_rejected.<tenant>`) |
| Queue `gx-hostnames` (batch 15, 5 retries) | custom-hostname creation (≤ 15 per minute) and DCV re-read |
| `GeraiVaultDO` alarm | one alarm per object serves the outbox flush and the named timers `status_poll`, `inbox_sweep`, `key_rotation_check`, `daily_stats`, `finance_sync` (60 s after a mutation), `claim_expiry`, `ticket_sync` |

Queue names carry the suffix `-staging` or `-production` on the remote environments.

## 8. External systems

| System | Reached from | Notes |
|---|---|---|
| Mengantar Public API | `GeraiVaultDO`, plus area search in `couriers/areas.ts` and the key check in `onboarding/key-change.ts`, through `publicClient`; keyless `GET /api/order/allEstimatePublic` from `pricing/base-discounts.ts` | per-seller key in the URL path: never log or return upstream URLs |
| Mengantar Partner API | `resolvePartnerClient`: onboarding, seller-key rotation / read-back (manual, and the self-heal after a rejected key), the seller verification refresh and the Super Admin connection test (`POST /sistem/mengantar/uji`, also limited to 6 per minute per admin) all reserve from `PartnerQuotaDO` before each call | production only through the relay to `app.mengantar.com` (`api-public` still 301s Partner routes, spec 10 §5); a 3xx alerts `partner_api_redirect` |
| Partner relay (`relay.geraiexpress.com`) | Worker `fetch` | static egress IP; spec 10 |
| Cloudflare for SaaS API | `hostnames/cloudflare.ts` | custom hostnames on the `geraimitra.com` zone; in-process fake when `CF_SAAS_ZONE_ID = mock` |
| Cloudflare DNS over HTTPS (`cloudflare-dns.com`) | `hostnames/dns.ts` | public A and TXT lookups for the custom-domain ownership proof; in-process fake when `CF_SAAS_ZONE_ID = mock` |
| Cloudflare Turnstile | auth pages, mini-site forms | `challenges.cloudflare.com` is the only third-party script origin in the SPA CSP |
| Cloudflare Email Sending | `email/mailer.ts` | ten templates: `login_code`, `signup_otp`, `password_reset`, `kasir_invite`, `email_change_otp`, `application_status`, `security_alert`, `application_submitted`, `admin_new_application`, `mengantar_key_otp` |
| OpenStreetMap | `GET /api/app/geocode` → `lib/geocode.ts` → Nominatim (server side, KV-cached); raster tiles from `tile.openstreetmap.org` in the `app.` SPA only | outlet pin picker; local runs answer with fixed coordinates and make no network call |
| Owner alert webhook | `telemetry/alerts.ts`, `pnpm probes` | `ALERT_WEBHOOK_URL`; the scheduled GitHub probes read it from the secret `PROBES_ALERT_WEBHOOK_URL`; `infra/prober` has its own `ALERT_WEBHOOK_URL` secret |
| API reference viewer | `/api/v1/docs` | loads one pinned viewer script from `cdn.jsdelivr.net`, checked by its integrity hash; no other script may run and no page may frame it |

## 9. Commands

| Command | Does |
|---|---|
| `pnpm dev` | build both SPAs, then run the Worker locally (`.wrangler/state-dev`) |
| `pnpm db:migrate:local` | apply D1 control migrations to the local state |
| `pnpm typecheck` · `pnpm lint` | regenerate Worker types, then type-check every package · ESLint with zero warnings |
| `pnpm test:unit` · `pnpm test:worker` | unit project (Node) · Workers Vitest (`workerd`) |
| `pnpm test:migrations` · `pnpm test:isolation` | migration and drift tests · `test/isolation` + `test/host` |
| `pnpm check` | typecheck → lint → unit → build → Workers tests → bundle audit |
| `pnpm check:fast` | typecheck → lint → build → bundle audit, no test suites (DEC-249): pair it with targeted `unit` / `worker` runs, never with `pnpm check` on the same tree |
| `pnpm e2e` | Playwright on 390, 768 and 1280 against a fresh local state (per-test client IP) |
| `GX_SKIP_BUILD=1 pnpm exec playwright test <spec> --project desktop-1280` | focused e2e reusing the last `pnpm build`; `GX_REUSE_SERVER=1` attaches to a `wrangler dev` already on `GX_E2E_PORT` |
| `GX_VITEST_WORKERS=<n>` | cap on parallel `workerd` pools for Workers tests (default 3 locally, 4 in CI) |
| `pnpm clean:e2e-state` | remove `.wrangler/state-e2e-*` folders older than 2 h (also runs when Playwright starts) |
| `pnpm gate <TASK-x99>` | integrated run, sequential and fail-fast, each gate recorded in `delivery-ledger`: typecheck, lint, unit, build, worker, migrations, isolation, security, e2e |
| `pnpm security:bundle-audit` | `*.map`, source-map comments, secret-shaped literals, client secret names |
| `pnpm ci:red-fixtures` | prove a broken test, a `.map`, a secret literal and an unprotected route each fail their gate |
| `node scripts/ci/deploy-dispatch-gate.mjs` | the secret-less deploy gate that `deploy-staging.yml` and `deploy-production.yml` run before their GitHub environment (DEC-253) |
| `node scripts/deploy/roll-forward-check.mjs --env <staging\|production>` | refuses a tenant schema downgrade or an unreadable live version; both deploy workflows and `deploy.mjs` (which only warns on unreadable) use it before the first remote change |
| `pnpm do:migrate --env <local\|staging\|production> [--dry-run] [--batch <n>]` | migrate every tenant object and reconcile D1 `tenant_schema_versions`, stop at the first failure |
| `secrets-env run -- pnpm deploy:staging` · `pnpm deploy:production` (`[--skip-build] [--dry-run] [--local-ci]`) | DEC-254 manual pipeline (`scripts/deploy/deploy.mjs`): build + bundle audit → remote D1 control migrations → `wrangler deploy --no-experimental-provision` → `do:migrate` → probes. Every step is a production action that needs the owner's approval; it refuses a branch other than `main`, a dirty tree, or a commit without a green hosted `ci.yml` run; `--local-ci` runs `pnpm check` + `pnpm e2e` instead (DEC-266, DEC-274) |
| `pnpm probes --env <local\|staging\|production> [--port <n>] [--force-fail <probe>] [--alert-dry-run]` | `OBSERVABILITY.md` probes + owner alert |
| `pnpm deploy:prober` | deploy the external prober (`infra/prober`); production action, owner approval |
| `pnpm email:deliverability` | read-only SPF, DKIM, DMARC and received-header checks |
| `node scripts/dev/seed-preview.mjs [port]` | local synthetic owner, application and Super Admin for rendering gates |
| `node infra/partner-relay/verify.mjs <relay URL> [--partner-sandbox\|--partner-production]` | spec 10 §6 relay checks (auth, allowlist, size; optionally one real Partner call) |
| `node scripts/backup/measure-export.mjs <1\|2> <parcels>` | memory and CPU of a gerai export |
| `node scripts/backup/d1-local-dump.mjs <db.sqlite> <out.sql>` | local D1 restore drill |

Deploys, remote migrations and every other production step need the owner's approval per action
(`docs/WORKFLOW.md` §8).

## 10. Regenerating the numbers

```bash
# files · lines for one area (§2)
git ls-files <path> | grep -E '\.(ts|tsx|mjs|mts|sql|sh)$' | wc -l
git ls-files <path> | grep -E '\.(ts|tsx|mjs|mts|sql|sh)$' | xargs cat | wc -l

# test cases, enumerated without running them (§2)
pnpm exec vitest list --project unit | wc -l
pnpm --filter @gx/worker exec vitest list | grep -c ' > '
pnpm exec playwright test --list | tail -1

# tables created by the migrations (§5); subtract the ones a later migration drops or renames
grep -hoE '^CREATE TABLE (IF NOT EXISTS )?[a-z_0-9]+' packages/db/migrations/control/*.sql | sort -u
grep -hoE '^CREATE TABLE (IF NOT EXISTS )?[a-z_0-9]+' packages/db/migrations/tenant/*.sql | sort -u

# registered API routes (§6.2, §6.3); one templated line in api/app.ts expands to five /settings/* routes (add 4)
grep -cE '^\s+r\("(GET|POST)"' apps/worker/src/api/app.ts
grep -hE '^\s*(r\("(GET|POST)"|register\(app, \{ context: "owner", method: "(GET|POST)")' \
  apps/worker/src/api/owner.ts apps/worker/src/admin/*/*.ts apps/worker/src/pricing/rules/routes.ts | wc -l

# public methods of GeraiVaultDO (§5)
grep -cE '^  async [a-zA-Z]+(<[^>]*>)?\(' apps/worker/src/do/gerai-vault/index.ts
```

## 11. Runbooks (owner-run production steps)

`docs/runbooks/`: `production-zones.md` (zones, Cloudflare for SaaS, account and resources), `partner-relay-production.md`
(relay host and Mengantar allowlist), `email-deliverability.md`, `backups-and-restore.md`. Worker routes per
environment live in `wrangler.jsonc`: production uses Custom Domains for the platform hosts plus `*/*` and
`cname.geraimitra.com/*` on `geraimitra.com`; staging uses the `*-staging` hosts plus `*-stg.geraimitra.com/*`.
