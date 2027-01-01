# 11 — Cloudflare for SaaS: Gerai Hostnames, Custom Domains & Tenant Routing

Owner of: how a request on `<slug>.geraimitra.com` or a gerai's own domain reaches the right tenant, and the custom-hostname
lifecycle. Related: ADR-0002 (dual domain), ADR-0006 (D1 control plane), DEC-202, DEC-228, PR-03, M5/M6.
Method source: dotfiles skill `cloudflare-for-saas` (facts checked against developers.cloudflare.com 2026-11-13/14).
Plans, prices and limits change: re-read the linked Cloudflare page at M6 provisioning and record page and date.

---

## 1. Zones and hosts

| Zone | Hosts | Served by |
|---|---|---|
| `geraiexpress.com` (platform) | apex, `www`, `app.`, `owner.`, `hooks.` | the Worker (custom domains on the Worker) |
| `geraimitra.com` (tenant zone, **Cloudflare for SaaS enabled**) | `<slug>.geraimitra.com`, `cname.geraimitra.com` (CNAME target), `fallback.geraimitra.com` (fallback origin) | Worker route `*/*` on this zone |
| Gerai's own domain (Pro) | e.g. `kirim.tokobudi.id`, or root `tokobudi.id` + `www` | custom hostname in the `geraimitra.com` zone → same Worker |

- `<slug>.geraimitra.com` needs **no custom hostname**: proxied `AAAA * 100::` and `AAAA @ 100::` plus Universal SSL cover
  first-level subdomains. Activation on outlet approval is a D1 row, not a Cloudflare API call.
- `cname.geraimitra.com` replaces the earlier `custom.geraimitra.com` name (DEC-228); `custom` stays in `RESERVED_SLUGS`.
- `relay.` is never a Worker host (spec 10).
- One address per site (TASK-910, `http/hsts.ts`): `http://<slug>.geraimitra.com` and `www.<slug>.` move to `https://<slug>.geraimitra.com`;
  `geraimitra.com` is the map of gerai (`DIRECTORY_APEX`, DEC-413; on staging `staging-stg.geraimitra.com`) and `www.geraimitra.com` moves to it. A gerai's own domain is not moved from
  HTTP to HTTPS yet: a zone of theirs in Flexible mode would loop (§6).

## 2. One-time zone setup (M6, owner-approved production action)

1. Separate registrable domains (already true: `geraiexpress.com` vs `geraimitra.com`).
2. Enable Cloudflare for SaaS on `geraimitra.com` (non-Enterprise needs a payment method on the account).
3. Originless fallback: proxied `AAAA fallback 100::`; set as fallback origin; wait for **Active**.
4. Proxied `CNAME cname → fallback.geraimitra.com` (the customer-facing target).
5. Worker route `*/*` on `geraimitra.com` → the production Worker; add `cname.geraimitra.com/*` → Worker explicitly (O2O safety).
   Staging: the route `*-stg.geraimitra.com/*` → the **staging** Worker (more specific routes win), so `<slug>-stg` hosts never
   reach production bindings. Custom-domain creation is **disabled in staging** (DEC-255, TASK-709): `env.staging` sets
   `CF_SAAS_ZONE_ID = "disabled"`, omits `CF_SAAS_API_TOKEN`, and both `hostnames/service.ts` (`requestDomain` →
   `403 CUSTOM_DOMAIN_DISABLED_IN_STAGING`, `createAtCloudflare` → `"skipped"`) and `hostnames/cloudflare.ts`
   (`saasClient` → `unconfigured`) fail closed with zero D1 writes and zero Cloudflare API calls.
6. API token for the Worker: zone-scoped to `geraimitra.com`, custom-hostname edit + quota read only; stored as secret
   `CF_SAAS_API_TOKEN`. Never an account-wide token.

## 3. Request routing (the security boundary — R4)

Order inside `classify()` (`apps/worker/src/host/classify.ts`), before any tenant query or cache read:

1. Pass through `/.well-known/acme-challenge/*` and `/.well-known/pki-validation/*` untouched (HTTP DCV).
   `GET /.well-known/geraiexpress-probe/<nonce>` is answered **for pending hosts too** (not for suspended tenants or
   moved/purged hosts; `GET` only) with `HMAC(probe_secret, host ":" nonce)` only (no tenant name or data); the `:`
   separator prevents cross-TLD collisions (`toko.co` + `m…` vs `toko.com` + `…`). It is the activation probe of §5 step 5.
   DCV pass-through applies only to candidate tenant hosts (`GET`/`HEAD`); platform hosts and `relay.` never pass it.
2. Normalise `Host` (lowercase, strip port and trailing dot); ignore `X-Forwarded-Host`; reject IP literals (any form:
   the last label must start with a letter) and hosts over 253 chars. `/healthz` answers only on hosts that pass this
   step and are not `relay.`/other platform subdomains.
