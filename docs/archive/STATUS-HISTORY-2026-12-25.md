# Status history: STATUS.md as it stood until 2026-12-25

Verbatim copy, moved when STATUS.md was rewritten for the TASK-770 to TASK-812 wave. Nothing below is current.

---

# Status — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2026-12-24
Status: **LIVE** on dedicated Cloudflare account `GeraiExpress` (`f235ecdb5517054b386c6d413569a103`), commit `799f263` (`REL-2026-12-20-auth-navigation`: TASK-761, TASK-762, DEC-282) deployed 2026-12-20: production Worker `00a2ddab`; staging runs `345cd93` (TASK-763, Worker `7d07dc86`, 2026-12-24), D1 migration 0027, tenant schema v27 (11 production and 2 staging gerai, re-read 2026-12-24), 6/6 probes PASS at release. Next verified action: see `## Handoff`.
State: LIVE
Review-Risk: R2 (released; TASK-719 to TASK-734 codex to APPROVE per task, no open P0–P2; hosted `ci.yml` `48059721541` full Playwright matrix incl. WebKit iPhone PASS on attempt 2; prior `34584d1` TASK-718 live since 2026-12-04).
Independent-Review: `9cbbcbc` (`DEC-258` locked Partner Target bands, onboarding auto-sync, Cargo adoption, cashback UI cleanup) isolated R3 reviewer `9c44d1a9` R1 (1 P1 + 5 P2 fixed) → R2 **APPROVE** (0 P0/P1/P2); `cc4f56c` (`DEC-256` Super Admin partner discount schedule + UI/UX parity) isolated reviewer `7d5b9633` (1 P1 + 4 P2 fixed and re-verified); `DEC-257` (`3a59636`/`b447d1b`, centered app shell + SSR wide mode) R1–R2 **APPROVE** (`9ad2ce47`); `a1f0647` (`do:migrate` stale-isolate guard) R1–R3 **APPROVE** (`2a4441e5`); `16c2f20` (`TASK-604` live Mengantar drifts) R1–R2 **APPROVE** (`944d5612`); `TASK-706..714` R1–R4 **APPROVE** (`cx/gpt-6.2-sol`, `claude`). Prior history archived verbatim in `docs/archive/STATUS-HISTORY-2026-11-25.md`.
Primary-Worker: none active (last: Claude Code session, 2026-12-24, TASK-763)
Independent-Reviewer: Isolated Reviewer `9c44d1a9` (`9cbbcbc`), `7d5b9633` (`cc4f56c`), `9ad2ce47` (`3a59636`), `2a4441e5` (`a1f0647`), `944d5612` (`16c2f20`), `cx/gpt-6.2-sol` (`TASK-707..714`), `claude` (`TASK-706`)
Independent-Review-Head: `3367edd` (codex: `docs/review/TASK-719/` … `TASK-734/`; prior `34584d1` `TASK-718/`)

## Handoff (2026-12-24, for any agent or CLI)

- **State:** `main` is clean and pushed; no open worktree, unmerged branch or running job. App code is `345cd93` (hosted
  `ci.yml` 51582867393 green, on staging); later commits change documents only. Production still runs `799f263`.
- **Start:** `docs/WORKFLOW.md` §1, then the first open task in `TASKS.md` › `Agent-ready` (TASK-764 to TASK-769).
  Items under `Owner decisions` there must not be built before the owner answers.
- **Production release of TASK-763:** the owner was asked to try staging first and has not approved it. It needs
  the owner's explicit "lanjut production" for that release, and green hosted CI on the exact `main` SHA. Procedure:
  `docs/WORKFLOW.md` §8. Rollback target: Worker `00a2ddab` (no migration in between).
- **Staging:** the owner lets agents deploy staging without asking once CI is green (`secrets-env run -- pnpm
  deploy:staging`, from clean `main`).
- **Proven only against the mock, never on a real order:** cancel read-back, a courier refusal (`status: "error"`), the
  ticket round-trip. Do not report these as working in production.
