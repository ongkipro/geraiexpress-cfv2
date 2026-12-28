# Admin Dashboard UI/UX Audit & Spec (2026-12-27)

Branch: `task-1227-admin-uiux` (from `main` `eaa73af3`)
Reference: `/home/pc/Projects/clinic-dashboard` (read-only craft/pattern reference; zero clinic branding, copy, gradients, or elevated shadows copied)
Contract: [`design/admin-contract.json`](../../../design/admin-contract.json) (DEC-239, DEC-277, DEC-278)

## 1. Before-Scan Baseline

Scanned **174** `(role × route × viewport)` combinations in real Chromium:
- **Pemilik (`app.`):** 28 routes/tabs × `{390×844, 820×1180, 1440×900}`
- **Kasir (`app.`):** 15 routes/tabs × `{390×844, 820×1180, 1440×900}`
- **Super Admin (`owner.`):** 15 routes/tabs × `{390×844, 820×1180, 1440×900}`

Already passing at baseline:
- Horizontal overflow (`overflowX > 1px`): **0 / 174**
- Header height (`!= 56px`): **0 / 174**
- Sidebar width (`1440 != 256px` or `820 != 74px`): **0 / 174**
- Button / input height violations (`[32,36,40]` desk, `>= 44` phone): **0 / 174**
- Table head height (`!= 40px`) & cell font (`!= 14px`): **0 / 174**
- Text floor (`< 12px`) & shadow blur (`> 3px`): **0 / 174**

## 2. Ranked Audit (Before)

| Priority | Scope | Route / Viewport | Measured Value | Target / Issue |
| --- | --- | --- | --- | --- |
| **P1** | Contract (`radius`) | All `Card` & `ShellBrand` monogram @ `820` (`99` hits) | `--radius-xl = calc(0.625rem * 1.25) = 12.5px` | Must be `12px` (`0.75rem`) per `admin-contract.json` allowed `[4, 6, 8, 10, 12]` |
| **P1** | Contract (`gradient`) | `pemilik`/`kasir` Beranda `MobileHero` @ `390`, `820` (`4` hits) | `bg-linear-to-br from-primary to-brand-deep` | Solid `bg-primary` (gradients forbidden outside `[data-map-surface]`) |
| **P2** | A11y / SVG | `pemilik` Beranda @ `820`/`1440`, `superadmin` Ringkasan @ `390`/`820`/`1440` (`5` hits) | Recharts `<svg>` missing `aria-hidden` | Mark chart SVG `aria-hidden` (`ChartContainer` holds `role="img"` + hidden data table) |
| **P2** | Anatomy / Layout | `superadmin` `/tarif` @ `1440` | Action buttons wrap underneath the `h1` description | `PageHeader` text block needs `min-w-0 flex-1` + `max-w-[65ch]` so actions stay right-aligned |
| **P2** | Anatomy / Layout | `pemilik` `/kiriman` @ `390` | `...` overflow button wraps onto its own blank row under `h1` | Pass `inlineActions` on phone so `...` aligns beside `Kiriman` (~52px saved) |
| **P2** | Anatomy / Layout | `pemilik` `/kiriman` @ `1440` | Search input truncates placeholder at `"nama, a"`; `Semua pergerakan` drops alone to row 2 | Give filter bar clean deliberate layout without ragged single-item wrap |
| **P2** | Anatomy / Layout | `superadmin` `/gerai?tab=direktori` @ `1440` | Search input sits isolated in card header above chips | Move search input into toolbar row alongside status filter chips (matches `/tarif`) |
| **P2** | Interaction / Motion | Shared `theme.css`, `button.tsx`, `data-table.tsx`, `pagination.tsx` | No motion tokens, no `@media (hover: hover)` gating, no `0ms` instant press, no `prefers-reduced-motion` guard | Adopt CSS-first motion & tactile press tokens from clinic-dashboard (no new deps) |
| **P2** | Focus / Reading | `theme.css` | `scroll-margin-top` defaults to `0px`; no `text-wrap: pretty` or `65ch` prose limit | Set `scroll-margin-top: max(72px, var(--sticky-offset, 0px))` for 56px sticky topbar; add `text-wrap: pretty` & `65ch` cap |
| **P3** | Copy Restraint | `superadmin` `/gerai`, `/sistem`, `/pengawasan`, `/tarif`; `pemilik` `/kontak/pengirim`, `/kontak/penerima` | Boilerplate subtitles restating tab labels or obvious button actions | Trim redundant text while preserving all timestamps, read-only notes, warnings, money & policy wording |
| **P3** | Icon Scale | Shared `svg` scan (`16x16`: 1597, `17x17`: 808, `14x14`: 284, `20x20`: 239, `18x18`: 202, `24x24`: 59) | Lucide stroke mix: `2px` (3130), `1.75px` (59), `3px` (6), `1px` (5) | Standardize two-tier optical scale: `2px` for `14–20px` UI icons, `1.75px` only for `24px` empty-state display icons |

