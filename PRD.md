# PRD.md — Product Requirements Document (`geraiexpress-cfv2`)

- **Product:** GeraiExpress v2 — Multi-Courier Counter POS, Mengantar-Synced Ledger & White-Label Mini-Site Platform
- **Product Owner:** Paduka Ongki
- **Shipping Upstream:** Official **Mengantar** Partnership (`ongkirich`)
- **Evidence Basis:** Teardowns of 11 Indonesian shipping/agent platforms, 396 Google Play reviews (177 negative categorized), practitioner accounts, and verified Mengantar Partner/Public API contracts (`2026-09-15` to `2026-11-12`).
- **Product Language:** All customer, cashier, owner, and admin user interfaces ship in natural, Indonesian-market-friendly **Bahasa Indonesia (EYD V)**.

---

## 1. Problem Statement & Market Wedge

Indonesian neighborhood shops — *konter pulsa/HP, fotokopi & ATK, toko kelontong, ruko jasa* (core owners aged **35–55+**) — want to accept multi-courier parcels without single-courier branch deposit/equipment mandates, 500m–1km spacing locks, or monthly sales quotas.

Existing software fails them in two ways:
1. **Online-Seller Aggregators (OMS):** built for e-commerce warehouses shipping their own inventory. They lack customer cash/QRIS receipts (`struk`), shift drawer reconciliation, 58mm label+receipt combo printing, and outlet return-intake workflows; several leak recipient PII on public tracking pages, fueling COD WhatsApp scams.
2. **Hype Agent / PPOB Apps:** push Rp899k–Rp25.9M starter kits with inconsistent 25–40% headline claims, suffer Bluetooth printing and quote-vs-charge mismatches, and **freeze entire COD balances whenever a single parcel enters return (`RTS`)**.

### Value Proposition
> **Turn any existing shop into a trusted multi-courier shipping counter using the phone/laptop already on the desk — complete with its own `<slug>.geraimitra.com` promo & QR pre-booking site, honest quote-locked receipts, 3-way dropship masking (with courier pickup at the outlet), and Rupiah-exact financial sync with Mengantar.**

---

## 2. Personas & Core Jobs-to-be-Done

| ID | Persona | Profile | Core Job-to-be-Done | Success Metric |
|---|---|---|---|---|
| **P1** | **Gerai Admin (Outlet Owner)** | Shop owner aged 35–55+ | See exact daily net profit, verify shift cash drawers, keep net cost hidden from staff, sync Mengantar top-ups/debits/returns to the Rupiah, and promote the shop locally | Shift & Mengantar balance reconciliation in < 2 min; 0 unexplained variance |
| **P2** | **Kasir (Counter Operator)** | Counter employee | Weigh, quote, collect cash/QRIS, and print label+receipt in < 45s (or < 15s via QR pre-booking) without volumetric or district (`Cordest`) mistakes | Median counter checkout <= 45s |
| **P3** | **Walk-in Sender** | Neighbor / micro-UMKM sending 1–3 parcels | Pick cheapest/fastest courier, pay the exact quoted price, get a physical/WA receipt and safe tracking link | 0 quote-vs-receipt disputes |
| **P4** | **Local Reseller / Dropshipper** | Online seller near the outlet without courier accounts | Pre-book from home on `<slug>.geraimitra.com`, drop parcels at the outlet, print **their own shop name** as sender while couriers pick up from the outlet | Weekly repeat batch drop-offs |
| **P5** | **Parcel Recipient** | End buyer (COD / Non-COD) | Track parcel ETA without phone/address leakage to WhatsApp scammers | 0 PII fields exposed on anonymous tracking responses |
| **P6** | **Super Admin (Platform)** | GeraiExpress operations | Approve outlets → provision Mengantar seller accounts, manage per-outlet × courier discounts, monitor sync & COD phone risk without impersonating outlets | Outlet onboarding < 3 min post-approval |

---

## 3. Functional Requirements (`P0` Launch · `P1` Scale · `P2` Future)

