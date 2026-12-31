# 08 — OpenAPI 3.1 & Model Context Protocol (MCP) Contract (`geraiexpress-cfv2`)

`geraiexpress-cfv2` exposes both **OpenAPI 3.1 REST endpoints** and **stateless Streamable HTTP MCP servers** directly from Cloudflare Workers so outlet owners, reseller e-commerce stores, WhatsApp bots, and AI assistants integrate safely.

---

## 1. Single-Source Schema Pipeline (`Zod → OpenAPI 3.1 + TypeScript + MCP`)

1. All `/api/v1` request/response contracts are Zod schemas in **one route table** (`apps/worker/src/api-v1/index.ts`) that drives validation, scope checks and `/api/v1/openapi.json` (OpenAPI 3.1 through `z.toJSONSchema`). A route also names its success code when it is `201`, its media types and headers when it answers a file (labels), the schema of `data` for every JSON answer, which the tests check against real answers, and its own refusals as `[status, code, meaning]`; the refusals every route shares are added to them. `@hono/zod-openapi` is not used, and `/api/v1` is a plain handler, not a Hono router.
2. That single schema generates:
   - runtime validation and role-based DTO filtering inside the Worker,
   - `/api/v1/openapi.json` (OpenAPI 3.1.0) and interactive **Scalar API Reference (`/api/v1/docs`)**,
   - *(not built: no generated RPC client exists; the SPAs call `/api/app` and `/api/owner` through a small fetch helper)*,
   - JSON Schema `inputSchema` and safety annotations (`readOnlyHint`, `idempotentHint`, `destructiveHint`) for **MCP Tools**.
3. **Canonical Units Across All Schemas:**
   - Money: integer Rupiah (`_idr`, e.g., `24000`).
   - Weight: **integer grams (`weight_gram`, default `1000`, min `10`)**; dimensions in integer cm (`_cm`).
   - Shipment identifier: short `INV` slug (`"8k4m2p7"`). A request may also write it as `8K4M2P7` or `INV 8K4M2P7`; answers always use the slug.
   - Error messages: Indonesian (`error.message`) paired with stable English machine codes (`error.code`).

---

## 2. Three Scoped Surfaces

| Surface | Endpoint | Consumer | Authentication |
|---|---|---|---|
| **1. Outlet Partner OpenAPI & MCP** | `https://app.geraiexpress.com/api/v1/*` · Docs: `/api/v1/docs` · MCP: `https://app.geraiexpress.com/mcp` | Outlet Owner's AI assistant, reseller WooCommerce/Shopify stores, shop WhatsApp bots | `Authorization: Bearer gx_live_<token>` (SHA-256 hashed in D1, managed in `Pengaturan › API & MCP` (`/pengaturan/api-mcp`)) |
| **2. Mini-Site Public API & WebMCP** | MCP: `https://<gerai-slug>.geraimitra.com/mcp` (no `/api/public/*` family exists; the mini-site pages are server-rendered) | Public buyers/resellers & public AI shopping assistants | Strict per-IP rate limiting (+ Turnstile on browser forms; capped draft quota on MCP) |
| **3. Super Admin Internal Schema** | `https://owner.geraiexpress.com/api/owner/*` *(internal build artifact only; no public docs)* | `web-owner` console | `__Host-ge_owner` cookie + `aal2` TOTP |

Surface 1 is **off for every gerai until Super Admin turns it on** (DEC-392): without it a valid key gets `403 API_DISABLED` and
`API & MCP` is not shown in Pengaturan.

