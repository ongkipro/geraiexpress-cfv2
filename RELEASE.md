Release-ID: REL-2027-01-02-peta-otomatis
Base: 33dfb817
Head: 71c28d53
Environment: production
Declared-Risk: R2
Staging-Worker: ac254a1e-b4b2-4d71-8db7-0ce712f74ae4
Production-Worker: 2fe40653-ba6e-47d3-90da-b15ba538f7a3
Rollback-Ref: 33dfb817 (same tenant schema 31, same control 0038)
Rollback-Command: none run: a new release is the normal fix (DEC-254)
Backup-Proof: no separate copy taken for this release
Status: DEPLOYED (2027-01-02 WIB, run finished 2027-01-02T08:54Z, attempt 1)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-915 to TASK-919: gerai on the map by themselves with pick-point pins (DEC-416), the map page on every screen, menu marks as on
`geraiexpress.com`, `Tercepat` only where the estimate proves it, 161 kecamatan Mengantar writes differently. The owner approved the
GitHub `production` environment once.

- Released by `deploy-production.yml`, run 53265198370: no control migration to apply, 16 of 16 tenant objects already on schema 31,
  probes 6/6.
- Read after the release: public pages 200, HTTP of `geraimitra.com` and of a gerai site leads to HTTPS, no sideways shift and no page error at 13
  sizes from 320 to 2560 px on the map and the demo gerai, no console error at 390 and 1280 on `/fitur`, `/simulasi-kasir` and the map.
- **Open:** the map is still empty. The daily run at 02:00 WIB (2027-01-03) fills it and tells each owner once; 14 gerai are expected.
- **Known gap:** no production gerai has its own point yet, so each pin stands in the middle of its kecamatan until the owner sets one.
- **Not tried:** real pins on production, a signed-in gerai or console on production.