### 3.1 Outlet Onboarding, Mengantar Seller Provisioning & White-Label Host
| ID | Requirement | Pri | Acceptance Criteria |
|---|---|---|---|
| **PR-01** | Resumable Indonesian sign-up with Email OTP + Turnstile capturing business profile, outlet pickup coordinates, verified Mengantar `area_id` (subdistrict/postcode), and business WhatsApp. | P0 | Blocks submission until pickup `area_id` resolves against Mengantar address search. |
| **PR-02** | Registration activates the gerai without a review queue (DEC-264: Mengantar verifies the seller; a re-submission after a rejection and a failed activation stay in the Super Admin queue) and provisions **1 dedicated Mengantar seller account** via Partner API (`direct` in Sandbox, static-IPv4 `partner-relay` in Production) with crash-safe state transitions (`registration_pending` → `connected`). If `409 EMAIL_ALREADY_REGISTERED` is returned, transitions to `existing_account_required` and offers **BYOK** (verified owner supplies their existing Mengantar seller API key → `byok_connected`) or owner email correction — never blind retry. A seller phone or email Mengantar refuses is corrected by the owner in `Pengaturan › Mengantar` (spec 10 §4.3). | P0 | Never creates duplicate sellers for one tenant; ambiguous network failures enter recoverable reconciliation. |
| **PR-02b** | **Manual Per-Seller Webhook Setup & Polling Floor:** because Mengantar has no Partner webhook-provisioning API, `Pengaturan › Mengantar` (`/pengaturan/mengantar`) guides the Outlet Owner to paste their unique `https://hooks.geraiexpress.com/webhooks/mengantar/<token>` URL into Mengantar Seller Settings and save the resulting Webhook Secret (`webhook_state`: `unconfigured → awaiting_seller_setup → active \| secret_mismatch \| paused`). Until `active`, hourly `GET /order` polling serves as the authoritative status floor. | P0 | Status tracking works via hourly polling from day one even before seller webhook setup is completed. |
| **PR-03** | Instant activation of **`https://<slug>.geraimitra.com`** upon outlet approval (enforcing reserved-word checks), plus optional Pro custom-domain CNAME onboarding via *Cloudflare for SaaS*. | P0 | `<slug>.geraimitra.com` serves SSR pages immediately with zero Worker redeploy. |