### Granular Token Scopes (`Pengaturan › API & MCP` (`/pengaturan/api-mcp`) — Owner Only)
- `rates:read` — search subdistricts & compare customer shipping rates (never exposes outlet net cost unless `finance:read` is also granted).
- `finance:read` — read outlet net costs, margins, synced Mengantar `/invoices` ledger, and dashboard analytics *(for Owner's private AI assistant only)*.
- `finance:sync` — trigger on-demand Mengantar `/invoices` synchronization (`POST /api/v1/finance/sync` & `sync_mengantar_finance`, rate-limited per outlet).
- `contacts:read` / `contacts:write` — read/manage `Kontak > Pengirim` and `Kontak > Penerima`.
- `shipments:draft` — create `INV` pre-booking drafts ready to weigh & pay at the counter *(recommended default scope for reseller store integrations & WA bots — zero balance spend risk)*.
- `shipments:issue` — issue INVs the counter has checked, paid or not (§3 "Before a resi is issued"), or trigger `pay-unpaid` via `GeraiVaultDO` *(requires `Idempotency-Key` header + per-key daily Rupiah cap)*.
- `tracking:read` — read shipment statuses and history, exception buckets, and `Meja Retur` queues. The list names the sender, the recipient and the recipient's area; phone numbers, addresses and contact ids in the shipment detail need `contacts:read` as well. The detail is built from a field allow-list: staff ids and counter notes reach no key, and a sender whose identity is hidden on the label (ADR-0005) stays hidden, id included, for every key. The search `?q=` follows the same rule: a complete phone number matches only with `contacts:read`, and a masked INV is found by its printed sender, never by the hidden sender's name, shop or phone.

---

## 3. Core OpenAPI v1 Endpoints (`/api/v1`)

| Method & Path | Required Scope | Summary |
|---|---|---|
| `GET /api/v1/areas?q=coblong` | `rates:read` | Search Mengantar subdistricts & postcodes (KV-cached). |
| `POST /api/v1/quotes` | `rates:read` | Input `destination_area_id`, `weight_gram` *(default `1000`)*, optional `length_cm/width_cm/height_cm`, `cod_fee_mode` (`none`, `buyer_bears_fee`, `sender_bears_fee`, `cod_all_in`, `dfod`), `cod_goods_amount_idr`, `declared_value_idr`, `dangerous_goods` → returns active couriers, `billable_weight_gram`, customer tariffs, dynamic courier requirements, and (if `finance:read`) net cost & margin. |
| `POST /api/v1/shipments` | `shipments:draft` | Allocates a new `INV` slug (e.g., `"8k4m2p7"`), stores draft/pre-booking, and returns `counter_url` (`https://<mini-site host>/lacak?q=<INV>`, which shows "Menunggu diserahkan ke gerai" until the counter takes the parcel); every call allocates a new INV; audited as `shipment.draft_create`; no QR image is returned. `expires_at`: End of the quoted price (30 minutes). The INV stays valid; the counter calculates the price again. An unavailable courier is `409 SERVICE_UNAVAILABLE` with that courier's own reason. |
| `GET /api/v1/shipments` & `GET /api/v1/shipments/:slug` | `tracking:read` | List or fetch shipment details. The list covers the last 180 days, except the tabs `belum-dibayar` and `menunggu-saldo` (every open one) and `?awb=` (exactly that AWB, spaces and case ignored, of any age). Drafts are not listed; read them by slug. |
| `POST /api/v1/shipments/:slug/issue` | `shipments:issue` | Atomically dispatches order to Mengantar via `GeraiVaultDO` (`Idempotency-Key` required). An answer without a resi carries `cause` and `cause_message` (spec 09 §3.2), as do the detail, `pay-unpaid` and the rows of `GET /bulk-imports/:id`; refusals of the account answer `409 KEY_REJECTED` / `ACCESS_BLOCKED`, a busy Mengantar `409 PROVIDER_BUSY`. |
| `POST /api/v1/shipments/:slug/pay-unpaid` | `shipments:issue` | Completes payment via Mengantar `POST /order/pay-unpaid` after balance top-up. |
| `POST /api/v1/shipments/:slug/labels` | `shipments:issue` | Body `{ format: label_10x15_with_stub \| label_10x10 \| label_10x15 \| roll_58mm, reprint_reason? }` (no `part` field) → the response body is the PDF (`application/pdf`, 100 mm formats) or the raw ESC/POS bytes (`application/octet-stream`, 58 mm). Increments `print_count` when the **parcel label** is generated (stub-only/receipt-only reprints do not). Second label print requires `reprint_reason`. `x-refused` counts the INVs left out and `x-refused-inv` names them as `slug:CODE`, comma-separated, at most 50 (both formats, also on `labels/bulk`). |
| `POST /api/v1/bulk-imports` | `shipments:issue` | Body: `sender_id`, `service_code`, `cod_fee_mode` (`none \| buyer_bears_fee \| sender_bears_fee \| cod_all_in`; no `dfod`) and `csv` text or `rows` JSON (≤ 200; fields and headers below) → batch id; `GET /api/v1/bulk-imports/:id` returns per-row `ready`/`errors`; `POST /api/v1/bulk-imports/:id/commit` creates INVs for ready rows (queued dispatch; body `{ prohibited_ack: true }`, `Idempotency-Key` required). Same parsing and validation as POS (spec 03 §1.3); a service that does not exist or is off is `422 INVALID_SERVICE`. |
| `POST /api/v1/labels/bulk` | `shipments:issue` | Body `{ slugs: [...] (1–50), format }` → one merged PDF, or ESC/POS bytes for `roll_58mm`; two spellings of one INV print one label; rejects > 50 with `422 BULK_LIMIT_EXCEEDED`. |
| *(not exposed)* | — | Counter payment and sender-payout mutations (`mark_paid`, `void_payment`, `sender_cod_payout`, `void_sender_payout`) are **POS-only** (session + device), never via API keys or MCP, so integrations cannot mark customer money as received. |
| `GET / POST /api/v1/contacts/senders` | `contacts:*` | Manage `Kontak > Pengirim` (walk-in & reseller masking profiles). `wa_verified_*` is read-only over the API; changing `true_phone` clears it. The lists take `q`, `page` (from 1; a page past the end returns the last one) and `limit` (1–200, default 50). `area_id` always needs `area_label`, the `label` of the item chosen in `GET /areas`: it is printed as the district. A changed `area_id` without `postal_code` clears the old postal code. |
| `GET / POST /api/v1/contacts/recipients` | `contacts:*` | Manage `Kontak > Penerima` + COD delivery/return stats. Same `page`, `limit`, `area_label` and postal code rules; `street`, `area_id` and `area_label` are required. |
| `GET /api/v1/finance/summary` | `finance:read` | Read Dual-Book financial summary and synced Mengantar balance. Estimated and cash profit in summary cover the last 30 WIB days (`profit_period` `{ from, to, days }`); balance, reserve, COD waiting and debt to senders are the current state. `discrepancies` counts every open Selisih. |
| `POST /api/v1/finance/sync` | `finance:sync` | Trigger rate-limited on-demand Mengantar `/invoices` sync; `409 KEY_REJECTED` while Mengantar restricts the seller (spec 09 §3.2). |
| `GET /api/v1/exceptions?bucket=` | `tracking:read` | One of the six `Kendala` buckets (`tidak_bergerak`, `gagal_antar`, `selisih_berat`, `bisa_klaim`, `bertentangan`, `perlu_tindakan` = not issued, outcome unknown, or cancelled by the courier while the order still exists at Mengantar) and the count of each. |

### Before a resi is issued

- **Counter check:** a draft made with an API key is issued only after the counter confirmed that it holds no prohibited
  goods (ADR-0005). A key cannot give that confirmation: until then `issue` and `issue_paid_shipment` answer
  `422 COUNTER_CHECK_REQUIRED`, for COD and Non-COD, and `field_errors` names whatever else is missing. Paket Massal rows
  are confirmed by `prohibited_ack` in `commit`.
- **Payment:** `issue` does not require the counter payment. An unpaid INV stays unpaid; read `counter_payment_status`
  first. The tool name `issue_paid_shipment` is kept because clients already call it.
- **Goods value:** `declared_value_idr` is the basis of Mengantar's compensation for a Non-COD parcel, at no extra charge.

### Paket Massal rows

`rows` items: `name`, `phone`, `street`, `area`, `weight_gram` (required for a `ready` row), `postal_code`, `content`,
`length_cm`, `width_cm`, `height_cm`, `cod_goods_amount_idr`, `declared_value_idr`, `note`. The older keys `areaText`,
`postalCode`, `weightGram`, `lengthCm`, `widthCm`, `heightCm`, `codIdr` and `declaredIdr` still work and are marked
`deprecated`. Any other key is `422` and named. `csv` takes the 14 headers of `TEMPLATE_HEADERS`
(`packages/domain/src/bulk`), separated by commas or semicolons; required: `Nama Penerima`, `No HP`, `Alamat`,
`Kecamatan/Kota`, `Berat (gram)`. `Kelurahan/Desa` is optional and is read together with `Kecamatan/Kota` (DEC-369). A row with a COD amount in a batch with `cod_fee_mode: none` is booked as
`buyer_bears_fee`.

### Errors and limits

- `openapi.json` lists every refusal of a route with its status, code and meaning.
- `field_errors` uses the field names of the request, with plain Indonesian messages (`apps/worker/src/http/zod-errors.ts`);
  names of the shared services are mapped in one place (`REQUEST_FIELD` in `api-v1/index.ts`).
- A body that is not empty and not JSON is `400 INVALID_JSON` before anything happens; an empty body means `{}`.
- An unknown query parameter is `422`. An unknown body field is ignored, except inside `rows`.
- Limits: 60 requests per minute per key and IP address; 30 quotes and drafts per minute per gerai, apart from the
  counter's own allowance (spec 10 §4.4); 20 issued INVs per minute per gerai, shared with the counter; one finance sync
  per 30 seconds; the daily Rupiah cap per WIB day. Every `429` carries `Retry-After`; for `DAILY_CAP_REACHED` it is the
  time until 00.00 WIB.

### Retries and `Idempotency-Key`

`issue`, `pay-unpaid` and `commit` require an `Idempotency-Key` (8–64 of `A-Za-z0-9_-`). The key is validated, not stored
and not compared: the guard is the INV or batch itself inside the gerai's own `GeraiVaultDO`, so it also holds for a
repeat with another key, another API key of the gerai, or `issue_paid_shipment` over MCP.

| Call | Repeat after success | At the same time | After an error |
|---|---|---|---|
| `issue` | `200` with the current `state` and `awb`; no second order, no second cap reservation | `409 DISPATCH_IN_PROGRESS` or the `200` | Refused by Mengantar (`422`): nothing was created, so the same key may try again; if the courier refused an order that exists there, a repeat is `409 REFUSED_ORDER_OPEN` (cancel the INV at the counter), and `409 CANCEL_UNRESOLVED` while that or any other cancel of the INV is running or unknown. Unknown answer: read back first (ADR-0004) |
| `pay-unpaid` | `200 { state: "issued", awb }`; Mengantar is not paid again | `409 PAY_IN_PROGRESS` or the `200`; `409 CANCEL_IN_PROGRESS` while the counter cancels an INV of the same Mengantar batch | `402`: this INV was not paid, so the same key may try again. Unknown answer: read back, never paid blindly |
| `bulk-imports/:id/commit` | `200` with the number of INVs the first commit created | Same as after success | `409`/`429`: nothing was created, so the same key may try again |

`503 TENANT_NOT_READY` (the gerai's data is being updated) says nothing about the INV or batch: repeat the same call,
never make a new INV. The `200` of a commit means the INVs exist, not that they are issued: read their AWBs with
`GET /bulk-imports/:id`, which, like a repeated commit, also restarts a dispatch that has not moved for five minutes.

A key value reused for another INV, batch or gerai acts only on the resource named in the path. `quotes` stores no INV;
`shipments` and `bulk-imports` take no key: each call makes a new draft or batch, which spends nothing until it is issued
or committed.

> **Implementation note (TASK-503, 2026-11-16):** the route table in `apps/worker/src/api-v1/index.ts` is the single
> source for runtime validation, scope checks and `/api/v1/openapi.json` (OpenAPI 3.1 via `z.toJSONSchema`; Scalar
> reference at `/api/v1/docs`). Keys are `gx_live_` + 43 base64url chars, stored as a peppered SHA-256 in
> `tenant_api_keys` (control `0011`); `shipments:issue` keys require a daily Rupiah cap (WIB day, counter due +
> effective gerai cost per INV), accounted in the tenant object (`api_key_spend`, tenant `0022`) in the same
> transaction as the dispatch journal, pay-unpaid journal or bulk materialization: one reservation per INV, kept for
> held and ambiguous orders, released only when non-issue is established (rejected, not found, cancelled). Audit rows written by a key carry
> `actor_type = 'api_key'`. Not yet built: `part: stub_only` on labels (the proof-only print exists in the outlet app only) — ignored if sent.
>
> **DEC-238 (2026-11-17):** `POST /api/v1/quotes` and `POST /api/v1/shipments` accept `declared_value_idr` (Non-COD
> goods value `0`–`999.999.999`; Anteraja, Pos and SPX accept `1.000`–`10.000.000` only; sent to Mengantar as `goodsValue`; replaces the unused `declared_item_value_idr`) and
> `dangerous_goods` (boolean; only SiCepat / iDexpress quote); `POST /api/v1/shipments` also accepts `quantity`
> (`1`–`999`) and `delivery_instruction` (≤ 120 chars). Courier limits (COD caps, goods-value bounds, 50 kg) surface
> as unavailable cards with Indonesian reasons.
>
> **TASK-766:** a courier without pickup at the gerai's area is an unavailable card for REST and MCP alike (spec 04 §1),
> and `/issue` answers `409 PICKUP_UNAVAILABLE`. `dropOffOnly` is true only when the gerai chose `Antar ke agen`.
> `nextPickupAt` is the pickup slot an issue now would book (Unix ms; `null` for drop-off and unavailable cards).

---

## 4. MCP Tool Catalog (Stateless Streamable HTTP)

### 4.1 Authenticated Outlet MCP (`https://app.geraiexpress.com/mcp`)
Inputs are the REST body schemas themselves, so every field of `POST /quotes`, `POST /shipments` and the contact routes is
also a tool argument. All tool inputs are strict (`additionalProperties: false`): an unknown argument is
`INVALID_ARGUMENTS`. A failed tool returns `{ error: { code, message, field_errors? } }` as text and `structuredContent`.
- `search_subdistrict_areas` (`readOnlyHint: true`, `rates:read`)
- `compare_courier_rates` (`readOnlyHint: true`, `rates:read` — `weight_gram` defaults to `1000`)
- `check_cod_recipient_risk` (`readOnlyHint: true`, `tracking:read`)
- `create_shipment_inv_draft` (`idempotentHint: false`, `shipments:draft` — creates an `INV` draft for counter handover; every call allocates a new INV)
- `issue_paid_shipment` (`idempotentHint: true`, `destructiveHint: true`, `openWorldHint: true`, `shipments:issue` — gated by the counter check, `GeraiVaultDO` + daily cap; does not require the counter payment)
- `get_shipment_by_inv_or_awb` (`readOnlyHint: true`, `tracking:read` — of any age; phone numbers and addresses only with `contacts:read`)
- `list_attention_shipments` (`readOnlyHint: true`, `tracking:read` — stuck >48h, undelivery, weight diff, claim expiring, conflicting status, not issued)
- `list_pending_returns_at_gerai` (`readOnlyHint: true`, `tracking:read`)
- `get_gerai_financial_analytics` (`readOnlyHint: true`, `finance:read` — synced Mengantar balance, COD pipeline, profit, courier RTS % for the chosen period; `finance.summary` is the current state with profit over `profit_period`)
- `sync_mengantar_finance` (`idempotentHint: true`, `openWorldHint: true`, `finance:sync` — triggers immediate `/invoices` sync)
- `upsert_sender_or_recipient_contact` (`contacts:write` — a recipient needs `street`, `area_id` and `area_label`)

### 4.2 Public Outlet Mini-Site MCP (`https://<gerai-slug>.geraimitra.com/mcp`)
Exposes 5 strictly public, tenant-scoped tools: `get_gerai_outlet_info`, `search_areas`, `quote_public_shipping_rates` (`weight_gram` default `1000`), `create_public_prebooking_inv`, and `track_public_shipment_privacy_safe` (initials-only PII truncation enforced).

- `quote_public_shipping_rates` also takes `length_cm`, `width_cm`, `height_cm` (whole cm, 1–300, all three or none) and
  `service_class` (`regular` | `cargo`, default `regular`). An unknown argument is refused, never ignored. Each rate
  carries `billed_weight_gram`; `counter_service_fee_idr` is the gerai's own counter fee (`null` when off), which the
  rates do not contain, and `note` says so. Prices equal the mini-site and the counter; cost and margin are never sent.
- `create_public_prebooking_inv` keeps `sender_store` only while the gerai offers `Dropship Toko`; otherwise the store is
  not stored and the answer carries `note`. A store name with a link is refused (`INVALID_PREBOOKING`), as on the form.
  The booking rules of spec 05 §2.2 apply here too.

---

> **Implementation note (TASK-504, 2026-11-16):** both servers are stateless Streamable HTTP (POST JSON-RPC → JSON
> reply; GET 405; protocol 2025-06-18 / 2025-03-26 / 2024-11-05) in `apps/worker/src/mcp/`. Outlet tools are adapters
> over the `/api/v1` route table (`invoke`), so validation, scopes, Idempotency-Key, the daily Rupiah cap and the
> Kasir projection are shared with REST; `tools/list` shows only the key's scopes; supporting REST twins added:
> `GET /contacts/recipient-risk`, `GET /exceptions`, `GET /returns`, `GET /finance/analytics`,
> `POST /contacts/{senders,recipients}/{id}`. The public server adds a fifth read-only tool, `search_areas`, because
> quoting needs an area id; drafts are capped 5/h per IP and 50/WIB day per gerai, every call 30/min per IP.

## 5. Prompt-Injection & Audit Defenses
- Untrusted parcel/address strings returned to MCP clients are structured JSON fields; tokens lacking `finance:read` or `shipments:issue` are rejected in the shared `invoke()` of the route table (used by REST and MCP alike) regardless of LLM prompt instructions.
- Every API/MCP write logs `actor_type` (`api_key` | `mcp_client`) and `api_key_id` in the outlet's audit trail.
