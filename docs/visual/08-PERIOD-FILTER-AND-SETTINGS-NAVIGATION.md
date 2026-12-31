# 08 — Period Filter (Presets + Date Range) & Settings Sub-Navigation

- **Related:** `DEC-221` (period filter), `DEC-223` (settings navigation), `DEC-220` (payment record), `DEC-222`
  (palette), `docs/visual/07` (shell and page inventory), `design/admin-contract.json` (desk-scale sizes, DEC-239)
- **Component source:** shadcn (base) — `popover`, `calendar` (react-day-picker), `button`, `input`, `field`,
  `card`, `switch`, `separator`, `sidebar` menu primitives. Discover with `shadcn docs <name>`; never hand-roll.
- All visible strings are normative Indonesian. Dates and "today" are always Asia/Jakarta (WIB).

---

## 1. Period filter (`PeriodFilter`)

Used on: Dashboard, Kiriman (and Cetak Resi Massal) and Keuangan (§1.6); the Super Admin console does not use it.
One component, one behaviour everywhere.

### 1.1 Trigger (closed)

```text
[📅 7 hari terakhir · 8 – 14 Nov 2026  ▾]        ← outline button, h-11 / 16 px (phone), h-9 / 14 px (desktop)
[📅 1 – 31 Okt 2026  ▾]                            ← custom range shows only the dates
```

- Label = preset name + resolved dates; a custom range shows dates only.
- `aria-label`: `Periode: 7 hari terakhir, 8 sampai 14 November 2026`.

### 1.2 Open — desktop ≥ 768 px (`Popover`, aligned to the trigger's end; DEC-243 compact, ~640 px wide)

```text
┌──────────────────────┬─────────────────────────────────────────────────────────────────────┐
│ PERIODE (WIB)        │  ‹  Oktober 2026                         November 2026          ›   │
│                      │  Sen Sel Rab Kam Jum Sab Min      Sen Sel Rab Kam Jum Sab Min       │
│   Hari ini           │                1   2   3   4                          1             │
│   Kemarin            │   5   6   7   8   9  10  11       2   3   4   5   6   7  [8]        │
│ ● 7 hari terakhir    │  12  13  14  15  16  17  18      [9 ][10][11][12][13][14] 15 ░      │
│   30 hari terakhir   │  19  20  21  22  23  24  25      16░ 17░ 18░ 19░ 20░ 21░ 22░        │
│   Bulan ini          │  26  27  28  29  30  31          23░ 24░ 25░ 26░ 27░ 28░ 29░        │
│   Bulan lalu         │                                  30░                                │
│   90 hari terakhir   ├─────────────────────────────────────────────────────────────────────┤
│                      │  Dari [08/11/2026] – Sampai [14/11/2026]           [Batal][Terapkan]│
└──────────────────────┴─────────────────────────────────────────────────────────────────────┘
  [n] = selected range · ░ = future (disabled) · today (14 Nov) has a ring
  DEC-243 (AdsBookCMS AdminDateRangeFilter proportions): preset column 160 px (`p-1.5`, 32 px rows, 12 px text,
  check on the active preset); day cells ~31 px (`--cell-size: 1.95rem`, pinned so the column cannot stretch them),
  12 px day numbers, 11 px weekday heads, 12 px between months; one footer row with 32 px date inputs and `Batal` /
  `Terapkan` (32 px); no day-span pill (owner edit). DEC-368: preset rows, days, inputs and buttons are 36 px, the range is
  one brand-tint band. Phones keep the bottom sheet with 44 px cells and month navigation.
```

### 1.3 Open — phone < 768 px (`Drawer`/bottom sheet, full width)

> **Superseded on phones by DEC-260 (TASK-724):** the platform `<select>` of the seven presets (each option shows its dates; a preset applies at once) plus `Tanggal tertentu…`, which unfolds two native date inputs in place that apply as soon as both are valid; no sheet, no calendar, no `Terapkan` (eight
> choices: DEC-260 §1.3 puts 7–15 options in the platform list, not a wall of chips). The sketch below is the pre-DEC-260 layout.

