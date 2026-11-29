# Release Manifest — GeraiExpress v2 (`geraiexpress-cfv2`)

Release-ID: REL-2026-11-30-ui-interaction-polish
Base: 9cbbcbc
Head: 65a6b9e
Environment: production
Declared-Risk: R1
Staging-Worker: 3cdaac57-0613-49d8-9f5b-3d9846041683
Production-Worker: 9146b41a-7a11-4d0e-8d5c-bbef8334531a
Rollback-Ref: db539bd1-442c-41f1-8881-b4e63a310ad8
Rollback-Command: pnpm exec wrangler rollback db539bd1-442c-41f1-8881-b4e63a310ad8 --env production
Backup-Proof: NOT_REQUIRED
Status: DEPLOYED (2026-11-30)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
Staging and production have been live since 2026-11-18; the current live production Worker is version
`9146b41a-7a11-4d0e-8d5c-bbef8334531a` (deployed 2026-11-30 from `65a6b9e`, hosted `ci.yml` `46289812091` PASS, control
`0000`–`0023` current, tenant DO v26 5/5 `ok`, 6/6 production probes PASS, live edge CSS verified on `geraiexpress.com`,
`app.geraiexpress.com` `index-Bsq9gQgv.css`, and `owner.geraiexpress.com` `index-C-W2niel.css`; staging
`3cdaac57-0613-49d8-9f5b-3d9846041683` control `0000`–`0023` current, DO v26 2/2 `ok`, 5/5 probes PASS; logged in
`BUILD-LOG.md`). Prior live rollback target: `db539bd1-442c-41f1-8881-b4e63a310ad8` (`9cbbcbc`, identical D1 `0023` & DO
v26 schema).

- `Base` is the last deployed/accepted commit (`9cbbcbc`) and must be an ancestor of `HEAD`.
- `Declared-Risk` is `R1` (UI/CSS interactive-state cleanup across Gerai Admin, Super Admin, Brand landing, and
  Mini-Site: removed blue rounded bg flash on sidebar links/sub-links, removed `translate-y-px` click jump and unified
  button corner radius + `cursor: pointer`, aligned dropdown highlight to calm slate, standardized `Kendala` &
  `PeriodFilter` chips to `rounded-lg`, cleaned Brand `.login-lk` hover pill and `/cara-kerja` jump float shadow, added
  tap-highlight suppression and crisp hover/active transitions on Brand & Mini-Site with `forced-colors` safety).
- **Rollback rule (DEC-254, DEC-255, ADR-0006 §4, `docs/WORKFLOW.md` §8):**
  - **No schema or API contract change (D1 stays `0023`, DO stays v26):** `Rollback-Command` to `db539bd1` is safe with
    owner approval.
- `Backup-Proof` is `NOT_REQUIRED` (CSS/UI-only release; no database or storage writes).
- Set `Status: READY` only after the release commits are finalized on `main`, `pnpm check` and hosted `ci.yml` pass,
  and owner approval gates every deploy.
