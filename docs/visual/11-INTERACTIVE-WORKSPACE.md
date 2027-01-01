# 11 — Interactive Workspace Model (DEC-276)

Status: Accepted direction (owner 2026-12-19: "Buat interaktif dengan navigasi mudah, abaikan keputusan sebelumnya,
kita sempurnakan seperti UI/UX monday.com, ClickUp, Mekari … gabungkan untuk menciptakan UI/UX interaktif keseluruhan
admin dashboard"). Evidence: `docs/research/05-ADMIN-DASHBOARD-BENCHMARK.md` §1–§3 and §6 (monday.com, ClickUp 4.0,
Mekari Talenta/Jurnal/Qontak, read 2026-12-19). Supersedes the DEC-239 owner-Beranda composition (6-tile strip first).
The DEC-239 size contract, DEC-260 overlay rules and the DEC-275 sidebar remain in force.

## 1. Principles

1. **Work first, figures second.** Home answers "what do I do now?" before "how is business?" (monday My Work, Talenta
   home shortcuts). Every count is a link to the list holding exactly those rows.
2. **One stable layout per role.** No user-built views, widgets, reordered cards or custom sidebars: support scripts
   and 35–55+ operators need one layout (research §6 reject list).
3. **Reach anything in two steps.** Search (`⌘K` / visible field) jumps to an INV; `+ Buat` reaches every create flow;
   the bell shows what waits without leaving the page.
4. **Look without leaving.** On ≥ 1024 px a list row opens a side panel (ClickUp Sidebar mode); phones keep the full
   route. Creating, paying, cancelling and shift close never run from a panel.
5. **Money confirms before, never undoes after.** Inline editing only for local, non-money metadata. Balance-affecting
   actions keep their dialog + `idempotency_key` path (AGENTS §3.3).
6. **Light.** No polling or sockets: data is read on navigation, on tab return (≥ 5 min old) and after an action. New
   UI uses installed primitives (shadcn/Base UI, lucide); no new runtime dependency; the app entry stays within budget.

## 2. Shell (all Gerai pages)

Desktop ≥ 1024 px:

```
┌ Sidebar (DEC-275, 8 entries) ┐┌ Topbar ───────────────────────────────────────────────────────────────────┐
│ Gerai Mawar ▾                ││ Beranda › …        [🔍 Cari menu, INV, resi, atau HP…  ⌘K]  [+ Buat ▾] 🔔3 (AK)│
│ Utama                        │└────────────────────────────────────────────────────────────────────────────┘
│  Beranda                     │   + Buat ▾ (role-projected)        🔔 pop-over (one layer)
│ Operasional                  │   ├ Kiriman Satuan      ⌘⇧K        ┌ Notifikasi ───────── Tandai dibaca ┐
│  Buat Kiriman ▸              │   ├ Paket Massal                   │ ● Tiket TK-11 dibalas CS · 5 mnt   │
│  Cek Ongkir & Resi ▸         │   ├ Cek Ongkir                     │ ● INV 7k2m… gagal terbit · 1 jam   │
│  Kiriman ▸                   │   ├ Buat Tiket                     │   Saldo menipis · kemarin          │
│  Tiket          3            │   └ Tambah Kontak                  │            Lihat semua notifikasi ›│
│ …                            │                                    └────────────────────────────────────┘
```

- `+ Buat` replaces the single `+ Buat Kiriman` button. It is primary on Beranda, `/kasir` and `/kiriman`, outline
  elsewhere. Each entry links to an existing route. `Buat Tiket` opens `/tiket?buat=1`; `Tambah Kontak` opens
  `/kontak/pengirim?tambah=1`. Kasir sees only the Kasir entries.
- The bell opens a pop-over with the latest 8 notifications (existing `/notifications` read, no new endpoint), `Tandai
  dibaca`, and `Lihat semua notifikasi ›`. On phones the bell stays in the account menu (DEC-260).
