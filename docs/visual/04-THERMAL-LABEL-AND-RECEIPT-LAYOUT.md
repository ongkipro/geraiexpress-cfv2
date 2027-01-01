# 04 — Thermal Label, `Struk Jujur` & Print Drawer UI/UX Specification

This specification refines **both** the physical paper typography of our thermal labels/receipts (so courier hub scanners and motorbike riders read them in **0.5 seconds** with zero scan failures) **and** the in-app **Print Preview & Printer Control UX** for counter operators.

---

## 1. Five Physical Field-Design Rules (Why Competitor Thermal Labels Fail)

1. **Borderless Barcode Quiet Zones (`>= 3 mm` Left & Right, Bar Height `>= 14 mm`):**
   - Cheap 58mm printers often cause hub scan failures when vertical box borders sit too close to `Code128` bars.
   - **Rule:** the barcode band **never draws left or right vertical borders**. Below the bars, the AWB prints in bold, 4-character-grouped monospace (`JX88 2910 4412`) so riders can type it easily if rain/tape smudges a bar.
2. **0.5-Second Courier Eye Hierarchy (Top-Down Sorting Order):**
   - **Priority #1 — Sorting Code or Destination Subdistrict/Postcode Fallback:** inverted white-on-black pill (`█ BDO-CBL02 █` when `DESTINATION_CODE` is returned on post-issue `GET /order?order_id=`; if `NULL`, cleanly renders `█ COBLONG 40132 █` — never invented) so sorting-hub workers toss parcels into the right sack instantly.
   - **Priority #2 — High-Contrast Payment Banner (`NON-COD` vs `COD`):** on COD parcels, an unmistakable inverted block prints **`COD — TAGIH PENERIMA: Rp 167.560`** paired with **`"DILARANG BUKA PAKET SEBELUM BAYAR KE KURIR"`** to stop recipient open-and-refuse disputes.
   - **Priority #3 — Recipient Block:** bold name, phone (or `08xx-****-8821` when `Privasi Penerima` is active), street + landmark, and full subdistrict/city/postcode.
   - **Priority #4 — Masked Sender + Neutral `INV` Return Key:** prints sender according to the 4 masking presets, while always keeping the short neutral code **`INV: 8K4M2P7`** in the corner so if the parcel returns (`RTS`) to the outlet, `Meja Retur` identifies the true sender in 1 scan!
3. **Dispute-Shield Footer on Every Parcel Label:**
   - Prints exact counter weight & dimensions (`Berat: 1.200 g | Ukuran: 30×20×15 cm | Tagih: 2.000 g`) to deter arbitrary hub re-weighing, plus **`"Wajib video paket utuh saat dibuka untuk klaim kerusakan"`**.
4. **Strict Text Clamping & URL Wrap (Zero Box Overflow):**
   - Names clamped to `2–60` chars, street to `5–120` chars (100 mm: §3.4; the 58 mm roll wraps it over as many lines as it needs), item description to `3–60` chars, whitespace collapsed.
   - On 58mm (`32-col`) receipts, the tracking URL splits across centered lines (`<host>` on line 1 — wrapping at the last `.` or `-` before column 32 if `len(host) > 32` for 24–30-char slugs or long custom domains — and `/lacak/<7-char-slug>` on the final line) so no URL ever clips past column 32.
5. **Atkinson Dithering + Density Boost for Cheap Paper:**
   - No dithering step exists: the outlet logo is a 1:1 image stored as JPEG and drawn on 100 mm labels only (a monogram tile when there is none). Operators using thin economy thermal rolls can switch density from `Normal` to `Tebal (Dark)` in 1 tap.

---

## 2. Format A — 58mm Roll One-Click Combo (`32 Columns` · Label + `Struk Jujur`)

Designed for 58mm Bluetooth pocket printers (`48mm / 384 dots` printable width). One print action outputs the **Parcel Label** above and the **Customer Receipt** below a scissor guide.

