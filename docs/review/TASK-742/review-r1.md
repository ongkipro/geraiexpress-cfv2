# TASK-742 review R1 — agy Gemini 4 Neon XHigh (read-only, one round)

Scope: code diff of `task-742` (partner webhook, seller verification, settings and console). Reviewer ran without
tools on the inline diff; `git diff -- apps packages | sha256sum` was `475f6520…8e67` before and after the run.
Verdict: no P0, no P1.

| # | Sev | Finding | Resolution |
|---|---|---|---|
| 1 | P2 | Body cap checked only `content-length`; a chunked or mislabeled body was buffered whole before the signature check. | `readCappedText` streams and stops past 16 KB (`413`); used by the partner and the per-gerai ingest. Test: chunked 40 KB body → 413 before the stream is drained. |
| 2 | P2 | A seller missing from `sellers/list` (or a Partner error) re-called the shared Partner quota on every settings load. | One on-demand read per gerai per 10 minutes (`auth_throttle` key `seller-verify:<tenant>`), `size: 200`. Test: three loads → one call. |
| 3 | P2 | Console ignored `seller_active`; unknown (`NULL`) shown as "belum"/active. | Console selects and shows `Dinonaktifkan Mengantar`; email/HP `—` when unknown; stored and returned booleans keep `NULL` (`flag`, `bool`). |
| 4 | P2 | Cron paging trusted an optional `totalPages`; a row without `sellerId` could fail the batch; failures were silent. | `totalPages` falls back to `ceil(total / 200)`; rows need both ids; update only `connected` rows; list/batch errors stop with a `mengantar.partner_api` `verification_*` event; cron promise never rejects. |
| 5 | P2 | An unknown `externalUserId` woke (created) an empty tenant object. | D1 `tenant_onboarding` (tenant, seller, `connected`) is checked first; the object still re-checks. |
| 6 | P3 | Signed `null` JSON body threw (500 → retries). | Only a plain object is read; anything else is `200` unroutable. Test added. |
| 7 | P3 | Green "Status otomatis aktif" above a red "deactivated" notice. | `statusMeta` shows `Dinonaktifkan Mengantar` first. |
| 8 | P3 | `partnerWebhook` without a seller id; `TENANT_NOT_READY` not reported; environment not re-checked in the object. | `partnerWebhook` needs a seller id; `partner_tenant_not_ready` event. Environment: the Worker already refuses a sandbox delivery on production before any routing and a deployment only holds tenants of its own environment, so the object does not repeat it. |
