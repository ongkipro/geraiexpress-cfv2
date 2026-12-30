Release-ID: REL-2026-12-30-second-wave
Base: 2861d60
Head: be8ac2bc
Environment: production
Declared-Risk: R4
Staging-Worker: e0a0f655-4495-4bfe-8d39-3a11986a63d8
Production-Worker: bed9bf0c-a5b4-4d00-b8ec-52ab4717e569
Rollback-Ref: none (roll-forward only, tenant schema 27 to 29)
Rollback-Command: none; fix forward and release again (DEC-254)
Backup-Proof: no D1 bookmark was read before this deploy. D1 Time Travel can still address the minutes before 2026-12-30T05:21Z by timestamp within its retention; migrations 0028 to 0031 only add.
Status: DEPLOYED (2026-12-30)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-765 to TASK-824, TASK-829 to TASK-834, TASK-838 to TASK-846 (up to DEC-365). The production Worker before it was
`62ad56e3` (`2861d60`, REL-2026-12-25-completion-pass, tenant schema v27). Owner approval: "Deploy ke production", then
the owner's own approval of the GitHub `production` environment (2026-12-30).

- Released by `deploy-production.yml`, run 52674173697: `verify`, then `deploy`; bundle audit PASS (367 files, 0 maps,
  0 secrets), D1 `0028` to `0031`, 13 of 13 tenant objects v27 to v29, probes 6/6.
- **Independent review:** `docs/review/WAVE-2026-12-25/DISPOSITION.md` §12 to §17.1. The last fixes and the colour and
  motion work were not read by the second family.
- **Not proven on a real order:** see `STATUS.md` › `Now`. TASK-844 still needs one real COD quote.
- **Rollback rule:** never `wrangler rollback` past this release; an older Worker refuses every migrated gerai.
- **Not in this release:** `684439c5` (marker on the homepage, DEC-366).
