# Runbook — Production zones, Cloudflare for SaaS, monitoring (TASK-602, DEC-228, spec 11 §2, OBSERVABILITY.md)

Every step is a **production action: the owner approves each one.** §1–§3 ran on 2026-11-18 under the owner's
explicit authorization (record in §5). Order: TASK-109 staging first, then production.

## 1. Resources (owner, Cloudflare dashboard or `wrangler`)

| Resource | Name | Fill into `wrangler.jsonc` `env.production` |
|---|---|---|
| D1 | `geraiexpress-control-production` | `d1_databases[0].database_id` |
| R2 | `geraiexpress-media-production` | — (name) |
| R2 (second copy) | `geraiexpress-media-backup-production`, with its lock and lifecycle rules (backups-and-restore.md) | — (name) |
| KV | cache namespace | `kv_namespaces[0].id` |
| Queues | `gx-mengantar-webhooks-production`, `gx-mengantar-finance-sync-production`, `gx-bulk-production`, `gx-hostnames-production` | — (names) |
| Rate limiter | namespace `3001` | — |
| Email Sending | `geraiexpress.com` onboarded (`noreply@geraiexpress.com`, TASK-112) | `send_email` |

Secrets (`wrangler secret put <NAME> --env production`, values from the owner's vault, never in Git):
`AUTH_SESSION_PEPPER`, `KEK_SECRET`, `PROBE_SECRET`, `TURNSTILE_SECRET_KEY`, `MENGANTAR_PARTNER_SECRET`,
`PARTNER_RELAY_URL`, `PARTNER_RELAY_SECRET`, `CF_SAAS_API_TOKEN`, `OPS_TOKEN`, `ALERT_WEBHOOK_URL`.
Optional, outside `secrets.required` but needed for area search outside mock mode: `MENGANTAR_PUBLIC_READ_KEY`
(without it `GET /api/app/areas` and the onboarding area picker answer `503 AREA_SEARCH_UNAVAILABLE`), and
`MENGANTAR_PARTNER_WEBHOOK_SECRET` (§1.1).
Vars to set: `TURNSTILE_SITE_KEY` (widget for `*.geraimitra.com` + `geraiexpress.com`), `CF_SAAS_ZONE_ID` (`geraimitra.com` zone id).

### 1.1 Partner webhook activation (DEC-271; staging first, each production step with owner approval)

1. Deploy a build that has the route. `POST https://hooks.geraiexpress.com/webhooks/mengantar/partner`
   (`hooks-staging.` on staging) answers `404` both without the secret and on a build without the route, so confirm the
   deployed version first. No WAF, bot or rate rule may challenge `POST` on the hooks hosts.
2. Give Mengantar the URL and agree on a time: set the secret as soon as it arrives, because until then every partner
   delivery is refused. `wrangler secret put MENGANTAR_PARTNER_WEBHOOK_SECRET --env <env>`; never in chat or Git, and
   never the same value on staging and production.
3. Ask for a test delivery. Workers Logs, event `webhook.inbox`: `partner_test` = correct; `partner_bad_signature` with
   `401` = wrong secret; `404` = secret not set or old build.
4. Staging: move one sandbox order of a Partner-connected gerai through its statuses, at least one minute apart (updates
   inside one minute are ordered by rank). Expect `partner_received` and the new status on the INV. A test delivery alone
   does not prove routing.
5. Production: follow one real parcel, then watch 24 hours for `partner_unknown_seller`, `partner_unroutable`,
   `partner_tenant_not_ready` and the alert `partner_webhook_rejected`.

Replacing the secret: put the current value in `MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS`, the new one in
`MENGANTAR_PARTNER_WEBHOOK_SECRET`, ask for a test delivery, and delete `_PREVIOUS` the next day. If the old value may
have leaked, do not keep it as `_PREVIOUS`.
Rollback: have Mengantar stop the delivery, then delete the secret (the URL answers `404` again). Gerai that were
`active` stay on the daily check until a poll finds a missed update, so press `Periksa Status` for the affected ones.

## 2. Zone setup — spec 11 §2 steps 1–6

| # | Step | Check |
|---|---|---|
| 1 | `geraiexpress.com` and `geraimitra.com` are separate registrable domains on the account | both zones Active |
| 2 | Enable Cloudflare for SaaS on `geraimitra.com` (payment method required) | SSL/TLS → Custom Hostnames page available |
| 3 | Proxied `AAAA fallback 100::` on `geraimitra.com`; set `fallback.geraimitra.com` as fallback origin | status **Active** |
| 4 | Proxied `CNAME cname → fallback.geraimitra.com` | `dig +short cname.geraimitra.com` returns Cloudflare IPs |
| 5 | Worker routes come from `wrangler.jsonc` on deploy: Custom Domains `geraiexpress.com`, `www.`, `app.`, `owner.`, `hooks.`; `*/*` and `cname.geraimitra.com/*` on `geraimitra.com`. Staging: `*-stg.geraimitra.com/*` + `*-staging` platform hosts. Also proxied `AAAA * 100::` and `AAAA @ 100::` on `geraimitra.com` for first-level mini-site hosts | `wrangler deploy --dry-run --env production` lists the routes; after deploy, Workers → Routes shows them |
| 6 | API token: Zone `geraimitra.com` only — **SSL and Certificates: Edit** (custom hostnames) + **Zone: Read**; no account scope. Store as `CF_SAAS_API_TOKEN` | `curl -H "Authorization: Bearer …" https://api.cloudflare.com/client/v4/zones/<id>/custom_hostnames/quota` → 200 |

Also: a synthetic `probe` tenant + D1 row `probe.geraimitra.com` (`probe-stg.geraimitra.com` on staging; platform_subdomain, active)
for the `minisite-probe` probe (OBSERVABILITY.md). `probe` is a reserved slug, so it is seeded directly, never through the
approval flow (which would also call the live Partner API):
`wrangler d1 execute DB --remote --env <env> --command "INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('probe', 'probe', 'Probe', 'active', 0, 0); INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES ('probe.geraimitra.com', 'probe', 'platform_subdomain', 'active', 0, 0)"`
(owner approval; the probe reads `/robots.txt`, which needs this D1 row but not the tenant object).

### 2.1 Turnstile hostname for each gerai custom domain

The widget `geraiexpress` (`TURNSTILE_SITE_KEY`) lists `geraiexpress.com` and `geraimitra.com`. Turnstile refuses to run
on any other hostname, so on a gerai's own domain Cek Ongkir, Kirim dari Rumah and the 4-digit gate stay closed (fail
closed) and offer the `<slug>.geraimitra.com` page instead. Per custom domain, with owner approval:

