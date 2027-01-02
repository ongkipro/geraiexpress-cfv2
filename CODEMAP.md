# Code Map — geraiexpress-cfv2

The table of contents of this repository: where each host, screen, module, table and job lives, and the rule that holds
there. Development records keep their own files (state [STATUS.md](STATUS.md), queue [TASKS.md](TASKS.md), history
[BUILD-LOG.md](BUILD-LOG.md)), indexed by [AGENTS.md](AGENTS.md); this map links them, never copies them.

- **Find before scanning:** `codemap --find <terms>` (from anywhere in the repository) ranks the entries below; open the
  named path instead of searching the tree. Screens answer to their Indonesian names. Use the words that matter
  (`refusal courier`), not a whole sentence: every extra word is matched too.
- **Rules a change reaches:** `rg -lw <symbol> | codemap --owners` prints the entry covering each file that uses the
  symbol, edited or not.
- **Keep it current:** after a task, `codemap --changed <base>` lists the entries whose paths changed (re-read their
  notes) and the changed paths no entry covers (add one). `codemap --check` fails on an unlinked member, a broken link or
  an entry without a note. A new file counts without staging; `codemap` then refreshes the counts below.
- **Entry shape:** a list item whose link text and target are the path, then a colon and what it is for and the rule that
  holds there. Only `Quick find` uses a question as link text. Link a directory when its files share one purpose; link a
  file when it is an entry point or owns a rule. Describe only what the code does today.
- **The only code map (DEC-323):** an entry names the owning path and its rule, never a hand-kept count of files, routes,
  tables or tests. The commands that print those are in [spec 07 §2.2](docs/spec/07-DEVELOPMENT-GUIDE-AND-WORKFLOW.md).

