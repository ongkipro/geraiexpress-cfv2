# Tasks — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2026-12-28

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
- **TASK-716 to TASK-762:** finished and in production since 2026-12-20 → `docs/archive/TASKS-716-762-2026-12-25.md`.
  - TASK-762 2026-12-20 — DEC-282 Masuk/Daftar without tabs + action audit
  - TASK-761 2026-12-20 — sign-in and registration navigation, local benchmark
  - TASK-760 2026-12-20 — DEC-281 meaning icons + page audit
  - TASK-759 2026-12-20 — benchmark coverage on every Gerai list
  - TASK-758 2026-12-20 — DEC-280 Kasir progress + brand colour
  - TASK-757 2026-12-20 — DEC-277..279 polish
  - TASK-756 2026-12-20 — DEC-279 tablet Beranda + coloured MetricCard icons
  - TASK-755 2026-12-19 — DEC-278 brand-blue colour layer + phone Beranda
  - TASK-754 2026-12-19 — DEC-277 volum-admin visual system
  - TASK-753 2026-12-19 — DEC-276 slice 2: list freshness, slug params kept as typed
  - TASK-752 2026-12-19 — DEC-276 Kiriman list: side panel, bulk bar, `Arti status`
  - TASK-751 2026-12-19 — DEC-276 shell: `+ Buat`, bell pop-over, `?` cheat sheet, phone bottom bar
  - TASK-750 2026-12-19 — DEC-276 Beranda "Perlu dikerjakan"
  - TASK-749 2026-12-19 — Beranda queue accuracy: tickets, claims, stuck by age, read time, INV jump
  - TASK-748 2026-12-16 — Issue refusals visible to the operator; refusal copy that does not blame the recipient
  - TASK-747 2026-12-14 — Cloudflare precision and first-load weight: HSTS, apex CSP, D1 index, route splitting
  - TASK-746 2026-12-13 — Pengaturan › Mengantar: show the stored key for Partner-registered gerai
  - TASK-745 2026-12-20 — Tiket: Mengantar tickets and claims, DEC-275 (one real ticket round-trip still open, see `Owner actions`)
  - TASK-744 2026-12-11 — Follow Mengantar Public API 2.1.0–2.2.0: pay-unpaid key, invoices `updatedSince`, Lion Minipack
  - TASK-743 2026-12-10 — Cek Ongkir tidy-up: counter price, goods value in view, folded options, DEC-272
  - TASK-742 2026-12-10 — Mengantar partner webhook + seller verification, DEC-271
  - TASK-741 2026-12-09 — Pickup address: Kecamatan then Kelurahan, DEC-270
  - TASK-740 2026-12-09 — Mengantar own-key setup: nudge, tutorial, saved state, code to replace, DEC-269
  - TASK-739 2026-12-09 — Mengantar base discount monitor, owner discount line, registration account last, DEC-268
  - TASK-738 2026-12-09 — Scan fixes: unknown Mengantar answers, interrupted dispatches, copy and vocabulary, DEC-267
  - TASK-737 2026-12-08 — Phone choice lists and dates use shadcn components, DEC-265
  - TASK-736 2026-12-08 — Registration activates the gerai, DEC-264
  - TASK-735 2026-12-08 — Two flaky gates
  - TASK-734 2026-12-08 — Courier collection is one-way, DEC-261
  - TASK-733 2026-12-08 — Super Admin console, mini-site and customer display review fixes
  - TASK-732 2026-12-08 — Gerai workspace review fixes, desktop 1280 + tablet 768
  - TASK-731 2026-12-08 — Follow Mengantar docs 2.0.8 / 2.0.9
  - TASK-730 2026-12-08 — Kasir polish after TASK-729
  - TASK-729 2026-12-07 — Kasir declutter on desktop and phone + Mengantar return-address refusal
  - TASK-728 2026-12-07 — Sheets fit above the keyboard, WebKit iPhone project, auth brand tokens
  - TASK-727 2026-12-07 — Phone menu search as a page + whole-app phone scan
  - TASK-726 2026-12-07 — DEC-260 stage 4: pickup address
  - TASK-725 2026-12-06 — DEC-260 stage 3: inline new contact on /kasir, kiriman list and detail
  - TASK-724 2026-12-06 — DEC-260 stage 2: in-flow area search, chip choices, inline period
  - TASK-723 2026-12-06 — DEC-260 mobile input & overlay model: rules, phone header, list search, targets
  - TASK-722 2026-12-05 — One Wilayah field for every area picker
  - TASK-721 2026-12-05 — Phone contact form and popup polish
  - TASK-720 2026-12-04 — Phone sheets, keyboard fit and contact copy
  - TASK-719 2026-12-04 — Mobile area search and contact sheet
  - TASK-718 2026-12-04 — Mengantar Public docs 2.0.7 create-order refusals
  - TASK-717 2026-12-03 — `/daftar` area search on the shared Combobox picker
  - TASK-716 2026-12-03 — Admin UI anatomy polish + shadcn Combobox
- **TASK-706..TASK-713 (2026-11-25 docs-refresh findings F1–F8, DEC-255) + Kasir UX & `pollStatus` auto-reconcile:**
  all DONE 2026-11-25 (`c1f3221..4d0bafc`, live 2026-11-26 in `b923860`, `claude` + `cx/gpt-6.2-sol` R4 APPROVE) →
  `docs/archive/TASKS-706-713-2026-11-26.md`.
- **TASK-714 (`/panduan` illustrated user guide, R2):** DONE & LIVE 2026-11-26 (`b923860`, staging `ccbb248e`, prod
  `c603faca`, hosted `ci.yml` `45802206472` green, SEO 11/11 0 fail 0 warn, `cx/gpt-6.2-sol` R4 APPROVE in
  `docs/review/panduan/`).

## Done 2026-12-25 (wave TASK-765 to TASK-815; on staging)

Risk class and proof per task: `BUILD-LOG.md`. Decisions: `DECISIONS.md` DEC-290 onwards.