- **Not reviewed independently:** each lane had a second agent of the same family. WORKFLOW §6 asks for an independent
  review at R3/R4; the owner has not requested one, so ask before production.

## Now

**TASK-763 (repository-wide completion pass, R4) built 2026-12-24, on staging, not in production:** two audits (UI/UX and feature or
Mengantar drift), then thirteen parallel lanes plus one follow-up lane, each with a second agent as reviewer. Main fixes: polling and Cek
Resi read the live Mengantar shape (they recorded nothing before), a cancel finishes on `deletedCount`, a courier
refusal is no longer shown as waiting for balance, an expired quote takes no counter money. Decisions DEC-283 to
DEC-289. No migration (tenant schema stays v27), so a rollback to `00a2ddab` is possible. **Release note:** the first polls
after a deploy move the backlog of delivered and returned parcels at once, and COD risk counters follow.

**DEC-276 interactive workspace, first slice built 2026-12-19 (TASK-749..752):** Beranda `Perlu dikerjakan` (three
columns, counts equal their lists), topbar `+ Buat` and bell pop-over, `?` shortcuts, phone bottom bar, Kiriman side
panel (`?lihat=`) and bulk bar → Cetak Massal (`?pilih=`), `Arti status`. Contract `docs/visual/11`; research
`docs/research/05`. This slice, TASK-745 and TASK-753 are in production.
Production 2026-12-20: REL-2026-12-20-tiket-admin-ui (Worker `283e7056`), REL-2026-12-20-stepper-fix (`9604e397`, the
rollback target), then REL-2026-12-20-auth-navigation (`00a2ddab`, live): Masuk and Daftar as two linked pages, live
gerai-address check, named stepper (TASK-761, TASK-762, DEC-282).

**DEC-277..279 visual overhaul 2026-12-19/20 (TASK-754..756):** volum-admin inset shell and zinc surfaces, brand-blue
colour layer (tinted status chips, coloured queues, tab counts, figure icons on every dashboard page), phone-only and
tablet Beranda compositions (`docs/visual/11` §7–§8). Kasir progress bar (DEC-280), benchmark coverage on every Gerai list (TASK-759),
meaning icons on every card and empty state (DEC-281). TASK-754..760 in production 2026-12-20 (`e2126d8`, Worker `283e7056`, REL-2026-12-20-tiket-admin-ui).

**TASK-745 (Tiket, R3) built 2026-12-19, in production 2026-12-20 (tenant v27, 11 gerai migrated):** contract (DEC-275, spec 04 §4, visual 06 §5);
backend and frontend built in parallel and integrated; inbox UX benchmark (`docs/research/04-TIKET-INBOX-UX-BENCHMARK.md`)
added oldest-wait-first, tab-return refresh, reply drafts and saved replies. `pnpm check` PASS (unit 338, Workers
610/610, bundle-audit PASS); e2e tiket + admin-shell 15 passed at 390/768/1280; agy Neon XHigh review 2 rounds, all
findings fixed (`docs/review/TASK-745/DISPOSITION.md`). Tenant migration 0027: a release with it is roll-forward only
(DEC-254). Not checked yet: a real Mengantar sandbox round-trip (sandbox host unreachable), a real iPhone keyboard pass.

Tree tidied (2026-12-19: `CODEMAP.md` adopted, `SYSTEM-MAP.md` recounted, `prototype/` and
dead code removed). Every task through TASK-748 is LIVE or DONE; the
per-task table up to `5ebe004` is in [`docs/archive/STATUS-HISTORY-2026-12-19.md`](docs/archive/STATUS-HISTORY-2026-12-19.md).

