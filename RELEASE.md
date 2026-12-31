Release-ID: REL-2026-12-31-emails
Base: 1fa76f1a
Head: ee982222
Environment: production
Declared-Risk: R1
Staging-Worker: 98d10f61-49b5-4c55-b413-474eaa177b8f
Production-Worker: e11e4cfa-0814-41c7-a074-ebae81d69f43
Rollback-Ref: 93d3fe79-1715-4104-893d-e92776b48a85 (`1fa76f1a`, same tenant schema 29)
Rollback-Command: wrangler rollback 93d3fe79-1715-4104-893d-e92776b48a85 --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-31T05:10:01Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-863 to TASK-865 with DEC-376 to DEC-378: the public simulation with the product's own label and receipt, the
favicon without an outline, and every email redesigned with a transparent wordmark. The GitHub `production` environment
was approved.

- Released by `deploy-production.yml`, run 52832305150: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. Checked after the release: both email logos, `/cetak.js`,
  `/simulasi-kasir` and the favicon answer 200; the source maps of `app.` and `owner.` answer 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** a real mail opened in Gmail or Outlook.
- **Not in this release:** the Super Admin console (TASK-866, `c8e75771`), on staging only.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
