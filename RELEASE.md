# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-12-10-mengantar-partner-webhook
Base: 563827e
Head: f77a402
Environment: production
Declared-Risk: R3
Staging-Worker: ff08fc75-5d52-47ea-8c3e-784792febe1c
Production-Worker: 7a4307e5-c96f-439d-b62c-412921bcc9b6
Rollback-Ref: a87885e5-3a33-46e2-88bb-e742b3fc6305
Rollback-Command: pnpm exec wrangler rollback a87885e5-3a33-46e2-88bb-e742b3fc6305 --env production
Backup-Proof: D1 Time Travel bookmark 0000157b-00000014-0000513d-d8c93d6fd5037c87ae1d0229e3652bad (production `DB`, read 2026-12-10 before migration 0026)
Status: DEPLOYED (2026-12-10)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
The current live production Worker is version `7a4307e5-c96f-439d-b62c-412921bcc9b6` (deployed 2026-12-10 from
`f77a402` by `deploy-production.yml` run `48449786677`, hosted `ci.yml` `48391734390` PASS, D1 control migration
`0026_seller_verification` applied, tenant DO 8/8 already current, bundle-audit PASS, 6/6 production probes PASS);
staging `ff08fc75-5d52-47ea-8c3e-784792febe1c` by `deploy-staging.yml` `48391400690`, 5/5 probes PASS. Owner
approval: "point 3 lanjut production" (2026-12-10).

- `Base` is the last deployed commit (`563827e`) and is an ancestor of `HEAD`.
- `Declared-Risk` is `R3`:
  - TASK-742 (R3, DEC-271): one Mengantar partner webhook URL (`hooks./webhooks/mengantar/partner`) for every
    Partner-registered seller, verified with the platform Webhook Secret and routed only to a connected gerai whose
    seller id matches; Mengantar KYC/email/phone/active outcome from `sellers/list` (daily cron + on demand, throttled)
    shown in Pengaturan › Mengantar and the Super Admin console; streamed 16 KB body cap on both webhook routes.
    Review: agy Gemini 4 Neon XHigh R1, no P0/P1, five P2 and three P3 fixed (`docs/review/TASK-742/`).
  - Test-only: `e2e/dashboard.spec.ts` presses Escape until the phone period list closes.
  - Dormant: without `MENGANTAR_PARTNER_WEBHOOK_SECRET` the partner URL answers 404 (owner action open: Webhook
    Secrets from Mengantar; the production secret needs owner approval).
- **Rollback rule (DEC-254, DEC-255, `docs/WORKFLOW.md` §8):** no `TENANT_SCHEMA_VERSION` bump. D1 control migration
  0026 is expand-only (five nullable `tenant_onboarding` columns); the previous Worker never reads them, so
  `Rollback-Command` to `a87885e5` is safe with owner approval; data restore uses the `Backup-Proof` bookmark.
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
