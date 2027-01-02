# 06 — Domains, Subdomains, Short `INV` Slugs & Compact Menu Architecture

This specification is the single source of truth for **host routing**, **unified short `INV` slug numbering**, and **compact Indonesian navigation** across every user role.

---

## 1. Domain & Subdomain Map

| Host / Pattern | Audience | Purpose | Auth Boundary |
|---|---|---|---|
| `geraiexpress.com` | Prospective outlet owners | Indonesian brand landing site, live tariff simulator, 1-click POS sandbox, sign-up entry | Public (no session cookie) |
| `app.geraiexpress.com` | **Gerai Admin** & **Kasir** | Daily counter POS, shipments, contacts, Mengantar finance sync, and outlet settings | `__Host-ge_app` |
| `owner.geraiexpress.com` | **Super Admin** | Outlet approvals, Mengantar provisioning, discount rules, cross-outlet risk & sync oversight | `__Host-ge_owner` + **TOTP** |
| `hooks.geraiexpress.com` | Mengantar webhook sender | `POST /webhooks/mengantar/:token` and `POST /webhooks/mengantar/partner` (DEC-271) HMAC-verified status ingest → Queue | HMAC signature only |
| **`geraimitra.com`** | Anyone looking for a gerai nearby | **Map of gerai** (DEC-413): every connected gerai whose owner did not switch it off (DEC-416), search by kecamatan or kota, each gerai leads to its own site. `geraiexpress.com/gerai-terdekat` moves here | Public |
| **`<gerai-slug>.geraimitra.com`** | Walk-in neighbors & local resellers | **Outlet White-Label Mini-Site** (`Situs Gerai` in every screen and guide): store profile/map/WA, rate check, QR pre-booking, safe tracking & digital receipt | Public (separate `eTLD+1` — zero cookie overlap) |
| `relay.geraiexpress.com` | `apps/worker` only | Production Partner API egress relay, co-hosted on `99ribu-prod` (`149.28.129.53`, DEC-235, `docs/spec/10`); **not** served by the Worker | HMAC `X-Relay-Signature` |
| `cname.geraimitra.com` *(CNAME target, DEC-228)* | Pro outlets with their own domain (e.g., `kirim.tokobudi.id`) | *Cloudflare for SaaS* custom hostname → same Worker; lifecycle, root-domain branches and routing rules in `docs/spec/11` | Public (same as mini-site) |

**`gerai-slug` Validation:** `3–30` chars matching `^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$`; blocks reserved platform/protocol words (`www`, `app`, `api`, `owner`, `admin`, `hq`, `hooks`, `relay`, `custom`, `mcp`, `docs`, `mail`, `mengantar`) and official courier brand names (`jne`, `jnt`, `sicepat`, `spx`, `pos`, `lion`, `sap`, `paxel`, `anteraja`, `idexpress`, `ninja`, `tiki`). Slugs may not end in `-stg` (reserved for staging mini-sites, spec 07 §7). `cname` and `fallback` are reserved (Cloudflare for SaaS target and fallback origin, spec 11 §1); `probe` is reserved for the platform's synthetic routing tenant (`OBSERVABILITY.md`); `demo` is reserved for the locked read-only showcase tenant (DEC-255). `staging`, `static`, `assets` and `status` are reserved too, and a slug may not contain `--` (`apps/worker/src/onboarding/service.ts`).

---

## 2. Unified Short Shipment Slug = `INV ID` (`DEC-211`)

One shipment has **one short human-friendly identifier from creation to completion**:

