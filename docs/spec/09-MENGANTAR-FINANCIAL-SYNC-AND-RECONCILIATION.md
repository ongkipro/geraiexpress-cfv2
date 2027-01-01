# 09 — Dual-Book Financial Accounting & Precision Mengantar Sync (`geraiexpress-cfv2`)

- **Related Decisions:** `DEC-203`, `DEC-216`
- **Primary Evidence:** Verified Mengantar Public API `GET /api/public/{API_KEY}/invoices` read-only capture (150 invoices / 554 `subItems` verified, 5 observed top-level types), Mengantar client bundle invoice mapper (`411606a4_5a5ed2d.js` for additional subtype awareness), and the `POST /order/pay-unpaid` operations contract. The app reads `GET /invoices` and `GET /order`; it does not call `GET /batch`.
- **Docs read:** Mengantar Public API docs **v2.3.2** and Partner docs **v2.2.0**, re-read in full on 2026-12-27 (unchanged since 2026-12-25); compared again on 2026-12-30 at Public **v2.3.3** and Partner **v2.2.1** (TASK-857). What the product calls, what it leaves out and what the docs leave open: §5.

---

## 1. Architectural Principle: Dual-Book Accounting (Zero Guesswork)

Under Scheme 1 (`DEC-203`), each outlet owns its Mengantar seller balance (top-ups, Non-COD shipping debits, return-shipping debits, weight adjustments, COD payouts, claim refunds, and bank withdrawals happen in Mengantar), while walk-in cash/QRIS collection and packing add-ons happen physically at the outlet's counter.

`geraiexpress-cfv2` maintains **two linked, append-only books** per outlet:
1. **Book 1 — Local Counter Cash Book (`counter_receipts` + `cashier_shifts`):** authoritative for physical counter money (`Tunai`, `QRIS`, `Transfer`, `Void`, shop `Packing Add-Ons`, and `Cashier Shift` drawer counts).
2. **Book 2 — Mengantar Seller Mirror Book (`mengantar_invoice_mirror` & `mengantar_invoice_subitems`):** an idempotent mirror of Mengantar's `GET /api/public/{API_KEY}/invoices` stream, reconciled 1:1 to local `shipments` (`(tenant_id, slug)`) via `cnote_no` (AWB) first, then `ORDER_ID`. The `batch` code is stored on the mirror row but is not used for matching.

**Realized vs Estimated Profit:**
- **`Estimasi Laba` (accrued):** per mode, `(P - N) + K + S - V` (spec 02 §3.3) from issue time; for COD modes the
  counter-due may be only `K + S - V`, so profit is **never** computed as `counter_total_paid_idr - gerai_shipping_cost_idr`.
- **`Laba Kas` (cash-realized, `Sync Mengantar ✓`):** exactly the predicate and value in spec 02 §3.5 — counter part
  `paid`/`not_required` **and** provider side reconciled (`provider_reconciled_cost_idr` for Non-COD,
  `reconciled_provider_cod_credit_idr` for COD), minus the return shipping and adjustments Mengantar has already taken. A returned, lost or courier-cancelled COD
  without a credit counts once it has such a debit or an early payout. Provider reconciliation alone never marks an unpaid counter customer
  as paid (DEC-220). Dashboard and `Keuangan` show both labels side by side, never summed.
- **`quote_drift`:** an order whose raw `COD_FEE` or reconciled debit differs from the frozen quote (spec 02 §3.3) is
  listed under `Selisih Sync` with both numbers; nothing is re-sent or cancelled automatically.
- **Sender COD payable** is a liability of the outlet to the walk-in sender, distinct from Mengantar's seller credit;
  `Keuangan` shows `Hutang COD ke Pengirim` until the outlet records `sender_cod_payout`.

---

## 2. Verified Mengantar `/invoices` Contract & Integer-Money Hygiene

### 2.1 `GET /api/public/{API_KEY}/invoices` Fields & Non-Integer `COD_FEE` Rule
Query parameters sent by the SDK (`packages/mengantar-sdk/src/public/client.ts`): `cursor`, `size` (50), `invoiceFilter` (default `all`), `dateRange`, `updatedSince` (pending rescan, v2.1.0); every invoice carries `updatedAt`; the next page is read from `nextCursor`. `page` and `keyword` are not used.
- **Top-level invoice fields:** `_id`, `inv_number`, `type`, `status` (`statusCleared | statusExpired | ...`), `courier`, `ORDER_ID`, `cnote_no`, `amount` (integer), `total` (integer), **`balanceAmount` (running balance — non-integer float in ~68.5% of live production rows due to internal `COD_FEE` residue, rounded to integer Rupiah in `balance_amount_idr` with the verbatim float preserved in `raw_json`)**, `adminCleared`, `isViolation`, `description`, `createdAt`, `updatedAt`, `balanceAdjustmentStatus`, `balanceAdjustmentInvoiceId`, `subItems[]`.
- **PII Stripping Rule:** `subItems[]` carry `RECEIVER_NAME`, `RECEIVER_PHONE`, `GOODS_DESC`, and `PICKUP_NAME`. The sync worker **strips all PII fields** before persisting `mengantar_invoice_subitems`. Public API v2.0.7 adds a top-level `paymentSettings` (bank name, account holder name, account number masked to its last 4 digits) on some invoices; it is dropped before `raw_json` is stored (`stripPii`), so the mirror never holds the seller's bank account.
- **Non-Integer `COD_FEE` & Signed Cashflow Normalization (Live-Verified 2026-11-26, `TASK-604`):**
  - **Order answers carry it too (rule).** The `COD_FEE` of a `POST /order` or `GET /order` answer may be a
    non-integer number (`332.99999999999994`, production, one observation of 2026-12-27). It is accepted as sent,
    stored only as text (`shipments.provider_cod_fee_raw_text`) and compared with the frozen fee `F` as exact decimal
    text: `quote_drift` is set when they differ by 1 Rupiah or more (`isQuoteDrift`). No `_idr` column takes it and
    nothing rounds it; the fee charged at the counter is the integer `codFee` of the estimate, and a non-integer
    `codFee` there refuses the COD quote instead of being rounded (spec 02 §3.3). Whether Mengantar rounds up or to
    the nearest Rupiah is open (§5.4 item 13).
  - In Mengantar captures, `subItem.COD_FEE` is a non-integer float (`COD_AMOUNT × 3.33%`), whereas **`subItem.amount` (`== COD_AMOUNT - estimatedSpecialPrice`) is an exact integer**. Therefore `mengantar_invoice_subitems` stores `amount_idr`, `cod_amount_idr`, `estimated_price_idr`, and `estimated_special_price_idr` as `INTEGER`, while storing `cod_fee_raw_text` as verbatim `TEXT` (never rounded into an `_idr` money column).
  - Live production `/invoices` emits **positive** `amount` for `typePayment` & `typeWithdraw` (even though both debit the seller balance), **negative** `amount` for claim `typeRefund` (even though claims credit the balance), **positive** `amount` for deleted-order `typeRefund`, and credits `total` (not `amount`) on `typeAddBalance`. `applyInvoice` normalizes `mengantar_invoice_mirror.amount_idr` to signed seller-wallet cashflow (`+` credit, `-` debit: `typeAddBalance -> +|total ?? amount|`, `typePayment`/`typeWithdraw -> -|amount|`, `typeRefund -> +|amount|`, `typeReconciliation`/unknown -> verbatim `amount`) so `settleBalance()` and the `/keuangan` ledger agree. Running-balance checks allow `±Rp1` rounding tolerance for Mengantar's float `balanceAmount` residue and flag any gap `>= Rp2` as `balance_gap`.