- **TASK-765 (`/panduan` screenshots, R0):** recaptured for the current screens (`9b22c020`).
- **TASK-766 (areas without pickup, DEC-298, R4):** such a courier is not sold unless the gerai chose `Antar ke agen` (`5c54ba23`, `c2b00df1`).
- **TASK-767 (`exceptions.test.ts` flake, R1):** the outbox is delivered before the claim alarm check (`efd8b4cb`, `a65a188d`).
- **TASK-768 (proof reprint audit, R2):** one audit row with actor and INV (`3709e771`).
- **TASK-770 (suspended gerai stops spending, DEC-291, R4):** `832152a4`, `52728b47`, `e07191cb`.
- **TASK-771 (Deposit Reseller removed, DEC-292, R3):** `076cacd8`.
- **TASK-772 (gerai bears a higher price after payment, DEC-293, R3):** `b4b690e0`, `3d827427`.
- **TASK-773 (retention of emails, invitations, devices, DEC-294, R3, control 0028):** `1ca3180d`.
- **TASK-774 (second bucket with media and exports, DEC-295, R3):** `8286c82f`, `8cfbe511`.
- **TASK-776 (restore of a real gerai, DEC-297, R4, control 0029):** `8fae99c2`, `f75d16e7`, `59681625`; off in production.
- **TASK-777 (weight appeal guidance, DEC-299, R2):** `5c344781`, `260fc17c`.
- **TASK-778 (Keuangan period, CSV, Aktivitas Anggota, DEC-300, R3):** `8d2293d5`, `26ea8c25`.
- **TASK-779 (counter helpers, R2):** recent-INV note, first-shipment checklist, proof by WhatsApp, new help guides (`b6d126d1`, `1328d026`, `3704e914`, `b2e1c56e`).
- **TASK-780 (cause of a missing resi and Mengantar balance, DEC-301, R4):** `5d2e18e3`.
- **TASK-781 (Partner integration gaps, R4):** keys, webhook and registration (`735ec163`).
- **TASK-782 (queues, cron, telemetry, API idempotency, R3):** `a7333256`, `e6d4be73`, `89a27c7a`, `c5270dfa`.
- **TASK-783 (API v1 and MCP audit, R3):** exact requests, documented answers, tracking-only keys (`eec4d415`, `33cd51ea`, `91c6cc02`).
- **TASK-784 (accounts and custom domains audit, R3):** one active gerai per account, safe release of a moved domain (`4755ac85`, `2daba486`, `793424c5`).
- **TASK-785 (tickets lead claims, R3):** prepared claims, photo reduction, claims follow their ticket (`a7da20c9`, `9e712a37`).
- **TASK-786 (handover, returns, courier cancellations, R3):** `5ed15c68`, `bf1501a1`, `edcd1c6e`.
- **TASK-787 (documented create and cancel refusals, R4):** each names its cause; one create at a time per courier where Mengantar requires it (`f5d87e73`, `fd01aaf7`).
- **TASK-788 (claim windows and reported losses, DEC-306, R3):** `ded01fcb`, `ca555e5e`, `ad58c03e`.
- **TASK-789 (weight advisory, R2, control 0030):** non-blocking notice above the regular limit (`9b851940`, `51a0f2db`).
- **TASK-790 (erase a contact's personal data, DEC-309, R4):** `aa1f071b`, `03719a36`.
- **TASK-791 (console: discounts, directory, ticket sync, R3):** `0d67e38d`, `81e7f719`.
- **TASK-792 (console: alerts, Mengantar health, email release, audit detail, DEC-312, R3):** `223d1472`.
- **TASK-793 (sign-in by email code, forgot password, Masuk and Daftar apart, DEC-303, DEC-304, R4, control 0031):** `79198d35`, `f92a5b6c`, `697647ab`, `2aab17cb`.
- **TASK-794 (account entry hardening, DEC-305, R4):** `43467f89`; the customer display code followed in TASK-806.
- **TASK-795 (batch turns, restricted seller, restore guards, DEC-307, R4):** `08f5d233`.
- **TASK-796 (streamed tenant backups, DEC-308, R4):** `0db13e33`.
- **TASK-797 (next pickup, preferred hour, return address, receiver score, DEC-311, R4, tenant 0028):** `57990790`.
- **TASK-798 (reserve rules, COD owed to senders, payouts, reprint log, DEC-310, R3):** `d2952265`.
- **TASK-799 (Draf QR list, Beranda figures equal their lists, literal search, R3):** `1a42cc46`.
- **TASK-800 (visual rounds 1 to 3B, DEC-UI-01 to 07 as drafts, R2):** `4880922a`, `3be9aae8`, `010699a9`, `2aab17cb`.
- **TASK-801 (price and quote audit, DEC-317, R3):** billed weight, unread rates, medals, sizes and public prices match the counter (`c6fe0a17`, `d2e01a08`, `4f96d9ec`).
- **TASK-802 (undo a handover, return received elsewhere, ticket without an answer, a later pickup slot, DEC-316, R4, tenant 0029):** `4b9c36a2`, `bb80344f`, `1644f689`.
- **TASK-803 (review repairs: dispatch, R4):** first round `5c603a8d` to `c71e58f5`; third round `1407d4bd` to `2f9c6f7f`.
- **TASK-804 (review repairs: claims and finance, R3):** first round `5df899d0` to `28336fd1`; third round `3f6838fa`, `8a30c744`, `5d71dbde`.
- **TASK-805 (review repairs: hostnames, erasure, restore, DEC-318, R4):** `0c3e8612` to `818daa47`.
- **TASK-806 (customer display code in no request address, SEC-A02, R3):** `ba8fe15c`, `deff34f0`.
- **TASK-808 (lost Paket Massal steps resume, alert `bulk_batch_stuck`, DEC-320, R3):** `c7adf234`, `09e471bf`.
- **TASK-809 (visual rounds 4 and 5: the console, then Kasir, Kiriman, Pickup, Kendala, Retur, Paket Massal and Mini-Site, R2):** `8cb1a0d2`, `afb04d7a`, `12a984dd`.
- **TASK-811 (Laba Kas and Saldo Aman after a return, DEC-310, R3):** `3044cfeb`, `710ce2fd`, `a3dab410`.
- **TASK-812 (password for a new API key, DEC-319, R3):** `198ad26b`.
- **TASK-813 (review repairs: account entry, DEC-321, R4):** `4664db51`, `de8011bf`, `2d23d208`, `b7bed60f`.
- **TASK-814 (review repairs: masked-sender search, pickup address and slot, risk counts after a phone edit, R4):** merge `0cba1e47`.
- **TASK-764 (scheduled production probes really run, DEC-288, R1) — DONE 2026-12-25:** three scheduled runs passed
  (2026-12-24 19:14 and 23:46, 2026-12-25 05:51 UTC). GitHub starts them rarely or late.
- **TASK-810 (one name `Situs Gerai` for the mini-site in every screen and guide, R1)** and **TASK-815 (a quote ends when
  the outlet moves to another pickup area, R3):** `2987d56a`.

## Done 2026-12-25 (second wave, TASK-816 to TASK-824; in production since 2026-12-30)

From three audits of the day (features, worker structure, supporting systems).

- **TASK-816 (Paket Massal: label preset, leftover rows, full row repair, edit and removal of ready rows, DEC-324, R3):**
  `f4611917`, `420fb3e5`, `93e4d7e7`.
- **TASK-817 (mini-site: own description and share preview, `noindex` outside production, a page for an expired code, R1):** `42ad6880`.
- **TASK-818 (`Pulihkan` for an archived contact, owner only, R2):** `9fec6389`.
- **TASK-819 (alert `check_failed`, failed emails of a small pilot, a runbook row per alert key, entry tests, R2):** `1fda00be`, `84b2a4e1`.
- **TASK-820 (structure, no change of behaviour, R3):** the vault index from 6,152 to 4,303 lines, `app.ts` from 1,945 to 126 with
  one file per route group; code without a caller removed; the open payments are read once per Paket Massal view.
- **TASK-821 (sign-in no longer downloads the counter, R1):** 419 to 250 KB of gzip JS on `/masuk` (`d91ffc55`).
- **TASK-822 (visual round 6: one section kit, six largest screens in named sections, R2):** `411fc8c1`.
- **TASK-823 (visual round 7: Mengantar settings, Kiriman list, Detail Kontak, Kasir and the batch page in sections; polish of
  Paket Massal and `Pulihkan`, R2):** `5c6c729a`.
- **TASK-824 (three P3 findings of the independent review of this wave, R3):** `b5aa4ad7` and the commit after TASK-823.
- **TASK-829 (Masuk and Daftar after a benchmark of nine live sign-in and sign-up pages: brand panel, live site preview, fixed title
  position, `Kembali` beside the action, missing answers named; `/panduan` pictures of Daftar retaken; DEC-326).**
- **TASK-830 (`Buka loket`: the shutter follows the Masuk form, the gerai is built by the Daftar form; form sides swapped; `Beranda`
  text link removed; DEC-327).**
- **TASK-831 (`geraiexpress.com`: the visitor names the gerai on the first screen, four parts of the day, drawn wordmark, menus, footer with the
  legal line, `/jenis-usaha`, `/tentang-kami`, complaints, structured data; three.js removed; DEC-328).**
- **TASK-832 (answers to the independent review of `main` after the second wave, R3; DEC-329):** four read-only lanes over
  `68d5f538..12d3db77` (vault steps, route split, visual round 7 with its fixes, Masuk and Daftar, the landing): three APPROVE,
  one CHANGES_REQUIRED. Eight findings fixed, one not taken with its reason (`docs/review/WAVE-2026-12-25/DISPOSITION.md` §12):
  the name from the sign leaves the address and never resets a registration; invisible characters dropped and the name rule asked
  at step 1; `noindex` in page and header outside production; the `/simulasi-kasir` zero-API check is back; a counter batch with a
  masked preset commits through `/api/v1`; a batch is measured against masked parcels still waiting to be issued; another district
  can be searched in a row that lists matches; sandbox tools open by a list of environments. **Verification of the answers:
  APPROVE**, no P1 or P2 (§12.1). Of its five P3 four are fixed: unseen characters and the cut of the name, the name dropped when
  an active member is redirected, the postal code of a searched district no longer kept by a listed match, and a queued parcel
  with an expired price out of the masking count. One is not taken (a robots header on a 404); the older group is TASK-834.
- **TASK-833 (Mode Demo leads to Daftar, R2; DEC-330):** the banner's `Daftar Gerai Gratis` was sent back to the demo workspace,
  because the demo is a member of an active gerai. Daftar opened with the demo session now ends it and starts the wizard signed
  out, with the name from the sign when there is one; `GET /auth/me` says `demo`; the banner link loads the page.
- **TASK-834 (an environment without a known name is never sandbox, R3; DEC-331; finding V6 of §12.1):** the relay rule, the
  environment a partner webhook is held to and the environment stamped on a connection (approval, registration, BYOK,
  restriction, demo seed) read `GX_ENV === "production"` and treated every other value as sandbox. One reading now,
  `providerEnv` (`lib/sandbox.ts`): sandbox for `local` and `staging` by name. Same behaviour for the three known values.
- **Answers to the review of TASK-832 to TASK-834 (`docs/review/WAVE-2026-12-25/DISPOSITION.md` §12.2, W1 to W7):** the
  router's read-ahead of Daftar ends no demo session; the masking queue is counted only when a quota has room left; a
  listed district match brings its own postal code; the name clean-up composes a letter and its accent after it drops
  what nobody sees; the console shows an unknown `GX_ENV` as production (`envName`); the relay test reads the transport;
  the demo seed stamps the same environment in the gerai's storage as in the control plane. Its verification (§12.3, X1
  to X4): a byte-order mark is no word break in the name; a match of an area without a postal code saves none; the
  browser test of the read-ahead waits for the page's own script; the console answer is tested under an unknown
  `GX_ENV`. The pickup test that read the clock of the run (red from Saturday 16:00 to Sunday 16:00 WIB) has a fixed one.
  The Paket Massal step test that could straddle a minute of the issue limit (red once on hosted CI, 35 parcels instead
  of 20) starts its step with room left in the minute.

