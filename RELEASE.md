# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-04-mengantar-207-refusals
Base: 1db403c
Head: 34584d1
Environment: production
Declared-Risk: R4
Staging-Worker: c24b1488-4a1c-4060-a606-9a100e39ff0d
Production-Worker: 7986bf7f-c686-4a0b-948e-e2b6250cacff
Rollback-Ref: 7ad24367-7047-4242-b8f9-7a01fcf20d68
Rollback-Command: pnpm exec wrangler rollback 7ad24367-7047-4242-b8f9-7a01fcf20d68 --env production
Backup-Proof: NOT_REQUIRED
Status: DEPLOYED (2026-12-04)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
Staging and production have been live since 2026-11-18; the current live production Worker is version
`7986bf7f-c686-4a0b-948e-e2b6250cacff` (deployed 2026-12-04 from `34584d1` by `deploy-production.yml` run
`47290171570`, hosted `ci.yml` `47286216771` PASS, bundle audit PASS, D1 no pending migrations, tenant DO 5/5 already
current, 6/6 production probes PASS incl. relay; staging `c24b1488-4a1c-4060-a606-9a100e39ff0d` by `deploy-staging.yml`
`47289517636`, DO 2/2 current, 5/5 probes PASS; logged in `BUILD-LOG.md`). Prior live rollback target:
`7ad24367-7047-4242-b8f9-7a01fcf20d68` (`1db403c`, identical D1 and DO schema).

- `Base` is the last deployed/accepted commit (`1db403c`) and must be an ancestor of `HEAD`.
- `Declared-Risk` is `R4`:
  - TASK-718 (R4): Mengantar Public docs 2.0.7 create-order refusals — Indonesian `dispatch_error` copy for the 400
    "no order was created" and Double Coverage Area refusals (provider text in the journal only), `pickup.time_id is
    invalid` releases the cached slot, replayed answers without an order are read back before any refusal branch;
    codex R1–R4, no open P0–P2 (`docs/review/TASK-718/`).
  - DEC-259 (docs only): production Partner host stays `app.mengantar.com`.
- **Rollback rule (DEC-254, DEC-255, ADR-0006 §4, `docs/WORKFLOW.md` §8):** no D1 migration and no
  `TENANT_SCHEMA_VERSION` bump in this range, so `Rollback-Command` to `7ad24367` is safe with owner approval.
- `Backup-Proof` is `NOT_REQUIRED` (no schema change; no data rewrite).
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