### 2.2 Mapping of Observed & Bundle-Known Invoice Types

| `invoice.type` | Provenance | Meaning & Structure | Local Sync & Reconciliation Action |
|---|---|---|---|
| **`typeAddBalance`** | **Observed** (live prod `/invoices`) | Seller balance top-up (`statusCleared` / `statusExpired`). Wallet is credited by `total` (`total >= amount`). *(Public API has no `POST` top-up endpoint; sellers top up in Mengantar Web/App).* | Upsert mirror row (`amount_idr = +|total ?? amount|`); when `statusCleared`, update `synced_balance_idr`. After every successful sync the object (`recoverUnpaid`) first settles interrupted `pay_unpaid` attempts by read-back, then pays `provider_unpaid_hold` batches itself as the `system` actor, oldest first, one call per batch, while the synced balance covers provider net + insurance; batches it cannot cover wait for the next top-up. |
| **`typePayment`** | **Observed** (live prod `/invoices`) | Positive top-level `amount` debiting seller balance:<br>1. `"Payment for Non-COD batch <batch>"` (`subItems[].amount == -estimatedSpecialPrice`)<br>2. `"Payment for returned order <AWB>"` (**Return shipping debit**; the plural `returned orders` counts too)<br>3. Descriptions containing `"penyesuaian"` *(weight/Cordest adjustment)* | Normalize `amount_idr = -|amount|`; match `cnote_no`, then the order number (sub-item `ORDER_ID`, else its `description`), to `(tenant_id, slug)`:<br>• Batch payment → set `provider_reconciled_cost_idr` & `provider_invoice_reconciled`.<br>• Return payment → `reconciled_extra_adjustment_idr` = sum of cleared `"returned order"` debits for that INV (`NULL` when one split is unknown), which also removes the INV from the return exposure (`finance/reserve.ts`) and lowers its Laba Kas (spec 02 §3.5).<br>• Order lines of a return or adjustment invoice link each to the order they name; a line that names an unknown order is `unmatched`, never charged to another INV.<br>• `"penyesuaian"` → a `finance_discrepancies` row of kind `adjustment` once cleared (shown under `Selisih Sync`). Until then its amount is reserved, once per invoice: `Saldo Aman` = synced balance − return exposure − adjustments not yet debited (spec 02 §4); a debited one is never deducted a second time, whether or not its `Selisih` row is resolved; it is not added to `reconciled_extra_adjustment_idr`, but Laba Kas subtracts it from the mirror. `finance/debits.ts` holds the one predicate for both kinds: sync, Laba Kas and reserve use it. One `Selisih` row per INV with its own part; `actual_idr` is `NULL` while the split is unknown. |
| **`typeReconciliation`** | **Observed** (live prod `/invoices`) | COD Auto-Reconciliation payout (`invoice.amount == sum(subItems.amount)`; per-AWB `subItem.amount == COD_AMOUNT - estimatedSpecialPrice`). | Match each `subItem.cnote_no` → set `reconciled_provider_cod_credit_idr = subItem.amount` (Mengantar seller credit, not the sender payable) & mark `provider_invoice_reconciled`; flag a `Selisih Sync` row if it differs from `expected_provider_cod_credit_idr`. |
| **`typeRefund`** | **Observed** (live prod `/invoices`) | Two live-verified credit subtypes (both normalized to `amount_idr = +|amount|`):<br>1. Claim credit (negative raw `amount`): `"Claim approved for damaged or lost / returned order <AWB>"`.<br>2. Deleted Non-COD order refund (positive raw `amount`, verified 2026-11-26): `"Return for deleted Non-COD order <ORDER_ID> from batch <BATCH>"`. | Match `cnote_no`, `ORDER_ID`, or `/order\s+([A-Za-z0-9-]+)/i` from description to `(tenant_id, slug)`:<br>• Claim credit for a damaged or lost parcel → link to INV and mark `shipment_claims.status = 'paid'` with `paid_invoice_id` (`Klaim disetujui`).<br>• Claim credit for a returned order (`Klaim retur disetujui`), deleted-order return (`Pengembalian batal`) and any other text (`Pengembalian dana`) → link to INV only; do **not** call `markClaimPaid`. A claim already paid is never reopened, and an INV settled by a refund gets no second paid claim from a later one. `refundKind()` is the one rule for sync, list and CSV. |
| **`typeWithdraw`** | **Observed** (live prod `/invoices`) | Seller balance withdrawal to bank (`statusCleared`, positive raw `amount` debiting balance). | Normalize `amount_idr = -|amount|`; record payout in mirror & update `synced_balance_idr`. |
| `typeCorrection`, `typeDeduction`, `typeMismatchM/P`, `typeAddBalanceCredit`, `typeWithdrawal`, `typeWithdrawApi`, or **any unknown `type`** | *Bundle-derived / Open-ended* | Additional adjustment or future provider types. | Never drop unknown types: persist verbatim in `mengantar_invoice_mirror` and surface unlinked/unrecognized rows in the **`Selisih Sync`** review tab. |

**Findings follow the invoice.** Each read of an invoice replaces its open `Selisih` rows by what it finds now: a row whose order was linked since, that moved to another INV, or whose invoice failed or expired (nothing was debited or credited) goes away. A row of an unknown type stays, unless the invoice is older than the gerai's first order (§4). `balance_gap` rows belong to the running-balance check (§4). A row the owner closed stays closed: one row, or 1 to 100 at once with one reason (`POST /api/app/finance/discrepancies/resolve`, `{ ids, reason }`, 5 to 200 characters; not in `/api/v1`), and each row keeps its own audit entry.