### 2.1 `NON-COD` + `Dropship Toko` Preset (`32-Col Exact Layout`)

```text
         J&T EXPRESS EZ         

   ||||||||||||||||||||||||||   
         JX88 2910 4412         

      ████████████████████      
      █    BDO-CBL02     █      
      ████████████████████      
            NON-COD             
--------------------------------
PENERIMA:
RINA KARTIKA
08xx-xxxx-8821
Jl. Dago Asri No. 14 RT 02/05
(Dekat Masjid Al-Huda)
KEC. COBLONG, KOTA BANDUNG 40132
--------------------------------
PENGIRIM:
TOKO HIJAB NISA
08xx-xxxx-7890      INV: 8K4M2P7
KOTA BANDUNG
--------------------------------
Berat : 1.200 g (Tagih: 2.000 g)
Ukuran: 30x20x15 cm | Asuransi:-
Isi   : Pakaian (2 pcs)
*Wajib video utuh saat buka pkt*

 ------- Potong di sini ------- 

        TOKO HIJAB NISA         
       WA: 0812-xxxx-7890       
   STRUK BUKTI TERIMA KIRIMAN   
--------------------------------
INV ID   : 8K4M2P7
Tanggal  : 12/11/2026 14:22 WIB
Kurir    : J&T EZ
No. Resi : JX8829104412
Tujuan   : Rina K. (Coblong BDG)
Berat    : 1.200 g
Volume   : 30x20x15 / 6000
           = 1,5 kg
Tagih    : 2 kg
--------------------------------
Ongkos Kirim         Rp   24.000
Asuransi                       -
Kardus M             Rp    3.000
Potongan Promo      -Rp        0
--------------------------------
TOTAL                Rp   27.000
LUNAS · TUNAI        Rp   27.000
Uang Diterima        Rp   50.000
Kembali              Rp   23.000
--------------------------------
     Lacak & struk digital:     
   berkahjaya.geraimitra.com    
         /lacak/8k4m2p7         
         [ QR 8K4M2P7 ]         
 Simpan struk ini sbg bukti sah 
```

### 2.1a Alignment and white-label rules (owner 2026-12-09)

- **One 32-column block, centred on the paper.** Previews and the HTML print path lay the block out as exactly
  `32ch`; barcode, inverted bars, rules and text share its two edges. Inside the block there are only three
  alignments: identity lines (gerai name, courier + service, barcode number, sorting code, COD/NON-COD, tracking
  address, captions) are centred; data fields are left-aligned; amounts are right-aligned.
- **Gerai name leads the label** (bold, centred) when the print carries outlet branding, then courier and service
  on one bold line (`JNE REG`, `J&T EXPRESS EZ - KARGO`). A Dropship print has no outlet line.
- **No field is cut at column 32.** The gerai name and the courier line wrap to a second centred line. The
  sender's name has its own line (two at most, broken at words), the phone shares a line with `INV:`, and the
  sender location line of §4 follows on its own line. `Isi` wraps at words over as many lines as the content needs
  (100 characters is five lines at most); the quantity joins the last line or takes its own. The recipient's name,
  street with landmark, area and courier note wrap the same way; text beyond the row limit ends in `...`.
- **The Bluetooth barcode fits 384 dots:** digit runs of the resi are sent in Code 128 subset C, as on the 100 mm label.
- **`Tanggal` is the issue date**, also on a reprint. Without a sorting code the black bar shows kecamatan and postcode.
- **Tracking on the parcel half.** With outlet branding the label ends with `Lacak paket ini:` and the gerai's
  tracking address, so the recipient reaches the gerai's own page. A Dropship label never prints it (the address
  names the gerai to the reseller's customer); the receipt half always does.
- The platform name is never printed on either half.
- **Browser print path** (`printRollHtml`): 7pt monospace, so 32 columns span about 48 mm (the printable width
  of a 58 mm head), centred on the 58 mm page. This matches the ESC/POS path column for column.

### 2.1b Payment line variants (DEC-220 — payment is recorded, not processed)

