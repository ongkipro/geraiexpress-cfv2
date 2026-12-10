# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-10-cek-ongkir-tidy
Base: f77a402
Head: b48e912
Environment: production
Declared-Risk: R2
Staging-Worker: fe8ecca4-7a0e-40b8-aae1-a3cf6ccfc09a
Production-Worker: ff168f89-f07a-4b36-9c10-fa57d647cc53
Rollback-Ref: 7a4307e5-c96f-439d-b62c-412921bcc9b6
Rollback-Command: pnpm exec wrangler rollback 7a4307e5-c96f-439d-b62c-412921bcc9b6 --env production
Backup-Proof: D1 Time Travel bookmark 000015f9-00000000-0000513d-4417cb557350417d3069625e690c4c46 (production `DB`, read 2026-12-10 before deploy; no migration in this release)
Status: DEPLOYED (2026-12-10)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The current live production Worker is version `ff168f89-f07a-4b36-9c10-fa57d647cc53` (deployed 2026-12-10 from
`b48e912` by `deploy-production.yml` run `48523932412`, hosted `ci.yml` `48520186750` PASS, no D1 migration, tenant
DO 8/8 already current, bundle-audit PASS, 6/6 production probes PASS); staging `fe8ecca4` by `deploy-staging.yml`
`48512231412` (`3f79821`; later commits are docs and one e2e test), 5/5 probes PASS. Owner approval: "setelah
keseluruhan selesai lanjut production" (2026-12-10).

- `Base` is the last deployed commit (`f77a402`) and is an ancestor of `HEAD`.
- `Declared-Risk` is `R2`:
  - TASK-743 (R2, DEC-272): Cek Ongkir tidy-up. Non-COD courier price is the counter amount (shipping + packing +
    counter fee) with a line naming what it includes; rows render the request they were quoted for (no stale `Rp 0`
    after switching to COD); `Nilai barang` under the weight on Cek Ongkir and Kiriman Satuan; Cek Ongkir options
    folded; row action `Buat Kiriman`; title `Cek Ongkir`. Review + UAT U1–U10 PASS (`docs/review/TASK-743/uat.md`).
  - Test-only: `e2e/dashboard.spec.ts` polls the phone overflow check after resizing to 360 px.
- **Rollback rule (DEC-254, DEC-255, `docs/WORKFLOW.md` §8):** frontend-only change, no `TENANT_SCHEMA_VERSION` bump,
  no D1 migration, so `Rollback-Command` to `7a4307e5` is safe with owner approval.
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
