# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-17-issue-refusals-hsts
Base: 98f4259
Head: 54b7fc5
Environment: production
Declared-Risk: R2
Staging-Worker: 4caeeaa6-7c74-4c69-a281-fcc48df21f48
Production-Worker: e83db6ca-435b-48ac-b2a9-d663e7ef0029
Rollback-Ref: 082abe61-ea0b-4956-a4b2-c8166cb67984
Rollback-Command: pnpm exec wrangler rollback 082abe61-ea0b-4956-a4b2-c8166cb67984 --env production
Backup-Proof: D1 Time Travel bookmark 00001e37-00000028-00005143-e6870bf6bb0552d6acdd6fe9c644153a (production `DB`, read 2026-12-17 before deploy and migration 0027)
Status: DEPLOYED (2026-12-17)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `082abe61-ea0b-4956-a4b2-c8166cb67984` (`98f4259`, 2026-12-13).
Deployed `e83db6ca-435b-48ac-b2a9-d663e7ef0029` from `54b7fc5` on 2026-12-17 by `pnpm deploy:production --local-ci`
(DEC-274): local CI PASS (unit 315, Worker 590, bundle-audit PASS, e2e 209/209), D1 control migration 0027 applied,
tenant DO 0 migrated / 11 current, 6/6 production probes PASS. Owner approval: "comit push deploy dan checkpoint"
(2026-12-17), then "Deploy 747 + 748" when told that TASK-747 (HSTS, migration 0027) ships in the same release.

- `Base` is the last deployed commit (`98f4259`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted Actions is still refused for billing; `pnpm deploy:production --local-ci` ran
  `pnpm check` and `pnpm e2e` on the exact `HEAD`. Staging local CI on `9b10008` passed (Worker 590, unit 315, e2e 209).
- `Declared-Risk` is `R2`:
  - TASK-747: HSTS `max-age=31536000` on platform-owned hosts (not customer custom domains, no includeSubDomains or
    preload); apex brand CSP with SHA-256 per inline script; covering index `public_api_events_outcome_minute`
    (migration 0027, expand-only) for the 5-minute auth-spike check; Owner console split per route.
  - TASK-748: an issue refusal is stored as Indonesian copy on the shipment, the catch-all copy no longer blames the
    recipient, the journal keeps a redacted provider reason, `shipment.issue` events, and `lastIssueError` in the
    health snapshot and the `issue_failed_streak` alert.
- Post-deploy check: `wrangler d1 migrations list` reports nothing to apply and the index exists in production `DB`;
  `strict-transport-security: max-age=31536000` on `geraiexpress.com`, `app.` and `owner.`.
- **Rollback rule:** no `TENANT_SCHEMA_VERSION` bump; migration 0027 is expand-only, so `Rollback-Command` is safe
  (the index stays). HSTS already cached by browsers stays for its max-age whatever the Worker version; HTTPS on these
  hosts is required anyway.
