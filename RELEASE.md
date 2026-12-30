Release-ID: REL-2026-12-31-agency-search
Base: 279fd435
Head: b8d28ea1
Environment: production
Declared-Risk: R2
Staging-Worker: c82d7e4a-1abb-4f16-9398-322abbc5ffac
Production-Worker: b0fc1139-a68d-4754-88bc-2093d62812e4
Rollback-Ref: 4d28de22-ac10-4142-a28c-67bb0bb31ef2 (`279fd435`, same tenant schema 29)
Rollback-Command: wrangler rollback 4d28de22-ac10-4142-a28c-67bb0bb31ef2 --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-30T17:39:08Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-858 to TASK-860 with DEC-374: the audit row of the platform policy, agency search words in titles and headings, the
public contact in the footer and on Hubungi Kami, `X-Robots-Tag: noindex` on the workspaces. Owner approval: "deploy
prodcution", then the owner's own approval of the GitHub `production` environment.

- Released by `deploy-production.yml`, run 52801956735: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. After it: the 13 public pages answer 200 with the new titles and contact,
  `app.` and `owner.` send `noindex`, source maps answer 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** signed-in screens on production, a real iPhone, a call or chat to the published number.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
- **Not in this release, on staging as `a59021ac`:** TASK-861.
