# 03 — White-Label Outlet Mini-Site (`<slug>.geraimitra.com`) & Brand Site (`geraiexpress.com`)

Both public web properties render on Cloudflare Workers as escaped HTML template strings (no JSX, no edge cache; < 35 KB HTML+CSS) and ship 100% in friendly Indonesian.

---

## 1. Outlet White-Label Mini-Site (`https://<slug>.geraimitra.com`)

Designed for neighborhood WhatsApp groups, shopfront QR banners, and local online sellers/dropshippers.

```text
┌──────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [Logo Gerai]  GERAI BERKAH JAYA — Agen Kirim Paket Multi-Ekspedisi        [💬 Chat WA Gerai]     │
│               Jl. Merdeka No. 45, Coblong, Bandung · Buka Hari Ini 08.00–21.00 · [📍 Buka Peta]  │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│   [ ● Cek Ongkir ]           [ Kirim dari Rumah ]                [ Lacak Paket ]                 │
│  ═════════════════════                                                                           │
│  Kecamatan Tujuan : [ Ketik kecamatan / kota tujuan...          ]                                │
│  Berat Paket      : [ 1000  ] [ gram ● │ kg ]   Ukuran (opsional): [  ]×[  ]×[  ] cm  [ Hitung ] │
│                                                                                                  │
│  Perbandingan Tarif Pengiriman dari Gerai Berkah Jaya (1.000 gram = 1 kg):                       │
│  • Lion Parcel · REGPACK (2–3 hari)  [🥇 Termurah] ............................. Rp 11.500       │
│  • J&T Express · EZ (2–3 hari) ................................................. Rp 12.000       │
│  • SiCepat · REG (1–2 hari)          [⚡ Tercepat] ............................. Rp 13.000       │
│                                              [ Lanjut Isi Alamat dari Rumah → Dapat QR INV → ]   │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│  KENAPA KIRIM PAKET DI GERAI BERKAH JAYA?                                                        │
│  ✓ Banyak pilihan ekspedisi Reguler, Cargo & COD dari satu meja kasir.                           │
│  ✓ Isi data dari rumah lewat menu di atas — sampai toko tinggal timbang & tempel resi 15 detik!  │
├──────────────────────────────────────────────────────────────────────────────────────────────────┤
│  Didukung jaringan resmi GeraiExpress                                     Kebijakan Privasi ↗    │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Isi yang diatur pemilik (DEC-387, menggantikan gambar di atas)

`Pengaturan › Situs Gerai` (Pemilik) with a live phone preview beside the form (`xl` and up) or behind `Lihat Contoh`. On phones every section is folded,
says `Terisi` with a dot when it holds something, and opens by itself when a field in it is refused. What the owner left empty is not on the site, not even as a heading,
except the parts that fill themselves so a new gerai already has a proper page: the line under the name, `Tentang gerai` (name, place, couriers, what the cashier does), `Layanan` (COD and Kargo from its active couriers, packing
from its active items, QRIS from its picture), `Cara kirim` (three steps) and `Tanya Jawab` (answers true for every gerai). `services` and `faq` are `null` until touched,
`[]` when the owner wants none; `Pakai Isi Otomatis` goes back. Hours, cutoff, photos and landmark are never guessed. A page with prices leaves out the automatic general parts.

| Section | Holds | On the site |
|---|---|---|
| Tampilan | colour (6 presets, each AA on white and on its tint), one line, `Tentang gerai` (400 characters), up to 3 photos | hero band, logo tile, buttons, photos |
| Jam & Lokasi | zone, hours per day, days off, same-day cutoff, landmark, Maps link | `Buka sampai …` / `Tutup, buka …`, week list, `Diantar sebelum 16.00 WIB, berangkat hari itu juga` in the yellow marker, `Lihat Ulasan` |
| Layanan | 8 ticks, courier logos, packing prices | tiles with icons |
| Info & Tanya Jawab | notice with an end date, up to 6 questions | ribbon under the header, folded answers |
| Sosial | Instagram, TikTok | links beside the location |
| Kirim dari Rumah | on/off (off by default, DEC-389), blocked numbers | off: no entry, brief or form anywhere, the counter's address stays |
| Tampilan di Google | read only: title and description as search engines get them | from name, address and active couriers |

**Front page (DEC-389), in order:** name, `Kirim paket di <kecamatan>, <kota>`, the address card in the first screen (street, kelurahan and kecamatan, kota, landmark in
the yellow marker, hours, `Petunjuk Arah`, `Salin Alamat`, WhatsApp), `Cek Ongkir` and `Cek Resi`; then Ekspedisi, Layanan, Cara kirim, Tentang gerai, Harga packing,
Tanya Jawab, Lokasi & Jam Buka. No input field and no word about Kirim dari Rumah. `Petunjuk Arah` opens the owner's Maps link, else the pin, else an address search; the
settings warn while neither link nor pin exists. Area names arrive in capitals from the provider and are shown as `Waru, Sidoarjo` (`areaName`).
Without owner photos, labelled illustrations (`Ilustrasi`) of people at work fill the picture places, never a shop front that a visitor could take for the building.

Phones get a fixed bar (`Beranda · Ongkir · Cek Resi · Lokasi`; with booking on `Kirim` replaces `Lokasi`), hidden while the keyboard is open. The booking form has three parts and works without JavaScript.
A masked (dropship) tracking page carries none of this. Booking limits: spec 05 §2.2. `Tandai Spam` sits beside `Proses di Loket` in `Kiriman › Draf QR`.

### Page 2 Flow — `Kirim dari Rumah` (brief at `<slug>.geraimitra.com/kirim`, form at `/kirim/isi`, QR card at `/kirim/8k4m2p7`)
1. Visitor selects `Non-COD / COD`, fills sender details (and optional dropship store name), recipient name/phone/subdistrict/street, item description, and estimated weight in `gram` (`default: 1000`) or `kg`.
2. Passing Turnstile immediately issues the unified short **`INV` slug (`INV 8K4M2P7`)** with a large scannable QR card + **`[ Kirim ke WA Saya ]`** and **`[ Lacak Paket ]`**; saving the image is a hint (`Simpan gambar: tekan lama pada QR lalu pilih Simpan, atau ambil tangkapan layar.`), not a button.
3. Clear Indonesian instruction: *"Tunjukkan QR `INV 8K4M2P7` ini ke kasir Gerai Berkah Jaya dalam 48 jam. Tidak perlu antre ketik alamat — kode yang sama dipakai untuk struk & lacak paket Anda."*

### Page 3 Flow — Privacy-Safe Tracking (`<slug>.geraimitra.com/lacak?q=8K4M2P7`; `/lacak/8k4m2p7` redirects 302 to it)
- Accepts either **`8K4M2P7`** (`INV` slug) or the courier **AWB** (`JX8829104412`).
- Displays status stepper, courier + service, origin city → destination district/city, and masked initials (`T*** H****` → `R*** K******`).
- **4-Digit Recipient Phone Gate:** when status is `Terkirim`, renders: *"Masukkan 4 angka terakhir No. HP penerima untuk membuka rincian penerima"* `[ _ _ _ _ ]`, then shows only `Diterima oleh: <nama penerima>` (the POD photo of DEC-207 is not built, spec 05 §3).

### Security check on a gerai's own domain
The Turnstile widget runs only on hostnames it lists (runbook `production-zones.md` §2.1). On a custom domain, when the
widget reports an error or the server refuses the check, the three forms (`/ongkir`, `/kirim/isi`, the 4-digit gate) show
`Buka <slug>.geraimitra.com`, the same page on the covered host. `/kirim/isi` carries only the destination area and weight.
The check is never skipped, and nothing extra shows while it works. A dropship (masked) shipment's tracking page never
carries the link: the slug would name the gerai (ADR-0005).

---

## 2. Core Brand Marketing Site (`https://geraiexpress.com`)