The line under `TOTAL` always states the recorded payment status and the amount that was due; cash with change adds the two lines below it. On an unpaid COD receipt the counter line reads `Bayar di Loket`. Each is exactly 32 columns:

```text
LUNAS · QRIS GERAI   Rp   27.000
LUNAS · TRANSFER     Rp   27.000
LUNAS · TUNAI        Rp   27.000
Uang Diterima        Rp   50.000
Kembali              Rp   23.000
████ BELUM DIBAYAR Rp 27.000 ███
```

- A receipt recorded with `deposit` before its removal (2026-12-25) still prints `LUNAS · DEPOSIT`; no new one can be recorded.
- `BELUM DIBAYAR` is printed inverted (white on black) so neither the sender nor the cashier mistakes an unpaid
  receipt for a paid one. When the INV is later marked paid, `Cetak Ulang` prints the receipt with the paid line
  and `(ULANG)` after the INV number, and `Cetak Ulang Bukti` prints the receipt or stub alone (§3.5); the old paper is not valid proof of payment.
- The parcel label never shows payment status (it is a customer–outlet matter, not a courier one).

### 2.2 `COD BARANG` Variation Block (What Changes on Paper)
- **Top Label (for Courier & Buyer):** replaces `NON-COD` line with:
  ```text
  ████████████████████████████████
  █  COD - TAGIH: Rp 167.560     █
  ████████████████████████████████
  *Dilarang buka sblm bayar kurir*
  ```
- **Receipt (for Sender/Reseller):** the whole charge and payment block between the two dividers after `Berat`
  is replaced (not only the cash lines). Complete COD specimen, spec 02 §3.4 fixture (`P = 12.000`, `F = 5.560`,
  `G = 150.000`, `K = 3.000`), each line exactly 32 columns:
  ```text
--------------------------------
COD - Biaya dibayar penerima    
Harga Barang         Rp  150.000
Ongkir + Fee COD     Rp   17.560
Ditagih ke Penerima  Rp  167.560
--------------------------------
Kardus M             Rp    3.000
Dibayar di Loket     Rp    3.000
LUNAS · QRIS GERAI   Rp    3.000
--------------------------------
Hak COD Pengirim     Rp  150.000
Cair setelah paket diterima     
--------------------------------
  ```
  With `Biaya dari pengirim` the middle line is `Ongkos Kirim` and `Potongan Fee COD` stands above `Hak COD Pengirim`;
  with `COD all-in` there is no middle line and `Ongkir + Fee COD` is deducted there. The 100 mm stub adds `Barang Rp …`.
  The counter part (`Dibayar di Loket`) follows the DEC-220 payment-line variants above (`LUNAS · …` or inverted
  `BELUM DIBAYAR`); `Hak COD Pengirim` is `sender_cod_payable_idr` (`G`, `G − F` or `G − P − I0 − F` per mode).

*(80 mm rolls are not supported: only the 32-column 58 mm renderer exists, `packages/thermal-print/src/roll58.ts`.)*

---

## 3. Format B — 100 mm Thermal Stickers (`DEC-224`)