- Bell items, the final set (`apps/worker/src/notifications/index.ts`). *Waiting* kinds keep one item per gerai: a new
  case moves it to the top and makes it unread again, and it disappears when nothing waits any more. Their copy is
  fixed: no name, phone, INV, count or amount. When `provider_unpaid_hold`, `reconciliation_needed` or `webhook_inactive`
  ends after 2 minutes or more, one `system` item for the same audience says so (TASK-887). It is never unread and goes when the kind is raised again.

  | Kind | Audience | Raised when | Opens |
  |---|---|---|---|
  | `provider_unpaid_hold` (waiting) | owner | a Non-COD order is held for Mengantar balance | `Menunggu Saldo` |
  | `reconciliation_needed` (waiting) | owner + Kasir | the result of an issue is unknown | `Kendala & Klaim › Perlu Tindakan` |
  | `return_waiting` (waiting) | owner + Kasir | a returned parcel is taken in at the desk | `Meja Retur` |
  | `claim_waiting` (waiting) | owner + Kasir | a parcel becomes lost or a damaged return is taken in, and nobody filed its claim | `Kendala & Klaim › Bisa Klaim` |
  | `webhook_inactive` (waiting) | owner | a missed scan marks the webhook `paused` | `Pengaturan › Mengantar` |
  | `ticket_replied` | owner + Kasir | a Mengantar ticket needs an answer (one item per reply) | the ticket |
  | `claim_decided` | owner | Mengantar approves or disapproves a claim (no amount) | the ticket |
  | `system` | owner | held orders were issued after a top-up; a shift closed with a difference | the related list |
- `?` (outside a field) opens `Pintasan keyboard`: ⌘K, Esc, Enter, ↑↓, `?`. No single-letter shortcuts.

Phone < 768 px: the DEC-260 four-item header stays. A **bottom bar** is added on Gerai pages:

```
┌──────────────────────────────────────────────┐
│ ⌂ Beranda │ ▤ Kiriman │ ( + ) │ ✉ Tiket 3 │ ☰ Menu │   56 px, safe-area inset, hidden while a sheet or the
└──────────────────────────────────────────────┘   keyboard is up and on deep detail routes
```

`( + )` opens the same `+ Buat` list as a bottom sheet (one layer). `Menu` opens the existing sidebar sheet. Labels
are always shown under the icons.

## 3. Beranda — "Kerja Saya" (supersedes DEC-239 composition)

Owner, desktop:

```
Beranda
Diperbarui 14.05 WIB                                                              [Hari ini · 14 Nov 2026 ▾]
┌ Perlu dikerjakan ───────────────────────────────────────────────────────────────────────────────┐
│ Mendesak                         │ Hari ini                          │ Menunggu orang lain           │
│ ● Kiriman perlu tindakan    2 ›  │ ● INV belum dibayar          5 ›  │ ● Klaim sedang diproses   2 › │
│ ● Menunggu saldo            1 ›  │ ● Siap dijemput kurir       12 ›  │                               │
│ ● Tidak bergerak 5+ hari    1 ›  │ ● Tidak bergerak 2–4 hari    4 ›  │                               │
│ ● Klaim belum diajukan      1 ›  │ ● Tiket perlu dibalas        3 ›  │                               │
│ ● Gagal diantar             1 ›  │                                   │                               │
│ ● Selisih rekonsiliasi      1 ›  │                                   │                               │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
 Kiriman 48 · ▲12%   Tercatat dibayar Rp 3.450.000   Belum dibayar Rp 420.000   Estimasi Laba …   Laba Kas …
 ── one row of figures (24 px, tabular), each a link (Jurnal clickable summary) ──────────────────────────
┌ Grafik pengiriman ───────────────────────────────┐┌ Kiriman terakhir ─────────────────────────────────┐
│ …                                                ││ INV · penerima · status pill · Rp                 │
```

Below the figures (DEC-407, replaces the chart row of the drawing above), from 1280 px in three columns, from 768 px in two, one on phones:

```
[ Grafik pengiriman ················ ] [ Posisi paket  ]
[ Jam ramai    ] [ Performa ekspedisi ················ ]
[ Tujuan teratas ] [ Pengirim teratas ] [ Sumber order ]
[ Riwayat pengiriman ································· ]
```