```text
┌──────────────────────────────────────┐
│ Pilih periode                    [✕] │
│ [Hari ini] [Kemarin] [7 hari ●]      │ ← preset chips, wrap, h-11
│ [30 hari] [Bulan ini] [Bulan lalu]   │
│ [90 hari]                            │
│ ──────────────────────────────────── │
│ ‹      November 2026      ›          │ ← one month on phones
│ Sen Sel Rab Kam Jum Sab Min          │
│ …                                    │
│ Dari [08/11/2026] Sampai [14/11/2026]│
│ ──────────────────────────────────── │
│ [ Batal ]          [ Terapkan ]      │ ← sticky footer
└──────────────────────────────────────┘
```

### 1.4 Behaviour contract

| Rule | Value |
|---|---|
| Default | `7 hari terakhir` = today and the 6 previous WIB days |
| Presets | Hari ini · Kemarin · 7 hari terakhir · 30 hari terakhir · Bulan ini · Bulan lalu · 90 hari terakhir |
| `Semua waktu` | Only on lists that can run without a period (`Belum Dibayar`, `Menunggu Saldo`, Cetak Resi Massal): first option, no URL parameter |
| Preset click | Applies immediately and closes (no `Terapkan` needed) |
| Calendar | Two months on desktop, one on tablets and phones (phones: replaced by native dates in TASK-724, DEC-260); first click = start, second = end; hover previews the range |
| Typed dates | `Dari` / `Sampai` inputs accept `dd/mm/yyyy`; invalid → field error `Tanggal tidak valid` |
| Limits | No future dates; end ≥ start (swapped automatically); max span 180 days → `Maksimal 180 hari` |
| Apply | `Terapkan` commits a custom range; `Batal` or Esc restores the previous selection (phones from TASK-724: a valid date pair applies at once, DEC-260) |
| URL | `?periode=7d` for presets, `?dari=2026-11-08&sampai=2026-11-14` for custom; back/forward restores it |
| Chart granularity | Hari ini / Kemarin per hour; ≤ 92 days per day; > 92 days per week |
| Comparison | KPI deltas compare with the previous period of equal length, labelled (`vs 1 – 7 Nov`) |
| Keyboard | Trigger focusable; arrow keys move the calendar day; Enter selects; Esc closes; focus returns to trigger |
| Week start | Monday (`Sen`), Indonesian month and day names |

### 1.5 shadcn mapping

`Popover` (desktop) / `Drawer` (phone) → left `RadioGroup`-style preset list (desktop) or `ToggleGroup` chips
(phone) → `Calendar mode="range" numberOfMonths={2|1}` with `disabled={{ after: todayWib }}` and Indonesian
locale → two `Input` in `Field` → footer `Button` outline `Batal` + `Button` `Terapkan`. Sizes from the desk
contract (day cells 36 px on desktop with 14 px numbers and no days of other months, DEC-368; 44 px on phones). Phones until TASK-724 only; from
TASK-724 (DEC-260, visual 10 §2 F) the phone has no `Drawer`: the platform `<select>` of the seven presets (each option shows its dates; a preset applies at once) plus `Tanggal tertentu…`, which unfolds two native `<input type="date">` fields in place that apply as soon as both are valid.

### 1.6 Keuangan (TASK-1225)

- Default `30 hari terakhir`, no URL parameter; the period and nothing else is kept when the tab changes. The filter shows on
  `Ringkasan & Saldo`, `Mutasi Mengantar`, `Laba per Kiriman` and `Aktivitas Anggota`.
- It moves Estimasi Laba, Laba Kas, both lists, their CSV and `Aktivitas Anggota`. Saldo, cadangan, COD menunggu cair, utang COD
  and Selisih are the state now, and the page says so. API v1 and MCP summaries stay on the last 30 days.
- Mutasi counts on Mengantar's date (first sync when Mengantar sent none, shown as `—`); laba counts on the issue time, so an INV
  held for balance appears once its resi is issued. Lists: 20 rows per server page.
- `Ekspor CSV`: the whole period, newest first, at most 5,000 rows. Past that the page warns `CSV akan terpotong` before the
  download and the file name ends in `-terpotong`. An unknown amount is an empty cell, never 0.
