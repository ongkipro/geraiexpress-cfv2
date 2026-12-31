# 07 — Development Guide, Local Multi-Domain Workflow & Test Gates

This guide standardizes local setup, bindings, API envelopes, and automated verification for engineers and AI terminal agents starting at Milestone M1. The process (task lifecycle, review, release, approvals) is in [`docs/WORKFLOW.md`](../WORKFLOW.md); this file is the technical half.

---

## 1. Toolchain & Runtime Prerequisites
- **Node.js:** `22 LTS` or `24` (managed via `mise`).
- **Package Manager:** `pnpm` workspace monorepo.
- **Edge Simulator:** `wrangler` v4+ (`workerd` local runtime simulating D1, Durable Objects, R2, KV, Queues, and Cron Triggers offline).
- **Database:** `drizzle-orm` (`sqlite-core`) with hand-written forward-only SQL in two tracks (ADR-0006; `drizzle-kit` is not installed):
  `packages/db/migrations/control/` → D1 `DB`; `packages/db/migrations/tenant/` → every `GeraiVaultDO` SQLite store,
  applied by the object's `migrate(version)` RPC.
- **Tests:** Vitest + Cloudflare Workers Vitest integration (installed version decides pool vs plugin setup; follow the
  Cloudflare guide for that version), Playwright for E2E.
- **Skills used while building** (dotfiles): `workers-best-practices`, `wrangler`, `durable-objects`,
  `cloudflare-for-saas`, `cloudflare-email-service`, `openapi-spec`, `testing-engineering`, `application-security`,
  `shadcn-ui`, `admin-dashboard`, `ui-validation`, `github-actions`, `mengantar-api`.

---

## 2. Zero-Config Local Multi-Domain Routing (`*.localhost`)

Modern browsers resolve every `*.localhost` subdomain to `127.0.0.1` without `/etc/hosts` edits. `classify()` (`apps/worker/src/host/classify.ts`) maps `.localhost:8787` 1:1 to production domains:

| Surface | Local Development URL | Production Equivalent |
|---|---|---|
| Brand Marketing Site | `http://geraiexpress.localhost:8787` | `https://geraiexpress.com` |
| Gerai Workspace (Owner & Kasir) | `http://app.geraiexpress.localhost:8787` | `https://app.geraiexpress.com` |
| Super Admin Console | `http://owner.geraiexpress.localhost:8787` | `https://owner.geraiexpress.com` |
| Mengantar Webhook Receiver | `http://hooks.geraiexpress.localhost:8787` | `https://hooks.geraiexpress.com` |
| Sample Outlet White-Label Site | `http://berkahjaya.geraimitra.localhost:8787` | `https://berkahjaya.geraimitra.com` |

*(Cookie note: production over HTTPS uses `__Host-ge_app` / `__Host-ge_owner`; local HTTP `.localhost` uses host-only `dev_ge_app` / `dev_ge_owner` with identical `Path=/` and `HttpOnly` semantics.)*

### Standard Workspace Commands
- New migrations are written by hand as the next numbered SQL file in `packages/db/migrations/control/` or `…/tenant/` (a tenant file is also appended to `TENANT_MIGRATIONS` in `packages/db/src/tenant.ts`). No `db:generate` script exists.
- `pnpm db:migrate:local` — apply control migrations to local D1. Tenant migrations: approval and seed flows call `migrate` for a new object; since DEC-254 a provisioned, healthy object that is behind applies the pending migrations itself on its first RPC, while an unprovisioned object, one in `recovery`, or one ahead of the deployed code refuses with `TENANT_NOT_READY`; `pnpm do:migrate --env <local|staging|production>` sweeps the rest and reconciles D1 `tenant_schema_versions`.
- Local synthetic data: `node scripts/dev/seed-preview.mjs [port]` (owner, application and Super Admin for rendering gates; deterministic offline mock quotes, **never calls live Mengantar without explicit sandbox keys**). The read-only demo tenant is provisioned with `POST /internal/ops/seed-demo` (owner host, `OPS_TOKEN`). No `db:seed:local` script exists.
- `pnpm dev` — build both SPAs once, then `wrangler dev --local` (no Vite HMR: re-run `pnpm build` after an SPA change). Email is simulated (spec 12 §5): messages are logged and written to local files.
- `pnpm check` — run `typecheck` + `lint` + `test:unit` + `build` + `test:worker` + `security:bundle-audit`.
- Every Worker host answers `GET /healthz` → `200 {"ok":true}` without touching D1 or Mengantar (liveness only).

### 2.1 Everyday commands

