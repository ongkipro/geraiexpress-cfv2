# Status — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2027-01-02
Status: **LIVE** on the Cloudflare account `GeraiExpress` (`f235ecdb5517054b386c6d413569a103`). Production runs commit `fb015cef` (REL-2027-01-01-bantuan-wilayah), Worker `7b1a876c-7922-4faf-a97c-0f32a61cbcc2`, D1 at control `0033`, tenant schema 30.
State: LIVE; the wave of 2026-12-25 runs in production since 2026-12-30 (`be8ac2bc`, `6deba2ba`, `c01cf5c2`, `279fd435`, `b8d28ea1`, `a59021ac`, `1fa76f1a`, `ee982222`, `c8e75771`, `9cfdbcdf`, `e04cbf33`, `69b048a6`, then `fb015cef`), and on staging, with the new Masuk and Daftar, the new `geraiexpress.com` and the answers to the independent review of `main` (TASK-765 to TASK-824, TASK-829 to TASK-834), the centred forms with their foot band (DEC-333), the refined hero with still courier logos (DEC-334) Masuk and Daftar from the top on phones (DEC-335) and the wordmark as the logo everywhere with GE lettermark icons (DEC-336): thirteen small answers to the recheck of 2026-12-27, and its reviewed R3 answers on console access, Keuangan sums, console audit and signed-in Masuk: commit `be8ac2bc` (adds the single retry of a slow deploy probe, TASK-1227-Y3, TASK-1227-S2, the framed sheet of Masuk, DEC-339, the new Beranda, DEC-340, enlarged text, TASK-839, the interactive homepage, DEC-341, and the redesign of all public pages with the new hero, DEC-342 to DEC-344, the COD fee paid by the recipient, DEC-345, the full review of the workspace, the console and the Mengantar sync, DEC-346 to DEC-353, and the second review with colour and light motion, DEC-354 to DEC-365, then `684439c5` with the marker on the homepage, DEC-366, then `5539749b` with search, link previews and the codemap, DEC-367, then `6deba2ba` with the still frame, one area input, the pinned pay foot and soft fields, DEC-368 to DEC-371, then `aec18f32` with level columns in Cek Ongkir, TASK-852, then `2feb20ba` with every courier price on the marker, DEC-372, then `c01cf5c2` with the phone review, DEC-373, then `dc5e1c22` with the Mengantar recheck, TASK-825 to TASK-828 and TASK-835, then `1fa76f1a` with TASK-856 to TASK-862, then `ee982222` with TASK-863 to TASK-865, then `c8e75771` with TASK-866), Worker `5e55f385-24c9-4008-9e2e-68cb6f0b1dcf`, tenant schema 29. The merge `dc5e1c22` is on staging only: the second family read the combination (APPROVE, `DISPOSITION.md` §21) and the count of gerai names is 0 refused (TASK-835), so its release waits for the owner only.
Review-Risk: R4 (tenant migration, money, sign-in, restore). Independent review by another model family: `docs/review/WAVE-2026-12-25/DISPOSITION.md`; no open finding.
Independent-Review-Head: `7c6e52fa` for the whole of `main` (§12.3; the answers to it in `fc5b774f` and the layout, logo and recheck work up to `0d1cdba7` are R2 at most and were not read by the second family); the R3 range merged in `35811a08` was read by the second family on its own, verdict APPROVE (§17, §17.1), and so were `3dfd5217..46f49740` (§17.2) and `c6241d6d..0fa04250` (§17.3); `33a148d4..97424aa0` and the answers up to `40e369e4` were read on 2026-12-30, claims answered (§20, §20.1)
Primary-Worker: `7b1a876c-7922-4faf-a97c-0f32a61cbcc2`

## Handoff

- **`main`** holds the whole wave (TASK-765 to TASK-824, TASK-829 to TASK-834).
- **Checkpoint 2027-01-01:** everything up to TASK-892 is in production, except the list below and TASK-881 (ad tracking, its own release) (discount rules follow the Mengantar account DEC-379, `/status`
  DEC-380, demo DEC-381, Dashboard Gerai DEC-382, `Aktifkan akun Mengantar` DEC-383). Guides DEC-384
  and DEC-386, borders DEC-385. Released last: TASK-883 (area search, DEC-397), TASK-882 (DEC-396), TASK-880 (DEC-391,
  DEC-392: the gerai API is off until Super Admin turns it on), TASK-878 (DEC-389, DEC-390, DEC-394, DEC-395), TASK-877 (DEC-388), TASK-876 (DEC-387).