### 3.2 Unified Short `INV` Slug, Counter POS, Gram Weight Input & Printing
| ID | Requirement | Pri | Acceptance Criteria |
|---|---|---|---|
| **PR-04** | **Unified Short Shipment Slug (`INV ID`):** clicking `Kiriman Baru` (or submitting a mini-site pre-booking) allocates one **7-char CSPRNG Crockford Base32 slug** (`crypto.getRandomValues`, no `0/O/1/I/L/U`, e.g., `8k4m2p7`, displayed `INV 8K4M2P7`) unique per tenant `(tenant_id, slug)` and used across workspace URLs, receipts, QR pre-booking, tracking URLs, and Mengantar `destinationMark` (matched case-insensitively). | P0 | No separate `PAY-`, `BK-`, or verbose `<PREFIX>-<date>-<seq>` numbers exist for the shipment. |
| **PR-05** | **Integer Gram Weight Input (`default: 1000` g) + Mistake Guards:** defaults to `1000` with a 1-click `[ gram ● \| kg ]` segmented toggle (`1250 g ⇄ 1,25 kg`), quick chips (`500 g`, `1.000 g`, `2 kg`, `5 kg`, `10 kg`), volumetric calculator (`/6000` vs `/4000` per courier + rounding tolerance), and unit-error warnings if `< 10` in `gram` mode or `>= 100` in `kg` mode. | P0 | Stored/API weight is strictly integer grams; volumetric math is shown line-by-line on screen and receipt. |
| **PR-06** | **Smart Multi-Courier Selector:** parallel quotes across active couriers (`Non-COD`, `COD Barang`, `COD Ongkir` for Regular; **Cargo services quoted & dispatched `Non-COD` only** until cargo COD is verified in sandbox); `Reguler` vs `Cargo` tabs (Cargo recommended at actual or volumetric weight >= 5,000 g per DEC-225; each courier's cargo minimum still applies); rank badges (`Termurah`, `Tercepat`, `Cair COD Terbesar`); local destination RTS history; drop-off mark only from `tenant_courier_prefs.pickup_mode` (a courier without pickup at the gerai's area is unavailable with its reason, spec 04 §1); and dynamic per-courier fields. **DEC-237/238:** runs on the single-screen 60/40 POS `Buat Pengiriman › Kiriman Satuan` (`/kasir`), which issues without a page change; Mengantar v2.0.0 courier limits (COD caps, goods-value bounds, 50 kg, DG-capable couriers, Pos COD ≥ 82 %) show as unavailable cards with Indonesian reasons; J&T ECO is a selectable service; `Nilai barang`, `Jumlah barang`, `Instruksi kurir` and DG are sent with the order. | P0 | Cashiers see customer tariff only; Owners optionally toggle net cost & margin preview. |
| **PR-07** | **Quote-to-Receipt Lock (`Struk Jujur`) & Counter Payment Recording:** locks `quote_snapshot_id` through payment and **records** (never processes) the counter payment — `paid \| unpaid` plus method `QRIS gerai`, `Tunai` with change calc, or `Transfer` (`deposit` was removed 2026-12-25: the server refuses it, and only older receipts still show it); `Bayar nanti` prints with the INV marked unpaid (DEC-220) — supports 100%-outlet-kept packing add-ons (`Kardus`, `Bubble Wrap`), and issues append-only receipt records (reversals via explicit `Void`). Mengantar compensates by the declared goods value at no extra charge, so there is no insurance prompt: an empty goods value shows a non-blocking notice, and the insurance fee stays `NULL`. | P0 | Editing weight/dimensions/service forces re-quote; stale quotes cannot print. Staff names are omitted on customer-facing receipts. |
| **PR-08** | **Thermal Printing (PC-first, DEC-224):** (a) **primary — 100 mm thermal stickers from the outlet PC browser in three formats (DEC-224): `10×15 · Paket + Bukti` (default — 10×10 parcel label + 10×5 sender stub), `10×10 · Paket saja`, `10×15 · Paket saja`**, with `Belum Tercetak / Tercetak` tracking and bulk print ≤ 50; (b) **secondary — 58 mm Web-Bluetooth ESC/POS (`Potong Disini`)** printing label + receipt in 1 click (180-byte BLE chunks, 32-col preview). Not built: the A4 multi-up PDF fallback of DEC-224, an 80 mm renderer and a batch keep-alive (spec 03 §3). | P0 | Primary path (DEC-224 amendment): the outlet PC browser prints exact-size 100 mm PDFs to a USB/network thermal printer with no wrapper app; the 58 mm Web-Bluetooth roll works on Android/Chrome as the secondary path. |
| **PR-09** | **`Buat Pengiriman` Hub — Multi-Parcel Entry (`/kasir/multi`) & Quick Front-Desk Checker (`/kasir/cek-cepat`, `DEC-225`):** batch entry for resellers dropping multiple parcels at once (manual rows or Excel/CSV import up to 200 rows with per-row checks and a `Riwayat Massal` history, DEC-229), a zero-draft quick rate/volumetric checker for walk-in inquiries (recipient COD risk is checked in `Kiriman Satuan`, one click away from Cek Ongkir), and `Cek Resi` for INV/AWB/phone lookup. | P0 | Quick checks never pollute draft `INV` lists; 1-click converts a check into a real `INV`. |
| **PR-10** | **Per-Shift Cash Drawer Close:** records opening float, running cash vs non-cash totals, blind/guided physical cash count at close, and mandatory reason codes on variance. | P0 | Owner dashboard flags any non-zero shift variance immediately. |