---

## 3. Low-Balance Orders (`provider_unpaid_hold` → `POST /order/pay-unpaid`)

When seller balance is insufficient on Non-COD `POST /order`, Mengantar returns HTTP 200 with `ORDER_ID`, `batch` (code), `batch_id` (**24-hex `_id`**), `isPaid: false`, and `cnote_no: null` (verified live 2026-11-26). Calling `POST /order/pay-unpaid` while balance is still insufficient returns HTTP `400 {"success":false,"message":"balance is not enough"}` (no `code` field); `GeraiVaultDO.payUnpaid` maps both `INSUFFICIENT_BALANCE` and message patterns (`balance is not enough` / `saldo tidak cukup`) to HTTP `402 INSUFFICIENT_BALANCE` with the Indonesian message.

Only a **Non-COD** order can be in this state. A COD order without a resi, also one with `isPaid: false`, is `reconciliation_needed` and is read back; `payUnpaid` refuses it (`409 COD_NOT_PAYABLE`), and a COD hold stored before this rule moves there on its next read-back. An order whose number is on record is read back by that number.

1. **Balance advice before issuing (role-safe, advisory):**
   - Non-COD only: Mengantar does not charge a COD order at creation, so COD never gets the advice and never waits for balance. The issue button is never disabled by it.
   - **What is compared:** Mengantar's own balance against the debit (`provider_net_shipping_idr` + insurance). The return reserve lowers `Saldo Aman` only (spec 02 §4); Mengantar does not hold it back. For a held INV the debit is that of its whole held batch; for a Paket Massal in state `ready` it is the sum of its Non-COD rows, and one row with an unknown cost makes the total unknown (`NULL`, not 0).
   - **How fresh:** `GET /invoices?size=1` on demand (`balance` is the current one), 3 s timeout, one call at a time per gerai, never polled. A known balance that covers the debit costs no call. A low balance is claimed only from a value at most 60 s old; after an `INSUFFICIENT_BALANCE`, a new hold or `Cek Saldo` at most 10 s. A failed try is reused for the same time and claims nothing (`balance_sufficient: null`); issuing goes on. After a hold only a reading made since says that the balance is enough: the page of a held INV reads it again when the last one is older than 60 s, and a covering balance read before the hold or the refused payment is never reused. The steps of issuing itself (saving the parties, `/issue` of API v1) never wait for a balance read. A finance sync that began before an on-demand read keeps the on-demand value. The read time shown is the newer of this read and the last finance sync; the read itself is not a finance sync and leaves `last_invoice_synced_at` alone.
   - **`Gerai Admin` sees:** *"Saldo Mengantar Rp 12.000 (dicek 14.05 WIB), perkiraan potongan Rp 19.200. Resi mungkin menunggu saldo. Kiriman COD tetap bisa dikirim."* with `Cek Saldo` (`POST /api/app/balance/refresh`, owner only). A `403` on the read says *"Saldo belum bisa dibaca: periksa izin Check balance pada API key di Mengantar."*
   - **`Kasir` sees only:** *"Saldo pengiriman gerai sepertinya belum cukup, jadi resi mungkin menunggu saldo. Beri tahu pemilik gerai. Kiriman COD tetap bisa dikirim."* The API sends a Kasir the boolean alone (`balance_sufficient`, and `balanceSufficient` per Non-COD card of `/quotes`); balance, debit, read time and read error are owner-only keys (`AGENTS.md §3.4`).
