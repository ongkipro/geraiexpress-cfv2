Release-ID: REL-2026-12-31-console
Base: ee982222
Head: c8e75771
Environment: production
Declared-Risk: R1
Staging-Worker: 5e55f385-24c9-4008-9e2e-68cb6f0b1dcf
Production-Worker: fc90823e-13bf-44bc-b62d-ebe7931022db
Rollback-Ref: e11e4cfa-0814-41c7-a074-ebae81d69f43 (`ee982222`, same tenant schema 29)
Rollback-Command: wrangler rollback e11e4cfa-0814-41c7-a074-ebae81d69f43 --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-31T05:50:53Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-866: the Super Admin console tidied on every tab; only `apps/web-owner` and its tests changed. The GitHub
`production` environment was approved.

- Released by `deploy-production.yml`, run 52907553613: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. Checked after the release: `owner.` serves the same bundle as staging and
  its source map answers 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** the console signed in on staging or production; the discount editor of one gerai was not looked at.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