- **Waits for a release:** TASK-879 and TASK-889 (guides), TASK-893 (`Panduan` and WhatsApp in the topbar, one set of guides, DEC-402), TASK-894 (stamp `DIPILIH`, DEC-403), TASK-895 (placeholders), TASK-896 (`/gerai-terdekat`, DEC-404, control `0035`), TASK-897 (icon rail), TASK-900 (short `/pembaruan`, DEC-406, and one notice per gerai about `/gerai-terdekat`), TASK-901 (slim period dropdown), TASK-902 (Beranda from the chart down, DEC-407), TASK-903 (audit of buttons, routes and flows, DEC-408; its sign-in part is reviewed, `docs/review/task-903/`), TASK-898 (`/pembaruan`, DEC-405), TASK-899 (logo in the floating header).
- **In the same release:** TASK-904 (`/cek-ongkir` on the brand site, DEC-409), TASK-905 (headlines and descriptions, DEC-410), TASK-906 (`Tombol Bermasalah`, DEC-411, control `0036`), TASK-907 (own area copy, Cek Resi in place, DEC-412, control `0037`), TASK-908 (smaller header logo), TASK-909 (UI round). One production release for everything, after the owner has checked staging (owner 2027-01-01).
- **Watch next:** the daily discount check: SAP reads 20 % or 30 % on all gerai but one, which is checked again on 2027-01-02 13.00 WIB; the first new gerai that registers (DEC-375: under a minute, about 7 after one retry), and the owner's
  small real order (balance before and after, then cancelled).
- **Start:** `docs/WORKFLOW.md` §1, then the first open task in `TASKS.md` › `Agent-ready`. Items under `Owner decisions`
  there are not built before the owner answers.
- **Production needs** the owner's own approval of each release in GitHub and green hosted CI on the exact SHA.
  Procedure: `docs/WORKFLOW.md` §8.
- **Roll-forward only: production is on tenant schema 30 since `69b048a6`; no Worker before it may go back.** `fb015cef` changed code only, so `69b048a6` is a safe way back. Before it: `6deba2ba`, `c01cf5c2`, `279fd435`, `b8d28ea1`, `a59021ac`, `1fa76f1a`, `ee982222` and `c8e75771` changed code only (`9cfdbcdf` adds one control column), so all of them and `be8ac2bc` are safe ways back. The live release carries tenant schema 29 (28 `pickup_hour`,
  29 `ways_out`). Once a gerai has migrated, a Worker from before it refuses that gerai with
  `TENANT_NOT_READY`, so a problem is fixed with a new release, not with a rollback (DEC-254). Control migrations
  `0028` to `0032` only add columns or tables. An older Worker also cannot read a format 2 export (DEC-308).
- **Staging** is deployed without asking once CI is green: `secrets-env run -- pnpm deploy:staging` from clean `main`.

## Now

**Wave of 2026-12-25, in production since 2026-12-30.** The main changes:

- **Account:** sign-in on `app.` with an emailed code, forgot password, Masuk and Daftar as different pages, limits
  taken before every comparison, link tokens out of request addresses (DEC-303 to DEC-305).
- **Dispatch and money:** a missing resi names its cause; COD is never held for balance; cancel, pay and read-back of
  one batch take turns; a lost Paket Massal step resumes by itself; Laba Kas subtracts what Mengantar took back; a restricted or suspended gerai starts nothing new; Keuangan has a period, CSV and the COD owed
  to senders (DEC-291, DEC-293, DEC-300, DEC-301, DEC-307, DEC-310, DEC-313, DEC-320).
- **Desk:** claims follow tickets and published windows, weight appeals are guided, returns and courier cancellations
  have their own steps, a preferred pickup hour, a handover can be undone, a quote ends when the outlet moves (DEC-298, DEC-299,
  DEC-306, DEC-311, DEC-316).
- **Data safety:** streamed exports, a daily second copy of media, restore of a real gerai (off in production), erasure
  of a contact's personal data, retention of old rows (DEC-294, DEC-295, DEC-297, DEC-308, DEC-309).
