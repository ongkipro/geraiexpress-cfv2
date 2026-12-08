# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-08-phone-kasir-and-review-fixes
Base: 34584d1
Head: 3367edd
Environment: production
Declared-Risk: R2
Staging-Worker: c0936881-1e91-45e4-a375-3850f00a07d9
Production-Worker: 9ab50d6a-61fc-4305-a0c8-fb0991d4582e
Rollback-Ref: 7986bf7f-c686-4a0b-948e-e2b6250cacff
Rollback-Command: pnpm exec wrangler rollback 7986bf7f-c686-4a0b-948e-e2b6250cacff --env production
Backup-Proof: NOT_REQUIRED
Status: DEPLOYED (2026-12-08)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
Staging and production have been live since 2026-11-18; the current live production Worker is version
`9ab50d6a-61fc-4305-a0c8-fb0991d4582e` (deployed 2026-12-08 from `3367edd` by `deploy-production.yml` run
`48067867279`, hosted `ci.yml` `48059721541` PASS on attempt 2, bundle audit PASS, D1 no pending migrations, tenant DO
1 initialised (`v0 → v26`, an object that had never been opened) and 5 already current, 6/6 production probes PASS
incl. relay; staging `c0936881-1e91-45e4-a375-3850f00a07d9` by `deploy-staging.yml` `48067602999`, 5/5 probes PASS;
logged in `BUILD-LOG.md`). Prior live rollback target: `7986bf7f-c686-4a0b-948e-e2b6250cacff` (`34584d1`, identical D1
and DO schema).

- `Base` is the last deployed/accepted commit (`34584d1`) and must be an ancestor of `HEAD`.
- `Declared-Risk` is `R2`:
  - TASK-719 to TASK-728 (R2): phone input and overlay model (DEC-260) — full-screen area search, inline contact
    form, sheets that fit above the keyboard, pickup point by GPS and map, phone menu search, WebKit iPhone
    Playwright project.
  - TASK-729 to TASK-731 (R2): kasir declutter and no layout jump while loading; Mengantar docs 2.0.8 / 2.0.9
    (return-address and dangerous-goods refusal copy).
  - TASK-734 (R2, DEC-261): courier collection is one-way — a late `PENDING PICKUP` no longer pulls a collected
    shipment back to `ready_for_pickup`.
  - TASK-732 (R2, DEC-262): gerai workspace review fixes at 1280 and 768, readiness in four steps with the webhook
    optional, selected toggles as a tint, Indonesian names for every courier status category.
  - TASK-733 (R2): Super Admin console, mini-site and customer display review fixes; seller key rotation outcome
    never over-claims.
  - Codex review per task to APPROVE, no open P0–P2 (`docs/review/TASK-719/` … `TASK-734/`).
- **Rollback rule (DEC-254, DEC-255, ADR-0006 §4, `docs/WORKFLOW.md` §8):** no D1 migration and no
  `TENANT_SCHEMA_VERSION` bump in this range (26 before and after), so `Rollback-Command` to `7986bf7f` is safe with
  owner approval.
- `Backup-Proof` is `NOT_REQUIRED` (no schema change; no data rewrite).
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