## Built after the staging release of 2026-12-25 (not on `main`; waits until that release is in production)

- **TASK-825 (pages of 20 in `Direktori Gerai` and `Perlu Ditinjau`, cut by the server; the page is in the address, R1).**
- **TASK-826 (hosted CI runs `ci:red-fixtures`: four broken fixtures must turn the gates red, R2).**
- **TASK-827 (structure, no change of behaviour, R4):** the bodies of issue, pay, cancel, Paket Massal, finance sync, key rotation,
  backup and restore leave the vault index (4,315 to 2,268 lines); fences and other in-memory state stay in the class.
- **TASK-828 (`Diskon Ongkir`: one rule per courier, the ceiling follows in the same save, `Margin kurang`, cashback retired; DEC-325,
  R3).** Independent review 2026-12-26: CHANGES_REQUIRED, two P2 and three P3, answered
  (`docs/review/WAVE-2026-12-25/DISPOSITION.md` §15): the audit row and the answer of a rule save come from the stored
  rows inside the batch; the retired cashback column is in no answer. Open, small: a marker column so that a
  `Batas Khusus` that changes only the minimum never moves with the platform minimum (needs a migration). Built
  2026-12-28: `updateRule` checks the band again inside its `UPDATE`, and a refused save writes no audit row.
- **TASK-835 (one rule for the gerai name, R3; DEC-332):** registration held the gerai name to letters, digits, space
  and `' - _ . @ &`, its outlet name to no list, and Pengaturan › Profil took any text of 3 to 80 characters without
  markup or a link, so Profil saved names registration refuses. One function now reads all three (`geraiName`,
  `@gx/domain/contacts`): 2 to 80 characters of that list with at least one letter or digit; the four Hangul fillers,
  which Unicode files under letters and which show nothing, are no letters; a gap of any kind is one space, a curly
  apostrophe the straight one, a letter and its separate accent the one letter. A stored name that the rule refuses is
  kept while Profil sends it back exactly as stored and meets the rule once it is changed. **Independent review:
  APPROVE**, no P1 or P2, five P3, all fixed (`docs/review/WAVE-2026-12-25/DISPOSITION.md` §14): the copy of the name
  in D1 is read back against the gerai's storage, so two saves at once cannot leave the older name there; three tests
  assert more (the status and the other fields of a refused save, lone surrogates and a silent drop, the outlet
  name without a letter); the documents say which stored names are kept as they are.

## Agent-ready

- **TASK-907 (own copy of the areas, Cek Resi and `/cek-ongkir` without a page load, six SEO corrections, DEC-412, owner 2027-01-02, R3, control migration `0037`, additive) — BUILT 2027-01-02, independent review `docs/review/task-907/`, every finding answered.** Areas: `couriers/area-store.ts`, cron `refreshAreas`. Cek Resi: `/lacak` changes only its result, limit and page are asked at the same time as the gerai; Kasir shows our own record first. SEO: text without JavaScript on `/masuk` and `/daftar`, home booking only "bila Anda aktifkan", Kargo wording, no link to an empty `/gerai-terdekat`, `HEAD` on the gerai sitemap and robots, `lastmod`. After the release: check `area_sync` for the row `*` (first round about ten hours) and how many kecamatan are not `whole`.
- **TASK-906 (`Pengawasan` › `Tombol Bermasalah`: failed buttons and pages of the gerai workspace, alert `action_broken`, DEC-411, owner 2027-01-02, R3, control migration `0036`, additive) — BUILT 2027-01-02.** Goes out with TASK-904. Independent review: APPROVE in round 2, `docs/review/task-906/`. Open: a button that does nothing without an error, and a lost connection, are not counted.
- **TASK-908 (logo of the brand header smaller: 22 px on phones, 26 px from 768 px, 80 % of it in the floating card, owner 2027-01-02, R1, no migration) — BUILT 2027-01-02.** Goes out with TASK-904.
- **TASK-912 (a gerai with very many parcels, owner 2027-01-02: "puluhan ribu resi harian", R3, tenant migration `0031` and control migration `0038`, indexes only) — BUILT 2027-01-02, independent review `docs/review/task-912/`.** Local workerd,
  300,000 parcels in one gerai over 90 days, without and with the indexes (`GX_LOAD=300000 [GX_LOAD_BARE=1] pnpm exec vitest run test/load`): 50 courier updates 29.8 s to 0.10 s, creating a parcel 1.76 s to 0.06 s, issuing 2.31 s to 0.03 s, Beranda 3.9 s to 1.7 s.
  `test/load/scan.test.ts` refuses a counter step that reads every parcel. Open: the same load on staging; `limits.cpu_ms` for the backup; what Mengantar allows per minute and day; Paket Massal prints the next 50 while the rest is issued (owner agreed).
