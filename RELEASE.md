Release-ID: REL-2027-01-01-situs-gerai
Base: e04cbf33
Head: 69b048a6
Environment: production
Declared-Risk: R3
Staging-Worker: 54cd35db-0e11-4739-8550-456e248fb00a
Production-Worker: aa7b35f0-adea-4a6f-a861-d9ba45d2050c
Rollback-Ref: none. Roll-forward only: tenant schema 30 (`0030_situs.sql`); `42b901fd-cc83-49db-abf2-c122ca55b121` (`e04cbf33`, schema 29) refuses every gerai.
Rollback-Command: none; fix forward and release again (DEC-255)
Backup-Proof: D1 Time Travel bookmark `0000327d-00000020-00005153-ef11cb306e63bbe8d5a83d39cbbbcecb`, read before the deploy
Status: DEPLOYED (2027-01-01 WIB, run finished 2027-01-01T08:57:09Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-876 (gerai site set up by its owner), TASK-877 (hero follows the clock), TASK-878 (gerai front page), TASK-880 (Cek Ongkir per
kecamatan, gerai API off by default), TASK-882 (services not served are hidden) and TASK-883 (area search). The GitHub `production`
environment was approved.

- Released by `deploy-production.yml`, run 53112292764: `verify`, then `deploy`; control migration `0033_api_enabled.sql`, 14 of 14
  tenant objects migrated to schema 30, probes 6/6. Checked after the release on the demo gerai in Chrome: `/`, `/ongkir` and `/lacak` at
  390, 768 and 1280 without sideways scroll, one active row in the phone menu, `suko` lists Sukodono and Sukoharjo; demo, `/lacak` and
  `/kirim` say noindex; the API is off for all 14 gerai; source maps of `app.` and `owner.` answer 404.
- **Independent review:** TASK-878 and TASK-880, `docs/review/task-878-880/`. Not read by a second family: the layout and colour work after
  it, TASK-882 and TASK-883.
- **Not tried:** a price from `Hitung Ongkir` (Turnstile stops the check), a signed-in Kasir on production, a real iPhone on production.
