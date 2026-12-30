# DESIGN.md — GeraiExpress v2 signed-in workspace

Surface: admin
Brief: `design/brief.md`. Size contract: `design/admin-contract.json` (**desk**, DEC-239 — volum-default / AdsBookCMS / TokoPhi scale). Full tokens and wireframes:
`docs/visual/01` (tokens), `docs/visual/07` (shell and page inventory), `docs/visual/02`, `05`, `06` (bodies).

## Direction

Picked-by: owner (Ongki), 2026-11-14 — **Direction A**: system UI font stack, Mengantar blue `#2E47BA` on clean white,
8 px radius (prototype `?dir=a`). Rejected: B (Inter webfont, same blue — near-identical look for an extra font
download) and C (Geist + teal — loses the Mengantar-network identity). Gate evidence: `design/evidence/prototype-gates.md`.

- Surface/job: shop owners 35–55+ and counter staff serving a waiting customer; they decide price, courier and
  payment in under 45 s and must trust money numbers.
- Feel: calm, legible, exact. Motion: subtle (state feedback only).
- References: `design/refs/` — shadcn `dashboard-01` and `sidebar-07` (shell, sidebar, data table), Polaris
  resource index (tabs over a list, 16 px body on phones). Transfer: composition and density only.
- Won't do: text below 12 px (12 is the floor for labels and captions, DEC-239), icon-tile KPI cards, gradients/glass, card-in-card, more than one primary per screen,
  English UI strings, locked browser zoom.

### Composition contract

- C1: desktop shell (DEC-239) = white 256 px sidebar: brand mark + name/domain, quick-action row (`+ Kiriman Baru` +
  Scan QR) on Gerai, menus grouped `UTAMA · OPERASIONAL · ADMINISTRASI` (Super Admin `PLATFORM · TATA KELOLA · SISTEM`)
  with a left accent bar on the active item, `Buat Pengiriman` and `Kontak` as Collapsible trees with dot sub-items
  (DEC-237), and a status block at the foot (Shift + label format; Super Admin: environment + TOTP). White 56 px topbar inside the page panel (DEC-277):
  trigger + breadcrumb (navigation only), `⌘K` command pill (jump to any menu or task), page actions, and the account
  chip at the right (profile, Ukuran Teks, bantuan, Keluar). The page owns its single `h1` (`PageHeader`); DEC-277 inset
  shell: the sidebar sits full height on the `#FAFAFA` canvas, the page is one white rounded panel (1 px border, no
  shadow) holding the topbar; content max 1440 px (`none` in wide mode); icon rail 74 px (56 + gutter). Super Admin uses the same
  `AdminShell` (DEC-236).
- C0: one kit for both consoles (DEC-236): `apps/web-app/src/components/admin/` — `PageHeader`, `SectionCard`,
  `Panel`, `ItemList`, `MetricCard`, `StatusBadge` (dot + label), `CalloutAlert`, state blocks, `DataTableShell`,
  `AdminBarChart`, `CheckboxField`, `ChoiceGroup`; Sonner for toasts. No hand-rolled cards or controls.
- C2: phone shell = 64 px header (four items, C11) + 64 px bottom bar with a center `＋`; POS (`/kasir`, `/kiriman/:slug`) replaces the
  bottom bar with a sticky checkout bar; the menu opens as a Sheet with the same tree (visual 07 §1.3).
- C3: list pages = title → in-page tabs with counts → filter bar → table; phones, and any card narrower than 38 rem,
  show the same rows as a stacked list; secondary columns need 56 rem of card (visual 11 §4).
- C4: POS = two columns at ≥ 1024 px (fluid inputs left; sticky `Ringkasan & Pembayaran` right, 352 px wide, 392 px at ≥ 1280 px); single column on phones;
  one primary issues without leaving `/kasir` (DEC-237).
- C5: dashboard (owner) = period filter: presets + calendar range (default 7 hari terakhir, visual 08 §1) → one strip of
  6 KPI tiles (Kiriman, Tercatat dibayar, Belum dibayar, Saldo aman, Estimasi Laba, Laba Kas — the two profits never
  summed) → chart beside `Perlu tindakan` (one row per open queue) → recent shipments beside courier performance →
  top senders + sources; Kasir home has no money totals.
- C7: KPI tile (TokoPhi `kpi-tile`) = 12 px muted icon + label, delta pill right (glyph + word, never colour alone),
  24 px bold tabular figure, one 12 px caption.