### 3.3 Dual-Book Finance & Precision Mengantar Sync
| ID | Requirement | Pri | Acceptance Criteria |
|---|---|---|---|
| **PR-11** | **Super Admin Discount Rules:** per-outlet × courier/service integer `bps` rules with effective timestamps and audit reasons; every gerai starts at its courier's rule (`Diskon Mengantar − Margin GeraiExpress`: 25 % regular couriers, 10 % Pos at launch) and the requested discount stays within `min_discount_bps`…`max_discount_bps` of that courier (20–25 %, DEC-258, DEC-325) while cost always uses `min(assigned, observed)`. | P0 | Ceiling `max_discount_bps` = the courier's rule (a wider `Batas Khusus` is a deliberate, audited exception); each rule tracked `Belum diterapkan → Sesuai / Selisih` against observed Mengantar discount; customers always pay the publish tariff; no subsidy (DEC-226, DEC-230). |
| **PR-12** | **Precision Mengantar Financial Sync (`Keuangan`):** syncs `GET /invoices` (observed `typeAddBalance`, `typePayment`, `typeReconciliation`, `typeRefund`, `typeWithdraw`, plus bundle-observed `typeCorrection` and any future unknown types routed to `Selisih Sync`, alongside running `balanceAmount`), reconciles them 1:1 against local `INV` slugs, and handles `isPaid: false` unpaid orders via `POST /order/pay-unpaid` once top-up clears. | P0 | Local Mengantar Mirror balance matches `balanceAmount` from Mengantar; discrepancies or unknown invoice types surface in `Selisih Sync`. |
| **PR-13** | **Anti-Freeze Return Risk Reserve (`Saldo Aman`):** calculates estimated return-shipping exposure strictly for active `RTS` / disputed `INV`s without freezing unrelated funds, displaying the exact contributing `INV` list to the Owner. | P0 | Solves the #1 negative review pain across competing agent apps. |

### 3.4 Three-Way Masking, Contacts (`Pengirim` & `Penerima`), Pickup Manifest & Return Intake
| ID | Requirement | Pri | Acceptance Criteria |
|---|---|---|---|
| **PR-14** | **Dedicated Two-Submenu Contacts (`Kontak > Pengirim` & `Kontak > Penerima`):** separates walk-in senders & reseller store brands (`Kirim Sebagai`) from recipient address books (`area_id` + COD success/RTS counters). | P0 | 1-click auto-fill in POS from phone or name search. |
| **PR-15** | **Three-Way Masking with Outlet Pickup:** pickup is always the outlet's address; the owner enables masking and the allowed presets in `Pengaturan › Label & Privasi` (DEC-231); operators then choose 1 of the enabled presets (`Standar Gerai`, `Dropship Toko`, `Privasi Penerima COD`, `Full Nama Gerai`) with prohibited-goods acknowledgment and Super Admin per-outlet kill-switch. Masked and COD sends require a sender WhatsApp confirmed at the counter (`wa_verified_at`, operator click-to-chat confirmation; automated OTP is P2), new outlets get a `masking_daily_quota`, and every reveal of `true_sender` on an issued masked `INV` is audit-logged (ADR-0005). | P0 | True sender & recipient identities remain immutable in internal snapshots for returns/audits. |
| **PR-16** | **Courier Pickup Queues & Signed Handover Manifest:** groups `Siap Pickup` parcels per courier with the earliest booked pickup slot (time remaining) and vehicle hints, enforces barcode scan-into-sack validation (loud red alert on wrong courier), captures the courier signature (on screen, or a photo of the signed printed sheet), and supports `Diantar Sendiri ke Agen` fallback. | P0 | Provides hard handover evidence if a parcel goes missing before hub scan. |
| **PR-17** | **Mandatory Outlet Return Intake (`Meja Retur`):** scans arriving RTS AWBs, reveals `true_sender`, logs parcel condition + R2 photo, sends 1-click WhatsApp notice with a **4-digit pickup OTP**, and records final handover back to the sender/reseller. | P0 | Zero orphaned dropship returns at the outlet counter. |

