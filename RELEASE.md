Release-ID: REL-2026-12-30-phone-review
Base: 6deba2ba
Head: c01cf5c2
Environment: production
Declared-Risk: R1
Staging-Worker: 9b21292b-baae-40e0-9629-43b51ee3ab06
Production-Worker: 310de314-aee8-4e04-b271-90bd64cd39cf
Rollback-Ref: 233d7b48-c21b-47b6-96f6-fdd44f45b7c0 (`6deba2ba`, same tenant schema 29)
Rollback-Command: wrangler rollback 233d7b48-c21b-47b6-96f6-fdd44f45b7c0 --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-30)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-852 to TASK-855 with DEC-372 and DEC-373: level columns in Cek Ongkir, the same yellow marker behind every courier
price, and the phone review of the workspace. Owner approval: "deploy tampilan ke production", then the owner's own
approval of the GitHub `production` environment (2026-12-30).

- Released by `deploy-production.yml`, run 52765491987: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. After it: the 13 public pages answer 200, the marker is in the stylesheet
  served on `app.`, its source map answers 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** signed-in screens on production, a real iPhone. TASK-844 still needs one real COD quote.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
- **Not in this release, on staging as `279fd435`:** the Mengantar recheck (TASK-825 to TASK-828, TASK-835; second family
  APPROVE, `docs/review/WAVE-2026-12-25/DISPOSITION.md` §21), TASK-856 and TASK-857.