1. When the domain is `active` (alert `hostname_active.<host>`; Super Admin `Gerai › Domain Mitra`): Cloudflare dashboard → Turnstile → `geraiexpress` →
   Hostname Management → add the exact host (`kirim.tokobudi.id`; for a root domain the root). Keep the existing entries.
   Stop if the plan's hostname limit is reached: the domain then keeps the fallback link.
2. Check: open `https://<host>/` and run one Cek Ongkir. It must answer rates, without `Verifikasi keamanan gagal`.
3. When the domain is removed or purged (alert `hostname_purged.<host>`): delete the host from the widget.

First run after this section is added: compare the widget's list with every active custom host
(`SELECT hostname FROM tenant_hostnames WHERE kind = 'custom' AND state = 'active'`) and add the missing ones.

## 3. Deploy and verify

1. `deploy-production.yml` (owner-dispatched from `main`, `production` environment) on the verified SHA; D1 migrations; `pnpm do:migrate --env production`.
2. `pnpm probes --env production` → all 6 probes PASS (brand, app, owner, hooks, minisite-probe, relay).
3. Alert drill: `curl -X POST -H "authorization: Bearer $OPS_TOKEN" https://owner.geraiexpress.com/internal/ops/alert-drill`
   → the owner confirms that every `[DRILL]` message arrives (one per entry of `ALERT_KEYS` in `apps/worker/src/ops/alert-drill.ts`); record in `BUILD-LOG.md`.
4. Synthetic breach per check (staging first): `pnpm probes --env production --force-fail app-health` (probe alert);
   the operator checks are proven by `apps/worker/test/telemetry/operator-checks.test.ts` (each threshold ± 1).
5. `RELEASE.md` snapshot (docs/WORKFLOW.md §8).

### 3.1 External prober (`geraiexpress-prober`)

What it does and cannot detect: `OBSERVABILITY.md`. Every step is a production action (owner approval), from a clean `main`.

1. `pnpm deploy:prober`. It creates the Worker, its Cron Trigger and its Durable Object; no other resource is needed. A new
   trigger can take up to 15 minutes to propagate.
