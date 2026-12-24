# Tasks — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2026-12-24

Open and in-progress tasks only, newest milestone first. Finished contracts move to `docs/archive/TASKS-*.md` and
leave one index line. Hard limit 50 KB (`~/.config/ai/policies/planning-artifacts.md`).

**Gate:** no `TASK-1xx` starts until `STATUS.md` records (a) the owner's M0 sign-off **and** (b) an APPROVE from the
independent review of the current M0 documents (TASK-006). Both are recorded (2026-11-15).

Every task: one primary requirement (`PR-*` from `PRD.md`) or accepted decision (`DEC-*`), risk class, explicit
paths, runnable `Done when`. Tenant-owned data always carries the tenant constraint: tenant resolved server-side
from membership; tenant in every cache/queue/storage/rate-limit key; a negative test (tenant A gets not-found on
tenant B's record).

---

## Done (archived verbatim — nothing deleted)

- **M0 (TASK-001..006):** all DONE 2026-11-15 → `docs/archive/TASKS-M0-2026-11-15.md`.
- **M1–M5 (TASK-101..599) + TASK-701, TASK-705, DEC-245..251:** all code-complete / CLOSED 2026-11-16..19 (final
  reviewer-carbon + GPT-6.1/6.2 Sol APPROVE; live on staging & production since 2026-11-18) →
  `docs/archive/TASKS-M1-M5-2026-11-25.md`.
- **TASK-601 (Partner relay in production):** DONE 2026-11-23 — Coolify `partner-relay` co-hosted on `99ribu-prod`
  (`149.28.129.53`, DEC-235), `RELAY VERIFY PASS 6/6`, production `relay-health` probe PASS (`BUILD-LOG.md`,
  `docs/runbooks/production-zones.md` §6).
- **TASK-763 (repository-wide completion pass, DEC-283 to DEC-289, R4):**
  BUILT 2026-12-24. Requirement: fix the findings of the 2026-12-24 UI/UX and feature audits that need no migration and
  no owner decision, and follow Mengantar Public API 2.3.2. Done when: `pnpm check` passes, Playwright passes on
  390/768/1280 and WebKit in hosted CI, and staging probes pass. Not built, needs the owner: price difference on a paid
  INV, restore RPC, media backup, Turnstile widget sync, deposit method, counter scale photo.
- **TASK-706..TASK-713 (2026-11-25 docs-refresh findings F1–F8, DEC-255) + Kasir UX & `pollStatus` auto-reconcile:**
  all DONE 2026-11-25 (`c1f3221..4d0bafc`, live 2026-11-26 in `b923860`, `claude` + `cx/gpt-6.2-sol` R4 APPROVE) →
  `docs/archive/TASKS-706-713-2026-11-26.md`.
- **TASK-714 (`/panduan` illustrated user guide, R2):** DONE & LIVE 2026-11-26 (`b923860`, staging `ccbb248e`, prod
  `c603faca`, hosted `ci.yml` `45802206472` green, SEO 11/11 0 fail 0 warn, `cx/gpt-6.2-sol` R4 APPROVE in
  `docs/review/panduan/`).

## Agent-ready (handoff 2026-12-24, in this order)

Follow `docs/WORKFLOW.md` §2. Line numbers are as of `345cd93`; search the symbol when they moved.

- **TASK-764 (scheduled production probes really run, DEC-288, R1) — OPEN:** `.github/workflows/probes-production.yml`
  (cron `13,43 * * * *`) is active, but had 0 runs at 2026-12-24 13:22 UTC, about an hour after it reached `main`.
  Done when: `gh run list --workflow probes-production.yml` shows a green `schedule` run. If none appears, find out why;
  a manual `workflow_dispatch` proves the script, not the schedule.
- **TASK-765 (`/panduan` registration screenshots, DEC-282, R0) — OPEN:** `apps/web-app/public/panduan/daftar-*.webp` were
  last committed 2026-12-09, before Masuk and Daftar became two pages (2026-12-20). Recapture desktop and phone with
  synthetic data. Done when: each image matches the current `/daftar` step and its text on `/panduan`.
- **TASK-766 (areas without pickup for couriers other than SiCepat, R4) — OPEN, research first:** the quote card shows
  drop-off for any courier with `unsupportedPickup` (`pricing/quote/service.ts:124`), but the issue path switches to
  `dropOff` only for SiCepat (`do/gerai-vault/index.ts:1805`), so SPX still books a pickup. Read the current Mengantar
  create-order docs: which couriers accept `dropOff`? Done when: a worker test in `test/dispatch` proves that the booked
  type equals what the card said, or, if the docs do not settle it, the question is under `Owner decisions`.
- **TASK-767 (`exceptions.test.ts` CI flake, R1) — OPEN:** the claim-expiry part (from line 147) sets a deadline one
  second ahead and depends on a real alarm. That is a suspect, not a proven cause. Done when: the cause is shown by a
  failing repeat, and 20 repeats pass under load without weaker assertions.
- **TASK-768 (audit record for a proof reprint, R2) — OPEN:** `POST /print` with `part: "proof"` is not counted as a label
  print (`api/app.ts:1145`). Check whether it leaves any audit row; if not, add one with actor and INV, without personal
  data. Done when: a worker test finds that row and the label print count stays the same.
- **TASK-769 (`TASKS.md` over its 50 KB limit, R0) — OPEN:** the file is above 60 KB because finished tasks still sit
  under `Open`. Move DONE entries verbatim to `docs/archive/` and leave one index line each. Done when: the file is under
  50 KB and no text is lost.

### Owner decisions (do not build before an answer)

- Who bears the difference when a paid INV can only be issued at a new price (DEC-285; today: void and record again).
- Restore procedure for a real gerai (R4). Today `restoreBackup` accepts only an empty `drill-*` object.
- A backup for uploaded media, for example a second bucket. Today there is none (`docs/runbooks/backups-and-restore.md`).
- Should a queued Paket Massal stop when its gerai is suspended? `bulk/service.ts` `consumeBulkBatch` reads no tenant
  status and no contract covers it. Suggested: stop, and leave the rows unissued.
- Retention for `invitations`, `known_devices` and `email_outbox` (`cron/prune/index.ts` keeps them on purpose).
- `Deposit Reseller` as a payment method: keep in the specs or drop. Discount edits on phones: visual 07 and DEC-244 differ.
- Counter scale or packing photo for weight disputes: build or remove from the specs.

### Owner actions (an agent cannot do these)

- TASK-604 courier pilot with real parcels, one real ticket round-trip, and one real cancel.
- `ALERT_WEBHOOK_URL` (TASK-602) and the repository secret `PROBES_ALERT_WEBHOOK_URL`.
- With Mengantar: the partner webhook secrets, and why one gerai's first order was refused five times (`STATUS.md` › Next 3).

## Open

- **TASK-749 (Beranda queue accuracy: tickets, claims, stuck by age, read time, INV jump, R2) — DONE 2026-12-19
  `c512003`, `46b8885`:** owner "Ya, kerjakan" (research 05 proposals 2, 3, 5, 6, 8). `Perlu tindakan` adds `Tiket perlu
  dibalas` and `Klaim sedang diproses` (Kasir: tiket), replaces `Tertahan > 48 jam` with `Tidak bergerak 2–4 hari` and
  `5 hari lebih` computed with the Kendala predicate (`last_provider_event_at`) and opened with `umur` on
  `GET /exceptions`, so each count equals its list; `Diperbarui HH.mm` on both Beranda headers and a re-read on tab
  return after 5 min; an INV typed in ⌘K opens Detail Kiriman (Cek Resi stays next). `do:migrate` now treats
  `UNKNOWN_TARGET` (object on the previous Worker version, seen on staging 2026-12-19) as a stale isolate to retry, not
  `recovery`. Checks: typecheck/lint 0; Workers analytics + do-migrate + exceptions 19/19; web unit 63/63; e2e
  kendala + admin-shell + tiket 18 passed / 24 skipped by design, new kendala case 4 passed.
- **TASK-762 (DEC-282 Masuk/Daftar without tabs + action audit, R2) — DONE 2026-12-20:** the pill switcher is gone; `/masuk` links Daftar and help under the form (`Butuh bantuan? Hubungi kami`), `/daftar` step 1 and the account step link `Sudah punya akun? Masuk`. Stepper: numbered discs with names under them and a line between, checks on done steps, `Kembali` below. Field errors clear when that field is edited (Masuk, all `/daftar` steps, OTP). `Ganti email` on the OTP screen opens the email field (it only returned to the filled row). Auth link-buttons and status discs use the action blue (they were indigo `primary`); status steps show checks; wizard buttons use a lucide arrow. Scratch action audit (not committed) clicked every control on Masuk, Lupa Sandi, Daftar 1–3, OTP (30 s resend, wrong then right code), Status, Keluar and log-in again at 390 and 1280, with a 44 px target check on phones (inline consent links exempt, WCAG 2.5.8). Independent diff-only review (agy Gemini): 1 valid P2 fixed (the address editor could unmount while typing) and covered in `auth-stage.spec.ts`; 1 finding already handled. Done when: typecheck + lint 0; e2e auth-stage/onboarding/auth/super-admin/brand + action audit 60 passed; one-screen fit kept at 390x844.
- **TASK-761 (sign-in and registration navigation, local benchmark, R2) — DONE 2026-12-20:** benchmark of 8 verified Indonesian products (Mengantar, majoo, Moka, Qasir, Olsera, Kasir Pintar, KiriminAja, Shopee Seller). Owner kept the gerai-first order (TASK-739). `/masuk`: `Belum punya gerai? Daftar Sekarang`, `Butuh bantuan?` (brand `/hubungi-kami`) and a Kasir hint under Email. `/daftar` step 1: live address check through public `GET /onboarding/slug` (per-IP throttle 60/min, like the area search; submit still re-checks), so a taken address no longer surfaces after the OTP; WhatsApp hint. Wizard: `Berikutnya: <step>` line. Step 3: the step 1 email as a filled row with `Ganti`; OTP `Kirim ulang` waits 30 s with a countdown, spam-folder hint. Arrows/checks in auth are lucide icons. Not done (need their own decision): phone-number login, Google sign-in, `Ingat saya`. The new public route is on the route-scan allowlist (`scripts/ci/route-scan-lib.mjs`, the first staging gate failed without it); diff-only review agy Gemini: APPROVE, no findings. Done when: typecheck + lint 0; worker onboarding 33/33; e2e auth-stage/onboarding/auth/super-admin/brand 58 passed; DEC-250 one-screen fit kept at 390x844; screenshots 390/1280 reviewed.
- **TASK-760 (DEC-281 meaning icons + page audit, R2) — DONE 2026-12-20:** icons on 96 cards/empty states across Gerai and Super Admin; hover response on linked figures; sentence-case group labels and payment chips; Paket Massal numbered step heads; pickup unpaid count amber; Notifikasi `Tandai Semua Dibaca` outline and only when unread; breadcrumb page name never truncated before its parent. Timeline event icons (`components/admin/event-icon.tsx`, unit test `event-icon.test.ts`) on Detail, peek and Cek Resi. Detail Kiriman step tracker rebuilt (vertical with notes on md+, stepper row on phones). Full-page audit of 23 Gerai pages at 390/768/1280: no horizontal overflow. Done when: typecheck + lint 0 (both apps), touched e2e green, audit screenshots reviewed.
- **TASK-759 (benchmark coverage on every Gerai list, R2) — DONE 2026-12-20:** freshness line + tab-return re-read on Kendala, Retur, Pickup, Kontak; side panel from Kendala/Retur rows; one `shipmentColour` map. Pengaturan form pages: N/A (no list). Kasir sticky progress keeps focus clear via `--sticky-offset` scroll margin (root scroll padding broke focus return to the topbar, `mobile-search.spec.ts:146`).
- **TASK-758 (DEC-280 Kasir progress + brand colour, R2) — DONE 2026-12-20:** `KasirProgress` and `StepTitle done`
  (`routes/kasir/index.tsx`, `quote-panel.tsx`), blue `Bayar di loket`, one-line breadcrumb parent
  (`components/admin/shell.tsx`). Also fixes a real race the TASK-757 staging gate caught (`mobile-search` phone,
  period list detached): on phones and tablets the Beranda hero (with the period control) now renders during loading
  too, so the open period list survives the data arriving (`routes/index/page.tsx`). Checks: typecheck/lint 0; new e2e
  `DEC-280: Kasir progress bar` (390/1280) pass; mobile-search, beranda, checkout, quote, pos-guards, customer-display,
  masking, admin-shell pass; screenshots 390/768/1280 reviewed. The staging gate at `ed09369` then failed
  `mobile-search` `Wilayah field` on iphone-webkit (trace: the tap landed while the empty gerai's contact lists swapped
  "Memuat …" for the taller empty state, moving `Penerima Baru` ~50 px — the known one-time shift in
  `rememberedRows`); the test now waits for the lists to settle, 15/15 on webkit/390/1280 after a fresh build. While
  the progress bar is sticky the page reserves its height as `scroll-padding-top` (focus never lands under it). TASK-757 staging gate failed on that race
  (nothing deployed); it ships with this task.
- **TASK-757 (DEC-277..279 polish, R1) — DONE 2026-12-20:** audit of every menu at 390/768 plus Super Admin. Icon tiles
  on every remaining `MetricCard` (Keuangan, Kontak detail, Super Admin Gerai, Pengawasan, Tarif, Diskon Gerai); Tiket
  `Perlu Dibalas` count amber and Kendala bucket counts red when non-zero; leftover DEC-239 shadows and `slate-200/85`
  borders removed (data table, Tiket panes, Status, customer display, Super Admin); hero and shortcut tiles kept within
  the 12 px radius contract; `design/admin-contract.json` header 56 px and sidebar 256/74 px; DESIGN.md colour/shell,
  visual 07 sketch and research 05 §7 updated. Sign-in pages keep their DEC-250 public palette. Checks: typecheck/lint 0
  (both apps); e2e beranda, tiket, kendala, keuangan, contacts, super-admin, customer-display, dashboard 25 passed;
  screenshots reviewed. `ui-audit check` not run: it cannot sign in to the admin pages.
- **TASK-756 (DEC-279 tablet Beranda + coloured MetricCard icons, R2) — DONE 2026-12-20:** `useIsTablet`
  (`hooks/use-mobile.ts`); tablet hero + 8-shortcut row for owner and Kasir (`routes/index/page.tsx`); the hero's period
  control keeps dark text; `MetricCard` icon tile (`components/admin/page.tsx`). Checks: typecheck/lint 0 (both apps);
  beranda + admin-shell + dashboard e2e 21 passed; screenshots tablet 768 / desktop 1280 of Beranda, Keuangan and Super
  Admin Ringkasan reviewed; full suite in the staging deploy.
- **TASK-755 (DEC-278 brand-blue colour layer + phone Beranda, R2) — DONE 2026-12-19:** tokens `brand-tint`,
  `brand-tint-strong`, `brand-deep`, `violet` (`styles/theme.css`); blue-tint active nav (`components/admin/shell.tsx`,
  `components/ui/sidebar.tsx`); tinted `StatusBadge` + `statusColour` (`components/admin/page.tsx`, `lib/status.ts`);
  coloured Kiriman tab counts; coloured `Perlu dikerjakan` columns and figure icons; phone hero, `Pintasan` grid, chip
  queue and figure rail (`routes/index/page.tsx`). Checks: typecheck/lint 0; beranda e2e rewritten for the phone
  composition (owner + Kasir, 390/1280) pass; admin-shell DEC-243/DEC-277 pass (DEC-243 ×3); screenshots at 390/768/1280
  reviewed; full suite in the staging deploy.
- **TASK-754 (DEC-277 volum-admin visual system, R2) — DONE 2026-12-19:** owner "Rombak UI/UX-nya admin dashboard pakai
  volum admin". Tokens (`styles/theme.css`: zinc surfaces, slate→zinc remap, radius 10 px, white page), inset shell
  (`components/admin/shell.tsx`, `components/ui/sidebar.tsx`: sidebar sticky full height on the canvas, topbar inside the
  panel, 56 px, content capped by `--shell-max-w`), segmented `MetricGrid` and Beranda figures, borderless-shadow cards,
  sentence-case table heads and sidebar labels; both consoles. The DEC-257 geometry e2e is rewritten for DEC-277 and the
  tablet rail measures 74 px. Checks: typecheck/lint 0; admin-shell e2e (DEC-277 + tablet rail) pass; screenshots of
  Beranda, Kiriman, Kasir, Keuangan, Tiket, Pengaturan, Super Admin at 390/768/1280 reviewed; full suite runs in the
  staging deploy.
- **TASK-753 (DEC-276 slice 2: list freshness, slug params kept as typed, R1) — DONE 2026-12-19:** owner "Lanjut
  staging". Kiriman list header shows `Diperbarui HH.mm WIB` and re-reads on tab return after 5 min (visual 11 §5);
  `?lihat=` and `?pilih=` are read raw (`rawParam`), so a numeric-looking slug such as `2e45678` stays a string (closes
  the TASK-752 lazy note); `wibClock` shared by Beranda and Kiriman. Checks: typecheck/lint 0; `lib/utils.test.ts` 2/2;
  e2e kiriman-peek + kiriman + print + beranda 13 passed / 10 skipped.
- **TASK-750 (DEC-276 Beranda "Perlu dikerjakan", R2) — DONE 2026-12-19 `6997713`:** e2e beranda + auth + tiket 14 passed / 4 skipped; screenshots 390/1280 reviewed. Gap: only the unpaid row's link target is asserted. Original requirement: `docs/visual/11` §3 — owner and Kasir Beranda
  lead with one `Perlu dikerjakan` card in three columns (Mendesak · Hari ini · Menunggu orang lain; stacked on phones,
  44 px rows), then one row of linked figures (no tiles), then chart (behind `Tampilkan grafik` on phones) and recent
  INVs; one-line empty states. Server payload unchanged (cashier projection kept). Allowed paths:
  `apps/web-app/src/routes/index/page.tsx`, `e2e/beranda.spec.ts` (new) or the existing Beranda cases. Done when:
  typecheck/lint 0; e2e at 390/1280 proves column order, every row's link target, no money text for Kasir, and the
  all-clear line; screenshots 390/1280 reviewed.
- **TASK-751 (DEC-276 shell: `+ Buat`, bell pop-over, `?` cheat sheet, phone bottom bar, R2) — DONE 2026-12-19 `109557d`, `1b8b528`:** phone bar renamed `Navigasi utama` (dashboard/tiket specs updated); Tambah Kontak goes to `/kontak/pengirim?tambah=1` (`/kontak` redirects and drops the query); Kasir sees the same five `+ Buat` entries (server gives it every key but `keuangan`); e2e admin-shell + dashboard + tiket + beranda 25 passed / 30 skipped; app entry +2.5 KB gzip. Original requirement:
  `docs/visual/11` §2. `+ Buat` menu (role-projected; Kiriman Satuan, Paket Massal, Cek Ongkir, Buat Tiket →
  `/tiket?buat=1`, Tambah Kontak → `/kontak/pengirim?tambah=1`), primary where `+ Buat Kiriman` was; bell pop-over of the latest
  8 from `GET /notifications` with `Tandai dibaca` and `Lihat semua`; `?` outside a field opens `Pintasan keyboard`;
  phone bottom bar (Beranda · Kiriman · + · Tiket with badge · Menu, ≥ 44 px, safe-area, hidden on deep routes and while
  a sheet is open). Allowed paths: `apps/web-app/src/{shell/app-shell.tsx,components/admin/shell.tsx}`, the `?buat=1` /
  `?tambah=1` readers in `routes/tiket/page.tsx` and `routes/kontak/`, `e2e/admin-shell.spec.ts`. Done when:
  typecheck/lint 0; e2e at 390/768/1280 proves menu entries per role, pop-over open/close with Esc and focus return,
  cheat sheet, bottom bar targets ≥ 44 px and not covering the last row of a list; existing shell cases still pass.
- **TASK-752 (DEC-276 Kiriman list: side panel, bulk bar, `Arti status`, R2) — DONE 2026-12-19 `7345efe`:** panel is a lazy chunk (2.3 KB gzip), INV link still opens the full page, row click / `↗` opens the panel; Cetak Massal opens on `Semua` with `?pilih` preselected; e2e kiriman-peek + kiriman + print pass; screenshots reviewed. A hand-typed numeric-looking slug is fixed in TASK-753. Original requirement: `docs/visual/11` §4. On
  ≥ 1024 px a row (click, `↗`, Enter) opens a 480 px right panel addressed by `?lihat=<slug>` (Back and Esc close it,
  focus returns to the row) with `Ringkasan · Riwayat` from the existing detail read and `Buka halaman penuh`; no
  payment/cancel/re-issue in the panel. Phones/tablets keep the full route. Row selection (checkbox, Shift-click range,
  rows with a resi only, max 50) shows a bottom-centre bar `N dipilih · Cetak Resi · ✕`; `Cetak Resi` opens Cetak Massal
  preselected via `?pilih=`. `ⓘ` in the Status head opens `Arti status`. Allowed paths:
  `apps/web-app/src/routes/kiriman/{index/page.tsx,peek.tsx,cetak-massal/page.tsx}`, `e2e/kiriman-peek.spec.ts` (new).
  Done when: typecheck/lint 0; e2e 1280 proves panel open/close/URL/focus and the bulk bar → Cetak Massal preselection;
  390 proves rows still open the full route; screenshots reviewed.

- **TASK-723 (DEC-260 mobile input & overlay model: rules, phone header, list search, targets, R2, owner directive
  2026-12-05):** DONE 2026-12-06; LIVE 2026-12-08 `3367edd` (staging `a38c27f`, Worker `5a45661f`). Requirement: the owner's iPhone review ("every small input opens a
  popup and it is not precise") and a whole-app 390 px scan (32 Gerai pages, sign-in, Super Admin, 20 input flows)
  showed no shared rule for when a phone input may open a layer. Fix (stage 1 of 4): DEC-260 and
  `docs/visual/10` (inline by default, one overlay layer at most, choice control by option count, four-item phone
  header, folded risky actions), DESIGN.md C11, visual 07/08 amended; phone header drops the QR, operational-status
  and bell icons (status and notifications move into the account menu, the avatar shows a dot); menu rows 44 px on
  phones; the `/kiriman` search gets its own full-width row (it was squeezed to 48 px with `Cari` under it); `Riwayat`,
  bulk-print `Detail` and the printer sample toggle reach 44 px; KPI tile labels and word values wrap on phones.
  Allowed paths: `apps/web-app/src/{components/admin/{shell,page,operational-status}.tsx,components/ui/dropdown-menu.tsx,shell/app-shell.tsx,
  routes/kiriman/{index/page,detail,cetak-massal/page}.tsx,routes/pengaturan/printer/preview.tsx}`,
  `e2e/admin-shell.spec.ts`, DECISIONS/DESIGN/STATUS/TASKS/BUILD-LOG, `docs/visual/{07,08,10}`, `docs/review/TASK-723/`.
  Done when: `pnpm check` green; `e2e/admin-shell.spec.ts` (phone-390) proves the four-item header with an uncut title,
  the menu links at ≥ 44 px, and the full-width kiriman search with `Cari` not covered; the full suite passes on
  390/768/1280.
- **TASK-724 (DEC-260 stage 2: in-flow area search, chip choices, inline period, R2):** DONE 2026-12-06; LIVE 2026-12-08 `3367edd` (staging `fba8bf2`, Worker `cc7abff0`) (branch
  `task-724`; codex R1–R3 in `docs/review/TASK-724/`). Area fields drop the TASK-719 full-screen search: on phones the
  Base UI Combobox runs `inline`, results render in the page flow under the field (own short scroll box), the field
  scrolls under the header on focus and after typing pauses, Escape closes only the list, help and retry stay the
  field's own lines. Packing is chips with the price (≤ 6 options) or the platform `<select>`; weight was already
  inline. The phone period filter is the platform `<select>` (eight choices) with `Tanggal tertentu…` unfolding two
  native date inputs that apply once valid; the dates are a draft kept across applies and reset only by an outside
  change (visual 10 §2 C, D, F). Deliberate ceiling: at phone width, Tab out → refocus → ↓ does not reopen the list
  (phones have no Tab key; tablets ≥ 768 px keep the desktop popup). Allowed paths:
  `apps/web-app/src/{components/{area-picker.tsx,period-filter/period-filter.tsx},routes/kasir/quote-panel.tsx,
  styles/theme.css}`, `e2e/{mobile-search,auth-stage,dashboard,admin-shell,quote}.spec.ts`,
  `docs/visual/{08,10}`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-724/`. Done when: no phone area, packing or period
  input opens a layer; the affected specs pass on 390/768/1280.
- **TASK-725 (DEC-260 stage 3: inline new contact on /kasir, kiriman list and detail, R2):** DONE 2026-12-06; LIVE 2026-12-08 `3367edd` (staging `3a6e20f`, Worker `a229cedf`) (branch
  `task-725`; codex R1–R4 in `docs/review/TASK-725/`). On phones a new sender / recipient unfolds inside its `/kasir`
  card (`Simpan & pakai`, no sheet; desktop keeps the dialog); the container is fixed when the form opens, so a
  rotation across 768 px never remounts it; checkout waits while a contact form is open; a second `X baru` press
  keeps the open form; `Batal` returns focus to `X baru`. `/kiriman` on phones: Paket Massal / Cetak Resi Massal /
  Ekspor CSV (owner) under one `⋯`, the movement filter is the platform `<select>`, the whole card opens the shipment
  (`Tandai Lunas` stays its own button). `/kiriman/:slug`: `Cetak Label` is the phone commit bar; cancel / void stays
  folded behind `Batalkan kiriman…` at every width (`Tutup` clears the reason). Bottom commit bars
  (`[data-commit-bar]`) step aside while an on-screen keyboard is open, read from `visualViewport`
  (`html[data-keyboard]`). Deliberate ceilings: an Android browser that resizes the layout viewport has no visible-area
  difference, so its bar stays above the keyboard; the reprint sheet still uses the layout height (visual 10 §1.4). Allowed paths: `apps/web-app/src/{routes/{kasir/index.tsx,
  kontak/{pengirim,penerima}.tsx,kiriman/{detail.tsx,index/page.tsx}},print/drawer.tsx,
  components/admin/shell.tsx,hooks/use-visual-viewport.ts,styles/theme.css}`,
  `e2e/{checkout,kiriman,mobile-search,pos-guards}.spec.ts`, `docs/visual/10`, STATUS/TASKS/BUILD-LOG,
  `docs/review/TASK-725/`. Done when: on phones a new contact opens no layer, the kiriman bulk
  actions are one `⋯` menu (a menu, not a field turned layer: §1.1), and the cancel flow opens only its final
  confirmation (§1.2 a); the affected
  specs pass on 390/768/1280.
- **TASK-748 (Issue refusals visible to the operator; refusal copy that does not blame the recipient, R2) — DONE
  2026-12-16, LIVE 2026-12-17 (`54b7fc5`, REL-2026-12-17-issue-refusals-hsts):** trigger: one production gerai (Partner-registered,
  `connected` 2026-12-13, KYC `unverified`) could not print a label because its first `POST /order` was refused 5×
  (2026-12-16 11:26–11:29 WIB, D1 `public_api_events` outcome `error`, alert `issue_failed_streak` 11:30). The
  counter saw `ORDER_REJECTED: periksa data penerima dan isi paket, lalu coba lagi.` (an English code plus a guess),
  and the provider text existed only in the tenant object's `dispatch_journal`. Fix: (1) `shipments.dispatch_error`
  holds Indonesian copy only (`Mengantar menolak kiriman: …`); the code and provider text stay in the journal; (2) the
  catch-all `ORDER_REJECTED` copy says the reason is not recognised and recorded for the admin, not "check the
  recipient"; (3) the journal reason keeps the body's hint fields (`errors`, `error`, `ordersClosedDestination[].message`)
  via `providerReason`, redacted, never the rest of the body; (4) `shipment.issue` is emitted per known outcome
  (OBSERVABILITY.md listed it, nothing sent it), reason as an attribute; (5) `HealthSnapshot.lastIssueError` and the
  `issue_failed_streak` alert name the gerai slug and the newest refusal. Allowed paths:
  `apps/worker/src/do/gerai-vault/{index.ts,dispatch/index.ts}`, `apps/worker/src/telemetry/checks.ts`,
  `apps/worker/test/{dispatch/dispatch.test.ts,telemetry/operator-checks.test.ts,status/status.test.ts}`,
  OBSERVABILITY/STATUS/TASKS/BUILD-LOG. Done when: `pnpm check` green; the five-refusal test fails when
  `lastIssueError` is dropped (verified). Open (owner): the actual Mengantar refusal text for one Partner-registered gerai.
- **TASK-747 (Cloudflare precision and first-load weight: HSTS, apex CSP, D1 index, route splitting, R2) — DONE
  2026-12-14, LIVE 2026-12-17 (`54b7fc5`, REL-2026-12-17-issue-refusals-hsts):** owner question 2026-12-14 ("cloudflare sudah presisi?") and audit: no HSTS on any host, no CSP on the
  apex brand site, the 5-minute `publicApiAuthSpike` check read ~940 D1 rows per run (1.9M of ~2.1M rows read per
  week in production, `wrangler d1 insights`), and the Owner console shipped one 364 KB-gzip bundle. Fix: HSTS
  `max-age=31536000` (no includeSubDomains/preload) on every platform-owned host over HTTPS, never on customer custom
  domains (`apps/worker/src/http/hsts.ts`); apex pages get a CSP whose inline scripts are allowed by SHA-256 (no
  `'unsafe-inline'` script; the simulator `onsubmit` attribute moved into its script), `x-frame-options: DENY` and a
  referrer policy; migration 0027 adds the covering index `public_api_events(outcome, minute, tenant_id, count)`;
  Owner console pages load per route (`lazyRouteComponent`; the ops-status loader moved to `lib/ops-status.ts` so the
  shell does not pull `/sistem`), and the gerai dashboard chart loads Recharts in its own chunk. Measured initial JS
  (gzip): Owner 364 → 210 KB, Gerai ~450 → ~355 KB. Done when: `test/http/hsts.test.ts`, the brand CSP test (every
  inline script hash present, no inline handler) and the query-plan assertion in `operator-checks.test.ts` pass;
  brand/dashboard/super-admin/admin-shell e2e pass at 390 and 1280 with zero CSP errors.
- **TASK-746 (Pengaturan › Mengantar: show the stored key for Partner-registered gerai, R1) — DONE 2026-12-13:**
  owner report: a newly registered gerai (connected, key v1 stored, webhook route active) looked as if it had no API
  key, because only BYOK gerai got an "API Key Mengantar" card. A `connected` gerai now gets the same card with
  `Tersimpan otomatis · Kunci vN`, no input field, and `Sinkronkan API Key` moved into it (out of the Seller Web card).
  The masked dots are hidden below `sm` so the row does not truncate at 390 px. Done when: `e2e/settings.spec.ts`
  asserts the card, the stored line and no key input for a Partner-connected gerai; settings + mengantar-key specs
  pass at 390 and 1280; screenshots reviewed.
- **TASK-745 (Tiket: Mengantar tickets and claims in GeraiExpress, DEC-275, DEC-273 §4, R3):**
  BUILT 2026-12-19, in production 2026-12-20; one real ticket round-trip still open (evidence: `docs/review/TASK-745/DISPOSITION.md`, BUILD-LOG 2026-12-19) (owner 2026-12-11: "nanti kau buat sistemnya -> menu sidebar dan halamannya (tiket)"; 2026-12-19:
  "kamu buat sketch-nya dulu, breakdown, baru kamu lakukan development paralel"). Requirement: spec 04 §4 and visual 06
  §5 (contract written 2026-12-19 from Mengantar Public API 2.3.0). Two parallel streams, disjoint paths, meeting at
  the API contract (spec 04 §4.4):
  - **B (backend) — SDK + mock:** `packages/mengantar-sdk/src/public/**` (ticket methods: `createTicket`, `uploadTicketAttachment`,
    `listTickets`, `getTicket`, `replyTicket`; Zod-parsed; `MengantarError.code` carries the ticket rejection code),
    `apps/worker/src/mengantar/mock.ts` (in-memory tickets for local dev and e2e). 
  - **B (backend) — Worker + tenant object:** `packages/db/migrations/tenant/0027_mengantar_tickets.sql`, `packages/db/src/tenant.ts`,
    `apps/worker/src/do/gerai-vault/tickets/**`, the ticket RPCs in `do/gerai-vault/index.ts`, `TimerName`
    `ticket_sync`, notification kind `ticket_replied`, the routes in `apps/worker/src/api/app.ts`, `badges.tiket`,
    `dto/projection.ts`, Super Admin counts in `apps/worker/src/admin/gerai/routes.ts`, `apps/worker/test/tickets/**`. Done when: SDK unit tests, `pnpm test:worker
    test/tickets/` and `test/migrations/tenant.test.ts` pass, including cashier projection, cashier claim refusal,
    cross-tenant negative and the 5-minute sync gate.
  - **F (frontend):** `apps/web-app/src/routes/tiket/**`, `router.tsx`, `shell/app-shell.tsx` (sidebar entry, badge,
    breadcrumbs), `routes/kiriman/detail.tsx` (Tiket section), `routes/kiriman/kendala/**` (`Buat Tiket`), Super Admin counts on `apps/web-owner/src/routes/gerai/**`, `e2e/tiket.spec.ts`.
    Done when: `e2e/tiket.spec.ts` and `e2e/admin-shell.spec.ts` pass on 390/768/1280, admin geometry 0 FAIL.
  Integration (one session): `pnpm check`, browser proof, one agy Neon XHigh review of the diff, staging deploy; one
  sandbox ticket round-trip when the sandbox is reachable (sandbox docs host unreachable on 2026-12-19). Release is
  roll-forward only (tenant migration).
- **TASK-744 (Follow Mengantar Public API 2.1.0–2.2.0: pay-unpaid key, invoices `updatedSince`, Lion Minipack, DEC-273, R4):**
  DONE 2026-12-11 (branch `task-744`; review `docs/review/TASK-744/review-r1.md`). Requirement: DEC-273 §1–3. Done
  when: `pnpm check` passes (new tests in `test/finance/recovery.test.ts`, `test/finance/finance.test.ts`,
  `test/pricing/quote.test.ts`), `e2e/quote.spec.ts`, `e2e/bulk.spec.ts`, `e2e/checkout.spec.ts` pass on 390 and 1280,
  and the agy Neon XHigh review has no open P0/P1.
- **TASK-743 (Cek Ongkir tidy-up: counter price, goods value in view, folded options, DEC-272, R2):**
  DONE 2026-12-10 (branch `task-743`; UAT `docs/review/TASK-743/uat.md`). Requirement: Cek Ongkir shows each courier's
  price as the customer pays it, keeps the fields that decide eligibility in view, folds the rest, and never shows a
  stale `Rp 0` row while re-quoting. Done when: `pnpm check` passes and `e2e/quote.spec.ts`, `e2e/admin-shell.spec.ts`,
  `e2e/courier-logos.spec.ts`, `e2e/pos-guards.spec.ts`, `e2e/checkout.spec.ts`, `e2e/kiriman.spec.ts` pass on
  390/768/1280.
- **TASK-742 (Mengantar partner webhook + seller verification, DEC-271, R3):**
  DONE 2026-12-10 (branch `task-742`; `docs/review/TASK-742/`). Requirement: status updates of Partner-registered
  sellers arrive on one verified partner webhook and reach only the gerai whose seller they belong to; Partner gerai
  are not asked to set up a webhook; the owner and the console see Mengantar's verification outcome. Done when:
  `pnpm check` passes, `test/webhooks/partner.test.ts` passes, and `e2e/settings.spec.ts` passes on 390/768/1280.
- **TASK-741 (Pickup address: Kecamatan then Kelurahan, DEC-270, R2):**
  DONE 2026-12-09 (branch `task-741`). Requirement: the pickup address in registration and Profil Gerai is chosen as a
  kecamatan, then one of its kelurahan (listed with kode pos). Done when: `pnpm check` passes and
  `e2e/auth-stage.spec.ts`, `e2e/onboarding.spec.ts`, `e2e/settings.spec.ts` pass on 390/768/1280; contact and
  destination pickers are unchanged (`e2e/contacts.spec.ts`, `e2e/checkout.spec.ts`, `e2e/mobile-search.spec.ts`).
- **TASK-740 (Mengantar own-key setup: nudge, tutorial, saved state, code to replace, DEC-269, R3):**
  DONE 2026-12-09 (branch `task-740`; `docs/review/TASK-740/`). Requirement: an owner whose gerai still needs its own
  Mengantar key is pointed to Pengaturan › Mengantar and shown where to find the key; a saved key and Webhook Secret
  read as saved; replacing a working key needs the emailed code; a key Mengantar refuses is never kept. Done when:
  `pnpm check` passes, `test/onboarding/key-change.test.ts` passes, and `e2e/mengantar-key.spec.ts`,
  `e2e/onboarding.spec.ts`, `e2e/settings.spec.ts` pass on 390/768/1280.
- **TASK-739 (Mengantar base discount monitor, owner discount line, registration account last, DEC-268, R3):**
  DONE 2026-12-09 (branch `task-739`; `docs/review/TASK-739/`). Requirement: Mengantar's public base discount per service is read daily and on
  demand, stored, alerted on change and shown beside the partner target without changing any rule; the owner sees
  the account discount vs the partner target; `/daftar` asks the account and the email code last. Done when:
  `pnpm check` passes, `test/pricing/base-discounts.test.ts` and the signed-out area search test pass, and
  `e2e/onboarding.spec.ts`, `e2e/auth-stage.spec.ts`, `e2e/auth.spec.ts` pass on 390/768/1280.
- **TASK-738 (Scan fixes: unknown Mengantar answers, interrupted dispatches, copy and vocabulary, DEC-267, R4):**
  DONE 2026-12-09 (branch `task-736`; `docs/review/TASK-738/`). Requirement: a create, pay or cancel whose answer
  from Mengantar is not a 4xx refusal is read back, never treated as refused; a dispatch or cancel cut off by an
  object restart recovers by read-back; an accepted payment without an AWB yet is never sent again; the first
  Super Admin endpoint refuses when its secret is unset; one word per thing in the workspace (DEC-267); no browser
  `confirm`; `/panduan` screenshots without nested frames. Done when: `pnpm check` and `pnpm e2e` pass and the
  new dispatch tests (pay once, interrupted dispatch) pass.
- **TASK-737 (Phone choice lists and dates use shadcn components, DEC-265, R1, owner directive 2026-12-08):** DONE
  2026-12-08 (branch `task-736`; reviews in `docs/review/TASK-737/`). Requirement: no platform `<select>` or
  `input type="date"` in the gerai workspace. Done-when: `rg -n --case-sensitive '<select[ >]|type="date"' apps/web-app/src` finds no
  element; `pnpm exec playwright test e2e/dashboard.spec.ts e2e/kiriman.spec.ts e2e/mobile-search.spec.ts` passes on
  phone-390, iphone-webkit and desktop-1280 (calendar inside the screen, 44 px days, nothing applied before
  `Terapkan`).
- **TASK-736 (Registration activates the gerai, DEC-264, R3, owner decision 2026-12-08):** DONE 2026-12-08 (branch
  `task-736`; reviews in `docs/review/TASK-736/`). Requirement: PR-02 as amended — no review queue for a new
  gerai. Done-when: `pnpm exec vitest run test/onboarding` passes (active at submit, system audit, re-submission
  after a rejection stays queued); `e2e/onboarding.spec.ts` reaches a connected gerai without a Super Admin action.
- **TASK-735 (Two flaky gates, R1, tests only, owner go-ahead 2026-12-08):** DONE 2026-12-08 (branch `task-735`; codex
  R1–R2 in `docs/review/TASK-735/`). Requirement: hosted CI must not fail after every assertion passed. Done-when:
  the teardown reproduction passes 12/12 with the filter while another unhandled rejection still fails;
  `pnpm exec playwright test e2e/brand.spec.ts -g "DEC-249: beranda ramping" --repeat-each=5` passes.
- **TASK-733 (Super Admin console, mini-site and customer display review fixes, R2, review 2026-12-08):** DONE
  2026-12-08; LIVE 2026-12-08 `3367edd` (staging `6427e3a`, Worker `4cad77ab`) (branch `task-733`; codex R1–R11 in `docs/review/TASK-733/`). Requirement: fix the findings of the
  screenshot review. Built: Tarif tables keep their action and status; audit log in Indonesian with a `Jenis aksi`
  filter; provider states in operator words; seller key rotation moved from a free-typed slug to Detail Gerai, its
  outcome a persistent message that never claims an unconfirmed key change (`readBack`); dialogs name their target;
  phone KPI strip; 44 px targets; TOTP key copy; forms with an always-visible Simpan; larger QRIS on the customer
  display; mini-site `/lacak` unlocked wording, 404 back link, no badge without a comparison. Super Admin still has
  no path to create, pay, edit or cancel a shipment. Allowed paths: `apps/web-owner/src`,
  `apps/web-app/src/routes/kasir/layar-pelanggan.tsx`, `apps/worker/src/{minisite,http/pages.ts,ops/bootstrap-admin.ts,
  do/gerai-vault/credentials/rotation.ts}`, `apps/worker/test/key-rotation`, STATUS/TASKS/BUILD-LOG,
  `docs/review/TASK-733/`. Done when: typecheck, lint, minisite and key-rotation tests and hosted CI pass.
- **TASK-732 (Gerai workspace review fixes, desktop 1280 + tablet 768, R2, review 2026-12-08):** DONE 2026-12-08;
  LIVE 2026-12-08 `3367edd` (staging `6427e3a`, Worker `4cad77ab`) (branch `task-732`; codex R1–R3 in `docs/review/TASK-732/`). Requirement: fix the findings of the page-by-page
  screenshot review. Built: sidebar starts as the 56 px rail below 1024 px; `DataTableShell` `wrap` columns; tablet
  grids, tab strips and filters no longer collide or cut money/action columns; history events are named in
  Indonesian (`eventLabel`), no raw status keys; the Mengantar webhook is optional everywhere and readiness is four
  steps (DEC-262); phone sidebar chevron 44 px; per-tab empty text. Allowed paths: `apps/web-app/src/{components/admin,
  lib/status.ts,routes,shell}` (not the `/kasir` single-shipment files), `apps/worker/{src,test}/status`,
  `e2e/{auth,admin-shell}.spec.ts`, `docs/visual/07-*`, DECISIONS/STATUS/TASKS/BUILD-LOG, `docs/review/TASK-732/`.
  Done when: typecheck, lint, the status unit test and hosted CI pass; before/after renders checked.
- **TASK-734 (Courier collection is one-way, DEC-261, R2, owner decision 2026-12-08):** DONE 2026-12-08; LIVE 2026-12-08 `3367edd` (staging `6427e3a`, Worker `4cad77ab`) (branch
  `task-734`; codex R1–R5 in `docs/review/TASK-734/`). Requirement: `Siap dijemput` and `Dalam perjalanan` stay two
  statuses, but a late-sent `PENDING PICKUP` / `ACTIVE` / `PICKUP FAILED` (webhook event time = send time) must never
  pull a shipment back from `in_transit` or later. Built: provider key `(is_terminal, collected, minute, rank)`; the
  losing event stays in history, does not clear the stuck flag, and a poll that restores a status the webhook already
  delivered does not mark the webhook `paused`. Allowed paths: `packages/domain/{src,test}/status*`,
  `apps/worker/src/do/gerai-vault/{index.ts,status/index.ts}`, `apps/worker/test/webhooks/webhooks.test.ts`,
  `docs/spec/01-*`, DECISIONS/STATUS/TASKS/BUILD-LOG, `docs/review/TASK-734/`. Done when: domain status and webhook
  tests pass with the new cases.
- **TASK-731 (Follow Mengantar docs 2.0.8 / 2.0.9, R2, audit 2026-12-08):** DONE 2026-12-08; LIVE 2026-12-08 `3367edd` (staging `7beab72`, Worker `1c67c74d`) (branch `task-731`; codex
  R1 in `docs/review/TASK-731/`). Requirement: check the five doc changes against the code. Result: pickup address
  validation already mapped (TASK-729) and our `saveAddress` never sends a separate return address; a Dangerous Goods
  order returned in `ordersClosedDestination` now gets DG copy (DG, or DG with COD) instead of "kurir ini tidak
  melayani alamat tujuan", and the documented DG 400 maps to `DESTINATION_CLOSED`; J&T Manifes `PENDING PICKUP` after
  `PICKED UP` is locked by a reducer test (`OUTGOING` stays history-only); `lastStatusChange` and Print Label PDF are
  not used by this code. Open decision (not changed): a `ready_for_pickup` webhook sent later than `in_transit` still
  wins by event time (spec 01 §3). Allowed paths: `apps/worker/src/do/gerai-vault/{dispatch/index.ts,index.ts}`,
  `apps/worker/test/dispatch/dispatch.test.ts`, `packages/domain/test/status.test.ts`, STATUS/TASKS/BUILD-LOG,
  `docs/review/TASK-731/`. Done when: dispatch and status unit tests pass with the new cases.
- **TASK-730 (Kasir polish after TASK-729, R2, re-review 2026-12-08):** DONE 2026-12-08; LIVE 2026-12-08 `3367edd` (staging `da5f02b`, Worker `0e203381`) (branch `task-730`; codex
  R1–R2 in `docs/review/TASK-730/`). Requirement: re-shot `/kasir` after TASK-729 — at 768 px beside the sidebar the
  two party cards were ~220 px each (phone and address broke mid-line); stacked courier rows were still tall; `COD
  Barang` wrapped on phones; the wrapped `Skor Mengantar` chip was centred. Party cards sit side by side only from
  768 px and a ≥ 32 rem column; stacked rows are tighter; the payment-kind toggle gives `Non-COD` less width below
  640 px; the chip is left-aligned. Allowed paths: `apps/web-app/src/routes/kasir/{index,quote-panel}.tsx`,
  `docs/visual/05` §1.1, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-730/`. Done when: no overflow at 390/768/1280,
  cards stacked at 768 and paired at 1280, kasir specs pass.
- **TASK-729 (Kasir declutter on desktop and phone + Mengantar return-address refusal, R2, owner review 2026-12-07):**
  DONE 2026-12-07; LIVE 2026-12-08 `3367edd` (staging `9a849e6`, Worker `1b5f617f`) (branch `task-729`; codex R1–R4 in `docs/review/TASK-729/`). Requirement: the owner found `/kasir`
  too dense and confusing — (a) the courier list broke at 768/1280 (names cut to "J&…", one word per line) and must be
  a table only when its own panel is ≥ 48 rem, stacked rows otherwise; (b) one header tool row, one filled primary per
  screen, contact suggestions titled so they are not read as chosen, the label preset only after a sender, the weight
  conversion only in kg, `Cek Ongkir` only when the request is complete with the panel naming what is missing, a
  one-line empty summary; (c) Mengantar 2.0.8's 400 "Different return address outside Java" gets its own Indonesian
  copy (`PICKUP_RETURN_ADDRESS`) instead of the generic recipient hint. Allowed paths:
  `apps/web-app/src/{routes/kasir/{index,quote-panel,display-dialog}.tsx,routes/kiriman/detail.tsx,components/{weight-input,masking/preset-picker}.tsx}`,
  `apps/worker/src/do/gerai-vault/dispatch/index.ts`, `apps/worker/test/dispatch/dispatch.test.ts`, kasir e2e specs,
  `docs/visual/05` §1.1, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-729/`. Done when: no overflow and full service
  names at 390/768/1280; the missing list equals `ready`; the dispatch unit test maps the new refusal; kasir specs pass.
- **TASK-728 (Sheets fit above the keyboard, WebKit iPhone project, auth brand tokens, R2, follow-up of TASK-727):**
  DONE 2026-12-07; LIVE 2026-12-08 `3367edd` (staging `a080c61`, Worker `2bde16c4`) (branch `task-728`; codex R1–R2 in `docs/review/TASK-728/`). Requirement: close the gaps left after
  TASK-727 — (a) on phones with the keyboard open every `Sheet` spans the visible area and scrolls inside it (the
  print / reprint sheet's reason field and buttons stay reachable); (b) Playwright gets an `iphone-webkit` project
  (Safari engine, `iPhone 13` profile at 390×844) on the phone specs (`mobile-search`, `print`), run in CI; (c) the
  auth stage's raw brand hex becomes Tailwind tokens (`gx-navy`, `gx-action*`, `gx-tile`, values from visual 09).
  Allowed paths: `apps/web-app/src/{components/ui/sheet.tsx,styles/theme.css,components/auth/{auth-card,text-field}.tsx,routes/daftar/page.tsx}`,
  `playwright.config.ts`, `.github/workflows/ci.yml`, `e2e/{helpers.ts,print.spec.ts,mobile-search.spec.ts}`,
  `docs/visual/10`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-728/`. Done when: the reprint reason and button are
  inside the visible strip with the keyboard open; the WebKit project passes locally and in CI; no raw hex is left in
  `apps/web-app/src` classes.
- **TASK-727 (Phone menu search as a page + whole-app phone scan, R2, owner iPhone review 2026-12-07):** DONE
  2026-12-07; LIVE 2026-12-08 `3367edd` (staging `788113c`, Worker `ef582c8a`) (branch `task-727`; codex R1–R7 in `docs/review/TASK-727/`). Requirement: the header search on iPhone
  was a fixed dialog — the page scrolled behind it and iOS panned it off its place. Below 768 px the search is now a
  page in the flow (`PhoneSearch` replaces `<main>`, which stays mounted and hidden; the bottom bar is not rendered),
  with a sticky 16 px / 44 px field and `Batal`; one search session (query, active row) is shared with the desktop ⌘K
  dialog; Batal / Esc / ⌘K restore the scroll and focus the visible Cari button; any navigation ends the search;
  ⌘K waits while another dialog is open. A whole-app scan (Chromium iPhone UA and WebKit) drove: checkbox / radio
  44 px hit area on phones (segmented radios excluded), 44 px hit area on kontak name and INV links, the pickup chip
  wraps on phones, `by Mengantar` 11 → 12 px, raw slate hex replaced by Tailwind tokens. Allowed paths:
  `apps/web-app/src/{components/admin/{shell,page}.tsx,components/ui/{checkbox,radio-group}.tsx,components/auth/*,lib/turnstile.tsx,routes/{masuk,daftar,daftar-akun,atur-sandi}/page.tsx,routes/kasir/{layar-pelanggan,pickup-chip}.tsx,routes/kontak/{detail,penerima,pengirim}.tsx}`,
  `e2e/{mobile-search,admin-shell}.spec.ts`, `docs/visual/10`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-727/`.
  Done when: on a 390 px phone the search has no fixed layer, the page under it does not move, and cancel returns to
  the same scroll position; the full suite and `pnpm check` pass.
- **TASK-726 (DEC-260 stage 4: pickup address, R2):** DONE 2026-12-07; LIVE 2026-12-08 `3367edd` (staging `ddc4baf`, Worker `5b11b014`) (branch `task-726`; codex R1–R6 in
  `docs/review/TASK-726/`). `LocationPinPicker` (Profil Gerai) shows one way first: `Pakai lokasi saya` (GPS) and the
  map, which centres itself on the chosen area while there is no pin (the `Cari dari Wilayah` button is gone; the pin
  is never placed for the operator). Any operator location action (GPS, tap, drag, zoom, search, paste, typed numbers,
  `Hapus titik`) drops an area lookup still on its way. Map search, Google Maps paste and Latitude / Longitude fold
  behind `Cari alamat atau isi koordinat`; a rejected coordinate opens the fold and focuses the field. The settings
  save bar carries `data-commit-bar` (hidden while the keyboard is open, TASK-725). Allowed paths:
  `apps/web-app/src/{components/location-pin-picker.tsx,routes/pengaturan/index/shared.tsx}`,
  `e2e/settings.spec.ts`, `docs/visual/10`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-726/`. Done when: on phones the
  pickup point is the GPS button and the map, with no other way shown until asked; settings and minisite specs pass on
  390/768/1280.
- **TASK-722 (One Wilayah field for every area picker, R2, owner directive 2026-12-05):** DONE 2026-12-05; LIVE 2026-12-08 `3367edd` (branch
  `task-722`; codex R1–R3 in `docs/review/TASK-722/`). Requirement: stage C of the owner's phone review — the area
  picker took three fields (Kecamatan search, Kelurahan search, Kode pos input), so a phone form spent most of a screen
  on one address. Fix: `PreciseAreaPicker` is one `Wilayah` field. Typing lists kecamatan groups (namesakes stay
  distinct by city and province) or, for a single-kelurahan group or a digits-only kode pos query, the exact area;
  picking a kecamatan keeps the search open with the kecamatan as a chip inside the field and lists its kelurahan
  (pool fetch and remote fallback kept); the chip, Backspace on the empty field, or a screen-reader `Ganti kecamatan`
  button in the open list goes back to the kecamatan results; the field's ✕ clears only the current search (a
  kelurahan filter, or an unfinished search, keeping a separately typed kode pos) until an area is chosen. A chosen
  area shows its kode pos as text with `Ubah kode pos` (opens the input with focus); the input shows by itself when the
  area has no code, the code differs, or it failed validation, and stays once typed into until the area changes. An
  optional picker (sender) without an area offers `Isi kode pos saja` (the API accepts a kode pos without an area).
  Callers label it `Wilayah`, `Wilayah pengirim (opsional)`, `Wilayah tujuan`; `/daftar` drops `stepwise`. Allowed
  paths: `apps/web-app/src/components/area-picker.tsx`, `apps/web-app/src/routes/{daftar/page.tsx,
  pengaturan/profil/page.tsx,kontak/{pengirim,penerima}.tsx}`, `e2e/{mobile-search,auth-stage,checkout,contacts,
  onboarding,settings}.spec.ts`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-722/`. Done when: `pnpm check` green;
  `e2e/mobile-search.spec.ts` proves drill-in, chip/Backspace/list-button back, the kelurahan-filter ✕, a kode pos
  search, the kode pos as text, `Ubah kode pos` focus, `Isi kode pos saja`, and the unfinished-search ✕ keeping the
  kode pos; the affected specs pass on 390/768/1280.
- **TASK-721 (Phone contact form and popup polish, R2, owner directive 2026-12-05):** DONE 2026-12-05; LIVE 2026-12-08 `3367edd` (branch
  `task-721`; codex R1–R3 in `docs/review/TASK-721/`). Requirement: the owner's phone review found the contact popups
  heavy — a walk-in sender showed six fields, boxes sat inside the sheet (DESIGN.md: no card-in-card), most fields
  carried a 12 px helper, a rejected save left its errors scrolled out of sight and repeated them in a banner, the
  kind switch competed with Simpan in primary blue, the customer's number could autofill with the operator's own, a
  short form floated Batal | Simpan mid-screen, and the period sheet title, close button and date fields did not line
  up. Fix: on phones the optional sender address waits behind `+ Tambah alamat (opsional)` (opened by any saved
  address value or address error; focus moves to the opened group); the area picker and dropship block lose their
  inner box and idle hints; a neutral segmented `Walk-in | Dropship`; titles `Pengirim Baru` / `Penerima Baru`;
  shorter labels (`Nama pengirim` for walk-in, `Nomor WhatsApp`); customer phone fields `autocomplete=off`; a rejected
  save centres the first error message and focuses the first invalid plain input; the banner shows only errors no
  visible field owns and scrolls into view; the form fills the sheet so the footer sits at the bottom; the period
  sheet title row matches the 44 px close button and the two dates split the width. Allowed paths:
  `apps/web-app/src/{components/area-picker.tsx,components/period-filter/period-filter.tsx}`,
  `apps/web-app/src/routes/{kasir/index.tsx,kasir/multi/page.tsx,kontak/{pengirim,penerima,shared}.tsx}`,
  `e2e/{mobile-search,checkout,contacts,pos-guards}.spec.ts`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-721/`. Done
  when: `pnpm check` green; `e2e/mobile-search.spec.ts` (phone-390) proves the two-field walk-in form with the footer at
  the bottom, the neutral switch, `Tambah alamat` opening and taking focus, aligned area fields, the first error focused
  and in view without a duplicate banner, the banner for an off-screen field error (also after a kind switch) in view,
  `autocomplete=off` on both customer numbers, and the period sheet alignment; the affected specs pass on 390/768/1280.
- **TASK-720 (Phone sheets, keyboard fit and contact copy, R2, owner directive 2026-12-04):** DONE 2026-12-04; LIVE 2026-12-08 `3367edd` (branch
  `task-720`; codex R1–R3 in `docs/review/TASK-720/`). Requirement: on an iPhone (staging, TASK-719) the open keyboard
  let the page behind `Pengirim/Penerima Baru` show and scroll under Batal | Simpan, the menu search (⌘K) reached
  under the keyboard and moved the page, the sender kind `Toko Reseller / Dropship` was cut off, the sheet header was
  too tall for the form, the pinned area-search header looked off, and empty name/phone fields gave no cue. Fix: phone
  sheets, the menu search and any dialog with the keyboard up are sized from `window.visualViewport`
  (`useVisualViewport`); backdrops take no pan (`touch-action: pinch-zoom`); the area search is a sheet that rises
  over a dimmed page with the field label and `Tutup`; the sender kind reads `Dropship` (list filter, badge, detail);
  sheet descriptions are shorter and screen-reader only on phones; contact fields carry placeholders; the `/daftar`
  column's entrance animation uses `fill-mode: backwards` (a held `transform` made it the containing block of the
  fixed sheet). Allowed paths: `apps/web-app/src/{hooks/use-visual-viewport.ts,components/area-picker.tsx,
  components/auth/auth-card.tsx,components/admin/shell.tsx,components/ui/{dialog,alert-dialog,sheet}.tsx}`,
  `apps/web-app/src/routes/{kasir/index.tsx,kontak/*.tsx}`, `docs/visual/06-REMAINING-MENUS-WIREFRAMES.md`,
  `e2e/{mobile-search,auth-stage,contacts}.spec.ts`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-720/`. Done when:
  `pnpm check` green; `e2e/mobile-search.spec.ts` (phone-390) proves, with a controllable visual viewport, that the
  contact sheet covers exactly the visible area with Simpan above the keys, a plain dialog stays inside the panned
  visible area, the menu search ends above the keyboard, `Dropship` is not truncated, plus the search sheet title,
  dimmed strip, `Tutup`/backdrop close and placeholders; the full Playwright suite is green on 390/768/1280.
- **TASK-719 (Mobile area search and contact sheet, R2, owner directive 2026-12-04):** DONE 2026-12-04; LIVE 2026-12-08 `3367edd` (branch
  `task-719`; codex R1–R3 in `docs/review/TASK-719/`). Requirement: on phones (< 768 px) the area search popup was a
  small floating list (60 px tall inside the contact dialog) and the page behind it scrolled with the finger. Every
  area search (`AreaPicker`, `PreciseAreaPicker`: Kasir, Cek Ongkir, Kontak, Profil, `/daftar`) becomes a full-screen
  search on phones: the same input pins to the top with a back arrow, the results fill the rest of the screen with the
  hint/loading/error line and `Coba lagi`, the page is locked (`html[data-search-lock]`), and a pick, the back arrow,
  Escape (focus and text kept) or focus moving elsewhere ends it. `Pengirim Baru` / `Penerima Baru` open as a
  full-screen sheet below `md` with Batal | Simpan in one row; desktop is unchanged. Allowed paths:
  `apps/web-app/src/components/{area-picker.tsx,ui/combobox.tsx}`, `apps/web-app/src/styles/theme.css`,
  `apps/web-app/src/routes/{kasir/index.tsx,kontak/shared.tsx,kontak/penerima.tsx,kontak/pengirim.tsx}`,
  `e2e/{mobile-search,auth-stage}.spec.ts`, STATUS/TASKS/BUILD-LOG, `docs/review/TASK-719/`. Done when: `pnpm check`
  green; `e2e/mobile-search.spec.ts` passes on phone-390 and desktop-1280 and fails when the page lock or the
  outside-focus exit is removed; the affected suites stay green on 390/768/1280.
- **TASK-718 (Mengantar Public docs 2.0.7 create-order refusals, R4, owner directive 2026-12-04):** DONE 2026-12-04 (LIVE 2026-12-04 `34584d1`; codex R1–R4, no open
  P0–P2, `docs/review/TASK-718/`). Requirement:
  since docs 2.0.1–2.0.7 Mengantar answers a create order where no order can be created with HTTP 400 (`No order was
  created: …`, or the Double Coverage Area restriction) and refuses a foreign or deleted pickup slot with `400
  pickup.time_id is invalid`. A refused issue shows Indonesian copy (AGENTS §2: `DESTINATION_CLOSED`, `AREA_RESTRICTED`,
  `ORDER_REJECTED`), never the provider text; the provider text stays in `dispatch_journal.error` for support; a refused
  slot with the 2.0.7 text is forgotten so the next issue reserves a fresh `POST /time`. Outcome kinds are unchanged
  (a 4xx is still `rejected`, nothing created). The mock follows 2.0.7. Allowed paths:
  `apps/worker/src/do/gerai-vault/{index.ts,dispatch/index.ts}`, `apps/worker/src/mengantar/mock.ts`,
  `apps/worker/test/dispatch/dispatch.test.ts`, `apps/worker/test/mengantar-v2/contract.test.ts`, STATUS/TASKS/BUILD-LOG,
  `docs/review/TASK-718/`. Done when: `pnpm check` green; the closed-destination and stale-slot tests fail when the copy
  mapping or the 2.0.7 slot pattern is reverted.
- **TASK-717 (`/daftar` area search on the shared Combobox picker, R2, owner directive 2026-12-03):** DONE 2026-12-03
  (LIVE 2026-12-04 `1db403c`; codex R4 APPROVE in `docs/review/TASK-717/`). Requirement: TASK-716 Stage B for `/daftar` — the hand-rolled kecamatan listbox and kelurahan
  dropdown are replaced by `PreciseAreaPicker` (`endpoint="/onboarding/areas"`, new `stepwise` prop: Kelurahan + Kode pos
  appear once a kecamatan is chosen so Langkah 3 still fits one viewport, DEC-250). The kode pos is editable: a typed
  code must be 5 digits; an emptied one sends the area's own code, and empty stays allowed only when Mengantar has no
  code for that area (as before). Allowed paths: `apps/web-app/src/routes/daftar/page.tsx`,
  `apps/web-app/src/components/area-picker.tsx`, `e2e/auth-stage.spec.ts`, STATUS/TASKS/BUILD-LOG,
  `docs/review/TASK-717/`, `apps/worker/test/dispatch/dispatch.test.ts` (timing-free overlap assertion). Done when: `pnpm check` green; `e2e/auth-stage.spec.ts` DEC-250 passes and fails when the
  5-digit check or `stepwise` is removed.
- **TASK-716 (Admin UI anatomy polish + shadcn Combobox, R2, owner directive 2026-12-03):** DONE 2026-12-03 (merged
  to `main`, LIVE 2026-12-04 `1db403c`; codex R4 APPROVE in `docs/review/TASK-716/`; `/daftar` migration moved to TASK-717). Requirement: both consoles meet `design/admin-contract.json` (DEC-239) on every audited route at
  390/1366/1536, one page rhythm, tokens instead of hard-coded colours, and every hand-rolled search list uses the
  shadcn `combobox` (Base UI, added with the shadcn CLI) with listbox/option semantics.
  - **Stage A (R1):** desktop `min-h-11` buttons reset at `md`; no text below 12 px in the admin; tab triggers ≥ 44 px
    on phones; phone targets ≥ 44 px (`Ubah`, clear buttons); one page stack gap; admin area lists on tokens; mono only
    for INV/AWB/thermal; empty dashboard chart shows an empty state; contract checks `tabs-trigger` and ignores the
    map surface; `DESIGN.md`/visual 07 follow DEC-257 (1440, canvas sidebar).
  - **Stage B (R2):** `AreaPicker` (area, kecamatan, kelurahan) and the `/daftar` kecamatan search move to the shadcn
    Combobox; keyboard (↑/↓/Enter/Esc), async search, debounce and the selected-value contract stay unchanged.
  - **Allowed paths:** `apps/web-app/src/**`, `apps/web-owner/src/**`, `design/admin-contract.json`, `DESIGN.md`,
    `docs/visual/07-*.md`, `e2e/**`, `STATUS.md`, `TASKS.md`, `BUILD-LOG.md`.
  - **Done when:** `pnpm check` green; admin geometry 0 FAIL on the audited routes at 390/1366/1536; affected
    Playwright specs (`contacts`, `checkout`, `auth-stage`, `admin-shell`, `settings`) green; render evidence at
    390/1366.

## Plan conventions

- **Vertical ownership:** each feature task owns its tables (tenant or control migrations in its own files under
  `packages/db/migrations/{control,tenant}/<task-id>-*.sql`), backend, UI, tests and telemetry for its surface.
- **Shared files** (`wrangler.jsonc`, `apps/*/src/router.*`, `packages/db/src/schema/{control,tenant}.ts`, root
  `package.json`) are edited only by the task that owns the change and are merged by the integrating session
  (`docs/WORKFLOW.md` §7); parallel writers never share a worktree.
- **Every task's Done when** also includes: `pnpm check` green (using `vitest.config.ts`); for UI,
  `dotuiux check --surface admin` and device-local `admin-geometry.mjs` 0 fail at 390/1366, plus Playwright at
  390/768/1280 (`ROADMAP.md`); for new signals, the `OBSERVABILITY.md` row emitted and redaction-tested.

---

## Pending — M6 remaining live owner items & Post-launch (P2)

### TASK-602: Production zones, SaaS setup, monitoring
- **Requirement:** DEC-228, spec 11 §2, `OBSERVABILITY.md` · **Risk Level:** R4 · **Depends On:** TASK-599
- **Status:** Live since 2026-11-18/23 (probes staging 5/5, production 6/6 PASS); remaining owner steps: set real
  `ALERT_WEBHOOK_URL` and confirm receipt of `alert-drill` messages.

### TASK-603: Backups and restore drill
- **Requirement:** ADR-0006 §7 · **Risk Level:** R3 · **Depends On:** TASK-602
- **Status:** **DONE 2026-11-26** — local drill (`2026-11-16`, `docs/evidence/TASK-603/drill.md`) + remote staging &
  production restore drill (`2026-11-26`, `docs/evidence/TASK-603/drill-remote-2026-11-26.md`: D1 Time Travel bookmarks
  verified on staging & prod, staging D1 exported & restored into APAC scratch D1 `geraiexpress-drill-20261126` with
  33/33 tables and exact row parity in 4.92 s, R2 daily backups restored into scratch DOs for 2 tenants on both staging
  and production with exact SHA-256 checksum matches and 422/409 refusals).

### TASK-604: Live courier pilot and open registration
- **Requirement:** ROADMAP M6 · **Risk Level:** R4 · **Depends On:** TASK-601..603, TASK-112, TASK-706..713
- **Status:** Live production Mengantar API behavioral checks & zero-debit unpaid probe executed `2026-11-26`
  (`docs/evidence/TASK-604/mengantar-prod-checks-2026-11-26.md`); all **6 discovered production contract drifts
  remediated** (`finance/index.ts`, `gerai-vault/index.ts`, `keuangan/page.tsx`, `mock.ts`, `0021_courier_rounding_live.sql`,
  `docs/spec/02` & `09`).
- **Done when:** one real parcel per active courier hub-scanned (incl. masked labels) + paid `pay-unpaid` repeat-call
  check on clean Rp0 pilot account; live invoice/balance match (0 `balance_gap`, 0 `unmatched`); `production-gate`
  PASS; owner opens registration.

### TASK-715: Mengantar docs refresh audit (Partner v2.0.0, Public v2.0.7) and fixes
- **Status:** DONE 2026-12-03 (LIVE 2026-12-04 `1db403c`; codex R1–R4 in `docs/review/TASK-715/`, owner accepted
  the R4 disposition, R4-2 fixed with an in-object key fence). Partner host closed by DEC-259 (stays `app.mengantar.com`).
- **Requirement:** spec 10 §4.3/§5, spec 09 §2.1, spec 01 §2 (provider status), PR-02b · **Risk Level:** R4 (seller key
  read-back, provider cancel/refund path) · **Depends On:** TASK-604
- **Allowed Paths:** `apps/worker/src/{cron/finance,do/gerai-vault,admin/mengantar,mengantar,onboarding}/`,
  `apps/worker/src/ops/alert-drill.ts`, `packages/domain/src/status/`, `packages/mengantar-sdk/test/`,
  `apps/web-app/src/routes/{pengaturan/mengantar,bantuan,daftar}/`, `apps/web-owner/src/routes/{sistem,gerai/detail.tsx}`,
  their tests, `e2e/auth-stage.spec.ts`, `wrangler.jsonc` (comment), `docs/{spec,runbooks,SYSTEM-MAP.md}`,
  `OBSERVABILITY.md`.
- **Scope:** (1) stale seller key self-heal from the finance cron (`healRejectedKey`, read-back only, ≤ 1 per tenant
  per 6 h, else alert `seller_key_rejected.<tenant>`); (2) Public API origin read-only in Super Admin (the D1 value was
  never used); (3) courier-canceled orders stay cancellable (Public v2.0.7: deleted and refunded once before pickup);
  (4) `paymentSettings` stripped from the invoice mirror; (5) forward-only and return-leg status categories from the
  Order Status Reference Sheet; (6) Mengantar menu path copy (`Pengaturan › Integrasi`, tabs API Key / Webhook); (7) Partner docs v2.0.0 re-read in
  full: relay host stays `app.mengantar.com` (`api-public` still 301s Partner routes), any Partner 3xx alerts
  `partner_api_redirect`, Partner error codes mapped to operator hints on the Super Admin gerai page, seller email
  capped at 254 characters, `/daftar` consent links Mengantar Terms and Privacy Policy.
- **Owner items:** Partner host question **closed 2026-12-04 (DEC-259):** the owner accepts `app.mengantar.com` as the
  production Partner host (`api-public` still 301s Partner routes to `app`, re-probed 2026-12-03); no relay switch.
- **Done when:** `pnpm check` green; `test/key-rotation/rotation.test.ts` self-heal cases fail when the cron wiring is
  disabled; spec 10/09/01, `OBSERVABILITY.md` and `docs/SYSTEM-MAP.md` updated in the same change.

### Post-launch (P2)
- **TASK-702** Sender stamp card (PR-23, P2, counsel first) · **TASK-703** Multi-outlet owner (PR-24, P2).
- **TASK-704** Shift & Laci Kasir UI (P2, DEC-241 — API, route, drawer math and tests kept; UI hidden until owner asks).

---

## Coverage map

| Milestone | Tasks | PRD requirements | Decisions / ADRs |
|---|---|---|---|
| **M1** | TASK-101..112, close 199 (archived) | PR-01, PR-04, PR-05 (math) | DEC-201, 202, 209–211, 215, 217, 227, 228; ADR-0001, 0002, 0006 |
| **M2** | TASK-201..208, close 299 (archived) | PR-02, PR-02b, PR-03, PR-11 | DEC-203–205, 209, 218, 219, 226, 230, 233; ADR-0003, 0004 |
| **M3** | TASK-301..311, close 399 (archived) | PR-05..10, PR-14, PR-15, PR-18 | DEC-206, 208, 212, 213, 218, 220–225, 229, 231; ADR-0004, 0005 |
| **M4** | TASK-401..405, close 499 (archived) | PR-12, PR-13, PR-16, PR-17, PR-20 | DEC-206, 216; ADR-0005 |
| **M5** | TASK-501..505, close 599 (archived) | PR-03, PR-19, PR-21 | DEC-202, 207, 214, 218, 228 |
| **M6** | TASK-601 (DONE), TASK-603 (DONE), TASK-602, TASK-604 | production readiness | DEC-219, 228, 232, 235; ADR-0006 §7 |
| **Follow-up / Post-launch** | TASK-701, 705, DEC-245..251, TASK-706..713 (archived); TASK-714 (`/panduan`); TASK-702..704 | PR-22..24, 2026-11-25 refresh F1–F8, `/panduan` | DEC-241–255 |
