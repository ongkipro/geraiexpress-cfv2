# 03 — Counter POS, Thermal Printing & Shift Drawer Specification (`geraiexpress-cfv2`)

This contract governs daily counter execution in `app.geraiexpress.com` so operators aged 35–55+ complete walk-in checkouts in **under 45 seconds** (or **under 15 seconds** from a `<slug>.geraimitra.com` QR pre-booking) with zero pricing or printing friction.

---

## 1. Two Entry Paths into `INV` Checkout

### Path A — Scan or Type Pre-Booking `INV` (`< 15s`)
1. Walk-in sender or reseller presents the QR or 7-char code (`INV 8K4M2P7`) created on `<slug>.geraimitra.com`.
2. Cashier scans QR or types `8k4m2p7` → the pre-booking is claimed (`POST /api/app/minisite-drafts/:slug/claim`) and `/kasir` is prefilled in place under the same slug (a code that is not an open pre-booking opens `/kiriman/8k4m2p7`) with sender, masking preset, recipient, destination `area_id`, and item declaration pre-populated.
3. Cashier performs three physical steps:
   - places parcel on scale, verifies `actual_weight_gram` (`[ gram ● | kg ]`) + optional `P×L×T`,
   - confirms parcel contents are permitted (no scale photo is captured at the counter),
   - records `QRIS gerai / Tunai / Transfer / Bayar nanti` → presses **`Tandai Lunas & Cetak`** (DEC-220; no keyboard shortcut is built). After issue the screen shows `Resi terbit` and the print sheet is already open (first print only); `Cetak Label` reopens it.

### Path B — Direct Walk-In POS (`< 45s`)

Runs on one screen, `Buat Pengiriman › Kiriman Satuan` (`/kasir`, DEC-237): steps 1–4 in the left 60 %, step 5 in the
sticky right 40 % (`Ringkasan & Pembayaran`); one primary freezes the quote (allocates the INV), attaches the parties,
records the payment and issues, then shows `Resi terbit`, the cash received and `Kembalian` (cash only), the open print
sheet, `Buat Kiriman` and `Tambah Paket Pengirim Ini` (next form with the same sender) without a page change. A press
with gaps names all of them at once and scrolls to the first. A retry after a refusal reuses the same INV and payment
key; once a payment or a QR claim is recorded, a changed quote is finished on `/kiriman/:slug` (§1.1 re-quote). When the
answer to a payment or an issue is lost or unclear, another courier first reads that INV again: while it is paid or may
be an order at Mengantar, no second INV is made. Senders and recipients can be added in a Sheet without leaving the
screen.

1. **Weight & Destination First:**
   - Weight defaults to **`1000`** with an inline 1-click **`[ gram ● | kg ]`** segmented toggle (`1250` `[gram ●]` ⇄ `1,25` `[kg ●]`), quick chips (`500 g`, `1.000 g`, `2 kg`, `5 kg`, `10 kg`), and helper text `= 1,25 kg · Masuk tarif 1 kg (toleransi s.d. 1.300 g)`.
   - **Unit-Mistake Guard:** entering `< 10` in `gram` mode (e.g., typing `2` intending `2 kg`) or `>= 100` in `kg` mode (e.g., typing `1000` intending `1000 g`) displays a 1-click yellow fix chip (`Ubah ke 2 kg`, `Ubah ke 1.000 g`) that reads the same number in the other unit. Weights outside 10 g–100 kg are refused by the quote.
   - Selecting destination subdistrict immediately streams parallel courier cards.
2. **Sender (`Kontak > Pengirim`) & 3-Way Masking Preset:** masked or COD sends need `wa_verified_at`; an unverified sender shows `Verifikasi WA` (opens click-to-chat, cashier confirms) before `Tandai Lunas & Cetak` unlocks. Sender-masked presets are disabled when `masking_daily_quota` is used up.
3. **Recipient (`Kontak > Penerima`), Local COD Phone Risk Badge & Anti-Cordest Validation:** auto-normalizes `+62` → `08`, blocks URLs/markup, requires >= 2 street words, and checks this gerai's `recipient_contacts` delivery/RTS counters (tenant object) (`⚪ Baru` when 0 history; `🟢 / 🟡 / 🔴` once local history exists — RTS share ≤ 20 % 🟢, ≤ 40 % 🟡, above 🔴 (`@gx/domain/contacts` `riskBadge`); optional Mengantar `getReceiverScoreByNumberUser` enrichment only if the seller account is production-whitelisted).
   With a sender and a recipient chosen, the card also names an `INV` made in the last 24 hours for the same sender and
   the same recipient phone (`Sudah ada INV … untuk penerima ini dalam 24 jam terakhir`, opened in a new tab). It only
   informs: two parcels to one recipient are normal, so nothing is blocked. Cancelled INVs and unpaid counter drafts do
   not count. An issued masked INV matches whoever its sender is, so the note never tells who really sent it.
