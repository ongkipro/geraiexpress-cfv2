Release-ID: REL-2026-12-31-diskon-aktivasi
Base: c8e75771
Head: 9cfdbcdf
Environment: production
Declared-Risk: R2
Staging-Worker: 7d470081-4b75-43f8-9665-4948ed19e9c9
Production-Worker: 47901850-436c-47f6-a58f-d045c69f822c
Rollback-Ref: fc90823e-13bf-44bc-b62d-ebe7931022db (`c8e75771`, same tenant schema 29)
Rollback-Command: wrangler rollback fc90823e-13bf-44bc-b62d-ebe7931022db --env production (control `0032` stays: it adds one column; owner approval)
Backup-Proof: none taken for this release; `0032` adds a nullable column, marks rules equal to the account as following it, and sets the start for new gerai to 20 %.
Status: DEPLOYED (2026-12-31 WIB, run finished 2026-12-31T09:02:26Z)

## Contract

This file defines the current release boundary and MUST describe only the latest release.
TASK-867 (discount rules follow the Mengantar account), TASK-868 (public `/status`), TASK-870 (demo account and `/fitur`
pictures), TASK-871 (Dashboard Gerai), TASK-872 (refused orders in Detail Gerai), TASK-873 (`Aktifkan akun Mengantar`). The
GitHub `production` environment was approved.

- Released by `deploy-production.yml`, run 52935003191: `verify`, then `deploy`; control migration `0032` applied, 13 of 13
  tenant objects already current, probes 6/6. Checked after the release: `/status` and `/fitur` answer 200, source maps of
  `app.` and `owner.` answer 404.
- **Independent review:** none for this range; the owner did not ask for one.
- **Not tried:** the account check against the live Mengantar; the new screens signed in on production; the reason of the
  refused order of 2026-12-31 15.08 WIB is not read yet.
- **Rollback rule:** back to `be8ac2bc` at the oldest; a Worker from before tenant schema 29 refuses every gerai.
