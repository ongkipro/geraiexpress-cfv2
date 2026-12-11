# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-12-mengantar-2-2
Base: b48e912
Head: 1907c73
Environment: production
Declared-Risk: R4
Staging-Worker: df86679a-e269-44c9-b242-5e75de290f39
Production-Worker: ba9551e2-2633-46ca-87fa-962a2c2c937c
Rollback-Ref: ff168f89-f07a-4b36-9c10-fa57d647cc53
Rollback-Command: pnpm exec wrangler rollback ff168f89-f07a-4b36-9c10-fa57d647cc53 --env production
Backup-Proof: D1 Time Travel bookmark 000017ce-00000020-0000513e-6589649b15b6c3aab19d64a43eb21c76 (production `DB`, read 2026-12-12 before deploy; no migration in this release)
Status: DEPLOYED (2026-12-12)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `ff168f89-f07a-4b36-9c10-fa57d647cc53` (`b48e912`, 2026-12-10).
Deployed `ba9551e2-2633-46ca-87fa-962a2c2c937c` from `1907c73` on 2026-12-12 by `secrets-env run -- pnpm
deploy:production --local-ci` (DEC-274): local CI PASS (unit 315, Worker 584, e2e 209/209), bundle-audit PASS, no D1
migration, tenant DO 0 migrated / 9 current, 6/6 production probes PASS. Owner approval: "Deploy aja kalo tetep private karena local hujah hijau. Deploy ke production" (2026-12-12).

- `Base` is the last deployed commit (`b48e912`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted `ci.yml` is refused by GitHub for account billing (runs `48769848230`,
  `48773940529`), so the gate is local CI: `pnpm deploy:production --local-ci` runs `pnpm check` and `pnpm e2e` on the
  exact `HEAD` and deploys only when both pass. Staging local CI on `4b481ac` passed (Worker 584, unit 315, e2e 209).
- `Declared-Risk` is `R4`:
  - TASK-744 (R4, DEC-273): follow Mengantar Public API 2.1.0–2.2.0. `pay-unpaid` sends an `idempotencyKey` (a lost
    answer is retried under the same key; IN_PROGRESS/UNRESOLVED go to read-back) and reads both answer shapes;
    finance rescan uses `GET /invoices?updatedSince=` with a capped, resumable pass; Lion Minipack at the counter only
    (≤ 300 g, warning chip). agy Neon XHigh R1 + verification, no P0 (`docs/review/TASK-744/review-r1.md`).
  - DEC-274: `scripts/deploy/deploy.mjs` accepts `--local-ci` for production.
  - Test-only: `e2e/settings.spec.ts` stubs `window.print` (headless print in the test-print iframe could swallow the
    next click; 1 of 50 runs failed before, 100 of 100 passed after).
- **Rollback rule (DEC-254, DEC-255, `docs/WORKFLOW.md` §8):** no `TENANT_SCHEMA_VERSION` bump and no D1 migration, so
  `Rollback-Command` to `ff168f89` is safe with owner approval. Pay-unpaid journal rows written by the new code carry
  extra JSON fields that the old code ignores.