4. **Item Declaration, Goods Value & Shop Packing Add-Ons.** `Isi paket`, `Jumlah barang`
   (`quantity`, default 1), `Instruksi kurir / patokan` (`deliveryInstruction`, ≤ 120 chars), `Nilai barang` on
   Non-COD (`goodsValue`; required Rp1.000–Rp10.000.000 for Anteraja, Pos, SPX; the basis of Mengantar's compensation
   at no extra charge, so there is no insurance prompt — an empty value and COD Ongkir show a non-blocking notice) and `Barang berbahaya (DG)` (only
   SiCepat HALU and iDexpress) are sent to Mengantar as-is (DEC-238). The recipient card shows the local COD badge and
   the Mengantar receiver score (`A`..`E-`, `≈` when fewer than 4 COD orders; a short note when the account is not
   whitelisted or the daily limit is used up). The score is asked for only in a COD mode; the local badge shows for
   every shipment. A refusal is about the account, so it answers for every phone without a call: `403` for 24 h, `429`
   until the end of that WIB day. A score read in the last 24 h still shows. A rejected key gives the same bare `403`,
   so a refusal is kept only when the key still passes an area search. A new own key forgets the refusals, and so does
   `Cek Lagi` (owner) under `Skor penerima COD` in Pengaturan › Mengantar (`Aktif`, `Batas hari ini habis`,
   `Belum aktif`, `Belum dicek`; read from the cache, hidden while Mengantar rejects the key).
5. **Record Payment & 1-Click Print (DEC-220):** the outlet collects money itself; the POS only records it.
   - `Catat pembayaran` segmented control: `QRIS gerai` · `Tunai` (cash received → change) · `Transfer` · `Bayar nanti`.
   - QRIS/Transfer: the cashier checks the outlet's own QRIS notification or bank mutation and confirms; no proof upload.
   - Primary button: `Tandai Lunas & Cetak · Rp…` or, for `Bayar nanti`, `Simpan & Cetak (belum dibayar)`.
   - An unpaid INV shows `Belum dibayar` on the receipt preview, in Kiriman (`Belum Dibayar` tab, `Tandai Lunas` row action), on the Dashboard KPI, and as a **warning (not a block)** when the parcel is scanned into a pickup manifest. An INV without an AWB **blocks** handover, whatever the cause (spec 09 §3.2). With a low Mengantar balance the counter shows the advice of spec 09 §3.1 before issuing (Non-COD only). When the courier refuses an INV that is already paid, the counter says not to charge again and to void the payment and cancel the INV on its page.

### 1.1 Counter payment state machine (DEC-220)

| From | Event | To | Who | Receipt row |
|---|---|---|---|---|
| (new INV, `counter_due_idr > 0`) | create | `unpaid` | O K | — |
| (new INV, `counter_due_idr = 0`) | create | `not_required` | O K | — |
| `unpaid` | `mark_paid` | `paid` | O K | `mark_paid` (`direction = in`, method) |
| `paid` | `void_payment` (reason) | `unpaid` | O; K only in the same open shift | `void_payment` (`direction = out`) |
| `unpaid` / `not_required` | INV cancelled | `voided` | O K | — (event in `shipment_events`) |
| `paid` | INV cancelled | `voided` | O (void payment first, reason required) | `void_payment` then cancel |

- `mark_paid` requires a method (`qris`, `tunai` or `transfer`; any other value, including the retired `deposit`, is
  refused with `INVALID_METHOD`) and, for `tunai`, `cash_received_idr >= counter_due_idr`; an `Idempotency-Key` makes a
  double tap a no-op (same receipt returned).
- `void_payment` (owner, or Kasir within the same open shift) appends a negative receipt in the **current** shift;
  re-payment appends a new `mark_paid`.
- **Expired quote:** `mark_paid` on an INV that is not issued (`draft`, `failed`) is refused with `QUOTE_EXPIRED` before
  any receipt is written; a batch payment is refused as a whole. An INV already issued or waiting for the balance stays payable,
  unless the courier cancelled it (`COURIER_CANCELLED`): it then leaves `Belum Dibayar` and the unpaid counts.
- **Issue not settled:** `mark_paid` on an INV whose issue runs or is unknown (`issuing_in_flight`,
  `reconciliation_needed`) is refused with `409 DISPATCH_UNRESOLVED` and no receipt; the INV is not in `Belum Dibayar`,
  not in the Beranda count and not in a batch bill or batch payment until it is issued or held (spec 09 §5.3). The
  counter flow is unchanged: it records the payment on the draft and then issues, and that receipt stays whatever
  the issue answers. A payment voided while the issue is unknown cannot be recorded again until the issue is settled.
