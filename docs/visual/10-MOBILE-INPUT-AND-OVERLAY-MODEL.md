# 10 — Mobile Input & Overlay Model (DEC-260)

Owner review 2026-12-05 on an iPhone: "every small input opens a popup and it is not precise". A whole-app scan at
390 px (32 Gerai pages, sign-in pages, the Super Admin console, 20 scripted input flows) confirmed it: area fields,
new contacts, packing and the period filter each opened their own layer, a contact sheet stacked a full-screen area
search on top, and fixed layers above the iOS keyboard caused the scroll and pan glitches of TASK-719…722. This
document is the rule every Gerai workspace phone screen (< 768 px) follows. Desktop keeps its popovers unless a shared component
changes with it. Scope: the Gerai workspace (`app.`); the Super Admin console on phones is a monitoring
layout with approvals and discount edits (visual 07 §2, DEC-290) and keeps its header until a later task applies §1.6 there.

## 1. Rules

1. **Inline by default.** Tapping a field edits it where it is. A field never turns into a new layer.
2. **An overlay only for:** (a) confirming a risky action (`AlertDialog`: cancel, delete, pay, rotate key); (b) global
   navigation (`Menu` sheet; the ⌘K search dialog from 768 px up — below 768 px the menu search is a page in the
   document flow that replaces `<main>`, nothing fixed for iOS to pan or scroll behind, TASK-727); (c) print and preview tools; (d) a separate task that cannot live on the
   page. **Never two layers at once.**
3. **Choice control by size:** ≤ 6 options → chips or a segmented control (all visible, prices on the chip); 7–15 →
   the shadcn `Select` (DEC-265: one layer, a list under its field; never the platform `<select>`); a date range → the
   shadcn `Calendar` unfolded in place with `Terapkan` (never `input type="date"`); server data → a search field whose results render **in the
   page flow directly under it**, never in a floating popup.
4. **Keyboard:** on focus a search field scrolls to just below the header so its results fit above the keyboard.
   While the keyboard is open nothing fixed sits over the fields: a page's bottom commit bar carries
   `data-commit-bar` and is hidden under `html[data-keyboard]`, set from `visualViewport` (unzoomed, visible area
   > 150 px shorter than the layout) — never from focus, so a keyboard closed without a blur brings the bar back; the
   bottom navigation is already gone on fields and INV pages; the contact sheet and other dialogs size themselves to
   the visible area (TASK-720), and so does every side / top / bottom sheet, scrolling inside it (print and reprint
   sheet included, TASK-728). Known gap: a browser that resizes the layout viewport for the keyboard (some Android setups) shows no difference, so
   its bar stays above the keyboard.
5. **One commit bar.** A screen that saves or issues something has one sticky bottom bar with the single primary; it
   replaces the bottom navigation.
6. **Phone header = four items:** menu, full page title, search, avatar. Scanning lives on `/kasir` (scan box) and in
   the sidebar quick actions; notifications and the operational status move into the account menu, and the avatar
   carries a dot when something needs attention. Menu rows are ≥ 44 px.
7. **Risky actions stay folded.** A destructive action shows as a text link (`Batalkan kiriman…`) that unfolds its
   reason field in place; the final confirmation is the overlay of rule 2a.
8. Targets ≥ 44 px, inputs 16 px, no `…` on a number or a status word (wrap instead).

## 2. Screens (concept mockups A–H, 2026-12-05)

| Screen | Before | Rule applied |
|---|---|---|
| A. Phone header | 7 items, title cut (`Kiriman S…`) | §1.6 |
| B. `/kasir` new sender / recipient | full-screen sheet; area search stacked on it | form unfolds inside card 1 / 2, `Simpan & pakai`; the container is kept as opened (no remount on rotation); checkout waits while it is open and the commit bar says so; `Batal` returns focus to `X baru` |
| C. Area field (all forms) | full-screen search on every tap (TASK-719) | §1.3–1.4 in-flow results |
| D. Weight, packing | `Select` popup over the next fields | packing: chips with the price (≤ 6), else the shadcn `Select` (DEC-265); weight was already inline (number + gram/kg toggle) |
| E. `/kiriman` list | search squeezed to 48 px; 4 filter rows; 24 px INV link | full-width search, one `Filter` button that unfolds in place (DEC-340; each choice applies at once, active filters are chips) with the period `Select` (§2 F), the movement filter as the shadcn `Select` (DEC-265), `⋯` (`Aksi lain`) for Paket Massal / Cetak Resi Massal / Ekspor CSV, whole card (padding included) is the target, `Tandai Lunas` above it |
| F. Period filter | bottom sheet: presets + calendar + dates + `Terapkan` | shadcn `Select` of presets with their dates (8 choices, §1.3); `Tanggal tertentu…` unfolds a one-month range `Calendar` in place (44 px days, a tap on a finished range starts a new one) with the chosen range and `Terapkan` (DEC-265) |
| G. `/kiriman/:slug` | cancel reason and two cancel buttons always open | `Cetak Label` in the commit bar; `Batalkan kiriman…` folded at every width (§1.7), `Tutup` folds it and clears the reason; once the parcel was handed over or moved, only a paid INV keeps a link, `Batalkan pembayaran…` |
| H. Pickup address | six ways to set the point | area + address + `Pakai lokasi saya` + a map that follows the area until a pin is set; map search, Google Maps paste and Latitude / Longitude folded behind `Cari alamat atau isi koordinat` (opens itself on a coordinate error) |

## 3. Delivery

TASK-723 (rules, header, list search, targets, wrapping) → TASK-724 (C, D, F) → TASK-725 (B, E, G) → TASK-726 (H).
Each stage ships to staging and is checked on a real iPhone before the next.
