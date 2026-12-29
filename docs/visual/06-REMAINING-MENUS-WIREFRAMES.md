# 06 — Remaining Menu Wireframes: Shipments Hub, Contacts, Mengantar Finance Sync & Settings

This document completes visual wireframes for every remaining menu in the compact **6-menu Gerai** and **5-menu Super Admin** navigation (`docs/spec/06-DOMAINS-MENUS-AND-ROUTES.md`).

---

## 1. Unified `Kiriman` Hub — `app.geraiexpress.com/kiriman`

All post-checkout parcel workflows live as clean tabs inside one `Kiriman` menu so staff never hunt across separate sidebar pages:

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ KIRIMAN                                                             [+ Paket Massal] [⬇ Ekspor CSV]│
│ Tabs: [● Semua (412)] [Belum Dibayar (1)] [Draf QR (5)] [Menunggu Saldo (1)] [Pickup (18)] [Massal]│
│       [Kendala & Klaim (3)] [↩️ Meja Retur (2)]                                                    │
├────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Cari INV / AWB / Nama / HP: [ 8k4m2p7 atau JX88... ] Kurir: [Semua ▾]  Cetak: [Semua / Blm Cetak ▾]│
├──────────┬────────────────────┬───────────────────────┬───────────────┬───────────────┬────────────┤
│ INV ID   │ Kurir & AWB        │ Pengirim → Penerima   │ Tagihan / COD │ Status & Sync │ Aksi Cepat │
├──────────┼────────────────────┼───────────────────────┼───────────────┼───────────────┼────────────┤
│ #8K4M2P7 │ J&T EZ             │ Toko Hijab Nisa 🎭    │ Non-COD       │ Siap Pickup   │ [🖨️ Cetak] │
│ 14:22    │ JX8829104412 [✓1x] │ → Rina K. (Bandung)   │ Rp 27.000     │ Sync MGT ✓    │ [💬 WA]    │
│ #5N7R3V4 │ J&T EZ             │ Bpk Hendra            │ Non-COD       │ Menunggu Saldo│ [💳 Bayar] │
│ 13:50    │ (AWB tertunda)     │ → Adi (Semarang)      │ Rp 19.000     │ Unpaid Batch  │ [Detail]   │
│ #9P3N7W2 │ SiCepat REG        │ Kopi Gunung           │ COD Barang    │ Dalam Kirim   │ [Detail]   │
│ 13:05    │ 004918273612 [✓1x] │ → Dimas (Surabaya)    │ Rp 185.000    │               │ [💬 WA]    │
└──────────┴────────────────────┴───────────────────────┴───────────────┴───────────────┴────────────┘
```

### Key Sub-Tabs Inside `Kiriman`:
- **Tab `Pickup & Manifest`:** groups the 18 ready parcels by courier (`J&T: 11`, `SiCepat: 5`, `JNE: 2` + `🚐 Mobil` hint, the next booked slot, missed and drop-off parcels apart), opens barcode scan-into-sack mode (loud red alert on wrong courier), captures courier finger signature or `Foto Surat Jalan` of the signed print, or records `Diantar Sendiri ke Agen` (not for Anteraja).
- **Tab `Kendala & Klaim`:** filters `Tidak Bergerak (48 jam–4 hari | 5–14 hari | 15–30 hari | >30 hari)`, `Gagal Antar`, `Selisih Berat / Cordest` (the Mengantar `penyesuaian` amount per INV; the appeal deadline chip and `Ajukan Banding`, which unfolds the Live Chat text in the row, spec 04 §3.3; no counter scale photo is captured), `Bisa Klaim` with live filing countdowns, and `Status Bertentangan` (owner: Mengantar status contradicts verified outlet custody, spec 01 §3 / spec 04 §3).
- **Tab `Meja Retur`:** scans arriving RTS AWBs, reveals `true_sender_json`, logs box condition + R2 photo, sends 1-click WhatsApp **4-digit `Kode Ambil`**, and verifies handover back to the true sender.

---

## 2. Two-Submenu `Kontak` (`Pengirim` & `Penerima` — `DEC-212`)

```text
┌─ KONTAK > PENGIRIM (`/kontak/pengirim`) ──────────────────────────────────── [+ Tambah Pengirim] ──┐
│ Filter: [● Semua (84)]  [🎭 Dropship (26)]  [Umum Biasa (58)]   Cari: [ 🔍 ... ]│
├──────────────────────────┬───────────────────────────┬──────────────────┬────────────┬─────────────┤
│ Pengirim Asli (WA Retur) │ Nama Tercetak ("Sebagai") │ Preset Default   │ Volume     │ Aksi        │
├──────────────────────────┼───────────────────────────┼──────────────────┼────────────┼─────────────┤
│ Ibu Siti Nisa            │ TOKO HIJAB NISA           │ Dropship Toko    │ 94 kiriman │ [Ubah]      │
│ WA: 08xx-xxxx-7890 ✓     │ HP Label: 08xx-xxxx-7890  │ (Tanpa Gerai)    │ Bulan ini  │             │
│ Bpk Hendra Wijaya        │ Hendra Wijaya             │ Standar Gerai    │ 29 kiriman │ [Ubah]      │
└──────────────────────────┴───────────────────────────┴──────────────────┴────────────┴─────────────┘