> **Layout as built (`packages/thermal-print/src/label.ts`, TASK-913, DEC-414, 2027-01-02).** The three specimens in
> §3.1–§3.3 and the priorities in §1.2 draw the earlier layout and are kept as history; the renderer is the
> reference. The order follows a label the owner chose as the example. Fixed rows, one type scale (`10×15 · Paket saja` is the
> same template 1.2 times as large), and every part has the same place on every label. Top to bottom:
>
> 1. **Headline** — left: outlet logo (JPEG) or a two-letter monogram tile, the name as the outlet writes it and `WA <no>`, or the name on two
>    lines; under a Dropship preset the reseller's name with `Pengiriman toko`. Right: `COD Rp …` or `NON-COD`.
> 2. **Courier | resi** — left: vector courier mark, service pill (`KARGO`, `DG`), `Berat <billed kg> · <size>` (the size only where it fits);
>    right: `Nomor Resi`, Code 128 and the grouped resi, set to the right edge with 10 modules free.
> 3. **Destination bar** — one line: `KEC. …, KOTA … (<sorting code>)`. `Administrasi` is left out and `Kabupaten` is `KAB.`; the code is never cut.
>    On COD the framed notice `Sebelum Retur, Mohon Konfirmasi Dahulu ke Pengirim` follows.
> 4. **`Pengirim:` | `Penerima:`** — sender: name and phone. Recipient: name on one line, phone, street with `Patokan` and `Kel. …`, then
>    `Kec. …, Kota …` and `Provinsi <postcode>` in bold. Only this block shrinks (9.2 to 7 pt, 11 to 8.5 pt on the large label), and only for a long address. Street and
>    `Patokan` of together 120 letters (`LABEL_ADDRESS_MAX`) and a name of 40 (`LABEL_NAME_MAX`), the limits in the app's forms, always print whole.
> 5. **Rows** — `ISI PAKET:` (`(N pcs)` always stays) and `CATATAN:` (insurance, courier note, outlet remark), each one line, smaller before it is cut; then
>    `Order ID · Cetak <date>`, the INV and its Code 128. `10×15 · Paket saja` adds `Lacak Paket` with a QR, not on a Dropship label: the address would name the gerai.
>
> `splitArea` (`model.ts`) is the one place that reads `Kelurahan, Kecamatan, Kota, Provinsi <postcode>`. `Pengaturan › Printer & Struk` and
> `/simulasi-kasir` draw with the same function as the printed label.
>
> The sender's stub has two columns: resi, service, billed weight, recipient and tracking QR | the same charge rows as the 58 mm receipt
> (`chargeRows`), one status box, then cash and change or the COD share. Courier marks and the logo are one object per
> PDF however many labels it has and the drawing is compressed (`packedPdf`; 50 labels with stub: 1.6 MB before, 0.2 MB now). The outlet logo is never printed on the 58 mm roll.

Three outputs on 100 mm wide **direct-thermal sticker paper** for a thermal label printer (203 dpi = 800 dots wide,
no ink or ribbon). Paper rolls: `100×150 mm` for `10×15` formats, `100×100 mm` for `10×10`. The printer's paper
size must match the chosen format; the print drawer shows the expected roll (`Pakai kertas thermal 100×150`). The parcel label
block is identical in all three; only what surrounds it changes.

| Format (UI name) | Paper | Content | Who keeps what |
|---|---|---|---|
| **`10×15 · Paket + Bukti`** *(default)* | 100×150 mm | 100×100 mm parcel label + `✂ potong di sini` + 100×50 mm sender stub | Label → box · stub → sender |
| **`10×10 · Paket saja`** | 100×100 mm | Parcel label only | Label → box (receipt via WhatsApp or 58 mm) |
| **`10×15 · Paket saja`** | 100×150 mm | Parcel label only, roomier recipient/item blocks, no stub | Label → box (receipt via WhatsApp or 58 mm) |

### 3.1 `10×15 · Paket + Bukti` (default)

