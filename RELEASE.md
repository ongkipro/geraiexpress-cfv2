# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-13-mengantar-key-card
Base: 1907c73
Head: (the `main` commit that records this manifest)
Environment: production
Declared-Risk: R1
Staging-Worker: 72a67f43-3c0e-4ddd-be31-f56ddcb6cad4
Production-Worker: (pending)
Rollback-Ref: ba9551e2-2633-46ca-87fa-962a2c2c937c
Rollback-Command: pnpm exec wrangler rollback ba9551e2-2633-46ca-87fa-962a2c2c937c --env production
Backup-Proof: D1 Time Travel bookmark 000019fd-00000000-00005140-2d897c611c36e4072e5e2c4638448e49 (production `DB`, read 2026-12-13 before deploy; no migration in this release)
Status: READY

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `ba9551e2-2633-46ca-87fa-962a2c2c937c` (`1907c73`, 2026-12-12).
Owner approval: "ya lanjutnya dan sempurnakan" (2026-12-13), answering the production go-ahead for TASK-746.

- `Base` is the last deployed commit (`1907c73`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted Actions is still refused for billing; `pnpm deploy:production --local-ci` runs
  `pnpm check` and `pnpm e2e` on the exact `HEAD`. Staging local CI on `2453720` passed (Worker 584, unit 315, e2e 209).
- `Declared-Risk` is `R1`:
  - TASK-746: Pengaturan › Mengantar shows an `API Key Mengantar` card for Partner-registered gerai
    (`Tersimpan otomatis · Kunci vN`, `Sinkronkan API Key` inside, no input field).
  - Test-only: `finance.test.ts` PII regex matches the masked account number only.
- **Rollback rule:** frontend-only, no `TENANT_SCHEMA_VERSION` bump, no D1 migration; `Rollback-Command` is safe.