## 3. Compact Admin UI/UX Spec

### Spacing & Ruler Grid
- **Outer main padding:** `px-4 pt-5` (`390`), `px-6 pt-6` (`768+`), `px-8 pt-6` (`1280+`); `pb-8` (`pb-[calc(6rem+env(safe-area-inset-bottom))]` on phone pages with bottom bar).
- **Vertical section rhythm:** `gap-4 md:gap-5` (`16px` phone / `20px` tablet+desktop).
- **Page header:** `h1` (`20px` phone / `24px` desk, `tracking-[-0.02em]`), `mb-5` (`20px`), `min-w-0 flex-1` on text block with `max-w-[65ch]` on descriptions.
- **Cards (`SectionCard`, `Panel`, `MetricCard`):** `--radius-xl: 0.75rem` (`12px`), `1px solid #e4e4e7`, `p-4 md:p-5` (`16px`/`20px`), zero elevated shadows.

### Control Heights & Breakpoints
- **Header:** `56px` at all widths (`390`, `820`, `1440`).
- **Sidebar:** `256px` expanded (`>= 1024px`), `74px` collapsed icon rail (`768–1023px`), Sheet drawer (`< 768px`).
- **Desktop / fine pointer:** Buttons `[32, 36, 40]`, inputs/selects `[36, 40]`, table head `40px`, table row `48px`.
- **Phone (`390`) & `@media (pointer: coarse)`:** Minimum `44px` target side on controls; `16px` minimum font on inputs/selects/textareas to prevent iOS zoom.

### Type & Colour Roles
- **Type:** `16px` root (`Ukuran Teks` scales root rem `112.5%`/`125%`), `14px` body/table/desk inputs, `12px` strict floor, `tabular-nums` on every figure/money/weight/date, `text-wrap: pretty` on `main p`.
- **Colours:** Strictly light (`color-scheme: light`); primary Mengantar blue `#2E47BA` (hover `#24399A`, tint `#EEF1FB`), zinc ink `#18181B`, muted `#68686F`, border `#E4E4E7`, input border `#8E8E98`, canvas `#FAFAFA`. Semantic pairs (`safe`, `warn`, `danger`, `pickup-warn`) always paired with glyph/text. Zero gradients outside `[data-map-surface]`.

