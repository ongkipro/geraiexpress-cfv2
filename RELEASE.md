Release-ID: REL-2026-12-31-register-wait
Base: a59021ac
Head: 1fa76f1a
Environment: production
Declared-Risk: R3
Staging-Worker: ea5352fa-e302-47ba-94e7-274b0e77500c
Production-Worker: 93d3fe79-1715-4104-893d-e92776b48a85
Rollback-Ref: a18f1902-43ac-4c06-9f5f-856ab11345fe (`a59021ac`, same tenant schema 29)
Rollback-Command: wrangler rollback a18f1902-43ac-4c06-9f5f-856ab11345fe --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-30T18:44:29Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-862 with DEC-375: the Worker waits 35 s for a Mengantar registration and tries again after 2 minutes right after an
approval. The relay part (30 s) was installed on Coolify before it. The GitHub `production` environment was approved.

- Released by `deploy-production.yml`, run 52815656056: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6, repeated after the release; the source map of `app.` answers 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** a real registration of a new gerai with this version.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai. The
  relay rolls back on its own (runbook `partner-relay-production.md` §2 step 5); either side works with the other's old version.