┌─ KONTAK > PENERIMA (`/kontak/penerima`) ──────────────────────────────────── [+ Tambah Penerima] ──┐
│ Cari Nama / No. HP / Kecamatan: [ 🔍 Rina atau 0857...                                           ] │
├──────────────────────────┬────────────────────────────────────────┬──────────────────┬─────────────┤
│ Nama & No. HP Penerima   │ Kecamatan Mengantar & Alamat Jalan     │ Riwayat COD      │ Aksi        │
├──────────────────────────┼────────────────────────────────────────┼──────────────────┼─────────────┤
│ Rina Kartika             │ Coblong, Kota Bandung 40132            │ 🟢 6 Sukses /    │ [Kirim →]   │
│ 08xx-xxxx-8821           │ Jl. Dago Asri No. 14 RT 02 RW 05       │    0 Retur (0%)  │ [Edit]      │
│ Doni Saputra             │ Ilir Barat I, Kota Palembang 30137     │ 🔴 1 Sukses /    │ [Kirim →]   │
│ 08xx-xxxx-2233           │ Jl. Angkatan 45 Lorong Bakti No. 8     │    2 Retur (67%) │ [Edit]      │
└──────────────────────────┴────────────────────────────────────────┴──────────────────┴─────────────┘
```

There is no reseller deposit figure on the list or the detail page (removed 2026-12-25); a gerai that takes prepayment
keeps its own record.

---

## 3. Dual-Book `Keuangan` + Precision Mengantar Sync (Exclusive to Gerai Admin — `/keuangan`)

```text
┌────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ KEUANGAN & REKONSILIASI MENGANTAR        Sinkron terakhir 14.05 WIB   [🔄 Sinkronkan Sekarang]     │
├────────────────────────┬────────────────────────┬─────────────────────────┬────────────────────────┤
│ SALDO MENGANTAR (SYNC) │ SALDO AMAN TERSEDIA    │ COD MENUNGGU CAIR (MGT) │ KAS FISIK LOKET HARI   │
│ Rp 915.000             │ Rp 840.000             │ Rp 4.850.000 (31 INV)   │ Tunai Laci : Rp 762.000│
│ [Cara Top-Up Saldo ↗]  │ (Cadangan Retur 75rb*) │ Est. Bersih Rp 4,41 jt  │ QRIS Toko  : Rp 340.000│
├────────────────────────┴────────────────────────┴─────────────────────────┴────────────────────────┤
│ ⚠️ 1 Kiriman (`INV #5N7R3V4` · Rp15.200) menunggu saldo Mengantar → [💳 Bayar Batch Sekarang]      │
├────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Tabs: [Ringkasan] [● Mutasi Sync] [Laba per INV] [Aktivitas] [Cadangan Retur*] [Selisih]      │
├──────────────────┬────────────────────────┬──────────────────────┬────────────────┬────────────────┤
│ Waktu & No. Inv  │ Tipe Invoice Mengantar │ Terkait INV / AWB    │ Mutasi (Rp)    │ Saldo Berjalan │
├──────────────────┼────────────────────────┼──────────────────────┼────────────────┼────────────────┤
│ 12/11 14:23      │ Pembayaran Batch       │ INV #8K4M2P7         │   − Rp  19.200 │    Rp  915.000 │
│ INV-MGT-99281    │ (`typePayment` · J&T)  │ JX8829104412 [Cocok] │ (Kasir +27.000)│ (Laba +Rp7.800)│
│ 12/11 11:10      │ Rekonsiliasi COD Cair  │ 4 Resi COD Selesai   │   + Rp 434.200 │    Rp  934.200 │
│ INV-MGT-99104    │ (`typeReconciliation`) │ [Lihat 4 INV Cocok]  │                │                │
│ 11/11 19:40      │ Ongkir Paket Retur     │ INV #2K9P4M8 (RTS)   │   − Rp  14.000 │    Rp  500.000 │
│ INV-MGT-98812    │ (`typePayment` Retur)  │ JT7712390012 [Cocok] │ (Cadangan Lepas│                │
│ 11/11 09:05      │ Top-Up Saldo Mengantar │ Midtrans / VA Cleared│   + Rp 500.000 │    Rp  514.000 │
│ INV-MGT-98401    │ (`typeAddBalance` ✓)   │ —                    │ (Saldo awal 14k│                │
└──────────────────┴────────────────────────┴──────────────────────┴────────────────┴────────────────┘
```

`Selisih`: each open row has a tick beside its own `Tandai Selesai`; `Pilih semua` ticks the rows of the page. While
something is ticked, one bar above the list holds `n dipilih`, the reason, `Selesaikan n Selisih` and `Batal`. Nothing is
ticked beforehand and no reason is suggested. Afterwards the bar gives way to `n Selisih diselesaikan.`

---

## 4. `Pengaturan` Tabs (`/pengaturan`) & Super Admin Key Screens (`owner.geraiexpress.com`)

1. **Gerai `Pengaturan` — superseded by `docs/visual/08` §2 (DEC-223: settings sub-menu, one route per item). The item contents below still apply, regrouped as Profil Gerai, Mini-Site, Data Usaha · Ekspedisi Aktif, Printer & Struk, Packing & Biaya Tambahan · Anggota, Mengantar, API & MCP:**
   - `Mini-Site (*.geraimitra.com)` — live preview of `berkahjaya.geraimitra.com`, logo upload, hours, Google Maps pin, printable **A4/A5 Counter QR Tent Card**, Pro custom domain CNAME.
   - `Ekspedisi Aktif` — per-courier on/off toggles for the outlet & mini-site + courier rules & assigned discount visibility.
   - `Printer & Packing` — Web-Bluetooth pair/test, default label format (`10×15 · Paket + Bukti` / `10×10 · Paket saja` / `10×15 · Paket saja` / 58 mm roll, DEC-224), print density (`Normal` / `Tebal`), shop packing add-on catalog (`Plastik`, `Bubble`, `Kardus`).
   - `Outlet & Mengantar` — pickup `area_id` & map pinpoint, seller connection health, webhook status, plus an optional collapsed **`Data Usaha (opsional)`** section: `Bentuk Usaha` [Perorangan | UD | CV | PT | Koperasi | Lainnya], `Nama Resmi`, `NIB`, `NPWP`, `Alamat Terdaftar`, `Nama Brand`, `Penanggung Jawab` (nama, jabatan, email, HP) — helper: *"Semua isian boleh dikosongkan. Data ini disimpan sebagai catatan gerai Anda dan belum dipakai untuk membuat faktur."*
   - `Anggota` — invite/revoke `Kasir` accounts, view staff audit trail.
   - `API & MCP` — issue/revoke scoped `gx_live_...` keys, link to `/api/v1/docs` Scalar UI, copy `/mcp` endpoint URL for AI assistants.
2. **Super Admin `Sistem & Audit > Profil Perusahaan`:** form for `platform_legal_profile` grouped as `Identitas Badan Usaha` (Nama PT, NIB, NPWP, No. Akta & Tanggal, SK Kemenkumham, No. PSE), `Alamat` (Terdaftar, Korespondensi), `Kontak Resmi` (Email Dukungan, WhatsApp Dukungan, Email Pelindungan Data), `Direksi` (Nama Direktur). Empty fields show `Belum diisi`; header badge `Data perusahaan belum lengkap (n kolom)` until launch-required fields are filled. Save requires TOTP + audit reason.
3. **Super Admin `Gerai > Perlu Ditinjau` & `Tarif & Kurir > Diskon Gerai`:**
   - One-click **`Setujui & Buka Akun Seller Mengantar`** with Partner relay status & `<slug>.geraimitra.com` readiness check.
   - Per-outlet × courier/service basis-point editor showing `Observed Mengantar Rate` vs `Assigned Outlet Rate` with automatic ceiling enforcement and mandatory TOTP + audit reason.

## 5. `Tiket` — Mengantar tickets & claims (`/tiket`, DEC-275, spec 04 §4)

One workstation, not a KPI dashboard: the tab counts **are** the summary, the list is the work queue, the open ticket is
a conversation. Pattern: inbox split pane (volum-admin `chats`), conversation with a pinned composer on phones (Stockbit
/ Uber support chat, chamjo). Shared kit only (`PageHeader`, `DataTableShell`-style list, `StatusBadge`, `Sheet`,
`Textarea`, Sonner); desk scale per `design/admin-contract.json`.

### 5.1 Desktop ≥ 1024 px — split pane

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Tiket                       Diperbarui 3 menit lalu  [↻ Perbarui]  [+ Buat Tiket]                │
│ Pertanyaan dan klaim ke Mengantar & kurir.                                                       │
├─────────────────────────────────────────┬────────────────────────────────────────────────────────┤
│ [Perlu Dibalas 2] [Diproses 5]          │ TK-0001234 · Masalah Pengiriman                        │
│ [Selesai 41] [Semua 48]                 │ ● Perlu Dibalas · Tidak ada update · Mendesak          │
│ [🔍 INV, resi, atau nomor tiket     ]   │ INV K7P2QXA ↗ · J&T · JX0000001234                     │
│ Jenis: (Semua) (Pengiriman) (Klaim)     │ [Tutup atau prioritaskan di Mengantar ↗]               │
│        (Klaim Ditolak)                  │ ────────────────────────────────────────────────────── │
│ ─────────────────────────────────────── │ Anda · 18 Des 09.12                                    │
│ ● TK-0001234  Tidak ada update  10.15   │ Paket belum bergerak sejak 14 Des, mohon dicek.        │
│   INV K7P2QXA · J&T                     │                 Mengantar · CS - Rina · 18 Des 13.40   │
│   TK-0001190  Klaim Rusak/Hilang        │                Sudah kami teruskan ke kurir, ditunggu. │
│   INV M3R8TZB · SiCepat · Dicek         │                               Kurir · 19 Des 10.15     │
│   TK-0001102  Klaim Retur · Disetujui   │               Paket tertahan di gudang transit, …      │
│   INV P9W4LKC · SPX           12 Des    │ ────────────────────────────────────────────────────── │
│ …                                       │ [Tulis balasan…                                ]       │
│ 1–20 dari 48 tiket      [‹] [1] 2 3 [›] │ [📎 Lampiran 0/9] [Template]         [Kirim Balasan]   │
└─────────────────────────────────────────┴────────────────────────────────────────────────────────┘
```

- List row: unread dot (reply newer than `seen_at`), ticket number, type label + category, INV link, courier, time
  (today `HH.mm`, else `D MMM`); claims show the decision (`Dicek`, `Disetujui`, `Ditolak — bisa banding`).
- List row chips (`rowChips`): the status in `Semua` and `Diproses` only, `Tinggi` / `Mendesak` for a shipment ticket above
  normal priority, `Diprioritaskan` when Mengantar prioritized it. The second line wraps; a status is never cut off.
- `Klaim Ditolak` filters refused claims over every status, so it selects the tab `Semua`.
- No ticket selected → right pane shows a quiet empty state (`Pilih tiket`); it stays empty while there is no ticket at all, and
  the list says `Paket bermasalah? Buat tiket di sini.`
- Claim header adds `Batas klaim: 22 Des 2026` (`Batas klaim rusak` and `Batas klaim hilang` when Mengantar gives two
  different dates; plus `Diajukan lewat batas` when the claim was made after them) and, for the owner only, `Nilai klaim Rp 150.000`.
- Header: `Salin nomor tiket` and `Salin resi` icon buttons (`Tersalin` for two seconds); claims show `Paket: sudah diterima`
  / `Paket: belum diterima` (nothing when Mengantar gives no answer); for the owner only, the link `Tutup atau
  prioritaskan di Mengantar` (seller web home of the connection's environment).
- Above the composer, one notice at most: a refused claim `Klaim ditolak. Balas dengan alasan dan bukti baru untuk mengajukan
  banding.` with the button `Kirim Banding`; else a closed ticket `Tiket sudah ditutup. Anda masih bisa membalas.` No appeal
  deadline is stated (Mengantar gives none) and Mengantar's own closing reason is never shown.
- Locked ticket (`isForceClosed`): composer replaced by `Tiket ditutup karena klaim disetujui penuh.`
- `Perlu Dibalas` lists the longest wait first; the other tabs list the newest change first. Returning to the browser tab
  re-reads the list once it is 5 minutes old (no timer).
- Composer: `Template` opens `Sisipkan balasan` (a fixed set of polite replies) and inserts the choice at the cursor,
  never over the text; an unsent reply is kept per ticket for this browser tab and cleared once it is sent
  (benchmark: `docs/research/04-TIKET-INBOX-UX-BENCHMARK.md`).
- Message bubbles: own (`SELLER`) right on `gx` tint; Mengantar / Kurir left on white with a hairline; `SYSTEM` as a
  centred muted line. Attachments are link chips (`Foto 1`, `Video 1`) opening in a new tab.

### 5.2 768–1023 px

List full width; selecting a ticket opens the conversation as a right `Sheet` (one overlay layer, DEC-260).

### 5.3 Phone < 768 px — list page, then conversation page

```text
┌────────────────────────────┐   ┌────────────────────────────┐
│ ☰  Tiket             🔍 (A)│   │ ←  TK-0001234              │
│ [Perlu Dibalas 2] [Diproses│   │ ● Perlu Dibalas · Mendesak │
│ [🔍 INV, resi, nomor tiket]│   │ INV K7P2QXA · J&T ↗        │
│ ┌────────────────────────┐ │   │ ────────────────────────── │
│ │● TK-0001234     10.15  │ │   │ Anda · 18 Des 09.12        │
│ │ Tidak ada update · J&T │ │   │ Paket belum bergerak …     │
│ │ INV K7P2QXA            │ │   │        Mengantar · 13.40   │
│ └────────────────────────┘ │   │        Sudah kami teruskan…│
│ ┌────────────────────────┐ │   │                            │
│ │  TK-0001190    Kemarin │ │   │                            │
│ │ Klaim Rusak · Dicek    │ │   │ ────────────────────────── │
│ └────────────────────────┘ │   │ [📎] [Tulis balasan…  ] [➤]│
│          [＋ Buat Tiket]   │   └────────────────────────────┘
└────────────────────────────┘
```

Tabs scroll horizontally with the active one kept in view (in the desktop pane they wrap, §5.1); every target ≥ 44 px;
the conversation is a route (`/tiket/:ticketId`), so Back works.

### 5.4 `Buat Tiket` sheet (desktop right sheet 480 px, phone full-height sheet)

```text
Buat Tiket
INV *            [K7P2QXA · J&T · JX0000001234   ▾]   (prefilled from Detail Kiriman / Kendala)
Jenis *          (●) Masalah pengiriman  ( ) Klaim retur  ( ) Klaim rusak / hilang   ← claims: owner only
Kategori *       [Pengiriman tidak ada update ▾]      (order only, 6 options)
Prioritas        (●) Normal ( ) Tinggi ( ) Mendesak    (order only)
Paket diterima?* (●) Belum diterima ( ) Sudah diterima (claims only)
Pesan *          [                                   ]  0/2000 · min. 30 karakter
Lampiran         [📎 Lampiran 0/9]  Foto besar dikecilkan otomatis. Video ≤ 10 MB (MP4, MOV) · maks. 9
                                                    [Batal] [Kirim ke Mengantar]
```

Under `Kategori` one line says what to write (`Tulis sampai tanggal berapa paket ditahan.`); under `Jenis` a server hint may
warn (spec 04 §4.4 `hints`), and a type that already has a ticket shows `Buka tiket`. An attachment goes through
`Mengecilkan foto…` → percentage → `Siap`; a failed upload has `Coba lagi`, disabled until Mengantar's upload limit allows it.
Opened from `Siapkan Klaim ke Mengantar` (spec 04 §3.2) the sheet is filled in: `Menyiapkan bukti…`, then one row per photo;
unread photos have `Coba lagi`, a file that is no usable photo says `1 berkas tidak bisa disertakan. Lampirkan sendiri.`, and
`Foto bukti diunggah ke server Mengantar.` is always shown.

Ineligible types are shown disabled with the reason (`Klaim retur hanya untuk status RTS`, `Belum ada resi`); after
submit the sheet closes on the new ticket. When that ticket already existed and the message was not added, a notice says so
and the message waits in its reply field (a locked ticket has none, so the notice says it cannot be replied to). Entry points: `Detail Kiriman › Tiket` (its tickets or `Buat Tiket`) and the
`Kendala & Klaim` row action (spec 04 §4.7).

### 5.5 States

Loading: list skeleton rows (no spinner page). Empty (no ticket ever): `Belum ada tiket`, `Paket bermasalah? Buat
tiket di sini.` Sync failure: inline callout above the list with the last good time; the list stays. Key
missing: `Hubungkan API Key Mengantar di Pengaturan untuk memakai tiket.` with a link.

### 5.6 Labels (Mengantar's seller labels, spec 04 §4)

Status `Open` → `Menunggu Balasan`, `Replied` → `Perlu Dibalas`, `Pending` → `Sedang Diproses`, `Closed` → `Ditutup`.
Type `order` → `Masalah Pengiriman`, `rts` → `Klaim Retur`, `damaged` → `Klaim Rusak/Hilang`. Claim decision `Pending`
→ `Diajukan`, `Checking` → `Dicek`, `Waiting` → `Menunggu Info`, `Appeal` → `Banding`, `Approved` → `Disetujui`,
`Disapproved` → `Ditolak — bisa banding`. Priority `Medium` → `Normal`, `High` → `Tinggi`, `Urgent` → `Mendesak`.
Sender `MENGANTAR` → `Mengantar`, `EXPEDITION` → `Kurir`, each followed by the name Mengantar gives (`Mengantar · CS - Rina`;
its fallback names `Mengantar` / `Expedition` are left out), `SELLER` → `Anda` for the member who wrote it, `Gerai · Rina` for a colleague, `Gerai · Anggota lama` for a member who
left, `Gerai · <Mengantar's sender name>` for a message written on the dashboard; `SYSTEM` → centred.