### Motion & Interaction (CSS-first, zero new deps)
- **Tokens (`theme.css`):** `--t-hover: 150ms`, `--t-release: 180ms`, `--t-glide: 200ms`, `--t-arrive: 200ms`, `--ease-out: cubic-bezier(0.22, 0.8, 0.36, 1)`.
- **Pointer hygiene:** Hover fills wrapped inside `@media (hover: hover)` so touch screens avoid sticky hover states.
- **Tactile press:** `transition-duration: 0s` on `:active`, releasing over `--t-release` with `--ease-out` (no `scale` transform on buttons so mobile `getBoundingClientRect().height` stays strictly `>= 44px` at every millisecond). Hover micro-glide (`translate-x-0.5`, `150ms`) on `WorkCard` row chevrons inside `motion-safe`.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` collapses transitions/animations and removes transform motion.

## 4. Panel 1 Hand-Off Findings (Untouched)

The following files belong to Panel 1's active review branch and were **not edited** here:
- **`apps/web-app/src/routes/index/owner-home.tsx`:** On `1440px`, the 6-column `Ringkasan periode` strip shows `"Belum sinkron"` at `24px` bold wrapped across 2 lines beside 5 concise numeric metrics, doubling row height and visual weight. Recommend compacting text-state KPI values (`Belum sinkron` → `text-lg leading-snug` or `—` with caption `"Belum sinkron"`).
- **`apps/web-app/src/routes/kasir/multi/page.tsx`:** Contains 3 long instructional paragraphs (`91–365` chars) for CSV/XLSX template rules. Consider keeping rules compact in a collapsible `<details>` or tighter table summary while preserving all COD/limit warnings.
- **`apps/web-app/src/routes/keuangan/` & `apps/web-owner/src/routes/sistem/audit.tsx` & `gerai/detail.tsx`:** Not modified; no overflow or control-height violations observed in the scan.
- **`apps/web-app/src/routes/pengaturan/mengantar/` & `printer/page.tsx`:** Not modified.

## 5. After-Scan Delta (174 Combos)

| Check | Before | After |
| --- | --- | --- |
| Horizontal overflow (`> 1px`) | 0 | **0** |
| Header height (`!= 56px`) | 0 | **0** |
| Sidebar width (`1440 != 256` / `820 != 74`) | 0 | **0** |
| Button / input height violations | 0 | **0** |
| Table head (`!= 40px`) / cell font (`!= 14px`) | 0 | **0** |
| Text floor (`< 12px`) / shadow blur (`> 3px`) | 0 | **0** |
| Border radius outside `[4,6,8,10,12]`+pill | 99 (`12.5px` `--radius-xl`, plus `2px` `SidebarMenuSubButton`) | **0** |
| Gradients outside `[data-map-surface]` | 4 (`MobileHero`) | **0** |
| Decorative / chart SVGs missing `aria-hidden` | 5 (Recharts `<BarChart>`) | **0** |

Verification commands run in `admin-uiux`:
- `pnpm typecheck && pnpm lint && pnpm build && pnpm security:bundle-audit`: **PASS** (313 files, 0 source maps, 0 secret literals).
- `e2e/konsol-sistem.spec.ts` (`phone-390`, `desktop-1280`): **8 passed, 0 failed** (after removing button `scale: 0.98` which caused transient `43.75px`/`43.85px` box readings during release).
- `e2e/admin-shell.spec.ts` (`tablet-768`): **2 passed, 13 skipped (viewport-scoped), 0 failed**.
- Earlier pass (before removing button `scale: 0.98`): `e2e/admin-shell.spec.ts`, `dashboard.spec.ts`, `beranda.spec.ts`, `kiriman.spec.ts`, `konsol-gerai.spec.ts` (`phone-390`, `desktop-1280`) passed with **53 passed, 15 skipped, 2 failed** (both failures were the `konsol-sistem.spec.ts` phone target heights fixed and re-verified above).
- Screenshots: `/tmp/admin-uiux-1227/before/` and `/tmp/admin-uiux-1227/after/` (with `metrics.json`).

## 6. Round 2 — Bold Visual Hierarchy & Interactive Controls

Rebased onto `origin/main` (`3dfd5217`) on branch `task-1227-admin-uiux`.

### Visible Changes
1. **2-Tier KPI Summary Hierarchy & `"Belum sinkron"` Fix:**
   - `work-cards.tsx` (`Figures`, `Figure`, `FigureRail`), `owner-home.tsx`, `counter-home.tsx`: Promoted primary figures (`Kiriman`, `Tercatat dibayar` for Pemilik; `Kiriman hari ini`, `Belum dibayar hari ini` for Kasir) into a `28px` white hero row above a calm `bg-slate-50/60` secondary row; non-numeric states (`Belum sinkron`, `Menunggu`) render compactly as `• Belum sinkron` / `• Menunggu` (`text-sm text-muted-foreground`) instead of wrapping at `24px` bold. Every linked metric carries a hover-gliding right chevron (`aria-hidden`). Zero `[data-slot="card"]` nodes in `Figures` and zero money figures on Kasir.
   - `components/admin/page.tsx` (`MetricCard`) & `web-owner/src/routes/index/page.tsx`: Super Admin `Ringkasan` splits into 2 primary (`Gerai aktif`, `Kiriman hari ini`) + 2 secondary (`Pengajuan perlu ditinjau`, `Kesehatan sinkron & relay`) cards inside one framed panel.
2. **`Perlu dikerjakan` & `Perlu perhatian` Real Action Queues:**
   - `work-cards.tsx` (`WorkCard`, `MobileWork`): Live priority count summary pills in the header (`N mendesak`, `N hari ini`, `N menunggu`), framed priority columns (danger tint when `Mendesak > 0`), dashed `"Tidak ada"` empty states, bordered one-tap action cards with `Buka ›` pill (`aria-hidden` to preserve exact link names), and a green all-clear banner with direct `Buat Kiriman` CTA when empty.
   - `web-owner/src/routes/index/page.tsx`: Left severity border accent (`danger`/`warn`) and hover-highlighting action pill (`Tarif ›`, etc.) on `Perlu perhatian`.
3. **Interactive Chart (`components/admin/bar-chart.tsx`):**
   - Clickable series toggle pills (`Non-COD N`, `COD N`, keeps at least 1 active), real sparse-data summary strip (`Total`, `Aktif X/Y hari`, `Puncak`), subtle bar track background (`#f4f4f5`) and `[0, max(4, ceil(max*1.15))]` domain so sparse 7/14-day plots look intentional, desktop hover tooltip, and click/tap inline day readout (`[data-chart-selected]`) with close button.