- C8: POS rows (DEC-239) = compact selectable courier rows (radio, whole row is the hit area, ~56 px: dot, courier mark,
  service + medal, ETA · billable kg · rule hint, price right); payment = 2×2 grid, never a 3 + 1 wrap.
- C6: settings (DEC-240, TokoPhi) = one framed white `Card` rail 260 px (group labels, icon tile + title + one-line
  subtitle rows; no summary card, DEC-243) beside a flush-left `max-w-4xl` column of `SectionCard`s with 2-col form
  grids; switches as `ToggleRow` (title + helper left, Switch right); `/pengaturan` opens the first section on desktop
  and is a grouped directory on phones; never a row of horizontal tabs.
- C10: topbar (DEC-243) = 3-column grid on desktop (breadcrumb · fixed-track search · utilities + account chip); the
  search never moves between pages; popovers stay compact (date range ~640 px, 31 px day cells).
- C11: phone input & overlay model (DEC-260, `docs/visual/10`) = inline by default, at most one overlay layer (risky
  confirm, navigation, print, separate task); choices ≤ 6 as chips, 7–15 native `<select>`, server data a search
  field with results in the page flow; phone header = menu · title · search · avatar; risky actions folded in place.
- C9: sidebar taxonomy (DEC-241) = a menu per job, a sub-tree per screen of that job (tab-backed children active only
  on their tab); settings pages never appear in the main sidebar.

## Tokens

### Colour
DEC-365 (visual 11 §7) widens this: tinted canvas, card heads and figure cards, one meaning per colour, one marker stroke per view.
Mengantar blue, light only (DEC-222) on the DEC-277 volum-admin surfaces: canvas `#FAFAFA` shared by the sidebar;
page panel, topbar (`white/95` + blur) and cards white with `#E4E4E7` hairlines, no shadow, radius 10 px; zinc ink
`#18181B`, muted `#68686F`, inputs `#8E8E98` (`slate-*` utilities remapped to zinc in `styles/theme.css`). DEC-278
brand-blue layer: accent `#2E47BA` (hover `#24399A`), tint `#EEF1FB` for the active nav row, active tab, selected chip
and figure icon tiles; status chips tinted (green / blue / amber / red / violet / grey, `statusColour`); Beranda queue
columns red / blue / violet; chart Non-COD `#2E47BA`, COD `#E07A2F`
(always with legend). `color-scheme: light`; no dark palette at launch.
Status pairs as in `docs/visual/01` §2 (safe, warn, danger, pickup-warn).

### Type
System UI stack (`-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif`); mono only for INV,
AWB and thermal preview. Desk scale (DEC-239): 12 (labels, captions, table heads uppercase, badges — the floor) · 14
(body, inputs, buttons, sidebar, table cells) · 16 (card titles) · 24 (page title `h1`, KPI figures, bold tabular). On
phones inputs stay 16 and every control 44 px; controls 36 px on desktop (buttons 32/36/40, inputs 36/40), table head 40, rows 48.
`tabular-nums` for money and weights. User text size: 100 / 112 / 125 % via root rem.

### Radius
6–8 px controls, 10 px (`rounded-xl`) cards and panels, 8 px courier rows and menus; full radius for avatars, status
dots, delta pills and count badges.

### Spacing
Base 4 px; page sections stack with `gap-4 md:gap-5` (16/20, one rhythm on every page); KPI tile 16/20 padding with 12 between groups and 4 inside a group; grid gap 10–12 (tiles) and 16–20
(cards); page padding 16 (phone) × 24–32 (desk), content max 1440 px (DEC-257). Charts: bars `maxBarSize 28`, radius 4, dashed
`#E2E8F0` gridlines, 12 px `#64748B` ticks, legend dots above the plot.

### Motion
Colour/opacity transitions ≤ 150 ms; none on scroll; reduced motion removes all transforms.

## Allow

allow: primary-actions — admin shell: the count includes the header, in-page tabs and segmented controls; never more than one filled primary per screen (visual 07 §1.1)
allow: nav-label — tab labels are the spec's business terms (`Pickup & Manifest`, `Mutasi Sync Mengantar`); shortening them breaks the menu contract in spec 06
allow: marker-count — status badges are per table row in operational lists; each is dot + text, neutral chip
allow: emphasis — `/panduan` steps: bold marks the exact label printed on a button or field, the thing the reader has to find on screen; a step that names two controls has two bold runs
allow: first-viewport-words — `/panduan` < 1000 px: the table of contents (15 topic links) sits right under the page head in two columns; at ≥ 1000 px it sits sticky beside the guide column, so the reader picks a topic immediately in the first viewport
allow: icon-overload — settings list on phones: a trailing chevron on every row is the platform cue that the row opens its own page (visual 08 §2.2); no icon tiles