### 3.5 Owner Summary & Analytics Home, Mini-Site (`*.geraimitra.com`), OpenAPI & MCP
| ID | Requirement | Pri | Acceptance Criteria |
|---|---|---|---|
| **PR-18** | **Gerai Admin Home (`Dashboard`):** displays KPIs (shipments, recorded paid vs unpaid INV, net profit, synced Mengantar balance & active COD) for a shadcn period filter (WIB presets plus calendar date range, default `7 hari terakhir`, DEC-221, `docs/visual/08` §1), a shipment chart (Non-COD vs COD, per hour for Hari ini/Kemarin, per day up to 92 days, per week beyond), a shipment history list with payment and delivery status, urgent action list, delivered count and RTS % per courier (the SLA of DEC-213 is not built: no promised delivery time is compared), top senders/resellers, and `<slug>.geraimitra.com` pre-booking share. | P0 | Cashiers visiting `/` see only operational counter tasks without profit/balance metrics. |
| **PR-19** | **Outlet Mini-Site (`<slug>.geraimitra.com`) + QR Pre-Booking + Privacy Tracking:** fast Indonesian SSR page with store info/map/WA, publish rate check, `Kirim dari Rumah` (`INV` QR generator with 48h draft TTL), and privacy-safe tracking (initials + city only; 4-digit recipient phone gate unlocks the full recipient name after delivery; no delivery note is shown, and the POD photo of DEC-207 is not built). | P0 | Anonymous tracking JSON never contains phone numbers, street lines, COD amounts, or POD URLs. |
| **PR-20** | **Proactive Exception & Claim Assistant:** buckets `Tidak Bergerak (48 jam–4 hari · 5–14 hari · 15–30 hari · >30 hari)`, `Gagal Antar`, `Selisih Berat / Cordest`, and per-courier claim countdown timers with uploaded claim evidence and the `Meja Retur` photo attached (no counter scale photo is captured), plus the per-courier deadline and Live Chat text for a Mengantar weight appeal. | P0 | Prevents missed courier claim windows (e.g., 2×24h damage / 3×24h lost). |
| **PR-21** | **Scoped OpenAPI 3.1 & Remote MCP Server:** Zod-validated endpoints from one route table (`/api/v1/*`, `/api/v1/openapi.json`, `/api/v1/docs`; built without `@hono/zod-openapi`) and Streamable HTTP MCP (`/mcp` & `<slug>.geraimitra.com/mcp`) authenticated via hashed, scope-limited `gx_live_...` keys (delivered in Milestone M5). | P0 | Enables e-commerce plugins, WhatsApp reseller bots, and owner AI assistants safely. |
| **PR-22** | **Customer-Facing Screen (`Layar Pelanggan`):** a second window/tab or a phone paired by QR shows only the locked quote, line items, total and the outlet QRIS — never net cost, margin or Mengantar balance. | P1 | Pairing is per shift; closing the shift unpairs it. |
| **PR-23** | **Sender Stamp Card:** outlet-funded loyalty per sender contact (e.g. 10 paid sends → one discount), recorded as an outlet promo, never as e-money or withdrawable value. | P2 | Counsel review before any cash-out variant. |
| **PR-24** | **Multi-Outlet Owner:** outlet switcher in the sidebar header and per-outlet vs aggregate KPIs (labelled) for one owner who is `gerai_admin` of more than one `tenants` row. | P2 | Each tenant keeps its own Mengantar seller account and `<slug>.geraimitra.com` (Scheme 1). |

---

## 4. Explicit Non-Goals (Initial Release)
- PPOB billers, pulsa/gaming top-ups, travel ticketing, or banking EDC hardware sales.
- Holding pooled public e-money outside Mengantar's official seller balance architecture.
- Super Admin operational impersonation of outlet cashiers.
- Marketplace drop-point receipts (no drop-point contract), QRIS soundbox hardware, and courier-branch deposit schemes.

Research traceability for every requirement: `docs/research/01-COMPETITOR-RESEARCH-AND-FEATURE-TRACEABILITY.md`.