2. `pnpm exec wrangler secret put ALERT_WEBHOOK_URL --config infra/prober/wrangler.jsonc` (same owner channel as the app).
3. Read the first run in Workers Logs of `geraiexpress-prober`: six `probe.check` events with outcome `ok`. If only
   `minisite-probe` fails, look for error 1042 (route access) first. If probes fail with status 403 while a browser gets 200,
   look in Security › Events of the zone for a rule that blocks `GeraiExpress-Probe/1.0`.
4. Drill: `pnpm deploy:prober --var FORCE_FAIL:app-health` → exactly one `probe gagal` message, also after two more runs;
   then `pnpm deploy:prober` → one `probe pulih` message.
5. Stop it: `pnpm exec wrangler delete --config infra/prober/wrangler.jsonc`.

## 4. Rollback

`pnpm exec wrangler rollback <version-id> --env production` (owner approval). D1/DO migrations are expand-only within a
release; restore paths in `docs/runbooks/backups-and-restore.md`.

## 5. Live record — 2026-11-18 (owner-authorized, account `ca58f2ac62b7c66e46e6ce654f585034`)

Wrangler ran with OAuth (`env -u CLOUDFLARE_API_TOKEN -u CF_API_TOKEN pnpm exec wrangler …`) so an inherited
zone-scoped token never took over. Config commit `c6ed6b0`.

| Resource | Staging | Production |
|---|---|---|
| D1 (`--location apac`, `running_in_region` APAC) | `geraiexpress-control-staging` `c25337ba-21be-4ae7-ab55-7c7a8df89bbb` | `geraiexpress-control-production` `e845e4b8-0c24-422d-8b92-0f31d1408ae9` |
| R2 (location hint APAC) | `geraiexpress-media-staging` | `geraiexpress-media-production` |
| KV | `geraiexpress-cache-staging` `ca9f844f1d7845cfb71de035884502cb` | `geraiexpress-cache-production` `b560e2279c45431e87620ad52dccb01f` |
| Queues | `gx-{mengantar-webhooks,mengantar-finance-sync,bulk,hostnames}-staging` | `gx-{mengantar-webhooks,mengantar-finance-sync,bulk,hostnames}-production` |
| Placement | `aws:ap-southeast-1` (`cf-placement: local-SIN`) | `aws:ap-southeast-1` (`cf-placement: local-SIN`) |
| Control migrations | `0000`–`0018` applied | `0000`–`0018` applied |
| Probe tenant (D1 + `pnpm do:migrate`) | `probe-stg.geraimitra.com`, DO v0 → v23 | `probe.geraimitra.com`, DO v0 → v23 |
| Secrets (`wrangler secret bulk`, values never printed) | 10/10; `MENGANTAR_PARTNER_SECRET` = sandbox Partner secret | 10/10; `MENGANTAR_PARTNER_SECRET` = placeholder until Mengantar issues the production Partner secret |
| Worker version | `c51a2428-6b43-4a80-afa9-1419cdd72ddb` | `d3794756-571a-40ce-8d69-d736ffb24586` |

`ALERT_WEBHOOK_URL` is set **empty** on both: `telemetry/alerts.ts` skips delivery only for an empty value (a
non-URL such as `disabled` would turn every alert into a failed fetch), so alerts are `alert.fired` log events until the
owner sets the channel webhook (`wrangler secret put ALERT_WEBHOOK_URL --env <env>`), then runs the §3 alert drill.
Zone step 6: `CF_SAAS_API_TOKEN` reads `custom_hostnames/quota` (200) and the fallback origin `fallback.geraimitra.com`
(`active`). Vars: `TURNSTILE_SITE_KEY` `0x4AAAAAAF6YLggBbRId8AR2`, `CF_SAAS_ZONE_ID` `d07b150f9b2180da692c5787ce1d954a`.

Live HTTPS checks after deploy:

| URL | Result |
|---|---|
| `https://geraiexpress.com/`, `/healthz` | 200, 200 (brand landing title "Aplikasi Kasir Agen Kirim Paket Multi-Ekspedisi - GeraiExpress") |
| `https://www.geraiexpress.com/` | 301 → `https://geraiexpress.com/` |
| `https://app.geraiexpress.com/masuk`, `/healthz` | 200, 200 (CSP + `x-frame-options: DENY`; `*.map` 404) |
| `https://owner.geraiexpress.com/masuk`, `/healthz` | 200, 200 |
| `https://hooks.geraiexpress.com/healthz` | 200 |
| `https://probe.geraimitra.com/healthz` | 200 |
| `https://geraimitra.com/` | 404 neutral page (`noindex`, "Halaman tidak ditemukan") |
| `pnpm probes --env staging` | PASS 5/5 |
| `pnpm probes --env production` | 5/6 — `relay-health` 526 (Cloudflare cannot validate the relay origin certificate: TASK-601 Origin CA on the `99ribu-prod` Traefik is still an owner step) |

