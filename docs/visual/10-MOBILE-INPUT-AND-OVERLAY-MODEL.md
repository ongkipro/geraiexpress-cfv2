# 10 — Mobile Input & Overlay Model (DEC-260)

Owner review 2026-12-05 on an iPhone: "every small input opens a popup and it is not precise". A whole-app scan at
390 px (32 Gerai pages, sign-in pages, the Super Admin console, 20 scripted input flows) confirmed it: area fields,
new contacts, packing and the period filter each opened their own layer, a contact sheet stacked a full-screen area
search on top, and fixed layers above the iOS keyboard caused the scroll and pan glitches of TASK-719…722. This
document is the rule every Gerai workspace phone screen (< 768 px) follows. Desktop keeps its popovers unless a shared component
changes with it. Scope: the Gerai workspace (`app.`); the Super Admin console on phones is read-only monitoring
(visual 07 §2) and keeps its header until a later task applies §1.6 there.

## 1. Rules

1. **Inline by default.** Tapping a field edits it where it is. A field never turns into a new layer.
2. **An overlay only for:** (a) confirming a risky action (`AlertDialog`: cancel, delete, pay, rotate key); (b) global
   navigation (`Lainnya` sheet, ⌘K search); (c) print and preview tools; (d) a separate task that cannot live on the
   page. **Never two layers at once.**
3. **Choice control by size:** ≤ 6 options → chips or a segmented control (all visible, prices on the chip); 7–15 →
   the platform `<select>` (iOS wheel / Android list); server data → a search field whose results render **in the
   page flow directly under it**, never in a floating popup.
4. **Keyboard:** on focus a search field scrolls to just below the header so its results fit above the keyboard; no
   `position: fixed` layer is shown while the keyboard is open.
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
| B. `/kasir` new sender / recipient | full-screen sheet; area search stacked on it | form unfolds inside card 1 / 2, `Simpan & pakai` |
| C. Area field (all forms) | full-screen search on every tap (TASK-719) | §1.3–1.4 in-flow results |
| D. Weight, packing | `Select` popup over the next fields | packing: chips with the price (≤ 6), else the platform `<select>`; weight was already inline (number + gram/kg toggle) |
| E. `/kiriman` list | search squeezed to 48 px; 4 filter rows; 24 px INV link | full-width search, the period `<select>` (§2 F), `⋯` for bulk actions, whole card is the target |
| F. Period filter | bottom sheet: presets + calendar + dates + `Terapkan` | platform `<select>` of presets with their dates (8 choices, §1.3); `Tanggal tertentu…` unfolds two native date inputs that apply once valid |
| G. `/kiriman/:slug` | cancel reason and two cancel buttons always open | `Cetak Label` in the commit bar; `Batalkan kiriman…` folded (§1.7) |
| H. Pickup address | six ways to set the point | area + address + map with `Pakai lokasi saya`; manual coordinates folded |

## 3. Delivery

TASK-723 (rules, header, list search, targets, wrapping) → TASK-724 (C, D, F) → TASK-725 (B, E, G) → TASK-726 (H).
Each stage ships to staging and is checked on a real iPhone before the next.