```text
┌──────────────────────────────────────────────────────────────┐
│ J&T EXPRESS · EZ                         Cetak 14/11 14:22   │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│        ||||||||||||||||||||||||||||||||||||||||||            │
│                     JX88  2910  4412                         │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│  ████████████████   KEC. COBLONG · KOTA BANDUNG 40132        │
│  █  BDO-CBL02   █   ██████████████████████████████████       │
│  ████████████████   █ COD · TAGIH PENERIMA Rp 167.560 █      │
│                     ██████████████████████████████████       │
│                     Dilarang buka paket sebelum bayar        │
├──────────────────────────────────────────────────────────────┤
│ PENERIMA  RINA KARTIKA · 08xx-****-8821                      │
│ Jl. Dago Asri No. 14 RT 02 RW 05 (dekat Masjid Al-Huda)      │
│ Kel. Dago, Kec. Coblong, Kota Bandung 40132                  │
├──────────────────────────────────────────────────────────────┤
│ PENGIRIM  TOKO HIJAB NISA · 08xx-xxxx-7890   [QR] INV 8K4M2P7│
│ Isi: Pakaian (2 pcs) · Berat 1.200 g · Tagih 2 kg            │
│ Rekam video saat membuka paket untuk klaim kerusakan         │
╞════════════════════ ✂ potong di sini ════════════════════════╡
│ BUKTI KIRIM · INV 8K4M2P7                    TOKO HIJAB NISA │
│ J&T EZ · AWB JX88 2910 4412 · ke Kota Bandung                │
│ COD Barang · Tagih penerima Rp 167.560 · Kardus Rp 3.000     │
│ Bayar di loket Rp 3.000 · LUNAS · QRIS · Cair Rp 150.000     │
│ Lacak: berkahjaya.geraimitra.com/lacak/8k4m2p7    [QR]       │
│ Simpan bukti ini untuk klaim dan pencairan COD               │
└──────────────────────────────────────────────────────────────┘
```

- **Top 100×100 mm (parcel):** courier + service, borderless barcode band with grouped AWB, sorting pill (or
  subdistrict + postcode fallback), COD banner when COD, recipient block, masked sender per preset, neutral
  `INV` + tracking QR, dispute footer. Never shows the counter payment status (courier does not need it).
- **Cut line:** dashed full-width line with `✂ potong di sini`; 3 mm blank band above and below so the cut never
  touches the barcode or the stub text.
- **Bottom 100×50 mm (`Bukti Kirim`, for the sender):** INV, AWB, courier + destination city, billed weight and
  charges, **payment status box** (`LUNAS · QRIS GERAI` / `LUNAS · TUNAI` / `LUNAS · TRANSFER` /
  inverted `BELUM DIBAYAR`, `DEC-220`), tracking URL + QR, `INV … · <issue date>` (always). Masking presets apply to the stub
  as well (Dropship Toko prints the reseller brand, never the outlet, on both parts).
- The specimen above is one consistent INV: `Dropship Toko` preset + COD Barang `buyer_bears_fee` (spec 02 §3.4): the stub
  shows the reseller brand (never the outlet), what the courier collects, what was paid at the counter, and the sender
  payable. A Non-COD stub instead shows `Ongkir · Kardus · Biaya Layanan Loket · TOTAL · LUNAS · QRIS GERAI` (or
  inverted `BELUM DIBAYAR`).
- Unknown insurance (`insurance_fee_idr = NULL`) always prints `—`, never `tidak`.
- **Dropship rule (ADR-0005):** with `Dropship Toko`, both the parcel label and the sender part (stub or 58 mm
  receipt) carry the reseller brand and the reseller's own WhatsApp; outlet name, logo and WhatsApp never appear.

### 3.2 `10×10 · Paket saja`

```text
┌──────────────────────────────────────────────────────────────┐
│ J&T EXPRESS · EZ                         Cetak 14/11 14:22   │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│        ||||||||||||||||||||||||||||||||||||||||||            │
│                     JX88  2910  4412                         │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│  ████████████████   KEC. COBLONG · KOTA BANDUNG 40132        │
│  █  BDO-CBL02   █   ██████████████████████████████████       │
│  ████████████████   █ COD · TAGIH PENERIMA Rp 167.560 █      │
│                     ██████████████████████████████████       │
│                     Dilarang buka paket sebelum bayar        │
├──────────────────────────────────────────────────────────────┤
│ PENERIMA  RINA KARTIKA · 08xx-****-8821                      │
│ Jl. Dago Asri No. 14 RT 02 RW 05 (dekat Masjid Al-Huda)      │
│ Kel. Dago, Kec. Coblong, Kota Bandung 40132                  │
├──────────────────────────────────────────────────────────────┤
│ PENGIRIM  TOKO HIJAB NISA · 08xx-xxxx-7890   [QR] INV 8K4M2P7│
│ Isi: Pakaian (2 pcs) · Berat 1.200 g · Tagih 2 kg            │
│ Rekam video saat membuka paket untuk klaim kerusakan         │
└──────────────────────────────────────────────────────────────┘
```

