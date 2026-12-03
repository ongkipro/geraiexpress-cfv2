# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-04-combobox-mengantar-refresh
Base: 65a6b9e
Head: 1db403c
Environment: production
Declared-Risk: R4
Staging-Worker: 49b4b6ba-0d05-4432-ba20-0d3fbb78a840
Production-Worker: 7ad24367-7047-4242-b8f9-7a01fcf20d68
Rollback-Ref: 9146b41a-7a11-4d0e-8d5c-bbef8334531a
Rollback-Command: pnpm exec wrangler rollback 9146b41a-7a11-4d0e-8d5c-bbef8334531a --env production
Backup-Proof: NOT_REQUIRED
Status: DEPLOYED (2026-12-04)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
Staging and production have been live since 2026-11-18; the current live production Worker is version
`7ad24367-7047-4242-b8f9-7a01fcf20d68` (deployed 2026-12-04 from `1db403c` by `deploy-production.yml` run
`47166608568`, hosted `ci.yml` `47158571266` PASS, D1 no pending migrations, tenant DO 5/5 already current, 6/6
production probes PASS, live `app.geraiexpress.com` bundle `index-CWV0SW3Z.js` identical to staging with the TASK-717
`/daftar` chunk; staging `49b4b6ba-0d05-4432-ba20-0d3fbb78a840`, DO 2/2 current, 5/5 probes PASS; logged in
`BUILD-LOG.md`). Prior live rollback target: `9146b41a-7a11-4d0e-8d5c-bbef8334531a` (`65a6b9e`, identical D1 and DO
schema).

- `Base` is the last deployed/accepted commit (`65a6b9e`) and must be an ancestor of `HEAD`.
- `Declared-Risk` is `R4` (highest task in the range):
  - TASK-715 (R4): Mengantar Partner v2.0.0 / Public v2.0.7 refresh — stale seller key self-heal from the finance cron,
    courier-canceled orders cancellable, cancel claim and key-version fences, `paymentSettings` stripped from the invoice
    mirror, return-leg status categories, Partner 3xx alert; codex R1–R4, owner-accepted disposition.
  - TASK-716 (R2): admin anatomy polish (DEC-239) and the shadcn Combobox for area search; codex R4 APPROVE.
  - TASK-717 (R2): `/daftar` on the shared area picker, kode pos validation, `Coba lagi`; codex R4 APPROVE.
- **Rollback rule (DEC-254, DEC-255, ADR-0006 §4, `docs/WORKFLOW.md` §8):** no D1 migration and no
  `TENANT_SCHEMA_VERSION` bump in this range, so `Rollback-Command` to `9146b41a` is safe with owner approval.
- `Backup-Proof` is `NOT_REQUIRED` (no schema change; no data rewrite).
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