<!-- codemap:coverage
# Every path a pattern selects must be linked below. `*` is one segment, `**` any depth,
# `!pattern` excludes a path and everything under it.
*
!**/.*
!**/*.md
!**/*.test.*
!pnpm-lock.yaml
!docs/evidence
!docs/review
!docs/archive
apps/*
apps/worker/src/*
apps/worker/src/do/gerai-vault/*
apps/web-app/src/*
apps/web-app/src/routes/*
apps/web-app/src/routes/kasir/*
apps/web-app/src/routes/kiriman/*
apps/web-app/src/routes/pengaturan/*
apps/web-app/src/components/*
apps/web-app/src/print/*
apps/web-owner/src/*
apps/web-owner/src/routes/*
packages/*
packages/*/src/*
packages/db/migrations/*
scripts/*
scripts/ci/*
scripts/deploy/*
infra/partner-relay/*
-->

<!-- codemap:inventory:start (rendered by codemap; do not edit) -->

| Coverage pattern | Members |
|---|---|
| `*` | 15 |
| `apps/*` | 3 |
| `apps/worker/src/*` | 36 |
| `apps/worker/src/do/gerai-vault/*` | 32 |
| `apps/web-app/src/*` | 12 |
| `apps/web-app/src/routes/*` | 16 |
| `apps/web-app/src/routes/kasir/*` | 19 |
| `apps/web-app/src/routes/kiriman/*` | 13 |
| `apps/web-app/src/routes/pengaturan/*` | 11 |
| `apps/web-app/src/components/*` | 11 |
| `apps/web-app/src/print/*` | 3 |
| `apps/web-owner/src/*` | 8 |
| `apps/web-owner/src/routes/*` | 8 |
| `packages/*` | 5 |
| `packages/*/src/*` | 33 |
| `packages/db/migrations/*` | 2 |
| `scripts/*` | 11 |
| `scripts/ci/*` | 7 |
| `scripts/deploy/*` | 2 |
| `infra/partner-relay/*` | 6 |

<!-- codemap:inventory:end -->

## Quick find

One line per question an engineer or agent asks most, pointing at its owner.

- [Which gerai a host belongs to](apps/worker/src/host/classify.ts): the tenant security boundary (R4); hosts are read from D1, never KV.
- [What a Kasir may not see](apps/worker/src/dto/projection.ts): `projectFor` strips margin, cost, discount and the Mengantar balance on the server.
- [Which API route calls what](apps/worker/src/api/app): one file per screen group (`shift.ts`, `tickets.ts`, `shipment-actions.ts`, ...), every `/api/app` route with its auth level; [app.ts](apps/worker/src/api/app.ts) mounts them in order; Super Admin routes start at [owner.ts](apps/worker/src/api/owner.ts).
- [What happens when a resi is issued](apps/worker/src/do/gerai-vault/dispatch): journal, provider call, outcome; an unknown outcome is read back first, then at most the same request is sent again under its own idempotency key ([read-back.ts](apps/worker/src/do/gerai-vault/dispatch/read-back.ts), ADR-0004).
- [Why a courier refused an order](apps/worker/src/do/gerai-vault/dispatch/index.ts): `rejectionCopy` turns a Mengantar refusal into the Indonesian sentence the counter reads.
- [What an owner still has to do at Mengantar](apps/worker/src/onboarding/seller-status.ts): `accountStep` (password made, KYC sent) and `checkAccount` for `Periksa Akun`; the screen is [mengantar-account.tsx](apps/web-app/src/shell/mengantar-account.tsx) (DEC-383).
- [The owner settles an unknown issue by hand](apps/worker/src/do/gerai-vault/dispatch/release.ts): `releaseUnknownIssue` reads Mengantar, records the order or makes the INV cancel-only, and audits every attempt (DEC-338).
- [Paying held orders (Menunggu Saldo)](apps/worker/src/do/gerai-vault/dispatch/pay.ts): `payUnpaid` for one INV; `recoverUnpaid` pays held batches after each finance sync.
- [Tandai Lunas](apps/worker/src/do/gerai-vault/payment): `markPaid` writes the receipt; the button is in [the Kiriman list](apps/web-app/src/routes/kiriman/index/page.tsx) and [Detail Kiriman](apps/web-app/src/routes/kiriman/detail.tsx).
- [Ongkir, COD fee (who pays it) and margin math](packages/domain/src/money): integer Rupiah and bps only; every function has a worked example in its unit test.
- [How a quote is made (Cek Ongkir)](apps/worker/src/pricing/quote/service.ts): one Mengantar estimate per weight, rate-limited per gerai; the pure rules are in [engine.ts](apps/worker/src/pricing/quote/engine.ts).
- [Discount per gerai (Tarif)](apps/worker/src/pricing/rules): rules that follow the gerai's Mengantar account unless an admin set them (then they are requests), partner schedule and verifier, edited in the Super Admin `Tarif & Kurir` screen (DEC-379).
- [Resi label, struk and bukti printing](apps/web-app/src/print/print.ts): the browser side; the label layout is in [label.ts](packages/thermal-print/src/label.ts), the 58 mm roll in [roll58.ts](packages/thermal-print/src/roll58.ts).
- [Cetak Poster QR](apps/web-app/src/routes/pengaturan/mini-site/page.tsx): the `Poster QR loket` card prints the layout in [poster.ts](packages/thermal-print/src/poster.ts).
- [Shipment status names and colours](apps/web-app/src/lib/status.ts): the one Indonesian label per status; how a status is decided is in [the status rules](packages/domain/src/status).
- [Mengantar webhook signature](apps/worker/src/webhooks/verify.ts): HMAC-SHA256 of `{x-timestamp}.{raw body}`, constant-time compare, stale timestamps refused.
- [Calling Mengantar](packages/mengantar-sdk): the only client; the keyed URL is never logged.
- [Seller key rotation](apps/worker/src/do/gerai-vault/credentials/rotation.ts): regenerate, read back and heal a refused key; dispatch pauses behind the fence.
- [Adding a tenant table or column](packages/db/src/tenant.ts): append to `TENANT_MIGRATIONS`; a bump makes the release roll-forward only (DEC-254).
- [What runs on a cron or queue](apps/worker/src/index.ts): `scheduled` and `queue`; the schedule table (crons, queues, object timers) is in [ARCHITECTURE.md §2.1](ARCHITECTURE.md).
- [Which outside services are called](ARCHITECTURE.md): §2.2, with the file that makes each call.
- [Which hosts exist and who signs in there](docs/spec/06-DOMAINS-MENUS-AND-ROUTES.md): §1, with menus and public pages; local and staging host names are in [spec 07 §2 and §7](docs/spec/07-DEVELOPMENT-GUIDE-AND-WORKFLOW.md).
- [Which command to run](docs/spec/07-DEVELOPMENT-GUIDE-AND-WORKFLOW.md): §2.1 everyday commands, §2.2 commands that print routes, tables and tests, §2.3 the `/dev/*` test endpoints and their guards.
- [What the demo account or a gerai under review may do](docs/spec/05-IAM-SECURITY-AND-PRIVACY.md): `DEMO_READ_ONLY` and `NO_MEMBERSHIP`; enforced by `guard` in [app.ts](apps/worker/src/api/app.ts).
- [Text of the /panduan guide](apps/worker/src/brand/panduan.ts): `GUIDES`, the index `/panduan` and one page per guide `/panduan/<id>` (DEC-384); its pictures come from [scripts/panduan](scripts/panduan).
- [Pictures and steps of the public pages](apps/worker/src/brand/stage.ts): `flow`, `tabs`, `marks`; moved by [tokoh.js](apps/web-app/public/tokoh.js) (poses of the three shopkeepers, one gesture each of the other people in its `GESTURE` table); drawings and icons come in through [scripts/brand](scripts/brand).
- [Hero (first screen) of geraiexpress.com](apps/worker/src/brand/street.ts): `renderHero`; page copy is in [pages.ts](apps/worker/src/brand/pages.ts).
- [Public status (`/status`), version and list of changes (`/pembaruan`)](apps/worker/src/brand/status.ts): `serviceStatus` reads the call counters and alerts; a release people notice adds a line to `UPDATES` (DEC-380).
- [Sitemap, robots.txt and brand static files](apps/worker/src/brand/index.ts): served by `handleBrand` with the page CSP; only production may be indexed. The mini-site serves its own from [minisite](apps/worker/src/minisite/index.ts).
- [Cek Ongkir of the brand site (`/cek-ongkir`)](apps/worker/src/brand/ongkir.ts): page, form and script; prices from [public-rates.ts](apps/worker/src/pricing/public-rates.ts) (`publicRates`, KV cache, limits), rows by [rate-row.ts](apps/worker/src/pricing/quote/rate-row.ts), area search of the public hosts in [area-route.ts](apps/worker/src/couriers/area-route.ts) (DEC-409).
- [Gerai Terdekat (`geraimitra.com`, `/gerai-terdekat` 301; the plain list `/mitra` is in `brand/pages.ts`): which gerai show, Indonesia map, and SSR page](apps/worker/src/directory): `syncDirectory`, `listedGerai` (`index.ts`), Natural Earth SVG map + projection + clustering (`map.ts`), and `handleDirectory` (`page.ts`) (DEC-404, TASK-911).
- [Titles, meta description, og image, JSON-LD and site menus](apps/worker/src/brand/seo.ts): `BRAND_PAGES` holds one row per public page.
- [Yellow marker (stabilo) behind a key figure](apps/web-app/src/styles/theme.css): `gx-stabilo` in both apps (DEC-365); the public pages use `.mk` in [styles.ts](apps/worker/src/brand/styles.ts) (DEC-366).
- [Pickup hour and booked slot](apps/worker/src/do/gerai-vault/pickup/slot.ts): `choosePickupSlot`; the owner sets `Jam jemput utama` in [Ekspedisi Aktif](apps/web-app/src/routes/pengaturan/ekspedisi), the same-day cut-off is in [domain/pickup](packages/domain/src/pickup).
- [Weight limits per courier](apps/worker/src/pricing/quote/engine.ts): `max_weight_gram` blocks a service, `advisory_max_weight_gram` only warns; both are data in D1 `courier_service_catalog`.
- [Login code by email (Masuk dengan Kode Email)](apps/worker/src/auth/login-code.ts): 8 digits, every answer the same for an unknown address; the screen is [masuk/kode](apps/web-app/src/routes/masuk/kode/page.tsx).
- [Tenant restore of a real gerai](apps/worker/src/ops/tenant-restore.ts): hold, restore, repair or undo, release; refused unless `TENANT_RESTORE` is `on` (`off` in production); steps in [the runbook](docs/runbooks/backups-and-restore.md).
- [Cancel a shipment (Batalkan)](apps/worker/src/do/gerai-vault/index.ts): `cancelShipment`; an unknown outcome is read back. The form is [cancel.tsx](apps/web-app/src/routes/kiriman/detail/cancel.tsx).
- [Suspend or reactivate a tenant](apps/worker/src/admin/gerai/routes.ts): bumps `routing_version`; the gerai's hosts answer 403 within 30 s.
- [Deploying staging or production](scripts/deploy/deploy.mjs): refuses a dirty tree, another branch, red CI or a schema downgrade; production needs the owner's approval.

## System and development

- [AGENTS.md](AGENTS.md): rules and invariants every change must respect, and the authority order when files disagree.
- [docs/WORKFLOW.md](docs/WORKFLOW.md): how to start, verify, review, publish and release a task, and the known traps.
- [ARCHITECTURE.md](ARCHITECTURE.md): how the parts connect and where the trust boundaries are; read it before changing a boundary.
- [PRD.md](PRD.md): product requirements; [DECISIONS.md](DECISIONS.md) and [docs/adr](docs/adr) record why (`DEC-…`, `ADR-…`).
- [OBSERVABILITY.md](OBSERVABILITY.md): signals, alert keys and the probe list that `pnpm probes` parses.
- [docs](docs): specs (`spec/`), screen and print contracts (`visual/`), runbooks, research; `evidence/`, `review/` and `archive/` are immutable records, not maps.
- [docs/runbooks/production-zones.md](docs/runbooks/production-zones.md): owner-run steps for zones, routes, Cloudflare for SaaS, account resources, secrets, the Partner webhook and the external prober.
- [docs/runbooks/partner-relay-production.md](docs/runbooks/partner-relay-production.md): steps for the relay host (how it is built, updated and rolled back) and the Mengantar allowlist.
- [docs/runbooks/email-deliverability.md](docs/runbooks/email-deliverability.md): owner-run gate for SPF, DKIM, DMARC and received headers.
- [docs/runbooks/backups-and-restore.md](docs/runbooks/backups-and-restore.md): backup layers, the restore drill and the restore of a real gerai.
- [docs/DIAGRAMS.md](docs/DIAGRAMS.md): context, ERD, sequence and state diagrams.

## Entry points

- [apps/worker/src/index.ts](apps/worker/src/index.ts): Worker entry. `fetch` classifies the host and routes path families owned by one context (others are a neutral 404, ADR-0002); `scheduled` and `queue` fan out the jobs.
- [apps/worker/src/api](apps/worker/src/api): `/api/app` (`app.ts`), `/api/owner` (`owner.ts`: console sign-in, TOTP, admins and own account; the other console routes are in `admin/` and `pricing/rules/routes.ts`) and `registry.ts`. Every route is registered with an auth level and a projection; unsafe methods are same-origin only.
- [apps/worker/src/api-v1](apps/worker/src/api-v1): Partner OpenAPI `/api/v1`: one route table drives Zod validation, scopes, handlers and `openapi.json`; `keys.ts` holds the scope list and the Bearer `gx_live_…` key check (cookies ignored, key stored only as a hash).
- [apps/worker/src/mcp](apps/worker/src/mcp): MCP servers: `outlet.ts` on `app.` `/mcp` (adapters over `/api/v1`, same scopes, cap and projection), `public.ts` on the mini-site host, `protocol.ts` for the JSON-RPC transport.
- [apps/web-app/src/router.tsx](apps/web-app/src/router.tsx): `app.` route tree with code splitting and hover preloading; owner-only pages are wrapped here.
- [apps/web-owner/src/router.tsx](apps/web-owner/src/router.tsx): `owner.` route tree; each console page is its own chunk (TASK-747).

## Worker — `apps/worker`

- [apps](apps): the deployables built into one Worker: `worker` (all hosts), `web-app` (`app.` SPA), `web-owner` (`owner.` SPA).
- [apps/worker](apps/worker): Worker package: `src/`, `test/` (own Vitest config for `workerd` pools); the generated `worker-configuration.d.ts` (binding types) is ignored by Git.
- [apps/worker/src](apps/worker/src): the one Cloudflare Worker (Hono): host classifier, SPA serving, session APIs, Partner API, MCP, webhook ingest, brand and mini-site SSR, crons, queues, two Durable Objects.
- [apps/worker/src/env-secrets.d.ts](apps/worker/src/env-secrets.d.ts): optional secrets kept out of `secrets.required`, so local dev and CI run in mock mode.
- [apps/worker/src/env.d.ts](apps/worker/src/env.d.ts): typing of `.sql` imports only; binding types are generated by `pnpm cf-typegen`.

### Hosts, sign-in and security

- [apps/worker/src/host](apps/worker/src/host): host → context and tenant. `classify.ts`: normalised Host → ineligible hosts refused → DCV pass-through (GET/HEAD, tenant candidates only) → exact platform match → authoritative D1 lookup in `lookup.ts` (≤ 30 s in-isolate cache); never KV.
- [apps/worker/src/hostnames](apps/worker/src/hostnames): custom domains (`Domain Sendiri`): request, DNS and certificate check, activation probe, removal. D1 `tenant_hostnames` is the source; Cloudflare for SaaS is driven only from here through Queue `gx-hostnames` (≤ 15 issuances/min) and a 10-min poll.
- [apps/worker/src/auth](apps/worker/src/auth): sign-up, password login, password reset, Kasir invitations (`flows.ts`), sign-in by emailed code (`login-code.ts`), sessions and known devices (`session.ts`), host-only `__Host-` session cookie (`cookies.ts`), CSRF, password hashing, Turnstile; never logs an address, code or token.
- [apps/worker/src/auth/throttle.ts](apps/worker/src/auth/throttle.ts): login and code rate limits: fixed-window counters and lockouts in D1, never KV.
- [apps/worker/src/auth/account](apps/worker/src/auth/account): `Akun Saya`: profile, password change, email change by OTP, session list and revoke.
- [apps/worker/src/auth/totp](apps/worker/src/auth/totp), [apps/worker/src/auth/recovery](apps/worker/src/auth/recovery): Super Admin second factor: authenticator codes with a replay guard, and single-use recovery codes stored only as peppered hashes (DEC-246).
- [apps/worker/src/dto](apps/worker/src/dto): role projection: every money-bearing response passes `projectFor(role, value)`; hiding with CSS is not enough.
- [apps/worker/src/crypto](apps/worker/src/crypto): Web Crypto only: AES-256-GCM AEAD, constant-time compare, hashing.
- [apps/worker/src/http](apps/worker/src/http): JSON envelope (user-safe Indonesian `message`), HSTS, neutral status pages, client IP and origin helpers.
- [apps/worker/src/assets](apps/worker/src/assets): serves each SPA from ASSETS strictly by verified host (`/app/*` vs `/owner/*`); source maps refused (DEC-210).

### Shipping features

- [apps/worker/src/pricing](apps/worker/src/pricing): tariffs: `quote/` (rates for the counter, API and mini-site), `rules/` (discount rules, routes, request list, verifier) and `base-discounts.ts` (daily monitor of Mengantar's public discount, reference only, DEC-268).
- [apps/worker/src/pricing/quote/engine.ts](apps/worker/src/pricing/quote/engine.ts), [apps/worker/src/pricing/quote/service.ts](apps/worker/src/pricing/quote/service.ts): quote: one Non-COD `courier=all` estimate per weight, COD passes per service, cargo isolation, Lion Minipack at the counter only (DEC-273), and what counts as a flat rate (`isFlatRate`, DEC-379).
- [apps/worker/src/couriers](apps/worker/src/couriers): `areas.ts`: address and area search (kecamatan, postal code); `kecamatan-spelling.ts`: kecamatan Mengantar writes differently; `area-store.ts`: our own copy of Mengantar's areas in D1 and the cron that fills it (DEC-412), with a KV cache (public, non-tenant data only; 7-day TTL) for what it does not know; `catalog.ts`: the courier catalog and outlet preferences (`Ekspedisi Aktif`).
- [apps/worker/src/bulk](apps/worker/src/bulk): `Paket Massal`: parse and validate rows, area match and quote through Queue `gx-bulk` (never on the request path), serialized dispatch in the tenant object.
- [apps/worker/src/labels](apps/worker/src/labels): `LabelData` from an issued shipment's immutable snapshots (masking already resolved).
- [apps/worker/src/webhooks](apps/worker/src/webhooks): `hooks.` ingest: `ingest.ts` (token hash → D1 route → tenant object verifies and stores the raw body in one transaction → Queue), `partner.ts` (one URL for Partner sellers, DEC-271), `settings.ts` (the backend of `Pengaturan › Mengantar`), `verify.ts` (signature).
- [apps/worker/src/mengantar](apps/worker/src/mengantar): client factory (env + Super Admin D1 overrides): `mock` locally, sandbox on staging, Partner via relay on production; `mock.ts` is the in-process fake.
- [apps/worker/src/onboarding](apps/worker/src/onboarding): `/daftar` → Mengantar seller provisioning through the Partner API (`service.ts`, also slug rules), seller KYC and verification status read daily and on `Periksa Akun` (`seller-status.ts`), API-key change by emailed code (`key-change.ts`, DEC-203/264/268/269/271).
- [apps/worker/src/analytics](apps/worker/src/analytics): Beranda figures and the `Perlu dikerjakan` counts (`actionsOf`): SQL over the tenant's own tables with WIB bounds; `Estimasi Laba` and `Laba Kas` are never summed.
- [apps/worker/src/status](apps/worker/src/status): `Status Operasional` verdict (setup vs problem) and the first-shipment steps, pure over gathered inputs, no PII.
- [apps/worker/src/notifications](apps/worker/src/notifications): in-app notifications stored in the tenant object; links must be same-origin app paths.
- [apps/worker/src/media](apps/worker/src/media): R2 keys `t/<tenant_id>/<purpose>/<uuid>`; reads through short-lived HMAC URLs bound to tenant, key and expiry; `logo.ts` answers a gerai's public logo or its drawn mark (`logo-marks.ts`, generated).
- [apps/worker/src/email](apps/worker/src/email): transactional email: outbox with leased claims, `mailer.ts` as the only caller of `env.EMAIL.send`; logs only `to_email_hash`.
- [apps/worker/src/email/templates.ts](apps/worker/src/email/templates.ts): Indonesian subject, text and HTML of every email: sign-up, login, email-change and Mengantar-key codes, password reset, Kasir invitation, gerai application (applicant and admin), security alert. To change an email: words in its `case`, footer and header in `layout()`, which person in `PERSON`; the pictures come from [email-tokoh.mjs](scripts/brand/email-tokoh.mjs) into `apps/web-app/public/email/`.
- [apps/worker/src/lib](apps/worker/src/lib): `geocode.ts`: geocoding proxy that strips phones, RT/RW and house numbers before forwarding or caching; `sandbox.ts` names the environments that are sandbox (`sandboxEnv` for the sandbox tools, `providerEnv` for the Mengantar environment, `envName` for the label of the console; any other value is production).

### Public sites

- [apps/worker/src/minisite](apps/worker/src/minisite): `<slug>.geraimitra.com` SSR (`Situs Gerai` in the workspace): Cek Ongkir (publish prices), the `Kirim dari Rumah` form with a 48 h QR pre-booking, masked public tracking (`/lacak`), its own `robots.txt`, `sitemap.xml` and favicon; `html.ts` holds the page shell and CSS.
- [apps/worker/src/monitoring](apps/worker/src/monitoring): failed buttons and pages of the gerai workspace (`action-failures.ts`, DEC-411): what counts, the daily D1 counter, the list for `Pengawasan`, the 30-day prune.
- [apps/worker/src/brand](apps/worker/src/brand): `geraiexpress.com` multi-page SEO SSR with zero cookies; one file per concern below, plus `shops-pages.ts` (`/jenis-usaha`, `/tentang-kami`, complaints), `icons.ts` (generated) and `wordmark.ts` (drawn logo text). Pages stay readable without JavaScript; inline scripts are allowed by hash and `/tokoh.js` is the only script file (DEC-342); no 3D engine (DEC-328).
- [apps/worker/src/brand/index.ts](apps/worker/src/brand/index.ts): routes of the brand host: page renderers, static asset allowlist, `robots.txt`, `sitemap.xml`, CSP, `www.` redirect.
- [apps/worker/src/brand/pages.ts](apps/worker/src/brand/pages.ts): page copy and page scripts: home page, fitur, ekspedisi, cara kerja, biaya, `/simulasi-kasir`, FAQ (`/tanya-jawab`), `/status`, contact, terms (`/ketentuan`), privacy policy (`/privasi`).
- [apps/worker/src/brand/seo.ts](apps/worker/src/brand/seo.ts): `BRAND_PAGES` metadata, Open Graph and canonical tags, JSON-LD, breadcrumbs, header and mobile menu, the public contact (`contactOf`), and the footer, which prints only the legal fields that are filled (DEC-218).
- [apps/worker/src/brand/street.ts](apps/worker/src/brand/street.ts): home hero: the gerai from morning to night with the visitor's shop name on its sign, and the street of small shops (`SHOPS`, `shopArt`), with their CSS and script.
- [apps/worker/src/brand/styles.ts](apps/worker/src/brand/styles.ts): CSS of the public pages: design tokens, layout and the marker stroke (`.mk`).

### Super Admin, jobs and operations

- [apps/worker/src/admin](apps/worker/src/admin): Super Admin console APIs, one folder per menu: `overview`, `gerai` (directory, applications, approve or reject, suspend), `monitor` (cross-tenant read with PII audit, `Kondisi per Gerai`), `audit`, `mengantar` (Partner config), `legal`; never touches a gerai's shipments (DEC-209).
- [apps/worker/src/admin/audit](apps/worker/src/admin/audit): `Sistem & Audit`: audit log viewer (`detail.ts` allowlists what a row may show), relay and backup health, alerts and email of the last 7 days, signals that recovered (`resolved.ts`, KV, from the cron), releasing a bounced address, Mengantar API outcomes, seller key rotation.
- [apps/worker/src/cron](apps/worker/src/cron): bodies of the scheduled jobs; when they run is decided in `index.ts`.
- [apps/worker/src/cron/backup](apps/worker/src/cron/backup): daily tenant-object export to R2 (from 02:00 WIB, bounded runs on the five-minute cron) and the restore drill into an empty object.
- [apps/worker/src/cron/finance](apps/worker/src/cron/finance): finance sync fan-out and queue consumer; the `/invoices` read itself is `financeRun` in the vault.
- [apps/worker/src/cron/prune](apps/worker/src/cron/prune): daily D1 cleanup of expired sign-in rows, finished emails, old invitations and unused devices (periods in spec 05 §2); audit logs stay.
- [apps/worker/src/cron/media-backup](apps/worker/src/cron/media-backup): daily create-only copy of media and exports to the second bucket `MEDIA_BACKUP`; the Worker never deletes from it.
- [apps/worker/src/telemetry](apps/worker/src/telemetry): operator checks and owner alerts to `ALERT_WEBHOOK_URL` (one per key per 30 min, D1 `alert_state`).
- [apps/worker/src/ops](apps/worker/src/ops): `/internal/ops/*` on `owner.` with `OPS_TOKEN`: alert drill, backup export and restore drill, restore of a real gerai (`tenant-restore.ts`), first-admin bootstrap, DO migrate, demo seed. Local only: `/internal/dev/last-mail`, and `/internal/dev/preview` (also on `app.`).
- [apps/worker/src/demo](apps/worker/src/demo): read-only demo account: its own vault, simulated rates, zero live keys, POST allow-list; its sample tickets (`tickets.ts`). Filled by `ops/seed-demo.ts`, again three times a day from the hourly cron.
- [apps/worker/src/do](apps/worker/src/do): Durable Objects: `gerai-vault` (tenant data, ADR-0006) and `partner-quota` (global Partner API quota: 60/min, 1,000 registrations/day WIB).

### `GeraiVaultDO` — `apps/worker/src/do/gerai-vault`

- [apps/worker/src/do/gerai-vault/index.ts](apps/worker/src/do/gerai-vault/index.ts): the RPC surface: each method checks the tenant and calls a body in a feature folder. It owns the in-memory fences (`dispatching`, turns, single-flight runs), the restore hold, the balance reads, status polling and the alarm timers. Bodies (`actions.ts` and the files named below) may await and reach the object through `core/host.ts`; the other helpers are mostly synchronous SQL run inside `transactionSync`. `credentials/rotation.ts` runs in the Worker.
- [apps/worker/src/do/gerai-vault/types.ts](apps/worker/src/do/gerai-vault/types.ts): what the RPC methods take and return.
- [apps/worker/src/do/gerai-vault/stub.ts](apps/worker/src/do/gerai-vault/stub.ts): the only way to address a tenant object; `tenantId` comes from a verified host or session, never a request body.
- [apps/worker/src/do/gerai-vault/core](apps/worker/src/do/gerai-vault/core): explicit `migrate(target)` (never in the constructor), `schema_version` row, one transaction per step; outbox to D1 `shipment_index`, `recipient_risk_index` and `tenant_daily_stats`; `refusals.ts` tells a refused key or account from a refused parcel; `host.ts` is what the `actions.ts` files may reach on the object.
- [apps/worker/src/do/gerai-vault/connection.ts](apps/worker/src/do/gerai-vault/connection.ts): seller key and webhook secret stored AES-256-GCM-encrypted; plaintext leaves only to the server-side SDK call.
- [apps/worker/src/do/gerai-vault/credentials](apps/worker/src/do/gerai-vault/credentials): seller key rotation fence (ADR-0004 §5): no dispatch while the key is regenerated; read-back and self-heal of a key Mengantar refuses; every state change is an RPC into the object. `actions.ts`: the RPC bodies.
- [apps/worker/src/do/gerai-vault/dispatch](apps/worker/src/do/gerai-vault/dispatch): checkout and dispatch: write-ahead journal, provider call between two transactions, unknown outcome read back, then the same body resent under the same key; a new key only after that is refused or the key has expired (`read-back.ts`, ADR-0004). `cause.ts`: why an INV has no resi, one rule for every screen. Also the courier refusal copy (`rejectionCopy`) and the lookup for a duplicate parcel, entered twice in 24 hours (`recentInvs`, `recentInvsOfBatch`). `checkout.ts`: quote, parties, Detail Kiriman; `actions.ts`: issue and read-back; `pickup.ts`: pickup address and slot; `pay.ts`: pay-unpaid and `recoverUnpaid`; `cancel.ts`: `cancelShipment`; `release.ts`: the owner settles an unknown issue (`releaseUnknownIssue`, `cancelOnly` is its lock).
- [apps/worker/src/do/gerai-vault/payment](apps/worker/src/do/gerai-vault/payment): counter payment record (`markPaid`, `voidPayment`): every money event appends `counter_receipts` in the shipment's transaction; the outlet holds the money.
- [apps/worker/src/do/gerai-vault/slug](apps/worker/src/do/gerai-vault/slug): CSPRNG `INV` slug, uniqueness by the object's PRIMARY KEY, regenerate on conflict.
- [apps/worker/src/do/gerai-vault/api-spend](apps/worker/src/do/gerai-vault/api-spend): per-API-key daily Rupiah cap, written and released in the same transaction as the spend or non-issue.
- [apps/worker/src/do/gerai-vault/bulk](apps/worker/src/do/gerai-vault/bulk): `Paket Massal` rows: pending → needs_fix | ready → created (one INV each) | removed; `repeatedRows` flags one recipient twice in a batch. `actions.ts`: the RPC bodies.
- [apps/worker/src/do/gerai-vault/status](apps/worker/src/do/gerai-vault/status): observation, history row, projection and outbox row commit together (spec 01 §3); also the stuck sweep (`flagStuck`) and the named timers.
- [apps/worker/src/do/gerai-vault/listing](apps/worker/src/do/gerai-vault/listing): `Kiriman` list: tab counts, search by INV/AWB/name/phone, WIB period; numbered pages for the screen, keyset cursor for the owner CSV export and API v1.
- [apps/worker/src/do/gerai-vault/pickup](apps/worker/src/do/gerai-vault/pickup): `Surat Jalan` manifest: one open batch per courier; the scan guard refuses a wrong courier, cancelled, AWB-less or already handed-over INV. `slot.ts`: the pickup slot an issue books; `actions.ts`: the RPC bodies.
- [apps/worker/src/do/gerai-vault/returns](apps/worker/src/do/gerai-vault/returns): `Meja Retur`: intake, audited sender reveal, one-time 4-digit `Kode Ambil`, handback. `actions.ts`: the RPC bodies.
- [apps/worker/src/do/gerai-vault/tickets](apps/worker/src/do/gerai-vault/tickets): Mengantar ticket mirror (headers only, DEC-275): sync at most every 5 min per gerai (read, `POST /tickets/sync`, 30-min `ticket_sync` timer while a ticket is open), create by INV (courier and resi from the INV), a reply is never resent blindly. `actions.ts`: the walk and every ticket call.
- [apps/worker/src/do/gerai-vault/exceptions](apps/worker/src/do/gerai-vault/exceptions): `Kendala & Klaim`: six sub-filters (incl. `perlu_tindakan`), per-courier claim countdowns, claim packets, claim-expiry sweep. `actions.ts`: the RPC bodies.
- [apps/worker/src/do/gerai-vault/finance](apps/worker/src/do/gerai-vault/finance): Book 2 (`Keuangan`), the Mengantar mirror: `/invoices` mutations upserted with PII stripped, reconciled to INVs, `Selisih` findings; `reserve.ts` computes `Saldo Aman` (safe balance), `view.ts` the summary, `lists.ts` `Mutasi Mengantar`, `Laba per Kiriman` and their CSV, `activity.ts` `Aktivitas Anggota`; `sync.ts` runs one sync; never mixed with the counter book.
- [apps/worker/src/do/gerai-vault/finance/debits.ts](apps/worker/src/do/gerai-vault/finance/debits.ts): what Mengantar took per INV beside its shipping (return shipping, `penyesuaian`) and how one invoice is split over INVs.
- [apps/worker/src/do/gerai-vault/shift](apps/worker/src/do/gerai-vault/shift): cash drawer shifts (open, live totals, close with a cash variance) and sender COD payout; money counts in the shift where its receipt was written. `actions.ts`: the RPC bodies.
- [apps/worker/src/do/gerai-vault/contacts](apps/worker/src/do/gerai-vault/contacts): sender and recipient contacts, with validation shared by every entry point. `actions.ts`: the RPC bodies; `score.ts`: the Mengantar receiver score, cached 24 h; `erase.ts`: `Hapus Data Pribadi`, erase the personal data of an archived contact for good.
- [apps/worker/src/do/gerai-vault/masking](apps/worker/src/do/gerai-vault/masking): masking settings; platform kill-switch and daily quota come from D1 and are consumed in the same transaction.
- [apps/worker/src/do/gerai-vault/notifications](apps/worker/src/do/gerai-vault/notifications): the workspace bell: add, list and mark read.
- [apps/worker/src/do/gerai-vault/health](apps/worker/src/do/gerai-vault/health): counts for the status page and the operator checks, `Kesiapan kirim` and the refused orders of the last 14 days for Detail Gerai (redacted, no receiver name).
- [apps/worker/src/do/gerai-vault/printing](apps/worker/src/do/gerai-vault/printing): label data, the print record and the list of printable INVs.
- [apps/worker/src/do/gerai-vault/rates](apps/worker/src/do/gerai-vault/rates): live Mengantar estimates for one gerai, the discount probe (own area, hub, a route without flat rates, 10 kg; says when a service is not offered at the pickup point) and the no-pickup rule (`Pickup tidak tercover`).
- [apps/worker/src/do/gerai-vault/webhook](apps/worker/src/do/gerai-vault/webhook): webhook setup, both ingests (the gerai's own URL and the shared partner URL), the `webhook_inbox` and its sweep.
- [apps/worker/src/do/gerai-vault/minisite](apps/worker/src/do/gerai-vault/minisite): mini-site data projected inside the object: public tracking carries initials and district + city; the full recipient name only for a delivered INV after the 4-digit phone gate (5 wrong → 15 min lock).
- [apps/worker/src/do/gerai-vault/situs](apps/worker/src/do/gerai-vault/situs): Situs Gerai content of the owner, its photos, and the booking rules of `Kirim dari Rumah` against spam (spec 05 §2.2).
- [apps/worker/src/do/gerai-vault/customer-display](apps/worker/src/do/gerai-vault/customer-display): Layar Pelanggan pairings: only SHA-256(token) stored, one live pairing per member, dies with its shift.
- [apps/worker/src/do/gerai-vault/settings](apps/worker/src/do/gerai-vault/settings): settings forms with Indonesian field errors; NPWP encrypted.
- [apps/worker/src/do/gerai-vault/backup](apps/worker/src/do/gerai-vault/backup): daily logical export to R2 (kept 35 days, `stream.ts` writes it in pieces) on top of DO point-in-time recovery; restore only into an empty object. `actions.ts`: export, read-back and drill.
- [apps/worker/src/do/gerai-vault/restore](apps/worker/src/do/gerai-vault/restore): point-in-time restore of a real gerai: `state.ts` is the D1 row that keeps it on hold, `merge.ts` puts back what already happened outside after the restore point, `actions.ts` holds the steps.

## Workspace SPA — `apps/web-app` (`app.`)

- [apps/web-app](apps/web-app): Vite + React 19 SPA; `public/` holds courier logos, the og image, `/panduan` screenshots and the SVG people, things and shops (`tokoh/`, `benda/`, `toko/`), which the brand site also serves.
- [apps/web-app/src](apps/web-app/src): source root; Bahasa Indonesia copy only, desk-scale contract (DEC-239).
- [apps/web-app/src/main.tsx](apps/web-app/src/main.tsx), [apps/web-app/src/app.tsx](apps/web-app/src/app.tsx): boot: no English browser validation bubble reaches an operator (DEC-247); query client and router.
- [apps/web-app/src/index.css](apps/web-app/src/index.css), [apps/web-app/src/styles](apps/web-app/src/styles): Tailwind entry and `theme.css` (light-only palette, DEC-222; colour by meaning, status tones and the `gx-stabilo` marker, DEC-365), shared with the owner SPA.
- [apps/web-app/src/shell](apps/web-app/src/shell): `app-shell.tsx` (sidebar menus, breadcrumb, command palette entries), `mengantar-account.tsx` (`Aktifkan akun Mengantar`), notification bell and `?` keyboard shortcuts, page states, `workspace.ts` (session already projected by role, `Ukuran Teks` font size). Six menu keys, eight entries (DEC-241/DEC-275).
- [apps/web-app/src/hooks](apps/web-app/src/hooks): mobile and tablet breakpoints, visual viewport for the on-screen keyboard, today's WIB day for a page left open past midnight, and the scroll keys of the page inside the still frame.

### Helpers — `src/lib`

- [apps/web-app/src/lib](apps/web-app/src/lib): same-origin `/api/app` client (`api.ts`, Indonesian server messages), input sanitisers, POS config, Turnstile, photo resizing before upload (`prepare-image.ts`), stale-chunk recovery; `link-token.ts` and `arriving-name.ts` take an emailed token and the gerai name of `/daftar?nama=` out of the address before the router starts; `signed-in-home.ts` sends a signed-in operator from `/masuk` and `/masuk/kode` to the workspace.
- [apps/web-app/src/lib/status.ts](apps/web-app/src/lib/status.ts): one Indonesian label and colour per shipment status, dispatch state and event; never show a raw identifier.
- [apps/web-app/src/lib/share-proof.ts](apps/web-app/src/lib/share-proof.ts): `Kirim Bukti via WA`: the WhatsApp proof message (`shareProofUrl`); a masked INV never carries the true sender's number.
- [apps/web-app/src/lib/xlsx-reader.ts](apps/web-app/src/lib/xlsx-reader.ts): `.xlsx` upload for Paket Massal: the first Excel sheet becomes CSV in the browser, no dependency (DEC-251).

### Printing — `src/print`

- [apps/web-app/src/brand](apps/web-app/src/brand): `/cetak.js` for the public `/simulasi-kasir`: the real label and 58 mm renderer, built by `vite.brand.config.ts` (DEC-377).
- [apps/web-app/src/print](apps/web-app/src/print): print client (DEC-224); what is printed is decided by the server.
- [apps/web-app/src/print/print.ts](apps/web-app/src/print/print.ts): exact-size PDF in the browser print dialog, ESC/POS over Web Bluetooth for 58 mm when available, `printSvgHtml` for posters.
- [apps/web-app/src/print/drawer.tsx](apps/web-app/src/print/drawer.tsx): print drawer: paper format, live preview, and `Cetak Ulang` of a label, which needs a reason (alasan).
- [apps/web-app/src/print/proof.tsx](apps/web-app/src/print/proof.tsx): `Cetak Ulang Bukti`: the sender's stub or receipt alone after a later payment.

### Shared components — `src/components`

- [apps/web-app/src/components](apps/web-app/src/components): shared components of both SPAs.
- [apps/web-app/src/components/admin](apps/web-app/src/components/admin): shared admin kit (DEC-236) used by both SPAs: `page.tsx` (PageHeader, SectionCard, MetricCard, TabStrip, StatusBadge, loading, error and empty states), DataTable, pagination, bar chart, courier logos and filter, two-press confirm button, inline reason form, history event icons, the drawn people.
- [apps/web-app/src/components/admin/shell.tsx](apps/web-app/src/components/admin/shell.tsx): frame of both consoles: sidebar, topbar, account menu with `Ukuran Teks` (font size), and the command palette (⌘K / Ctrl K shortcut).
- [apps/web-app/src/components/label-room-note.tsx](apps/web-app/src/components/label-room-note.tsx): letters left for name and address on the printed label, with the message when too long (limits in `packages/domain/src/contacts`, DEC-414).
- [apps/web-app/src/components/ui](apps/web-app/src/components/ui): shadcn primitives (Base UI); re-adding one overwrites local edits, so back it up first.
- [apps/web-app/src/components/auth](apps/web-app/src/components/auth): auth card, text field and the drawn counter scene (`auth-art.tsx`) of the sign-in, registration, reset and invitation screens.
- [apps/web-app/src/components/brand-wordmark.tsx](apps/web-app/src/components/brand-wordmark.tsx): the GeraiExpress wordmark as inline SVG for both apps, drawn from `packages/domain/src/brand` (DEC-336).
- [apps/web-app/src/components/masking](apps/web-app/src/components/masking): masking preset chooser for the counter.
- [apps/web-app/src/components/balance-advice.tsx](apps/web-app/src/components/balance-advice.tsx): advisory note about the Mengantar balance before an issue; it never blocks a button.
- [apps/web-app/src/components/period-filter](apps/web-app/src/components/period-filter): `PeriodFilter` (WIB calendar days, DEC-221) and the shared inline date `Calendar` (`inline-calendar.tsx`), used instead of a platform date input.
- [apps/web-app/src/components/area-picker.tsx](apps/web-app/src/components/area-picker.tsx): the one area input: Kecamatan, then Kelurahan, the postal code follows (DEC-369), from Mengantar; the value is set only by choosing a result row.
- [apps/web-app/src/components/location-pin-picker.tsx](apps/web-app/src/components/location-pin-picker.tsx): zero-dependency slippy-map center-pin picker (`Lokasi Saya`).
- [apps/web-app/src/components/weight-input.tsx](apps/web-app/src/components/weight-input.tsx): integer grams, default 1000, gram/kg toggle with unit-mistake guards (DEC-215).

### Screens — `src/routes`

- [apps/web-app/src/routes](apps/web-app/src/routes): one folder per URL family; the paths are in [router.tsx](apps/web-app/src/router.tsx), the page inventory in [visual 07 §3](docs/visual/07-APP-SHELL-NAVIGATION-AND-PAGE-INVENTORY.md).
- [apps/web-app/src/routes/index](apps/web-app/src/routes/index): Beranda: period filter, `Perlu dikerjakan` queues, first-shipment steps, figures (owner); `insights.tsx` = everything below the figures, shared with `Dashboard Gerai`; Kasir view without money.
- [apps/web-app/src/routes/keuangan](apps/web-app/src/routes/keuangan): `Keuangan`, both books: balance and Saldo Aman, Mutasi Mengantar, Laba per Kiriman, Aktivitas Anggota, Cadangan Retur, Selisih; owner only (the API refuses Kasir).
- [apps/web-app/src/routes/kontak](apps/web-app/src/routes/kontak): Kontak: Data Pengirim and Data Penerima with per-contact shipment history, COD risk, archive and restore, and `Hapus Data Pribadi` (owner only).
- [apps/web-app/src/routes/tiket](apps/web-app/src/routes/tiket): `Tiket` workstation (visual 06 §5): tab counts as the summary, split pane ≥ 1024, conversation route on phones, reply composer with attachments, `Buat Tiket` sheet; no browser polling.
- [apps/web-app/src/routes/status](apps/web-app/src/routes/status): `Status Operasional` (owner only).
- [apps/web-app/src/routes/notifikasi](apps/web-app/src/routes/notifikasi): notifications grouped by WIB day.
- [apps/web-app/src/routes/akun](apps/web-app/src/routes/akun): `Akun Saya`: profile, password (kata sandi), email change by OTP, sessions.
- [apps/web-app/src/routes/bantuan](apps/web-app/src/routes/bantuan): `Bantuan & Panduan`: searchable counter guides that link to the brand site's `/panduan`.
- [apps/web-app/src/routes/daftar](apps/web-app/src/routes/daftar): registration wizard: Gerai → Titik Jemput (kecamatan → kelurahan) → Akun (email + OTP; skipped when signed in), then `/daftar/status`.
- [apps/web-app/src/routes/masuk](apps/web-app/src/routes/masuk), [apps/web-app/src/routes/lupa-sandi](apps/web-app/src/routes/lupa-sandi), [apps/web-app/src/routes/atur-sandi](apps/web-app/src/routes/atur-sandi), [apps/web-app/src/routes/undangan](apps/web-app/src/routes/undangan): sign-in by password or by emailed code (`masuk/kode`), password reset request and set, invitation acceptance.

### Kasir screens (`Buat Kiriman`, `Cek Ongkir & Resi`)

- [apps/web-app/src/routes/kasir](apps/web-app/src/routes/kasir): the counter; every screen a Kasir works in before a resi exists.
- [apps/web-app/src/routes/kasir/index.tsx](apps/web-app/src/routes/kasir/index.tsx): `Kiriman Satuan`: sender, recipient, package, courier, then payment, print and WhatsApp proof on one screen.
- [apps/web-app/src/routes/kasir/summary-panel.tsx](apps/web-app/src/routes/kasir/summary-panel.tsx): `Ringkasan & Pembayaran` of Kiriman Satuan: totals, payment method, cash and the submit button.
- [apps/web-app/src/routes/kasir/party-step.tsx](apps/web-app/src/routes/kasir/party-step.tsx): sender and recipient step, with WhatsApp check and recipient risk.
- [apps/web-app/src/routes/kasir/scan-box.tsx](apps/web-app/src/routes/kasir/scan-box.tsx): claim of a Kirim dari Rumah code by scan or typing.
- [apps/web-app/src/routes/kasir/issued-panel.tsx](apps/web-app/src/routes/kasir/issued-panel.tsx): the result after issuing, and the step bar.
- [apps/web-app/src/routes/kasir/types.ts](apps/web-app/src/routes/kasir/types.ts): types and amount helpers of this screen.
- [apps/web-app/src/routes/kasir/quote-panel.tsx](apps/web-app/src/routes/kasir/quote-panel.tsx): weight, COD and options form with the courier price table; shared with Cek Ongkir, and drops answers to a superseded quote.
- [apps/web-app/src/routes/kasir/quote-model.ts](apps/web-app/src/routes/kasir/quote-model.ts): quote form state (`useQuoteForm`), types, who pays the COD fee (`COD_FEE_MODES`), and the weight, pickup and packing rules.
- [apps/web-app/src/routes/kasir/package-fields.tsx](apps/web-app/src/routes/kasir/package-fields.tsx): the package fields and packing choice.
- [apps/web-app/src/routes/kasir/courier-results.tsx](apps/web-app/src/routes/kasir/courier-results.tsx), [apps/web-app/src/routes/kasir/picked-stamp.tsx](apps/web-app/src/routes/kasir/picked-stamp.tsx): the courier price list, sortable.
- [apps/web-app/src/routes/kasir/cek-cepat.tsx](apps/web-app/src/routes/kasir/cek-cepat.tsx): `Cek Ongkir`: calculator without an INV; a row opens Kiriman Satuan prefilled.
- [apps/web-app/src/routes/kasir/cek-resi](apps/web-app/src/routes/kasir/cek-resi): `Cek Resi`: one search by INV, AWB or phone; another seller's AWB gets the courier's public page.
- [apps/web-app/src/routes/kasir/multi](apps/web-app/src/routes/kasir/multi): `Paket Massal` setup: sender, courier, rows by hand or an Excel/CSV upload (≤ 200 rows); checking continues on the batch page.
- [apps/web-app/src/routes/kasir/shift.tsx](apps/web-app/src/routes/kasir/shift.tsx): `Shift Loket`: buka dan tutup shift, hitung kas, selisih with a reason; routed but not in the sidebar.
- [apps/web-app/src/routes/kasir/layar-pelanggan.tsx](apps/web-app/src/routes/kasir/layar-pelanggan.tsx), [apps/web-app/src/routes/kasir/display-dialog.tsx](apps/web-app/src/routes/kasir/display-dialog.tsx), [apps/web-app/src/routes/kasir/display-sync.ts](apps/web-app/src/routes/kasir/display-sync.ts): `Layar Pelanggan`: the customer screen (no sign-in), its pairing dialog, and the ordered publisher between them.
- [apps/web-app/src/routes/kasir/pickup-chip.tsx](apps/web-app/src/routes/kasir/pickup-chip.tsx): `Titik Jemput` chip: the outlet pickup point used for the order.

### Kiriman screens (`Kiriman`, `Kendala`, `Retur`, `Surat Jalan`)

- [apps/web-app/src/routes/kiriman](apps/web-app/src/routes/kiriman): shipment hub; `pickup`, `kendala` and `retur` are tabs of the list page.
- [apps/web-app/src/routes/kiriman/index](apps/web-app/src/routes/kiriman/index): `Daftar Kiriman`: tabs with counts, search, filters, bulk bar, and the `Tandai Lunas` row action.
- [use-page-param.ts](apps/web-app/src/routes/kiriman/use-page-param.ts): the page number of a list in the address, so Back and reload show the same page.
- [return-path.ts](apps/web-app/src/lib/return-path.ts): `safeReturnPath`, the one rule for the page a sign-in goes back to, on both consoles; `SESSION_ENDED`.
- [apps/web-app/src/routes/kiriman/detail.tsx](apps/web-app/src/routes/kiriman/detail.tsx): `Detail Kiriman`: parties, payment and `Tandai Lunas`, status timeline, print, WhatsApp proof, COD payout, cancel; re-reads the INV after every action, and an unresolved outcome is never shown as success.
- [apps/web-app/src/routes/kiriman/detail](apps/web-app/src/routes/kiriman/detail): its sections: `checkout.tsx` before the resi, `issued.tsx` after it, `progress.tsx`, `cod-payout.tsx`, `cancel.tsx`, `party-picker.tsx`, `support-link.tsx` (WhatsApp help with the INV), `release.tsx` (the owner's two dialogs for an unknown issue), `summary.tsx`, `steps.ts` (when each step was reached).
- [apps/web-app/src/routes/kiriman/peek.tsx](apps/web-app/src/routes/kiriman/peek.tsx), [apps/web-app/src/routes/kiriman/quick-peek.tsx](apps/web-app/src/routes/kiriman/quick-peek.tsx): read-only side panel for one INV (≥ 1024 px, DEC-276) from the list, Kendala and Meja Retur.
- [apps/web-app/src/routes/kiriman/pay-dialog.tsx](apps/web-app/src/routes/kiriman/pay-dialog.tsx): the `Tandai Lunas` dialog (method, cash and change), shared by the list and Detail Kiriman.
- [apps/web-app/src/routes/kiriman/recent-inv.tsx](apps/web-app/src/routes/kiriman/recent-inv.tsx): warning that a parcel may already have an INV (entered twice); it never blocks the counter.
- [apps/web-app/src/routes/kiriman/pickup](apps/web-app/src/routes/kiriman/pickup): `Pickup & Surat Jalan`: queue per courier, scan into the manifest, driver, handover (serah terima) with a signature or photo as bukti.
- [apps/web-app/src/routes/kiriman/retur](apps/web-app/src/routes/kiriman/retur): `Meja Retur`: scan an arriving return, condition and photo, `Kirim Kode Ambil`, handback.
- [apps/web-app/src/routes/kiriman/kendala](apps/web-app/src/routes/kiriman/kendala): `Kendala & Klaim`: stuck and failed parcels, claim countdown, `Ajukan Klaim` form, the claim packet text (`packet.ts`) and the weight appeal `Ajukan Banding` (`appeal.tsx`).
- [apps/web-app/src/routes/kiriman/massal](apps/web-app/src/routes/kiriman/massal): `Riwayat Massal` and the Paket Massal batch page: fix rows, create INVs, one payment for the batch, print all.
- [apps/web-app/src/routes/kiriman/cetak-massal](apps/web-app/src/routes/kiriman/cetak-massal): `Cetak Resi Massal`: up to 50 labels in one PDF; a reprint needs a reason.

### Pengaturan screens

- [apps/web-app/src/routes/pengaturan](apps/web-app/src/routes/pengaturan): settings, owner only except `printer`; a folder per page.
- [apps/web-app/src/routes/pengaturan/index](apps/web-app/src/routes/pengaturan/index): settings shell: sub-menu, Save bar, cache, and unsaved drafts (never a typed NPWP).
- [apps/web-app/src/routes/pengaturan/profil](apps/web-app/src/routes/pengaturan/profil): `Profil Gerai`: logo, identity, pickup address and map pin.
- [apps/web-app/src/routes/pengaturan/mini-site](apps/web-app/src/routes/pengaturan/mini-site): `Situs Gerai` (the mini-site): its address, `Poster QR loket` print, and `Domain Sendiri` with its DNS records.
- [apps/web-app/src/routes/pengaturan/data-usaha](apps/web-app/src/routes/pengaturan/data-usaha): `Data Usaha`: optional business data; NPWP shown only masked.
- [apps/web-app/src/routes/pengaturan/ekspedisi](apps/web-app/src/routes/pengaturan/ekspedisi): `Ekspedisi Aktif`: courier switches, pickup mode and `Jam jemput utama` (preferred pickup hour), saved at once.
- [apps/web-app/src/routes/pengaturan/printer](apps/web-app/src/routes/pengaturan/printer): `Printer & Struk`: label format, receipt remark, this device's print density, and the QRIS image for Layar Pelanggan.
- [apps/web-app/src/routes/pengaturan/label-privasi](apps/web-app/src/routes/pengaturan/label-privasi): `Label & Privasi`: masking on or off and the presets the counter may offer.
- [apps/web-app/src/routes/pengaturan/packing](apps/web-app/src/routes/pengaturan/packing): `Packing & Biaya`: packing catalogue and the optional `Biaya Layanan Loket`.
- [apps/web-app/src/routes/pengaturan/anggota](apps/web-app/src/routes/pengaturan/anggota): `Anggota`: members, `Undang Kasir` (invite a cashier by email), revoke, and `Kasir boleh bayar COD`.
- [apps/web-app/src/routes/pengaturan/mengantar](apps/web-app/src/routes/pengaturan/mengantar): `Mengantar`: account status and balance, seller key sync or paste (BYOK), webhook secret, separate return address warning, receiver score access, correction of a refused phone or email.
- [apps/web-app/src/routes/pengaturan/api-mcp](apps/web-app/src/routes/pengaturan/api-mcp): `API & MCP`: create (token shown once) and revoke API keys.

## Super Admin SPA — `apps/web-owner` (`owner.`)

- [apps/web-owner](apps/web-owner): Vite SPA reusing the web-app admin kit through the `@shared` alias (→ `apps/web-app/src`); theme CSS and `@source` use relative paths.
- [apps/web-owner/src](apps/web-owner/src): source root; 5 menus; read and configure only, never acts on a gerai's shipments.
- [apps/web-owner/src/main.tsx](apps/web-owner/src/main.tsx), [apps/web-owner/src/app.tsx](apps/web-owner/src/app.tsx): boot, with the same Indonesian validation safety net.
- [apps/web-owner/src/index.css](apps/web-owner/src/index.css): imports the web-app theme.
- [apps/web-owner/src/shell](apps/web-owner/src/shell): console shell: five menus with a sub-tree per `?tab=`.
- [apps/web-owner/src/lib](apps/web-owner/src/lib): `/api/owner` client, stale-while-revalidate loader, TOTP step-up that keeps a typed draft, safe return path, and the operator words for alerts, audit rows, discount causes, emails, seller state and gerai conditions.
- [apps/web-owner/src/components](apps/web-owner/src/components): page helpers over the shared kit, `reason-dialog.tsx` (reason + TOTP before a sensitive action), `recovery-codes.tsx` (codes shown once), authenticator QR.
- [apps/web-owner/src/routes](apps/web-owner/src/routes): one folder per console page.
- [apps/web-owner/src/routes/index](apps/web-owner/src/routes/index): `Ringkasan` with the same kit as the gerai dashboard.
- [apps/web-owner/src/routes/gerai](apps/web-owner/src/routes/gerai): `Direktori Gerai`, detail (with the audited owner contact, `pemilik.tsx`), the read-only `Dashboard Gerai` (`dashboard.tsx`, shares `web-app/src/routes/index`), `Domain Mitra` states in operator words, and `pengajuan.tsx` (approve or reject an application).
- [apps/web-owner/src/routes/pengawasan](apps/web-owner/src/routes/pengawasan): cross-tenant read-only search, stuck sync queues, `Kondisi per Gerai` (`kondisi.tsx`), failed buttons (`tombol.tsx`) and the COD risk radar.
- [apps/web-owner/src/routes/tarif](apps/web-owner/src/routes/tarif): `Tarif & Kurir`: discount per gerai (`gerai-list.tsx`, `gerai.tsx`), request list (`permintaan.tsx`), courier bands, partner schedule and base discount monitor (`policy.tsx`).
- [apps/web-owner/src/routes/sistem](apps/web-owner/src/routes/sistem): integration and relay health, alerts and email of the last 7 days, Mengantar API outcomes, Mengantar Partner config, audit log, admin access, company profile (`Profil Perusahaan`, the legal footer).
- [apps/web-owner/src/routes/akun](apps/web-owner/src/routes/akun), [apps/web-owner/src/routes/masuk](apps/web-owner/src/routes/masuk), [apps/web-owner/src/routes/totp](apps/web-owner/src/routes/totp): own profile and security, sign-in, TOTP challenge (enrolment QR shown once).

## Data — `packages/db`

- [packages](packages): shared libraries with no Worker bindings: db schema and migrations, domain rules, Mengantar SDK, telemetry, thermal print.
- [packages/db](packages/db): Drizzle schema and the two forward-only migration tracks; the main tables are drawn in [docs/DIAGRAMS.md](docs/DIAGRAMS.md) §4 and §5, their contract in [spec 01](docs/spec/01-DATA-MODEL-AND-LEDGER.md).
- [packages/db/src](packages/db/src): schema and migration bundling.
- [packages/db/src/index.ts](packages/db/src/index.ts): package exports.
- [packages/db/src/schema](packages/db/src/schema): Drizzle schemas mirroring every migrated table: `control.ts` (D1 control plane) and `tenant.ts` (`GeraiVaultDO`); a drift test compares them.
- [packages/db/src/tenant.ts](packages/db/src/tenant.ts): tenant migration list (`TENANT_MIGRATIONS`), append-only; its length is `TENANT_SCHEMA_VERSION`.
- [packages/db/src/sql.d.ts](packages/db/src/sql.d.ts): `.sql` Text module typing.
- [packages/db/migrations](packages/db/migrations): never edit a migration any remote database or deployed object has seen.
- [packages/db/migrations/control](packages/db/migrations/control): D1 control plane, expand-only.
- [packages/db/migrations/tenant](packages/db/migrations/tenant): every `GeraiVaultDO`; idempotent per object, expand then contract across releases.

## Business rules — `packages/domain`

- [packages/domain](packages/domain): pure business rules, no I/O; unit-tested in `test/`.
- [packages/domain/src](packages/domain/src): rule modules.
- [packages/domain/src/index.ts](packages/domain/src/index.ts): package exports.
- [packages/domain/src/money](packages/domain/src/money): integer Rupiah and basis-point math: tariff, discount, how the COD fee is calculated per mode and who pays it (`COD_FEE_MODES`), service fee limits, counter total; `null` is unknown, never 0.
- [packages/domain/src/weight](packages/domain/src/weight): integer gram, volumetric and billed-kg rounding math, the 100 kg input maximum, unit-mistake guard and the advisory weight message (DEC-215).
- [packages/domain/src/status](packages/domain/src/status): status = two order-independent projections + one pure combine; maps Mengantar categories; `labels.ts` holds the Indonesian words shared by the screens and the Kiriman CSV.
- [packages/domain/src/claims](packages/domain/src/claims): claim deadline per courier (batas waktu klaim); a courier without a published window gets no countdown. `weight-appeal.ts`: deadlines of a weight appeal (banding selisih berat).
- [packages/domain/src/masking](packages/domain/src/masking): three-way identity masking presets: what a label prints for a masked sender, and which sends use the daily quota (ADR-0005).
- [packages/domain/src/contacts](packages/domain/src/contacts): phone normalisation to `08…`, address sanity, text cleaning, the one rule for a gerai's name (registration and Profil), recipient COD risk badge.
- [packages/domain/src/situs](packages/domain/src/situs): content contract of the gerai site: colour presets, services, limits, parsing, open now, booking limits.
- [packages/domain/src/bulk](packages/domain/src/bulk): RFC 4180 CSV parsing and row validation for `Paket Massal` (BOM, `;` from Excel ID locale).
- [packages/domain/src/period](packages/domain/src/period): Asia/Jakarta calendar-day ranges.
- [packages/domain/src/pickup](packages/domain/src/pickup): same-day pickup cut-off per courier (WIB hour); the slot actually booked is chosen in the vault's `pickup/slot.ts`.
- [packages/domain/src/slug](packages/domain/src/slug): 7-char INV slug alphabet without 0/O/1/I/L/U.
- [packages/domain/src/geo.ts](packages/domain/src/geo.ts): Indonesia coordinate parsing and map-link extraction.
- [packages/domain/src/brand](packages/domain/src/brand): the GeraiExpress wordmark and GE lettermark as outlined paths; the one source for the landing page, the apps, the email header and the icon files (DEC-336).

## Mengantar, telemetry and print packages

- [packages/mengantar-sdk](packages/mengantar-sdk): Mengantar client: Zod-parsed responses, keyed URL never logged; Partner routes go through the relay in production, direct elsewhere. The one call outside it is the keyless base-discount read in [apps/worker/src/pricing/base-discounts.ts](apps/worker/src/pricing/base-discounts.ts).
- [packages/mengantar-sdk/src](packages/mengantar-sdk/src): client sources.
- [packages/mengantar-sdk/src/index.ts](packages/mengantar-sdk/src/index.ts): package exports.
- [packages/mengantar-sdk/src/public](packages/mengantar-sdk/src/public): Public API client and transport (15 s timeout, redacted errors).
- [packages/mengantar-sdk/src/partner](packages/mengantar-sdk/src/partner): Partner API client: four signed POST routes, each waiting longer than the relay does; transport `relay` in production, `direct` in staging and local.
- [packages/telemetry](packages/telemetry): structured diagnostic events (OBSERVABILITY.md), never the audit trail.
- [packages/telemetry/src](packages/telemetry/src): event sources.
- [packages/telemetry/src/index.ts](packages/telemetry/src/index.ts): `EVENTS` table and `emit()`, secret and PII redaction, Public API anomaly evaluators.
- [packages/thermal-print](packages/thermal-print): labels, receipts, manifests and posters; the only dependency is `uqr` (QR encoding).
- [packages/thermal-print/src](packages/thermal-print/src): print sources.
- [packages/thermal-print/src/index.ts](packages/thermal-print/src/index.ts): package exports.
- [packages/thermal-print/src/model.ts](packages/thermal-print/src/model.ts): everything printed, already resolved by the server (masking applied, integer IDR).
- [packages/thermal-print/src/label.ts](packages/thermal-print/src/label.ts): 100 mm sticker PDFs, the proof stub (`proofPage`) and SVG previews (DEC-224).
- [packages/thermal-print/src/roll58.ts](packages/thermal-print/src/roll58.ts): 58 mm roll label + `Struk Jujur` in exactly 32 columns.
- [packages/thermal-print/src/escpos.ts](packages/thermal-print/src/escpos.ts): ESC/POS bytes with native Code 128 and QR.
- [packages/thermal-print/src/manifest.ts](packages/thermal-print/src/manifest.ts): A4 `Surat Jalan` PDF layout; recipients as initials only.
- [packages/thermal-print/src/pdf.ts](packages/thermal-print/src/pdf.ts): minimal vector PDF writer at exact physical size.
- [packages/thermal-print/src/code128.ts](packages/thermal-print/src/code128.ts): Code 128 B/C module widths.
- [packages/thermal-print/src/poster.ts](packages/thermal-print/src/poster.ts): A4/A5 counter QR poster for the mini-site; never names the platform.
- [packages/thermal-print/src/qr-svg.ts](packages/thermal-print/src/qr-svg.ts): QR as one inline SVG path.
- [packages/thermal-print/src/courier-marks.ts](packages/thermal-print/src/courier-marks.ts): 1-bit vector courier marks.

## Tests

- [apps/worker/test](apps/worker/test): Workers Vitest in `workerd`, one folder per concern; `isolation/` is the R4 suite (spec 11 §8), `migrations/tenant.test.ts` the tenant upgrade proof, `ci/route-scan.test.ts` refuses a route mounted outside `register()`.
- [e2e](e2e): Playwright specs, about one per screen family, on `phone-390`, `tablet-768` and `desktop-1280`, with `iphone-webkit` for mobile-search, print, dashboard and brand only, against a local `wrangler dev` with mock Mengantar; fresh `.wrangler/state-e2e-<run>` per run (DEC-249).
- [e2e/fixtures.ts](e2e/fixtures.ts), [e2e/helpers.ts](e2e/helpers.ts): one simulated client IP per test; local mail reader, hosts and phone check.
- [e2e/uncertain-actions.spec.ts](e2e/uncertain-actions.spec.ts): screens after an action whose outcome is unknown: no success message, no early print; the owner's release dialogs.
- [vitest.config.ts](vitest.config.ts): Node unit project (packages, SPA `*.test.ts`, scripts, relay); Workers tests run from `apps/worker` (`pnpm test:worker`).
- [playwright.config.ts](playwright.config.ts): starts `wrangler dev` on `GX_E2E_PORT` (default 8787; `GX_REUSE_SERVER` attaches to a running one), prunes stale e2e state, four projects.

## Configuration and build

- [wrangler.jsonc](wrangler.jsonc): one Worker, `env.staging` and `env.production`; bindings (D1, DOs, R2, Queues, KV area cache, rate limiter, send_email, ASSETS), crons and routes.
- [package.json](package.json): root scripts: `check` (typecheck + lint + unit + build + worker + bundle audit), `check:fast`, `e2e`, `gate`, `deploy:*`, `do:migrate`.
- [pnpm-workspace.yaml](pnpm-workspace.yaml): workspaces `apps/*`, `packages/*`; only esbuild and workerd may run build scripts.
- [eslint.config.js](eslint.config.js): one flat config, `--max-warnings=0`, `Math.random` forbidden; minified public vendor files are ignored.
- [tsconfig.json](tsconfig.json), [tsconfig.base.json](tsconfig.base.json): strict TypeScript base shared by every workspace; each workspace typechecks itself.
- [design](design): `admin-contract.json` (desk-scale size contract, DEC-239) read by the admin geometry check; `brief.md` and pattern refs.

## CI, deploy and scripts

- [.github/workflows/ci.yml](.github/workflows/ci.yml): hosted CI on `main` and every pull request: `pnpm check` + `pnpm e2e`, no secrets.
- [.github/workflows/deploy-staging.yml](.github/workflows/deploy-staging.yml), [.github/workflows/deploy-production.yml](.github/workflows/deploy-production.yml): manual owner dispatch: secret-less `verify` job, then build, roll-forward check, D1 migrations, deploy, DO migrate, probes (DEC-253).
- [.github/workflows/probes-production.yml](.github/workflows/probes-production.yml): scheduled production probes, outside the Worker so they still alert when it is down; no deploy secret.
- [scripts](scripts): Node tooling run by `package.json` scripts and CI; throwaway helpers stay outside the tree.
- [scripts/deploy](scripts/deploy): deploy pipeline for staging and production.
- [scripts/deploy/deploy.mjs](scripts/deploy/deploy.mjs): `pnpm deploy:<env>`: clean `main` + green CI (or `--local-ci`, DEC-266/274) → build → roll-forward check → D1 migrations → deploy → DO migrate → probes.
- [scripts/deploy/roll-forward-check.mjs](scripts/deploy/roll-forward-check.mjs) (test: [scripts/deploy/roll-forward-check.test.mjs](scripts/deploy/roll-forward-check.test.mjs)): compares the live tenant schema version with this checkout before the first remote change. A downgrade is always refused; an unreadable live version stops the workflows but only warns in `deploy.mjs`, so a fix can still ship while the live Worker is down (DEC-254/255).
- [scripts/ci](scripts/ci): gates used by CI, by the tests and by hand.
- [scripts/ci/integrated-gate.sh](scripts/ci/integrated-gate.sh): `pnpm gate`: the nine fail-fast milestone gates, recorded in `delivery-ledger`.
- [scripts/ci/bundle-audit.mjs](scripts/ci/bundle-audit.mjs), [scripts/ci/bundle-audit-lib.mjs](scripts/ci/bundle-audit-lib.mjs): no source maps, secret-shaped literals or client secret names in built output (DEC-210).
- [scripts/ci/deploy-dispatch-gate.mjs](scripts/ci/deploy-dispatch-gate.mjs): the `verify` job: owner, `main`, full SHA and green CI, failing closed (DEC-253).
- [scripts/ci/route-scan-lib.mjs](scripts/ci/route-scan-lib.mjs), [scripts/ci/route-scan-lib.d.mts](scripts/ci/route-scan-lib.d.mts): public-route allowlist, auth-level and API-scope rules, and the vault methods Super Admin code may call (enforced by `non-impersonation.test.mjs`).
- [scripts/ci/red-fixtures.sh](scripts/ci/red-fixtures.sh): proves a broken test, a `.map`, a secret and an unprotected route each fail their gate.
- [scripts/do-migrate](scripts/do-migrate): `pnpm do:migrate`: migrate every tenant object with stale-isolate retries; stops at the first failure.
- [scripts/brand](scripts/brand): `sync-logo.mjs` writes the logo SVG, PNG and ICO files of both apps from `packages/domain/src/brand` (needs Chrome and ImageMagick); `icons.mjs` generates `brand/icons.ts` (lucide icons and the WhatsApp mark); `tokoh.mjs` copies the drawn people, things and shops into `public/`; `logo-bawaan.mjs` packs the six marks for a gerai without a logo; the test runs the `/simulasi-kasir` script; `email-tokoh.mjs` draws the people of the emails as small PNGs.
- [scripts/probes](scripts/probes): probes from OBSERVABILITY.md (`name|url|status|contains|latency`) and their owner alert.
- [scripts/mengantar-sandbox](scripts/mengantar-sandbox): [resi-check.mjs](scripts/mengantar-sandbox/resi-check.mjs), by hand, sandbox host only: create, replay, delete and read back one order through the public client, with the read timings.
- [scripts/email](scripts/email): read-only SPF, DKIM and DMARC deliverability gate (DoH).
- [scripts/backup](scripts/backup): local D1 dump for the restore drill, and `measure-export.mjs`, the memory cost of a gerai export.
- [scripts/dev](scripts/dev): `clean:e2e-state` (prunes state folders older than 2 h), preview seeding.
- [scripts/og-gerai](scripts/og-gerai): renders the neutral share pictures of a gerai without photo and logo, one per accent colour, served at `/bagikan/<colour>.jpg` (needs Chrome).
- [scripts/panduan](scripts/panduan): local `/panduan` screenshot capture on `wrangler dev` with mock data, then image optimisation; `og.mjs` draws the share picture of every guide.

## Partner relay and prober — `infra`

- [infra](infra): what runs beside the app Worker: the stateless Partner-API egress relay, the only non-Cloudflare runtime (DEC-219/DEC-235), and the external prober.
- [infra/prober](infra/prober): separate Worker `geraiexpress-prober`: the OBSERVABILITY.md production probes every 10 minutes, one alert per outage and one on recovery; deployed only with `pnpm deploy:prober`.
- [infra/partner-relay](infra/partner-relay): static-egress forwarder for the 4 Partner routes, co-hosted on `99ribu-prod`.
- [infra/partner-relay/relay.mjs](infra/partner-relay/relay.mjs), [infra/partner-relay/relay.d.mts](infra/partner-relay/relay.d.mts): forwarding core: allow-listed targets only, HMAC checked, a repeated request id refused for 2 minutes (memory only), 30 s for a registration and 15 s for the other routes (DEC-375); no body, header or secret is logged.
- [infra/partner-relay/server.mjs](infra/partner-relay/server.mjs): HTTP entry, config only from the environment, `PORT` default 8080.
- [infra/partner-relay/verify.mjs](infra/partner-relay/verify.mjs): spec 10 §6 checks against a running relay.
- [infra/partner-relay/Dockerfile](infra/partner-relay/Dockerfile), [infra/partner-relay/compose.yaml](infra/partner-relay/compose.yaml): container build and deploy on the relay VPS.
- [infra/partner-relay/test](infra/partner-relay/test): Node tests for relay and server.
