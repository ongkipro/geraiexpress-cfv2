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

## Round 2 (`R2-codex.md`, CHANGES REQUIRED)

| ID | Sev | Disposition | Resolution and evidence |
|---|---|---|---|
| R2-1 | P1 | **Fixed** (introduced by this task) | For an order the courier already canceled, the `CANCELED` read-back proves nothing: the shipment is cancelled locally only when our own DELETE was accepted; a refused DELETE answers `CANCEL_REFUSED` and keeps the state, an ambiguous one stays `cancel_unknown` and a retry sends DELETE again. Test "DELETE Mengantar refuses is not reported cancelled"; mutation dropping the guard fails it. |
| R2-2 | P1 | **Fixed (defensive)** (pre-existing) | After the key lookup the cancel re-reads the shipment inside the claim transaction and answers `409 CANCEL_IN_PROGRESS` when dispatch, payment, custody or provider status moved. The overlap test asserts one DELETE, but the mutation removing the re-check survives: workerd does not deliver the second request during the key decrypt here, so the interleaving cannot be produced in the test runtime. |
| R2-3 | P1 | **Fixed** (pre-existing, exposure raised by the cron) | `syncSellerKeyFromPartner` takes the `sellerId` and `expectedKeyVersion` the read-back was made for and refuses `KEY_ROTATING` when either changed (checked before and inside the write transaction). Mutation removing both checks fails "older key version never overwrites". A read-back answering an empty key still marks the seller restricted: that is the provider's current state, not a version race. |
| R2-4 | P2 | **Fixed** | Only `403` with no code and the documented body `Not allowed` sets `keyRejected`. Mock fault `publicForbiddenOther` (uncoded 403 `Forbidden`) leaves the Partner read-back count unchanged; mutation accepting any uncoded 403 fails it. |
| R2-5 | P2 | **Disposed** | `sendAlert` claims `alert_state` and emits `alert.fired` (Workers Logs) before webhook delivery, so a failed delivery is still recorded and visible; only a D1 failure loses it, which also stops the finance sync itself. |
| R2-6 | P2 | **Fixed** (pre-existing) | The journal stores the provider code only (`REFUSED` when none); `CANCEL_REFUSED` returns a fixed Indonesian message. The refusal test asserts the provider text (`Order sudah dijemput`) is not returned. |

Verification: `pnpm check` exit 0 (unit 310/310, Workers 523/523, bundle audit 0 maps / 0 secrets).

## Round 3 (`R3-codex.md`, CHANGES REQUIRED)

Owner rule restated 2026-12-03: GeraiExpress holds no money. Balance, deletion refunds and settlement are Mengantar's;
GeraiExpress is the second party bridging Mengantar and the seller gerai (plus white-label). The local cancel state
never claims a refund; the Mengantar Seller Mirror Book (finance sync) shows what Mengantar actually did.

| ID | Sev | Disposition | Resolution and evidence |
|---|---|---|---|
| R3-1 | P1 | **Fixed** | A definitively refused DELETE never finishes the cancel, whatever the read-back says; a courier-canceled order still needs our accepted DELETE. Test "refused DELETE never finishes the cancel even when the read-back says CANCELED"; mutation restoring the R2 condition fails it. |
| R3-2 | P1 | **Disposed (provider limit, fail-safe)** | Mengantar documents no idempotency key for `DELETE /order`. When a lost response hides an accepted DELETE, the retry is refused and the shipment stays uncancelled locally (`CANCEL_REFUSED`), i.e. it under-claims, never over-claims; the refund is Mengantar's and shows in the finance mirror. Revisit if Mengantar adds DELETE idempotency. |
| R3-3 | P1 | **Fixed** | The cancel claim transaction also requires the connection idle and the key version the DELETE will use. |
| R3-4 | P1 | **Fixed** | An empty-key read-back re-checks seller, key version and idle rotation before marking the seller restricted; otherwise `failed KEY_ROTATING`. |
| R3-5 | P2 | **Disposed** | `alert_state` lives in D1, the same store the heal throttle and the finance sync use; a D1 write failure there fails the run as a whole and the queue retries it. A second store adds no guarantee. |
| R3-6 | P2 | **Fixed** | The journal stores the provider code only when it matches `^[A-Z0-9_]{1,40}$`, else `REFUSED`. |

Verification: `pnpm check` exit 0 (unit 310/310, Workers 524/524, bundle audit 0 maps / 0 secrets).

## Round 4 (`R4-codex.md`, CHANGES REQUIRED) — owner accepted 2026-12-03 (R4-2 fixed instead of deferred)

| ID | Sev | Disposition | Reason |
|---|---|---|---|
| R4-1 | P1 | **Dispose (business model)** | Ambiguous DELETE + read-back `CANCELED` on an order not yet known as courier-canceled: the local `cancelled` state then mirrors Mengantar's own order status; it claims no refund (GeraiExpress holds no money) and the finance mirror shows what Mengantar refunded. Pre-existing behaviour (TASK-304 "timeout after delete → cancelled"). |
| R4-2 | P1 | **Fixed** | `recordOnboarding` takes an `expect { sellerId, keyVersion }` fence checked inside the object write (seller, key version, idle rotation); the empty-key path of `syncSellerKey` passes it, and a stale read returns `failed KEY_ROTATING` instead of restricting. `rotation.test.ts` covers stale version, other seller and the current version; it fails when the fence is removed from the object. |
| R4-3 | P2 | **Dispose** | Same as R3-5: D1 is the alert store; a D1 failure between the heal claim and `alert_state` also fails the finance sync, and the owner sees `finance_sync_age`. |
| R4-4 | P2 | **Dispose** | The journal is internal operator diagnostics; the code is a short scrubbed provider identifier (the seller key is in the URL path and scrubbed), never shown to the gerai. |

Owner decision 2026-12-03 ("oke lanjut, sempurnakan rekomendasimu"): R4-1, R4-3, R4-4 disposed as proposed (GeraiExpress holds no money; Mengantar owns balance, refunds and settlement, and the finance mirror reconciles); R4-2 fixed rather than deferred. No further codex round: the R4-2 change is a narrowing guard covered by a mutation-checked test.