2. **Crash-Safe `pay-unpaid` Settlement:**
   - Because repeat-call idempotency on an already-paid batch is treated as **non-idempotent**, `GeraiVaultDO` serializes per batch (`pay:<batch_id>`), writes a `pay_unpaid` `in_flight` journal before calling `{ courier, batch_id: mengantar_batch_object_id }`, and **always reads back `GET /order?order_id=`** per member before retrying or unlocking label printing. A 400 `PAY_UNPAID_FAILED` may follow a partial payment: every member is read back, paid ones are issued, and the rest may be paid again with a new key only after a clean read-back. Errors are read by `code` (docs "Pay unpaid", error responses); a 4xx `NO_UNPAID_ORDERS` (lion, anteraja, pos, spx: nothing in the batch is unpaid) counts as an accepted payment and is read back, never as a failed one. A message is matched only on a 4xx answer without a `code` (the live low-balance 400 above, and the same nothing-to-pay text): another `code`, or a 5xx, with the same words is neither. `INSUFFICIENT_BALANCE` is always a low balance, also where it came back for a batch with nothing unpaid (§5.4 item 10).
   - **Paid evidence is kept:** the batch is paid as one, so a read-back (click, timer, poll or cancel) that shows `isPaid: true` or an AWB on any Non-COD INV of it marks every open `pay_unpaid` attempt as accepted. From then on the batch is only read back, also when a later view lags or that INV is cancelled; the way out for an INV whose AWB never comes is `Batalkan`. When no attempt is open (paid in Mengantar's own dashboard), the read-back journals an accepted one while an INV of the batch still waits for a resi. The exception is an open attempt that Mengantar itself answered with `PAY_UNPAID_FAILED`: there one paid INV says nothing about the others. That also holds when the attempt is closed already because its read-back lagged: while that run is the last payment sent (one refused for certain does not count), a late paid INV is journaled as failed midway, not as accepted. The AWB of a COD INV proves no payment.
   - **What ends an open attempt:** click and timer share one rule (`payVerdict`). It looks at the Non-COD INVs of the batch, without those the courier refused, as this read-back shows them. While an attempt is open nothing is sent; two rules decide: a batch Mengantar may have been paid for is not paid again, and no unpaid INV waits for ever after a clean read-back. Where both cannot hold the first wins, and `Batalkan` stays open.

     | The batch reads back as | answer never came | accepted | failed midway (`PAY_UNPAID_FAILED`) |
     |---|---|---|---|
     | every INV has its resi, or none is left | closes | closes | closes |
     | one paid without a resi | becomes accepted | only read back | only read back until that resi comes or that INV is cancelled |
     | one unpaid, another with its resi | becomes accepted | only read back | closes; the unpaid one may be paid again |
     | all that is left is unpaid | closes; may be paid again | only read back | closes; may be paid again |
     | one unread, the others unpaid | only read back | only read back | only read back |

     `isPaid` missing, or an order Mengantar does not list, counts as unread. An answer lost in this very call never closes the attempt: the next read-back does. An INV whose cancel is unknown keeps an accepted payment remembered and holds up nothing else.
   - **One turn per batch:** paying, cancelling and the unpaid read-back of one Mengantar batch never overlap (one memory fence in the object). While a payment or a read-back runs, a cancel or payment of any INV of the batch answers `409 PAY_IN_PROGRESS`; while a cancel runs, `409 CANCEL_IN_PROGRESS`; the timer skips the batch. A payment or read-back result is recorded only on an INV that is still `provider_unpaid_hold`, so a cancelled INV stays cancelled. A cancel, a poll or the read-back after a restore that shows a held order as paid (`isPaid: true` or its AWB) journals an accepted payment, like the timer does (item 3).
3. **Recovery after a finance sync (`recoverUnpaid`):** held INVs are read back first, whatever the balance (at most 20 a run, least recently read first): one with an AWB is recorded as issued, one the courier refused (`status: "error"`) becomes `failed`. Then the oldest held Non-COD batches the synced balance covers are paid once each, and only when every held INV of the batch was read back as unpaid in the same run (one beyond the 20 is read right before its payment). COD orders are not charged at creation, so they are never held, never count in that need and are never paid; a suspended gerai is read back but never paid by the system (TASK-770); an order Mengantar already reports as paid is journaled as an accepted payment while an INV of its batch still waits for a resi (its own, or that of another INV when this one has its AWB), so neither a click nor a later run pays the batch, and it is left to the read-back.

### 3.2 Why there is no resi (`cause`)

One rule (`apps/worker/src/do/gerai-vault/dispatch/cause.ts`) names the cause for the INV page, issue and pay answers, Paket Massal rows, label printing, the pickup scan and API v1 / MCP (`cause` + Indonesian `cause_message`). It reads recorded evidence only (dispatch state, COD mode, payment journal, code of the last refused create) and never guesses. The text is the same for both roles and holds no amount. Only the page of an INV held for `balance` words it itself: the owner presses the button below it, a Kasir tells the owner.

| `cause` | When | What the operator does |
|---|---|---|
| `balance` | Non-COD hold, no accepted or unresolved payment | owner tops up, then `Bayar ke Mengantar & Terbitkan Resi` |
| `awb_pending` | Mengantar accepted the payment, no AWB read back yet | wait; never pay again |
| `unknown` | reconciliation, unresolved payment or cancel, COD without a resi | wait or check again; never create it again |
| `courier` | the courier refused the created order, or the order on record was deleted at Mengantar (§5.3) | cancel the INV, new shipment (with another courier when refused) |
| `access` | `KEY_REJECTED` (`403 Not allowed`, bare or `NOT_ALLOWED`) or `ACCESS_BLOCKED` (`IP_NOT_ALLOWED`, `Forbidden`) | owner checks `Pengaturan › Mengantar`, or GeraiExpress admin |
| `route`, `limit`, `cod_rule`, `address_data`, `pickup`, `busy` | the named refusal of the create | as the stored text says |
| `unrecognized` | refused with a text no rule knows | contact the admin; do not repeat |
| `not_issued`, `in_progress`, `cancelled` | draft, request running, cancelled | issue it, wait, nothing |

- Refusals are recognised by status, then by the documented texts in `message`, `errors` (English) and `errorsFront` (Indonesian); these are matched, never displayed. `429` and an uncoded `409` are `PROVIDER_BUSY`. `IDEMPOTENCY_REQUEST_IN_PROGRESS` on a create is an unknown result, not a refusal. A closed destination is told by a non-empty `ordersClosedDestination`, in any account language. `Error in orders` that names the phone, COD or weight field without a known rule says which value to check. A refused pickup slot is forgotten, so the next issue books a new one.
- An access refusal answers `409 KEY_REJECTED` / `409 ACCESS_BLOCKED` on issue (order, pickup address, pickup slot), on pay and on cancel. A `pay-unpaid` refused or failed for any other reason than `INSUFFICIENT_BALANCE` says that it is not the balance. `KEY_REJECTED` starts the key read-back of spec 10 §4.4, within its limits.
- While the connection is `provider_restricted` the stored key starts nothing new, although Mengantar may still accept it: issue and pay answer the same `409 KEY_REJECTED`, quotes `SELLER_RESTRICTED`, no balance read, receiver score or invoice sync is sent, and the pickup address is not changed (a new gerai name or WhatsApp number registers it again on the first issue after the reconnect; `Kembalikan Retur ke Gerai` answers `409 KEY_REJECTED`). Orders Mengantar already has keep working: status polling and `Cek Resi`, webhooks, cancel, tickets, the read-back of an unknown issue (never sent again) and of a held or paid batch (never paid). The finance cron leaves such a gerai out (§4), so the object reads its held batches back once after the restriction lands, then every 15 minutes while a payment is unresolved. `Sinkronkan Sekarang` and `POST /api/v1/finance/sync` run the same read-back and answer `409 KEY_REJECTED`, because balance and mutations are not synced.

### 3.3 Paket Massal

- `summary` puts every created INV in one group: `Terbit · Menunggu saldo · Ditolak · Belum pasti · Belum dikirim · Dibatalkan`. A held INV is not issued. Rows show the cause of the INV as it is now, not the error stored when it was tried.
- An access refusal stops the run: that row and the rest stay unattempted, the batch stays `dispatching`, and the row carries the reason, also when the refusal came from the pickup lookup before any order. It goes on at once when the read-back brought a new key, otherwise when the open batch page asks again (5 min after its last progress). `PROVIDER_BUSY` pauses the run for 30 s under a new queue message; the fifth busy answer of one row (counted in `dispatch_journal`) marks that row failed, so a stuck account cannot loop.

---

## 4. Bounded Sync Cadence & Watermark Rules

1. **Triggers (Serialized via `GeraiVaultDO`):** 15-minute Cron for active outlets, event-driven trigger +60s after order/webhook mutations, and manual `[🔄 Sinkronkan Sekarang]` button in `/keuangan` (1 per 30 s per gerai, enforced inside the object through `finance_sync_state.last_manual_at`; the `RATE_LIMITER` binding serves `/api/v1` only). The Cron fan-out covers active gerai whose onboarding state is `connected` or `byok_connected`.
2. **Bounded Pagination & Pending Rescan:**
   - Incremental sync pages `GET /invoices` (size 50, live-verified strictly newest-first across 200 rows) up to a hard cap of **5 pages per run** until hitting known `statusCleared / statusExpired / statusFailed` `_id`s; sets `synced_balance_idr` from Mengantar's rounded top-level `balance` (documented as the current balance), falling back to the newest `statusCleared` row's `balanceAmount` (not present on every invoice) only when `balance` is missing.
   - The running-balance check skips a neighbour without `balanceAmount` and records a `balance_gap` only when the row breaks the chain both in creation order and in last-change order (a top-up can clear after later invoices).
   - Each page with unseen rows saves its next cursor in the same transaction, so a page that fails later is continued by the next run; when the history was complete before, that catch-up stops at the first fully known page. A run that stops at the 5-page cap stores `finance_sync_state.backfill_cursor`, and later runs continue the older history from there instead of looping unboundedly.
   - **A refused cursor (2026-12-27).** Mengantar answers a `cursor` it does not recognise with 400 and the message `Invalid cursor…` (docs "Get Invoices and Balance", error responses; no `code`, so the start of the message is matched). On a regular run that answer drops `backfill_cursor`, opens the `balance_gap` row of the sync (`invoice_id = 'sync'`, closed by the next run that ends uncapped) and marks the history for one full walk (`finance_restart` in the object's key-value store, no migration): the next run reads from the newest row without stopping at a page of known final rows, 5 pages a run, and saves its own cursor when capped. The run that met the refusal still ends in error; `applyInvoice` sets amounts, so the second read adds nothing. Any other 400 keeps the saved place. The daily sweep already dropped its own cursor on a 400 and restarts from the same mark. How long a cursor stays valid is not documented (§5.4).
   - A daily sweep (TASK-744, Public API 2.1.0) reads the invoices **changed** since its mark with `updatedSince` (oldest change first, 100 a page, `cursor` pages, at most 10 per run; a capped pass is continued 2 minutes later by a new queue message, at most 20 times), which also reaches a row created long ago that cleared later. The mark is the newest `updatedAt` read (kept as `seen` with the cursor while a pass is unfinished) minus 5 minutes (Mengantar: a change can become visible just after a later one); rows come back again and are upserted. The first pass starts 5 minutes before the oldest non-final mirror row (or now). `rescan_range` holds `{ "updatedSince": … }` and `rescan_cursor` the unfinished pass; any other stored shape (the old `dateRange` sweep) starts a fresh pass.
   - An invoice created before the gerai's first order opens no `unmatched`, `unknown_type`, unlinked `adjustment` or `balance_gap`: it belongs to orders made elsewhere. The first order is the oldest `create_order` in `dispatch_journal` less one minute (without one, the oldest INV that was sent), so a draft does not count and a small clock difference with Mengantar does not hide the first payment. The invoice stays in `Mutasi`; an open row it left earlier goes away. An invoice without a date still opens one.
   - Every run matches stored order lines without an INV again, so a payment read before its INV had a resi or order number is linked later without a new copy from Mengantar.

### 4.0 COD owed and paid to senders (owner only)

- `payableToSenders` and `GET /finance/payable` use one predicate (`PAYABLE_WHERE`): issued COD, not cancelled, delivered or with
  a COD credit, and paid less than `sender_cod_payable_idr`. The list is the state now, oldest INV first, 20 a page, with the sender
  as printed when the INV is masked. `blocked` marks an INV that was returned or lost after its credit: `senderPayout` refuses it,
  and it stays in the total. The list moves no money; a payout is recorded on the INV.
- `codPaidOutToday` is payouts minus reversals of the WIB day by method, `null` when there was neither. It is never netted into
  `counterToday`, and API v1 does not return it.

### 4.1 Mutasi Mengantar: filter, order lines, CSV (owner only)

- `?jenis=` is `semua | cod | pembayaran | topup | pengembalian | penarikan | lainnya` (`lainnya` = every type this app does not know), checked on the server for the list, its count and the CSV (`422 INVALID_JENIS` otherwise).
- `GET /finance/mutasi/:invoiceId` returns the order lines of one mutation, 20 a page, signed like the mutation (`signedAmountIdr`). A line without an INV is shown as `Tidak cocok dengan INV`. `Resi` is the one Mengantar sent, else the resi of the line's INV; an order number is never shown there. The raw COD fee, receiver, phone and goods are never returned.
- Only a `statusCleared` row moved the balance. A row without a status (Mengantar documents one on every row; none without it has been seen) is unknown, as it is for the reconciliation: `Tidak diketahui`, never settled. Any other amount is muted, without a plus; expired and failed rows add `tidak mengubah saldo`. Stored amounts and balances are unchanged by this.
- CSV `mutasi` ends with `Jumlah Selesai`, filled for `statusCleared` rows only. CSV `rincian` has one line per order of the same period and type. Both stop at 5,000 rows, and the page says so before the download.

---

## 5. Mengantar API Surface, Rules of the 2026-12-27 Recheck, Open Questions

Checked against Public API docs v2.3.2 and Partner docs v2.2.0 (re-read 2026-12-27) and against the code
(`packages/mengantar-sdk`, `apps/worker/src`). The partner docs are private: this section cites them by section name
only. Every call that carries a seller key goes through the redacting transport; the raw upstream URL is never logged
or returned. The one call without a key (`allEstimatePublic`, §5.1) is a plain fetch that follows no redirect either.

Changes in the docs of 2026-12-30 (TASK-857): Partner 2.2.1 adds `400 EMAIL_NOT_ALLOWED`, which the owner corrects like
`INVALID_EMAIL` (spec 10). Public 2.3.3 describes a partial failure of a SiCepat batch (`errors[]` with `order`); we send
one order per request, so only a full failure can reach us, and that is documented as HTTP 400. Public 2.3.3 also allows
SiCepat batches side by side; ours still take turns, which is slower and safe. Public 2.4.0 (sandbox docs only) adds
`POST /label-generation-multiple` and deprecates `POST /label-generation`; we call neither, we print our own labels.

Evidence marked **sandbox** below was read on the Mengantar sandbox on 2026-12-27 (four orders, two couriers, through
`scripts/mengantar-sandbox/resi-check.mjs`). It says how the sandbox answered that day and nothing certain about
production.

### 5.1 Endpoints the product calls

| Endpoint | Used for |
|---|---|
| `GET /address/search` | area ids for quotes, contacts and the outlet |
| `GET /order/estimate` | every quote (account-specific discount, COD fee, coverage flags) |
| `GET /api/order/allEstimatePublic` (no key) | the daily base-discount reference (`pricing/base-discounts.ts`); publish prices on `/cek-ongkir` of the brand site (`pricing/public-rates.ts`, DEC-409) |
| `POST /address`, `PUT /address/{id}`, `GET /address` | the outlet's pickup address: register, sync contact and pinpoint, return address back to the gerai, read the return setting |
| `POST /time` | pickup slot of a scheduled-pickup courier (spec 04 §1) |
| `POST /order` | one order per INV, always with `idempotencyKey` (ADR-0004) |
| `GET /order` | read-back by order number or AWB, the search of an unknown issue, status polling, delivery proof |
| `DELETE /order` | cancel one INV |
| `POST /order/pay-unpaid` | a held Non-COD batch, with its own `idempotencyKey` (§3) |
| `GET /invoices` | the mirror book and the balance (§2, §4) |
| `GET /getReceiverScoreByNumberUser` | receiver score at the counter (whitelisted in production) |
| `POST /dropshippers` | a reseller brand as dropshipper (DEC-238); it answers the saved record when one exists |
| `POST /ticket`, `POST /ticket/attachment`, `GET /ticket`, `GET /ticket/detail`, `POST /ticket/reply` | tickets and claims (spec 04 §4) |
| `POST /order/simulation` | sandbox only: status drills |
| Webhook (seller and partner) | status updates; never the only path, `GET /order` reconciles (spec 01 §3) |
| Partner: register a seller, list sellers, get a seller's API key, regenerate it | onboarding and key read-back, through the relay (spec 10) |

### 5.2 Documented endpoints the product deliberately does not call

| Endpoint or field | Why not |
|---|---|
| `GET /batch` | orders are tracked per INV by order number; the batch code is stored, never used to match |
| `DELETE /batch` | a cancel is one INV: `DELETE /order` |
| `GET /time` | the slot id that `POST /time` answers is stored per address and slot; a refused slot is forgotten and booked again |
| `DELETE /address` | one pickup address per outlet, changed in place; an id Mengantar no longer has is forgotten locally |
| `GET /my-users` | no `assignee` is sent: one seller account per gerai (DEC-203) |
| `GET /dropshippers` | `POST /dropshippers` already answers the saved record; the SDK method exists and has no caller |
| `GET /ticket/summary` | counts come from the local ticket mirror (spec 04 §4.3) |
| `POST /order/getPerformancePublic` (courier performance) | whitelisted accounts only; no feature reads it |
| `GET /api/order/allEstimate3PL` | raw courier rates without the account discount or a COD amount; quotes need the keyed estimate |
| `POST` / `GET /label-generation` | by design: the product prints its own labels from its own settings, never Mengantar's PDF |
| create-order `customProducts` (with `sku`) and `draft` | one parcel per order with a content declaration; no product catalog, and an INV draft is local |

### 5.3 Rules fixed in the 2026-12-27 recheck

- **An unknown issue is freed only when Mengantar lists its order as deleted (dispatch, fail-safe).** The owner's
  rule: prefer a fail-safe that cannot issue twice. One INV is never issued twice; an INV that stays unknown is
  accepted instead. A replay is a copy of the first answer; an order deleted since still replays its old order
  number and AWB, and the key is not released (docs "Create order", idempotency key; sandbox: the replay after a
  delete answered 200 with the old order number and AWB and created nothing). A first answer that is itself a replay
  is never recorded; it goes to the same read-back. While the create is younger than 23 hours (the key is remembered
  for 24) and no order number is on the INV, the journaled request is sent again under its key. An INV leaves
  `reconciliation_needed` without an order in two ways only, both a read by order number that lists the order with
  the literal `isDeleted: true`:
  1. **The order the resend names → `draft`.** The next issue uses a new key.
  2. **The order number already on the INV → `failed`.** The INV keeps that number and shows the reason
     (`cause: courier`, text "sudah dihapus di Mengantar"): no counter payment, no new quote, no new parties, no
     second issue, listed in `Perlu Tindakan`; it can only be cancelled. Each of those refusals
     (`REFUSED_ORDER_OPEN`) says the order was deleted at Mengantar. An INV with an order number is never sent again.

  Everything else stays `reconciliation_needed`. **A refused resend frees nothing**, whatever it says and however
  old the create is: the docs say a first request rejected with a 4xx releases the key, but not that the key is
  looked up before the body is validated, so a resend can be refused (a pickup time that has passed, an address
  changed since) although the first send created the order (§5.4 item 12). After Mengantar's own refusal (a 400 or
  422 with its JSON error envelope, no `IDEMPOTENCY_*` code) the order is searched once more by receiver name and
  recorded when listed; not listed, the INV stays unknown. The same holds for an order the read does not list, a read
  without an answer, a search that still has pages left after its fifth (500 orders: no answer, and no resend in that
  run), an empty body or a page or JSON of a gateway or WAF with any status, a 2xx without an order (`success` true or
  false, `data` empty or missing), 401/403/404/409/429, any 5xx, every `IDEMPOTENCY_*` code, a replayed 5xx, and a create older than 23 hours
  (no resend is sent, so nothing more can be asked). Such an INV stays in `Perlu Tindakan` with its bell and cannot
  be cancelled or issued. There is no automatic release besides the two ways above; the owner can settle it by hand
  (next item).
- **The owner settles an unknown issue by hand (DEC-338, `POST /shipments/:slug/release`).** For the gerai's owner
  only (never the cashier, a Super Admin, API v1 or MCP), on an INV that is `reconciliation_needed`, once its newest
  create attempt and the last resend of that key are both 15 minutes old (the journal row's `updated_at` is stamped at
  each resend; before that the answer is `409 RELEASE_TOO_EARLY` with the hour). **Not for an INV that keeps an
  order number:** both actions answer `409 RELEASE_HAS_ORDER` before anything is read, because a typed number must
  never replace the number of a live order; that INV is settled by `Periksa Status ke Mengantar`, which reads its
  order. The detail carries `release_opens_at` for the owner only where the release applies (`null` otherwise). Never
  beside a read-back of the same INV. Two actions, both with an `Idempotency-Key`:
  1. **`order_exists` with the order number typed from Seller Web.** Read by number. Listed, not deleted and
     `destinationMark` = this INV: recorded exactly as a read-back records it; an order without a resi yet only has
     its number stored on the INV, which stays unknown and is read by that number from then on (never sent again;
     `status_poll` is armed one minute out, since past 23 hours the vault had stopped reading the INV).
     Listed with `isDeleted: true`: the order is searched once more by receiver name; a live order of the INV is
     recorded instead, none leaves the INV `failed` with the typed number kept (way 2 above), no answer changes
     nothing. Not listed (`ORDER_NOT_LISTED`), marked with another INV (`ORDER_OF_OTHER_INV`) or no answer
     (`RELEASE_NO_ANSWER`): nothing changes.
  2. **`no_order`.** The order is searched once
     more by receiver name, fail-closed as always. Found: recorded instead, and the answer says so. No answer or
     pages left: nothing changes. The whole list without it: the INV number must be typed (`confirm`, else
     `422 CONFIRM_REQUIRED`), and the INV becomes `failed` with the reason "Dilepas oleh operator: tidak ada order di
     Mengantar. Batalkan INV ini, lalu buat kiriman baru." The journal row of that attempt, addressed by its key, fails with `OPERATOR_RELEASED`,
     and the masking slot and API cap of the attempt are given back.

  **A released INV is cancel-only and never `draft`.** Its key may have created an order that no read found, so no
  other create may ever follow under this INV: issue, counter payment, re-quote and parties answer
  `REFUSED_ORDER_OPEN` with that reason, it is not in `Belum Dibayar`, and it stays in `Perlu Tindakan` until it is
  cancelled (a paid one: void, then cancel; its receipt and the cash book are untouched by the release). A new
  shipment is a new INV. The same lock (`cancelOnly`) covers a failed INV that keeps an order number. No column says
  "released": the lock is the stored reason itself, so that text is never reworded in place.
  **Audit.** Every attempt that reaches the vault writes one `audit_logs` row, action `shipment.release`: actor,
  time, INV, action (`invalid` for an unknown one), the typed order number (only for `order_exists`, only when it has
  the shape of an order number, and through the telemetry redaction, so a phone number keeps its last four digits),
  what each read answered (`read_order:listed|deleted|not_listed|
  other_inv|no_answer`, `search:found|none|no_answer`), the end, and whether anything changed. The row of a change
  answers a repeat of the same `Idempotency-Key` without reading again; a refused attempt changed nothing and may be
  repeated.
  **One key, one change.** The role is checked before the key is looked up. A key that changed something answers
  only the same INV, action and (for `order_exists`) order number; anything else is `409 IDEMPOTENCY_KEY_REUSED`.
  While Mengantar is read the key is fenced in the vault, and it is looked up again inside the transaction that
  writes: the same key on a second INV changes nothing and answers 409.
  **What it does not prove.** "The whole list holds no order" is a search by receiver name over the WIB days around
  the attempt; an order created under another receiver name, or one Mengantar lists later than 15 minutes after its
  create (§5.4 item 15), would stay unseen and live. The release never issues twice; it can leave such an order
  unrecorded, which is why the owner is asked to look in Seller Web first.
- **The answer to a first create is a refusal in three cases only.** Then the INV fails and the next issue takes a
  new key (the docs say a first request rejected with a 4xx before any order is created releases the key):
  1. a 4xx in Mengantar's own envelope: the body is a plain JSON object with `success: false` (the documented 400/422
     validation envelope, 403, 404, an uncoded 409, 429), the status is not 408 or 499, the code (`code`, else
     `errorCode`) is not an `IDEMPOTENCY_*` one, and the body carries no `data` (a refusal that still lists an order
     is not a refusal);
  2. a 2xx with `success: false`, no order and no `IDEMPOTENCY_*` code;
  3. a 2xx that names a closed destination (`ordersClosedDestination`).

  Every other answer is an unknown outcome like a timeout: the INV becomes `reconciliation_needed` and is read back
  and sent again under its one key. That covers an empty body with any status, a page or the JSON of a gateway or WAF
  (`{"error": ...}`, a list), 408 and 499 (the request was cut, not judged), every `IDEMPOTENCY_*` code (an earlier
  request under this key exists), any 3xx or 5xx, a 2xx `success: true` without an order, and a 2xx `success: false`
  that carries an order. The last one contradicts itself: the order is not dropped and not recorded from that
  answer; the read-back records what Mengantar lists (issued, held or refused by the courier).
