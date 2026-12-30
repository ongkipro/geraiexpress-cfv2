Release-ID: REL-2026-12-31-mengantar-recheck
Base: c01cf5c2
Head: 279fd435
Environment: production
Declared-Risk: R3
Staging-Worker: c11652a1-dbb1-4e1e-a980-cfcfb61a5a94
Production-Worker: 4d28de22-ac10-4142-a28c-67bb0bb31ef2
Rollback-Ref: 310de314-aee8-4e04-b271-90bd64cd39cf (`c01cf5c2`, same tenant schema 29)
Rollback-Command: wrangler rollback 310de314-aee8-4e04-b271-90bd64cd39cf --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-30T17:19:38Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The Mengantar recheck (TASK-825 to TASK-828, TASK-835 to TASK-837), no layout shift on the public pages (TASK-856) and the owner's own
correction of an email Mengantar refuses (TASK-857). The owner approved the GitHub `production` environment.

- Released by `deploy-production.yml`, run 52789873398: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. After it: the 13 public pages answer 200, the served pages carry the hero
  and fold fixes, source maps answer 404. In the first minute one request still got the page of the release before it.
- **Independent review:** second family APPROVE for the recheck, `docs/review/WAVE-2026-12-25/DISPOSITION.md` §21.
  TASK-856 and TASK-857 were not read by it.
- **Not tried:** signed-in screens on production, a real iPhone, a real order through the recheck (owner).
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
- **Not in this release, on staging as `b8d28ea1`:** TASK-858 to TASK-860 with DEC-374.