`package.json` holds the exact definitions. When to run which check, and the `GX_*` switches of the test runners:
[`docs/WORKFLOW.md`](../WORKFLOW.md) §4–§5.

| Command | Does |
|---|---|
| `pnpm typecheck` · `pnpm lint` | regenerate Worker types and type-check every package · ESLint with zero warnings |
| `pnpm test:unit` · `pnpm test:worker` | Node unit project · Workers Vitest in `workerd` |
| `pnpm test:migrations` · `pnpm test:isolation` | migration and schema-drift tests · tenant isolation and host routing |
| `pnpm check:fast` | `pnpm check` without the test suites |
| `pnpm e2e` · `pnpm clean:e2e-state` | Playwright on a fresh local state · remove old e2e state folders |
| `pnpm gate <TASK-id>` | the integrated milestone run, recorded in `delivery-ledger` |
| `pnpm security:bundle-audit` · `pnpm ci:red-fixtures` | no source maps or secrets in built output · proof that the gates fail when they must |
| `pnpm probes --env <env>` · `pnpm email:deliverability` | `OBSERVABILITY.md` probes · read-only SPF, DKIM and DMARC checks |
| `node infra/partner-relay/verify.mjs <relay URL>` | relay checks of spec 10 §6 |
| `pnpm do:migrate --env <env> [--dry-run]` | migrate every tenant object; stops at the first failure |
| `pnpm deploy:staging` · `pnpm deploy:production` · `pnpm deploy:prober` | manual deploys; approval rules in `docs/WORKFLOW.md` §8 |

### 2.2 Commands that print what exists

No document keeps these lists or counts; ask the code.

```bash
# API routes with their auth level: workspace, then Super Admin (/settings/* has one templated line for several routes)
grep -nE '^\s+r\("(GET|POST)"' apps/worker/src/api/app.ts apps/worker/src/api/app/*.ts
grep -nE '^\s*(r\("(GET|POST)"|register\(app, \{ context: "owner", method: "(GET|POST)")' \
  apps/worker/src/api/owner.ts apps/worker/src/admin/*/*.ts apps/worker/src/pricing/rules/routes.ts

# tables the migrations create: D1, then every GeraiVaultDO (later migrations may drop or rename one)
grep -hoE '^CREATE TABLE (IF NOT EXISTS )?[a-z_0-9]+' packages/db/migrations/control/*.sql | sort -u
grep -hoE '^CREATE TABLE (IF NOT EXISTS )?[a-z_0-9]+' packages/db/migrations/tenant/*.sql | sort -u

# public RPC methods of GeraiVaultDO
grep -nE '^  async [a-zA-Z]+(<[^>]*>)?\(' apps/worker/src/do/gerai-vault/index.ts

# tests, listed without running them
pnpm exec vitest list --project unit
pnpm --filter @gx/worker exec vitest list
pnpm exec playwright test --list
```

### 2.3 Test-only endpoints

A closed endpoint answers `404`. All are `POST /api/app/dev/*` unless a full path is given.

| Endpoint | Open when |
|---|---|
| `seed-tenant` | `GX_ENV = local` |
| `mock-verification` | `GX_ENV = local` with the Mengantar mock |
| `mock-invoices`, `provider-status` | `GX_ENV = local` and the mock Mengantar origin |
| `ticket-reply` | `local` or `staging`, and the mock Mengantar origin |
| `simulate-status` | `local` and `staging` by name (Mengantar sandbox, gerai owner only); any other `GX_ENV`, unset included, answers 404 (DEC-329) |
| `GET /internal/dev/last-mail` (`owner.`), `GET /internal/dev/preview` (`owner.`, `app.`) | `GX_ENV = local` with `OPS_TOKEN` |

---

## 3. Cloudflare Bindings & Secrets (`wrangler.jsonc` & `.dev.vars`)

