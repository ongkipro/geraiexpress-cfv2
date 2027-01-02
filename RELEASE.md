Release-ID: REL-2027-01-02-resi-peta
Base: fb015cef
Head: 33dfb817
Environment: production
Declared-Risk: R3
Staging-Worker: 340d4fcf-186a-47ba-8302-48dc9c4a9fcf
Production-Worker: bb8f5d67-2072-42e0-bbd4-e5fbf876939e
Rollback-Ref: none: tenant schema 31, roll-forward only
Rollback-Command: none: fix with a new release (DEC-254)
Backup-Proof: no separate copy taken for this release
Status: DEPLOYED (2027-01-02 WIB, run finished 2027-01-02T05:16Z, attempt 2)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-879, TASK-889 and TASK-893 to TASK-914: one release for everything since `fb015cef` (new label, map on `geraimitra.com`, `/cek-ongkir`,
own area copy, load work of TASK-912). The owner asked for production once staging passed and approved the GitHub `production` environment twice.

- Released by `deploy-production.yml`, run 53213928182. Attempt 1 applied control `0035` to `0038` and deployed the Worker, then
  `do:migrate` gave up after 6 retries (28 s) on a stale isolate; no gerai was in `recovery`. Attempt 2, same commit: 16 of 16 tenant
  objects on schema 31, probes 6/6.
- Read after the release: public pages 200, `/gerai-terdekat` and `www`/HTTP of `geraimitra.com` lead to the map, no console error and
  no overflow at 390 and 1280 on `/fitur`, `/simulasi-kasir` and the map; `/cek-ongkir` shows live prices.
- The map lists no gerai until an owner agrees (DEC-404). The area copy fills in about ten hours.
- **Known gap:** 316 kecamatan have no rows in the area copy; 161 of them answered by TASK-915, next release.
- **Independent review:** `docs/review/` for TASK-903, TASK-906, TASK-907 and TASK-912.
- **Not tried:** the new label on thermal paper with a real scanner, a signed-in gerai or console on production.
