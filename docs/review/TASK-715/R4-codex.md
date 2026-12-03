# TASK-715 — Independent Review R4 (codex, R3 delta, business-model context given)

- **Date:** 2026-12-03 · **Range:** `b35f71a`
- **Verdict:** CHANGES REQUIRED — disposition in `DISPOSITION.md` (Round 4); owner decision pending.

CHANGES REQUIRED

1. **P1 — `apps/worker/src/do/gerai-vault/index.ts:1381` — R3-1 still lets an ambiguous DELETE finish a cancellation.** If the courier cancels before the local status updates, and GeraiExpress’s DELETE times out before Mengantar receives it, the read-back can return `CANCELED` with `deleted`, `refusedByProvider`, and `courierCanceled` all false. The worker marks the journal done and releases the spend reservation even though Mengantar never accepted the DELETE. Require an accepted DELETE or independent evidence of deletion before calling `finishCancel`; otherwise preserve the unknown outcome.

2. **P1 — `apps/worker/src/do/gerai-vault/credentials/rotation.ts:140` — R3-4 checks the connection separately from the restriction write.** A sync can read an empty key, pass the new `connectionView` check, then write `API_KEY_DISABLED` after a concurrent rotation installs a valid key. Fence the restriction write itself on the expected seller, key version, and idle rotation state, using the same serialization boundary as rotation.

3. **P2 — `docs/review/TASK-715/DISPOSITION.md:48` — R3-5’s queue retry does not establish that the alert will be retried.** A heal claim can commit before the `alert_state` write fails. Retrying the queue message can then hit the six-hour throttle and skip the alert again. Persist pending notification work with the heal claim, or have retries resume the alert independently of the throttle. Either can use D1.

4. **P2 — `apps/worker/src/do/gerai-vault/index.ts:1367` — R3-6 still persists unrecognized upstream values.** An unexpected `err.code` such as `INTERNAL_ACCOUNT_12345` passes the regex and reaches the journal verbatim. Map recognized provider codes to fixed local diagnostics and store `REFUSED` for everything else.