- `Aktivitas Anggota` lists, by name and never as a ranking: INVs created (a draft counts from its first recorded payment, also after a void), payments recorded per method
  (gross), payment voids and INV cancellations; below it every void and cancellation with time, person and reason. Former
  members are one `Anggota lama` row, API keys and MCP `API`, and actors that were not stored `Tidak tercatat`. Under the
  member's name, only when there is something to show: `COD dibayar ke pengirim` (gross, with `n kali dibatalkan` for
  reversals), `Bayar dibatalkan` and `INV dibatalkan`; each reversal is listed below as `Pencairan COD dibatalkan`.
- Under it `Cetak Ulang & Buka Data Pengirim`: Waktu, Anggota, Kiriman, Tindakan, Alasan for every label reprint, proof reprint
  (no typed reason: `-`) and opened sender identity of the period, 20 per server page. The identity itself is never shown.
  A `Meja Retur` intake counts only when that INV was masked: otherwise nothing hidden was opened.
- `Utang COD ke pengirim` has `Lihat daftar` (`?daftar=utang`), which opens `Belum dibayarkan ke pengirim` in place on
  `Ringkasan & Saldo`: INV, sender, status, `COD Mengantar` (`Sudah cair` / `Belum cair`), `Hak pengirim`, `Sudah dibayar`, `Sisa`.
  A returned or lost INV carries `Retur atau hilang, periksa dulu`. It ignores the period.
- Under the cards, only on a day with a payout or a reversal: `COD dibayar ke pengirim hari ini: Tunai … · Transfer …`.

---

## 2. Settings sub-navigation (`/pengaturan`)

Replaces the six horizontal tabs (`DEC-223`). Each item is its own route and its own short form.

### 2.1 Desktop ≥ 1024 px (DEC-240 TokoPhi rail, DEC-242 independent scroll)

`/pengaturan` itself opens the first section (owner `Profil Gerai`, Kasir `Printer & Struk`, replace).

```text
┌─ app shell sidebar ─┬───────────────────────────────────────────────────────────────────────────┐
│                     │ ┌ rail card 260 px ──────┐  Printer & Struk (h1)                          │
│                     │ │ GERAI                  │  Atur printer di perangkat ini dan isi struk.  │
│                     │ │ [#] Profil Gerai       │  ┌ Printer di perangkat ini ──────────────────┐│
│                     │ │     Nama, WA & jemput  │  │ Ketebalan cetak   [Normal][Tebal]          ││
│                     │ │ [#] Situs Gerai        │  └────────────────────────────────────────────┘│
│                     │ │ [#] Data Usaha         │  ┌ Format label bawaan ───────────────────────┐│
│                     │ │ OPERASIONAL            │  │ (●) 10×15 · Paket + Bukti  ( ) 10×10       ││
│                     │ │ [#] Ekspedisi Aktif    │  │ ( ) 10×15 · Paket saja     ( ) Roll 58 mm  ││
│                     │ │▌[#] Printer & Struk    │  └────────────────────────────────────────────┘│
│                     │ │ [#] Label & Privasi    │  ┌ Isi struk ─────────────────────────────────┐│
│                     │ │ [#] Packing & Biaya    │  │ Catatan video unboxing      39/50          ││
│                     │ │ AKUN & AKSES           │  │ Tampilkan komisi …        [● on ]          ││
│                     │ │ [#] Anggota            │  └────────────────────────────────────────────┘│
│                     │ │ [#] Mengantar      •   │                                                │
│                     │ │ [#] API & MCP          │  ← one card, fits without scrolling (DEC-243)  │
│                     │ └────────────────────────┘                                                │
│                     │                             Ada perubahan belum disimpan [Batal][Simpan]  │
│                     │                             ← only when dirty                             │
│                     │                                                                           │
└─────────────────────┴───────────────────────────────────────────────────────────────────────────┘
   rail: white Card, group labels 12 px uppercase, rows = 32 px icon tile + 14 px title + 12 px subtitle,
   current row primary tint + aria-current="page", amber dot on Mengantar only while the webhook is secret_mismatch or paused (subtitle then reads
   "Webhook perlu diperiksa", truncated when the row is narrow);
   no summary card (DEC-243: identity and Mengantar state already sit in the shell sidebar). Content:
   flush-left, max 896 px, SectionCards with 2-col form grids. Cards follow the width of this column, not of the
   window: at 1024 px with large text the fields stack and a card's button goes under its title.
```

