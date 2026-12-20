Release-ID: REL-2026-12-20-tiket-admin-ui
Base: 54b7fc5
Head: e2126d8
Environment: production
Declared-Risk: R3
Staging-Worker: 15cc8866-ed20-407c-bb38-ee5c3539f309
Production-Worker: 283e7056-72a0-4591-a484-b9c672bbcc14
Rollback-Ref: none (roll-forward only: TENANT_SCHEMA_VERSION v26 → v27)
Rollback-Command: none — fix forward and redeploy (DEC-254/DEC-255); `e83db6ca-435b-48ac-b2a9-d663e7ef0029` is the previous Worker for reference only
Backup-Proof: D1 Time Travel bookmark 00002283-00000000-00005147-7232c135dfbfd64ed9f571563fa456d6 (production `DB`, read 2026-12-20 before deploy; no D1 control migration in this release)
Status: DEPLOYED (2026-12-20)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `e83db6ca-435b-48ac-b2a9-d663e7ef0029` (`54b7fc5`, 2026-12-17).
Deployed `283e7056-72a0-4591-a484-b9c672bbcc14` from `e2126d8` on 2026-12-20 by `pnpm deploy:production --local-ci`
(DEC-274): local CI PASS (unit 343, Worker 612, bundle-audit PASS 240 files / 0 maps / 0 secrets, e2e 224/224), D1
control migrations: none to apply, tenant DO 11 migrated v26 → v27 / 0 left, 6/6 production probes PASS. Owner approval:
"Lanjut production" (2026-12-20), given after being told the release carries tenant migration v27 (roll-forward only).

- `Base` is the last deployed commit (`54b7fc5`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted Actions is still unavailable; `pnpm deploy:production --local-ci` ran `pnpm check`
  and `pnpm e2e` on the exact `HEAD`. Staging local CI on the same `e2126d8` passed (Worker `15cc8866`).
- `Declared-Risk` is `R3`:
  - TASK-745: Tiket — Mengantar tickets and claims (Public API 2.3.0) mirrored in the tenant object (tenant migration
    `0027_mengantar_tickets`), polled sync, create by INV, cashier never receives claim amounts.
  - TASK-749: Beranda Perlu tindakan with tickets/claims, stuck-by-age, INV jump from search.
  - TASK-753..760 / DEC-277..281: volum-admin shell, brand-blue colour layer, phone and tablet Beranda, Kasir progress
    bar, benchmark coverage on every Gerai list, meaning icons, timeline event icons, Detail step tracker. UI only.
- Post-deploy check: `do:migrate` reports every tenant current at v27; `/healthz` 200 on apex, app, owner, hooks,
  mini-site probe and relay.
- **Rollback rule:** roll-forward only. Rolling the Worker back below v27 makes upgraded gerai answer
  `TENANT_NOT_READY` until newer code is redeployed.