- **The attempt that is read back is the newest unknown one.** `reconcileNow` and the alarm's pace take the journal
  row of the INV with `state = 'unknown'`, the newest by insertion (`rowid`). `created_at` comes from the Worker
  that journaled the row, so an older attempt already settled as failed (its order deleted) can carry a later or
  equal stamp; read back, its replay would free the INV while the order of the open attempt lives. An INV with an
  order number and no unknown row (a COD hold moved here) takes its newest row that is not failed, for the dates of
  the search only: it is never sent again.
- **No counter payment while the issue is not settled.** `mark_paid` on an INV in `issuing_in_flight` or
  `reconciliation_needed` answers `409 DISPATCH_UNRESOLVED`, as cancel does; such an unpaid INV is left out of
  `Belum Dibayar`, the Beranda count, `Tandai Lunas` and the Paket Massal bill and payment (spec 03 §1.1). It stays
  in `Perlu Tindakan`. A payment recorded before the issue became unknown keeps its receipt and its place in the
  counter cash book; the same request sent again answers with that receipt. Once the INV is issued or held it is
  payable again; back in `draft` it follows the draft rules.
- **The alarm backs off an unknown issue.** It reads one again every minute in the first hour after its create,
  hourly after that, and no more once the create is 23 hours old and the INV has no order number (with a number, the
  hourly read by that number goes on). `Periksa Status ke Mengantar` still reads it at any age. A tick reads at most
  five, first-hour ones first, then by due time. While a gerai has an unknown issue, an alarm tick polls only the
  shipments whose own interval has passed (hourly, daily with an active webhook); a poll somebody asked for reads all
  of them. The timer is then set to the earlier of the next unknown issue due and the oldest read of the other
  shipments plus their interval, never sooner than a minute; a shipment marked for a read at once counts as never
  read. The search by receiver name covers the WIB days from the day before the create to 48 hours after it.