### 3.1 Declared Bindings & Dual-SPA Static Asset Routing
- `DB` (D1 control plane, ADR-0006) · `GERAI_VAULT` (`GeraiVaultDO`, **SQLite-backed** class migration `new_sqlite_classes`) · `PARTNER_QUOTA` (`PartnerQuotaDO`) · `BUCKET` (R2 Media, keys `t/<tenant_id>/…`) · `MEDIA_BACKUP` (second R2 bucket: daily copy of media and exports; the Worker never deletes from it, and runs without the binding) · `CACHE_KV` (KV cache for area search and geocode results only — never host → tenant) · `EMAIL` (`send_email`, `allowed_sender_addresses: ["noreply@geraiexpress.com"]`, spec 12) · `BULK_QUEUE` (Paket Massal checks and dispatch, spec 03 §1.3) · `WEBHOOK_QUEUE` & `FINANCE_SYNC_QUEUE` (Cloudflare Queues) · `HOSTNAME_QUEUE` (custom-hostname creation and DCV re-read, spec 11) · `RATE_LIMITER` (Cloudflare Workers Rate Limiting binding, paired with Cloudflare WAF rate-limit rules on `*.geraimitra.com/api/public/*` and `/mcp`).
- **Dual-SPA Static Assets (`ASSETS` binding):** `web-app` builds into `dist/assets/app/` and `web-owner` builds into `dist/assets/owner/` (`run_worker_first: true` for every request); `classify()` (`apps/worker/src/host/classify.ts`) rewrites SPA shell fetches via `env.ASSETS.fetch` strictly by verified host (`app.` vs `owner.`).

### 3.2 Environment Secrets (Never Committed to Git) and Vars

