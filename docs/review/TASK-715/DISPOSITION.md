# TASK-715 Review Disposition (codex R1)

- **Review:** `docs/review/TASK-715/R1-codex.md` (CHANGES REQUIRED, 2 parts)
- **Date:** 2026-12-03 · No assertion was loosened.

| ID | Sev | File | Disposition | Resolution and evidence |
|---|---|---|---|---|
| P1-1 | P2 | `credentials/rotation.ts` | **Fixed** | Any failure of the read-back other than BYOK becomes `{ state: "failed", code }` (AppError code or `UNEXPECTED`, never message or URL) and still raises `seller_key_rejected.<tenant>`; the 6 h slot can no longer be spent silently. |
| P1-2 | P2 | `gerai-vault/index.ts` | **Fixed** | Only an uncoded `403` (live `"Not allowed"`) sets `keyRejected`; any coded 403 leaves the heal slot alone. Mutation "any 403 heals" fails `rotation.test.ts` (IP case now asserts zero Partner read-backs). |
| P1-3 | P3 | `mengantar-config.test.ts` | **Fixed** | Loader also asserted with a non-mock `MENGANTAR_PUBLIC_ORIGIN` against a stale D1 value. Mutation restoring `row.public_origin` fails it. |
| P1-4 | P3 | `mengantar/mock.ts` | **Deferred** | Public API v2.0.7 states the order is deleted and refunded once but documents no post-delete `GET /order` shape; modelling one would invent a contract. The retry path is covered by P2-1. Revisit when Mengantar documents the read-back. |
| P1-5 | P3 | `OBSERVABILITY.md` | **Fixed** | Drill list names `partner_api_deactivated`, `partner_api_redirect`, `seller_key_rejected.*`; "not part of the drill list" removed; `STATUS.md` and `production-zones.md` now say 20 `[DRILL]` messages (count of `ALERT_KEYS`). |
| P1-6 | P3 | `TASKS.md` | **Fixed** | Allowed paths list `/daftar`, `gerai/detail.tsx`, `ops/alert-drill.ts`, SDK tests, `e2e/auth-stage.spec.ts`, `wrangler.jsonc` (comment). |
| P2-1 | P2 | `dispatch.test.ts` | **Fixed** | A second cancel asserts exactly one DELETE and an unchanged balance. Mutation removing both the `cancelled` early return and the custody guard fails it (`expected 2 to be 1`); removing either alone does not reach Mengantar (two independent guards). |
| P2-2 | P2 | `rotation.test.ts` | **Fixed** | Mock counts Partner `api-key` read-backs: one across two cron runs of the same tenant, one more for a second tenant in the same window. Mutation removing the rate limit fails it. |
| P2-3 | P2 | `rotation.test.ts` | **Fixed** | Both the unchanged-key alert and the IP refusal run through `consumeFinanceBatch` (ack asserted, read-backs counted, tenant alert asserted). |
| P2-4 | P3 | SDK `partner-client.test.ts` | **Fixed** | A 301 with `Location` makes one request, `redirect: "manual"`, nothing sent to the Location host. Mutation dropping `redirect: "manual"` fails it. |
| Needs context | — | — | **Round 2** | The R2 delta review attaches the full `healRejectedKey`, the finance consumer and `cancelShipment`. |

Verification after the fix wave: `pnpm check` exit 0 (unit 310/310, Workers 520/520, bundle audit 184 files / 0 maps /
0 secrets); mutations M1–M5 killed.