4. **Lists (`routes/kiriman/index/page.tsx`, `routes/kiriman/peek.tsx`, `web-owner/src/routes/gerai/index.tsx`):**
   - Phone `390px`: Collapsed 4 stacked filter rows into 1 compact `Filter` button (+ active count badge) + horizontally scrollable active-filter chip strip, opening a bottom `Sheet` (`Filter kiriman`, `Reset`/`Terapkan`). First shipment card now fits cleanly in the first phone viewport.
   - Desktop/tablet `md+`: Sticky filter toolbar beneath the `56px` topbar with `Reset filter`, active-preview row highlight (`rowClassName` on `DataTableShell`), sticky right quick actions (`Lihat` preview + `Buka halaman penuh` icon link), and a top tinted courier/due summary panel inside `KirimanPeek` (zero payment/cancel/print actions inside preview).
   - Super Admin `Direktori Gerai`: Sticky filter bar + right-aligned `Detail →` quick-action button.
5. **Collapsed `kasir/multi` Rules (`routes/kasir/multi/page.tsx`):**
   - Kept the mandatory `Nilai Barang` warning (`Rp1.000–Rp10 jt` for Non-COD Anteraja/Pos/SPX) and all COD/file/row warnings visible; collapsed the 13-column template list into an interactive `<details>` disclosure with scannable column pills.

### Round 2 Verification
- **Contract scan (18 combos across `390`, `820`, `1440`):** **0 violations** (`overflowX`, `headerHeight`, `btn`, `input`, `tinyText`, `radius`, `gradient`, `svgNoAria`).
- **Build & static gates:** `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm security:bundle-audit` (**PASS**, 314 files, 0 source maps, 0 secret literals).
- **Playwright E2E (`heavy-run --lock geraiexpress-cfv2-env --repo-slots 1`):**
  - First pass (`beranda`, `dashboard`, `kiriman`, `kiriman-peek`, `bulk`, `admin-shell`, `konsol-gerai`, `konsol-sistem` on `phone-390` + `desktop-1280`, plus `admin-shell` on `tablet-768`): **65 passed, 17 skipped, 4 failed** (all 4 were tiny selector/a11y regressions fixed cleanly: `aria-hidden` on `FigureRail` icon+chevron row, count badge moved sibling to `<h3>` in `WorkCard`, external link `aria-label="Buka halaman penuh"` in `kiriman/index/page.tsx`).
  - Re-run after fixes (`beranda.spec.ts`, `kiriman-peek.spec.ts` on `phone-390` + `desktop-1280`): **11 passed, 3 skipped, 0 failed**.
- **Screenshots:** `/tmp/admin-uiux-r2/before/` and `/tmp/admin-uiux-r2/after/` (plus 4 interactive state captures: `interactive-chart-tooltip-1440.png`, `interactive-kiriman-peek-1440.png`, `interactive-kiriman-filter-sheet-390.png`, `interactive-kasir-multi-rules-1440.png`).

## 7. Round 3 — Staging Readiness (`origin/main` `46b70d5a`, Mobile Beranda 390, Tablet 820 & Full E2E)

Merged `origin/main` (`46b70d5a`) cleanly into `task-1227-admin-uiux` (`26b599a8`, zero conflicts, zero `/masuk` changes).

### Visible Changes
1. **Mobile Beranda (`390px`) redesigned (`work-cards.tsx`, `owner-home.tsx`, `counter-home.tsx`, `types.ts`):**
   - Replaced the tall blue duplicate-KPI `MobileHero` on Owner with a compact light header (`greeting · tenant · Diperbarui`, `h1`, full-width `PeriodFilter`); Kasir keeps a compact bordered 3-column count strip (zero money, zero gradient).
   - **`Perlu dikerjakan` moved FIRST** inside a framed white card with live count badge and compact unclipped `44px` chips (`Mendesak`, `Hari ini`, `Menunggu` — `chipsScrollDelta: 0` at `390px`).
   - **`Ringkasan periode` moved directly below `Perlu dikerjakan`**, fully visible above the fixed bottom nav bar (`figBottom: 707 <= navTop: 779`): 2-column primary hero strip (`Kiriman`, `Tercatat dibayar`) above a horizontal snap-scroll secondary rail (`Belum dibayar`, `Saldo aman`, `Estimasi Laba`, `Laba Kas`; preserves `[12, 18]` label/value sizes on `Estimasi Laba`).
   - **`Pintasan`** tightened into a single horizontally scrollable `44px` chip row instead of a tall 2-row grid.
   - **`Grafik pengiriman`** renders directly on phones (`height={196}`) with zero extra `Tampilkan grafik` tap.