- **Re-quote on `/kiriman/:slug`** (`POST /shipments/:slug/requote`, `draft` or `failed` only): lists today's services
  for the same weight, COD and add-ons, then freezes the chosen one on the same INV if its customer amounts are still
  the ones shown (`PRICE_CHANGED` otherwise). A `paid` INV keeps its receipt: only an equal `counter_due_idr` is
  accepted, and the resi is issued without collecting again. A different amount is refused (`PAID_AMOUNT_DIFFERS`) and
  the screen states the difference; the operator voids the old payment, re-quotes and records the new payment. Nothing
  adjusts a recorded payment automatically.
- **Higher price after payment — the gerai bears it:** the customer paid the price shown, so the gerai owner may take the
  difference `X = new counter due − amount paid`. Owner only, one inline confirmation that names `X` and the estimated
  margin left (a loss is said), never automatic. The same re-quote call carries `absorbIdr = X`; `X` is added to the
  outlet-funded promo (spec 02 §2), so the amount due equals the amount paid, no receipt is written or changed, and
  `Estimasi Laba` drops by exactly `X`. Refusals write nothing: Kasir `403 OWNER_ONLY` (told to ask the owner), above
  the promo cap `422 PROMO_EXCEEDS_DUE`, not exactly today's difference `409 PRICE_CHANGED`, payment voided meanwhile
  `409 PAYMENT_CHANGED`. Audited as `shipment.requote` with `absorbed`.
  - `X` belongs to that quote only: the next re-quote compares and prices without it, so a later drop is not shown as
    money owed to the customer, and a customer who pays anew after a void and a re-quote pays the full price. A void alone
    keeps the bill as it was (as for any promo), so a payment recorded with the wrong method can be entered again.
  - An equal price is used directly; a lower one keeps the void flow, and the gerai settles the excess at its own counter.
  - COD: the counter due holds only packing, service fee and promo, so a new tariff does not change it and there is no
    difference to bear here.
- **Amount on screen:** the counter sends the amount it showed (`expectedDueIdr`, for a batch `expectedTotalIdr`); if the
  bill changed meanwhile the payment is refused (`AMOUNT_CHANGED`) and nothing is recorded. The batch payment asks only
  for INVs still unpaid (`totals.outstanding`); an INV paid on its own page is not collected again.
- Shift attribution: money counts in the shift where `mark_paid` happened (`counter_receipts.shift_id`), not the shift
  that created the INV.
- `not_required`: COD Barang modes with `K + S - V = 0` (nothing collected at the counter).

### 1.2 Sender COD payout (outlet pays the walk-in sender — POS only)

- **Eligible:** COD Barang INV whose `reconciled_provider_cod_credit_idr IS NOT NULL` (the money reached the outlet's
  Mengantar balance). Owner may override with a reason (`Bayar Lebih Dulu`, which unfolds the form), audit-logged; Kasir never can.
  A cancelled, returned or lost parcel is refused (`NOT_PAYABLE`), so its page has no form: without the credit it says
  that the sender is owed nothing and what was already paid; with it, the balance stays with `Retur atau hilang, periksa dulu`.
- **Who:** owner; Kasir only when the owner enabled `Kasir boleh bayar COD`. A `tunai` payout and its reversal count
  in the actor's open shift when there is one (the cash leaves that drawer); with Shift Loket deferred (DEC-241,
  TASK-704) they are recorded with `shift_id = NULL` instead of being refused. `transfer` payouts never touch drawer
  totals.
- **Amount:** `amount <= sender_cod_payable_idr − COALESCE(sender_cod_paid_idr, 0)`; partial payouts allowed; each one
  is a `sender_cod_payout` receipt (`direction = out`, method `tunai`/`transfer`) with an `Idempotency-Key`.
  `sender_cod_paid_idr` is the sum of non-voided payouts and is updated in the same Durable Object transaction.
- **Reversal:** `void_sender_payout` (owner only, reason required) appends an `in` receipt referencing the payout. Screen: `Batalkan pencairan` on the payout row of `Riwayat Pembayaran Loket` (INV detail, owner). It corrects the gerai's record only; no money moves.
- **Drawer:** a `tunai` payout reduces expected drawer cash in the shift where it happened (§4).
- **Never** via API key or MCP (spec 08); the receipt prints `Bukti Pencairan COD` with INV, amount and remaining.

---

### 1.3 `Paket Massal` — manual rows and Excel/CSV import (`/kasir/multi`, DEC-229)

For resellers who bring many parcels at once. One sender, one set of parcels, one counter payment.