Same parcel block as §3.1, nothing below it. The POS offers `Kirim bukti ke WA pengirim` right after printing,
so the sender still gets proof.

### 3.3 `10×15 · Paket saja`

```text
┌──────────────────────────────────────────────────────────────┐
│ J&T EXPRESS · EZ                         Cetak 14/11 14:22   │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│        ||||||||||||||||||||||||||||||||||||||||||            │
│                     JX88  2910  4412                         │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│  ████████████████   KEC. COBLONG · KOTA BANDUNG 40132        │
│  █  BDO-CBL02   █   ██████████████████████████████████       │
│  ████████████████   █ COD · TAGIH PENERIMA Rp 167.560 █      │
│                     ██████████████████████████████████       │
│                     Dilarang buka paket sebelum bayar        │
├──────────────────────────────────────────────────────────────┤
│ PENERIMA  RINA KARTIKA · 08xx-****-8821                      │
│ Jl. Dago Asri No. 14 RT 02 RW 05 (dekat Masjid Al-Huda)      │
│ Kel. Dago, Kec. Coblong, Kota Bandung 40132                  │
├──────────────────────────────────────────────────────────────┤
│ PENGIRIM  TOKO HIJAB NISA · 08xx-xxxx-7890                   │
│ Kota Bandung                                                 │
├──────────────────────────────────────────────────────────────┤
│ Isi    : Pakaian / Kerudung (2 pcs) · Asuransi: —            │
│ Berat  : 1.200 g · Ukuran 30×20×15 cm · Tagih 2.000 g (2 kg) │
│ Catatan: Rekam video saat membuka paket untuk klaim rusak    │
│                                                              │
│                                   [QR LACAK]   INV 8K4M2P7   │
└──────────────────────────────────────────────────────────────┘
```

Uses the extra 50 mm for a two-line item/weight block and a separate sender line; still no sender stub.

### 3.4 Shared rules for all three

- Resi barcode 12 mm tall (14.4 mm on `10×15 · Paket saja`), 10 modules and at least 3 mm free left/right, no vertical borders through it; AWB under it in
  4-character groups.
- As built, `10×10` (× 1.2 on `10×15 · Paket saja`): labels 7 pt, rows 8.2 pt, recipient name 9.7 pt down to 7 pt, destination bar 12 pt down to 7.4 pt.
- A street above 120 letters (public API, older contacts) ends in `…` after the last line that fits.
- Output is a vector PDF sized exactly to the paper (no margins added by the app) and an SVG preview of the same
  page; 100 mm printers are driven through the OS print driver. No TSPL or raster path exists. `print_count` and
  `first_printed_at` track duplicates (§5).
- No A4 label layout exists (A4 is used only for the Surat Jalan manifest).

### 3.5 Volumetric line and proof-only print

- **Volumetric math (PR-05):** when the quote has dimensions, the 58 mm receipt prints the `Berat / Volume / Tagih` lines of §2.1; the stub prints
  `Volume 30×20×15 / 6000 = 1,5 kg` only when that is more than the scale showed. The divisor and dimensions come from
  the frozen quote; the billed weight is printed as frozen, never recomputed.
- **`Cetak Ulang Bukti`:** the stub alone on a `100×50 mm` page, or the receipt half of the 58 mm roll when that is the
  outlet's default format. No parcel label or AWB barcode, always marked `(ULANG)`, same masking as the first print.
  Only for a paid INV; it does not change `print_count` or `first_printed_at` and asks for no reason. Without
  Bluetooth the 58 mm receipt goes to the browser print dialog.

## 4. Four Masking Presets — Exact Paper Matrix