- **`isDeleted` is read strictly (SDK).** Only the literal `true` counts. `getOrder` never returns an order marked
  deleted, so each reader that takes an order as proof it exists (status poll, Cek Resi, manual sync, proof, pay
  read-backs, cancel read-back, restore) sees a deleted order as not listed, as the docs describe it. `readOrder`
  returns it with `isDeleted: true`, for the two reads of an unknown issue that must tell "deleted" from "not
  listed". The search by receiver name skips an order marked deleted.
- **An issue that read back as not created says so.** The INV's `dispatch_error` and its `cause_message`
  (`cause: not_issued` for a draft, `cause: courier` for the failed INV of way 2) name the reason; a Paket Massal
  row fails with it instead of counting as held; `/api/v1` `/issue` and MCP answer the documented 200 with
  `awb: null`, that cause, and the state the read-back left: `"draft"` after way 1, `"failed"` after way 2.
- **No redirect is followed (SDK).** The seller key is in the URL path, so the public transport sends
  `redirect: "manual"` and never reads the body or `Location` of a 3xx. Answered to a `GET` it is a plain refusal
  (`REDIRECT`); answered to `POST`/`PUT`/`DELETE` it is an unknown outcome (`REDIRECT_AFTER_WRITE`, `ambiguous`), so
  create, pay, cancel, ticket and return calls read back instead of reporting a definite failure.