2. **Tablet (`820px`) & Super Admin / Kiriman polish:**
   - Removed duplicate `MobileHero` + `Shortcuts` on tablet `>= 768px` (clean `PageHeader` instead), switched `WorkCard` grid to `lg:grid-cols-3` (stacks cleanly at `820px` without truncating headings), and balanced `Figures` secondary strip into a 2×2 grid at `820px`.
   - `kiriman/index/page.tsx`: `md:min-w-48 lg:min-w-72` on search input so `820px` filter bar packs cleanly.
   - `web-owner/src/routes/index/page.tsx` & `gerai/index.tsx`: `inlineActions` on `PageHeader` (`Muat Ulang` beside `h1` at `390px`) and clean bordered volume link pills on `Ringkasan` (no dangling middot on wrap).
3. **E2E contract update (`e2e/beranda.spec.ts`):** updated the mobile chart assertion to expect `Grafik pengiriman` visible directly without clicking `Tampilkan grafik`; all other assertions kept intact.

### Round 3 Verification
- `pnpm typecheck`: **exit 0**
- `pnpm lint`: **exit 0**
- `heavy-run ... pnpm build`: **exit 0**
- `heavy-run ... pnpm security:bundle-audit`: **PASS** (`315 file(s), 0 source maps, 0 secret literals`)
- **33-combo rendered walker (`390`, `820`, `1440` across Pemilik, Kasir, Super Admin):** `overflowX: 0`, `headerHeight: 56`, `tinyText: 0`, `gradients: 0`, `badRadius: 0`, `svgNoAria: 0`; on `pemilik-beranda-390`: `workBeforeFig: true`, `figAboveBottomBar: true`, `chipsFitWithoutScroll: true` (`chipsScrollDelta: 0`), `chartVisibleDirectly: true`, `estLabelValueSizes: [12, 18]`.
- **Full 9-spec Playwright E2E (`heavy-run`, `phone-390`, `tablet-768`, `desktop-1280`):** **99 passed, 39 skipped, 0 failed** (4.9m).
- **Screenshots:** `/tmp/admin-uiux-r3/before/` and `/tmp/admin-uiux-r3/after/`.

## 8. Round 4 — Answers to the Review of 2026-12-28 (merged with `main` `ff16b0b2`)

This round replaces what sections 6 and 7 say about the sticky toolbars, the phone filter sheet and the count pills.

- **Chart selection:** the tapped column comes from its place on the x axis, and the choice is kept as the bucket itself.
  Recharts' `activeTooltipIndex` is one event behind on touch, and its bar index skips bars of 0. The summary names the
  real unit (`jam`, `hari`, `minggu`). The chart SVG is no longer a keyboard stop; the hidden table carries the data.
- **Kasir steps:** `main *` has its `--sticky-offset` scroll margin back, so a step heading lands below the sticky bars.
- **Kiriman filters:** on phones they unfold in place under `Filter` (DEC-260), each choice applies at once and `Selesai`
  folds the panel. All active filters are visible chips. `Reset` keeps the search text. The desktop and tablet toolbar,
  and the one of Direktori Gerai, are not sticky: they covered the focused row.
- **Perlu dikerjakan:** no sum per column or in the header, because one INV can stand in two queues.
- **Side panel:** courier, resi, amount and payment state are shown once, at the top.
- **Tests:** `beranda.spec.ts` (tap and period change), `admin-shell.spec.ts` (step heading, also at 768),
  `kiriman-peek.spec.ts` (phone filters, toolbar). The chart, step and toolbar tests fail on `38036f48`, the merge
  before this round.

**Open, owner:** the phone and tablet Beranda without the blue hero and with the queue first reverses DEC-278 §3 and
DEC-279 §1. It needs a new decision, with visual 10 and 11 updated, before this branch joins `main`.