**Rail scroll (DEC-242).** The rail is a secondary sidebar: `sticky` 20 px under the topbar (`lg:top-5` of the scrolling page, DEC-368) with
`max-height: calc(100dvh − 6.5rem)`, `overflow-y: auto`, `overscroll-behavior-y: contain` and the quiet
`thin-scrollbar` utility. Scrolling the form never moves the rail. Since DEC-243 the single-card rail fits a 1366×768 laptop
without scrolling; on an ultra-short window the bound still lets it scroll by itself without scrolling the page. The settings grid
row reaches over the main area's 32 px bottom padding (grid `-mb-8`, content `pb-8`); otherwise sticky, bounded by its
grid area, would push the rail up at the end of a long page. The POS summary
on `/kasir` uses the same bound.

### 2.2 Phone < 768 px

```text
/pengaturan                               /pengaturan/printer
┌──────────────────────────────────────┐  ┌──────────────────────────────────────┐
│ ☰  Pengaturan            [🔍] [📷]   │  │ ‹ Pengaturan                         │
├──────────────────────────────────────┤  │ Printer & Struk                      │
│ Gerai                                │  ├──────────────────────────────────────┤
│ ┌──────────────────────────────────┐ │  │ ┌ Printer di perangkat ini ────────┐ │
│ │ Profil Gerai          Berkah J. ›│ │  │ │ POS-58 · terhubung 🟢            │ │
│ │ Situs Gerai berkahjaya.geraimi… ›│ │  │ │ [Tes Cetak]  [Ganti Printer]     │ │
│ │ Data Usaha        Belum diisi   ›│ │  │ └──────────────────────────────────┘ │
│ └──────────────────────────────────┘ │  │ …                                    │
│ Operasional                          │  ├──────────────────────────────────────┤
│ ┌──────────────────────────────────┐ │  │ [ Batal ]           [ Simpan ]       │ ← sticky, only when dirty
│ │ Ekspedisi Aktif       8 aktif   ›│ │  └──────────────────────────────────────┘
│ │ Printer & Struk     POS-58 🟢   ›│ │
│ │ Label & Privasi  Masking aktif  ›│ │
│ │ Packing & Biaya      4 item     ›│ │
│ └──────────────────────────────────┘ │
│ Akun & Akses                         │
│ ┌──────────────────────────────────┐ │
│ │ Anggota              3 orang    ›│ │
│ │ Mengantar ⚠ Webhook perlu diper…›│ │
│ │ API & MCP            1 kunci    ›│ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
  rows ≥ 56 px, whole row is the link, status text 14 px muted (warn colour + icon when action needed)
```

### 2.3 Settings pages and what each contains

