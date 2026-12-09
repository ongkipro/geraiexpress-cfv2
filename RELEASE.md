# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-09-mengantar-key-and-pickup-area
Base: e8527c4
Head: 563827e
Environment: production
Declared-Risk: R3
Staging-Worker: 12bb023a-a857-43cb-a456-d74e522366a4
Production-Worker: a87885e5-3a33-46e2-88bb-e742b3fc6305
Rollback-Ref: d07d1e99-00a2-4eed-9dbc-102f6a8335d1
Rollback-Command: pnpm exec wrangler rollback d07d1e99-00a2-4eed-9dbc-102f6a8335d1 --env production
Backup-Proof: D1 Time Travel bookmark 000014d0-00000000-0000513c-8698962b0430c45d6ce2d1df0d316988 (production `DB`, read 2026-12-09 before migrations 0024/0025)
Status: DEPLOYED (2026-12-09)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The current live production Worker is version `a87885e5-3a33-46e2-88bb-e742b3fc6305` (deployed 2026-12-09 from
`563827e` by `deploy-production.yml` run `48309456285`, hosted `ci.yml` `48306142732` PASS, D1 control migrations
`0024_mengantar_base_discounts` and `0025_mengantar_key_change_code` applied, tenant DO 8/8 already current,
bundle-audit PASS, 6/6 production probes PASS); staging `12bb023a-a857-43cb-a456-d74e522366a4` by
`deploy-staging.yml` `48309255815`, 5/5 probes PASS. Owner approval: "lanjut ke production" (2026-12-09).

- `Base` is the last deployed commit (`e8527c4`) and is an ancestor of `HEAD`.
- `Declared-Risk` is `R3`:
  - TASK-740 (R3, DEC-269): a gerai's own Mengantar key is checked against Mengantar before it is kept; replacing a
    working key needs a 6-digit code to the owner's login email (atomic five attempts per code, spent only after the
    new key is accepted); a refused stored key is replaced without one; owner nudge dialog and key tutorial; saved
    key and Webhook Secret shown as saved. Review: agy Gemini 4 Neon XHigh, no P1, P2/P3 fixed
    (`docs/review/TASK-740/`).
  - TASK-739 (R3, DEC-268): Mengantar public base discount monitor (daily + on demand, never adopted), owner
    discount line, `/daftar` asks the account and email code last. Review: agy, 6 findings fixed
    (`docs/review/TASK-739/`).
  - TASK-741 (R2, DEC-270): pickup address picked as Kecamatan, then Kelurahan with kode pos.
  - Guide: registration and Profil Gerai screenshots recaptured (desktop + phone).
- **Rollback rule (DEC-254, DEC-255, `docs/WORKFLOW.md` §8):** no `TENANT_SCHEMA_VERSION` bump. D1 control
  migrations are expand-only: 0024 adds `mengantar_base_discounts`; 0025 adds `owner_action_codes` and rebuilds
  `email_outbox` with the same columns and a wider template check (rows copied by explicit column list). The previous
  Worker never reads the new tables and every template it writes is still allowed, so `Rollback-Command` to
  `d07d1e99` is safe with owner approval; data restore uses the `Backup-Proof` bookmark.
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
