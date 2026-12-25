# ADR-0004: Per-Outlet Atomic Serialization via Durable Object (`GeraiVaultDO`)

- **Status:** Accepted (2026-11-12)
- **Related:** DEC-201, DEC-211, DEC-216

## Context
At a busy counter, two staff devices may submit the same shipment or click `Tandai Lunas & Cetak` twice on a slow mobile connection. Furthermore, Mengantar's Public API:
1. Provides **no native idempotency key** on `POST /order` or `POST /order/pay-unpaid`, and
2. Rejects concurrent batch creation on J&T Premium and SiCepat with HTTP 409 (`Batch Concurrency` rule).

Relying solely on uncoordinated Cloudflare D1 queries across external network calls would risk duplicate provider orders, double balance debits, race conditions during `/invoices` balance sync, or stale API key rotations.

## Decision
Instantiate one **Durable Object (`GeraiVaultDO`) per `tenant_id`** as the single-threaded serialization gate for all state-critical outlet operations:
1. **Provider Order Dispatch & `pay-unpaid`:** writes an `in_flight` journal entry keyed by `idempotency_key` and `INV` slug (`destinationMark`) into DO storage *before* calling Mengantar; serialises creates as follows: one call at a time per `INV`, and for J&T (every service booked as `JT`) and SiCepat one create at a time per gerai across counter, Paket Massal, API and the same-key resend, because Mengantar numbers those resi itself (an in-memory queue in the object, held from the suspension, key and quote-expiry re-check through the `POST /order` answer, never during a read-back); other couriers run in parallel, and Paket Massal batches run one after another; a create started outside this object (Seller Web, another app) can still be refused with an uncoded `409`, which is `PROVIDER_BUSY` and retryable; transitions ambiguous network drops to `reconciliation_needed` (never blind retry). An unknown create is settled in two steps (TASK-738): **read back** with `GET /order` by the receiver name of the journaled request over the WIB days since the attempt, matched on `destinationMark` (`keyword` searches the order number, the AWB and the receiver name only — never `destinationMark`); when that finds nothing and the key is younger than 23 h, **the journaled request is sent again under the same `idempotencyKey` and body**, which Mengantar replays or creates exactly once. Only a refusal of that resend, or an attempt older than the key, returns the INV to `draft` for a new key. Every `pay-unpaid` call carries its journal key (`gx-pay-<uuid>`, ≤ 50 chars) as Mengantar's `idempotencyKey` (TASK-744, Public API 2.1.0); `409 IDEMPOTENCY_REQUEST_IN_PROGRESS` / `IDEMPOTENCY_REQUEST_UNRESOLVED` are unknown outcomes (read back, never recorded as failed). A `pay-unpaid` Mengantar accepted (2xx, or a read-back with `isPaid: true`) keeps its batch read-back-only until an AWB appears, and `400 "no unpaid orders in this batch"` is read back, not recorded as a failed payment. Immediately after a paid `POST /order` succeeds, performs one bounded `GET /order?order_id=` read-back (`<= 5s` budget) to capture `DESTINATION_CODE` into `sorting_code` before printing (if the read-back times out, prints the subdistrict/postcode fallback immediately and backfills `sorting_code` asynchronously).
2. **Per-Tenant CSPRNG `INV` Slug Allocation & Receipt/Manifest Sequencing:** generates 7-char Crockford Base32 slugs using `crypto.getRandomValues` scoped to `(tenant_id, slug)` (regenerating on a `UNIQUE` conflict in the object's own SQLite store, ADR-0006), plus immutable receipt/void and manifest sequence ordering.
3. **Cashier Shift Lifecycle:** enforces at most one open shift per cashier/drawer and atomic expected-vs-counted cash closing.
4. **Mengantar Financial Sync Cursor:** serializes incremental `GET /invoices` ingestion per outlet so no invoice is double-applied to the local mirror book.
5. **Seller Key Rotation Fence:** increments expected `key_version` before calling Partner `api-key/regenerate` and atomically persists both the new `apiKey` and rotated `callbackSecret` (when non-null).

*(Amended by ADR-0006, 2026-11-15:)* the object also **stores** all of the tenant's tables in its SQLite storage, so lists and dashboards for one gerai are RPC reads on the object. Only cross-tenant views (Super Admin search, `/lacak` lookup by AWB) use the D1 `shipment_index`; mini-site pages are edge-cached SSR; rate quotes call Mengantar and cache areas in KV.

## Consequences
- **Positive:** rock-solid per-outlet serializability with zero cross-tenant lock contention and automatic hibernation when the counter closes at night.
- **Discipline:** external `fetch` calls inside `GeraiVaultDO` must enforce explicit `AbortSignal.timeout(15_000)` deadlines after persisting the pre-call journal.