3. Exact match on platform hosts → platform context (ARCHITECTURE §3), no tenant.
4. `*.geraimitra.com` (one label) or any other host → **authoritative D1 lookup** in `tenant_hostnames` (in-isolate cache
   of at most 30 s, keyed by host and cleared in that isolate when a hostname changes state):
   - unknown, `pending`, `failed`, `moved`, `purged`, or a tenant that is not `active` → neutral Indonesian 404 (no
     tenant data, no hint that a tenant exists);
   - tenant `suspended` → 403 `Gerai sedang tidak aktif`;
   - tenant `recovery` → 503 with `Retry-After`;
   - `active` → tenant context.
5. KV is **never** used for host → tenant (eventual consistency of 60 s or more would keep a suspended gerai online).
6. Edge-cache keys carry `tenant_id`, `routing_version` and host; never read cache before step 4.

## 4. `tenant_hostnames` (D1)

`hostname` (PK, normalised), `tenant_id`, `kind` (`platform_subdomain | custom`), `role` (`primary | redirect`),
`state` (`pending | active | failed | moved | suspended | purged`), `cf_custom_hostname_id`, `cf_status`,
`cf_ssl_status`, `verification_errors_json`, `dns_branch` (`subdomain | root_primary | www_primary`),
`created_at`, `activated_at`, `last_checked_at`, `probe_ok_at`, `deleted_at`, plus `ssl_method`, `dns_records_json`,
`state_changed_at`, `probe_failures` (control `0012`) and `request_id` (control `0016`). The Cloudflare quota snapshot
lives in `custom_hostname_quota`. A hostname belongs to at most one
tenant; `tenants.routing_version` increments on any change.

## 5. Custom-domain lifecycle (Pro)

| # | Who | Step |
|---|---|---|
| 1 | Owner (`Pengaturan › Situs Gerai › Domain Sendiri`) | Enters `kirim.tokobudi.id`. App normalises, refuses `geraimitra.com`/platform names, a host another tenant owns, and anything over the cap (1 custom domain per Pro gerai; root + `www` count as one). Row `pending`. |
| 2 | Worker | `POST /zones/{geraimitra.com}/custom_hostnames` with `ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } }`; GET again after a short delay for `ownership_verification` and `ssl.validation_records`. Create **before** the owner saves a proxied CNAME (O2O Error 1014). |
| 3 | Owner | Adds the DNS record shown in the app (§6). |
| 4 | Worker (Cron every 10 min + `Periksa Lagi` button) | `GET` status; the button sends `PATCH` with the same `ssl` method to restart validation. |
| 5 | Worker | When `status = active` **and** `ssl.status = active`, the Worker requests `https://<host>/.well-known/geraiexpress-probe/<random nonce>` and compares the response with its own `HMAC(probe_secret, host ":" nonce)`; only a match proves the host reaches this deployment, then it sets `state = active` and bumps `routing_version`. Every other path on a pending host stays a neutral 404 (lifecycle test). While an ownership proof is owed (below) the host is not probed and stays `pending`. |
| 6 | Worker | Canonical URLs, QR posters and receipts switch to the custom host only after step 5. A failed probe keeps `<slug>.geraimitra.com` primary. |
| 7 | Worker (daily reaper) | Delete hostnames `pending`/`failed`/`moved` for 7 days (by `state_changed_at`), `moved` and already gone at Cloudflare (`cf_status = 'deleted'`, set without restarting the 7 days), or of a gerai suspended for at least 30 days: `DELETE` the custom hostname (stops billing), set `purged`. A stale primary or a suspended gerai takes root and `www` together; a stale `www` redirect goes alone and the root stays. Never rely on Cloudflare's own deletion. |

