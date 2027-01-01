# 02 — Pricing, Volumetric Gram Math, Discounts & Risk Reserve (`geraiexpress-cfv2`)

This specification defines exact integer arithmetic for weights, customer tariffs, outlet net costs, COD gross-up, and return-risk reserves. There is no cashback (§2, DEC-325); the file keeps its
name so that older links work.

---

## 1. Integer Weight & Volumetric Calculation (`_gram`)

1. **Default & Bounds:** Counter and public inputs default to **`1000` grams** (`1.0 kg`), accepting `10` to `100,000` grams per parcel (further bounded per courier service in `courier_service_catalog`).
2. **Volumetric Weight in Grams:**
   - Regular divisor = `6000` (`4000` for JNE Regular and IDX Cargo per verified Mengantar help `5387484`).
   - When dimensions `L, W, H` (cm) are supplied:
     `volumetric_weight_gram = ceil((L * W * H * 1000) / volumetric_divisor)`
   - Raw billable basis: `raw_weight_gram = max(actual_weight_gram, volumetric_weight_gram)`.
3. **Courier Rounding Tolerance & Exact Upstream `weight` Dispatch:**
   - Each courier defines `rounding_tolerance_gram` (verified against live Mengantar production `/order/estimate` 2026-11-26, `docs/evidence/TASK-604/mengantar-prod-checks-2026-11-26.md`: `300` g for JNE, SiCepat, iDexpress, JT, Lion Parcel, Anteraja, Pos Indonesia; `299` g for SAP Express and SPX Express because both step to 2 kg starting at `1.30 kg`; Lion Parcel steps at `1.31 kg`, so `300` g is the safe integer ceiling).
   - For `raw_weight_gram >= 1000`: if `raw_weight_gram % 1000 == 0`, `billed_kg = raw_weight_gram / 1000`; else if `(raw_weight_gram % 1000) <= rounding_tolerance_gram`, `billed_kg = floor(raw_weight_gram / 1000)`; else `billed_kg = ceil(raw_weight_gram / 1000)`. Both Mengantar `/order/estimate` and `POST /order` send this exact integer `billed_kg` so upstream rounding ambiguity cannot create surprise weight surcharges.
   - Sub-kilogram parcels (`raw_weight_gram < 1000`): for explicit sub-kg services (`route_min_weight_gram < 1000`), send `raw_weight_gram / 1000` decimal kg; for standard 1 kg-minimum couriers (`route_min_weight_gram == 1000`), send integer `billed_kg = 1`. *(Live 2026-11-26 note: `iDexpress` exposes a `<= 500 g` `iDlite` tier with a 10% discount under the `iDexpress` key vs 30% on `>= 1 kg`, so `iDexpress` stays at `1000 g` minimum until `iDlite` has separate discount verification.)* Upon creation, provider echo `WEIGHT` is recorded in `provider_echoed_weight_kg_text` for reference only; a different billed weight surfaces at finance sync as `debit_differs` or `cod_credit_differs`.
   - Exception: Lion Minipack at the counter sends the parcel's own weight up to 300 g (DEC-273).
   - **Billed weight on screen and paper:** `Tagih` / `Berat ditagih` shows `billed_kg` (`provider_weight_kg_text`), the weight the price is made of and the resi is ordered with: the counter, the customer display, the mini-site, the public MCP and the label or receipt. `billable_weight_gram` (before the courier's rounding) stays the basis of weight limits and pickup volume.
4. **Cargo Service Isolation (`NON_COD` Only at Launch):**
   - Cargo rows (`JNECargo`, `SiCepatCargo`, `SapCargo`, `iDexpressCargo`) read **only** cargo-specific provider fields (`cargoPrice`, `cargoDiscount`, `cargoEstimatedSpecialPrice`, `minimumWeightCargo`), require `cargoEstimatedPrice == cargoPrice`, and dispatch with base courier + `orders[].cargo: true`. When the estimate carries `minimumWeightCargo` (kg) and the weight sent is below it, the service is unavailable (`Kargo kurir ini mulai N kg.`); a missing value means unknown and only the 5 kg rule applies.
   - **Cargo COD Exclusion:** because `SapCargo` is officially Non-COD only and cargo COD fee deltas in Mengantar public responses remain unverified (device-local research note `geraiexpress-mengantar-public-api.md`), all cargo services are quoted and dispatched **strictly as `NON_COD`** until authenticated sandbox cargo COD read-back evidence is established.
5. **Advisory Help-Centre Weight Limits (`advisory_max_weight_gram`, FACTS-11, control migration `0030`):**
   - Separate from hard Public API weight caps (`max_weight_gram`, which still block quoting with `available = false`), `courier_service_catalog.advisory_max_weight_gram` stores the nullable maximum weight in grams published in Mengantar's public help centre (articles `5387484` and `5502313`, read `2026-12-25`). Services without a published maximum stay `NULL` and show no warning.
   - **Seeded values:**
     - Regular (help `5387484`): `JNE`, `SiCepat`, `Sap`, `iDexpress`, `JT`, `pos`, `spx` = `50,000` g (50 kg); `lion` = `100,000` g (100 kg); `anteraja` = `30,000` g (30 kg).
     - Cargo (help `5502313`): `JNECargo` (JTR) = `30,000` g (30 kg), `SiCepatCargo` (Gokil) = `50,000` g (50 kg), `iDexpressCargo` (IDX Kargo) = `70,000` g (70 kg).
     - `NULL` (unpublished): `SapCargo` (article `5502313` states regional minimums only), `JTEco`, `SAPLite`, `ninja`.
   - **Comparison basis & non-blocking UX:** evaluated against the same `billableWeightGram` (`raw_weight_gram = max(actual_weight_gram, volumetric_weight_gram)`) used by the hard `max_weight_gram` check, because help article `5387484` specifies couriers take the greater of actual mass and volumetric weight before applying weight limits. When an available service has `advisory_max_weight_gram IS NOT NULL` and `billableWeightGram > advisory_max_weight_gram`, the quote card carries `advisoryMaxWeightGram` and `weightAdvisory = "Panduan Mengantar: maksimal N kg untuk layanan ini. Pastikan ke kurir sebelum menerbitkan."`. At or below the limit (`billableWeightGram <= advisory_max_weight_gram`), on unavailable cards, or when `advisory_max_weight_gram IS NULL`, `weightAdvisory` is `null`. The service remains selectable and freezable (e.g. Anteraja warns between `30,001` g and `50,000` g and blocks above `50,000` g per its hard API cap).
   - **Surface coverage:** carried on `/api/app/quotes`, `/api/app/quotes/freeze`, `/api/app/shipments/:slug/requote`, and `/api/v1/quotes` / `/api/v1/shipments` (via shared `cashierCard`/`ownerCard`, never exposing cost or margin to `cashier` or keys without `finance:read`). Paket Massal row checks still enforce hard `max_weight_gram` limits and leave rows above `advisory_max_weight_gram` as `ready`; row-level advisory notes are not persisted in `bulk_import_rows`.

---

## 2. Three Separated Commercial Instruments

**The rule in one line (DEC-325):** `Diskon Mengantar − Margin GeraiExpress = Diskon Gerai`, per courier. The result is
the start of a new gerai and its ceiling. "Cashback ongkir" in the courier market is this same discount: Mengantar takes
it off the debit at once, so nothing is paid back later and the console never says cashback.

| Instrument | Owner | Beneficiary | Integer Formula |
|---|---|---|---|
| **1. Base Outlet Discount (`gerai_discount_bps`)** | **Super Admin** (per outlet × courier/service) | **Outlet** (lowers outlet shipping cost) | `assigned_bps` is the **requested** discount (≤ `max_discount_bps`, §2.1); the cost of a shipment (`effective_gerai_cost_idr`, `Biaya Gerai`) is always `provider_net_shipping_idr`, what Mengantar takes, so a requested rate never changes it (no subsidy, DEC-226/230; DEC-379). `gerai_shipping_cost_idr` (the **commercial estimate** `M`) = `provider_net_shipping_idr` when `assigned_bps >= provider_observed_bps`, else `publish_shipping_idr - floor(publish_shipping_idr * assigned_bps / 10000)`. |
| **2. Counter Packing Add-On (`packing_addon_idr`)** | **Gerai Admin** (shop cardboard/bubble catalog) | **Outlet 100%** (stays in shop cash drawer) | Added as an explicit receipt line item; never sent to Mengantar. |
| **3. Counter Promo / Voucher (`promo_discount_idr`)** | **Gerai Admin** (outlet-funded only at launch; platform-funded campaigns are deferred until a settlement ledger exists) | **Walk-in Sender / Reseller** | Subtracted from the counter part only; capped so `counter_due_idr >= 0` **before** it is stored (`V <= P + I0 + K + S` for `none`, `V <= K + S` otherwise). Also carries the price difference the gerai owner chooses to bear for an INV already paid (spec 03 §1.1). |

> **Observed Discount & Provider Cost Precedence:** On Mengantar's seller `/order/estimate`, `estimatedSpecialPrice` includes `codFee`. Thus `provider_net_shipping_idr = estimatedSpecialPrice - codFee` (an **exact integer**, stored as-is). `provider_observed_discount_bps = floor((publish_shipping_idr - provider_net_shipping_idr) * 10000 / publish_shipping_idr)` is a **lossy display/control value** (raw `discountPercent` is stored separately for audit). When `assigned_bps >= provider_observed_bps`, `gerai_shipping_cost_idr = provider_net_shipping_idr` (the exact integer — never re-derived from bps); bps arithmetic is used only when the assigned rate is lower. **All money flows and margins in §3 use the provider amount `N = provider_net_shipping_idr`**, because that is what Mengantar actually debits; `M` is shown only as the Super Admin's commercial reference and the gap `M - N` as `Selisih tarif` (§2.1). Once DEC-226's provider-enforced target is active, Mengantar bills the assigned rate, so `N = M` by construction. Regression example (TASK-107): `P = 12000`, provider net `9599` → observed bps `2000`; with assigned bps `2000` the cost is **Rp9.599**, not Rp9.600. `provider_reconciled_cost_idr` records actual billed truth once synced from `GET /invoices`. See §2.1 for what the assigned rate means under Scheme 1.

### 2.1 Discount control and verification (DEC-226, DEC-230)

- **Who decides:** Super Admin sets `assigned_bps` per gerai × courier/service within the platform band
  `platform_pricing_policy.min_discount_bps` … `max_discount_bps` (`2000 / 2000 / 2500` =
  20 % min and start, 25 % ceiling: DEC-258, start lowered by DEC-379). Per-courier bands in `courier_discount_policy`
  are seeded from `partner_discount_schedule` (`max = master − margin`: `2500` bps / 25 % for regular couriers,
  `1000` bps / 10 % for `pos`; `default = min(platform.defaultBps, max)`; `min = min(platform.minBps, target)`) so manual edits cannot accidentally erode the 5 %
  platform spread unless Super Admin explicitly widens a courier band in `Aturan Diskon` (`Batas Khusus`). Every new gerai starts at
  the courier default (`20%` regulars, `10%` Pos) on approval and then follows its account; more is asked for by hand, up to the
  ceiling. The ceiling limits requests only: an account that already gets 30 % is taken as it is.
- **One save per courier (DEC-325):** `Ubah Aturan` stores the Mengantar discount, the margin and the band that follows
  (`max = master − margin`, `default = min(platform.defaultBps, max)`, `min = min(platform.minBps, max)`) in one batch with one audit row, so a lower
  Mengantar discount can never leave the old ceiling behind. Running gerai rules are kept; the answer carries
  `aboveTarget`, the active services now above the new `Diskon Gerai`, and `Diskon per Gerai` lists them under
  `Margin kurang` (`marginSql`; regular services only, never a gerai on its own Mengantar account). A new platform
  minimum moves every band that follows its rule. `Batas Khusus` is the deliberate exception; its reset returns to the courier's rule, and to the platform band only without a rule. Every `Ubah Aturan` of a courier replaces its `Batas Khusus` with the band of the rule, also when only the promo changes; the dialog says so. The audit row is written inside the batch from the stored rows: `from` is the rule and band this save replaced, `to` the band it stored, and the answer carries the stored band. Known limit: a `Batas Khusus` that changes only the minimum (lower, higher or pinned at the rule) and equals the band of the rule under some platform minimum moves with the next platform minimum (the floor only).
- **Immediate onboarding sync & Cargo adoption (DEC-258):**
  - **Partner seller (`connected`):** right after `provisionSeller` or `reconcileRegistration` saves the seller key,
    best-effort `verifyTenantDiscountsNow` runs one `observeRates` check: every service it reads follows the account and is
    `Sesuai` with daily checks (DEC-379); a service it could not read keeps the seeded default and is checked again.
  - **Cargo services:** follow the account like every other rule nobody set by hand (DEC-379, replaces the cargo-only
    adoption below the ceiling of DEC-258).
  - **BYOK existing account (`byok_connected`):** right after `connectByok` saves the key, rate-limited best-effort
    `syncDiscountsFromMengantar` (`actor_type = 'system'`) automatically adopts the existing Mengantar account's actual
    per-expedition discounts as `Sesuai`.
- **How it reaches Mengantar:** no public API exists (sandbox docs checked 2026-11-15). Mengantar applies the change
  from its own system to the seller account, normally within **1 hour** (owner, 2026-11-15). Each rule change records
  `requested_at` and appears in the Super Admin request list (`apply_channel = mengantar_team`); when an endpoint
  appears, `apply_channel = partner_api` and the same rule is pushed automatically. Nothing else changes.
- **Expected lead time:** `platform_pricing_policy.apply_sla_minutes` (default `60`). Until it passes, a mismatch is
  normal (`Belum diterapkan`); the verifier checks at `requested_at + 15 min`, `+ 60 min` and `+ 120 min`, then daily.
- **Observed discount, per service class:** regular services use `discount + discountExtra` over `price` (or
  `discountPercent + discountExtraPercent`); cargo services use the cargo fields only (`cargoDiscount / cargoPrice`,
  §1 item 4). When Mengantar supplies `discountPercent` (or `cargoDiscountPercent`) and `round(price × percent / 100)`
  agrees with the observed Rupiah discount within ±1 Rp rounding, `observed_bps` snaps to the exact declared percent
  (`round((base + extra) × 100)`) so dynamic per-expedition discounts on small tariffs never drift by ±1 bp; any larger
  gap falls back to `floor(discount × 10000 / price)` so real discrepancies are never masked. Mengantar v2.0.0 may add
  an extra promo (`discountExtra`, e.g. 5 %) on top of the seller rate; `estimatedSpecialPrice` already nets both, so
  `N` is unchanged, and counting the extra keeps a promo from turning a rule `Selisih` (DEC-238). When the seller rate
  alone already equals the rule, the promo comes on top of it: the rule is open with cause `promo_ekstra` (below), which
  is not work. `raw_discount_percent` stores `"20+5"` when an extra applies.
- **Verification states** (scheduled checks above plus every quote; tolerance `|assigned − observed| ≤ 1` bp):

  | From | Condition | To |
  |---|---|---|
  | (rule saved, `requested_at` set) | — | `Belum diterapkan` |
  | `Belum diterapkan` | within tolerance | `Sesuai` (`verified_at`) |
  | `Belum diterapkan` | different after `2 × apply_sla_minutes` (default 120 min) | `Selisih` (told once, see Alert) |
  | `Sesuai` | outside tolerance (drift either way) | `Selisih` |
  | `Selisih` | within tolerance again | `Sesuai` |
  | any | Super Admin edits the rule | `Belum diterapkan` (new `requested_at`) |

  Observations are always recorded as-is; a state never rewrites provider data.
- **Cause of an open rule** (`discountCause`, `pricing/rules/causes.ts`; read-only, first match wins): `akun_sendiri`
  (`byok_connected`) → `belum_terhubung` (any state except `connected`) → `tidak_dilayani` (`is_offered = 0`, no work) → `belum_terbaca` (`observed_bps` NULL) →
  `promo_ekstra` (regular services only: observed − assigned equals the courier's `extra_promo_bps`, above 0, within 1
  bp) → `lebih_rendah` → `lebih_tinggi` → `menunggu_cek` (equal, not verified yet). `promo_ekstra`, `akun_sendiri` and
  `menunggu_cek` are not work. One count (`discountCounts`: active gerai, active services, never the demo gerai) feeds
  Ringkasan, Kesehatan, Pengawasan, `Tarif` and `discount_overdue`, so a figure equals the list it opens.
- **Request to Mengantar:** only `lebih_rendah` and `lebih_tinggi` can be asked for; the prepared message holds the unsent
  `lebih_rendah` rows (of the search, when one is typed), a `lebih_tinggi` row only when picked. After the TOTP step-up
  only the picked rows that are still open come back. `Tandai Sudah Dikirim` (`owner_recent` + reason) sets
  `request_sent_at`, `resend: true` renews it, and the audit row names the rules really marked (at most 500 a request).
  `request_sent_at` is cleared when a rule becomes `Sesuai` and when a `Sesuai` rule drifts.
- **Alert:** a change of state only leaves `alerted_at` NULL; after each verifier run one `discount_selisih` covers all
  open `Selisih` rules of connected gerai with `alerted_at` NULL, and sets it only when the alert was sent or logged. A
  drift found by a quote is therefore told by the next run, and a suppressed alert is tried again.
- **Unread:** a check that could not read says why (no key, key rejected, no pickup area, Mengantar did not answer,
  service not offered on the test route). An unanswered estimate is `503`, never `belum terhubung`. A recheck of a gerai
  that is not active, or of the demo gerai, is refused with the reason (`DISCOUNT_NOT_READ`): the verifier never reads
  them. A run counts only the gerai whose check finished; the others stay due.
- **Money:** every flow and margin uses the provider net `N` that Mengantar actually charges (§3), so a rule not yet
  applied never inflates profit; `M − N` is shown as `Selisih tarif` for information only, never booked.
- **Customers:** walk-in senders always pay the normal publish tariff `P`; the discount is GeraiExpress's selling
  value to the gerai and is never shown on customer screens, receipts or the mini-site (DEC-205, DEC-230).
- **Next pickup:** every card carries `nextPickupAt` (ms, no money, so a Kasir gets it too): the slot an issue now would
  book, `null` for `Antar ke agen` and unavailable cards. SPX without an open slot and Pos Indonesia without the outlet's
  map position are unavailable before the sale (spec 04 §1).
- **Unread rate:** when the estimate for a weight failed, only the cards of that weight are unavailable (`Tarif kurir ini
  belum bisa diambil. Tekan Hitung Ulang.`) and freezing one answers `502 PROVIDER_UNAVAILABLE`, never `409`. The
  two public lists (mini-site, `quote_public_shipping_rates`) say that some rates could not be read and crown nobody; with
  no rate at all, also for a gerai without a usable key, both say `Tarif belum bisa diambil. Coba lagi sebentar lagi atau
  tanya gerai.` (`PROVIDER_UNAVAILABLE`), naming neither Mengantar nor the key, and never "no courier serves this route".
  In Paket Massal a COD estimate that failed for a moment (no answer, `5xx`, `429`) leaves the row waiting for the next
  run; any other `4xx` or a missing `codFee` marks that row only.
- **Badges:** `Termurah` is the lowest amount paid: shipping, plus the COD fee on `cod_all_in`. With two or more cards and
  one equal value nobody gets the badge. `Cair Terbesar` exists only where the sender is paid (never on `dfod`).
- **Estimate keys (DEC-238):** a `courier=all` estimate answers `SAP`/`SAPCargo` for the `Sap` services (normalised in
  the tenant object), `JTEco` next to `JT` on routes with a J&T ECO tariff (booked as `courier: "JT"` + `eco: true`,
  never with cargo or DG), and `SAPLite` (catalogued inactive: the Public API cannot book it).
- **Courier limits (DEC-238, catalog data):** COD amount max Rp2.000.000 for Sap, Anteraja, Pos and Rp5.000.000 for the
  others (checked on the final COD amount `C`); COD min Rp10.000 for Lion, Rp1.000 otherwise; Anteraja, Pos and SPX
  need a non-COD goods value of Rp1.000–Rp10.000.000 and at most 50 kg; J&T at most 50 kg; dangerous goods only
  SiCepat (HALU) and iDexpress regular. A card outside a hard limit is shown unavailable with the Indonesian reason before
  any dispatch; published help-centre maximums that differ from or supplement the Public API hard caps are stored separately
  in `advisory_max_weight_gram` (§1 item 5) and warn without blocking. Pos Indonesia COD additionally needs a delivered rate ≥ 82 % (rolling 21–60 days, all couriers): a
  create-order `403` with `status` `new_seller | insufficient | blocked` is explained with `deliveredRate` vs 82 % and
  hides COD Pos from quotes for 24 h (`tenant_courier_prefs.cod_blocked_*`); non-COD Pos stays available.
- **Guards:** `min_discount_bps <= assigned_bps <= max_discount_bps` is the only validation on saving a rule. The requested value may differ
  from what Mengantar currently gives in any state; cost and flows use `N` (§2 table,
  §3), so no subsidy is ever booked.
- **Rules follow the Mengantar account (DEC-379):** a rule nobody set by hand (`updated_by = 'system'`: seeded at approval,
  or pulled) takes every percentage a check or a quote reads, up or down, and is `Sesuai`. The seeded default only stands
  until the first reading. A later change of the account leaves one audit row by the system. A rule an admin sets
  (`Ubah`, `Samakan dengan Aturan`) is a request to Mengantar: it keeps its value and goes through the states below;
  `Tarik dari Mengantar` makes it follow again.
- **Flat rates are no discount (DEC-379):** on some routes JNE, SiCepat, SAP and AnterAja answer a flat rate
  (`isFlat: true`, `discountPercent: 0`) with a fixed amount off instead of the account's percentage. Such a row never
  sets `observed_bps`, neither from a check nor from a quote; the checks read the percentage on a route without flat
  rates. An answer without the flag counts as flat at 0 % with an amount. Flat rates are not shown or stored: `Modal` of
  the quote is what Mengantar takes, without a percentage. A service with only a flat rate on every test route keeps its
  last value and says `Hanya tarif flat di rute uji`.
- **Not served (DEC-379):** `is_offered = 0` when Mengantar refuses a service from the gerai's pickup point on every test
  route (own area, a hub, the far route, all answered). The percentage it declares for such a service (J&T ECO 10 %) is
  stored as observed; the cause is `tidak_dilayani`, which nobody has to act on. A check or a quote that finds a price
  sets it back to `1`; a route without an answer changes nothing. J&T ECO is left out of the answer where it has no
  tariff; missing on every test route counts as refused (DEC-396).
- **Not served is no row (DEC-396):** Detail Gerai, `Diskon per Layanan` and `Ekspedisi Aktif` leave such a service out and
  name it in one line; Kasir leaves out what Mengantar does not list for the route (`notServed: "absent"`) and names what
  it refuses (`"refused"`) in one line. The stored rule stays, so the service returns by itself once Mengantar serves it.
- **Adopt from Mengantar (`Tarik & Terapkan dari Mengantar`, DEC-255 amends DEC-233):** for a gerai with a connected
  seller key, Super Admin can read the live per-service discount from that gerai's Mengantar account and adopt it
  (`POST /api/owner/tarif/gerai/:tenantId/tarik-mengantar`, `owner_recent` + reason, 6 per minute per admin, audit
  action `pricing.sync_from_mengantar`). Each service with a usable observation gets `assigned_bps = observed_bps` and
  state `Sesuai`; services without one are skipped and keep their rule. Because Mengantar discounts are dynamic and
  differ per expedition, adopted values (0–10000 bps) are stored as-is — including values outside the locked
  courier/platform band (covered by `apps/worker/test/pricing/rules.test.ts`). A later manual edit of such a rule remains
  validated against the courier/platform band (`422 DISCOUNT_OUT_OF_BAND`), at the commit of the save, so a
  ceiling lowered in the meantime holds; a refused save writes no audit row.

### 2.2 Partner Master Discount Schedule & 500 bps Margin Split (`ongkirich`, DEC-256)

Owner-recorded baseline shipping discount schedule granted by Mengantar to partner `ongkirich` (2026-11-27), together with the target commercial split: **GeraiExpress retains `500 bps` (5%)** as partner revenue share and passes the remainder to the gerai/seller.

| Courier (`courier_code`) | Mengantar Partner Master Rate | Extra Promo Note | Target Platform Margin (`_bps`) | Target Gerai / Seller Discount (`_bps`) |
|---|---:|---|---:|---:|
| **SPX Express** (`spx`) | `30% + 5%*` (`3000 + 500`) | `*5%` extra discount for SPX | `5%` (`500`) | `25%` base (`2500`) + `5%*` extra (`30%` effective while promo active) |
| **J&T Express** (`JT` / J&T EZ) | `30% + 5%*` (`3000 + 500`) | `*5%` extra discount for J&T EZ | `5%` (`500`) | `25%` base (`2500`) + `5%*` extra (`30%` effective while promo active) |
| **Anteraja** (`anteraja`) | `30%` (`3000`) | — | `5%` (`500`) | `25%` (`2500`) |
| **Lion Parcel** (`lion`) | `30%` (`3000`) | — | `5%` (`500`) | `25%` (`2500`) |
| **iDexpress** (`iDexpress`) | `30%` (`3000`) | Standard `>= 1 kg` (live `<= 500 g` `iDlite` observed at `10%`) | `5%` (`500`) | `25%` (`2500`) |
| **SAP Express** (`Sap`) | `30%` (`3000`) | — | `5%` (`500`) | `25%` (`2500`) |
| **SiCepat** (`SiCepat`) | `30%` (`3000`) | — | `5%` (`500`) | `25%` (`2500`) |
| **Pos Indonesia** (`pos`) | `15%` (`1500`) | Below default `2000 bps` platform floor; requires per-courier `courier_discount_policy` floor `<= 1000 bps` | `5%` (`500`) | `10%` (`1000`) |
| **JNE** (`JNE`) | `30%` (`3000`) | Standard percentage routes (flat-discount routes observed live on specific lanes) | `5%` (`500`) | `25%` (`2500`) |

> **Enforcement boundary:** Under Scheme 1 (`DEC-203`), this split takes commercial effect only once Mengantar provisions sub-seller accounts at the target gerai rate and settles the `500 bps` partner spread to `ongkirich`. Until then, all GeraiExpress accounting flows continue to use actual provider net `N` (`§2.1`, `§3`), never booking an uncollected spread.

---

## 3. Collection Modes and Exact Money Flows (DEC-220, DEC-225)

### 3.1 Symbols (all integer IDR; `NULL` never coerced to `0` in storage)

| Symbol | Column | Meaning |
|---|---|---|
| `P` | `publish_shipping_idr` | Mengantar publish tariff charged to the customer for shipping |
| `N` | `provider_net_shipping_idr` | Exact provider shipping charge for this seller (`estimatedSpecialPrice - codFee` of the **final** estimate, §3.3) — used in every flow and margin |
| `M` | `gerai_shipping_cost_idr` | Super Admin commercial estimate (§2); display/guard only, never used in money flows |
| `I` | `insurance_fee_idr` | `NULL` until a verified provider field exists; formulas use `I0 = I ?? 0` and receipts print `—` when `NULL` |
| `F` | `cod_service_fee_idr` | Integer `codFee` from the **final** seller estimate whose `COD_AMOUNT` equals the create-order `COD` (§3.3 quote passes) |
| `K` | `packing_addon_idr` | Outlet packing add-ons, paid at the counter, outlet-kept |
| `S` | `counter_service_fee_idr` | Optional outlet service fee (`Biaya Layanan Loket`), a **separate disclosed line**, never added to `P` (DEC-205 stays intact: `P` is always the publish tariff) |
| `V` | `promo_discount_idr` | Counter promo, outlet-funded at launch, capped so `counter_due_idr >= 0` |
| `G` | `cod_goods_amount_idr` | Goods amount the courier collects on COD Barang (`0` for Non-COD and DFOD) |
| `D` | `declared_value_idr` | Declared goods value: the basis of Mengantar's compensation, at no extra charge (independent of `G`; Non-COD only) |

### 3.2 `cod_fee_mode` (one canonical enum, stored in `quote_snapshots` and `shipments`)

`none` (Non-COD) · `buyer_bears_fee` · `sender_bears_fee` · `cod_all_in` · `dfod` (COD Ongkir). The same enum is used
in the POS, OpenAPI (`POST /api/v1/quotes`, `/shipments`) and MCP tools.

### 3.3 Exact flows per mode

| Mode | Counter due now (`counter_due_idr`) | Courier collects (`cod_collection_total_idr`) | Mengantar seller COD credit (`expected_provider_cod_credit_idr`) | Sender payable (`sender_cod_payable_idr`) | Outlet margin (accrued) |
|---|---|---|---|---|---|
| `none` | `P + I0 + K + S - V` | `0` | `0` (debit `N + I0` instead) | `0` | `(P - N) + K + S - V` |
| `buyer_bears_fee` | `K + S - V` | `G + P + I0 + F` | `G + P - N` | `G` | `(P - N) + K + S - V` |
| `sender_bears_fee` | `K + S - V` | `G + P + I0` | `G + P - F - N` | `G - F` | `(P - N) + K + S - V` |
| `cod_all_in` | `K + S - V` | `G` | `G - F - N - I0` | `G - P - I0 - F` | `(P - N) + K + S - V` |
| `dfod` | `K + S - V` | `P + I0 + F` | `P - N` | `0` | `(P - N) + K + S - V` |

- **Seller credit rule (all COD modes):** `expected_provider_cod_credit_idr = cod_collection_total_idr - (N + F + I0)`, i.e.
  Mengantar's `COD_AMOUNT − estimatedSpecialPrice` (which already contains `F`) minus insurance. Identity for every COD
  mode: `seller credit − sender payable = P − N` (the outlet's shipping spread); with `N = M` this equals `P − M`.
- **Seller credit vs sender payable are different numbers.** Mengantar credits the outlet's seller balance
  (`expected_provider_cod_credit_idr`, later `reconciled_provider_cod_credit_idr` from `typeReconciliation`
  `subItem.amount`). The outlet then owes the walk-in sender `sender_cod_payable_idr` and keeps the rest (its shipping
  spread). The sender payout is recorded in the counter book when the outlet actually pays the sender
  (`counter_receipts.event = 'sender_cod_payout'`).
- **Guard for `cod_all_in`:** reject the quote when `G < P + I0 + F + 1000` (`COD all-in tidak cukup menutup ongkir dan
  biaya COD`). Never store a negative payable.
- **Bounds:** `G` for COD Barang `Rp10.000–Rp5.000.000`. `D`: Rp0–Rp999.999.999 on Non-COD; Anteraja, Pos and SPX
  accept only Rp1.000–Rp10.000.000, and above it only their cards are unavailable (DEC-238). The two public price checks (mini-site `Cek Ongkir`, `quote_public_shipping_rates`)
  send `D = 1000`, so these three are listed at their counter price with a note; the value is never stored and never
  reaches the estimate. The counter, freeze, Paket Massal and `/api/v1` keep the refusal at `D = 0`.
- **Service fee `S`:** `0` by default; when the outlet enables it, `Rp1.000–Rp200.000`, allowed on `none` and `dfod`
  (paid at the counter), not on COD Barang modes. Printed as its own line `Biaya Layanan Loket`.
- **DFOD:** `G = 0`; the counter shows `Ongkir dibayar penerima saat paket tiba`; uninsured DFOD carries minimal loss
  coverage (`1x ongkir`) — shown as a notice at the counter, because no goods value is recorded at Mengantar.
- **Quote passes (`codFee` depends on `COD_AMOUNT`):**
  1. Pass 1 — Non-COD estimate (no `COD_AMOUNT`) gives `P` and `N` for every courier card.
  2. Fixed collection modes (`sender_bears_fee`: `C = G + P + I0`; `cod_all_in`: `C = G`): one COD estimate with
     `COD_AMOUNT = C`; its `codFee` is `F`.
  3. Fee-inclusive modes (`buyer_bears_fee`: base `B = G + P + I0`; `dfod`: `B = P + I0`; `C = B + F`): estimate at
     `COD_AMOUNT = B` to get `F0`, take the solved share `F = round(F0 × B / (B − F0))`, and re-estimate at `B + F`
     until the answer equals the `F` that was sent; otherwise the answer becomes the next `F` (at most 6 estimates;
     Mengantar's 3.33 % fee needs two or three). Only an exact answer is accepted. If it is still changing, the quote
     fails with `COD_FEE_UNSTABLE` (`Biaya COD berubah, ulangi cek ongkir`) — never guess.
  4. The **frozen** quote stores `F`, `N` and `C` from the **final** estimate, whose `COD_AMOUNT` equals the create-order
     `COD`. Create-order always sends that frozen `C`; it never re-derives it.
  5. After create, the order's raw `COD_FEE` text is compared with `F`; a difference of 1 Rupiah or more marks the INV
     `quote_drift` for reconciliation (spec 09), without cancelling or re-sending the order.

### 3.4 Worked examples (P = 12.000, N = 9.600, I = NULL, F = 5.560 for every mode for readability, K = 3.000, S = 0, V = 0, G = 150.000)

| Mode | Counter due | Courier collects | Seller credit (expected) | Sender payable | Outlet margin |
|---|---:|---:|---:|---:|---:|
| `none` | 15.000 | 0 | — (debit 9.600) | 0 | 5.400 |
| `buyer_bears_fee` | 3.000 | 167.560 | 152.400 | 150.000 | 5.400 |
| `sender_bears_fee` | 3.000 | 162.000 | 146.840 | 144.440 | 5.400 |
| `cod_all_in` | 3.000 | 150.000 | 134.840 | 132.440 | 5.400 |
| `dfod` | 3.000 | 17.560 | 2.400 | 0 | 5.400 |

Reconciliation check for every COD row: `seller credit − sender payable = P − N = 2.400` (outlet shipping spread).
In production `F` differs per mode because `COD_AMOUNT` differs; unit tests (TASK-107) cover both this fixture and a
per-mode fee fixture. Second fixture for a rule not yet applied at Mengantar (DEC-230): assigned `2500 bps` (requested 25 %) while
Mengantar still gives `2000 bps` → `M = 9.000`, cost and flows still use `N = 9.600`;
`Estimasi Laba` shows `5.400`, the rule shows `Belum diterapkan`, and `Selisih tarif` shows `M − N = −600` as
information only (never booked).

### 3.5 Profit labels (spec 09)

- **`Estimasi Laba` (accrued):** the outlet-margin column above, available from issue time, regardless of whether the
  counter part is paid.
- **`Laba Kas` (cash-realized):** one predicate for every mode (spec 09 uses the same): counted only when
  (a) `counter_payment_status IN ('paid','not_required')` **and** (b) the provider side is reconciled —
  `provider_reconciled_cost_idr IS NOT NULL` for `none`, `reconciled_provider_cod_credit_idr IS NOT NULL` for COD modes.
  Value: `none` → `counter_due_idr − provider_reconciled_cost_idr`, where `provider_reconciled_cost_idr` is the **total** Mengantar debit for that INV (shipping **plus** insurance, from `/invoices`); with the fixture and `I = 1.000`: `16.000 − 10.600 = 5.400`; COD → `(reconciled_provider_cod_credit_idr −
  sender_cod_payable_idr) + K + S − V`; in both cases **minus what Mengantar has already taken** (below). Provider reconciliation alone never implies that an unpaid counter customer has
  paid. Dashboards show `Estimasi Laba` and `Laba Kas` as **two separate numbers**, never summed.
  - **Taken by Mengantar:** cleared return shipping (`reconciled_extra_adjustment_idr`) and cleared `penyesuaian` debits of
    the INV, read from the invoice mirror, each invoice once, whether or not its `Selisih` row is closed. Example: 15.500
    paid − 10.000 shipping − 9.000 return − 20.000 weight = `−23.500`. On an unpaid INV they wait for the payment. A debit
    that is not cleared is in Saldo Aman (§4), never here.
  - **One invoice, several INVs:** each INV takes its own order lines, only when every line names an order and has an
    amount and the lines add up to the invoice (or Mengantar sent no total for it). Otherwise the split is unknown and so is the Laba Kas of those INVs
    (`NULL`, `Rincian potongan Mengantar belum diketahui`); it is never guessed. `reconciled_extra_adjustment_idr` is then
    `NULL` too, never the sum of the known parts.
  - **Returned, lost or courier-cancelled COD without a COD credit, once it has a return or `penyesuaian` debit or an early payout:**
    `K + S − V − sender_cod_paid_idr − debits`. The sender paid only `K + S − V` at the counter and is owed nothing, because no
    COD came; a payout the owner made before the COD arrived (`Bayar Lebih Dulu`) is money the counter no longer has, also when
    Mengantar bills no return (SPX, §4). The list names it: `COD sudah dibayar ke pengirim Rp 500.000`.
  - **An approved claim credit is not added back.** No owner decision covers it (open).
  - An INV without a value waits for reconciliation (`cashProfitPending`), except a returning, returned, lost or courier-cancelled COD INV
    without a COD credit, without any debit (a debit with an unknown split is one) and without an early payout: it has its own count (`cashProfitReturned`) and reads
    `Retur, COD tidak cair`, `Hilang, COD tidak cair` or `Dibatalkan kurir, COD tidak cair`.
  - One SQL constant (`CASH_PROFIT_SQL`) gives the figure on Beranda, Keuangan, Laba per Kiriman, its CSV and API v1. The
    list and the CSV name each deduction. `Estimasi Laba` does not change.

## 4. Non-Freezing Return Risk Reserve (`Saldo Aman`)

Instead of locking an outlet's entire balance when one parcel enters return:

```text
Active_Return_Exposure_Idr  = SUM(publish_shipping_idr + estimated_courier_return_fee_idr)
                              for shipments in ('rts_in_transit', 'undelivery_hold'), and for 14 days those in
                              ('provider_returned', 'rts_at_gerai', 'rts_returned_to_sender'),
                              without a cleared return debit in /invoices, courier SPX excluded

                            + SUM(return debits in /invoices that Mengantar has not taken yet)
                              for shipments the estimate above does not cover

Active_Dispute_Exposure_Idr = SUM(pending_weight_or_cordest_diff_idr)
                              for `penyesuaian` invoices Mengantar has not debited yet

Safe_Available_Balance_Idr  = Synced_Mengantar_Balance_Idr - (Active_Return_Exposure_Idr + Active_Dispute_Exposure_Idr)
```

Every Rupiah in `Active_Return_Exposure_Idr` links directly to its contributing `INV` slugs in `/keuangan`.

**A parcel that is back keeps its reserve** until the return debit is synced, at most 14 days. The days count from
Mengantar's first `provider_returned` report, else from the intake at Meja Retur, so a return that is never charged does not
hold balance forever. Without either time the reserve stays until the debit arrives. The row reads `Menunggu tagihan ongkir
retur dari Mengantar`. The sync that brings the debit ends the reserve and lowers Laba Kas (§3.5) together.

**A return debit Mengantar already wrote but has not taken** is reserved with its own amount when the estimate does not
cover the INV: SPX, a lost parcel, one back for more than 14 days, or a second debit (`Tagihan ongkir retur, belum dipotong
Mengantar`). With an estimate it is not added a second time. So every debit is in the reserve while it is pending and in
Laba Kas once it is cleared.

**SPX returns reserve nothing**, COD and Non-COD, in every state. Mengantar bills SPX COD only when it is delivered (neither
outbound nor return shipping after an RTS), and refunds SPX Non-COD shipping by itself after the final RTS. Source: Mengantar
help articles 14715380, 14715383 and 14715375, read 2026-12-25. Exception: Mengantar excludes fraudulent or unvalidated orders
from this benefit; the app cannot tell those apart, so their shipping is not reserved. An SPX weight adjustment still counts.

**An adjustment counts once.** It is reserved while its invoice is neither cleared, expired nor failed (a missing status is
unknown, so it stays reserved). Once cleared, the synced balance is already lower, so it leaves the reserve although its `Selisih` row stays open,
and Laba Kas takes it (§3.5). An invoice over several INVs is reserved once: by part, or whole on one INV while the split is unknown.

The reserve is advice about what to keep; Mengantar does not hold it back. The pre-flight before issuing (spec 09 §3.1)
therefore compares the debit with the raw synced balance, never with `Safe_Available_Balance_Idr`.

---

## 5. Server-Enforced Role Field Projection

| Field Group | Public / Receipt | `cashier` JSON DTO | `gerai_admin` JSON DTO | `super_admin` JSON DTO |
|---|:---:|:---:|:---:|:---:|
| `publish_shipping_idr`, `packing_addon_idr`, `counter_total_paid_idr` | ✓ | ✓ | ✓ | ✓ |
| `gerai_shipping_cost_idr`, `estimated_gerai_margin_idr`, `synced_balance_idr` | **✗** | **✗ (Omitted)** | ✓ | ✓ |
| `provider_observed_discount_bps` vs `assigned_gerai_discount_bps` variance | **✗** | **✗** | Own rate only | ✓ (Full + Audit) |

---

## 6. Sources

| Source | Read / Verified | What it grounds in this spec |
|---|---|---|
| Mengantar Help [`5387484`](https://help.mengantar.com/id/articles/5387484-cara-menghitung-berat-produk-dan-selisih-ongkos-kirim) (*Cara Menghitung Berat Produk dan Selisih Ongkos Kirim*) | 2026-12-25 | Volumetric divisors (`/4000` JNE Regular & IDX Cargo, `/6000` others), `max(actual, volumetric)` billing basis, and regular advisory maximum weights (`50 kg` JNE/SiCepat/SAP/IDX/J&T/Pos/SPX, `100 kg` Lion Parcel, `30 kg` Anteraja). |
| Mengantar Help [`5502313`](https://help.mengantar.com/id/articles/5502313-jne-sicepat-sap-idexpress-jandt-lion-parcel-anteraja-pos-ind-dan-spx) (*JNE, SiCepat, SAP, iDexpress, J&T, Lion Parcel, Anteraja, Pos IND dan SPX?*) | 2026-12-25 | Cargo advisory maximum weights (`JTR` 10–30 kg, `SiCepat Gokil` 10–50 kg, `IDX Kargo` 10–70 kg; `SAP Kargo` minimums only, no published maximum). |
| `docs/evidence/TASK-604/mengantar-prod-checks-2026-11-26.md` | 2026-11-26 | Live production rounding tolerances (`299 g` SAP/SPX, `300 g` others incl. Lion safe integer ceiling) and `iDlite` sub-kg discount behavior. |
| Mengantar Public API Sandbox v2.0.0 (`check-shipping-fee`, `create-order`) | 2026-11-15 | Hard courier limits (`max_weight_gram`, COD bounds, non-COD `goodsValue` bounds, DG eligibility, Pos 82% COD rule, `JTEco`/`SAPLite`). |
| Mengantar Partner `ongkirich` master discount schedule (`DEC-256`) | 2026-11-27 | Partner master discount rates and 500 bps target platform margin split (§2.2). |
