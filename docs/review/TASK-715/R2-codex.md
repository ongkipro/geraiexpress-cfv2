# TASK-715 — Independent Review R2 (codex, delta + full sources attached)

- **Date:** 2026-12-03 · **Range:** R1 fix wave `b6c1c0c` plus full `credentials/rotation.ts`, `cron/finance/index.ts`, `cancelShipment`
- **Verdict:** CHANGES REQUIRED — disposition in `DISPOSITION.md` (Round 2).

CHANGES REQUIRED

1. **P1 — `apps/worker/src/do/gerai-vault/index.ts:1366` — A courier cancellation is mistaken for proof that GeraiExpress deleted the order and obtained a refund.** If the courier already marked the order `CANCELED`, a refused or ambiguous DELETE followed by a GET returning that same status marks the shipment locally canceled, releases its spend reservation, and makes later cancel requests return success. Require evidence of the DELETE or refund that is independent of the pre-existing status. Preserve definitive refusals and reconcile ambiguous outcomes. P1-4 can defer guessing the provider’s post-delete GET shape; it cannot defer this case. The P2-1 retry test starts after a successful DELETE and does not cover it.

2. **P1 — `apps/worker/src/do/gerai-vault/index.ts:1340` — The cancellation claim is recorded after an asynchronous key lookup.** If that lookup yields, two requests can both pass the initial checks, then each write a journal entry and call DELETE. A payment or custody change during the lookup can also invalidate the first request’s checks. After obtaining the key, atomically re-read the shipment, validate the current key version and cancellation guards, and claim the operation before sending DELETE. Add an overlapping-request test; P2-1 proves only sequential replay after completion.

3. **P1 — `apps/worker/src/do/gerai-vault/credentials/rotation.ts:138` — Partner read-back can overwrite a newer key.** A sync can read key K1 from Partner, pause, and resume after an explicit rotation has installed K2 and returned to `idle`. The write request carries neither the observed key version nor the seller ID, so an idle-state check cannot distinguish the stale result. Pass the observed version and seller ID and compare them atomically in the tenant DO before storing the key or applying a restriction from the read-back.

4. **P2 — `apps/worker/src/do/gerai-vault/index.ts:1701` — P1-2 excludes coded refusals but still treats every uncoded 403 as a stale key.** An uncoded access refusal with a different response body can trigger a Partner read-back and consume the six-hour slot. Match the documented `403 "Not allowed"` response through a dedicated SDK outcome, and test an uncoded 403 with a different body. The IP refusal test verifies only the coded case.

5. **P2 — `apps/worker/src/do/gerai-vault/credentials/rotation.ts:192` — P1-1 now handles read-back exceptions, but an alert failure can still spend the slot silently.** If the heal claims its six-hour slot and `sendAlert` rejects before recording the notification, the rejection is swallowed and the cron message is acknowledged. Later runs skip the heal. Persist a retryable alert independently of the read-back throttle so notification can recover without another Partner call.

6. **P2 — `apps/worker/src/do/gerai-vault/index.ts:1354` — Cancellation passes exception text across the provider boundary.** A definitive DELETE refusal copies `e.message` into the journal and can return it in `CANCEL_REFUSED`. Any upstream detail that reaches that exception becomes a stored diagnostic and potentially user-facing text. Store an allowlisted diagnostic code and return a fixed Indonesian message. Do not rely on exception text being safe for a request whose URL contains a seller key.

The attached text supports the fixes for P1-3, P1-5, P1-6, and P2-1 through P2-4 within their stated scope. The drill counts agree across the changed docs; `ALERT_KEYS` itself was not attached. This review was text-only; no commands or tests were run.