| Route | Group | Who | Sections (`Card` each) | Save model |
|---|---|---|---|---|
| `/pengaturan/profil` | Gerai | O | Nama gerai, logo, WhatsApp, jam buka, alamat & titik peta | Save bar |
| `/pengaturan/mini-site` | Gerai | O | Preview `<slug>.geraimitra.com`, isi situs milik pemilik (DEC-387, visual 03), QR poster A4/A5 (`Cetak Poster QR`: browser print page with the outlet name, QR and active address; no platform name), domain sendiri (Pro) | Save bar |
| `/pengaturan/data-usaha` | Gerai | O | Bentuk usaha, nama resmi, NIB, NPWP (encrypted), penanggung jawab — all optional (`DEC-218`) | Save bar |
| `/pengaturan/ekspedisi` | Operasional | O | List of couriers with `Switch` per row (instant save + toast `J&T dinonaktifkan`), pickup mode, assigned discount with its status `Belum diterapkan / Sesuai / Selisih` (read-only, set by Super Admin) | Instant |
| `/pengaturan/printer` | Operasional | O K | This device's printer (local, Kasir allowed) and density; `QRIS Loket (Layar Pelanggan)` card — outlet static QRIS image upload/replace/delete (owner, instant, PNG/JPG/WEBP ≤ 2 MB, delete confirms; Kasir read-only, TASK-701); outlet default label format: `10×15 · Paket + Bukti` / `10×10 · Paket saja` / `10×15 · Paket saja` / 58 mm roll (DEC-224, owner); receipt/stub content incl. `Catatan video unboxing` (0–50 chars, empty hides it) and `Tampilkan komisi di Cek Ongkir Cepat` (owner-only switch, default off) — fields in spec 01 §2.4 (owner) | Device part instant; receipt part Save bar |
| `/pengaturan/label-privasi` | Operasional | O | `Aktifkan masking label` switch; presets the counter may offer (`Standar Gerai` always; `Dropship Toko`, `Privasi Penerima COD`, `Full Nama Gerai` optional); default preset; mask recipient phone on COD by default (DEC-231). Disabled with an explanation when the Super Admin kill-switch is off | Save bar |
| `/pengaturan/packing` | Operasional | O | Packing add-on catalogue (Plastik, Bubble, Kardus S/M/L) with price; optional `Biaya Layanan Loket` (`Aktifkan` switch + default amount `Rp1.000–Rp200.000`, Non-COD and COD Ongkir only, printed as its own line — DEC-225) | Save bar |
| `/pengaturan/anggota` | Akun & Akses | O | Members table, invite Kasir (email), cancel an open invitation (`Batalkan Undangan`), revoke, last activity; switch `Kasir boleh bayar COD` (spec 03 §1.2) | Row actions with confirm |
| `/pengaturan/mengantar` | Akun & Akses | O | Connection status with `Periksa Status` (`POST /settings/mengantar/poll`, 3 per minute), own API key (BYOK) with `Ubah API Key` (emailed code; while the stored key works, a key of another Mengantar account is refused until the running parcels are finished), `Sinkronkan API Key` (`POST /settings/mengantar/sync-key`, 3 per minute), the form `Perbaiki Data Akun Mengantar` only while Mengantar refuses the seller phone or email (password, spec 10 §4.3), and the webhook form (copy URL + paste secret, PR-02b) collapsed under `Webhook (opsional)`. Statuses arrive by hourly polling with no setup; there is no pickup `area_id` field. An amber note shows when a separate return address is on in Seller Web | Save bar (secret only) |
| `/pengaturan/api-mcp` | Akun & Akses | O | Shown only while Super Admin has the API on (DEC-392). Keys table (name, scopes, last used), `Buat Kunci` dialog (shown once), revoke, links to `/api/v1/docs` and `/mcp` | Dialog per action |

Kasir sees only `Printer & Struk` (device part); every other route returns the 403 page with
`Menu ini hanya untuk pemilik gerai`.

### 2.4 Rules

1. One form per page; never more than ~6 fields per `Card`; labels above inputs; helper text only where it
   prevents a mistake.
2. Never mix instant toggles and Save in one `Card` (Pajamas/Shopify rule in `admin-product-ux`).
3. Save bar appears only when the form is dirty; closing or reloading a dirty page triggers the browser's own leave prompt (`beforeunload`); there is no in-app `Buang perubahan?` dialog.
   Opening another page inside the app keeps the unsaved edits in memory (per gerai and form, never the typed NPWP) and
   the save bar is back on return; `Simpan`, `Batal` or a reload clears them. A save answers with a toast at the top, and
   a rejected one scrolls to the first wrong field.
4. Danger actions (revoke key, remove member, disconnect Mengantar) sit in a separate `Zona berbahaya` card at the
   bottom with a confirm dialog that names the object.
5. Status hints in the menu (⚠) only for something that blocks operation (webhook inactive, printer missing,
   Data Usaha required for an invoice the owner requested) — not for optional fields.
6. Settings menu items are links (`<a>` with `aria-current="page"`), so browser back and deep links work.

### 2.5 shadcn mapping

Settings rail (DEC-240): a white `Card` (`p-2`) with group labels and `Link` rows (icon tile + title + subtitle),
inside a sticky, viewport-bounded, independently scrolling `aside` (DEC-242), with no summary card (DEC-243); phone
directory: `Card` rows with the same icon tile, subtitle and a trailing chevron; switches: `ToggleRow`; copyable
values: `CopyField`; forms: `Card` + `FieldGroup` + `Field` + `Input` / `Select` / `RadioGroup` / `Switch`;
save bar: sticky footer `div` with `Button` outline `Batal` + `Button` `Simpan`; confirmations: `AlertDialog`.