- Chart: stacked Non-COD and COD; `Periode lalu` is a dashed line, place by place (first day beside first day). The axis has four equal steps of whole parcels.
- `Posisi paket`: Belum berangkat, Di jalan, Terkirim, Bermasalah, Retur, and Dibatalkan only when there is one. Every status falls in one place; the ring is for the eye, the counts stand beside it.
- `Jam ramai`: resi issued per WIB hour over the whole period, the busiest hour on the yellow marker. Hidden for a one-day period, where the chart is already per hour.
- `Tujuan teratas`: five kota. `Performa ekspedisi` and `Riwayat pengiriman` show five rows; the rest opens with one button.
- A period without a parcel shows the chart card alone, with one message.

- `Selisih rekonsiliasi` counts only the open rows of `Keuangan › Selisih`; a shift cash difference joins it when
  Shift Loket ships (DEC-241).
- `Klaim belum diajukan` opens `bucket=bisa_klaim&perlu=ajukan` and `Gagal diantar` opens `bucket=gagal_antar`; both are
  counts without money, for owner and Kasir, and equal the rows they open (spec 04 §3).
- Columns: **Mendesak** (blocks money or a parcel now), **Hari ini** (counter work due today, and tickets
  Mengantar has answered), **Menunggu orang lain** (claims with Mengantar; owner only, so Kasir has two columns). They
  stand side by side only when the card is at least 53rem wide; a narrow window or enlarged text stacks them. An empty
  column says `Tidak ada` in one muted line. When every column is empty the card shows one line, `Semua beres.`, and the button `Buat Kiriman`.
- **`Aktifkan akun Mengantar` (owner only, DEC-383)**: for a Partner-registered gerai this screen takes the place of every page
  until Mengantar reports a password and a sent verification (KYC `pending` or `verified`); `/bantuan`, `/akun` and
  `/pengaturan/mengantar` stay open. The owner ticks both steps, then `Periksa Akun` asks Mengantar (`POST
  /settings/mengantar/account-check`, 6 per 10 minutes). `Nanti, buka dashboard` holds until the next WIB day and is shown only
  when the gerai has resi, Mengantar did not answer, or only the verification is missing. Not for Kasir, own-key or demo.
- **New gerai (owner only)**: until the first resi is ever issued (any period; a later cancel does not bring it back),
  `Persiapan kiriman pertama` sits under `Perlu dikerjakan`, or takes its place while no queue is open, so an unprepared
  gerai never reads `Semua beres`. Five rows: Mengantar connected · pickup address · Mengantar balance (Non-COD) · test
  print · first resi. A row is ticked only when the server knows it is done; an unknown (`NULL`) balance says
  `Saldo belum diketahui`, never Rp 0, and the test print is a link that is never ticked. An unverified KYC outcome is
  one information line in this card. The card waits while the Mengantar setup callout is shown; that callout then
  stands alone, still without `Semua beres`. Kasir gets neither the card nor its data.
- Figures: one row, not tiles, in exact rupiah. The dates shown are those of the answer (the server resolves `Hari ini`).
  When a refresh fails the last answer stays, with its time and `Coba lagi`.
- Kasir sees no money (server projection unchanged). `Saldo Mengantar aman` says when the balance was read (`dicek 14.05 WIB`).
- Phone: the three columns stack in that order, each row 44 px; the phone and tablet layout is in §8.
- Kasir Beranda uses the same card with Kasir rows (unpaid, pickup, saldo, perlu tindakan, claims to file, failed delivery, tiket) and the 3 day figures.

## 4. Lists (Kiriman first, then Tiket, Kontak, Keuangan)

