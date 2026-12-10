# TASK-743 — Cek Ongkir review and UAT (DEC-272)

Owner request (2026-12-10): "review https://app.geraiexpress.com/kasir/cek-cepat … UX-nya kurang rapi. Riset, review dan
analisa, kemudian buat UAT, juga sempurnakan."

## 1. Review (before, `eb20b30`, rendered locally at 390 / 768 / 1280 with the mock Mengantar)

Benchmarks read: `docs/visual/05` §2 (courier selector), `docs/research/01`–`03` (Autokirim `/check/shipping`,
bosAgen `Cek Ongkir`/`Kalkulator`, Komship `Cek Ongkir`): every one leads with destination + weight and one price
per courier; options sit behind the main fields.

| # | Finding | Severity | Fix |
|---|---|---|---|
| F1 | Switching Non-COD → COD Barang re-quotes, but the old Non-COD rows were drawn with the new kind's columns: every row read `Rp 0 · ongkir Rp 10.500 + COD Rp 0 · cair Rp 0` until the new answer came. | Bug (money shown wrong) | Rows render the mode they were quoted for. Regression in `e2e/quote.spec.ts`. |
| F2 | The Non-COD price ignored the packing and counter fee chosen above it: picking `Plastik +Rp 1.000` changed nothing on the list, so the operator quoted less than the customer pays at the counter. | High | Non-COD price = `counterDueIdr` (shipping + packing + counter fee), with one line above the list naming what it includes; COD lists name what the sender pays at the counter. Column header `Bayar di loket` / `Tagih penerima`. |
| F3 | Three couriers (Anteraja, Pos, SPX) were unavailable with "Isi Nilai Barang …", while `Nilai barang` sat among optional extras (size, packing, DG, fee). | Medium | `Nilai barang` sits right under the weight (both screens); size, packing, DG and the counter fee fold into `Ukuran P×L×T, Packing & Opsi Lain`, opened by itself when one holds a value. |
| F4 | Form was long (phone: results started ~1,000 px down; desktop: tall right column beside a lone destination field). | Medium | Folding F3 cuts the form to destination, kind, weight, goods value, so the courier list starts sooner on a phone. |
| F5 | `Buat Kiriman dari Tarif Ini` repeated on every row: on phones a full-width button doubled each row; on desktop it squeezed the price column. | Medium | `Buat Kiriman` (accessible name adds courier + service); on phones on the estimate line, so the price column and courier name keep their width. |
| F6 | Page title `Cek Ongkir Cepat` vs menu, breadcrumb and bottom bar `Cek Ongkir` (DEC-267: one word per thing). | Low | Title `Cek Ongkir`. |
| F7 | Desktop COD price breakdown wrapped to four lines per row. | Low | Wider price column when rows carry an action: `ongkir … + COD …` on one line. |

Not changed (accepted): the `Dipilih: …` line under the destination (shared picker, tested); the two-column desktop
form (left column holds only the destination); per-row unavailable reasons (one line each, wrap).

## 2. UAT — owner on staging, phone and desktop

Preparation: Pengaturan › Packing & Biaya has at least one packing item and `Biaya layanan loket` on.

| # | Step | Expected | Result |
|---|---|---|---|
| U1 | Open `Cek Ongkir` from the bottom bar (phone) or sidebar. | Title `Cek Ongkir`. Visible: Kecamatan tujuan, Non-COD / COD Barang / COD Ongkir, Berat paket, Nilai barang; `+ Ukuran P×L×T, Packing & Opsi Lain` closed. || PASS (auto) |
| U2 | Type a kecamatan (3+ letters), pick it. | Couriers appear by themselves, cheapest first; line `Harga sudah termasuk biaya layanan loket Rp …`; each price is shipping + fee. || PASS (auto) |
| U3 | Open `+ Ukuran …`, pick a packing chip. | List re-quotes; prices rise by the packing price; the line names the packing too. || PASS (auto) |
| U4 | Untick `Biaya layanan loket`. | Prices drop by the fee; the line names only the packing (or disappears). || PASS (auto) |
| U5 | Fill `Nilai barang` 100.000. | Anteraja, Pos, SPX become available. || PASS (auto) |
| U6 | Tap `COD Barang` (before typing the price). | Orange `Data paket berubah …`; the old rows keep their Non-COD prices; no `Rp 0` anywhere. || PASS (auto) |
| U7 | Type Harga barang 150.000. | Rows show `Rp …` (tagih penerima), `ongkir … + COD …`, `cair …`; header `Tagih penerima` (desktop). || PASS (auto) |
| U8 | Phone: look at one row. | Courier name and price on the first line; estimate and `Buat Kiriman` on the last line; nothing cut off or overlapping. || PASS (auto) |
| U9 | Tap `Buat Kiriman` on a row. | Kiriman Satuan opens with the same kecamatan, weight, kind, COD price, packing, fee choice, and that courier selected. || PASS (auto) |
| U10 | Kiriman Satuan: Non-COD, pick a courier. | `Nilai barang` sits under the weight; the courier price equals the `Total` in the summary when no voucher/insurance applies. || PASS (auto) |

Run 2026-12-10 (owner: "rekomendasimu kerjakan, review dan sempurnakan"): U1–U10 executed in a real browser as the
owner (Chromium at 390, 768 and 1280; local build of `18c458a`, mock Mengantar; the staging app has no synthetic sign-in).
All pass: U2 J&T Rp 14.500 (12.500 + fee 2.000), U3 Rp 15.500 with Plastik, U4 Rp 13.500 without the fee, U5 Anteraja
qualifies at Nilai barang 100.000, U6 old rows kept and no `Rp 0`, U7 Rp 167.500 with `cair`, U8 no overlap or page
overflow and a 44 px button on the phone, U9 handoff keeps COD 150.000 + Plastik + J&T, U10 row Rp 13.500 =
`Bayar di loket` Rp 13.500. Screenshots reviewed (kept outside the repository); no new finding. A check on a real phone
against live Mengantar rates stays with the owner after the release.

## 3. Automated evidence (local, `task-743`)

- `pnpm check`: see BUILD-LOG 2026-12-10 TASK-743.
- E2E 390/768/1280: `quote`, `admin-shell`, `courier-logos`, `pos-guards`, `checkout`, `customer-display`,
  `mobile-search`, `kiriman`, `bulk`, `print`: all pass (`quote` adds F1/F2/F3 assertions).
- Renders before/after at 390, 768, 1280 (Non-COD, COD Barang, options open): no horizontal overflow; screenshots kept
  outside the repository.