1. **Setup:** pick the sender (`Kontak › Pengirim`), the masking preset, and one courier service and COD mode for all
   rows; no row chooses another courier or COD mode. The preset starts as in `Kiriman Satuan` (the gerai's default). The
   server refuses the batch when the gerai does not offer the preset, when more rows than today's masking quota would
   use it, when `Dropship Toko` has no shop name, or when the sender's WhatsApp is unverified; each refusal names its cause.
   The quota left is what today's issued parcels and the masked parcels of batches still being issued leave (DEC-329):
   a slot is taken per parcel at issue, so a second batch is measured against the first one's waiting rows. A waiting
   row whose price ran out is not issued as it stands, so it holds no place until it is priced again.
2. **Rows:** add rows manually (destination search, recipient name/phone/address, weight in gram, item, COD amount,
   goods value of a Non-COD row; the district picked there is used as it is, without a text match),
   **or** `Unggah Excel/CSV`:
   - Template download is CSV (`GET /api/app/bulk/template.csv`; no `.xlsx` template exists) with Indonesian headers: `Nama Penerima`, `No HP`,
     `Alamat`, `Kelurahan/Desa` (optional column), `Kecamatan/Kota`, `Kode Pos`, `Isi Paket`, `Berat (gram)`, `Panjang`, `Lebar`, `Tinggi`, `COD (Rp)`,
     `Nilai Barang (Rp)`, `Catatan`. The template's example row (same name, phone and address) is skipped. A comma is
     read only before one or two decimal zeros (`150000,00`); `10,000` is an error on the row. A size may also have a
     decimal (`20,5`), rounded up to whole cm as at the counter. `Catatan` (≤ 120 characters, no link; a longer one is `Perlu Diperbaiki`) is
     that parcel's `deliveryInstruction`, for a new and a known recipient; it is not saved on the contact.
   - A row with a COD amount is sent as COD even when the batch mode is `Non-COD`: the buyer then pays the COD fee.
     The upload screen says so and the batch totals show who pays it (`Biaya COD`).
   - Max **200 rows** and 1 MB per file; parsed in the browser and validated again on the server. `.csv` needs no
     library. Upload accepts `.csv` and `.xlsx`; an `.xlsx` file is converted to CSV in the browser by the in-repo,
     zero-dependency reader `apps/web-app/src/lib/xlsx-reader.ts` (DEC-251).
   - Destination text is matched to a Mengantar `area_id` per row; ambiguous matches become `Perlu Diperbaiki` with a
     picker, never a guess. DEC-369: when every match lies in one kecamatan the row only asks for the kelurahan
     (`Kelurahan belum diisi, pilih kelurahannya`, or `Kelurahan tidak ditemukan, pilih yang benar`) and opens with that
     kecamatan filled in; several kecamatan are offered as buttons. An address that names the kelurahan as one
     (`Kel. Bangsri`, `Desa Bangsri`) settles it; a street name does not. A row also becomes
     `Perlu Diperbaiki` when its typed words fit no area in full (another city), or when its postal code
     differs from the only match in its first two digits. Words such as `Kota`, `Kab` and `Kec` are left out of the match, and a postal code typed with the place takes part in it when the `Kode Pos` column is empty. The matched area then gives the row its own postal code, for the label; one typed in that column stays. An area chosen in `Perlu Diperbaiki`, from the list or by search, brings its own postal code to the row
     (none when the area has none).
3. **Check:** the server quotes rows in batches through a Queue (respecting `PartnerQuotaDO`/provider limits), and the
   screen splits rows into tabs `Siap (n)` and `Perlu Diperbaiki (n)` with the reason per row (`Kecamatan tidak
   ditemukan`, `Berat kosong`, `COD di luar batas`, `Kurir tidak melayani rute`). Rows are editable or removable inline, also when
   `Siap`: an edit drops the row's quote, and the row is ready again only after a new area match and quote. An answer
   computed from the row before the edit is dropped. While a ready row is being edited, `Buat n Kiriman` waits.
   Totals show ongkir, COD collected, fee COD, sender payable, and (owner only) margin. A batch charges no counter
   service fee or packing; unless the gerai is known to have the fee off, one line under the totals says so for Non-COD rows.
   A row whose recipient already has such an INV (same rule as at the counter, §1.2 step 3; INVs of this batch left out)
   or repeats an earlier row's recipient phone carries a note, and the panel with `Buat n Kiriman` counts them. The marks
   are computed when the batch is opened, are not stored, never block, and are not part of the API v1 response.
4. **Create:** `Buat n Kiriman` creates one `INV` per ready row inside `GeraiVaultDO` (each with its own slug and quote
   snapshot) and one `bulk_import_batches` record. A saved recipient is used only when its phone, name, area and
   street are those of the row (the label prints the saved name), and takes the row's postal code when it has none. Dispatch to Mengantar is **queued and serialized per seller** (spec
   04/ADR-0004: J&T Premium and SiCepat generate AWBs sequentially per account); the screen shows progress and never
   blocks the counter. Rows still in `Perlu Diperbaiki` are not created: their number is stated next to `Buat n Kiriman`,
   and afterwards they stay listed with their reasons and counted in the summary (`Tidak ikut dibuat n`), as do rows
   refused while creating. The batch is closed for them; they need a new one. A quote that would expire within the batch's issuing time (15 per minute; the other 5 of the gerai's 20 stay free for the counter) plus 2 minutes is
   checked again before any INV is created. Rows that fail dispatch stay `Perlu Tindakan` with their cause (spec 09 §3.2–3.3); no blind retry. While the batch is `ready`, the panel with `Buat n Kiriman` carries the balance advice for its Non-COD rows.
   A gerai suspended meanwhile issues no further row: the batch stays `dispatching` with its rows unattempted, and
   opening it once the gerai is active again resumes it, at the latest 5 minutes after its last progress (TASK-770).
   The check of step 2 stops the same way: no area search or quote is sent for a suspended gerai, and the batch stays
   `checking`.
   A step whose queue message was lost is queued again five minutes after the last settled row: by the open screen, or by
   the 15-minute finance visit when nobody has the batch open. Both share one claim, so one step runs. Only steps an
   operator started are resumed; a suspended or restricted gerai is left alone. A batch that has not moved for 45
   minutes raises `bulk_batch_stuck` (OBSERVABILITY.md). After `Batalkan yang Belum Terbit` left paid INVs out, no later
   step issues them: they are handled on their own INV page.
   A row whose 30-minute quote expired meanwhile is refused, never issued at the old price: it needs a new quote on its INV. A quote read for
   another pickup area is over in the same way as soon as the outlet moves, for the payment, the issue and a batch.