- **Console:** alerts, Mengantar API health, email release, audit detail, discount work (DEC-312).

**Checks on the final code (`fc5b774f`):** typecheck, lint, 543 unit, 1,484 Workers and 468 Playwright tests, build and bundle
audit passed. Details: `BUILD-LOG.md`.

**Proven only against the mock, documents or synthetic rows, never on a real order:** cancel read-back and its refund,
courier refusals on create, a paid `pay-unpaid`, ticket and claim round-trips, claim refunds, pending weight
adjustments, proofs of delivery, failed pickups, switching a return address off. Do not report these as working in
production.

**Proven only locally, needs staging (TASK-807):** the real Turnstile widget under the new referrer policy and host
check, delivery of the emailed code, point-in-time recovery and the object restart.

**Shown on staging for the two staging gerai only:** the media copy (2026-12-25) and one export with a scratch restore per
snapshot format (format 1 on 2026-12-25, format 2 on 2026-12-26). The largest export there is 47 kB, so the memory use
of an export for a large gerai is still unmeasured.

## Next

1. **After the release:** one real COD quote with `Dibayar penerima` in a signed-in gerai (TASK-844); nobody has looked at signed-in screens on production yet.
2. **In the first days:** keep `TENANT_RESTORE` at `off`. Expect one extra
   new-device email per person, and one round of announcements for discount gaps that were never announced.
3. **After `main`:** `pnpm deploy:prober` (TASK-775).
4. **Owner decisions** are listed in `TASKS.md`; nothing accepted is left unbuilt.
5. **Owner on-device checks (open):** one Kiriman Satuan to a printed 58 mm label, one Paket Massal of 2 to 3 rows, one
   registration in production with an email that has no Mengantar account.
6. **Owner with Mengantar:** the partner webhook secrets for staging and production (until then both URLs answer 404),
   and why one gerai's first order was refused five times.
7. Later, when the owner schedules it: TASK-702 (sender stamp card, counsel first), TASK-703 (multi-outlet owner),
   TASK-704 (Shift & Laci Kasir UI).

## Blockers

- **Opening public registration:** a clean pilot parcel with a paid `pay-unpaid` (TASK-604) and a real
  `ALERT_WEBHOOK_URL` with confirmed drill alerts (TASK-602).
- **Counsel review** (Permenkomdigi 8/2025 Art. 77 and masked labels; UU PDP retention): before masking is
  advertised (DEC-231, DEC-314).

## Known limits

- An order without an AWB, a refusal or an unpaid answer stays under reconciliation with `Batalkan` blocked.
- A customer display, and an owner's tab with Kasir, that is open during the deploy of this release needs one reload.
- After the release Laba Kas can fall and Selisih can shrink at the first sync: earlier figures counted money wrongly (DEC-357).
- The demo gerai needs a new seed before it shows a pickup time.
- A stranger can register a never-used domain name first; it goes live only if its owner then points it here (DEC-318).
- An API key with only `tracking:read` no longer finds a shipment by phone.
- Public holidays are not counted, so a SiCepat or iDexpress claim date can be too early; the row says so.
- A media file can be up to about 24 h without its second copy, and both buckets are in one account.
- Nobody reads a gerai's name or address before its mini-site is public (accepted, DEC-264).
- Local CI on the shared machine is load-sensitive; hosted `ci.yml` is the gate. DEC-274 (production on local CI) applies
  only while hosted Actions cannot run.

## Standing rules

- `STATUS.md` is the only workflow-state authority; `TASKS.md` is the only execution queue.
- Docs English, product UI Indonesian (DEC-217). Desk-scale size contract (`design/admin-contract.json`, DEC-239) for every admin screen.
- No production deploy, DNS, VPS or Mengantar production action without explicit owner approval at the time.
- The repository is public (DEC-283): synthetic data only, no private Partner documentation.

History: `docs/archive/STATUS-HISTORY-2026-12-25.md` (this file until 2026-12-25), older ones beside it, releases in `BUILD-LOG.md`.

<!-- Keep Now/Next/Blockers within the first 80 lines and this file under 12 KB; history goes to docs/archive/ and BUILD-LOG.md. -->