- **TASK-911 (`geraimitra.com` as a map of Indonesia with the gerai, owner 2027-01-02: "list/animation map dan pin point gerai yang terdaftar", "auto update mengikuti gerai terdaftar", R2, DEC-413):** BUILT 2027-01-02, design and build by agy, merge by Claude. Only gerai whose owner agreed (DEC-404); `/gerai-terdekat` moves there. Done when: 0, 1, 15 and 300 gerai pass on 390/768/1280 and WebKit, the list works without JavaScript, staging shows it.
- **TASK-910 (SEO round: agy's review of every public page plus the sitemap audit, owner 2027-01-02: "review all seo ... jika ada yang kurang sempurnakan", "https ... www to root", R1, no migration):** BUILT 2027-01-02.
  `http://` and `www.` of a gerai lead to its one `https` address (spec 11 §1); gerai without a logo get a PNG icon (Google lists no SVG); `/ongkir` script in its own cached file, page back under 34,500 B; breadcrumb data only
  where a breadcrumb shows; homepage CSS no longer sent to 50 other pages (14,289 B); pictures at the top load at once; dates with time zone; one `@id` per gerai; an own painted share picture for every page and guide, and for each gerai a card drawn from its name, kecamatan, kota and colour (owner: "dinamis"). Done when: worker and browser checks pass, staging answers as in spec 11 §1.
- **TASK-927 (people that move, and people in the emails, owner 2027-01-02: "interaktif ya, jangan sampai cacat, animation ringan, termasuk email, ringan terutama di Gmail", R1, no migration):** BUILT 2027-01-02, not released. `/tokoh.js` draws the people of page heads and closings inline once in view: one gesture each (wave, scan, press the calculator, lift the parcel), one blink, again on hover or touch; eyes follow the mouse or the touch. Nothing loops, and with reduced motion the still `<img>` stays. Four drawings repaired (`bantuan` neck, `sama-sama` two hands without arms, `tanya` and `warung` arm joints). Emails: one person per email as a @2x palette PNG of 9 to 12 KB (`scripts/brand/email-tokoh.mjs`), none in the security alert or the internal notice, no SVG (Gmail draws none) and no GIF. The three old spots stay served for mails already sent. Footer with two help links and a short reason; every text said once; no doubled "Gerai Gerai".
- **TASK-926 (sitemaps, owner 2027-01-02: "untuk daftar atau kebutuhan tanggal gimana baiknya base on research", R1, no migration):** BUILT 2027-01-02, not released. Google uses `lastmod` only while it is true, and says to leave it out where it is not known (docs build-sitemap, blog 2023-06): `/mitra` and `geraimitra.com` now carry the day the list really changed, because `gerai_directory.updated_at` no longer moves when a daily run finds nothing new; guide pages name their first picture; `app.geraiexpress.com` has a sitemap and robots file of its own for `/masuk` and `/daftar` (it answered the app shell before), without a day. Gerai sites keep no day: none is recorded.
- **TASK-925 (logo of a gerai in the lists, drawn mark when it has none, owner 2027-01-02, R2, no migration, DEC-418):** BUILT 2027-01-02, not released. `media/logo.ts`, `/logo-gerai/<slug>` on both public hosts, for listed gerai only.
- **TASK-924 (twelve new people on the public pages and the fixes of the review, owner 2027-01-02: "character sketch ulang ... biar ga monoton, pakai agy", R1, no migration):** BUILT 2027-01-02, not released. Each page head and close has its own people. From the agy review of `/mitra`: kota sorted without `Kota`, count per kota, fuller columns, one gerai per kota on the home, `CollectionPage`, a link back from the map. The question groups of `/tanya-jawab` are four equal tiles with a short name and a count (owner photo). Not taken: jump links (14 gerai), changing the case of names owners chose.
- **TASK-923 (a release fills the partner list itself, owner 2027-01-02: "abaikan jam itu jalankan sekarang", R2, no migration):** BUILT 2027-01-02, not released. The last batch of `do:migrate` runs `syncAllDirectory`, prints how many gerai are listed and asks again while an old isolate answers; a gerai that fails never fails the release. Stale-isolate retries wait up to 73 s instead of 28 s.
- **TASK-922 (`/mitra`: plain list of the partner gerai, owner 2027-01-02: "list aja ga usah peta ... buat seo kita, yang khusus geraiexpress.com ... beda dengan geraimitra.com yang complex", R1, no migration, DEC-417):** BUILT 2027-01-02, not released. Gerai by kota with kecamatan, street and a link to their own site; no map, no phone number. The home shows the first six. Menu, footer, sitemap and index only while a gerai is listed, so staging shows it empty.
- **TASK-921 (social icons in the footer, owner 2027-01-02, R1, no migration):** BUILT 2027-01-02, not released. Footer: Instagram, Facebook, Threads, icons only with a spoken name (44 px targets, simple-icons CC0), same accounts in `sameAs`. **Open:** TikTok, its mark is ready in `icons.ts`; `tiktok.com/@geraiexpress.id` does not exist yet (checked 2027-01-02), one line in `SOCIAL_LINKS` once the owner has it.
- **TASK-920 (guide pictures with the new label, owner 2027-01-02: "Ya rekomendasimu kerjakan", R0, no migration):** BUILT 2027-01-02, not released. All 68 screens of `/panduan` captured again at both sizes; balance, profit and discount rates are covered, the sign-up pictures show the form only.
- **TASK-919 (gerai on the map by themselves, pick-point pins, DEC-416, R2, no migration):** DONE, in production 2027-01-02 (`71c28d53`). The daily run of 2027-01-03 02:00 WIB fills the map and tells each owner once; to be checked.
- **TASK-918 (menu marks as on geraiexpress.com, owner 2027-01-02: "active hover samakan sama geraiexpress", "tentang g usah ada", R1, no migration):** DONE, in production 2027-01-02 (`71c28d53`). Underline for the menu of the gerai sites and the island filter of the map; the header link of `geraimitra.com` is gone.
- **TASK-917 (`Tercepat` only where the estimate proves it, R1, no migration):** DONE, in production 2027-01-02 (`71c28d53`). Quickest by first day, then last day (`quickest` in `pricing/quote/engine.ts`, used by Kasir, `/cek-ongkir` and the gerai sites); `2-4 hari`, Mengantar's default, never earns the mark.
- **TASK-916 (`geraimitra.com` fills every screen, no sign-up button, owner 2027-01-02: "100vh dinamis, responsif", "daftar (register) tidak perlu, ini halaman promosi dan indexing untuk mitra gerai kita", R1, no migration):** DONE, in production 2027-01-02 (`71c28d53`). Page height `100dvh`, map height follows `svh`; the empty page on tablets and on phones held sideways had the map over its title.
- **TASK-915 (kecamatan Mengantar writes differently, found while checking the first full round of DEC-412 on staging, R1, no migration):** DONE, in production 2027-01-02 (`71c28d53`). 316 of 7,284 kecamatan had no rows; `couriers/kecamatan-spelling.ts` holds 161 of them as Mengantar writes them (`ILIR BARAT I`, `MAMUJU UTARA`) or hides them (Batang, Pati), each read at its sandbox. Most of the other 155 look newer than Mengantar's list; not checked one by one.
- **TASK-914 (`/fitur`: a small simulation instead of four dashboard pictures, DEC-415, owner 2027-01-02, R1, no migration):** BUILT 2027-01-02 by agy, merge by Claude. Open: guide pictures with the old label and with profit figures are to be taken again.
- **TASK-913 (label and printing, owner 2027-01-02: "kunci sistem gerai di kerapian uiux cetak resi", R2, no migration) — BUILT 2027-01-02.** 100 mm label and sender stub redrawn (DEC-414, `docs/visual/04`), name 40 and address 120 letters in the app's forms, print drawer with one large `Cetak`, Paket Massal prints 50 at a time while resi are still coming. Done when: `packages/thermal-print`, `test/labels`, `test/bulk`, `test/contacts` and `e2e/print`, `bulk`, `uncertain-actions` pass; a code reader reads all 27 pairs of courier and format. Open: one print on a real thermal printer with a real scanner (owner); guide picture `cetak-1-laci`. Same day: one template with fixed places after the owner's example label, larger preview with `Alamat Panjang`, and a footer in three equal columns whose first is the main menu.
- **TASK-909 (UI round: dropdown `Lainnya`, in-place `/ongkir`, Cek Resi, `Tombol Bermasalah`, owner 2027-01-02: "sekalian desktop -> dropdown uiux (lainnya)", "2 column ... seperti bubble", R1, no migration) — BUILT 2027-01-02.** The dropdown is a white bubble with a pointer under `Lainnya`, one column per group, each icon in its own tinted circle. `/ongkir` of a gerai changes only its result and says when the input changed after a price was shown; without JavaScript the form still posts. Guide CSS left the shared sheet, so the brand home is lighter. Goes out with TASK-904.
- **TASK-905 (geraiexpress.com: headlines in title case, descriptions that open with the search phrase, alt texts, share pictures, DEC-410, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.** Goes out with TASK-904.
- **TASK-904 (`/cek-ongkir` on the brand site: publish prices between two kecamatan, DEC-409, owner 2027-01-01, R2, no migration) — BUILT 2027-01-01.** Own release, after TASK-903. Open: ask Mengantar how often `allEstimatePublic` may be read; parcel size (P × L × T) is explained but cannot be typed.
- **TASK-895 (gerai site: placeholder in every field, button beside the field on Cek Resi, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.** Goes out with TASK-893.
- **TASK-896 (`/gerai-terdekat`: gerai by kota, consent of the owner, updates itself, DEC-404, owner 2027-01-01, R3, control migration `0035`) — BUILT 2027-01-01.** Independent review not done. Open: pages per kota when a kota has enough gerai.
- **TASK-897 (icon rail of the sidebar: one centre line, equal steps, nothing cut, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.**
- **TASK-898 (`/status` and `/pembaruan` apart, `/log` leads to the second, DEC-405, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.**
- **TASK-902 (Beranda from the chart down: previous period, `Posisi paket`, `Jam ramai`, `Tujuan teratas`, shared with `Dashboard Gerai`, owner 2027-01-01, DEC-407, R1, no migration) — BUILT 2027-01-01.** Goes out with TASK-900.
- **TASK-903 (audit of every button, route and flow of the gerai console and Super Admin, and the UI pass on 15 pages, owner 2027-01-01, DEC-408, R3 for the sign-in return path and R2 for the rest, no migration) — BUILT 2027-01-01.** Independent review of the R3 part: APPROVE in round 3 (`docs/review/task-903/`). Goes out with TASK-900. Not checked: release of an unknown issue on its success path, the `Selisih Berat` appeal with real data, a real label or Surat Jalan on paper, Bluetooth printers and scanners, a gerai's own domain.
- **TASK-901 (period dropdown of the workspace: one month, half as wide, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.** Goes out with TASK-900.
- **TASK-900 (short `/pembaruan`, one notice about Gerai Terdekat, defects of the second visual check, owner 2027-01-01, DEC-406, R1, no migration) — BUILT 2027-01-01.** Goes out with TASK-899.
- **TASK-899 (logo of the brand header: large at the top, small and centred in the floating card, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.**
- **TASK-894 (stamp `DIPILIH` on the chosen courier in Kasir, owner 2027-01-01, DEC-403, R1, no migration) — BUILT 2027-01-01.** With TASK-893.
- **TASK-893 (help and WhatsApp support in the topbar of the gerai app, owner 2027-01-01, DEC-402, R1, no migration) — BUILT 2027-01-01.** With TASK-879 and TASK-889.
- **TASK-889 (guides in search: titles people type, related guides, Article data, one share image per guide, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01.** With TASK-879, in the release after the one of TASK-884 to TASK-892.
- **TASK-879 (all 32 guides compared with the app of today, text and pictures refreshed, owner 2027-01-01, R1, no migration) — BUILT 2027-01-01, waits for staging and a release after TASK-880.** Interface by agy on `task-879-panduan`; goes out after TASK-880.
- **TASK-892 (drawn line under the desktop menu of the brand site, owner 2027-01-01, DEC-401, R1, no migration) — DONE in production 2027-01-01 (`fb015cef`).**
- **TASK-891 (Masuk and Daftar may be found in search, workspaces and Super Admin stay out, owner 2027-01-01, DEC-400, R1, no migration) — DONE in production 2027-01-01 (`fb015cef`).**
- **TASK-888 (area search: names with or without spaces, faster first answer, owner 2027-01-01, R1, no migration) — DONE in production 2027-01-01 (`fb015cef`).**
- **TASK-887 (`Sudah beres` in the console and the bell, WhatsApp help with context, Telegram as alert channel, Workers traces off, owner 2027-01-01, R2, no migration) — DONE in production 2027-01-01 (`fb015cef`).** The alert address is set by the owner.
- **TASK-886 (phone header without the account icon, Masuk in the menu, menu with icons, owner 2027-01-01, DEC-399, R1, no migration) — DONE in production 2027-01-01 (`fb015cef`).**
- **TASK-885 (console: a shipment that waits for the gerai's balance is follow-up work, not a fault, owner 2027-01-01, R1, no migration) — DONE in production 2027-01-01 (`fb015cef`).**
- **TASK-884 (floating header on the brand site, site address without a frame in Daftar, owner 2027-01-01, DEC-398, R1, no migration) — DONE in production 2027-01-01 (`fb015cef`).**
- **TASK-883 (area search lists every kecamatan that begins with the typed letters, owner 2027-01-01, DEC-397, R2, no migration) — DONE, in production 2027-01-01 (`69b048a6`).**
- **TASK-882 (services Mengantar does not serve are hidden, checklist for an unfinished Mengantar account, owner 2027-01-01, DEC-396, R2, no migration) — DONE, in production 2027-01-01 (`69b048a6`).**
- **TASK-880 (public Cek Ongkir per kecamatan, DEC-391; gerai API off until Super Admin turns it on, DEC-392; owner 2027-01-01, R3: control migration `0033`, one column) — DONE, in production 2027-01-01 (`69b048a6`).** Built and checked locally; goes out with TASK-876 to TASK-878.
- **TASK-878 (gerai front page as a short profile, prices and booking on their own pages, search text from the gerai's data, owner 2026-12-31, DEC-389, R2, no migration) — DONE, in production 2027-01-01 (`69b048a6`).** Interface by agy (Gemini), data, rules, search data and integration by Claude.
- **TASK-876 (gerai site set up by its owner, booking rules against spam, owner 2026-12-31, DEC-387, R2, tenant migration `0030`) — DONE, in production 2027-01-01 (`69b048a6`).** Interface by agy (Gemini), data, rules and integration by Claude.
- **TASK-877 (homepage hero follows the clock in Jakarta, owner 2026-12-31, DEC-388, R1, no migration) — DONE, in production 2027-01-01 (`69b048a6`).**
- **TASK-875 (guides clearer and more interactive, owner 2026-12-31, DEC-386, R1, no migration) — BUILT, LIVE 2026-12-31:** picture tiles,
  folding sidebar, tick list, jumps between parts, `Sudah Paham`.
- **TASK-874 (softer borders on the public site, mini-site and app, owner 2026-12-31, DEC-385, R1, no migration) — BUILT, LIVE 2026-12-31:**
  public and mini-site fields look like the app's (`gx-field`); boxes inside the Kasir panels are tone, not line.
- **TASK-869 (guide catalogue, owner 2026-12-31, DEC-384, R1, no migration) — BUILT, LIVE 2026-12-31:** 32 guides on their own pages, 66
  pictures (each also for the phone).
- **TASK-873 (activation of the Mengantar account, owner 2026-12-31, DEC-383, R2, no migration) — BUILT, LIVE 2026-12-31:** password and
  verification at Mengantar, checked with Mengantar before the workspace opens.
- **TASK-872 (refused orders in Detail Gerai, R2, no migration) — BUILT, LIVE 2026-12-31:** trigger: one gerai's order refused with a reason
  no rule knows; Super Admin now reads the newest five in Mengantar's own words, redacted, without the receiver's name.
  **Open:** the reason of 2026-12-31 15.08 WIB is not read yet (alert `issue_failed_streak`, or this card after the release).
- **TASK-871 (Dashboard Gerai in the console, owner 2026-12-31, DEC-382, R2, no migration) — BUILT, LIVE 2026-12-31:**
  `/gerai/:slug/dashboard`, read only, audited, without customer names.
- **TASK-870 (demo account always current, new app pictures on `/fitur`, owner 2026-12-31, DEC-381, R1, no migration) — BUILT, LIVE 2026-12-31:**
  filled three times a day, sample tickets, discounts of today's rules; `/fitur` shows Kasir, Beranda, Kiriman and Keuangan.
- **TASK-868 (public status, version and changes, owner 2026-12-31, DEC-380, R1, no migration) — BUILT, LIVE 2026-12-31:**
  `geraiexpress.com/status`, linked from the footer and from `Bantuan` in the app.
- **TASK-867 (discount rules follow the Mengantar account, owner 2026-12-31, DEC-379, R3: control migration `0032`, cost of a
  shipment) — BUILT, LIVE 2026-12-31:** rules nobody set by hand take the account's percentage; flat rates are not read as one and
  not shown; `Biaya Gerai` = what Mengantar takes; services refused at the pickup point say so; a new gerai starts at 20 % (Pos 10 %),
  more is asked of the Mengantar team by hand, up to 25 %.
- **TASK-866 (Super Admin console, every tab seen in pictures at 390 and 1280 px, owner 2026-12-31, R1) — DONE 2026-12-31, in production:**
  Ringkasan and Sistem say the same about health; signals that need work are cards, the others one list; Detail Gerai without
  an empty column and with its state under the name; Aturan Diskon shorter on phones, no table of dashes before the first
  check; no internal codes or runbook numbers on screen; the date field looks like the other fields.
- **TASK-865 (every email redesigned: colour by meaning, fewer words, transparent wordmark, dark mode, owner 2026-12-31,
  DEC-378, R1) — DONE 2026-12-31, in production.**
- **TASK-864 (the public simulation prints with the product's own label and receipt renderer, owner 2026-12-31, DEC-377,
  R1) — DONE 2026-12-31, in production.**
- **TASK-863 (cashier simulation with an example shop, transactions and real resi formats; favicon without an outline,
  owner 2026-12-31, DEC-376, R1) — DONE 2026-12-31, in production.**
- **TASK-862 (a new gerai connects to Mengantar without the 15 minutes, owner 2026-12-31, DEC-375, R3) — DONE
  2026-12-31, in production:** longer wait for a registration in the relay and the Worker, a first retry after 2 minutes. The relay part
  was installed on Coolify 2026-12-31 (owner: "ya pasang dan sempurnakan"); the Worker part follows with the next release.
- **TASK-861 (picture texts and answers for search and answer engines, owner 2026-12-31, R1) — DONE 2026-12-31, in production:** the shops
  of Jenis Usaha, the counter equipment, the app screen, the courier logos and the scene of the home say what they show;
  figures and icons beside the same words stay `aria-hidden` or `alt=""`. Tanya Jawab answers how to register as an
  agency and shows the profit in rupiah. The WhatsApp links carry the WhatsApp mark in the colour of the icons beside it (owner 2026-12-31).
- **TASK-860 (call, WhatsApp and email in the footer and on Hubungi Kami, owner 2026-12-31, R1) — DONE 2026-12-31, in production:** the
  public number and `bantuan@geraiexpress.com` are the built-in contact of the brand site (`contactOf`, `brand/seo.ts`);
  `Profil Perusahaan` in Super Admin replaces them when filled. This is our own published number, not example data.
- **TASK-859 (agency search words on the public pages, noindex header on the workspaces, DEC-374, R1) — DONE 2026-12-31, in production:**
  eleven titles, headings and descriptions; `app.` and `owner.` already said `noindex` in the page, now also in `X-Robots-Tag`
  on every file. The
  owner verified Search Console with a DNS TXT record (2026-12-31). Open, owner: submit the sitemap, Bing Webmaster Tools;
  then judge the words on real queries.
- **TASK-858 (the audit row of the platform policy names what it replaced, P3 of `DISPOSITION.md` §21, R2) — DONE 2026-12-30, in production:**
  `updatePlatformPolicy` reads `from` inside its batch, like `updatePartnerSchedule`. `docs/WORKFLOW.md` §1 names the codemap.
- **TASK-857 (Mengantar docs of 2026-12-30: Public 2.3.3, Partner 2.2.1, R2) — DONE 2026-12-30, in production:** a registration refused with the
  new `400 EMAIL_NOT_ALLOWED` left the gerai with `support` and no way to correct its email; it now gets `Perbaiki Data
  Akun Mengantar` like `INVALID_EMAIL`, and the console has a hint. The other changes need nothing (spec 09 §5). **Open, ask
  Mengantar:** can a SiCepat create that makes no order answer 200 with empty `data` and `errors[]`? It would wait for
  the owner's release today, which is safe.
- **TASK-856 (public pages do not move while they load; two rows of buttons on phones, R1) — DONE 2026-12-30, in production:** Lighthouse
  13.9.1 on production, 13 public pages on a phone profile: performance 94 to 100, except `/tentang-kami` 86 (CLS 0.258; `/fitur`
  0.133, `/cara-kerja` 0.083); accessibility and SEO 100, best practices 92. A step block was folded by `/tokoh.js` after
  the first paint. A small inline script now folds it from its first line, every step unfolds again when `/tokoh.js`
  does not arrive, the hero is painted once and whole (`rel="expect"`), and the page head keeps the height of its figure (`e2e/brand.spec.ts`, CLS under 0.02 on five pages over a slow line).
  Meja Retur: the buttons fill their row on phones; Paket Massal: `Pengirim Baru` stands beside the title. The unused
  `loket-mitra-3d.webp` is removed. **Closed 2026-12-31:** the owner switched
  Cloudflare Web Analytics off (`rum` off on both zones, no beacon in the pages); Lighthouse phone on production then gave
  100 in all four scores, CLS 0, on `/`, `/tentang-kami`, `/biaya-dan-paket` and `/cara-kerja`.
- **TASK-775 (external prober Worker, DEC-296, R2) — BUILT, NOT DEPLOYED:** `infra/prober`, `pnpm deploy:prober` from
  `main`. Done when: the first run logs six `probe.check` events with outcome `ok`, and the `FORCE_FAIL` drill sends one
  failure and one recovery message (`docs/runbooks/production-zones.md` §3.1). The messages need `ALERT_WEBHOOK_URL`.
- **TASK-807 (staging proof of this wave, R4) — DONE 2026-12-29:** (1) sign-in on `app.` and
  `owner.`, one mini-site form and one custom-domain form with the real Turnstile key; (2) one export run until
  `complete` is true and `failed` is empty; (3) one restore drill per snapshot format
  (`docs/runbooks/backups-and-restore.md`); (4) one full media copy. Production waits for all four.
  Done 2026-12-25: (4), and (3) for format 1. Done 2026-12-26: (2) and (3) for format 2 (the 02:00 WIB run wrote both
  staging gerai in format 2 and both restored with equal checksums). Done 2026-12-29: (1), as stated by the owner ("Sudah kucoba, lanjut"). All four are done.
- **Next wave, on `main` for staging, not in production:** the branch `task-1227-recheck-r3` (on `origin`, it contains the local `next-1226`) holds TASK-825 to TASK-828
  (console pages, red fixtures in CI, the vault split, one discount rule per courier with cashback retired, DEC-325)
  and **TASK-835** (one rule for the gerai name at registration and in Profil, DEC-332). Do not build these again.
  Full gate green there on 2026-12-26; second-family review with one verification round each for TASK-828 and
  TASK-835 (both end APPROVE; the record is §13 to §15 of the disposition on that branch). It joined `main` on
  2026-12-30 for staging (owner: "comit push dan deploy staging"); TASK-852 to TASK-855 can still go to production alone from
  `c01cf5c2`. Merged with `main` at `c01cf5c2` on 2026-12-30: every rule of both sides
  kept, the vault changes of `main` moved into the split files, no migration. The combination has not been read by the
  second family (REVIEW_REQUIRED, R3/R4). Before its release: count the gerai names in production that DEC-332 refuses
  (read only, owner approval).
  Since 2026-12-27 the branch `task-1227-recheck-r3` continues `next-1226`: it also holds TASK-836 and TASK-837
  below and has `main` merged into it (`git merge --no-ff main`), so it is the one branch that joins `main`.
- **TASK-836 (recheck of money and dispatch code against the Mengantar docs, R3; DEC-337) — BUILT, REVIEWED
  (last verdict APPROVE, §16.7):** four findings of the read-only recheck of 2026-12-27 fixed on
  `task-1227-recheck-r3`, each with a test written first and one mutation check: a refused `/invoices` history cursor
  no longer stalls the finance sync; a replayed create answer is read back by order number before an issue is
  recorded; `pay-unpaid` reads `NO_UNPAID_ORDERS` by code; the public transport follows no redirect, and a 3xx to a
  write is an unknown outcome. Not changed: middle-mile status categories (the docs do not tell the forward leg from
  the return leg). Spec 09 §5 lists the endpoints the product calls, the documented ones it does not, and the open
  questions for Mengantar. The independent review found six points, all answered
  (`docs/review/WAVE-2026-12-25/DISPOSITION.md` §16): an unknown issue returns to draft only when Mengantar lists
  its order as deleted (`isDeleted: true` on the read by order number; spec 09 §5.3); nothing-to-pay only from a 4xx;
  a not-created issue is a failed Paket Massal row and says why at the counter. Two verification rounds followed
  (§16.1, §16.2). After the second, by the owner's rule "prefer a fail-safe that cannot issue twice": a refused
  resend frees nothing any more, a first create is failed only by Mengantar's own JSON 4xx, a deleted order on
  record is a `failed` INV, and the poll backs off. The third verification (§16.3) closed that and found three
  more, answered: a first create fails the INV only on Mengantar's own envelope (an empty-body or gateway-JSON 4xx,
  a 499, an `IDEMPOTENCY_*` code and a 2xx `success: false` that carries an order are read back); the read-back takes
  the newest `unknown` attempt by insertion order; no counter payment while an issue runs or is unknown.
  The fourth verification (§16.4) ended APPROVE with five P3 (TASK-837, built). **The owner's release is built
  (DEC-338, spec 09 §5.3, DISPOSITION §16.5):** the owner of the gerai settles an INV that stays
  `reconciliation_needed` by what Seller Web shows, 15 minutes after the create and the last resend at the earliest.
  "The order exists" reads the typed order number and records it only when it is listed, not deleted and marked with
  the INV; "there is no order" searches once more and, with the INV number typed, makes the INV a failed one that can
  only be cancelled (never `draft`, never issued again). Every attempt is audited. The lock of a released INV is its
  stored reason; a `released_at` column is the upgrade and needs a migration.
  The second-family read of the release (§16.6) ended CHANGES_REQUIRED with three P2 and two P3, all answered: no
  release for an INV that keeps an order number; a noted order arms the status poll; one key changes one INV once,
  for the owner only; the audit row keeps no free text or full phone number; the UI hour rounds up and ticks.
  Their verification ended APPROVE (§16.7).
  **Open:** (1) an order created under another receiver name, or listed later than the 15 minutes, stays unseen by the release
  (spec 09 §5.4 item 15);
  (2) the open questions of spec 09 §5.4 need an answer from Mengantar, items 9 and 10 first (item 9: sandbox plus
  one production order cancelled by the owner, read 2026-12-28; item 10: sandbox evidence only).
  Closed 2026-12-27: the Kasir panel for a not-issued answer has its browser proof (`e2e/uncertain-actions.spec.ts`,
  "Kasir: an issue that was not created ...", phone-390 and desktop-1280; the dispatch answer is intercepted).
- **TASK-837 (five P3 of the fourth verification of TASK-836, R3) — BUILT, REVIEWED (passed, §16.6):** Z1 to Z5 of DISPOSITION
  §16.4, answered in §16.5: journal row choice in `recordRefused` and `releaseIssueClaims` by insertion order;
  `NOT_UNPAID` before `DISPATCH_UNRESOLVED` for a paid INV; the Paket Massal payment note for a batch with an
  unsettled or later-issued INV; the test note; the three defensive checks of the first-create rule. The
  second-family read passed Z1 to Z5 (§16.6).
- **Deploy probe warm-up (R1) — DONE 2026-12-27 (second-family read: APPROVE, §17.2):** the probe step of
  `scripts/deploy/deploy.mjs` runs at once after the upload, and twice on 2026-12-27 one host answered `/healthz` in
  over 1,000 ms on that first call, so the script ended red on a live release. Done when: a slow first answer is asked
  once more before it counts as a failure, and a second slow answer still fails. Built in the CLI
  (`runProbeWarm`, `scripts/probes/probes-lib.mjs`), per probe: only an answer over its latency limit or a run into the
  time limit is asked again, with a `RETRY` line; a wrong status or body and a refused connection fail at once. The
  external prober keeps its own two rounds and is unchanged. First real deploy with it: staging `bb891f81`, no slow answer, so no retry was seen live.
- **Masuk on a tall phone (R1) — DONE 2026-12-27 (DEC-339):** Option A ("Lembar Selesai") implemented via CSS-only
  `framedSheet` gate on `AuthCard` for `/masuk` and `/masuk/kode` below 640 px (`≥ 700 px / 43.75em`, default text, no
  open keyboard), closing the white sheet snugly under its last button over `gx-tile` with `[data-auth-foot]` anchored at
  the bottom and falling back to the flush DEC-335 sheet when space tightens; covered in `e2e/auth-stage.spec.ts`.
- **TASK-855 (phone review of all workspace screens at 390 and 360 px, R1; DEC-373) — DONE 2026-12-30.** 28 screens
  measured: no sideways scroll, no target under 44 px, no text under 12 px, no input under 16 px.
- **TASK-854 (the same marker behind every courier price, green labels again, R1; DEC-372) — DONE 2026-12-30.**
- **TASK-853 (marker colours and larger prices in the courier list, R1; DEC-372) — DONE 2026-12-30.** Also: the table
  head of Cek Ongkir stands exactly above its columns.
- **TASK-852 (level columns in Cek Ongkir, R1; owner 2026-12-30: "field kecamatan dan cod nonc cod tab di presisikan") —
  DONE 2026-12-30, on staging (`aec18f32`), not in production.** The shipment kind has a visible label (`Jenis kiriman`) like every field, so its tabs stand level
  with Kecamatan and Berat paket with Kelurahan; the gram/kg switch is as high as the weight field. `e2e/quote.spec.ts`
  measures both rows.
- **TASK-851 (soft fields with one clear bottom edge, R1; DEC-371) — DONE 2026-12-30, on staging (`6deba2ba`).**
- **TASK-850 (one area input: Kecamatan, Kelurahan, kode pos by itself; Paket Massal rows and file, R1; DEC-369, DEC-370) — DONE
  2026-12-30, on staging (`2c5244a4`).**
- **TASK-849 (still frame, search, date panel, area search, softer fields, R1; DEC-368) — DONE 2026-12-30, on staging
  (`5f81a80f`).** Not part of the production release of `5539749b` that waits for the owner.
- **TASK-848 (search, answer engines, link previews, codemap, R1; DEC-367) — DONE 2026-12-30, on staging.** Open for the owner: Google Search Console and Bing
  Webmaster Tools are not set up for `geraiexpress.com` as far as DNS and the page show; without them nobody can measure the result.
- **TASK-847 (marker on the homepage, R1; DEC-366) — DONE 2026-12-30, on staging:** also: the tab strips of the console fade where
  they go on, and a resi in the history of a contact no longer breaks in the middle when a line is free. Not part of the production release of `be8ac2bc`.
- **TASK-846 (second review of the whole, colour, light motion, R3; DEC-354 to DEC-365) — DONE 2026-12-30, on staging:** the second family read the
  full diff of TASK-845 for the first time and a fresh pass read the parts no one had read: 73 findings, 69 confirmed (no P1), and
  about 20 of the second family's points held; all fixed or listed under `Owner decisions`. Kendala, Meja Retur, Pickup and both
  consoles were looked at in pictures this time. Not proven: COD on a real Mengantar order, a real pickup slot, a real 58 mm
  print, a real iPhone. The demo gerai needs a new seed before it shows a pickup time.
- **TASK-845 (full review of the workspace, the console and the Mengantar sync, R3; DEC-346 to DEC-353) — DONE 2026-12-30, on staging:** 228 findings,
  220 confirmed, 212 fixed. Left out on purpose or not decided: `Owner decisions`. CI green on five jobs, `97424aa0` on
  staging. The main screens were seen on a local server with the demo gerai, not signed in on staging. Not proven: a real pickup slot, a real courier
  scan, a real 58 mm print from the system dialog.
- **TASK-844 (COD fee paid by the recipient is refused at almost every amount, R3; DEC-345) — BUILT 2026-12-29, in production since 2026-12-30.**
  Done when: one real COD quote with `Dibayar penerima` shows couriers on production.
- **TASK-843 (home hero: one strip, one sentence with one button, one field, R1; DEC-344) — DONE 2026-12-29, on staging.**
- **TASK-842 (home: header in the sky of the hero, hero one visible screen high on phones, in-app browsers and iOS, R1; DEC-343) —
  DONE 2026-12-29, on staging:** seven screen sizes in `e2e/brand.spec.ts`; Safari's engine runs in hosted CI only. Not seen on a real iPhone yet.
- **TASK-841 (all public pages of `geraiexpress.com`: fewer words and lines, pictures that answer, one family of people, R2; DEC-342) —
  DONE 2026-12-29, on staging:** home 262 visible words (889 before); full wording under `Rincian`; shared step block on `/`, `/fitur`,
  `/cara-kerja`; two older shopkeepers, one courier, 20 counter objects and six shops as SVG, also on Masuk, Daftar and the
  empty states of the workspace. The browser run now covers the public pages in Safari's engine too.
- **TASK-840 (`geraiexpress.com`: hero and rate check that answer the visitor, R2; DEC-341) — DONE 2026-12-28, on staging:** built by the
  second family, read and corrected here (focus after a weight, one destination in both places, 360 px card). Open:
  Safari is not covered by `e2e/brand.spec.ts`; a look on a real phone. Follow-up on staging the same day: below 960 px
  the steps sit under the picture and the name card follows.
- **TASK-839 (the DEC-340 layouts at `Ukuran Teks` 112.5% and 125%, R2) — DONE 2026-12-28, on staging:** measured at 360, 390, 768,
  820 and 1280 px for Pemilik, Kasir and Super Admin. No page scrolled sideways; cut were a rupiah amount in `Ringkasan
  periode`, the period, the third queue chip, the Kasir counts, console card titles and one COD choice of Paket Massal,
  and a Kasir step landed 5 px under its bar. All wrap or clear now (`e2e/beranda.spec.ts`, 125% at 390 and 360 px).
- **TASK-835, production part — DONE 2026-12-30 (owner approval, one read-only query, totals only):** the rule of DEC-332
  refuses 0 of 13 `tenants.name`, 0 of 11 `tenant_applications.business_name` and 0 of 11 outlet names in production.
- **TASK-838 (new Beranda and calmer lists on both consoles, R2; DEC-340) — BUILT 2026-12-28:** branch `task-1227-admin-uiux`;
  the review of 2026-12-28 found three P1 and five P2, all answered
  (`docs/visual/concepts/admin-dashboard-uiux-2026-12-27.md` §8). CI green with WebKit, staging probes 5 of 5.
- **Structure backlog, no user effect:** tenant-side retention.

### Owner decisions (do not build before an answer)

- Tickets and claims keep working for a restricted seller (DEC-307): confirm.
- A new password containing `mengantar`, an ordinary verb, is refused (DEC-305): confirm.
- An approved claim refund is not added back to Laba Kas, so a lost parcel with a paid claim still shows the loss: add it?
- `Kontak › Pengirim › Riwayat` lists a sender's masked INVs to staff: accepted today (ADR-0005 treats the contact book as
  no reveal); close it?
- A TXT proof is asked only for a contested domain. Asking everybody closes the last gap and costs each owner one step.
- A claim of a courier without a published window can be closed 30 days after the last news (DEC-322): confirm the 30 days.
- How long media stays in the backup bucket (DEC-295).
- SPX gives part of the shipping cost back on a returned Non-COD parcel: count it in Laba Kas (TASK-845, `laba-kas-5`)?
- A transit scan that arrives before the pickup scan: move the parcel out of `Siap dijemput` at once (`sync-status-4`)?
- Paket Massal and API drafts charge no counter fee; the page says so (DEC-349): charge it there too?

### Owner actions (an agent cannot do these)

- TASK-604: courier pilot with real parcels, one real ticket round-trip, one real cancel.
- `ALERT_WEBHOOK_URL` (TASK-602) and the repository secret `PROBES_ALERT_WEBHOOK_URL`.
- With Mengantar: the partner webhook secrets; why one gerai's first order was refused five times; access to the
  regular-discount and courier-performance figures.
- The private bucket `geraiexpress-media-backup-production` exists with its locks (2026-12-29);
  `TENANT_RESTORE` stays `off` until a staging drill passes.

## Open

No open feature task besides `Agent-ready` above and `Pending` below.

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
  their tests, `e2e/auth-stage.spec.ts`, `wrangler.jsonc` (comment), `docs/{spec,runbooks}/`,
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
  disabled; spec 10/09/01, and `OBSERVABILITY.md` updated in the same change.

### Post-launch (P2)
- **TASK-702** Sender stamp card (PR-23, P2, counsel first) · **TASK-703** Multi-outlet owner (PR-24, P2).
- **TASK-704** Shift & Laci Kasir UI (P2, DEC-241 — API, route, drawer math and tests kept; UI hidden until owner asks).
- **TASK-1227-Y3** A losing concurrent re-add of a Super Admin ends the fresh sign-in of the admin who was just re-added (P3, R4, `docs/review/WAVE-2026-12-25/DISPOSITION.md` §17.1). Done when: the session statement of `POST /admins` runs only for the batch whose upsert won, with a test of the interleaving, read by the second family. DONE 2026-12-27 (second-family read: APPROVE, §17.2): the statement runs only when the audit row of its own batch exists (`apps/worker/src/api/owner.ts`; D1 only, no migration), and `test/auth/super-admin.test.ts` holds the losing batch until the re-added admin has signed in.
- **TASK-1227-S2** Shift close and open without an `idempotency_key` (P3, R3, finding S2 of the 2026-12-27 re-check).
  DONE 2026-12-27 (second-family read: APPROVE, DISPOSITION §17.3). No migration was needed: the audit row of `shift.open` and
  `shift.close` already names the shift, so it now keeps the key too, and `priorShift`
  (`do/gerai-vault/shift/actions.ts`) answers a repeated request with that shift. The route requires the
  `Idempotency-Key` header; the shift page (hidden, DEC-241, TASK-704) sends one key per form. **Done when:** a second
  close with the same key returns the first closed result and writes no second audit row or notification; a different key
  on a closed shift still answers 409 (`test/shift/shift.test.ts`).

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