## Direction — mini-site `<slug>.geraimitra.com` (TASK-501)

Picked-by: inherited from the accepted workspace direction A (owner 2026-11-14) + visual 03 §1 (owner-approved
wireframe). No separate owner pick was made for the public page; the independent visual verdict is pending
(final reviewer pass) → visual acceptance UNVERIFIED until then.
Surface/job: neighbourhood customers on a phone from a WhatsApp link or shop QR — "what does it cost, can I fill
this in at home, where is my parcel?"
Sections (in order): outlet name + address + hours + WhatsApp → three tabs (`Cek Ongkir`, `Kirim dari Rumah`,
`Lacak Paket`) → the active tab's form/result → `Kenapa kirim di …` (home only, background shift) → footer
`Didukung jaringan resmi GeraiExpress` + privacy link.
Type / color / shape: system stack; Mengantar blue `#2E47BA` for the one primary per page; white canvas, `#F7F9FC`
band; 6–8 px radius; no cards, no imagery (no owner photos exist yet — the outlet logo slot is reserved).
DEC-247B (released after the brand site) supersedes the surfaces: white-gallery tokens of visual 09 §6 (`#FFFFFF` canvas, `#F4F6FA`
borderless surfaces, floating white artifacts, hairlines only for open rows) with the gerai's own identity — outlet
logo from `/logo` or an initials monogram, initial-letter favicon, `Buka Peta`, enabled-courier strip, Reguler +
Kargo + P×L×T quotes, COD price revealed without reload, courier logo on `/lacak`.
### Composition contract
C1: SSR HTML + inline CSS < 35 KB; JavaScript only for the area search and the Turnstile widget.
C2: one column ≤ 640 px for forms on every width; header and tabs span the 960 px frame.
C3: anonymous tracking shows initials + district/city only; the 4-digit gate is the only way to the recipient name.

## Direction — brand site `geraiexpress.com` (DEC-245; hero & couriers 2026-12-26)

Picked-by: owner standing recommendation 2026-12-26 — **Etalase Gerai Hidup** (extends DEC-328). Full tokens, page map, SEO: `docs/visual/09-BRAND-MARKETING-DESIGN-SYSTEM-AND-SEO.md`.
Surface/job: shop owners deciding "is this worth signing up for and does it fit my counter?" — thirteen SSR pages incl. `/panduan`.
References: `design/refs/biteship.com` (elevated command widget + type hierarchy), `design/refs/majoo.id` (porcelain partner band + storefront depth), `design/refs/mengantar.com`, `design/refs/komship.id`, `design/refs/kasirpintar.co.id`, `design/refs/shipper.id` — never transfer fake counters, pop banners, floating WhatsApp, or clipped tickers.
Sections (home, DEC-342): header without a surface over the sky (DEC-343) → living first screen, `100svh` high (`h1`, one sentence, shop-name card, SVG gerai across 4 parts of day, one strip and one button, DEC-344) → "Berapa untungnya?" (rate check answers with the example profit) → static 9-courier band → street of six shops → "Begini cara kerjanya" (step block) → "Mulai Rp 0" → three questions → evening closing joined with the navy footer under the awning.
People and things: one SVG family (two older shopkeepers, one courier, counter objects, shops), `docs/visual/09` §9. No box inside a box, no line between sections, headings ≤ 6 words.
Dial: ENERGY 2 / RHYTHM 2 / MOTION 2 (transform & opacity only, zero blur > 8 px, static under reduced motion & no-JS).
### Composition contract
C1: SSR, no client framework, no cookies on apex. Inline JS is hashed; the one script file is `/tokoh.js` (DEC-342), which only answers a press. Hero form is a plain GET form (`app./daftar?nama=`) working without JS; `h1` and `.owner` paint immediately at full opacity.
C2: Real courier logos only, never recoloured or clipped, no horizontal scroll across 320–1440 px (`ul.mq-list` on `/`, `ul.klogo` on `/ekspedisi`); no invented customers, metrics, ratings, or counts (nine couriers, never `10+`).
C3: Titles 55–70 with ` - GeraiExpress`, descriptions 120–155, single `h1`, breadcrumbs on sub-pages.
C4 (`/panduan`): ≥ 1000 px sticky 232 px TOC beside reading column; below it 2-column contents on top.
C5 (`/panduan`): step numbers match `#C2410C` screenshot markers; ≤ 700 px loads 390 px capture (`-hp.webp`).