5. **Pay & print:** one counter payment record for the batch total (`counter_receipts` row per INV, sharing a
   `bulk_batch_id`; INVs already paid one by one are left out of the amount), then the labels (merged 100 mm PDF). Each press prints at most 50 labels not printed yet
   (`Cetak 50 Label Baru`; `Cetak Semua (n)` when every resi is there, none was printed and n ≤ 50), also while resi are still being issued (`50 dari 200 resi siap`). A press whose
   answer was lost offers the same labels again (`Coba Cetak Lagi`). `Cetak Ulang` is separate, in parts of 50, with a reason.
   Every row, like every recipient typed in the app, keeps to one label: name 40 letters, street and patokan together 120 (`LABEL_NAME_MAX`, `LABEL_ADDRESS_MAX`); longer text
   is refused with the number of letters to cut, never cut silently. A recipient already on a draft stays issuable; API v1 and MCP keep their own limits.
6. **History:** `Kiriman › Riwayat Massal` lists the newest 200 batches, and says so when there are more (date, sender, rows, ready/failed, total, status) with
   payment shown from the batch's own INVs, also when paid one by one; `Lihat`, printing and `Batalkan yang Belum Terbit` (counts and cancels only draft and refused INVs; a held or unknown one exists at Mengantar and is cancelled on its own page; issued ones follow the normal
   cancel rules with read-back).

Once an INV of a masked batch is issued, the batch page and the history show only the sender name printed on its labels
(`Pengirim disamarkan` without one), never the contact id, true name or phone (ADR-0005).

Data: `bulk_import_batches`, `bulk_import_rows` and the atomic batch payment are defined in spec 01 §2.5.

### 1.4 `Cek Resi` (`/kasir/cek-resi`, DEC-229)