```
Kiriman                                                                        [+ Buat ▾]
[Semua 120] [Belum Dibayar 5] [Draf QR 2] [Menunggu Saldo 1] [Kendala 7] …      ← preset tabs with counts (DEC-241)
[🔍 Cari INV, resi, penerima]  [Periode ▾] [Kurir ▾] [Cetak ▾]
┌─┬──────────┬───────────────┬────────────┬──────────┬─────────┬───┐
│☐│ INV      │ Penerima      │ Kurir/Resi │ Status ⓘ │ Total   │ ⋯ │   row click or ↗ opens the side panel
│☑│ 7K2M9QP  │ Rina K. Tebet │ J&T JX…    │ Dikirim  │ 15.500  │ ⋯ │   (≥ 1024 px), Enter on a focused row too
└─┴──────────┴───────────────┴────────────┴──────────┴─────────┴───┘
                 ┌──────────────────────────────────────────────┐
                 │ 3 dipilih        Cetak Resi            ✕      │   floating bulk bar, bottom centre
                 └──────────────────────────────────────────────┘
```

- **Width**: from 768 px the card decides, not the screen, because the sidebar and `Ukuran Teks` take their share of it:
  a table from 38 rem, its secondary columns from 56 rem, below that the stacked list phones always show. What the row
  needs from a hidden column stands as a small line in another cell, never in both places.
- **Side panel** (≥ 1024 px, 480 px wide, right; a row of the stacked list opens the full page): header (INV, status
  pill, `Buka halaman penuh ↗`, ✕), tabs `Ringkasan · Riwayat`. The panel state is in the URL (`?lihat=<slug>`) so it
  can be shared and Back closes it; Esc closes it and returns focus to the row. The panel reads the existing detail
  endpoint. Payment, cancel and re-issue stay on the full page (a button there, not in the panel).
- **Bulk bar**: appears on first selection, shows the count, and offers only the non-money bulk action that already
  exists: `Cetak Resi` opens Cetak Massal with the selection preselected (`?pilih=<slug>,…`, at most 50). ✕ clears.
  Shift-click selects a range. Rows without a resi cannot be selected.
- **Status pill ⓘ**: a pill keeps text + colour; the header `ⓘ` (over a list: the link `Arti status` beside
  `Diperbarui`) opens `Arti status` (a short Indonesian list of every status this list can show). No hover-only
  information on touch.
- **Back**: a detail page opened from a list goes back to the same tab, search, filters and page (Kiriman, Kontak); the
  Kontak search, filter and page are in the URL.
- **Row actions**: visible `⋯` button on every row (touch-safe), status-dependent items.

## 5. Interaction rules

| Pattern | Rule |
|---|---|
| Undo toast | ~10 s, only for reversible local actions (mark read, hide). Never for money or provider calls. |
| Inline edit | Local metadata only (contact name/phone, internal note). Enter saves, Esc cancels, failure rolls back with a message. |
| Freshness | `Diperbarui HH.mm` on Beranda and list headers, only for the data on screen; re-read on tab return when older than 5 min. When that fails on Beranda, Kontak, Pickup, Kendala, Meja Retur, a Paket Massal batch or in Keuangan the data stays, with its time and `Coba lagi`; another period, search, filter or page that fails shows its error alone. |
| Keyboard | ⌘K, Esc, Enter, ↑↓ everywhere; `?` cheat sheet. No single letters. |
| Motion | Opacity, translate and a small scale only, with the tokens of `styles/theme.css`. Dialogs and sheets 200 ms in, 140 ms out; menus and pop-overs 150 and 120 ms; sidebar groups open by height in 200 ms. A closing overlay never takes a click. On pages: `gx-appear` (a message that just arrived, 150 ms), `gx-mark` (a row whose value just changed, a tint that fades in 1.2 s), `gx-swap` (what a tab shows, 120 ms). The marker is drawn once when it appears (420 ms). Nothing for typing, paging, ⌘K, money or charts. Under `prefers-reduced-motion` only colour and opacity change. |
| Messages | One look for what an action answered (`FormAlert`): icon and words in the tone's colour, beside the button that caused it. `filled`, dark words on the tint, for a notice that stands on its own. No coloured bar. |
| Targets | Phones ≥ 44 px; desktop 36 px controls (DEC-239). |

## 6. Rejected (research §6)

