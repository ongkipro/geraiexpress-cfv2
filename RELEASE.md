# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-13-mengantar-key-card
Base: 1907c73
Head: 98f4259
Environment: production
Declared-Risk: R1
Staging-Worker: 72a67f43-3c0e-4ddd-be31-f56ddcb6cad4
Production-Worker: 082abe61-ea0b-4956-a4b2-c8166cb67984
Rollback-Ref: ba9551e2-2633-46ca-87fa-962a2c2c937c
Rollback-Command: pnpm exec wrangler rollback ba9551e2-2633-46ca-87fa-962a2c2c937c --env production
Backup-Proof: D1 Time Travel bookmark 000019fd-00000000-00005140-2d897c611c36e4072e5e2c4638448e49 (production `DB`, read 2026-12-13 before deploy; no migration in this release)
Status: DEPLOYED (2026-12-13)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `ba9551e2-2633-46ca-87fa-962a2c2c937c` (`1907c73`, 2026-12-12).
Deployed `082abe61-ea0b-4956-a4b2-c8166cb67984` from `98f4259` on 2026-12-13 by `pnpm deploy:production --local-ci`
(DEC-274): local CI PASS (unit 315, Worker 584, e2e 209/209), no D1 migration, tenant DO 0 migrated / 10 current,
6/6 production probes PASS. Owner approval: "ya lanjutnya dan sempurnakan" (2026-12-13), answering the production go-ahead for TASK-746.

- `Base` is the last deployed commit (`1907c73`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted Actions is still refused for billing; `pnpm deploy:production --local-ci` runs
  `pnpm check` and `pnpm e2e` on the exact `HEAD`. Staging local CI on `2453720` passed (Worker 584, unit 315, e2e 209).
- `Declared-Risk` is `R1`:
  - TASK-746: Pengaturan › Mengantar shows an `API Key Mengantar` card for Partner-registered gerai
    (`Tersimpan otomatis · Kunci vN`, `Sinkronkan API Key` inside, no input field).
  - Test-only fixes found by the local gate (each passed in isolation): `finance.test.ts` PII regex matches the
    masked account number only; `quote.spec.ts` waits 15 s for the requote after packing and fee edits;
    `mengantar-config.test.ts` keeps the Partner quota 429 check inside one calendar minute.
- **Rollback rule:** frontend-only, no `TENANT_SCHEMA_VERSION` bump, no D1 migration; `Rollback-Command` is safe.