One search box: `INV`, AWB, or recipient phone. INV/AWB of **this gerai** opens the shipment timeline (provider
`history[]` read through `GET /order?tracking_id=`, cached 5 min; a scan whose code is not a known category shows the
courier's own sentence). An AWB not created through this gerai shows
`Resi ini bukan kiriman gerai Anda` and a link to the courier's public tracking page; the Mengantar API only returns
history for the seller's own orders. Multi-koli shows each koli.

## 2. Document Separation: Parcel Label vs `Struk Jujur`

1. **Parcel Label (`Label Paket`):** affixed to the box for courier sorting and delivery; obeys the selected **Masking Preset** (`ADR-0005`).
2. **Customer Receipt (`Struk Jujur`):** handed to the walk-in sender as proof of handover and payment.
   - Carries the unified **`INV ID`** (`INV 8K4M2P7`), frozen **preset-resolved presentation identity** at payment time (outlet name & WhatsApp by default; the reseller brand & WhatsApp under `Dropship Toko`, where outlet identity never appears — visual 04 §3 Dropship rule), AWB number, agreed actual & volumetric weights, line-by-line charges (`Ongkir`, `Asuransi`, `Packing`, `Potongan`, `Total Dibayar`, payment method, cash received & change — or COD collection & net payout estimate), plus QR link to `<slug>.geraimitra.com/lacak/8k4m2p7`.
   - **Never prints cashier staff names** on customer-facing paper/WA shares; staff attribution stays in internal audit logs.
   - **Immutable:** corrections use `Void Pembayaran` (creating a reversal record with a mandatory reason), never silent edits.

---

## 3. Bulletproof Thermal Printing Architecture

**Primary path (owner, 2026-11-14): the outlet PC.** Outlets print from a Windows PC/laptop browser to a USB (or
network) 100 mm thermal printer installed with its OS driver. The app produces an exact-size PDF (100×150 or 100×100
mm, zero margins) and opens the browser print dialog; setup requires the driver paper size to match and scaling
`100% / Ukuran sebenarnya`. Optional zero-dialog printing: Chrome/Edge started with `--kiosk-printing` on a dedicated
counter profile (documented in the onboarding guide, never required). Android/Bluetooth (Mode 1) is a secondary path
for outlets without a PC and for 58 mm budget printers.

### 3.1 Mode 1 (secondary) — Direct Web-Bluetooth ESC/POS (58 mm rolls; no 80 mm renderer exists)
Built for budget Bluetooth printers (`POS-5890`, Zjiang, Eppos, VSC, Bixolon, Epson) paired directly to Android Chrome or desktop Chrome/Edge:
- **Printing path as built:** there is no persistent pairing, no top-bar printer indicator and no dialog-free print. Each Bluetooth print calls `requestDevice`, so the browser's device chooser appears every time; `Cetak Label` opens the drawer with the outlet's saved format.
- **BLE Flow Control:** transmits encoded ESC/POS bytes in **180-byte chunks** (`writeValueWithoutResponse` when the printer offers it, otherwise `writeValue`), with no pacing delay and no batch keep-alive API (`apps/web-app/src/print/print.ts`).
- **Print Density Selector:** `Normal` vs `Tebal (Dark)` dithering/heating setting in `/pengaturan` so thin budget thermal rolls still produce crisp, high-contrast barcodes.
- **One-Roll Combo (`Potong Disini`):** prints the **Parcel Label** on the top half, a clear `-------- ✂ Potong Disini --------` cut line, and the **Customer Receipt (`Struk Jujur`)** on the bottom half.
- **Browser/PDF fallback (manual):** when Bluetooth is unavailable the drawer says so and the operator presses `Buka PDF` (or `Unduh PDF`); for the 58 mm format the button is `Cetak lewat Sistem` and sends the same 58 mm roll to the system print dialog (USB printers), recorded as a print like the others. `Pengaturan › Printer & Struk` can also test-print a 58 mm sample through the browser print dialog for USB printers.

### 3.2 Mode 2 (primary) — 100 mm Thermal Stickers via PC Browser (DEC-224) & A4 Fallback
- **Three formats:** `10×15 · Paket + Bukti` (default: 100×100 parcel label + cut line + 100×50 sender stub), `10×10 · Paket saja`, `10×15 · Paket saja` (no sender stub). Layouts: `docs/visual/04` §3.
- Outlet default in `Pengaturan › Printer & Struk`; per-print override in the print drawer. `Kirim Bukti via WA` (issued screen of `/kasir` and `/kiriman/:slug`) opens wa.me with a fixed text: INV, courier, resi, counter amount with `tercatat lunas` / `belum dibayar`, and the tracking link. It names no person and no staff. `Standar Gerai` addresses the sender's number; a masked INV carries no number, so the operator picks the chat and `reveal-sender` is never called. `Dropship Toko` and `Privasi Penerima COD` also leave out the tracking link, because the gerai's web address names the gerai (`apps/web-app/src/lib/share-proof.ts`).
- No A4 label layout exists: the formats are exactly `label_10x15_with_stub`, `label_10x10`, `label_10x15` and `roll_58mm` (`packages/thermal-print/src/model.ts`); A4 is used only for the Surat Jalan manifest.
- Generates crisp vector PDFs with **borderless horizontal barcode bands** (preserving >= 3 mm left/right `Code128` quiet zones so laser scanners never misread vertical box borders).
- Tracks `print_count` and `first_printed_at` per `INV`, warning operators before duplicate reprints so one AWB is never taped onto two boxes. A label counts once its file or bytes are handed out: after a Bluetooth printer that stops halfway, the drawer asks for the reprint reason at once. `Cetak Ulang Bukti` (stub 100×50 mm or 58 mm receipt only, paid INVs) is not counted; each one leaves an audit row `label.proof_reprint` (actor and INV only; none for previews or the demo gerai); layout in `docs/visual/04` §3.5.
- **Bulk Label Print (`Cetak Resi Massal`, `DEC-225`):** in `Kiriman`, operators filter by `Status Cetak` (`Belum Cetak` / `Sudah Cetak`), select up to **50 `INV`s**, and generate one merged 100 mm thermal PDF in 1 click.

---

## 4. Per-Shift Cash Drawer Reconciliation (`/kasir/shift`)

> **Deferred UI (DEC-241, 2026-11-17):** the Shift Loket screen is out of the launch navigation (no menu, command, status
> row, dashboard tile or `Kas & Shift` tab) until TASK-704. The contract below and the `/shift` API stay implemented and
> tested; payments and payouts work without an open shift (receipts carry `shift_id = NULL`).

1. **Open Shift:** cashier enters opening cash float (`Modal Awal Laci`, e.g., `Rp150.000`).
2. **Live Drawer State:** tracks `Tunai Masuk`, `Void Tunai`, `Pencairan COD Tunai`, `QRIS Tercatat`, and `Transfer Tercatat` from `counter_receipts` whose `shift_id` is this shift (so an INV created unpaid in shift A and paid in shift B counts in B). `expected_cash_idr = opening_float + Σ tunai(direction=in) − Σ tunai(direction=out)` (voids of payments are `out`, sender payouts are `out`, voids of payouts are `in`).
3. **Close Shift:** cashier counts physical bills in the drawer (`Uang Tunai Fisik Dihitung`). Any non-zero variance (`counted_cash_idr - expected_cash_idr != 0`) requires a structured reason code + note before closing and triggers an alert card on the Owner's Dashboard. Opening and closing need an `Idempotency-Key`: the same request sent again answers with the shift it opened or closed and writes nothing; the same key with another amount or for the other action answers 409 `IDEMPOTENCY_KEY_REUSED`. The key is kept in the audit row of the change.

---

## 5. Layar Pelanggan — Customer-Facing Counter Display (`/kasir/layar-pelanggan`, PR-22, TASK-701)

**Purpose.** A chromeless second screen the walk-in sender looks at while the counter works: a second window on a
dual-monitor counter PC (`Buka di Jendela Baru`) or a counter tablet/phone paired by QR. It shows only the customer
side of the sale — courier, billable weight, general destination, customer line items, the total and the outlet's
static QRIS — never cost, discount, margin, balance, phone numbers or street addresses (visual 07 row
`/kasir/layar-pelanggan`).

### 5.1 Pairing and lifecycle

1. A signed-in counter member (`gerai_admin` or `cashier`) pairs from `/kasir` (`POST /api/app/customer-display/pair`).
   The Worker draws a 256-bit CSPRNG token (`base64url`, 43 characters); the tenant's `GeraiVaultDO` stores only
   `token_hash = SHA-256(token)` in `customer_display_sessions`. The raw token is returned once, inside
   `pairUrl = https://app.<apex>/kasir/layar-pelanggan#gerai=<tenant slug>&kode=<token>` and its QR SVG. The
   token stands in the fragment, which reaches no server, log or `Referer` (SEC-A02). An older link with it in the query
   still opens: the page moves it to the fragment and keeps the pairing.
2. **One live pairing per member.** Pairing again revokes every earlier unrevoked pairing of the same member, so a lost
   or photographed QR dies as soon as a new one is made. `POST /customer-display/unpair` revokes on demand.
3. **Shift coupling (PR-22).** If the member has an open `cashier_shifts` row when pairing, its id is stored as
   `shift_id`; closing that shift (`POST /shift/close`) sets `revoked_at` on every pairing bound to it in the same
   transaction, and `view` also refuses a pairing whose shift is no longer open. While the Shift Loket UI is deferred
   (DEC-241), `shift_id` is `NULL` and the pairing ends after **12 hours** (`expires_at`) or on unpair.
4. A pairing is valid only while `revoked_at IS NULL`, `expires_at > now`, its bound shift (if any) is open and its
   creator is still an active member of the gerai; otherwise `410 DISPLAY_ENDED` (`Layar pelanggan tidak lagi
   terhubung. Pasangkan ulang dari layar kasir.`). An unknown or non-`active` gerai slug, or an unknown token, answers
   `401 DISPLAY_NOT_PAIRED`.

### 5.2 Display state (server-built, zero-leak)

`POST /customer-display/state` (counter member) replaces the state of every live pairing of that member. The server
builds the stored `state_json` field by field from a closed schema — unknown keys are dropped, so cost or margin
can never enter it — and **no display text comes from the request** (Sol R1 F1): the counter names ids, the server
names them, so a phone number, street or true sender typed into any field cannot reach the screen:

| `kind` | Input from `/kasir` | Built and stored |
|---|---|---|
| `idle` | — | `{ kind }` |
| `checkout` | `serviceCode`, ETA, billable gram, `destinationAreaId` (+ the picked area label as a search hint), customer lines (packing may name an item), `totalIdr`, payment method, COD collection / sender payout (COD only) | courier = `display_name` of the active `courier_service_catalog` row for `serviceCode` (unknown/inactive → `422`); destination = the Mengantar area label whose id equals `destinationAreaId` among the results for the hint's first segment (no match or search down → no destination); ETA only when it matches `N[-M] hari|jam` (stored as `N-M hari`), else none; a packing line is `Packing (<name>)` only when the name is an active item of this gerai's `packing_items` (its stored spelling), else `Packing`. Lines from the closed set (own keys only; `__proto__`/`constructor`/non-strings → `422`) `ongkir` (`Ongkos kirim`), `asuransi`, `packing`, `layanan` (`Biaya layanan loket`), `promo` (`Potongan promo`, subtracted); every amount a safe integer IDR `0..100.000.000`; `totalIdr` must equal Σ lines − promo (else `422`). |
| `paid` | `slug` | read from the tenant object, never from the request: courier = catalog name of the shipment's own `service_code`, `INV`, AWB (if issued), `counter_payment_status`, method, `counter_due_idr`, `Tunai diterima` / `Kembalian` of the latest `mark_paid` receipt, and the tracking link `https://<primary host>/lacak?q=<INV>`. An unknown slug is `404`. |

`counter_due_idr` composition (spec 02 §3): non-COD `P + I + K + S − V`, COD `K + S − V`; the counter sends `ongkir`
only for non-COD sales. A `paid` state turns back into `idle` 20 seconds after it was set, or as soon as the counter
pushes the next state.

### 5.3 Public read

`POST /api/app/customer-display/view { gerai, kode }` (auth `public`, projection `none`):

- Reads **no** session cookie and sets **no** cookie; `cache-control: no-store`.
- Resolves the tenant by slug in D1 (`status = 'active'`), then looks the token hash up in that tenant's object only —
  a token of gerai A presented with gerai B's slug is `401`.
- Failed lookups are throttled per client IP hash (`auth_throttle`, 30 failures per 10 minutes → `429`, checked
  before the lookup); successful reads never count, so a paired display polling every 2 s is not throttled.
- Answers `{ state, updatedAt, outlet: { name, logoUrl, qrisUrl } }`. `logoUrl` / `qrisUrl` point at
  `POST /customer-display/media/{logo|qris}?v=<version> { gerai, kode }` (public), which re-checks the same pairing on
  every read and streams the R2 object (`no-store`, `nosniff`); the display reads an image again when its version changes — revocation closes the images too, with no detached signed
  link left behind. The response never contains an `OWNER_ONLY_KEYS` key, a phone number or a street address.
- `GET /customer-display/view` reads no code: it answers `410 DISPLAY_RELOAD`, which tells a page loaded before SEC-A02
  to reload.
- `paid` adds `trackingUrl` and `trackingQrSvg` (the same `uqr` encoder as labels).

### 5.4 Outlet static QRIS image

The owner uploads, replaces or removes the outlet's static QRIS in `Pengaturan › Printer & Struk` (`QRIS Loket`):
`POST /media?purpose=qris` (owner only; magic bytes `image/png | image/jpeg | image/webp`, ≤ 2 MB), then
`POST /settings/qris { mediaId | null }` (`app_owner`) stores `tenant_outlets.qris_media_id`. `GET /settings/qris`
(member) returns `{ hasQris, url }` (signed media link) so the Kasir sees the same card read-only. Media gains the
purpose `qris`; tenant migration `0024` rebuilds `media_objects` (same rows and ids) to widen its `purpose` check. On the display, the
QRIS card appears in `checkout` when the method is `qris`; with no image uploaded it says `Pindai kode QRIS gerai
di meja kasir.`

### 5.5 Counter and display behaviour

- `/kasir` header: `Layar Pelanggan` (status dot green while paired) opens a dialog with the pairing QR, a copyable
  link, `Buka di Jendela Baru`, `Putuskan Layar` and, without a QRIS image, a hint to `Pengaturan › Printer & Struk`.
- While paired, `/kasir` pushes `idle` (empty or reset), `checkout` (a courier row is selected; re-sent on method or
  amount change, debounced) and `paid` (after issue). A push is keyed by pairing **and** input, so `Buat Kode Baru` on
  an unchanged checkout publishes it to the new pairing at once (Sol R1 F3); a network/5xx failure is retried after
  1.5 s, 3 s and 6 s and the retry is cancelled when the input or pairing changes (F6). Publications are serialised
  (one in flight, the newest queued input goes next) and carry a strictly increasing `seq`; the tenant object stores
  `state_seq` per pairing and applies a write only when its `seq` is greater (else it answers `stale: true`), so an
  older publication delayed by the area lookup never replaces a newer one (Sol R2-F1). Pair (`0`), status and every
  state answer return the pairing's stored `seq`; the counter numbers above the highest it has seen, and a `stale`
  answer for the input that is still current is resent once above the mark (R3-F2). The counter hands every input
  change to the publisher, which skips only an input the server is known to hold with nothing else in flight; any
  change cancels a pending retry, and a transient failure makes the stored content unknown (R3-F1). Pair, status and view carry a
  non-secret `pairId` (the session row id). After a push the counter posts `{ tenantSlug, pairId }` on a same-origin
  `BroadcastChannel`; it is only a "refresh now" hint — the display then reads its own `view` with its own `kode` and
  never shows message contents (F2). Closing the dialog drops the one-time QR view; reopening shows the status and
  `Buat Kode Baru`.
- `/kasir/layar-pelanggan` is mounted outside the workspace shell (no sign-in, no navigation). It polls `view` every
  2 s, pauses while `document.hidden` and refreshes on `visibilitychange`; reads never overlap (one in flight, one
  queued) and a view older than the one shown (`updatedAt`, same `pairId`) is dropped (F5). States: `Menunggu paket` (idle),
  `Rincian pembayaran` (checkout, total `40px` bold `tabular-nums`), `Terima kasih` (paid, INV, AWB, tracking QR),
  `Layar belum terhubung` (no/ended pairing).
