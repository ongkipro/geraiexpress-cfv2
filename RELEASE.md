Release-ID: REL-2027-01-01-bantuan-wilayah
Base: 69b048a6
Head: fb015cef
Environment: production
Declared-Risk: R2
Staging-Worker: 909398d0-97ee-4e28-9bfa-0db5fcbb1934
Production-Worker: 7b1a876c-7922-4faf-a97c-0f32a61cbcc2
Rollback-Ref: aa7b35f0-adea-4a6f-a861-d9ba45d2050c (`69b048a6`, same tenant schema 30 and control migration)
Rollback-Command: wrangler rollback aa7b35f0-adea-4a6f-a861-d9ba45d2050c --env production
Backup-Proof: not taken: no migration, code only
Status: DEPLOYED (2027-01-01 WIB, run finished 2027-01-01T10:28:35Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-884 and TASK-886 (floating brand header, phone menu), TASK-885 and TASK-887 (console signals, `Sudah beres`, WhatsApp help,
Workers traces off), TASK-888 (area search), TASK-891 (Masuk and Daftar indexable) and TASK-892 (line under the desktop menu).
The owner said "rilis" and the GitHub `production` environment was approved.

- Released by `deploy-production.yml`, run 53124248211: `verify`, then `deploy`; no migration, 15 of 15 tenant objects already current,
  probes 6/6. Read after the release: `/masuk` and `/daftar` have their own title and canonical and no noindex; `/kasir`, `/lupa-sandi`
  and `owner.` say noindex; a source map address answers 404.
- On staging before it: `gunungkidul` 1.2 s cold and 0.35 s warm, `purwo` 2.4 s cold and 0.37 s warm.
- **Known gap:** `gedangsari` and `saptosari` typed as one word find nothing; fixed in the next release.
- **Independent review:** none for this release (R2).
- **Not tried:** a signed-in gerai or console on production, a real Telegram alert, a real iPhone on production.
