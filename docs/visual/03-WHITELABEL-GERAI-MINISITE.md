# 03 — White-Label Outlet Mini-Site (`<slug>.geraimitra.com`) & Brand Site (`geraiexpress.com`)

Both public web properties render on Cloudflare Workers as escaped HTML template strings (no JSX, no edge cache; < 35 KB HTML+CSS) and ship 100% in friendly Indonesian.

---

## 1. Outlet White-Label Mini-Site (`https://<slug>.geraimitra.com`)

Designed for neighborhood WhatsApp groups, shopfront QR banners, and local online sellers/dropshippers.

Menu: `Beranda · Cek Ongkir · Cek Resi`, plus `Kirim dari Rumah` only where the owner switched it on (DEC-389).

### Isi yang diatur pemilik (DEC-387, menggantikan gambar di atas)

`Pengaturan › Situs Gerai` (Pemilik) with a live phone preview beside the form (`xl` and up) or behind `Lihat Contoh`. On phones every section is folded,
says `Terisi` with a dot when it holds something, and opens by itself when a field in it is refused. What the owner left empty is not on the site, not even as a heading,
except the parts that fill themselves so a new gerai already has a proper page: the line under the name, `Tentang gerai` (name, place, couriers, what the cashier does), `Layanan` (COD and Kargo from its active couriers, packing
from its active items, QRIS from its picture), `Cara kirim` (three steps) and `Tanya Jawab` (answers true for every gerai). `services` and `faq` are `null` until touched,
`[]` when the owner wants none; `Pakai Isi Otomatis` goes back. Hours, cutoff, photos and landmark are never guessed. A page with prices leaves out the automatic general parts.

| Section | Holds | On the site |
|---|---|---|
| Warna Situs | one of 6 schemes (DEC-395) | the whole site: accent, tint, surfaces, fields, edges and shadows, all derived by `situsTheme()` and checked for AA; text, open state, errors and the yellow marker stay |
| Profil & Foto | one line, `Tentang gerai` (400 characters), up to 3 photos | hero band, logo tile, buttons, photos |
| Jam & Lokasi | zone, hours per day, days off, same-day cutoff, landmark, Maps link | `Buka sampai …` / `Tutup, buka …`, week list, `Diantar sebelum 16.00 WIB, berangkat hari itu juga` in the yellow marker, `Lihat Ulasan` |
| Layanan | 8 ticks, courier logos, packing prices | tiles with icons |
| Info & Tanya Jawab | notice with an end date, up to 6 questions | ribbon under the header, folded answers |
| Sosial | Instagram, TikTok | links beside the location |
| Kirim dari Rumah | on/off (off by default, DEC-389), blocked numbers | off: no entry, brief or form anywhere, the counter's address stays |
| Tampilan di Google | read only: title and description as search engines get them | from name, address and active couriers |

**Cek Ongkir (DEC-391):** the destination is a kecamatan (`Tebet, Jakarta Selatan, DKI Jakarta`), never a kelurahan or kode pos.

**Front page (DEC-389), in order:** name, `Kirim paket di <kecamatan>, <kota>`, the address card in the first screen (street, kelurahan and kecamatan, kota, landmark in
the yellow marker, hours, `Petunjuk Arah`, `Salin Alamat`, WhatsApp), `Cek Ongkir` and `Cek Resi`; then Ekspedisi, Layanan, Cara kirim, Tentang gerai, Harga packing,
Tanya Jawab, Lokasi & Jam Buka. No input field and no word about Kirim dari Rumah. `Petunjuk Arah` opens the owner's Maps link, else the pin, else an address search. The link is
optional and set only in `Situs Gerai`; registration does not ask for it. Area names arrive in capitals from the provider and are shown as `Waru, Sidoarjo` (`areaName`).
Without owner photos, the hero is a drawn shopfront with the gerai's name and the other picture places hold people at work, all labelled `Ilustrasi`; never a photo of a shop front that a visitor could take for the building.

**Anatomy (DEC-390).** One scale for every distance: `4 8 12 16 24 32 48 64` px (`1`/`2` only for optical corrections). The further apart two things are in meaning, the bigger the step; space inside a group is always smaller than the space around it.

| Where | Phone | From 720 px |
|---|---|---|
| Page edge | 16 | 24 |
| Card padding, all four sides | 16 | 24 |
| Header to the page title or first card | 24 | 48 (from 860) |
| Title to its facts (`/ongkir`); title to its one line (front page) | 16; 12 | 16; 12 |
| Between the facts under a title | 12 | 12 |
| Title group, card, and picture or points below it | 24 | 24 |
| Between sections | 48 | 64 (from 860) |
| Section heading to its content | 16 | 16 |
| Field label to field; field to hint | 8 | 8 |
| Between fields, field group to button | 16 | 16 |
| Between groups inside a card (state, address, landmark) | 12 | 12 |
| Three choices to the card they change; stacked buttons under Lokasi | 12 | 12 |
| Icon to text: in a button or address line / in a list | 8 / 12 | 8 / 12 |

Text: 12, 14, 16, 20, 24 px plus the fluid page title. Address and hours are 16 (the landmark too in the address card); hints, state and secondary lines 14; captions 12. Corners: 16 cards, pictures and panels, 12 fields and rows, full for buttons, 4 for the marker. Fields 48 px high, buttons and targets at least 44.
Sources for these choices (read 2027-01-01): space unites or separates groups ([NN/g](https://www.nngroup.com/articles/gestalt-proximity/)), steps of 8 with 4 and 12 for small parts
([Android](https://developer.android.com/design/ui/mobile/guides/layout-and-content/grids-and-units), [Carbon](https://carbondesignsystem.com/elements/spacing/overview/)), running text up to 75 characters
([Baymard](https://baymard.com/blog/line-length-readability)), and WCAG 2.2 for contrast, targets, reflow at 320 px, text spacing and focus. The exact 24/16/12 steps are ours, not a published rule.
Responsive rules: the layout may not rely on one width ([web.dev](https://web.dev/articles/responsive-web-design-basics)), so it is swept from 320 to 1920 px with long and with missing content; on a phone on its
side (height up to 480 px, [Android](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes)) the header scrolls away and the sides keep clear of the notch.
Checked by `identity.test.ts` (every rule in the served CSS) and `e2e/situs.spec.ts` (card padding, gaps and headings as drawn). A new value means changing this table first.

The header is one floating card on every width; the phone menu is a second card 8 px below it that fades in and out (220 ms, off with reduced motion) over a light blurred veil. Nothing is pinned to the bottom of the screen (DEC-394): on phones the `Menu` button holds every page, `Lokasi & Jam Buka` and WhatsApp. The booking form has three parts and works without JavaScript.
A masked (dropship) tracking page carries none of this. Booking limits: spec 05 §2.2. `Tandai Spam` sits beside `Proses di Loket` in `Kiriman › Draf QR`.

### Page 2 Flow — `Kirim dari Rumah` (brief at `<slug>.geraimitra.com/kirim`, form at `/kirim/isi`, QR card at `/kirim/8k4m2p7`)
1. Visitor selects `Non-COD / COD`, fills sender details (and optional dropship store name), recipient name/phone/subdistrict/street, item description, and estimated weight in `gram` (`default: 1000`) or `kg`.
2. Passing Turnstile immediately issues the unified short **`INV` slug (`INV 8K4M2P7`)** with a large scannable QR card + **`[ Kirim ke WA Saya ]`** and **`[ Cek Resi ]`**; saving the image is a hint (`Simpan gambar: tekan lama pada QR lalu pilih Simpan, atau ambil tangkapan layar.`), not a button.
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