## Workspace additions (DEC-247B, released after the brand site)

- `<CourierLogo>` (`apps/web-app/src/components/admin/courier-logo.tsx`): the nine official courier SVGs at a fixed
  box size beside courier names (`/kasir`, `/kasir/cek-cepat`, `/kasir/layar-pelanggan`, `/pengaturan/ekspedisi`,
  `/kasir/cek-resi`), initials monogram for an unknown code; decorative (`alt=""`) when the name is already text.
- `installIndonesianValidation` at both SPA roots: constraint messages in Indonesian via `setCustomValidity`, so no
  English browser bubble can appear; forms with their own field errors keep `noValidate`.

## Direction — auth stage `app.geraiexpress.com` (`/masuk`, `/daftar`, DEC-326, DEC-327, DEC-333)

Picked-by: owner standing direction 2026-12-27 (extends DEC-326, DEC-327, DEC-333) — **Grounded 3-band auth column**.
Surface/job: shop owners and counter staff signing in or registering a gerai on `app.geraiexpress.com`; they must reach
and submit the form in one screen with clear orientation and zero empty-hole feeling under the fields.
Sections (column order): top brand bar (`[data-auth-bar]`, 48 px) → optional under-awning drawn scene below 960 px
(`<DoorStrip>` on Masuk when height ≥ 730 px, `<DaftarStrip>` on Daftar when height ≥ 890 px) → centred task form
(`[data-auth-col]` / `[data-auth-card]`) → grounded column footer band (`[data-auth-foot]`, soft `#F4F6FA` shift with
hairline top border, never `<footer>`, carrying `corner` navigation/help links, one verified step note on Daftar, and
`LegalLine`).
Type / color / shape: inherits Direction A tokens (`#2E47BA` primary, `#F4F6FA` footer band, `#E4E4E7` hairline, system
UI stack, 16 px phone inputs, ≥ 44 px phone/tablet targets, AA contrast).
Dial: ENERGY 1 / RHYTHM 2 / MOTION 1 (existing shutter/blueprint transitions only; zero motion under reduced motion).
### Composition contract
C1: `variant="owner"` stays a single quiet card centred with `m-auto`; Masuk keeps form right (`MasukArt` left) and
Daftar keeps form left (`DaftarArt` right) at ≥ 960 px.
C2: Form holds the active task only; secondary navigation (`Daftar Sekarang`, `Hubungi kami`, `Masuk`, `Kembali ke
Masuk`, `Keluar`), Daftar's verified one-line reassurance (`Rp 0`, instant activation, Mengantar custody), and copyright
legal links sit anchored in `[data-auth-foot]` across all breakpoints instead of leaving a hole beneath the fields or
vanishing below 840 px.
C3: Vertical centring uses per-flow/per-step `rem`-based CSS `pt` formulas so every non-360 size fits with zero page or
inner scroll (including a 65 px Turnstile challenge and one field error), Masuk keeps its `h1` fixed to the pixel across
pages and error states, and each Daftar step keeps its `h1` steady within the step while typing or toggling `Ubah`.
C4: `<DaftarStrip>` is an inline SVG built from `DaftarArt` shapes (no external image, no duplicate `data-auth-preview`
or `data-auth-slug` attributes, `aria-hidden`), shown only when height ≥ 890 px below 960 px.
C5 (DEC-335, owner 2026-12-27): below 640 px the column is a canopy (`[data-auth-bar]`: navy on Masuk, tinted grid on
Daftar) over a white sheet with a 24 px top radius; the form starts at the top of the sheet (C3 does not apply there),
the strips and the awning edge show only from 640 to 959 px, the foot band is white, and `WizardBar` is a rail of three
segments. Note: `docs/visual/concepts/mobile-auth-2026-12-27.md`. On tall phones (≥ 700 px / 43.75 em height, default text, no open keyboard), `/masuk` and `/masuk/kode` close that sheet snugly under their last button (20 px bottom radius, hairline) over `gx-tile` with the foot band anchored at the bottom, and fall back to the flush full-height sheet when space tightens (DEC-339).


