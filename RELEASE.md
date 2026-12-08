# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-09-dispatch-readback-and-bulk
Base: 3367edd
Head: e8527c4
Environment: production
Declared-Risk: R3
Staging-Worker: 05a8673b-8d05-4979-bfba-e1662ea41328
Production-Worker: d07d1e99-00a2-4eed-9dbc-102f6a8335d1
Rollback-Ref: 9ab50d6a-61fc-4305-a0c8-fb0991d4582e
Rollback-Command: pnpm exec wrangler rollback 9ab50d6a-61fc-4305-a0c8-fb0991d4582e --env production
Backup-Proof: NOT_REQUIRED
Status: DEPLOYED (2026-12-09)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
Staging and production have been live since 2026-11-18; the current live production Worker is version
`d07d1e99-00a2-4eed-9dbc-102f6a8335d1` (deployed 2026-12-09 from `e8527c4` by `deploy-production.yml` run
`48157090652`, hosted `ci.yml` `48152363967` PASS, D1 no pending migrations, tenant DO 6/6 already current, 6/6
production probes PASS); staging `05a8673b-8d05-4979-bfba-e1662ea41328` by `deploy-staging.yml` `48156769947`, 5/5
probes PASS. Prior live rollback target: `9ab50d6a-61fc-4305-a0c8-fb0991d4582e` (`3367edd`, identical D1 and DO
schema).

- `Base` is the last deployed/accepted commit (`3367edd`) and must be an ancestor of `HEAD`.
- `Declared-Risk` is `R3` (money path):
  - TASK-738 (R3, DEC-267): an unknown create is read back by receiver name + WIB date range (Mengantar's `keyword`
    never searches `destinationMark`) and, when absent, re-sent under the same key and body inside 23 h; an
    accepted `pay-unpaid` is never paid again; `CANCEL_NOT_APPLIED`; the status poll is armed at once for an unknown
    create. Paket Massal continues big batches under new queue messages and re-queues a stalled batch.
  - TASK-736/737 (R2): a gerai is active at registration; phone lists and dates use shadcn; dashboard header.
  - DEC-266 (R1): staging may deploy on a local CI pass when hosted CI cannot run.
  - Review: twelve read-only lenses with adversarial verification on `e82f183`, then two independent reviewers on
    `7b80f2c`; every confirmed P1–P3 fixed with a test (`BUILD-LOG.md`).
- **Rollback rule (DEC-254, DEC-255, ADR-0006 §4, `docs/WORKFLOW.md` §8):** no D1 migration and no
  `TENANT_SCHEMA_VERSION` bump in this range (26 before and after), so `Rollback-Command` to `9ab50d6a` is safe with
  owner approval.
- `Backup-Proof` is `NOT_REQUIRED` (no schema change; no data rewrite).
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
