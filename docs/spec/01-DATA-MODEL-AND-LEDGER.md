# 01 — Data Model, State Machine & Dual-Book Schema (`geraiexpress-cfv2`)

## 0. Where each table lives (ADR-0006)

| Store | Tables |
|---|---|
| **D1 `DB` — control plane** | `users`, `sessions`, `email_otps`, `super_admins`, `tenants`, `tenant_members`, `tenant_hostnames` (spec 11), `gerai_directory` (public copy of listed gerai, DEC-404), `areas` and `area_sync` (our copy of Mengantar's public areas, no tenant data, DEC-412), `action_failures` (failed buttons per gerai and day, counts only, DEC-411), `tenant_api_keys`, `tenant_discount_rules` (*`courier_code`, `service_code`, `assigned_bps`, `cashback_bps`, `effective_from`, `apply_channel` (`mengantar_team \| partner_api`), `requested_at`, `applied_at`, `verified_at`, `verification_state` (`belum_diterapkan \| sesuai \| selisih`), `observed_bps`, `is_offered` (DEC-379)*), `platform_pricing_policy` (*singleton: `default_discount_bps` `2000`, `min_discount_bps` `2000`, `max_discount_bps` `3000`, `apply_sla_minutes` `60`*), `courier_discount_policy` (*per `courier_code`: `default_discount_bps`, `min_discount_bps`, `max_discount_bps`; missing row → platform values*), `courier_service_catalog` (*DEC-238 limits as data: `min_cod_idr`, `max_cod_idr`, `min_goods_value_idr`, `max_goods_value_idr`, `max_weight_gram`, `dg_supported`, `booking_eco` (J&T ECO = `courier: "JT"` + `eco: true`); `SAPLite` catalogued inactive*), `platform_legal_profile`, platform-scope `audit_logs`, `shipment_index` (thin, non-authoritative), `recipient_risk_index` (§2.6), `webhook_routes` (§2.7), `tenant_daily_stats`, `tenant_schema_versions`, `tenant_restores` (one row per restore of a gerai: state, reason, verified snapshot, undo bookmark; at most one that is not `released`), `email_outbox` (DEC-227) |
| **`GeraiVaultDO` SQLite — one object per tenant** | every other table below: outlets, contacts, quotes, shipments and children, receipts, shifts, pickup batches, ledgers, invoice mirror, `tenant_settings`, `tenant_business_profiles`, `mengantar_connections`, `tenant_courier_prefs`, `bulk_import_batches`/`bulk_import_rows` (§2.5), `webhook_inbox` (§2.7), tenant-scope audit |

Both stores are SQLite and share one schema language (Drizzle `sqlite-core`); tenant tables keep `tenant_id` so rows
are self-describing. Tenant data is reached only through typed `GeraiVaultDO` RPC methods.

**Inventory:** the migrations are the reference (`packages/db/migrations/control/` for D1, `packages/db/migrations/tenant/`
for every object); [`docs/DIAGRAMS.md`](../DIAGRAMS.md) §4–§5 draws the main tables and
[spec 07 §2.2](07-DEVELOPMENT-GUIDE-AND-WORKFLOW.md) has the commands that list all of them. Each object also creates
`schema_version`, `vault_identity` and `vault_rate` itself, outside the migrations. The sections below describe the contract of the main tables and do not
name every table or column. Known differences between this document and the schema on disk:

- **Book 1** is `counter_receipts` (append-only money mutations) plus `cashier_shifts` (drawer counts). No
  `counter_ledger_entries` table exists.
- **Cashback** does not exist (DEC-325): `tenant_discount_rules.cashback_bps` is a retired column, always `0`, read and
  written by no code (rule columns are selected by name, `RULE_COLS`); control migrations only add.
- **QR pre-bookings** live in `minisite_drafts` (`expires_at` = +48 h), not on `shipments`; expired unclaimed rows are
  deleted by the object's `status_poll` timer, not by Cron. `phone_hash` (keyed) and `known` serve the booking rules (spec 05 §2.2).
- **Volume** (tenant `0031`, TASK-912): a lookup by `slug`, resi or order, a period, a waiting state and the polling order each have an index on `shipments`; the file says why. A counter step must not read every parcel (`test/load/scan.test.ts`).
- **Situs Gerai** (tenant `0030`, DEC-387): `situs_settings` is one row of JSON checked by `parseSitus` (`@gx/domain/situs`); anything
  unreadable is the default. `booking_numbers` holds a keyed hash and the last four digits, never the number. A row goes after
  30 days without a missed code and once a 90-day block ends. Photos are `media_objects` with purpose `photo`.
- **`shipments`** has no `cod_mode`, `declared_item_value_idr`, `customer_shipping_idr`, `length_cm` / `width_cm` or
  `height_cm` column (COD mode follows `cod_fee_mode`, `none` = non-COD; the declared goods
  value is `quote_snapshots.declared_value_idr`; dimensions live on the quote). It additionally has `dispatch_state`, `dispatch_error`,
  `issued_at`, `cancelled_at`, `quote_drift`, `mask_preset`, `provider_status_conflict_at`, `conflict_note`,
  `conflict_resolved_at`, `last_polled_at` and `index_version`.
- **`quote_snapshots`** has no `cod_mode`, `volumetric_weight_gram`, `route_min_weight_gram` or
  `provider_special_shipping_idr` column; it additionally has `origin_area_id`, `provider_weight_kg_text` and
  `estimated_margin_idr`.
- **`shipment_events`** is `event_key` (PK), `slug`, `source`, `raw_category`, `mapped_status`, `event_at`,
  `event_at_text`, `recorded_at`, `status_text` (courier checkpoint text, tenant `0025`).
- **Other columns not described below:** `tenant_outlets.{whatsapp, opening_hours, logo_media_id, qris_media_id}`;
  `mengantar_connections.{rotation_state, rotation_started_at, previous_webhook_path_token,
  encrypted_previous_webhook_secret, previous_token_expires_at, webhook_last_event_at, webhook_last_failure_at,
  last_polled_at}`; `sender_contacts.{default_mask_preset, mengantar_dropshipper_id, mengantar_dropshipper_key}`;
  `tenant_settings.{mengantar_dropshipper_sync, mengantar_dropshipper_state}`. `tier_thresholds_json` (§2.1) exists
  in no table.

All relational data uses SQLite types managed with Drizzle ORM. Timestamps are UTC epoch milliseconds (`INTEGER`), money is **integer Rupiah (`INTEGER`, `_idr`)**, weights are **integer grams (`INTEGER`, `_gram`, default `1000`)**, and percentage rates are **integer basis points (`INTEGER`, `_bps`, `10000 = 100%`)**.

---

## 1. Entity Relationship Overview

```text
Platform & Identity Tables:
  users ──► sessions / email_otps / super_admins (TOTP `aal2`) / courier_service_catalog / audit_logs
  platform_legal_profile (singleton, DEC-218)

tenants (Gerai — identified publicly by `slug`, e.g., `berkahjaya`)
 ├── 1:1 ──► tenant_business_profiles (Optional legal data: entity type, NIB, encrypted NPWP — DEC-218)
 ├── 1:1 ──► mengantar_connections (Seller credentials, key_version, webhook_state, sync cursor & balance)
 ├── 1:N ──► tenant_outlets (Physical pickup master + Mengantar 24-hex `area_id`)
 ├── 1:N ──► tenant_hostnames (D1; `<slug>.geraimitra.com` + Cloudflare for SaaS custom hostnames — spec 11 §4)
 ├── 1:N ──► tenant_members (Roles: `gerai_admin` | `cashier`)
 ├── 1:N ──► tenant_api_keys (Hashed `gx_live_...` keys & scopes for OpenAPI / MCP)
 ├── 1:N ──► tenant_discount_rules (Super Admin per-courier × service `bps` rules)
 ├── 1:N ──► tenant_courier_prefs (`Pengaturan › Ekspedisi Aktif` (`/pengaturan/ekspedisi`) + per-courier `pickup_mode` + Pos COD refusal `cod_blocked_*`)
 ├── 1:N ──► sender_contacts (`Kontak > Pengirim`: walk-in senders & dropship store brands)
 ├── 1:N ──► recipient_contacts (`Kontak > Penerima`: destination addresses & COD history)
 ├── 1:N ──► cashier_shifts (Cash drawer open/close & physical count variance)
 ├── 1:N ──► quote_snapshots (Immutable tariff & volumetric calculation lock)
 ├── 1:N ──► shipments (Composite PK `(tenant_id, slug)` where `slug` = 7-char `INV ID`, e.g., `8k4m2p7`)
 │             ├── 1:N ──► counter_receipts (Append-only payment & void records under `(tenant_id, slug)`)
 │             ├── N:1 ──► pickup_batches (Per-courier Surat Jalan: driver_name, driver_phone, driver_vehicle_no, signature)
 │             ├── 1:N ──► shipment_events (Webhook & polling status transitions)
 │             ├── 1:1 ──► return_intakes (`Meja Retur` scan, R2 photo & 4-digit WA pickup OTP)
 │             └── 1:N ──► shipment_claims (Damage/loss/weight dispute records & countdowns)
 ├── 1:N ──► counter_receipts + cashier_shifts (Book 1: local counter cash/QRIS/packing receipts and drawer counts)
 └── 1:N ──► mengantar_invoice_mirror (Book 2: Mirror of Mengantar `GET /invoices` + subItems)
```

---

## 2. Core Table Definitions

### 2.1 Tenant, Outlet Pickup Master & Mengantar Connection
- **`tenants`:** `id`, `slug` (*unique, `3–30` lowercase chars, checked against `RESERVED_SLUGS`*), `name` (*the gerai name, one rule with `tenant_outlets.name`, DEC-332: 2 to 80 characters of letters, digits, spaces and `' - _ . @ &`, at least one letter or digit, no letter that shows nothing; stored with single spaces, a straight apostrophe and composed accents; a name stored before the rule that the rule refuses stays until its owner changes it; Pengaturan › Profil writes this column after the outlet's and reads the outlet back, so the two end equal*), `logo_r2_key`, `contact_whatsapp`, `operating_hours_json`, `status` (`draft_application | pending_review | active | suspended`), `masking_enabled` (`1/0`), `masking_daily_quota` (*nullable integer; seeded to `20` on outlet approval; Super Admin may raise it or set `NULL` = no cap with TOTP + audit reason; counts sender-masked sends only, ADR-0005*), `tier_code` (`silver | gold | platinum | titanium` — monthly informational volume badge configured via platform `tier_thresholds_json`, e.g., `0 / 250 / 1000 / 2500` paid parcels/month), `created_at`, `approved_at`.
- **`tenant_business_profiles`** *(optional, owner-only, all fields nullable until the owner fills them)*: `tenant_id` (PK), `entity_type` (`perorangan | ud | cv | pt | koperasi | lainnya`), `legal_name`, `brand_name`, `nib`, `encrypted_npwp` (*AES-256-GCM under `KEK_SECRET`; never in Kasir DTOs or public pages*), `registered_address`, `pic_name`, `pic_role`, `pic_email`, `pic_phone`, `updated_by`, `updated_at`. Empty profile never blocks onboarding or counter work.
- **`tenant_outlets`:** `id`, `tenant_id`, `name` (*shown and edited as `Nama gerai` in Pengaturan › Profil, which keeps `tenants.name` in step; the rule of `tenants.name`*), `pic_name`, `pic_phone`, `mengantar_address_id` (*24-hex pickup record ID*), `mengantar_area_id` (*24-hex subdistrict ID*), `province_name`, `city_name`, `district_name`, `subdistrict_name`, `postal_code`, `street_address`, `latitude`, `longitude` (*decimal degrees, both or neither; sent as Mengantar `pinpointData`, required for a Pos Indonesia scheduled pickup — DEC-238; a changed pinpoint re-registers `mengantar_address_id`*), `is_default`.
- **`pickup_time_slots`** (DEC-238): `address_id`, `slot_date` (`MM-DD-YYYY`), `slot_time` (`HH:00`), `time_id` (Mengantar `POST /time` `_id`), `starts_at`, `created_at`; PK `(address_id, slot_date, slot_time)` — one reserved slot reused while ≥ 90 min ahead.
- **`receiver_score_cache`** (DEC-238): `phone` (PK, `08…`), `state` (`ok | forbidden | limited`), `grade` (`A`..`E-` without `≈`), `approximate`, `average_rate_x10`, `total`, `delivered`, `rts`, `fetched_at` — Mengantar receiver score cached 24 h, refusals included.
- **`mengantar_connections`:** `tenant_id` (PK), `environment` (`sandbox | production`), `onboarding_state` (`not_connected | consent_recorded | registration_pending | registration_unknown | existing_account_required | connected | byok_connected | provider_restricted`), `webhook_state` (`unconfigured | awaiting_seller_setup | active | secret_mismatch | paused`), `seller_id`, `external_user_id`, `encrypted_api_key`, `key_version`, `webhook_path_token`, `encrypted_webhook_secret`, `synced_balance_idr` (*latest `balanceAmount` from Mengantar*), `last_invoice_synced_at`, `last_sync_status`.

### 2.1b Platform Operator Legal Profile (singleton, placeholders until filled)
- **`platform_legal_profile`:** `id` (always `1`), `legal_name` (*`NULL` until filled; never a placeholder string*), `brand_name` (`GeraiExpress`), `entity_type` (`pt`), `nib`, `encrypted_npwp` (*AES-256-GCM under `KEK_SECRET`; Super Admin and tax invoices only, never public*), `akta_number`, `akta_date`, `sk_kemenkumham_number`, `pse_registration_number` (*Kominfo/Komdigi PSE, when issued*), `registered_address`, `correspondence_address`, `support_email`, `support_whatsapp`, `privacy_contact_email` (*UU PDP data-protection contact*), `director_name`, `updated_by`, `updated_at`.
- **Rendering rule:** `geraiexpress.com` footer, `/ketentuan`, `/privasi`, and email footers read only `legal_name`, `pse_registration_number`, `registered_address`, `support_email`, `support_whatsapp`, `privacy_contact_email`; subscription tax invoices may add NPWP. `<slug>.geraimitra.com` mini-sites keep the outlet's own identity and show only `Didukung jaringan resmi GeraiExpress` (+ `legal_name` when filled) and an absolute link to `https://geraiexpress.com/privasi`. A `NULL` field renders nothing (the line is omitted) — never a fake company name, number, or address. Super Admin sees an amber `Data perusahaan belum lengkap (n kolom)` badge until required launch fields (`legal_name`, `registered_address`, `support_email`, `privacy_contact_email`) are filled.

### 2.2 Dedicated Two-Submenu Contacts (`Pengirim` vs `Penerima` — DEC-212)
- **`sender_contacts` (`/kontak/pengirim`):**
  `id`, `tenant_id`, `sender_kind` (`walk_in | reseller_dropship`), `true_name`, `true_phone` (*active WA for return OTPs & COD notices*), `wa_verified_at`, `wa_verified_by` (*user id*), `wa_verify_method` (`operator_confirmed` — the cashier opens a click-to-chat test message and confirms the sender received it at the counter; automated WhatsApp OTP is P2). `wa_verified_*` is set only by an interactive `cashier`/`gerai_admin` counter action (never by `contacts:write` API/MCP keys) and resets to `NULL` whenever `true_phone` changes, `true_street`, `true_area_id`, `true_area_label`, `true_postal_code`, `display_brand_name` (*max 30 chars for courier payload, max 60 on local label*), `display_brand_phone`, `hide_gerai_branding` (`1/0`), `deposit_balance_idr` (*unused since 2026-12-25, when Deposit Reseller was removed: never written, never in a response*), `shipments_count`, `is_archived`.
- **`recipient_contacts` (`/kontak/penerima`):**
  `id`, `tenant_id`, `linked_sender_id` (*optional*), `name`, `phone` (*normalized `08...`*), `mengantar_area_id`, `province_name`, `city_name`, `district_name`, `subdistrict_name`, `postal_code`, `street_address`, `address_note`, `cod_delivered_count`, `cod_rts_count`, `is_archived`.
- **Erased contact (`Hapus Data Pribadi`, spec 05 §5):** the row keeps `id`, the dates, `sender_kind`, `hide_gerai_branding` and every count; the name becomes `Data dihapus`, the phone an empty string (the erased mark: a stored contact always has a normalised phone) and every other personal value `NULL` (`street_address` is `NOT NULL`, so empty), including `mengantar_dropshipper_*`. No migration and no unique constraint is involved: both phone columns have plain indexes. Shipments are not changed; lists, search by name and the INV detail read `true_sender_json` / `true_recipient_json` for a shipment whose contact was erased.

### 2.3 Quotes & Unified `INV` Shipments (`PRIMARY KEY (tenant_id, slug)` — DEC-211 & DEC-215)
- **`quote_snapshots`:**
  `id`, `tenant_id`, `shipment_slug`, `outlet_id`, `destination_area_id`, `cod_mode` (`non_cod | cod_goods | cod_shipping`), `cod_fee_mode` (`none | buyer_bears_fee | sender_bears_fee | cod_all_in | dfod`, spec 02 §3.2), `actual_weight_gram` (*default `1000`*), `length_cm`, `width_cm`, `height_cm`, `volumetric_divisor` (`6000 | 4000`), `volumetric_weight_gram`, `billable_weight_gram`, `declared_item_value_idr` (*stored as `declared_value_idr`: the non-COD `goodsValue` sent to Mengantar, `0` = not declared; DEC-238*), `is_dangerous_goods` (*`0/1`, sent as `isDangerousGoods: true`, SiCepat HALU / iDexpress only*), `cod_goods_amount_idr`, `courier_code`, `service_code`, `service_class` (`regular | cargo`), `route_min_weight_gram`, `publish_shipping_idr`, `provider_special_shipping_idr`, `provider_net_shipping_idr` (*exact integer `estimatedSpecialPrice - codFee`*), `raw_discount_percent`, `provider_observed_discount_bps`, `assigned_gerai_discount_bps`, `effective_gerai_cost_idr`, `insurance_fee_idr` (*`NULL` when provider exposes no insurance fee*), `cod_fee_idr` (*integer `codFee` from seller estimate*), `cod_collection_total_idr`, `counter_due_idr`, `quoted_at`, `expires_at`.
- **`shipments`:**
  - **Per-Tenant Identity:** **`PRIMARY KEY (tenant_id, slug)`** where `slug` is a **7-char lowercase CSPRNG Crockford Base32 string** (`crypto.getRandomValues`, no `0/O/1/I/L/U`, e.g., `8k4m2p7` — rendered as **`INV 8K4M2P7`** and sent to Mengantar as `destinationMark: "8K4M2P7"`, matched case-insensitively). Super Admin cross-tenant lookups return `(tenant.slug, shipment.slug)`. Includes `outlet_id`, `entry_channel` (`counter_pos | counter_multi | minisite_qr | api_mcp`), `quote_snapshot_id`, `sender_contact_id`, `recipient_contact_id`, `pickup_batch_id`, `cashier_shift_id`, `created_by_user_id`, `item_quantity` (*`1–999`, Mengantar `quantity`*), `delivery_instruction` (*≤ 120 chars, Mengantar `deliveryInstruction`*) — DEC-238.
  - **Provider & Sync Identifiers:** `status` (see §3), `payment_sync_state` (`unissued | provider_unpaid | provider_paid_estimated | provider_invoice_reconciled`), `mengantar_order_item_id` (`_id`), `mengantar_order_code` (`ORDER_ID`), `mengantar_batch_code` (`batch` human code), `mengantar_batch_object_id` (`batch_id` 24-hex for `pay-unpaid`), `awb_number` (`cnote_no`), `cod_fee_mode` (*copied from the quote*), `provider_status`, `last_provider_event_at` (*UTC epoch ms, start of the minute bucket of the winning provider observation*), `last_provider_rank`, `custody_stage` (`none | handed_to_courier | rts_at_gerai | rts_returned_to_sender | cancelled_local`), `custody_at`, `return_closed_elsewhere_at` (*UTC epoch ms, `NULL` = no; `Diterima di Alamat Retur Lain`, spec 04 §2: it changes neither `status` nor custody*), `stuck_attention_at` (*derived alert flag*) — `status` is computed from these by §3, `sorting_code` (*populated from `GET /order?order_id=` `DESTINATION_CODE` post-issue; `NULL` falls back to destination subdistrict/postcode on labels*), `provider_echoed_weight_kg_text`, `provider_cod_fee_raw_text` (*verbatim order `COD_FEE` string for audit*), `courier_code`, `service_code`, `is_cargo` (`1/0`), `cod_mode`.
  - **Counter Payment Record (DEC-220, state machine in spec 03 §1.1):** `counter_payment_status` (`not_required | unpaid | paid | voided`, default `unpaid`; `not_required` when `counter_due_idr = 0`), `counter_payment_method` (`qris | tunai | transfer`, `NULL` while unpaid; the CHECK also allows the retired `deposit`), `counter_paid_at`, `counter_paid_by` (user id), `counter_paid_shift_id` (*shift in which the money was received; may differ from `cashier_shift_id`, the shift that created the INV*), `counter_payment_note` (optional, e.g. transfer sender name). Every **monetary** mutation (`mark_paid`, `void_payment`, `sender_cod_payout`, `void_sender_payout`) appends a `counter_receipts` row in the same Durable Object transaction (`transactionSync`) as the projection update; creation and cancellation without money movement go to `shipment_events`/`audit_logs` only. The shipment columns are the current projection. No gateway reference: the money never passes through GeraiExpress.
  - **Immutable Three-Way Identity Snapshots:** `pickup_snapshot_json`, `true_sender_json`, `true_recipient_json`, `mask_snapshot_json`. `pickup_snapshot_json` also holds the booked slot (`slotAt`, epoch ms; `null` for drop-off). One key is added after issue: a polled order's `isReturnAddressDifferent` (boolean) goes into `pickup_snapshot_json`; the separate address itself (`RETURN_*`) is never read or stored.
  - **Integer Money Columns (`_idr`, spec 02 §3):**
    `declared_item_value_idr`, `cod_goods_amount_idr`, `publish_shipping_idr`, `customer_shipping_idr`, `gerai_shipping_cost_idr` (*expected outlet cost*), `provider_reconciled_cost_idr` (*total actual Mengantar debit for this INV — shipping plus insurance — from `/invoices`, `NULL` until synced*), `packing_addon_idr`, `counter_service_fee_idr`, `promo_discount_idr`, `insurance_fee_idr`, `cod_service_fee_idr` (*sourced strictly from integer seller-estimate `codFee`, never rounded from float order `COD_FEE`*), `cod_collection_total_idr`, `counter_due_idr`, `counter_total_paid_idr`, `expected_provider_cod_credit_idr` (*Mengantar seller credit*), `reconciled_provider_cod_credit_idr` (*from `typeReconciliation` integer `subItem.amount`, `NULL` until synced*), `sender_cod_payable_idr` (*what the outlet owes the walk-in sender — never equal to the seller credit when the outlet earns a shipping spread*), `sender_cod_paid_idr` (*`NULL` until the outlet pays the sender*), `reconciled_extra_adjustment_idr` (*return shipping Mengantar has debited, `NULL` until synced; weight/Cordest adjustments stay in the invoice mirror, spec 09 §2.2*).
  - **Weights & Evidence:** `actual_weight_gram`, `length_cm`, `width_cm`, `height_cm`, `billable_weight_gram`, `content_declaration_text`, `prohibited_ack_at`, `first_printed_at`, `print_count`.

### 2.4 Counter Receipts, Manifests & Tenant Settings

- **`counter_receipts`** (append-only): `id`, `tenant_id`, `shipment_slug`, `event` (`mark_paid | void_payment | sender_cod_payout | void_sender_payout`), `direction` (`in | out`), `amount_idr` (*always positive; sign comes from `direction`*), `method` (`qris | tunai | transfer`; `deposit` only on receipts from before its removal on 2026-12-25, which still count in totals, print and can be voided), `cash_received_idr`, `change_idr`, `shift_id`, `actor_user_id`, `reason` (*required for `void_payment` and `void_sender_payout`*), `voids_receipt_id` (*for void events*), `bulk_batch_id` (*nullable; set when one batch payment covers many INVs, spec 03 §1.3*), `idempotency_key` (*unique per tenant*), `created_at`.
- **`pickup_batches`** (`Surat Jalan`): `id`, `tenant_id`, `outlet_id`, `courier_code`, `status` (`open | handed_over | dropped_at_branch | cancelled`), `driver_name` (*required at handover, 2–60 chars*), `driver_phone` (*required, Indonesian mobile*), `driver_vehicle_no` (*required, uppercase plate, 3–12 chars; maps to AutoKirim's `vehicle_no`*), `signature_r2_key` *or* `signed_manifest_photo_r2_key`, `scanned_count`, `handed_over_at`, `handed_over_by`, `surat_jalan_pdf_r2_key`, `created_at`. Its lines are `pickup_batch_items`; `undone_at` (*UTC epoch ms, `NULL` = stands*) marks one taken back with `Paket Masih di Gerai` (spec 04 §1.8). The line and `scanned_count` stay, and an INV has at most one line that is not taken back.
- **`tenant_settings`** (`tenant_id` PRIMARY KEY — the object's own tenant; the link to D1 `tenants.id` is application-enforced because the two are separate SQLite databases (ADR-0006), one row per tenant; owner-only writes, audit-logged; `updated_at`, `updated_by`): `default_label_format` (`label_10x15_with_stub | label_10x10 | label_10x15 | roll_58mm`, default `label_10x15_with_stub`), `unboxing_remark_text` (*0–50 chars, default `Rekam video saat buka paket untuk klaim` (39 chars); empty hides the line*), `show_commission_on_quick_check` (`0/1`, default `0`; owner-only even when `1` — never sent to `cashier` DTOs), `counter_service_fee_enabled` (`0/1`, default `0`), `counter_service_fee_default_idr` (*`NULL` or `1000–200000`*), `cargo_recommend_threshold_gram` (*default `5000`*), `cashier_may_pay_sender_cod` (`0/1`, default `0`; UI `Kasir boleh bayar COD`), `masking_offered` (`0/1`, default `0`, DEC-231), `masking_presets_enabled` (*subset of `dropship_toko`, `privasi_penerima_cod`, `full_nama_gerai`; `standar_gerai` always on*), `masking_default_preset`, `mask_recipient_phone_on_cod_default` (`0/1`), `pickup_hour` (*`NULL` = earliest slot, or `10–18`* WIB, spec 04 §1). Device-local (not stored in D1): paired printer id and print density.

### 2.5 Bulk Imports (`Paket Massal`, DEC-229 — tenant DO)

- **`bulk_import_batches`:** `id`, `tenant_id`, `sender_contact_id`, `source` (`manual | csv | xlsx`), `file_name`, `row_count`, `ready_count`, `failed_count`, `state` (`draft | checking | ready | dispatching | done | partially_failed | cancelled`), `counter_payment_status` (as shipments), `created_by`, `created_at`, `updated_at`.
- **`bulk_import_rows`:** `batch_id`, `row_no` (PK together), `raw_json` (*uploaded cells as text*), normalised recipient/weight/COD fields, `area_id`, `errors_json`, `shipment_slug` (*set when the INV is created*).
- **Batch payment:** one `mark_paid` request for the batch writes one `counter_receipts` row per INV in a single DO transaction, each with `bulk_batch_id` and idempotency key `<batch idempotency key>:<slug>`; either all rows commit or none.

### 2.6 Recipient Risk Index (cross-tenant, D1 — Super Admin only)

- **`recipient_risk_index`** (D1): `phone_hmac` (*HMAC-SHA256 of the normalised phone with server pepper — no plain phone in D1*), `tenant_id`, `delivered_count`, `rts_count`, `last_event_at`. Each tenant object pushes, through its outbox, an **absolute** upsert `(phone_hmac, tenant_id, delivered_count, rts_count, version)` computed from its own `recipient_contacts` after a terminal COD status; D1 applies it only when `version` is greater than the stored one, so a retried or reordered message never double-counts (test: lost acknowledgement + retry leaves counts unchanged). When the last contact with a phone is erased, the object publishes a removal instead and the row is deleted; while another contact still has the phone, its counts are published again without the erased one. Editing a recipient's phone does the same for the old number, and the contact's counts are published under the new one, in the transaction of the edit. The outbox keeps one order per phone: a removal drops the counts that still wait for D1, and newer counts replace a removal that still waits, above its version. Super Admin `Radar Risiko COD` searches by phone (hashed server-side, `risk_review` permission, audited) and sees per-tenant counts; reading a tenant's shipment detail goes through that tenant's object RPC with the same audit. Outlets see only their own badge.

### 2.7 Webhook Routing (D1 control plane)

- **`webhook_routes`** (D1): `token_hash` (PK, SHA-256 of the opaque 32-byte `webhook_path_token`), `tenant_id`, `key_version`, `state` (`active | rotating | revoked`), `created_at`, `revoked_at`. The plain token exists only in the URL given to Mengantar and in the tenant object.
- **Ingest:** `hooks.` hashes the path token → D1 lookup → unknown/revoked → `404` with no body. Known → the request (raw body, headers) is passed to that tenant's `GeraiVaultDO.ingestWebhook` RPC, which checks `x-signature = HMAC_SHA256("{x-timestamp}.{rawBody}")` with the encrypted secret and the ±5-minute window and then, **in the same object transaction, inserts the verified raw body into the tenant-local `webhook_inbox`** (`event_key` PK = SHA-256 of `x-timestamp` + raw body, `provider_timestamp_raw` (*the verified `x-timestamp` header as received, stored as text — kept for signature audit*), `provider_event_at` (*the same instant normalised to UTC epoch **milliseconds***), `received_at`, `raw_body`, `state` (`received | applied | rejected`), `applied_at`, `error`). A duplicate `event_key` is a no-op. Only after that commit is the Queue message `{ tenant_id, event_key }` (tenant id from D1, never from the body) enqueued and `200` returned.
- **Apply:** the Queue consumer calls `GeraiVaultDO.applyWebhook(event_key)`, which reads the stored body and `provider_event_at`, applies the status transition idempotently with the shared ordering rule of §3 and marks the row `applied` in one transaction; re-delivery of an applied key is a no-op. The object's `inbox_sweep` timer (armed 10 minutes after each ingest; every 10 minutes while a row is still `received`, daily otherwise) re-enqueues rows still `received` after 10 minutes (lost Queue message or failed enqueue) and deletes `applied` and `rejected` rows older than 30 days. Tests: restart between ingest and consumption, duplicate delivery, enqueue failure after commit, and two events consumed in reverse order after a restart (stale non-terminal ignored for status, terminal never regresses).
- **Rotation:** a new token row is `active` while the old one is `rotating` for 24 h (both verify against their own secret version), then `revoked`.
- **Own key replaced (`byok_connected`):** a new API key brings a new Webhook Secret (Public API docs, Webhook › Rotating the secret; spec 10 §4.2 for the Partner route), so storing a different key turns an `active` webhook into `secret_mismatch` and the hourly poll takes over from the daily one. The next delivery that verifies makes it `active` again. Storing the same key changes nothing. While Mengantar still accepts the stored key, the new one must first read one of the three newest running orders, a deleted one too: none is `409 KEY_OTHER_ACCOUNT` (their status, cancel and read-back would ask an account that does not know them), a failed read is `503`, and without such an order an INV whose outcome is unknown is `409 SHIPMENT_UNRESOLVED`. An order the courier cancelled counts as running until our own cancel has finished it, because only that returns its fee; once Mengantar refused that cancel (`NOT_DELETED`) it does not. Once the stored key is refused, nothing else can finish those parcels and any key Mengantar accepts is stored.
- **Partner webhook (DEC-271):** `POST hooks./webhooks/mengantar/partner` carries the updates of every Partner-registered seller, signed with the platform `MENGANTAR_PARTNER_WEBHOOK_SECRET` (same HMAC as above, verified in the Worker; absent secret → `404`). `x-webhook-test: true` is verified and answered `200` without storing. The body's `externalUserId` names the tenant; `GeraiVaultDO.ingestPartnerWebhook` stores the body in `webhook_inbox` only when its connection is `connected` or `provider_restricted` with the same `seller_id`, else the Worker answers `200` and stores nothing. Apply is unchanged. BYOK sellers never arrive here. `MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS` is accepted too while the secret is being replaced; a refused delivery that looks real alerts `partner_webhook_rejected`. A seller key change never touches `webhook_state` of these gerai, and their owners get no webhook warning.

---

## 3. Shipment Lifecycle State Machine

```text
[draft] ──(Confirm at POS via GeraiVaultDO)──► [issuing_in_flight]
                                                       │
       ┌──────────────(Network timeout)────────────────┼────────────────────(Insufficient Mengantar balance)──┐
       ▼                                               │ (Paid & AWB issued)                                  ▼
[reconciliation_needed]                                ▼                                         [provider_unpaid_hold]
       │                                      [ready_for_pickup] ◄──(Top-up synced + `pay-unpaid`)────────────┘
       └──────(Verified via GET /order)────────────────┤
                                                       ├──(Cancelled pre-pickup, read back)──► [cancelled]
                                                       ▼ (Scanned into Courier Manifest = custody)
                                              [handed_to_courier]
                                                       │
                                                       ▼
                                                 [in_transit] ··(>48h no scan: alert flag)··► (stuck_attention)
                                                       │
                     ┌─────────────────┬───────────────┼───────────────────────┐
                     ▼                 ▼               ▼                       ▼
                  [lost]          [delivered]  [undelivery_hold]        [rts_in_transit]
                                                       │                       │
                                                       └──(Failed delivery)───►▼
                                                                     [provider_returned]   (provider says: back at
                                                                               │            outlet — NOT custody proof)
                                                                               ▼ (Meja Retur scan = custody)
                                                                        [rts_at_gerai]
                                                                               │ (4-digit WA OTP verified = custody)
                                                                               ▼
                                                                   [rts_returned_to_sender]
```
States are the effective `status` values; `(stuck_attention)` is a flag, not a state. `[rts_at_gerai]` can also be
reached directly from `[rts_in_transit]` or `[undelivery_hold]` when the parcel is scanned at Meja Retur before the
provider reports it (custody wins, combine table below).

- **Status = two order-independent projections + one combine function (webhook, polling and local actions):**
  1. **Provider projection** (`provider_status`). Every provider observation is normalised to `event_at` (UTC epoch
     ms): webhook `provider_event_at` (§2.7); polling `GET /order` `history[]` `date` (`DD-MM-YYYY HH:mm`,
     Asia/Jakarta) parsed as Asia/Jakarta → UTC ms; the exact value stays in history. A polled answer (live shape,
     production 2026-12-24) carries the category in the order's own `status`; a history entry has `date`, `desc` and a
     courier `code` (none on iDexpress) that is a category only on some couriers. The order's status is therefore one
     observation at the newest readable history date (carried by that entry when its own code is no category), or at
     `lastStatusChange` when no entry has a date: that field is not reliably UTC, so a future value is read as WIB.
     Every other code is history-only, and so is an entry's own `delivered` / `cancelled` / `lost` when the order does
     not say the same. Only `date`, `code` and `desc` (phone numbers and the receiver's name removed) are kept; names,
     phones and notes of the history are never stored or returned; its proof links are never stored and are returned
     only by the live `Lihat Bukti Terima` read (spec 05 §3). A polled change marks an active webhook
     `paused` only when it happened after the webhook began delivering and no webhook brought that status; a hub scan
     (below) never does, because Mengantar need not send one. Key =
     `(is_terminal, collected, minute_bucket = floor(event_at / 60000), rank)`, compared left to right, where
     `collected` = 0 for `ready_for_pickup`, 1 for a hub scan and 2 for every other provider status;
     `provider_status` = the observation with the largest key (a maximum over a total order, so arrival order does not
     matter; polling's minute precision is why the bucket is used).

     **Collection is one-way (DEC-261).** Because `collected` precedes the minute bucket, an observation that maps to
     `ready_for_pickup` (`PENDING PICKUP`, `ACTIVE`, `ACTIVE/WAITING NEXT PROCESS`, `PICKUP FAILED`) never replaces
     `in_transit` or any later provider status, even when its `event_at` is newer: the webhook `event_at` is the send
     time (`x-timestamp`), not the scan time, so a late-sent booking event would otherwise win by time. It is still
     stored in history, and it does not change `last_provider_event_at`. `collected` is an ordering bit, not proof of
     a pickup (`cancelled` also carries 2). The rule applies to observations folded from now on: a shipment the old
     key had already pulled back is corrected by its next new courier event (stored projections are not rewritten). Between `ready_for_pickup` observations, and
     between collected statuses (`in_transit`, `undelivery_hold`, `rts_in_transit`, `provider_returned`, terminals),
     the order is unchanged: terminal, then minute, then rank.

     **A hub scan proves the collection.** A courier can leave out its pickup scan, and the parcel then stayed in the
     pickup queue. A scan with a hub category (`isHubScan`: `OUTGOING`, `INCOMING`, `IN WAREHOUSE`, `ON TRANSIT`, `GATEWAY
     PROCESS`, `INBOUND PROCESS`) therefore counts as `in_transit`, on both paths, but gives way to every status past
     `ready_for_pickup` that the courier names, whatever the times, because the same words occur on the return leg. Its
     history row keeps `mapped_status` null, and `last_provider_rank` = 20 marks an `in_transit` that rests on hub scans
     only. `ON PROCESS` is no hub scan: SiCepat files its booking scan `MANIFESTED` there, and a parcel that is still at
     the gerai must stay in the queue. Scans recorded before this rule move nothing.

     **A webhook that was sent late.** A webhook counts from when it was sent, so one sent long after its scan hides the
     status that came between. The poll then puts the projection back on the order's own status and time
     (`correctLateWebhook`, the one step that is no maximum) when it proves the delay: both statuses are under way
     (neither `ready_for_pickup` nor terminal), the shown one came by webhook more than 10 minutes before the read, and
     every polled scan of that webhook's category is older than the order's own status. The history stays as it came and
     the webhook is not marked `paused`. A courier whose history names no categories (most JNE scans, iDexpress) proves
     nothing; its next event corrects the status.

     **A reported loss is not a status.** Mengantar's public Order Status Reference Sheet (read 2026-12-25) has no
     `LOST`: a loss is status text `PARCEL LOST` or `MISSING` under category `UNDELIVERED`, or category `MISSING` (Lion).
     These never map to the terminal `lost`, which stops polling and would keep a found parcel wrong; `LOST` keeps its
     mapping. A poll records an order whose own status is one of those words as a history event without a mapped status, and
     gives its newest entry the order's own transit category, so that a found parcel answers the report there too.
     A parcel is reported lost while no later event with a movement, return or delivery (mapped, or a history-only
     transit category) answers the report; a plain `UNDELIVERED` does not answer it. This is read from
     `shipment_events`, not stored, and drives only claims, the `Gagal Antar` bucket and the bell (spec 04 §3).

     **The end of a return is read per courier.** Category `RTS` maps to `rts_in_transit` for every courier, and the
     Saldo Aman reserve depends on that. Claim and weight-appeal deadlines use `isReturnFinished` instead: a
     `provider_returned` event, or category `RTS` for SPX, iDexpress, Anteraja and Lion (their sheet has a separate
     category for a return in progress), or status text exactly `RTS` for JNE. A poll keeps the `RTS` of the order itself
     although the mapped status does not change. That end stands until a later event names another status; the claim
     windows, `Meja Retur` and Detail Kiriman (`return_finished`) read this one rule.

     | Rank | Provider status |
     |---:|---|
     | 10 | `ready_for_pickup` (provider has the order, not yet collected) |
     | 20 | `in_transit` that rests on hub scans only |
     | 30 | `in_transit` |
     | 40 | `undelivery_hold` |
     | 50 | `rts_in_transit` (a return follows a failed delivery) |
     | 60 | `provider_returned` (provider reports the return delivered to the seller address = the outlet) |
     | 90 | `cancelled` (terminal) |
     | 91 | `lost` (terminal) |
     | 92 | `delivered` (terminal) |

     Category mapping (`mapMengantarCategory`, checked against the Mengantar Order Status Reference Sheet on
     2026-12-03): forward pickup scans `PICKED UP`, `PICKED` (SiCepat), `ORIGIN GATEWAY` (JNE), `HANDOVER COURIER`
     (SAP), plus `ON DELIVERY` and `DELIVERY COURIER` → `in_transit`; `RTS`, `RETURN IN PROGRESS`, `PREPARING FOR
     RTS`, `DELIVERY RETURN`, `SHIPMENT RETURN` (order status seen in production) → `rts_in_transit`. Middle-mile names shared by both legs (`OUTGOING`, `INCOMING`,
     `IN WAREHOUSE`, `ON TRANSIT`, `ON PROCESS`, `GATEWAY PROCESS`, `INBOUND PROCESS`) and problem categories, except `DELIVERY PROBLEM` (JNE, Lion, Anteraja: a failed
     delivery, `undelivery_hold` like `UNDELIVERED`), map to no status (`null`): because the key orders by minute before rank, mapping them would pull a returning parcel
     back to `in_transit`. They stay history-only, except that a hub scan ends the wait for pickup (above).

  2. **Custody projection** (`custody_stage`), from verified local actions only, monotone (never decreases):
     `none` 0 → `handed_to_courier` 1 (manifest handover, spec 04) → `rts_at_gerai` 2 (Meja Retur intake) →
     `rts_returned_to_sender` 3 (OTP-verified handback) or `cancelled_local` 3 (cancel before pickup, provider cancel
     read back). `custody_stage` = the maximum stage recorded (tie at level 3: `rts_returned_to_sender` outranks
     `cancelled_local`, so the maximum is order-independent); provider observations never change it.
     **The one step back:** `Paket Masih di Gerai` (owner, spec 04 §1.8) returns `handed_to_courier` to `none`, only
     while `provider_status` is still `ready_for_pickup`. Check and write are one synchronous transaction, so a courier
     scan stored first refuses it and one stored later is applied on `none`. A reported loss refuses it too, and
     refuses `Batalkan` as well (before the payment is touched): it moves no status, but the courier has the parcel.
     The history keeps the handover and gains a local `handover_undone` event whose key names it; a new handover gets
     its own event.
  3. **Effective `status`** (stored on `shipments`, shown everywhere) = `combine(provider_status, custody_stage)`:

     | `custody_stage` | Effective status | `provider_status_conflict` raised when |
     |---|---|---|
     | `rts_returned_to_sender` / `cancelled_local` | `rts_returned_to_sender` / **`cancelled`** (the custody value `cancelled_local` is never shown as a status; every `cancelled` guard applies, e.g. the spec 04 manifest block) | provider is `delivered` or `lost`; for `cancelled_local` any status except `ready_for_pickup` and `cancelled` |
     | `rts_at_gerai` | `rts_at_gerai` | provider is `delivered` or `lost` |
     | `handed_to_courier` | `provider_status` once it is past `ready_for_pickup`, also by a hub scan, else `handed_to_courier` | — |
     | `none` | `provider_status` | — |

     Both inputs are maxima and `combine` is a pure function, so the effective status is the same in every arrival
     order and after a restart. Verified local custody is never undone by a provider event; a contradiction is kept
     in history and surfaces as a `provider_status_conflict` item in `Kiriman › Kendala & Klaim` for the owner. An
     item the owner resolved opens again when a different provider status contradicts custody; its note is kept.
  4. Stored: `provider_status`, `last_provider_event_at` (bucket start of the winning provider key),
     `last_provider_rank` (20 = a hub scan), `custody_stage`, `custody_at`, effective `status`. Within one minute a lower-rank provider
     event after a higher one does not move `provider_status` back; the next minute corrects it when `is_terminal` and
     `collected` are equal (accepted trade-off).
  5. `stuck_attention` is **not** a status: a derived alert flag (`stuck_attention_at`) set by the sweep (> 48 h
     without a courier scan while `in_transit`) and cleared by the same rule: when the INV leaves `in_transit`, or when
     its newest scan is less than 48 h old, so a late one that is itself older leaves it. A `ready_for_pickup` event that
     lost to a collected status never clears it (DEC-261: no sign the parcel moved). A history-only scan (`OUTGOING`)
     counts as a scan here and in `Tidak Bergerak`; the booking and a loss report do not. `last_provider_event_at` is the
     ordering key, not the last scan. Pre-issue states
     (`draft`, `issuing_in_flight`, `reconciliation_needed`, `provider_unpaid_hold`) belong to ADR-0004 dispatch, not
     to this rule.
  6. Required tests (both arrival orders and after restart): webhook `in_transit` 10:15:40 vs poll `rts_in_transit`
     10:15 → `rts_in_transit`; local handover then later provider `ready_for_pickup` → `handed_to_courier`; local
     Meja Retur intake then later provider `in_transit` → `rts_at_gerai`; verified handback then later provider
     `delivered` → `rts_returned_to_sender` + conflict; read-back-confirmed local cancel → effective `cancelled`, still blocked
     from manifest handover after restart; `PENDING PICKUP` / `PICKUP FAILED` with a newer `event_at` after `in_transit`
     → `in_transit` (DEC-261); a hub scan before and after every named status, as webhook and as poll (`in_transit` only
     over `ready_for_pickup`; `ON PROCESS` moves nothing; the webhook stays active); random permutation property test over
     mixed observations, hub scans included; a late webhook that the poll corrects once, and one it cannot prove late; an
     undone handover against a courier scan in both orders, then a second handover.
- `provider_unpaid_hold` models Mengantar's verified behavior where `POST /order` succeeds with `isPaid: false, cnote_no: null` when the seller balance is low on a **Non-COD** order, awaiting top-up + `POST /order/pay-unpaid` using the 24-hex `mengantar_batch_object_id`. Only `isPaid: false` on a Non-COD order is this state; a COD order is not charged at creation and is never held for balance (spec 09 §3). An order with `status: "error"` was refused by the courier: the INV becomes `failed`, keeps the Mengantar order id (reason in the journal only), cannot be issued or paid at the counter (alone or in a Paket Massal, whose total leaves it out; `Belum Dibayar` and its Beranda count leave it out too) and leaves through `Batalkan`. A COD order without an AWB, and any order with neither an AWB, `isPaid: false` nor `error`, stays `reconciliation_needed` and is read back.
- **Cancel (`DELETE /order`):** `deletedCount` ≥ 1 is the proof. `deletedCount: 0` or a 4xx is a refusal: the INV keeps its state. Any other answer is read back by order number: after a delete that was not refused, an order marked `isDeleted: true` (Mengantar still lists a deleted order there, with its AWB and an unchanged status) or an empty 200 means deleted, while a failed read leaves `cancel_unknown`. An order still listed as `CANCELED` was canceled by the courier and is not refunded yet: it never finishes the cancel, and the next `Batalkan` sends `DELETE` again.
- **Cancel refusals:** what refuses the cancel for good is said before the payment is mentioned: `DISPATCH_UNRESOLVED` (the issue is still running or unknown) and `CANNOT_CANCEL` (handed over, or moved by the courier) come before `CANCEL_TOO_EARLY` and `VOID_PAYMENT_FIRST`, so nobody voids the payment of a parcel that stays live. An Anteraja order is not deletable until 5 minutes after its create (Mengantar `delete-orders`), so within that time the app answers `CANCEL_TOO_EARLY` with the WIB time, before `VOID_PAYMENT_FIRST` and without a call; the clock is the recorded answer of the `create_order` journal, not `issued_at`. After any other refusal the order read back decides the copy: still in a deletable status means the courier did not take the cancel yet (try later, then `Buat Tiket`), else it may be past pickup. The journal keeps `NOT_DELETED`, followed by the courier's `errorMessages` redacted and bounded. A refused account (`KEY_REJECTED`, `ACCESS_BLOCKED`) deletes nothing and fails the read-back too: the INV keeps its state, unless its cancel was already unknown. An order known only by its `ORDER_ID` is sent as `orderIds`.
- **An unknown cancel (`cancel_unknown`)** ends in one of three ways. (1) The order is marked deleted or unlisted, or a `DELETE` is accepted: cancelled. (2) The courier moved the parcel (any provider status except `ready_for_pickup` and `cancelled`), seen by webhook, poll or manual sync alike: the INV is `issued` again and the cancel journal row fails. An INV without an AWB (held, then paid at Mengantar) is read back and takes the AWB of that answer; a webhook body alone never issues it. The poll therefore also reads every INV in this state, except one the courier reports `CANCELED`. (3) The operator checks it and the order is still listed: back to `issued` or `provider_unpaid_hold` (a COD order without an AWB: `reconciliation_needed`). While a cancel is running or unknown the INV takes no counter payment (`CANCEL_UNRESOLVED`), alone or in a Paket Massal, and is not in `Belum Dibayar`; it is not issued either (same code, no call), because the order may still exist at Mengantar. An INV that keeps the number of a refused order is never issued again, which is checked once more when the create is journaled. If a payment is already on record, the check only reads back: a live order keeps the payment, and an order that is gone asks for the void first (`VOID_PAYMENT_FIRST`), so a cancelled INV never holds an open receipt.
- **Interrupted requests:** the DO alarm also follows every create or cancel in flight. 90 seconds after the claim, a request whose object stopped becomes the unknown outcome (`reconciliation_needed` or `cancel_unknown`) and its read-back is armed, also when nobody opens the INV and also on an object that had no alarm.
- **Payment keys:** a repeated `mark_paid` key returns its first receipt; once that receipt was voided the key answers `PAYMENT_VOIDED` and records nothing.