- **`pay-unpaid` "nothing to pay" by code, on a 4xx only** (§3 item 2).
- **A refused history cursor restarts the history** (§4 item 2). A restarted walk that reaches the last page leaves
  no older place to continue; the restart flag is cleared in the same transaction as that place.
- **Not changed: middle-mile status categories.** `OUTGOING`, `INCOMING`, `ON TRANSIT`, `IN WAREHOUSE`, `ON PROCESS`
  and the gateway categories `GATEWAY PROCESS` and `INBOUND PROCESS` stay history-only (`mapMengantarCategory`;
  `ORIGIN GATEWAY` is forward-leg by name and maps to `in_transit`): the docs say only that everything other than
  `DELIVERED` and `RTS` is ongoing, and do not say which of these names a courier also uses on the return leg. A parcel
  whose pickup update was missed therefore shows as waiting for pickup until a mapped category arrives (§5.4).

### 5.4 Open questions for Mengantar

Each is **open**: the docs do not answer it, and the code keeps the behaviour named after it. None is a fact.

1. **Cursor lifetime.** How long does a `nextCursor` of `/invoices` (and of `/order`, `/ticket`) stay valid, and can a
   stored one stop being recognised? Today: stored between runs; a refusal restarts the history (§4).
2. **Redirects.** Can the Public API ever answer a 3xx, and if so, is a write applied before it? Today: never
   followed; unknown for a write.