1. **Format & Per-Tenant Scope:** `7` characters generated via CSPRNG (`crypto.getRandomValues`) from unambiguous **Crockford Base32** (`23456789abcdefghjkmnpqrstvwxyz` — excludes `0/O/1/I/L/U`; $30^7 = 21.8\text{B}$ namespace per tenant, `PRIMARY KEY (tenant_id, slug)`), e.g., `8k4m2p7` (displayed uppercase as **`INV 8K4M2P7`** or **`#8K4M2P7`**).
2. **Universal Reuse Across Surfaces:**
   - **Counter POS URL:** clicking `+ Kiriman Baru` opens `https://app.geraiexpress.com/kasir`; the INV slug is allocated when the quote is frozen, and the shipment then lives at `/kiriman/8k4m2p7`.
   - **Mini-Site QR Pre-Booking:** submitting `Kirim dari Rumah` on `berkahjaya.geraimitra.com` allocates `8k4m2p7` (48h draft TTL); scanning that QR at the counter claims the pre-booking (`POST /api/app/minisite-drafts/:slug/claim`) and prefills `/kasir` under the same slug — **no code conversion**. A code that is not an open pre-booking opens `/kiriman/8k4m2p7`.
   - **Customer Receipt (`Struk Jujur`) & Invoice ID:** printed as `INV: 8K4M2P7` (revisions/voids append `v1, v2` history under `8k4m2p7`; no separate `PAY-` numbers).
   - **Public Tracking URL:** `berkahjaya.geraimitra.com/lacak/8k4m2p7` (the printed QR target) redirects 302 to `berkahjaya.geraimitra.com/lacak?q=8K4M2P7`, the tracking page, which also accepts a courier AWB in `?q=` (works both before AWB issuance and afterward). No `/inv/:slug` receipt page exists; the tracking page doubles as the digital proof.
   - **Mengantar Reconciliation Key:** sent as `destinationMark: "8K4M2P7"` on `POST /order` and matched **case-insensitively** (`LOWER(destinationMark) == slug`) on read-back and reconciliation. Mengantar's `keyword` search does not cover `destinationMark`: the read-back lists by receiver name and date range and filters on it (ADR-0004 §1).

---

## 3. Compact Gerai Workspace Navigation (`app.geraiexpress.com` — **8 Top-Level Menus**, DEC-241, DEC-275)

Designed for zero cognitive overload for 35–55+ shop owners. A top-level menu is a job; its **sidebar sub-tree** lists
the screens of that job (DEC-237, DEC-241), including the specialist tabs of a page (`/kiriman?tab=retur`), never a
15-item flat sidebar. `Pengaturan` stays one entry (its 10 pages have their own rail, DEC-240). `Shift Loket` is
deferred to post-launch (TASK-704): no menu, command or status row; `/kasir/shift` stays reachable by URL.

