# 07 — App Shell, Navigation Placement & Page Inventory (`geraiexpress-cfv2`)

- **Related:** `DEC-212`, `DEC-213`, `DEC-218`, `docs/spec/06-DOMAINS-MENUS-AND-ROUTES.md` (routes),
  `design/admin-contract.json` (size contract **desk**, DEC-239), `docs/visual/01` (tokens)
- **Purpose:** one place that says *where* every navigation element sits, *what* every page contains, and *who*
  sees it. Wireframes in `02`, `05`, `06` show page bodies; this file owns the frame around them.
- All visible strings are normative Indonesian. Sizes follow the desk contract (DEC-239, AdsBookCMS / TokoPhi /
  dashboard-01): desktop body, inputs, buttons, sidebar links and table cells 14 px; labels, captions, uppercase table
  heads and badges 12 px (the floor); page titles and KPI figures 24 px; controls 36 px; header 64 px; on phones inputs
  16 px and every touch target ≥ 44 px (`h-11 md:h-9`). `Ukuran Teks` 100/112/125 % in the account menu.

---

## 1. App Shell — `app.geraiexpress.com`

### 1.1 Desktop ≥ 1024 px (counter PC, laptop 1366)

```text
┌────────────────────┬──────────────────────────────────────────────────────────────────────────────┐
│ [B] Berkah Jaya    │ [≡] Beranda    [Q Cari menu, INV, resi…  Ctrl K]          [●] [B3] (BA)Ani▾│ ← topbar 56 px inside the panel, 3-column grid (DEC-243, DEC-277)
│ berkahjaya.gerai…  │                                                                              │
│ [⌗ Pindai QR     ] │ ← quick action (owner 2026-12-09: no `+ Buat Kiriman` here)                                    │
├────────────────────┼──────────────────────────────────────────────────────────────────────────────┤
│ UTAMA              │  white panel on the #FAFAFA canvas (DEC-277) · max width 1440 · padding 24–32│
│ ▌Beranda         │  Beranda (h1 24 px)                              [Periode ▾]               │
│  Buat Kiriman ▸ │  [KPI][KPI][KPI][KPI][KPI][KPI]  ← white rounded-xl tiles, 24 px figures     │
│  Cek Ongkir&Resi ▸ │  [Grafik pengiriman ············] [Perlu tindakan ···]                       │
│ OPERASIONAL        │  [Riwayat pengiriman ···········] [Performa ekspedisi]                       │
│  Kiriman    22   ▸ │                                                                              │
│  Kontak          ▸ │                                                                              │
│ ADMINISTRASI       │                                                                              │
│  Keuangan        ▸ │   (hidden for Kasir, also blocked by the API)                                │
│  Pengaturan     ⚠  │                                                                              │
│ ────────────────── │ ← sidebar foot: counter status, not navigation (no shift row, DEC-241)       │
│ STATUS LOKET       │                                                                              │
│ Label ● 10×15      │                                                                              │
│ Mengantar ● Aktif  │                                                                              │
└────────────────────┴──────────────────────────────────────────────────────────────────────────────┘
```

**Placement rules**

| Zone | Contains | Never contains |
|---|---|---|
| Sidebar header | Outlet logo + name (1:1 upload from `Profil Gerai`, or an initial tile) and the mini-site host as plain text. No outlet switcher is built (PR-24); the mini-site opens from `Halaman Publik Gerai` in the account menu | Promo, upgrade banners |
| Sidebar nav | 7 menus in three groups (DEC-241): **Utama** `Beranda` · `Buat Kiriman` ▸ `Kiriman Satuan` · `Paket Massal` · `Cek Ongkir & Resi` ▸ `Cek Ongkir` · `Cek Resi`; **Operasional** `Kiriman` ▸ `Daftar Kiriman` · `Pickup & Surat Jalan` · `Cetak Resi Massal` · `Riwayat Massal` · `Meja Retur` · `Kendala & Klaim`, `Kontak` ▸ `Data Pengirim` · `Data Penerima`; **Administrasi** `Keuangan` ▸ `Ringkasan & Saldo` · `Mutasi Mengantar` · `Laba per Kiriman` · `Aktivitas Anggota` · `Cadangan Retur` · `Selisih` (owner), `Pengaturan` (one entry; its 10 pages have their own rail). Collapsible tree (shadcn `sidebar-07`) that opens when its section is active; tab-backed children (`/kiriman?tab=retur`) are active only on their tab. Badge counts only on `Kiriman`; `⚠` on `Pengaturan` only while a configured webhook is rejected or paused (the webhook itself is optional) | Third-level links, settings pages, external links, `Shift Loket` (deferred, TASK-704) |
| Sidebar footer | `Status loket`: label format + Mengantar connection (owner: `Terhubung` / `Belum terhubung`; `Webhook perlu dicek` only for a rejected or paused webhook) | Logout (lives in the account menu), shift state (deferred, DEC-241) |
| Header (DEC-243) | ≥ 1024 px a 3-column grid `minmax(max-content,1fr) · minmax(0,340px) · max-content`: **left** sidebar trigger + divider + breadcrumb (navigation only; separators are sibling `<li>`s, the current crumb is `aria-current="page"` text; parent crumbs show from 1536 px only); **centre** the `⌘K`/`Ctrl K` search bar, at the same x on every page while the page name fits, and giving way to it when space is short (in a header narrower than 44rem, as at 1024 px with enlarged text, it is the icon button of the tablet header); **right** notifications, divider, account chip (avatar only below 1280 px); the mini-site pill was removed under DEC-244 (the mini-site opens from `Halaman Publik Gerai` in the account menu) — the right track never runs into the search (GPT-6.1 Sol R1). Below 1024 px: flex row, search becomes an icon button; phones (< 768 px, DEC-260) keep four items — menu, title, search, avatar; scanning is on `/kasir` and in the sidebar quick actions, notifications and the owner's operational status are account-menu rows and the avatar carries a dot when either needs attention | Menu duplication, a second QR icon on desktop |
| Frame (DEC-368) | ≥ 768 px sidebar, header and frame stand still; only the page body scrolls (`[data-shell-scroll]`). Table heads that fit, the Beranda title row, the Kasir summary, the settings rail and commit bars stay in view | Sticky list toolbars (they covered the focused row) |
| Page body | Title row → in-page tabs → filters/toolbar → content → sticky action bar when the page has a commit action | A second navigation sidebar |

