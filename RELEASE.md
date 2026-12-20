Release-ID: REL-2026-12-20-auth-navigation
Base: 7d27457
Head: 799f263
Environment: production
Declared-Risk: R2
Staging-Worker: ea93a374-7ac7-4674-a1d3-51fd4ef06a62
Production-Worker: 00a2ddab-1977-47a3-81f1-8c13292ad5a9
Rollback-Ref: 9604e397-40f7-4044-aef9-a0cdd43d97be
Rollback-Command: pnpm exec wrangler rollback 9604e397-40f7-4044-aef9-a0cdd43d97be --env production
Backup-Proof: D1 Time Travel bookmark 0000230f-00000000-00005147-c13c291133d3001f2fefab4c6ae0aefd (production `DB`, read 2026-12-20 before deploy; no migration in this release)
Status: DEPLOYED (2026-12-20)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `9604e397-40f7-4044-aef9-a0cdd43d97be` (`7d27457`,
REL-2026-12-20-stepper-fix, tenant schema v27). Deployed `00a2ddab-1977-47a3-81f1-8c13292ad5a9` from `799f263` on
2026-12-20 by `pnpm deploy:production --local-ci` (DEC-274): local CI PASS (unit 343, Worker 613, bundle-audit PASS
241 files / 0 maps / 0 secrets, e2e 227/227), no D1 or tenant migration (11 tenants already current at v27), 6/6
production probes PASS. Owner approval: "Comit push deploy" (2026-12-20), after staging passed.

- `Base` is the last deployed commit (`7d27457`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted Actions still unavailable; local CI on the exact `HEAD`; staging on the same
  `799f263` passed (Worker `ea93a374`).
- `Declared-Risk` is `R2`: sign-in and registration UX (TASK-761, TASK-762, DEC-282). Masuk and Daftar are two linked
  pages without tabs; registration step 1 checks the gerai address live through the new public, IP-throttled
  `GET /onboarding/slug` (60/min, route-scan allowlisted); numbered stepper with step names; field errors clear on
  edit; auth pages use the brand action blue. No auth, session or Turnstile logic changed.
- Production smoke after deploy: `GET /api/app/onboarding/slug?slug=demo` → reserved-name message; `/masuk` 200.
- **Rollback rule:** code-only and the previous Worker already runs schema v27, so `Rollback-Command` is safe.