3. **Read-after-write of `GET /order`.** Is an order listed by `order_id` as soon as its create has finished?
   Sandbox: listed at the first read, 1 ms after the answer, every time. Production, one observation only
   (2026-12-27): an order created through the Public API was listed by the read by order number immediately after
   its create answer. Today: an order that a read does not list frees nothing, so a late listing can only delay an
   issue (the INV stays `reconciliation_needed` until a read lists the order). What does depend on that read is the
   record of an issue after a replay, and both ways out of §5.3, which need it to list a deleted order.
4. **`goodsValue: 0`.** Is a Non-COD order with `goodsValue: 0` accepted by couriers for which the docs name no
   goods-value minimum? The docs only refuse a negative value or a non-number. Today: the declared value of
   the quote is sent, and `/api/v1` accepts `0`.
5. **Webhook delivery.** Is the 5-second limit measured to the status line or to the end of the body? Is an update
   that failed all retries, or fell into a pause, ever sent again or listed anywhere? Today: answered once the
   event is stored and queued, and `GET /order` polling is the reconciliation path.
6. **Status categories per leg.** Which `status_category` values can occur on the return leg as well as the forward
   leg (`OUTGOING`, `INCOMING`, `ON TRANSIT`, `IN WAREHOUSE`, `ON PROCESS`, gateway categories), and is there a field
   that tells the leg? Today: history-only.
7. **`Invalid cursor` without a `code`.** The 400 answers of `/invoices` carry a message only. Will they get a `code`,
   as `pay-unpaid` errors have? Today: the start of the message is matched.
8. **`pay-unpaid` message language.** Are its messages fixed, or can they follow the account language as create-order
   messages do? Today: `code` first, message as a fallback.
9. **A deleted order on the read by order number.** The docs say a deleted order is not listed and that `isDeleted`
   on this read is always `false` (docs "Get orders"). Sandbox: after
   `DELETE /order`, `GET /order?order_id=` still listed the order, with `status: "active"`, its old AWB and
   `isDeleted: true`; the list by receiver name and the read by AWB dropped it at once. Production, one observation
   only (2026-12-28): an order the owner cancelled (route not recorded) was still listed by its number with `isDeleted: true`, its AWB
   and an unchanged `status` (`PENDING PICKUP`), so `status` never tells a delete. Will it stay, against the docs? Today: both answers are handled. `isDeleted: true` on that read is the only
   proof of a delete that frees an unknown issue; an unlisted order frees nothing there, and still ends a cancel whose
   `DELETE` was not refused (DEC-284).
10. **`pay-unpaid` with nothing unpaid.** The docs promise a 200 with `data: 0`. Sandbox: one courier answered 400
    `NO_UNPAID_ORDERS`, another 400 `INSUFFICIENT_BALANCE` ("balance is not enough"). Which is right, and can
    `INSUFFICIENT_BALANCE` mean "nothing to pay"? Today: `INSUFFICIENT_BALANCE` is a low balance, the INV stays held,
    and the read-back of the held order adopts a resi that exists.
11. **An unknown issue older than the key.** After 24 hours the key is forgotten, and an order that no read lists cannot
    be told from one that was never created. Is there a read that finds an order by `destinationMark`? Today: the INV
    stays `reconciliation_needed`.
12. **Validation before the key lookup.** Can a resend under a key whose first request created the order be answered
    with a validation 400/422 instead of the replay (a pickup time that has passed, an address or dropshipper changed
    since)? Today: assumed possible, so a refused resend never frees an INV (§5.3). A release on such a refusal was
    built with a 10-minute wait of our own (no documented bound) and a second read, and removed again on
    2026-12-27: neither proves the order absent. Only a yes or no from Mengantar could bring it back.
13. **Non-integer `COD_FEE` on an order answer.** Production, one observation only (2026-12-27): the create answer
    of an order carried `COD_FEE` as the number `332.99999999999994`. Which integer does Mengantar charge and settle
    for it: rounded up, or to the nearest Rupiah? Today: the value is kept as text and never rounded into a money
    column (§2.1).
14. **The shape of a create answer.** Does every 4xx that Mengantar itself answers to `POST /order` carry the JSON
    envelope with `success: false` (401, 403, 409, 429 included)? Can a 2xx carry `success: false` together with an
    order in `data`? Until answered, a 4xx without that envelope and a 2xx that contradicts itself are unknown
    outcomes (§5.3), which can leave an INV `reconciliation_needed` after a refusal Mengantar meant as final.
15. **Read-after-write of `GET /order`.** How long after a create (also one made by a same-key resend) can the order
    be missing from the search by receiver name and from the read by its number? Today: assumed listed within 15
    minutes, the wait before the owner's release (§5.3, DEC-338).