Not done here: GitHub deploy environments and deploy-workflow secrets (TASK-109: the DEC-253 staging cutover to
GitHub `staging-deploy`, `main` only, with no deploy credentials left in legacy GitHub `staging`; protected `production`), first Super
Admin bootstrap per environment (TASK-106), alert drill (§3.3), relay rollout (TASK-601), Email Sending inbox tests
(TASK-112). Rollback: `wrangler rollback <previous version> --env <env>` (§4); the first deploy has no previous version,
so a rollback means `wrangler delete` of the env Worker after owner approval.

### 5.1 Rollout log

| Date | Change | Control migrations | Staging Worker | Production Worker |
|---|---|---|---|---|
| 2026-11-18 | First go-live (`c6ed6b0`) | `0000`–`0018` | `c51a2428-6b43-4a80-afa9-1419cdd72ddb` | `d3794756-571a-40ce-8d69-d736ffb24586` |
| 2026-11-18 | DEC-246 Super Admin `/akun` + recovery codes (`5901a9d`, Sol R2 APPROVE) | `0019_super_admin_recovery_codes` | `6bfb94c4-3300-4575-8d19-8eeee5677604` | `c8285eb3-be44-4939-8c1b-285686540e04` |
| 2026-11-18 | TASK-701 Layar Pelanggan (`2d8caae`, Sol R7 APPROVE) | — (tenant `0024` via `pnpm do:migrate`, objects v24) | `82278278-ffd9-4846-9819-17400a07714a` | `62b42387-cdb0-4d0c-9135-ee59c078c989` |
| 2026-11-18 | DEC-247A borderless white-gallery brand site (`65beef5`, Sol R1 APPROVE) | — | `8b462e39-292e-41ab-a16e-510086c6afbe` | `a14187ab-4378-4f88-abec-1bd711ea374f` |
| 2026-11-19 | DEC-247B brand inner pages, mini-site owner rules, courier logos, Indonesian validation (`2877b41`, Sol R4 APPROVE) | — | `ed5a44e6-587f-4fa9-ae08-d12536a2309c` | `2ffcc646-d0b0-44fb-ba25-4f3628ab52fe` |
| 2026-11-19 | DEC-248 minimalist auth stage, `1 · 2 · 3` register, quiet brand closing (`3548b48`, Sol R3 APPROVE) | — | `60497461-9857-4b18-bc21-a0fb8aa15591` | `c7fb0d25-6e2b-45a3-b4cd-6c363dde5eaf` |
| 2026-11-19 | DEC-249 slim home, Raka 3D counter, courier marquee, geometric `GE` logo, dev velocity (`6d79d70`, Sol R5 APPROVE) | — | `26bc21eb-d95c-4939-bd13-e7b49ee5a63f` | `ff3d1957-6c5b-42df-adef-61c006b424a5` |
| 2026-11-19 | DEC-250 split-studio auth (app + owner), stacked semantic tables + bento track at 390, mini-site unit toggle (`cd28823`, Sol R5 APPROVE) | — | `4777f25b-9760-4407-aa0d-f7ef7577e5b5` | `c2b8b772-ce20-40af-9684-a74024748e2c` |
| 2026-11-23 | Dedicated Cloudflare account migration (`f235ecdb5517054b386c6d413569a103`), DEC-251/253 live, apex Email Sending `noreply@geraiexpress.com` | `0000`–`0019` (fresh APAC D1 + probe DO v24) | `605615b7-6212-42c1-92d9-57ee2e2af93d` | `c94b8ae9-455f-4f06-8bb1-d6e6cac4f654` |
| 2026-11-23 | `6106b91` — Partner API v2.0.0 alignment + Super Admin `Integrasi Mengantar` UI + Coolify `partner-relay` `RELAY VERIFY PASS 6/6` | `0020` applied (staging + prod) | `daebcae9` | `9c469926` |
| 2026-11-25 | `e43804d` — Zero-downtime lazy DO forward migration (DEC-254) + map pinpoint + demo account + contact history + seller-key sync + `Tarik & Terapkan` | `0000`–`0020` current; tenant `0025` applied via `pnpm do:migrate` (staging 2/2, prod 4/4 on DO v25) | `pnpm deploy:staging` PASS (5/5 probes) | `46aeac71-33c4-4258-a4d7-2b21edea8792` (`pnpm deploy:production` PASS, 6/6 probes) |
| 2026-11-26 | `b923860` (`REL-2026-11-26-hygiene-and-panduan`) — `TASK-706..713` (DEC-255, Kasir UX, `pollStatus` auto-reconcile, staging SaaS disabled) + `TASK-714` `/panduan` illustrated user guide (11/11 SEO, 63 WebP assets, R4 APPROVE) | `0000`–`0020` current; tenant DO v25 (code-only release; staging 2/2, prod 4/4 current) | `ccbb248e-1f11-4821-8ba0-68fb01db30a2` (`pnpm deploy:staging` PASS, 5/5 probes, `/panduan` 200) | `c603faca-59c7-4c56-b417-63832e5e998e` (`pnpm deploy:production` PASS, 6/6 probes, `/panduan` + `-hp.webp` 200, sitemap 11 URLs) |