| Printed Zone | `1. Standar Gerai` | `2. Dropship Toko` | `3. Privasi Penerima COD` | `4. Full Nama Gerai` |
|---|---|---|---|---|
| **Top Outlet Logo & WA** | Shown | **Hidden** (blank clean header) | Follows base (`1` or `2`) | Shown |
| **Sender Name & Phone** | Umum sender | **Reseller Store Name & Phone** | Follows base (`1` or `2`) | **Outlet Name & Business WA** |
| **Sender Location Line** | Sender city/area (or street if opted in) | Reseller city only (never outlet street) | Follows base (`1` or `2`) | Outlet district & city |
| **Recipient Phone on Paper** | Full | Full | **Masked (`08xx-****-8821`)** *(courier app still gets full number)* | Full |
| **Non-COD Shipping Price** | Optional toggle | **Hidden by default** | Hidden on Non-COD; **COD collect total always shown** | Optional toggle |
| **Neutral `INV: 8K4M2P7` Tag** | Shown | **Shown** (neutral alphanumeric code for return scan) | Shown | Shown |

*(Transparency note shown to operators when selecting `Dropship Toko`: printed paper labels and `<slug>.geraimitra.com/lacak` show only the Reseller's store brand, but automated SMS/WhatsApp messages sent directly by a third-party courier's own system may still reference the outlet's registered Mengantar pickup account name unless provider-side dropshipper mapping is enabled).*

---

## 5. In-App Print Preview & Printer Control Drawer UX

> **Drawer as built (`apps/web-app/src/print/drawer.tsx`).** After issue the POS shows `Resi terbit` with
> the drawer already open in the outlet's saved format (first print only; `Kembalian` repeated on top after a cash
> payment); `Cetak Label` reopens it. Controls: the saved paper with `Ganti kertas` (the four formats open in place),
> a density toggle shown only for the 58 mm roll, a reprint reason of at least 3 characters when
> `print_count >= 1`, one large `Cetak`, and smaller `Buka PDF` / `Unduh PDF`
> (58 mm roll: `Cetak Bluetooth` / `Cetak lewat Sistem`). Not built: a paired-printer indicator in
> the top bar, the `Ctrl+Enter` shortcut, dialog-free printing, the `Isi 58 mm roll` and `Tampilkan Ongkir di Label
> Non-COD` toggles (`showShippingFee` exists in the model but no renderer reads it), the A4 option, and the animated
> serrated preview. The items below describe the original intent.

1. **Fast Default (No Modal Friction):** When `[🟢 BT: POS-58 Siap]` is connected in the top bar, pressing `Tandai Lunas & Cetak (Ctrl+Enter)` prints immediately using the outlet's saved format (`10×15 · Paket + Bukti`, `10×10 · Paket saja`, `10×15 · Paket saja`, or the 58 mm `Label + Struk` roll).
2. **Interactive Live Thermal Drawer (`[ 👁 Pratinjau & Atur Cetak ]`):**
   - Renders a **true-scale paper preview** (white thermal roll with serrated tear edges and animated `✂ Potong di sini` line) that updates live as the operator toggles:
     - Format: `[● 10×15 · Paket + Bukti]` `[10×10 · Paket saja]` `[10×15 · Paket saja]` `[58 mm roll]` (A4 via `Lainnya ▾`)
     - Isi 58 mm roll: `[● Label + Struk Pelanggan]` `[Hanya Label Paket]` `[Hanya Struk Ulang]`
     - Tampilkan Ongkir di Label Non-COD: `[ Mati ● | Nyala ]`
     - Ketebalan Tinta Thermal: `[ Normal | ● Tebal ]`
   - **Duplicate-Print Guard:** if `print_count >= 1`, button reads **`Cetak Ulang Label (Sudah dicetak 1x · 14:22)`** in amber so staff never accidentally stick duplicate labels onto two different parcels.
   - **Instant Rescue Fallback:** if Web-Bluetooth drops mid-print, a 1-tap **`[ Buka PDF ]`** button appears immediately in the same drawer without losing the issued AWB.
