# Status — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2026-12-03
Status: **LIVE** on dedicated Cloudflare account `GeraiExpress` (`f235ecdb5517054b386c6d413569a103`), commit `65a6b9e` (`REL-2026-11-30-ui-interaction-polish`) deployed 2026-11-30 (staging Worker `3cdaac57-0613-49d8-9f5b-3d9846041683`, 5/5 probes PASS; production Worker `9146b41a-7a11-4d0e-8d5c-bbef8334531a`, 6/6 probes PASS + live edge CSS verified; control `0000`–`0023` current; all DO objects v26 `ok` — staging 2/2, prod 5/5; hosted `ci.yml` run `46289812091` **green**; Coolify `partner-relay` `RELAY VERIFY PASS 6/6`; live DNS `SPF`/`DMARC`/`DKIM cf2024-1` 3/3 PASS; `red-fixtures` 4/4 PASS).
State: LIVE
Review-Risk: R1 (released; `65a6b9e` interactive-state UI/UX polish across Admin, Brand & Mini-Site verified via `pnpm check` 516/516 Workers, 32/32 unit, hosted `ci.yml` `46289812091` full Playwright matrix & 9 live browser screenshots; prior R3 `9cbbcbc` `DEC-258` locked Partner Target bands + onboarding auto-sync + Cargo adoption + cashback UI cleanup R1–R2 **APPROVE** `9c44d1a9`)
Independent-Review: `9cbbcbc` (`DEC-258` locked Partner Target bands, onboarding auto-sync, Cargo adoption, cashback UI cleanup) isolated R3 reviewer `9c44d1a9` R1 (1 P1 + 5 P2 fixed) → R2 **APPROVE** (0 P0/P1/P2); `cc4f56c` (`DEC-256` Super Admin partner discount schedule + UI/UX parity) isolated reviewer `7d5b9633` (1 P1 + 4 P2 fixed and re-verified); `DEC-257` (`3a59636`/`b447d1b`, centered app shell + SSR wide mode) R1–R2 **APPROVE** (`9ad2ce47`); `a1f0647` (`do:migrate` stale-isolate guard) R1–R3 **APPROVE** (`2a4441e5`); `16c2f20` (`TASK-604` live Mengantar drifts) R1–R2 **APPROVE** (`944d5612`); `TASK-706..714` R1–R4 **APPROVE** (`cx/gpt-6.2-sol`, `claude`). Prior history archived verbatim in `docs/archive/STATUS-HISTORY-2026-11-25.md`.
Primary-Worker: Antigravity session, 2026-11-30
Independent-Reviewer: Isolated Reviewer `9c44d1a9` (`9cbbcbc`), `7d5b9633` (`cc4f56c`), `9ad2ce47` (`3a59636`), `2a4441e5` (`a1f0647`), `944d5612` (`16c2f20`), `cx/gpt-6.2-sol` (`TASK-707..714`), `claude` (`TASK-706`)
Independent-Review-Head: `9cbbcbc` (`65a6b9e` CSS-only R1 polish live on staging & production)

## Now