## 6. Live record — 2026-11-23 (dedicated `GeraiExpress` account `f235ecdb5517054b386c6d413569a103`)

Migrated from the shared personal account (`ca58f2ac62b7c66e46e6ce654f585034`) to the dedicated `GeraiExpress` account
with owner authorization. Zones `geraiexpress.com` (`e9b6e8c50ba4f48f0de04be064f578ce`) and `geraimitra.com`
(`b7f7b727dd2c0a81dce48509f25e7fcd`) active on `elliot`/`marjory.ns.cloudflare.com`.

| Resource | Staging | Production |
|---|---|---|
| D1 (`--location apac`) | `geraiexpress-control-staging` `6add120b-deef-471b-850a-1b055d5deb28` | `geraiexpress-control-production` `73848f4d-1dc1-4166-a5e6-abb2cf10f71f` |
| R2 (`--location apac`) | `geraiexpress-media-staging` | `geraiexpress-media-production` |
| KV | `geraiexpress-cache-staging` `0575628f368b499ba752bf6050f9866b` | `geraiexpress-cache-production` `0cf240046c744eee948131f8220d05c9` |
| Queues | `gx-{mengantar-webhooks,mengantar-finance-sync,bulk,hostnames}-staging` | `gx-{mengantar-webhooks,mengantar-finance-sync,bulk,hostnames}-production` |
| Placement | `aws:ap-southeast-1` (`cf-placement: local-SIN`) | `aws:ap-southeast-1` (`cf-placement: local-SIN`) |
| Email Sending | `geraiexpress.com` (`noreply@geraiexpress.com`, selector `cf-bounce`, DNS SPF/DKIM/DMARC PASS) | `geraiexpress.com` (`noreply@geraiexpress.com`, selector `cf-bounce`, DNS SPF/DKIM/DMARC PASS) |
| Turnstile widget | `geraiexpress` `0x4AAAAAAGOkYvbfRzshNuOg` | `geraiexpress` `0x4AAAAAAGOkYvbfRzshNuOg` |
| Control migrations | `0000`–`0019` applied | `0000`–`0019` applied |
| Probe tenant (D1 + DO v24) | `probe-stg.geraimitra.com` | `probe.geraimitra.com` |
| Worker version | `605615b7-6212-42c1-92d9-57ee2e2af93d` | `c94b8ae9-455f-4f06-8bb1-d6e6cac4f654` |

Legacy `geraiexpress-cfv2-*` resources (2 Workers, 8 Queues, 2 D1, 2 KV, 2 R2 `geraiexpress-media-*`, Turnstile widget)
on account `ca58f2ac62b7c66e46e6ce654f585034` were deleted on 2026-11-23. Both staging and production have 10/10
secrets set (including the zone-scoped `CF_SAAS_API_TOKEN`, quota endpoint verified 200 `allocated: 50000`), and live
probes pass (`pnpm probes --env staging` **5/5 PASS**, `pnpm probes --env production` **6/6 PASS**, including
`relay-health`). GitHub environments `staging-deploy` + `production` have
`CLOUDFLARE_ACCOUNT_ID=f235ecdb5517054b386c6d413569a103`; confirm `CLOUDFLARE_API_TOKEN` in both GitHub environments is
rotated to the new `GeraiExpress` account deploy token before the next CI dispatch.
