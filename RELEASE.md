Release-ID: REL-2026-12-20-stepper-fix
Base: e2126d8
Head: 7d27457
Environment: production
Declared-Risk: R1
Staging-Worker: 7a548af3-3b8b-4208-b29f-359ac96932b2
Production-Worker: 9604e397-40f7-4044-aef9-a0cdd43d97be
Rollback-Ref: 283e7056-72a0-4591-a484-b9c672bbcc14
Rollback-Command: pnpm exec wrangler rollback 283e7056-72a0-4591-a484-b9c672bbcc14 --env production
Backup-Proof: D1 Time Travel bookmark 00002295-00000000-00005147-f7965a5368a9ce7097f3e7fbbafaea4d (production `DB`, read 2026-12-20 before deploy; no migration in this release)
Status: DEPLOYED (2026-12-20)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The live production Worker before this release is `283e7056-72a0-4591-a484-b9c672bbcc14` (`e2126d8`,
REL-2026-12-20-tiket-admin-ui, tenant schema v27). Deployed `9604e397-40f7-4044-aef9-a0cdd43d97be` from `7d27457` on
2026-12-20 by `pnpm deploy:production --local-ci` (DEC-274): local CI PASS (unit 343, Worker 612, bundle-audit PASS
240 files / 0 maps / 0 secrets, e2e 224/224), no D1 or tenant migration (11 tenants already current at v27), 6/6
production probes PASS. Owner approval: "Lanjut produktion" (2026-12-20), after being told this is a code-only fix.

- `Base` is the last deployed commit (`e2126d8`) and is an ancestor of `HEAD`.
- **CI evidence (DEC-274):** hosted Actions still unavailable; local CI on the exact `HEAD`; staging on the same
  `7d27457` passed (Worker `7a548af3`).
- `Declared-Risk` is `R1`: Detail Kiriman step tracker — an issued resi makes Pickup the current step (it showed
  "Dibuat & Resi: Sedang berlangsung" for `ready_for_pickup`); the demo seed writes the live `counter_multi` channel and
  Beranda's order-source card never shows a raw channel key. Found by the demo walkthrough after the previous release.
- Production demo reseeded 2026-12-20 after release (owner: "Rekomendasimu kerjakan"): `POST /internal/ops/seed-demo`
  → 201, 68 shipments / 24 senders / 32 recipients; D1 shows `demo-tenant-001` schema `27:ok`, 68 `shipment_index`
  rows, 0 API keys, status `active`. Old `bulk` rows are gone; the demo password stays the published default.
- **Rollback rule:** code-only and the previous Worker already runs schema v27, so `Rollback-Command` is safe.
