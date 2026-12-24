Release-ID: REL-2026-12-25-completion-pass
Base: 799f263
Head: 2861d60
Environment: production
Declared-Risk: R4
Staging-Worker: 7d07dc86-8f25-400d-aa42-9deccc69aa50
Production-Worker: 62ad56e3-23a1-4420-8a65-14ac78722367
Rollback-Ref: 00a2ddab-1977-47a3-81f1-8c13292ad5a9
Rollback-Command: pnpm exec wrangler rollback 00a2ddab-1977-47a3-81f1-8c13292ad5a9 --env production
Backup-Proof: D1 Time Travel bookmark 000028b9-00000028-0000514b-089b036090ddd35844805748ca478c53 (production `DB`, read 2026-12-25 before deploy; no migration in this release)
Status: DEPLOYED (2026-12-25)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-763 (DEC-283 to DEC-289). The live production Worker before this release was `00a2ddab` (`799f263`,
REL-2026-12-20-auth-navigation, tenant schema v27). Owner approval: "lanjut production", then the owner's own click on
the GitHub `production` environment (2026-12-25).

- `Base` is the last deployed commit and is an ancestor of `Head`. App code equals `345cd93`, the commit tested on
  staging; `2861d60` adds documents only.
- **First release through `deploy-production.yml`** (DEC-263/DEC-288): run 51638263153, `verify` then `deploy`;
  bundle-audit PASS (244 files, 0 maps, 0 secrets), no D1 migration, 11 tenants already current at v27, probes 6/6.
  Repeated from this workspace after the deploy: probes 6/6, live version `62ad56e3` at 100%.
- **Independent review:** agy (Gemini 4 Neon XHigh) gave CHANGES REQUIRED with 25 findings; none was judged to block
  this release, because the P1 items already existed in production or were not worse than it. The fixes follow in the
  next release.
- **Not proven on a real order:** cancel read-back, a courier refusal (`status: "error"`), the ticket round-trip.
- **Expected after the deploy:** the first polls move the backlog of delivered and returned parcels at once, and COD
  risk counters follow.
- **Rollback rule:** code-only and the previous Worker already runs schema v27, so `Rollback-Command` is safe.