| # | Indonesian Menu | Route & In-Page Tabs / Sub-Menus | `Gerai Admin (Owner)` | `Kasir (Operator)` | Purpose |
|---:|---|---|:---:|:---:|---|
| **1** | **`Dashboard`** | `/` | **Summary & Analytics** (KPIs, daily profit/volume chart, courier RTS %, top senders, `geraimitra.com` share, alerts) | **Tugas Loket Hari Ini** (pickup queue, uncollected returns, `+ Kiriman Baru` CTA — **no profit/balance**; the shift card is deferred with TASK-704) | Role-tailored home screen (`DEC-213`). |
| **2** | **`Buat Pengiriman`** | Sidebar tree (DEC-237, DEC-241, also in the phone Sheet): `Kiriman Satuan (/kasir — single-screen 60/40 POS, issues without leaving the page; /kiriman/:slug for existing drafts)` · `Paket Massal (/kasir/multi, manual + Excel/CSV)` | ✓ | ✓ (customer price only) | Single-parcel POS and multi-parcel batch entry (`DEC-225`: named `Buat Pengiriman` so the menu action is never confused with the `Kasir` staff role). |
| **3** | **`Cek Ongkir & Resi`** | Sidebar tree (DEC-241; visible with `buat-pengiriman`): `Cek Ongkir (/kasir/cek-cepat)` · `Cek Resi (/kasir/cek-resi)` | ✓ (+ optional `👁 Tampilkan Komisi`) | ✓ | Zero-draft front-desk rate/COD-risk checker and tracking lookup. |
| **4** | **`Kiriman`** | Sidebar tree (DEC-241): `Daftar Kiriman (/kiriman — tabs Semua · Belum Dibayar · Draf QR · Menunggu Saldo)` · `Pickup & Surat Jalan (/kiriman?tab=pickup)` · `Cetak Resi Massal (/kiriman/cetak-massal)` · `Riwayat Massal (/kiriman/massal)` · `Meja Retur (/kiriman?tab=retur)` · `Kendala & Klaim (/kiriman?tab=kendala)` | ✓ (+ cost/margin columns & CSV export) | ✓ (operational columns, print, manifest scan, return intake) | Unified parcel lifecycle hub with live badge counts per tab. |
| **5** | **`Tiket`** | `/tiket` (gated by the `kiriman` menu key, so the server still sends six keys) | ✓ (every ticket type, including `Klaim Retur` and `Klaim Rusak/Hilang`) | ✓ (`Masalah Pengiriman` only) | Mengantar tickets and claims for one shipment (DEC-275, spec 04 §4.2); badge = `Perlu Dibalas`. |
| **6** | **`Kontak`** | **2 Dedicated Sub-Menus (`DEC-212`):**<br>• **`Data Pengirim`** (`/kontak/pengirim`)<br>• **`Data Penerima`** (`/kontak/penerima`) | ✓ | ✓ (add/edit/select) | Separates walk-in senders & reseller masking brands (`Kirim Sebagai`) from recipient destination addresses & COD track records. |
| **7** | **`Keuangan`** | Sidebar tree = in-page tabs (`?tab=`, DEC-241): `Ringkasan & Saldo` · `Mutasi Mengantar` · `Laba per Kiriman` · `Aktivitas Anggota` · `Cadangan Retur` · `Selisih Sync` (`Kas Loket & Shift` deferred with Shift Loket, TASK-704) | **✓ (Exclusive)** | **✗ (Hidden & API-blocked)** | Dual-book accounting: local counter cash/QRIS + precision sync with Mengantar `GET /invoices` (`09-MENGANTAR-FINANCIAL-SYNC-AND-RECONCILIATION.md`). |
| **8** | **`Pengaturan`** | `/pengaturan` · Settings sub-menu (DEC-223): **Gerai** `Profil Gerai` · `Situs Gerai` · `Data Usaha` — **Operasional** `Ekspedisi Aktif` · `Printer & Struk` · `Label & Privasi` · `Packing & Biaya` — **Akun & Akses** `Anggota` · `Mengantar` · `API & MCP` (`/pengaturan/<item>`) | **✓ (Full)** | Printer Bluetooth pair/test modal only | Configure `<slug>.geraimitra.com` + QR poster, toggle active couriers, set cardboard prices, manage staff invites, and issue OpenAPI/MCP keys. |

Owner-only `/status` (`Status Operasional`, DEC-244) sits outside the menus: topbar icon beside the bell, `⌘K`, and the
sidebar status link; API `GET /api/app/status`, `POST /api/app/status/recheck` (`app_owner`, recheck 6/min).

Search (DEC-400): in production only `/masuk` and `/daftar` may be indexed; every other path here, and all of
`owner.geraiexpress.com`, answers `noindex`.

Auth, onboarding, detail and sub-routes for every menu, with page content and role differences: `docs/visual/07-APP-SHELL-NAVIGATION-AND-PAGE-INVENTORY.md` §3.

---

## 4. Compact Super Admin Navigation (`owner.geraiexpress.com` — **5 Top-Level Menus**)

All routes require `aal2` TOTP verification and enforce strict non-impersonation (`DEC-209`):