**Ownership proof.** Every gerai has the same CNAME target, so a host that reaches this deployment does not show *which*
gerai its owner chose. The request therefore asks for a TXT record in two cases only: another gerai held the name last, or
the name already resolves to Cloudflare addresses at the request (a CNAME to `cname.geraimitra.com` ends there; one
behind CNAME flattening or the owner's own Cloudflare proxy cannot be told apart, so it counts too). A lookup that fails
counts as "already here". Everybody else adds the CNAME and nothing more.

- Record: `_geraiexpress.<primary host>` TXT `geraiexpress-verify=<HMAC(probe_secret, "owner-proof:" tenant ":" primary host)>`;
  one record covers root + `www`. Stored in `dns_records_json.owner_proof` with the reason and `verified_at`; found once is
  enough. A proof still owed survives removing the domain and adding it again.
- Read over `https://cloudflare-dns.com/dns-query` (JSON API) on every poll and `Periksa Lagi`; a failed read means not
  found yet. The page shows the record, with the reason, in the DNS table (remedy `owner_txt`). Every name in that
  table has the same short form, without the domain (`kirim`, `_geraiexpress.kirim`, `@`).

Every write after a Cloudflare call is bound to the registration that was read (host, gerai, `created_at`, Cloudflare id):
a name purged and registered again meanwhile is never touched by the older answer. A removal, and `Periksa Lagi`, also skip
a name that another gerai registered since the caller listed it.

The owner is told in the app (vault notification with a fixed id per event, link `/pengaturan/mini-site`): when an
active host becomes `moved`, with the last day to restore the DNS (`releaseAt`, the reaper run that would release it),
and when the reaper releases a domain or a `www` address. A removal by the owner or a Super Admin sends none. Pengaturan
shows the same date.

Turnstile: the mini-site widget does not learn custom hostnames by itself. Alerts tell the
operator when to add one (first activation of a primary, `hostname_active.<host>`) and when to remove it
(`hostname_purged.<host>`) (runbook `production-zones.md` §2.1); until then the public forms on that host stay closed and
link to the same page on `<slug>.geraimitra.com` (visual 03).

Remedies shown to the owner (Indonesian copy in the page): CNAME not pointed yet → show the exact record; HTTP DCV
blocked (customer WAF/redirect/O2O rules) → switch to `txt` and show the TXT record; CAA error → allow Google Trust
Services / Let's Encrypt in CAA; `Blocked` → owner releases the zone hold, then `Periksa Lagi`.

## 6. Root domains and Indonesian registrars

- Default for a subdomain (`kirim.tokobudi.id`): `CNAME kirim → cname.geraimitra.com`.
- Root (`tokobudi.id`) works only where the DNS can CNAME the root: Cloudflare DNS (CNAME flattening, default at the
  apex) or a provider with ALIAS/ANAME. **Never** instruct an `A` record to Cloudflare IPs (apex proxying is an
  Enterprise add-on).
- Branches: `root_primary` (create root + `www`; `www` redirects to root after both are active) or `www_primary`
  (create `www` only; root forwarding stays at the registrar — warn when it has no HTTPS).
- Many local registrar panels accept no CNAME at `@`: the guide recommends moving nameservers to free Cloudflare DNS;
  **keep MX and mail records unchanged**.
- O2O (owner's zone is on another Cloudflare account): create the hostname first; their SSL/TLS mode must be Full or
  Full (strict) to avoid redirect loops; real-time validation only.

## 7. Quota, cost and operations

- Cloudflare for SaaS Free/Pro/Business: 100 custom hostnames included, then USD 0.10 each; API hard cap 50,000
  (Cloudflare Plans page, Aug 14, 2026). Every hostname counts until deleted, pending included.
- Daily job reads `GET /zones/{zone}/custom_hostnames/quota` and alerts at 80 % of `allocated`.
- Certificate issuance limit 15 per minute: bulk onboarding goes through a Queue.
- Super Admin `Gerai › Domain Mitra` tab lists every hostname with state, Cloudflare status, last probe and a
  `Hapus` action (TOTP + reason).
- Purge cache by hostname when a gerai's domain or mini-site content changes.

> **Implementation note (TASK-505, 2026-11-16):** `apps/worker/src/hostnames/` (`cloudflare.ts` client + local fake,
> `service.ts` lifecycle). Pro entitlement = `tenants.custom_domain_enabled` (Super Admin, TOTP + reason); switched off, a
> domain already added stays, and its owner can still check and remove it. Request
> writes `pending` rows and enqueues `gx-hostnames`; the consumer creates at Cloudflare (D1-throttled 15/min; a lost
> race deletes its duplicate) and re-reads DCV records 30 s later. Cron: poll every 10 min (`*/5` tick, minute % 10;
> a `pending` host still without a Cloudflare id 10 min after its request is queued for creation again, and a Cloudflare
> `429` on create is retried, not recorded as a refusal),
> reaper + quota at `0 19 * * *`. Probe fetch uses `redirect: manual` and a 10 s timeout. `www` of `root_primary`
> answers 301 to the root once the root is active; canonical/QR/receipt/API hosts read `primaryHost()` (custom only
> after a probe). Without a 32-hex `CF_SAAS_ZONE_ID` + token outside local, every Cloudflare call fails closed.
> Not built: purge cache by hostname (no edge cache is used for mini-site HTML yet); `.my.id`-style suffixes beyond the
> built-in list are treated as subdomains.

## 8. Tests (merge-blocking from M5)

Tenant A's session, IDs, API key, webhook secret and cookies against tenant B's host and the platform hosts — refused
on admin API, public API, `/lacak`, media, KV-backed endpoints, webhooks and cached pages. Host normalisation table
tests (case, port, trailing dot, IP literal, `X-Forwarded-Host`). DCV paths pass through. A suspended tenant returns
403 within the in-isolate cache window (≤ 30 s). An O2O test uses a domain in a second Cloudflare account (M6).