Account menu (`Ani ▾`, DEC-244): header (name, email, `Pemilik · <gerai>` / `Kasir · <gerai>`) · `Halaman Publik Gerai` (the
gerai's mini-site host, new tab; Super Admin: none since DEC-246) · `Akun Saya` (console: `Profil Saya`) · `Ukuran Teks: Normal (100%) / Besar (112%) / Sangat Besar (125%)`
(same three steps as `docs/visual/01`) · `Panduan` and, on phones, `Chat WhatsApp` (first rows, DEC-402) · `Keluar`. Text size scales the root rem (never
`zoom`, never locks browser zoom).

Help (DEC-402): `Panduan` with a book beside the bell from 768 px, word always visible, opens `Panduan Halaman Ini` (the
public guide of the open page, `lib/guide-for.ts`), `Semua Panduan` (`/panduan`), `Chat WhatsApp` (gerai name and slug filled
in, else email) and `Tiket Kendala Paket`. Phones have `Panduan` and the chat as the first rows of the account menu.

### 1.2 Tablet 768–1023 px

Sidebar becomes the 56 px icon rail: icons only, label shown as a tooltip on hover and keyboard focus (as in §1.1). Header keeps search as an icon button
that opens a full-width search sheet.

**Owner 2026-12-09:** the sidebar has no `+ Buat Kiriman` button. The `Buat Kiriman` menu opens Kiriman Satuan (its
default) and lists Paket Massal; the quick action above the menu is `Pindai QR` only. Phones keep the centre `＋`.
Where the page inventory below names `+ Buat Kiriman` as a page's primary action, that is the menu on desktop and
the centre `＋` on phones.

### 1.3 Phone < 768 px (Android 360–412)

```text
┌──────────────────────────────────────┐
│ ☰  Kiriman              [🔍]   (BS)  │ ← header 64 px: menu, title, search, avatar (DEC-260)
├──────────────────────────────────────┤
│                                      │
│  PAGE BODY (single column, 16 px)    │
│  tabs scroll horizontally            │
│                                      │
├──────────────────────────────────────┤
│ Beranda CekOng [ + ]  Kiriman  ☰ Menu│ ← bottom bar 64 px: 5 icon+label items, labels 12 px
└──────────────────────────────────────┘
```

- Bottom bar: `Beranda` (Beranda) · `Cek Ongkir` (`/kasir/cek-cepat`) · center **`＋`** (= `+ Buat Kiriman`, 48 px) · `Kiriman` · `Menu` (three-line icon; owner 2026-12-09, was `Lainnya`); labels 12 px.
  The center `＋` follows the header rule: filled only on `Beranda`, `/kasir`, `/kiriman`; outline elsewhere.
  Commit flows (`/kasir`, `/kasir/multi`, `/kasir/shift` (deferred, direct URL only), `/kiriman/:slug`, `/kiriman/pickup/:batch`,
  `/kiriman/retur/:awb`) replace the bottom bar with their sticky commit bar. Page bodies never repeat a
  `+ Buat Kiriman` button.
- `Menu` (and the header `☰`) opens the sidebar as a Sheet with the same tree as desktop: `Buat Kiriman`
  ▸ `Kiriman Satuan` / `Paket Massal`, `Cek Ongkir & Resi` ▸ `Cek Ongkir` / `Cek Resi`, `Kiriman` and its 6
  workstations, `Kontak` ▸ `Data Pengirim` / `Data Penerima`, `Keuangan` and its 6 views (owner only), `Pengaturan`,
  and the account menu (`Keluar`).
- On `/kiriman/:slug` the bottom bar is replaced by the sticky **checkout bar** (`Total Rp 27.000` + `Tandai Lunas & Cetak`).

---

## 2. Super Admin Shell — `owner.geraiexpress.com`

Same frame, different content:

- Sidebar header: `GeraiExpress` with the line `Konsol Platform · <environment>`.
- Sidebar nav (DEC-241, each sub-tree mirrors the page tabs on `?tab=`): **Platform** `Ringkasan` · `Gerai`
  (badge = pending applications) ▸ `Direktori Gerai` · `Perlu Ditinjau` (`?tab=pengajuan`) · `Domain Mitra`; **Tata Kelola**
  `Diskon Ongkir` ▸ `Diskon per Gerai` · `Permintaan` · `Aturan Diskon`, `Pengawasan` ▸
  `Kiriman & Sinkronisasi` · `Radar Risiko COD`; **Sistem** `Sistem & Audit` ▸ `Kesehatan & Relay` · `Integrasi Mengantar` · `Log Audit` ·
  `Akses Admin` · `Profil Perusahaan`.
- Header: `⌘K` palette that searches console menus only (cross-tenant INV / AWB search lives in `Pengawasan`); right side: environment badge (≥ 1280 px), `TOTP aktif` badge without a countdown (≥ 1536 px), platform status icon,
  account menu. **No `+ Buat Kiriman`** — Super Admin never creates shipments (`DEC-209`).
- A sensitive action with a stale TOTP goes to `/totp?mode=required`, with the page in the history entry (`state.kembali`, `state.stepUp`); on return a reason dialog or a gerai discount edit opens again with what was typed and says it has not run (never auto-submitted), other forms show a `belum tersimpan` toast; there is no persistent banner (`Konfirmasi ulang TOTP untuk melanjutkan` is only the API error message).
- Signing in returns to the page that asked for it (DEC-408): the path travels in the history entry (`state.kembali`), is read only through `safeReturnPath`, and survives password, emailed code and TOTP. An ended session shows its message with `Masuk`, without `Coba lagi`.
- Search words, filters and page numbers of a list stand in the address (`q`, `page`; Meja Retur `page`, `jalan`, `selesai`; console `q`, `halaman`, `saring`), so Back and reload show the same list.
- When a reload fails, Ringkasan, Detail Gerai, Detail Pengajuan, Tarif, Akun and the Sistem tabs Integrasi, Admin and Profil keep the data they have, under one line with the reason and `Coba lagi`.
- Phone: monitoring layout; `Pengajuan` decisions (DEC-244) and discount edits (DEC-290) work on every viewport with the same TOTP, reason and band checks.

---

## 3. Page Inventory

Legend — **Role:** O = Gerai Admin (owner), K = Kasir, S = Super Admin, P = public.
**Primary** = the one primary action on that page. States: every list page defines *first-run empty*,
*filtered empty* (shows active filters + `Hapus filter`), *loading skeleton*, *error with retry*.

### 3.1 Auth & onboarding (`app.`)

DEC-326 and DEC-327 (layout; keep the frame of DEC-250, the two linked pages of DEC-282 and the split of DEC-304). One `h-dvh`
viewport, no `<footer>`, no page scroll; only the form column scrolls, and only when the viewport is too short. The column
hangs from a fixed top offset and is never centred: mark and title keep their place between pages, steps and errors.

- **The picture is the gerai, and the form drives it (DEC-327, `auth-art.tsx`).** It moves only in answer to the person at
  the form, once per change, never in a loop and not at all under reduced motion; it is decoration for assistive
  technology and never the only place a fact is shown.
- **Masuk** (`/masuk`, `/masuk/kode`, `/lupa-sandi`, `/atur-sandi`, `/undangan`, `/daftar/status`): from 960px the form is on
  the **right**. On the left the counter: its shutter rises with the email and the password until the owner is in view,
  the plate turns to `BUKA` while signing in, and a refused try lets it down again. Sky and greeting follow the clock of
  the device. Phones at least 730px high get the same counter as a strip. `Lupa kata sandi?` sits on the label row of the
  password and comes after the input in Tab order. The first field takes the focus only with a mouse or trackpad.
- **Daftar** (`/daftar`): from 960px the form is on the **left**. On the right a sketch of the gerai is built by the
  answers: name and address paint the sign, WhatsApp the awning and front, the kelurahan hangs the pickup plate, a complete
  pickup point brings the courier van. On phones the awning is painted a third per step. The stepper names the steps,
  `Kembali` stands beside the action, and the action of `Titik Jemput` names a missing kelurahan or consent.
- The brand mark is the link to the brand site; there is no separate `Beranda` link.
- **Super Admin** (`owner.`): one quiet card on `gx-tile`, static mark, no panel.

Turnstile renders with `appearance: "interaction-only"`, `size: "flexible"`, `theme: "light"`; there is no reserved box. A
passing visitor sees a one-line status under the submit (`○ Memverifikasi koneksi aman…` → `● Koneksi aman
terverifikasi`), a challenged visitor gets the widget at full
width, 16px above the action, and the line asks to tick it. DOM order equals screen order.
Not allowed: an arrow on the brand mark, a tab switcher, provider names, testimonials, counters, card-in-card, and coloured
alert boxes for routine notices.

| Route | Role | Title | Primary | Content blocks (order) | Notes |
|---|---|---|---|---|---|
| `/masuk` | P | Masuk ke Beranda Gerai | `Masuk` | email, password (`Lihat` pill, `Lupa kata sandi?` on its label row), silent Turnstile + security status, `atau`, `Masuk dengan Kode Email`, links to Daftar and help | DEC-326, zero scroll |
| `/masuk/kode` | P | Masuk dengan Kode Email | `Kirim Kode` → `Masuk` | two inline steps on one card: email (carried from `/masuk` or `/lupa-sandi`, never in the URL) → neutral notice, `Kode masuk` (8 digits, one-time-code), `Ganti email`, `Kirim ulang` after 30 s; `Masuk dengan kata sandi` under the form | spec 05 §2; the page never says whether the address has an account; zero scroll |
| `/daftar` (`/daftar-akun` redirects) | P → O | Identitas gerai · Titik jemput kurir · Akun pemilik | `Lanjut ke Titik Jemput →` → `Lanjut ke Akun →` → `Kirim Kode` → `Verifikasi & Daftarkan` | stepper `Langkah n / 3`. **1** nama gerai with the live address pill (free or taken, `Ubah` opens the editor), WhatsApp gerai, email akun Mengantar. **2** Kecamatan, then Kelurahan with kode pos, street, `Nama kontak jemput` \| `HP kontak jemput`, Mengantar consent naming email and phone. **3** email (filled, `Ganti`), name, password, then the 6-digit code | TASK-739, DEC-326; zero scroll at 1440×900, 1366×768, 390×844; a signed-in applicant has two steps and `Daftarkan Gerai` |
| `/daftar/status` | O | Status Pendaftaran | — | timeline `Data gerai dikirim → Gerai aktif → Akun Mengantar terhubung` (DEC-264: active as soon as the form is sent; `Masuk ke Beranda`), review line only for a queued application | Shown until approved |
| `/undangan#<token>` | P | Gabung sebagai Kasir | `Buat Akun` | outlet name, inviter, password form | 7-day single-use |
| `/lupa-sandi`, `/atur-sandi#<token>` | P | Atur Ulang Kata Sandi | `Kirim Tautan` / `Simpan` | sent notice with the address and `Kirim Ulang atau Ganti Email`; `Masuk dengan Kode Email` as the way in without a new password; field errors under their field | a used or expired link offers only `Minta Tautan Baru`; after `Simpan` every session is ended |

### 3.2 Gerai workspace

| Route | Role | Title / breadcrumb | Primary | Content blocks (order) | Owner vs Kasir |
|---|---|---|---|---|---|
| `/` | O | Beranda | `+ Buat Kiriman` | period filter (WIB presets + calendar range, default `7 hari terakhir`, DEC-221, visual 08 §1) → 4 KPI (kiriman, tercatat dibayar, belum dibayar, saldo Mengantar aman) → `Grafik pengiriman`, `Posisi paket`, `Jam ramai`, `Performa ekspedisi`, `Tujuan teratas`, `Pengirim teratas`, `Sumber order`, `Riwayat pengiriman` (DEC-407, visual 11 §3) | — |
| `/` | K | Tugas Loket Hari Ini | `+ Buat Kiriman` | 3 tiles (kiriman hari ini, belum dibayar, siap dijemput; no shift tile, DEC-241) → `Siap Pickup` per courier → `Meja Retur` waiting → recent INV list | No money totals, no Mengantar balance |
| `/kasir` | O K | Buat Kiriman › Kiriman Satuan | `Tandai Lunas & Cetak · Rp X` (or `Simpan & Cetak`) | 60/40 counter POS (DEC-237): scan QR / buka INV → left: `1. Tujuan & berat` (mode, area, weight, dims, COD goods + fee mode, `Nilai barang`, `Barang berbahaya (DG)`, packing, counter fee) → `2. Pilih ekspedisi` (cards, medals, courier-rule hints) → `3. Pengirim, label & penerima` (pickers + `+ … baru` Sheets, provenance cards, WA state, area check, COD badge + Mengantar score, preset, `Isi paket`, `Jumlah barang`, `Instruksi kurir / patokan`, prohibited-goods check); right (sticky): `Ringkasan & Pembayaran`; after issue `Resi terbit` + `Cetak Label` + `Buat Kiriman` | Margin, `Modal Mengantar`, `Estimasi laba` owner only (server-projected) |
| `/kiriman/:slug` | O K | Kiriman › INV 8K4M2P7 | `Tandai Lunas & Cetak` (or `Simpan & Cetak` when `Bayar nanti`) | left 60 %: tujuan & berat → ekspedisi → pengirim & masking → penerima & isi; right 40 %: locked summary → pembayaran → cetak | Kasir sees customer price only |
| `/kiriman/:slug` (issued) | O K | Kiriman › INV 8K4M2P7 | `Cetak Ulang` | status stepper → AWB + label preview → payment record → event timeline → actions (`Sinkronkan Status`, `Batalkan`; `Kirim Bukti via WA` opens WhatsApp with the proof text); masked INV: `Lihat Pengirim Asli` (reason + audit) | Cost/margin rows owner only |
| `/kasir/multi` | O K | Buat Kiriman › Paket Massal | `Buat n Kiriman` then `Tandai Lunas`, then `Cetak 50 Label Baru` | sender picker → `Tambah Baris` or `Unggah Excel/CSV` (+ `Unduh Template`) → tabs `Siap (n) · Perlu Diperbaiki (n)` with inline edit → batch totals → dispatch progress → print queue (spec 03 §1.3) | Kasir sees customer price only; max 200 rows |
| `/kasir/cek-resi` | O K | Cek Ongkir & Resi › Cek Resi | — | one search (INV / AWB / HP) → timeline per koli; foreign AWB → courier link (spec 03 §1.4) | read-only |
| `/kasir/cek-cepat` | O K | Cek Ongkir & Resi › Cek Ongkir | Row `Buat Kiriman` (opens `/kasir` prefilled, same service selected) | destination + kind + weight + goods value (options folded) → courier price list with the counter price (DEC-272) | Creates no draft until the primary is pressed; recipient COD risk is checked in `Kiriman Satuan` |
| `/kasir/shift` | O K | Shift Loket (**deferred, DEC-241**: no menu/command/status; direct URL only until TASK-704) | `Buka Shift` / `Tutup Shift` | opening cash → live totals (Tunai/QRIS/Transfer) → closing count → variance | Kasir: own shift; owner: all shifts |
| `/kiriman` | O K | Kiriman › Daftar Kiriman | `+ Buat Kiriman` | tabs `Semua · Belum Dibayar · Draf QR · Menunggu Saldo` (DEC-241; `?tab=pickup`, `?tab=retur` and `?tab=kendala` render the workstations `Pickup & Surat Jalan`, `Meja Retur`, `Kendala & Klaim` with their own `h1`, reached from the sidebar) → search + period filter (visual 08 §1; `Belum Dibayar` and `Menunggu Saldo` default to `Semua waktu`, so the Beranda count equals the list) + courier filter → table; `?terbit=1` (sent by the Beranda figures `Kiriman` and `Belum dibayar`) keeps issued INVs only, reads the period as issue time and shows the removable chip `Resi terbit pada periode ini`; `Draf QR` also lists mini-site pre-bookings without an INV row (not opened and not expired, or opened less than 7 days ago) with `Berlaku sampai …` or `Sudah dibuka di loket` and `Proses di Loket` (opens `/kasir?qr=<INV>`); they are in no other tab and not in the CSV → table with `Tandai Lunas` in the `Pembayaran` column; no match names the period and offers `Cari di 180 hari terakhir` | Cost/margin columns + CSV owner only. CSV: Indonesian words for COD mode, payment and status, `Terbit (WIB)`, cost and profit only for issued INVs, period dates in the file name; past 5,000 rows the page warns `CSV akan terpotong` and the file name ends in `-terpotong` |
| `/kiriman/massal/:batch` | O K | Kiriman › Riwayat Massal › 15 Nov 10:12 | `Cetak 50 Label Baru` | batch header (sender, courier, file, status) → totals → create, pay and print panel → rows with INV, status, error → `Batalkan yang Belum Terbit` | reprints require reason |
| `/kiriman/cetak-massal` | O K | Kiriman › Cetak Resi Massal | `Cetak (n)` | filters: period (default `Semua waktu`), courier, `Status Cetak` (`Belum Cetak`/`Sudah Cetak`), at most the newest 200 with a notice when more match → checkbox table with live counter, max 50 → format picker (starts on the gerai's saved format) → merged PDF (spec 03 §3.2); filters and ticks live in the URL | reprints require reason |
| `/kiriman/pickup/:batch` | O K | Kiriman › Pickup & Surat Jalan › Surat Jalan (title `Surat Jalan J&T Express`) | `Serahkan ke Kurir` | scan box (wrong courier = red alert + sound) → scanned list → missing list → signature, or `Cetak untuk Ditandatangani` + `Foto Surat Jalan` | — |
| `/kiriman?tab=retur` (no `/kiriman/retur/:awb` route exists) | O K | Kiriman › Meja Retur | `Kirim Kode Ambil` | true sender → condition + photo → WA OTP → handover verify | — |
| `/kontak/pengirim` | O K | Kontak › Pengirim | `+ Tambah Pengirim` | search → table (nama, HP, mask brand, jumlah kiriman) | — |
| `/kontak/pengirim/:id` | O K | Kontak › Data Pengirim › Riwayat Pengirim | `Buat Kiriman` (opens `/kasir?pengirim=<id>` prefilled) + `Ubah` | profile (WA state, label brand) → shipment history, 20 per page | — |
| `/kontak/penerima` | O K | Kontak › Penerima | `+ Tambah Penerima` | search → table (nama, HP, kota, riwayat COD 🟢🟡🔴) | — |
| `/kontak/penerima/:id` | O K | Kontak › Data Penerima › Riwayat Penerima | `Buat Kiriman` (opens `/kasir?penerima=<id>` prefilled) + `Ubah` | profile with COD risk chip → shipment history, 20 per page | — |
| `/keuangan` | O | Keuangan | `Sinkronkan Sekarang` | refresh-failed line (the last data stays, with its time and `Coba lagi`) → sync-failed alert (only after a failed sync) → 4 balance cards → `Menunggu Saldo` alert, asking for a top-up only when the balance is short or unknown (phone: cards and this alert on `Ringkasan` only) → tabs `Ringkasan & Saldo · Mutasi Mengantar · Laba per Kiriman · Aktivitas Anggota · Cadangan Retur · Selisih` (= sidebar sub-tree; `Kas Loket & Shift` deferred, DEC-241); the first four tabs carry the period filter (visual 08 §1.6) | Route and API return 403 for Kasir |
| `/pengaturan` | O (K: printer only) | Pengaturan | — | ≥ 1024 px opens the first section (`/pengaturan/profil`, Kasir `/pengaturan/printer`, replace); phones get a grouped directory of icon + title + subtitle rows (DEC-240); per `docs/visual/08` §2; item routes `/pengaturan/<item>` listed in visual 08 §2.3 | Kasir sees only `Printer & Struk` (device part, saved locally) |
| `/kasir/layar-pelanggan` | paired device (no sign-in; `#gerai=&kode=` from the `/kasir` `Layar Pelanggan` dialog) | Layar Pelanggan | — | chromeless `#F6F7F9` canvas + white `rounded-2xl` stage: outlet logo + name → `Menunggu paket` (idle) · `Rincian pembayaran` (courier, berat ditagih, kecamatan/kota, customer lines → `Total Bayar` 40 px bold `tabular-nums` → outlet QRIS card when the method is QRIS) · `Terima kasih` (`Lunas`, INV, AWB, tunai/kembalian, `QR Lacak Paket`; back to idle after 20 s) · `Layar belum terhubung` | PR-22, TASK-701, spec 03 §5; mounted outside the workspace shell; no navigation, no cost/margin/balance, no phone or street |
| `/pengaturan/<item>` | O (K: `printer`) | Pengaturan › <item> | `Simpan` in sticky save bar, only when dirty | TokoPhi rail (DEC-240): framed `Card` rail (group labels, icon tile + title + one-line subtitle, amber dot on `Mengantar` only while the webhook is `secret_mismatch` or `paused` — statuses otherwise arrive by hourly polling with no setup) beside a flush-left `max-w-4xl` column of `SectionCard`s with 2-col form grids; phones: `← Semua Pengaturan` back link | 403 for Kasir except `printer` |
| `/akun` | O K | Akun Saya | `Simpan` | profile (name, phone) → `Ganti Kata Sandi` → `Ganti Email` (OTP to new email, spec 12) → active sessions with `Keluarkan` per device and `Keluarkan Semua Perangkat Lain` → text-size preference | opened from the account menu, not the sidebar |
| `/status` | O | Status Operasional (DEC-244) | `Periksa Ulang` (live: finance sync + domain refresh, 6/min) | verdict banner (emerald/amber/rose: healthy / setup / problem) → `Perlu Ditangani` (degraded signals with direct actions) → `Kesiapan Loket` checklist (`n/4 siap`; the optional webhook is a signal card, not a step) → `Semua Sinyal Sistem` 2-col cards (penerbitan resi, webhook, sinkron saldo, halaman publik & domain). Topbar icon beside the bell (owner only; cached 5 min, no polling) and `Lihat status` in the sidebar status | Kasir: no icon, route 403, API 403 |
| `/bantuan` | O K | Bantuan | `Hubungi Bantuan` (WhatsApp, else support email) | who to ask: parcel problems go to `Tiket`, app or account problems to platform support; `Status Layanan` and `Pembaruan`; `Buka Panduan` opens `geraiexpress.com/panduan`, the only place with guides (DEC-402); a quiet link to the deferred `Shift Loket` | opened from the search and the Mengantar account step |
| `/notifikasi` | O K | Notifikasi | `Tandai Semua Dibaca` | one card, grouped by day; each item deep-links | — |
| `*` 403 / 404 / offline | O K | — | `Kembali ke Beranda` | plain explanation + who can grant access (403) | Offline: POS queues nothing silently; shows `Koneksi terputus` banner |

### 3.3 Super Admin (`owner.`)

| Route | Title | Primary | Content blocks (order) |
|---|---|---|---|
| `/` | Ringkasan | — | 4 KPI (gerai aktif, kiriman hari ini, pengajuan, sync/relay health) → alerts list (alerts that still fire first, marked `Masih terjadi`, then degraded platform signals, a missing alert receiver and counted work; finished alerts and drills last and muted; `Lihat semua peringatan` opens `/sistem#peringatan`; health tile and `Semua aman` use the topbar verdict; with signals nothing is known about it reads `Tidak ada gangguan`) → volume trend with `{a} gerai mengirim minggu ini · {b} sepi · {c} belum mulai`, each linked to its directory filter. The demo gerai is in no figure |
| `/gerai` | Gerai | `Muat Ulang` | 4-tile summary (perlu ditinjau, gerai aktif, pendaftaran Mengantar tertunda, dibekukan) → tabs `Direktori Gerai` (default) `· Perlu Ditinjau · Domain Mitra`; `Perlu Ditinjau` filters `Perlu ditinjau · Ditolak · Semua` (`keputusan=`) with decision, date and reason, an approved row opens its gerai; directory filters `status=` (`lib/directory.ts`; a chip shows when it lists something or is active), `sort=volume`, columns `Paket 7 hari` and `Terakhir kirim`, verification line under the Mengantar badge, `Demo` and `Baru` badges (DEC-244: domains table with per-row `Periksa Ulang` + `Periksa Semua Domain`) |
| `/gerai/pengajuan/:id` | Gerai › Pengajuan › Berkah Jaya | `Setujui & Buka Akun Seller Mengantar` | applicant data → pickup map → relay status → slug readiness → reject with reason |
| `/gerai/:slug` | Gerai › Berkah Jaya | — (read-only data) | health, RTS % (last 30 days, `12,5% (3 dari 24 selesai)` or `—`), Mengantar connection/webhook state, `Order ditolak Mengantar` (only when there are any in the last 14 days), `Kesiapan kirim` (states only; the return address is one audited read after load), 7-day volume, ticket counts with sync state, `Pemilik gerai` (name, email, number only after `Tampilkan Kontak`, TOTP + audit; `Salin`, `Buka WhatsApp` without a text), `Riwayat perubahan` (Log Audit of this gerai); controls (TOTP + reason): masking toggle, `Kuota masking harian`, freeze, `Ambil Ulang API Key` (reads the seller key back, no regeneration; also reconnects a gerai `Dibatasi Mengantar` once lifted), `Tarik dari Mengantar` |
| `/gerai/:slug/dashboard` | Gerai › Dashboard Gerai | — (read-only data) | the figures of the gerai's own Beranda with its period filter: `Perlu dikerjakan`, `Ringkasan periode`, chart, courier performance, newest shipments, order sources; badge `Hanya lihat`; no link into the gerai's lists, no action, no customer name (DEC-382) |
| `/tarif` | Diskon Ongkir | `Simpan Perubahan` (TOTP + reason) | tabs `Diskon per Gerai · Permintaan · Aturan Diskon`; per-gerai editor at `/tarif/:tenantId` with `Tarik dari Mengantar` (TOTP + reason); assigned vs observed bps editor with the cause of each difference (spec 02 §2.1); `Permintaan` = 4 tiles by cause (`sebab=`) → `Siapkan Permintaan` inline panel (`Salin`, `Tandai Sudah Dikirim`, `Kirim lagi`) → collapsed groups `Per gerai` or `Per layanan` (`tampil=layanan`); `Aturan Diskon` = one row per courier (`Diskon Mengantar`, `Margin GeraiExpress`, `Diskon Gerai`, band state) with `Ubah` and `Batas`, then the regular-seller comparison and `Batas Umum & Waktu Penerapan` |
| `/pengawasan` | Pengawasan | — | tabs `Kiriman & Sinkronisasi · Tombol Bermasalah · Radar Risiko COD`; `Tombol Bermasalah` (DEC-411): failed buttons and pages of the gerai workspace with cause, gerai, count and last time, filters `Rusak`, `Layanan`, `Ditolak` and a period (today, 7, 30 days) in the address; DEC-244: `Antrean Sinkronisasi` 4-tile grid (`/pengawasan/antrean`) with `Muat Ulang` and `Sync Keuangan Semua Gerai`, then the queue per gerai (status, count, oldest; no PII), `Kondisi per Gerai` (read only on `Periksa Kondisi Gerai`; filters `Perlu dicek · Keuangan tertinggal · Tiket perlu dibalas · Klaim mendekati batas`; a gerai without an answer is `Belum terbaca` and always in `Perlu dicek`), search hits in a table linking to the gerai; cross-tenant search is read-only |
| `/akun` | Profil & Keamanan Akun (DEC-246; account menu `Akun Saya`, ⌘K) | per card | `max-w-4xl` cards: `Profil Saya` (Nama, Nomor HP) → `Ubah Kata Sandi` (current + new + confirm; other devices signed out) → `Verifikasi 2 Langkah & Cadangan Darurat` (authenticator `Aktif` + `Ganti Perangkat Autentikator` dialog: password → QR → code; recovery codes `N dari 8 kode tersisa` or amber `Belum dibuat`, `Buat 8 Kode Pemulihan Baru` dialog: password → 8 codes in a 2-column mono box + `Salin Semua` + `Unduh .txt`) → `Ubah Alamat Email` (password → 6-digit code) → `Sesi Perangkat Aktif` (`Keluarkan`, `Keluarkan Semua Perangkat Lain`). `TOTP_RECENT_REQUIRED` → `/totp?mode=required&kembali=/akun` |
| `/totp` | Kode TOTP / Aktifkan TOTP | `Verifikasi` | DEC-246: `mode=required` adds `Tidak bisa akses autentikator? Gunakan kode pemulihan cadangan` → `XXXX-XXXX` field + `Sekaligus daftarkan perangkat autentikator (TOTP) baru` (then the new QR + code in place); `mode=enrol` shows `Simpan 8 Kode Pemulihan Cadangan Anda` (`Salin Semua`, `Unduh .txt`, `Saya Sudah Menyimpan, Lanjut ke Konsol`) after the first confirmation |
| `/sistem` | Sistem & Audit | `Periksa Ulang Semua Sinyal` (DEC-244); `Simpan` on `Profil Perusahaan` (TOTP + reason) | tabs `Kesehatan & Relay · Integrasi Mengantar · Log Audit · Akses Admin · Profil Perusahaan`; health = verdict banner (amber when there is only work for today, neutral while a signal has no data) + 9 signal cards (Partner API & relay, antrean kiriman, diskon di Mengantar (amber `Perlu ditindaklanjuti`, never a fault), onboarding & pemulihan, email 7 hari, kuota domain, cadangan harian gerai, cadangan media & ekspor, kanal peringatan) feeding the topbar status icon → `Peringatan 7 hari` (`#peringatan`, `Kirim Uji Peringatan`) → `API Publik Mengantar, 1 jam terakhir` (`#api-mengantar`; no percentage under 20 calls) → `Email 7 hari` (`#email`, `Cek email seseorang`, `Buka blokir alamat ini`); Integrasi shows whether the Partner webhook secret is set; audit (50 per page, `Muat yang lebih lama`; action, gerai and period in the URL, `Pilih tanggal` unfolds the shared Calendar in place, `Lihat rincian` opens old and new values under the row) and admins (`Tambah Admin`, `Reset TOTP`, radar permission, `Cabut akses`) as tables with `Muat Ulang`; `Tanggal akta` in the profile is the shared Calendar unfolded in place, with month and year choice |

### 3.4 Public (`geraiexpress.com`, `<slug>.geraimitra.com`)

Public pages follow `docs/visual/03` and the public size floor (body ≥ 17 px, nothing under 14 px).
Routes: the ten `geraiexpress.com` pages listed in spec 06 §5.2;
mini-site `/ · /kirim · /kirim/:slug · /lacak?q= · /lacak/:slug` (302 to `/lacak?q=`); no `/inv/:slug` page. `geraiexpress.com` footer renders only the filled
public fields of `platform_legal_profile` (never NPWP); mini-site footers show the outlet identity plus
`Didukung jaringan resmi GeraiExpress` and a link to `https://geraiexpress.com/privasi` (`DEC-218`, spec 01 §2.1b).

---

## 4. shadcn Component Map (desk contract DEC-239, primitives edited once)

| Frame element | shadcn component | Desk edits (in the owned file, never per call) |
|---|---|---|
| Sidebar | `Sidebar`, `SidebarGroupLabel`, `SidebarMenu`, `SidebarMenuButton`, `SidebarMenuSub` | button `h-11 md:h-9 text-base md:text-sm`, active accent bar; group label 12 px uppercase; sub-items `md:h-8` with dots; rail `size-10!`; `SIDEBAR_WIDTH_ICON 3.5rem` |
| Header search | `⌘K` pill → command list in `Dialog` (`Ctrl/⌘+K`) | pill `h-9 bg-slate-100/80`; input `h-14 text-base`; rows `min-h-11` with a coloured tile; `Terakhir dibuka` first, shipments after the menus from 3 characters (DEC-368, Gerai only) |
| Account menu (top right) | `DropdownMenu` | chip `h-9` avatar + name/role; items `text-base md:text-sm` |
| In-page tabs | `Tabs` | list `bg-slate-100/90 p-1`, trigger `h-11 md:h-8 text-sm`, active white + 1 px shadow |
| Tables | `Table` + the in-repo `PageNav` (20 rows per page; no TanStack Table dependency) | head `h-10 text-xs uppercase tracking-wider bg-slate-50/90`, cell `h-12 px-3 text-sm`, `tabular-nums` for money/weights |
| Forms | `Field`, `Input`, `Select`, `Textarea`, `ToggleGroup` (gram/kg) | `h-11 md:h-9 text-base md:text-sm`, white fill, labels 14 px, help 12 px |
| Status | `Badge` | `text-xs` pill, dot + text (never colour alone) |
| Mobile drawer / sheets | `Sheet`, `Drawer` | title `text-base` |
| Toasts | `Sonner` | `text-sm` |

Acceptance: `dotuiux check <url> --surface admin` and
`admin-geometry.mjs <url> --contract design/admin-contract.json --viewports 390,1366,1536` exit 0 on every route
above that renders, in a seeded state.
