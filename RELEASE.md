Release-ID: REL-2026-12-31-panduan
Base: 9cfdbcdf
Head: e04cbf33
Environment: production
Declared-Risk: R1
Staging-Worker: 184c34c4-fa07-4df1-81de-b7cb1c368293
Production-Worker: 42b901fd-cc83-49db-abf2-c122ca55b121
Rollback-Ref: 47901850-436c-47f6-a58f-d045c69f822c (`9cfdbcdf`, same tenant schema 29 and control `0032`)
Rollback-Command: wrangler rollback 47901850-436c-47f6-a58f-d045c69f822c --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-31T11:01:29Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-869 (guide catalogue and header menu), TASK-874 (softer borders), TASK-875 (interactive guides). The GitHub `production`
environment was approved.

- Released by `deploy-production.yml`, run 52945845384: `verify`, then `deploy`; D1 without new migrations, 13 of 13 tenant
  objects already current, probes 6/6. Checked after the release: the guides used at 1280 and 390 without errors, all 132 guide
  pictures answer 200, the public pages serve the new field style, source maps of `app.` and `owner.` answer 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** Kasir signed in on production after the border change; a real iPhone.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