Fixes all five conversion and SEO bottlenecks identified in our v1 landing audit:
1. **Interactive Live Hero Simulator:** visitors switch destination cities and toggle `1.000 gram` vs `Cargo 12 kg` directly in the hero.
2. **Direct 1-Click Counter Sandbox (`/simulasi-kasir`):** clicking `Coba Simulasi Kasir` opens an interactive Indonesian POS demo immediately — **never behind a login screen**.
3. **Full v2 Wedge Shown Clearly:** `Struk Jujur` + Tunai/QRIS shift close, 58mm Bluetooth `Potong di sini` printing, 3-way dropship masking + `Meja Retur`, precision Mengantar financial sync, and **free `<namatoko>.geraimitra.com` promo website for every partner**.
4. **Shop-Owner-Native Indonesian Copy:** speaks directly to *konter pulsa/HP, fotokopi & ATK, toko kelontong, dan ruko jasa* (no get-rich-quick hype, no hardware lock-in, clear Equipment section stating existing phone/laptop + cheap scale/printer work out of the box).
5. **Clean Technical SEO:** `<title>` pattern `Judul Halaman - GeraiExpress` (single brand suffix, `-` separator), meta descriptions strictly `120–155` chars, and footer links to `/ketentuan`, `/privasi`, and `/hubungi-kami`.