| # | Indonesian Menu | Route & In-Page Tabs | Core Platform Governance Responsibilities |
|---:|---|---|---|
| **1** | **`Ringkasan`** | `/` | Network-wide shipment volume, active outlets, pending applications, Mengantar webhook/sync health, and variance alerts. |
| | *Recheck actions (DEC-244, `owner_aal2`, rate-limited, audited)* | `POST /sistem/kesehatan/periksa` · `POST /tarif/verifikasi-ulang` · `POST /gerai/:slug/sinkron` · `POST /domains/periksa` · `POST /pengawasan/sinkron-keuangan` | Operational reads and scheduled-job triggers only; none creates, pays, edits or cancels a gerai shipment (DEC-209). |
| | *Order ditolak Mengantar (TASK-872, part of `GET /gerai/:slug`)* | `readiness.refusals`: the newest five orders Mengantar refused in the last 14 days, in its own words, redacted and without the receiver's name |
| | *Dashboard Gerai (DEC-382, `owner_aal2`, audited as `tenant.dashboard.read`)* | `GET /gerai/:slug/dashboard?periode=` or `dari=&sampai=`: the figures of the gerai's Beranda without customer names; nothing is answered when the audit row cannot be written |
| | *Recent-TOTP actions added after DEC-251 (`owner_recent`, reason + audit)* | `POST /tarif/gerai/:tenantId/tarik-mengantar` · `POST /gerai/:slug/sinkron-kunci` · `POST /sistem/mengantar` · `POST /sistem/mengantar/uji` · `POST /admins` · `POST /admins/:userId/{totp-reset,disable}` · `POST /sistem/admin/:userId/risk-review` | Adopt the discounts observed on the gerai's Mengantar account (spec 02 §2.1, 6/min) · read the seller API key back from the Partner API without regenerating it (also from `provider_restricted`, spec 10 §4.3) · save and test the platform's Mengantar Partner settings (spec 10 §5, test 6/min) · give, reset, revoke or re-activate another admin's console access and radar permission (`Akses Admin`; never one's own, one active admin always remains). None touches a shipment. |
| **2** | **`Gerai`** | `/gerai` · Tabs = sidebar sub-tree (DEC-241): `Pengajuan Baru` · `Direktori Gerai` · `Domain Mitra (*.geraimitra.com)` | Review applications → **`Setujui & Buka Akun Seller Mengantar`**, monitor per-outlet health/RTS % (directory and detail: returned ÷ delivered + returned shipments whose outcome was last updated in the past 30 days, from D1 `shipment_index`, with the sample size; `—` when nothing finished), toggle `Masking Aktif`, freeze outlets, inspect Cloudflare for SaaS SSL status. |
| **3** | **`Diskon Ongkir`** | `/tarif` · Tabs = sidebar sub-tree (DEC-241): `Diskon per Gerai` · `Permintaan` · `Aturan Diskon` (DEC-325); per-gerai editor at `/tarif/:tenantId` | Set per-outlet × courier/service integer `bps` discounts (band `min_discount_bps` … `max_discount_bps`, seeded 20 % … 30 %; each rule verified against the observed Mengantar discount, DEC-230). Courier rules have no editor and change by release: volumetric divisors (`pricing/quote/engine.ts`), COD caps (`courier_service_catalog`, seeded by control migration `0018`) and claim deadlines (`@gx/domain/claims`). |
| **4** | **`Pengawasan`** | `/pengawasan` · Tabs = sidebar sub-tree (DEC-241): `Kiriman & Sinkronisasi` · `Radar Risiko COD` | Search any `INV` or AWB across tenants, monitor `reconciliation_needed` / `provider_unpaid_hold` / sync-mismatch queues, and audit cross-outlet COD phone RTS scores. |
| **5** | **`Sistem & Audit`** | `/sistem` · Tabs = sidebar sub-tree (DEC-241): `Kesehatan & Relay` · `Integrasi Mengantar` · `Log Audit` · `Akses Admin` · `Profil Perusahaan` | Monitor Partner API quota & `partner-relay` reachability, edit and test the Mengantar Partner settings (`platform_partner_config`: Partner id, origins, relay URL, Partner and relay secrets — secrets returned only as a masked tail), inspect immutable audit logs, manage Super Admin recovery TOTP accounts, and edit the platform operator legal profile (`platform_legal_profile`, TOTP + audit reason). |
| | *Account (DEC-246, not a menu: account menu `Akun Saya` + ⌘K)* | `/akun` — `Profil & Keamanan Akun` | Own profile, password, email, 2FA (authenticator rotation + 8 single-use recovery codes) and sessions; `GET/POST /account*` (`owner_aal2`; password, email, codes and rotation `owner_recent` + current password), `POST /auth/totp/recovery` (`owner_aal1`). |

---

## 5. Public Surface Routes