Kanban drag to change status (status comes from Mengantar), calendar/Gantt/timeline views, dashboard or automation
builders, user-customised navigation or home, real-time sync, spreadsheet cell editing of money, a second notification
surface, English UI labels.

## 7. Colour layer (DEC-278, widened by DEC-365)

Owner 2026-12-19: "Warna visual isi interaktif … pewarnaan dengan warna brand, biru." Surfaces stay neutral
(volum-admin); everything the operator acts on carries colour, led by Mengantar blue `#2E47BA` (monday.com and ClickUp
colour the work, Mekari/Stripe/Shopify keep one brand action colour).

Owner 2026-12-30 (DEC-365): not plain white, colour that answers, always clear. "Surfaces stay neutral" no longer holds: the
page area is `canvas`, the greys lean blue, and a card head or figure card has a pale tint. One meaning per colour, in
`Tone` (`components/admin/page.tsx`): blue work, green money in hand or done, amber waiting, red urgent, violet returns or
another party's turn.

| Element | Colour |
|---|---|
| Primary buttons, links, focus ring | Blue `#2E47BA` (hover `#24399A`) |
| Active sidebar entry | Solid blue, white words |
| Active tab, selected chip | White tab with blue words on a grey track; chip in blue tint `#EEF1FB` |
| Tab counts | Blue tint badge; warn/danger tint when the tab needs action (Belum Dibayar, Menunggu Saldo, Kendala) |
| Figure cards | Pale tint of their tone (`TINT`), solid tile with a white icon (`TILE`); a figure that needs action is amber, an unknown one grey |
| Marker (`gx-stabilo`) | Behind the one figure a view is about, at most one per view; never a status or warning. The thin form (`gx-stabilo-thin`) marks `Pengirim Baru` and `Penerima Baru` while that step is empty and turns full under the pointer |
| Contact lists | A dot starts every row; for a sender green or amber as the WhatsApp status its line also says |
| `SplitBar` | One amount in coloured parts (courier results, safe balance, scanned parcels); every part is also written, with the same dot |
| Hover | Blue tint on rows, buttons and chips |
| `Perlu dikerjakan` columns | Mendesak red tile, Hari ini blue tile, Menunggu orang lain violet tile; the count takes the column colour |
| Status chips | Tinted fill + coloured text + dot: delivered/paid green, in transit / ready blue, unpaid / waiting amber, failed / problem red, return violet, draft/cancelled grey |
| Charts | Blue series first (Non-COD), orange second (COD) |

Every pair meets 4.5:1 for text (3:1 for icons); status is never colour alone.

## 8. Beranda below 1024 px (DEC-340, replaces the blue hero of DEC-278 §3 and DEC-279 §1)

```
┌──────────────────────────────────────┐
│ Halo, Bu Lihat · Diperbarui 14.05    │
│ Beranda                              │
│ [7 hari terakhir ▾]                  │  (Kasir: three counts, no money)
│ ┌ Perlu dikerjakan ───── 4 antrean ┐ │
│ │ [● Mendesak 3][Hari ini 1][Menu…]│ │  chips switch one list in place and count queues
│ │ ⚠ Klaim belum diajukan  1 [Buka›]│ │  56 px tappable rows
│ └──────────────────────────────────┘ │
│ Ringkasan periode                    │
│ ┌ Kiriman ───────┬ Tercatat dibayar ┐│
│ └────────────────┴──────────────────┘│
│ [Belum dibayar][Saldo aman][Estim…]▸ │  swipeable rail
│ [Kiriman Satuan][Paket Massal][Cek…]▸│  shortcuts, one row, 44 px
│ Grafik pengiriman · Kiriman terakhir │
└ Beranda · Kiriman · ( + ) · Tiket · Menu
```

- One overlay layer at most (DEC-260): the chips switch the list in place.
- The chart is drawn directly; a tap opens the figures of that hour, day or week under the legend.
- Tablets (768–1023 px) use the desktop page header, without shortcuts; the three queues are stacked.
- A Kasir never sees money here (server projection unchanged).
