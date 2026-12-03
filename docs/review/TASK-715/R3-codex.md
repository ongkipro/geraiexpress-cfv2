# TASK-715 — Independent Review R3 (codex, R2 delta)

- **Date:** 2026-12-03 · **Range:** `01a469c`
- **Verdict:** CHANGES REQUIRED — disposition in `DISPOSITION.md` (Round 3).

CHANGES REQUIRED

1. **P1 — `apps/worker/src/do/gerai-vault/index.ts:1377` — R2-1 still allows a false cancellation when the local provider status is stale.** If the courier cancels before the local row receives the update, DELETE can be refused and GET can return `CANCELED`. Because `courierCanceled` comes from the local row, the guard still finishes the cancellation and releases the spend reservation. Require an accepted DELETE or independent evidence of deletion or refund before finalizing; a canceled status alone cannot distinguish who canceled the order.

2. **P1 — `apps/worker/src/do/gerai-vault/index.ts:1354` — Retrying an unknown cancellation can replay a DELETE that already took effect.** Mengantar can delete and refund the order while the response is lost. The next attempt sends another DELETE, and the code sends no stable provider idempotency key. If Mengantar refuses the second DELETE because the order was already deleted, the worker can report `CANCEL_REFUSED` and restore the dispatch state despite the completed refund. Reconcile the original operation before replaying it, or use a provider-supported idempotency mechanism with the same identity across attempts.

3. **P1 — `apps/worker/src/do/gerai-vault/index.ts:1345` — R2-2 leaves the key version unchecked.** The transaction compares shipment fields, so it closes the overlapping-cancel race, but it can still claim cancellation with a stale key if rotation completes during key lookup and the shipment is unchanged. Within the claim transaction, verify that the connection is idle and that the key still belongs to the current seller and key version.

4. **P1 — `apps/worker/src/do/gerai-vault/credentials/rotation.ts:138` — R2-3 guards the key write but leaves the restriction path exposed.** A Partner read can return an empty key before rotation installs a valid replacement, then apply a restriction after rotation completes. The attached fix passes the seller and version only to the nonempty-key path. Apply the same atomic seller, version, and rotation-state checks before marking the connection restricted.

5. **P2 — `docs/review/TASK-715/R2-codex.md:16` — The R2-5 disposition does not cover failures before the alert is recorded.** Finance sync and the heal claim can succeed before a transient failure writing `alert_state`. If that rejection is swallowed, neither the log nor the webhook is emitted, and the six-hour slot suppresses another attempt. Persist a retryable notification independently of the heal throttle.

6. **P2 — `apps/worker/src/do/gerai-vault/index.ts:1366` — R2-6 fixes the operator message, but the journal still accepts any `err.code` string.** If the SDK supplies an unexpected upstream value as the code, the catch writes that value verbatim to the journal. Map recognized codes to fixed local diagnostics and store `REFUSED` for everything else.