1. **Outlet Mini-Site (`https://<gerai-slug>.geraimitra.com`):**
   - Pages share one header and footer (DEC-389): `/` — the gerai's profile, no form; `/ongkir` — `Cek Ongkir` (GET/POST; `POST /` still answers for pages cached before the move); `/lacak` — `Cek Resi`. Only where the owner switched `Kirim dari Rumah` on: `/kirim` — its brief, `/kirim/isi` — the form (GET/POST, noindex; `POST /kirim` still answers). Switched off, both show `Kirim langsung di gerai` and a POST is 403.
   - Search and share data come from the gerai's own data (`situsSeo`): title, description, `LocalBusiness` with street, kota, province, postal code, map and hours, `WebSite` with the gerai's name on `/`, `BreadcrumbList` on the pages below it, the photos in the sitemap. `robots.txt` leaves `/lacak`, `/kirim/isi` and QR cards open because they say `noindex` themselves; only `/lacak/` is closed. No `llms.txt` and no `FAQPage` markup: Google ignores the first and retired the second. The Maps link is optional everywhere. Share picture: first photo, else logo, else `/bagikan/<colour>.jpg`, which names nobody.
   - `/kirim/:slug` — Shareable QR Pre-Booking card (`INV 8K4M2P7`) ready for counter scan. Once the counter has claimed the pre-booking (and for any other INV) it redirects 302 to `/lacak?q=<INV>`.
   - `/lacak?q=<INV or AWB>` — Privacy-safe tracking; `/lacak/:slug` redirects 302 to it; `POST /lacak/:slug/buka` is the 4-digit recipient phone gate that unlocks the recipient details after delivery.
   - `/area` — JSON area search for the forms (60 per minute per IP), from our own copy of the areas (DEC-412). `/logo` and `/favicon.ico` — the outlet's own uploaded logo (`/logo` falls back to a drawn mark in the gerai's colour, DEC-418; the favicon to a PNG shop in the gerai's colour, never the platform mark). `/couriers/<key>.svg` — allow-listed courier logos shown beside each rate. `/bagikan/{gerai,ongkir}.png` — share picture drawn from the gerai's name, area and colour when it has no photo (`minisite/kartu.ts`, parts from `scripts/panduan/kartu.mjs`). `robots.txt`, `sitemap.xml`. `/foto/1` to `/foto/3` — the photos the owner chose, by place, never by media id. `/manifest.webmanifest` — name, colour and icon of the gerai for `Tambahkan ke layar utama`.
   - No `/inv/:slug` page and no `/api/public/*` family exist: every `/api/` path on a tenant host is a 404 (ADR-0002).
   - `/mcp` — Rate-limited public MCP endpoint (`08-OPENAPI-AND-MCP-CONTRACT.md`).
2. **Platform Brand Site (`https://geraiexpress.com`):**
   - Eleven SSR pages (DEC-245 + the `/panduan` user guide, `docs/visual/09` §3.1 and §7): `/` · `/fitur` · `/ekspedisi` · `/cara-kerja` · `/biaya-dan-paket` · `/panduan` (index of the illustrated guides, each on its own page `/panduan/<id>`, DEC-384; screenshots under `/panduan/*.webp` on the `BRAND_ASSETS` allow-list) · `/simulasi-kasir` (1-click interactive counter sandbox, no login wall) · `/tanya-jawab` · `/hubungi-kami` · `/ketentuan` · `/privasi`; plus `sitemap.xml` (the pages and every guide) and `robots.txt`.
   - Static brand files on the apex come only from the fixed `BRAND_ASSETS` allow-list (logo, favicons, `logo-192.png`, `og-geraiexpress.png`, `og/*.{webp,jpg}`, the script `tokoh.js` with the SVG drawings `/tokoh/*`, `/benda/*` and `/toko/*` (DEC-342), nine `couriers/<code>.svg`, `/panduan/*.webp`) and `/logo-gerai/<slug>` (listed gerai only, also on `geraimitra.com`), served from `ASSETS /app/*`; anything else is 404. No cookies and no `/api` families on the apex (ADR-0002); `www.` → apex `301`.