Mengantar docs (re-read 2026-12-24, production host): Public API **2.3.2**, Partner **2.2.0**. 2.3.0 publishes the Ticket
API (TASK-745's contract); 2.3.1 adds `customProducts[].sku` and documents `productOrders`, neither used by GeraiExpress;
2.3.2 adds a separate return address (`isReturnDifferentFromPickup`, `RETURN_*`) and deprecates `SHIPPER_*` on address
writes, which GeraiExpress never sends. The sandbox host answers again.

## Next

1. **TASK-745 (Tiket, R3), in production:** still open is one real ticket round-trip (create, reply, list): in the
   owner's own gerai, or in the sandbox once `sandbox.mengantar.com` answers.
2. **Owner on-device checks (open):**
   - `e8527c4`: one Kiriman Satuan to a printed 58 mm label (tap `Kiriman Satuan` in the sidebar before printing: the
     screen must stay), one Paket Massal of 2–3 rows (one with `Rp. 150.000`), the registration email in Gmail/Outlook.
   - `563827e`: register a test gerai with an email that already has a Mengantar account (dialog, key tutorial,
     `Tersimpan`, `Ubah API Key` code by email); Tarif › Kebijakan `Diskon Dasar Mengantar`.
   - Production: register one test gerai with an email that has no Mengantar account, then check in the console that
     onboarding is `connected`, the key is stored and Cek Ongkir shows rates (no real production Partner registration
     recorded yet).
   - Real-iPhone pass for TASK-719…728 (sheets above the keyboard, in-flow search) and the TASK-732 sidebar scrollbar hint.
3. **Owner with Mengantar:** register `https://hooks-staging.geraiexpress.com/webhooks/mengantar/partner` (sandbox) and
   `https://hooks.geraiexpress.com/webhooks/mengantar/partner` (production) and hand over both Webhook Secrets; then set
   `MENGANTAR_PARTNER_WEBHOOK_SECRET` on staging and ask for a test delivery (`x-webhook-test`, expect `webhook.inbox`
   outcome `partner_test`); production `wrangler secret put` needs owner approval. Until then both URLs answer 404.
   Also ask why one Partner-registered gerai's first order was refused 5× (idempotency keys `gx-<inv>-1..5`), or read the next
   `issue_failed_streak` alert, which now names the reason.
4. **Known open items (not changed):** who bears the difference when a paid INV can only be re-issued at another price
   (DEC-285); whether Mengantar really lists a deleted order as an empty result (documented, not tried on a real order);
   an order without an AWB, a refusal or an unpaid answer stays under reconciliation with Batalkan blocked; SPX
   `unsupportedPickup` still books a pickup; no restore RPC for a real gerai (R4, needs approval); uploaded media has no
   backup; `exceptions.test.ts:147` CI flake; nobody reads a gerai's name or address before its mini-site is public
   (accepted, DEC-264).
5. **CI:** the repository is public since 2026-12-24 (owner decision) and hosted GitHub Actions starts jobs again; DEC-274
   (production on local CI, owner-approved per release) applies only while hosted Actions cannot run. Local CI on this shared machine is load-sensitive: wait for load < 2 before a production gate.
6. Owner M6 gates before opening public registration: real `ALERT_WEBHOOK_URL` + confirm 20 `[DRILL]` alerts
   (`TASK-602`); live courier pilot + paid `pay-unpaid` verification on a clean Rp0 pilot account (`TASK-604`).
7. Post-launch P2 backlog when the owner schedules it: `TASK-702` (sender stamp card, counsel first), `TASK-703`
   (multi-outlet owner), `TASK-704` (Shift & Laci Kasir UI).

## Blockers

- Counsel review (Permenkomdigi 8/2025 Art. 77 vs masked labels; UU PDP retention; cashback vs e-money) — before masking is advertised (DEC-231) and before post-launch cashback ledger accrual (DEC-255).
- Clean Rp0 pilot parcel & paid `pay-unpaid` verification (`TASK-604`) + real `ALERT_WEBHOOK_URL` (`TASK-602`) before opening public registration.

## Standing rules

- `STATUS.md` is the only workflow-state authority; `TASKS.md` is the only execution queue.
- Docs English, product UI Indonesian (DEC-217). Desk-scale size contract (`design/admin-contract.json`, DEC-239) for every admin screen.
- No deploy, DNS, VPS or Mengantar production action without explicit owner approval at the time.

<!-- Keep Now/Next/Blockers within the first 80 lines and this file under 12 KB; history goes to docs/archive/ and BUILD-LOG.md. -->
