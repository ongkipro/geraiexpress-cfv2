Release-ID: REL-2026-12-31-picture-texts
Base: b8d28ea1
Head: a59021ac
Environment: production
Declared-Risk: R1
Staging-Worker: a6508410-5ede-46f0-9036-da1951bbed9e
Production-Worker: a18f1902-43ac-4c06-9f5f-856ab11345fe
Rollback-Ref: b0fc1139-a68d-4754-88bc-2093d62812e4 (`b8d28ea1`, same tenant schema 29)
Rollback-Command: wrangler rollback b0fc1139-a68d-4754-88bc-2093d62812e4 --env production (code-only release, DEC-255; owner approval)
Backup-Proof: not needed; no D1 or tenant migration in this range.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-30T17:50:32Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-861, public pages only: picture texts, two agency answers in Tanya Jawab, the WhatsApp mark in the icon colour. The
owner approved the GitHub `production` environment.

- Released by `deploy-production.yml`, run 52806136094: `verify`, then `deploy`; D1 without new migrations, 13 of 13
  tenant objects already current, probes 6/6. After it: the 13 public pages answer 200 with the new mark, the picture
  texts and the new answer are served, the source map of `app.` answers 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** a real iPhone, a call or chat to the published number.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