Secrets (`secrets.required` in `wrangler.jsonc`, listed per environment):
- `AUTH_SESSION_PEPPER` — server pepper for session/OTP/API-key hashing.
- `KEK_SECRET` — 32-byte `AES-256-GCM` master key wrapping seller Mengantar credentials and the Super Admin Partner settings.
- `PROBE_SECRET` — HMAC key of the custom-hostname activation probe (spec 11 §5).
- `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret (test dummy key locally).
- `MENGANTAR_PARTNER_SECRET` — Partner API secret (a D1 override may replace it, spec 10 §5).
- `PARTNER_RELAY_URL` & `PARTNER_RELAY_SECRET` — HMAC credentials for `infra/partner-relay` (`docs/spec/10`).
- `CF_SAAS_API_TOKEN` — zone-scoped token for custom hostnames on `geraimitra.com` (spec 11 §2); not on staging, where `CF_SAAS_ZONE_ID` is `"disabled"` (DEC-255).
- `OPS_TOKEN` — Bearer token of the `/internal/ops/*` endpoints.
- `ALERT_WEBHOOK_URL` — owner alert channel (`OBSERVABILITY.md`).
- `MENGANTAR_PUBLIC_READ_KEY` — seller key used for area search; required on staging and production, optional locally in mock mode. Without it area search answers `503 AREA_SEARCH_UNAVAILABLE`.
- Optional, not in `secrets.required`: `MENGANTAR_PARTNER_WEBHOOK_SECRET` (and `…_PREVIOUS` while it is being replaced) — without it `POST /webhooks/mengantar/partner` answers `404` (`docs/runbooks/production-zones.md` §1.1).

Plain vars (`vars` in `wrangler.jsonc`, not secret): `GX_ENV` (`local`, `staging` or `production`; only `local` and `staging` are ever treated as sandbox, by name, so any other value is held to the production rules and shown as production in the console: `sandboxEnv`, `providerEnv` and `envName` in `src/lib/sandbox.ts`, DEC-331), `PLATFORM_APEX`, `TENANT_ZONE`, `MENGANTAR_PUBLIC_ORIGIN` & `MENGANTAR_PARTNER_ORIGIN` (environment-specific provider origins, sandbox vs production; never inferred from each other), `PARTNER_TRANSPORT` (`"direct"` locally and on staging, `"relay"` in production), `MENGANTAR_PARTNER_ID`, `MAIL_FROM`, `TURNSTILE_SITE_KEY`, `CF_SAAS_ZONE_ID`, `TENANT_RESTORE` (`"on"` allows the restore of a real gerai, any other value refuses it; `"off"` in production, `docs/runbooks/backups-and-restore.md`).
- *(No email secret: the `EMAIL` binding needs no API key, spec 12.)*

---

## 4. Standard JSON API Envelope & Indonesian User Errors

All JSON endpoints return a predictable envelope; `error.message` is **always user-safe Bahasa Indonesia**:

```json
{ "ok": true, "data": { "slug": "8k4m2p7", "status": "draft" } }
```
```json
{
  "ok": false,
  "error": {
    "code": "INSUFFICIENT_BALANCE",
    "message": "Saldo Mengantar belum cukup. Isi saldo dulu, lalu coba lagi.",
    "field_errors": {}
  }
}
```
*(Note: error copy never carries a balance or net-cost amount, for either role; owner figures travel in owner-only fields, `09-MENGANTAR-FINANCIAL-SYNC-AND-RECONCILIATION.md §3.1`.)*

---

## 5. Verification Layers (required per feature)

| Layer | Tool | Proves | Examples |
|---|---|---|---|
| 1. Pure domain unit | Vitest | integer money/weight math, slug alphabet, quote-pass fixed point, ESC/POS 32-col layout | spec 02 §3.4 rows, `9599` regression, `COD_FEE_UNSTABLE` |
| 2. Worker + DO + D1 integration | Workers Vitest integration | RPC behaviour, SQLite state, alarms, outbox, tenant migrations, DTO projection | double `mark_paid` → one receipt; DO restart keeps journal; `shipment_index` outbox retries |
| 3. Isolation (R4, merge-blocking) | Workers Vitest integration | host routing, cookies, API keys, webhooks across tenants | spec 11 §8 matrix |
| 4. E2E | Playwright at 390 / 768 / 1280 | Indonesian flows end to end on `.localhost` hosts | QR pre-booking → POS → print PDF → `Keuangan` sync (mock) → `Meja Retur` |
| 5. UI geometry | `dotuiux check --surface admin`, device-local `admin-geometry.mjs` | desk-scale size contract (`design/admin-contract.json`, DEC-239), text floor, zoom never locked | every new or changed screen |
| 6. Bundle audit | script | zero `*.map`, zero secret literals in `dist/` | — |

Provider contracts are tested against recorded sandbox fixtures (spec 09, `mengantar-api` skill); live sandbox runs
are manual, labelled, and never part of CI.

## 6. CI and Deploy Pipeline (GitHub Actions, M1)

- `ci.yml` on push to `main` and every PR: a `check` job (`pnpm install --frozen-lockfile` → `pnpm check`) and
  beside it one `e2e` job per Playwright project (Chromium 390/768/1280, WebKit iPhone), each uploading its evidence; actions pinned by SHA, `permissions: contents: read`, no secrets on PR from forks.
- `deploy-staging.yml` (DEC-253): owner-dispatched only (`workflow_dispatch` with a full `sha`; the dispatch is the
  owner's approval, not GitHub Required reviewers). A secret-less `verify` job checks ref `refs/heads/main`, owner as
  actor and re-run actor, the SHA on main and a green `ci.yml` push run on main for it; then the `deploy` job (GitHub
  environment `staging-deploy`, `main` only, current-attempt gate) deploys that exact SHA with
  `wrangler deploy --env staging --no-experimental-provision` (a missing resource fails the deploy instead of being
  created) with a scoped `CLOUDFLARE_API_TOKEN` (environment secret) and a `/healthz` smoke on
  every host.
- `deploy-production.yml`: the same owner-dispatched `verify` gate and current-attempt `deploy` condition as staging, in
  the GitHub environment `production`, never automatic. The workflow file cannot prove the environment's protection:
  `main` only and the owner as required reviewer are owner settings in GitHub.
- Both deploy workflows run `scripts/deploy/roll-forward-check.mjs` (shared with `scripts/deploy/deploy.mjs`) before the
  first remote change: a commit whose `TENANT_SCHEMA_VERSION` is below the live Worker's is refused (DEC-254/DEC-255), and
  so is a deploy when the live version cannot be read; only the manual pipeline continues then, with a warning.
- `probes-production.yml`: `pnpm probes --env production`, cron every 30 minutes but best effort at GitHub, outside the Worker
  (`OBSERVABILITY.md`); `contents: read`, no Cloudflare credential, no GitHub environment.
- `infra/prober` is a separate Worker (`geraiexpress-prober`, cron every 10 minutes, same probes, `OBSERVABILITY.md`). No
  workflow deploys it: `pnpm deploy:prober` is a production action with owner approval, needed again after a change to
  `infra/prober`, `scripts/probes/probes-lib.mjs`, `packages/telemetry` or a probe line (docs/runbooks/production-zones.md §3.1).
- Tenant DO migrations on deploy: `pnpm do:migrate --env <env>` walks tenants in batches, records progress in D1
  `tenant_schema_versions`, and stops on the first failure (that tenant enters `recovery`).

## 7. Environments

| Env | Hosts | Data | Mengantar | Email |
|---|---|---|---|---|
| local | `*.localhost:8787` | local D1 + local DO storage | mock / recorded fixtures | simulated |
| staging | `staging.geraiexpress.com`, `app-staging.`, `owner-staging.`, `hooks-staging.geraiexpress.com`; mini-sites `<slug>-stg.geraimitra.com` (first-level labels so Universal SSL covers them; routed to the staging Worker by `*-stg.geraimitra.com/*`, spec 11 §2) | separate D1 + DO namespace | sandbox keys | real, test inboxes only |
| production | spec 06 | production | production (Partner via relay) | real |