| Task | State | Evidence |
|---|---|---|
| **TASK-716** Admin UI anatomy polish + shadcn Combobox (R2) | **DONE 2026-12-03 (merged to `main`, not deployed)** | Stage A contract/spacing fixes + Stage B shadcn Combobox (`AreaPicker`, `PreciseAreaPicker`) + pre-existing Profil kecamatan stale-form bug fixed (`patchForm`). Admin geometry 0 FAIL on 19 routes × 390/1366/1536; affected Playwright specs green on 390 + 1280; codex R1–R3 CHANGES REQUIRED (all fixed or disposed, each new test mutation-checked) → R4 **APPROVE** (`docs/review/TASK-716/`). Follow-up: `/daftar` combobox migration after TASK-715 merges. |
| **TASK-715** Mengantar docs refresh audit (Partner v2.0.0, Public v2.0.7) + fixes (R4) | **IN REVIEW (branch `task-715`, not merged, not deployed)** | Stale seller key self-heal from the finance cron (`healRejectedKey`), Public API origin read-only in Super Admin, courier-canceled orders cancellable (refund once), `paymentSettings` stripped from the invoice mirror, forward/return status categories, Mengantar menu copy; spec 01/09/10, `OBSERVABILITY.md`, `docs/SYSTEM-MAP.md` refreshed. `pnpm check` 2026-12-03: unit 309/309, Workers 520/520, bundle audit PASS (after dropping a `PARTNER_*` code name from the owner bundle); mutations: self-heal cases fail with the cron wiring disabled; the courier-cancel, `paymentSettings` and `partner_api_redirect` cases fail when their fixes are reverted. Partner docs v2.0.0 re-read in full: relay host stays `app.mengantar.com` (unsigned probe 2026-12-03: `api-public` still 301s `/api/partner/v1/*`), a Partner 3xx alerts `partner_api_redirect`, Partner error codes get operator hints in Super Admin. Rendered at 390/1366 on local `wrangler dev` (`.dev.vars.example`, as CI): Super Admin `Public API Origin` read-only, gerai detail shows `PHONE_NOT_ALLOWED` with its hint; `/daftar` consent links Mengantar Terms and Privacy Policy (`e2e/auth-stage.spec.ts` DEC-250 3/3 on desktop-1280). Open: Partner host question asked, awaiting Mengantar (2026-12-03) on when `api-public` serves Partner routes directly; independent R4 review not yet run. |
| **TASK-714** `/panduan` illustrated user guide (R2) | **LIVE 2026-11-26 (`b923860`)** | Staging `ccbb248e` (5/5 probes) & Production `c603faca` (6/6 probes); live `https://geraiexpress.com/panduan` 200 (0 `Set-Cookie`), desktop + `-hp.webp` 200 `image/webp`, `sitemap.xml` 11 URLs; hosted `ci.yml` run `45802206472` green (502/502 Workers, 174/174 Playwright); `check-page.mjs` 11/11 0 fail 0 warn; `cx/gpt-6.2-sol` R4 **APPROVE** (`docs/review/panduan/`). |
| **TASK-706..TASK-713** + Kasir UX & `pollStatus` auto-reconcile (R4, DEC-255) | **LIVE 2026-11-26 (`b923860`)** | Shipped in `REL-2026-11-26-hygiene-and-panduan` (staging `CF_SAAS_ZONE_ID = "disabled"` verified live, `do:migrate` current, probes PASS); archived in `docs/archive/TASKS-706-713-2026-11-26.md`. |
| **TASK-601** Partner relay in production (R4) | **DONE 2026-11-23** | Coolify `partner-relay` co-hosted on `99ribu-prod` (`149.28.129.53`, DEC-235), `RELAY VERIFY PASS 6/6`, production `relay-health` probe PASS (`BUILD-LOG.md`, `docs/runbooks/production-zones.md` §6). |
| **TASK-603** Backups & remote restore drill (R3) | **DONE 2026-11-26** | Remote D1 Time Travel (stg & prod bookmarks), staging D1 export → APAC scratch D1 `geraiexpress-drill-20261126` (33/33 tables + exact row parity, 4.92 s import; scratch DB deleted post-verification), and R2 daily backups → scratch DO restore for `demo-tenant-001` (894 rows) & `probe` (3 rows) on both staging & production (exact SHA-256 match, < 1 s RTO, 422/409 refusals verified; `docs/evidence/TASK-603/drill-remote-2026-11-26.md`). |
| **TASK-602 / 604** Remaining M6 live owner gates | OPEN (owner-run) | Production & staging live (5/5 stg, 6/6 prod probes). Live prod Mengantar checks (`TASK-604`) executed 2026-11-26 (`docs/evidence/TASK-604/mengantar-prod-checks-2026-11-26.md`) incl. zero-debit `unpaid_hold` + idempotent replay + `pay-unpaid` + `DELETE /order`; **all 6 live contract drifts fixed** (float `balanceAmount`, `/invoices` signed cashflow & `typeAddBalance.total`, `pending_rescan` ISO `dateRange`, `DELETE /order` `typeRefund`, `pay-unpaid` `400 "balance is not enough"`, `0021` `SAP`/`spx`/`lion` rounding tolerances). Remaining: set real `ALERT_WEBHOOK_URL` + alert drill (`TASK-602`), clean Rp0 pilot courier parcels + paid `pay-unpaid` verification (`TASK-604`). |
| **Completed M1–M5, TASK-701/705, DEC-234..251** | DONE (archived) | Verbatim history preserved in `docs/archive/STATUS-HISTORY-2026-11-25.md` and `BUILD-LOG.md`. |

## Next

1. Owner M6 gates before opening public registration: set real `ALERT_WEBHOOK_URL` + confirm 20 `[DRILL]` alerts (`TASK-602`); complete live courier pilot + paid `pay-unpaid` verification on clean Rp0 Mengantar pilot account (`TASK-604`).
2. Post-launch P2 backlog when owner schedules it: `TASK-702` (sender stamp card, counsel first), `TASK-703` (multi-outlet owner), `TASK-704` (Shift & Laci Kasir UI).

## Blockers

- Counsel review (Permenkomdigi 8/2025 Art. 77 vs masked labels; UU PDP retention; cashback vs e-money) — before masking is advertised (DEC-231) and before post-launch cashback ledger accrual (DEC-255).
- Clean Rp0 pilot parcel & paid `pay-unpaid` verification (`TASK-604`) + real `ALERT_WEBHOOK_URL` (`TASK-602`) before opening public registration.

## Standing rules

- `STATUS.md` is the only workflow-state authority; `TASKS.md` is the only execution queue.
- Docs English, product UI Indonesian (DEC-217). Desk-scale size contract (`design/admin-contract.json`, DEC-239) for every admin screen.
- No deploy, DNS, VPS or Mengantar production action without explicit owner approval at the time.

<!-- Keep Now/Next/Blockers within the first 80 lines and this file under 12 KB; history goes to docs/archive/ and BUILD-LOG.md. -->
