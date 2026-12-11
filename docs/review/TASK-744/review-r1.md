# TASK-744 review — agy Gemini 4 Neon XHigh (read-only, R1 + verification)

Scope: code diff of `task-744` (pay-unpaid `idempotencyKey`, invoices `updatedSince`, Lion Minipack). Reviewer ran in
plan mode on the inline diff; `git diff -- apps packages | sha256sum` was unchanged across each run
(`d9b7c743…428b` R1, `6324bd9e…b1cb` verification). Verdict: no P0 in either round.

## R1

| # | Sev | Finding | Resolution |
|---|---|---|---|
| 1 | P1 | Every pay-unpaid minted a fresh key, so Mengantar's replay / in-progress lock never applied after a lost answer. | A later payment of the batch within 23 h re-sends the key of an attempt that sent one and was closed as unpaid; read-back-only attempts store no key. Tests in `test/finance/recovery.test.ts`. |
| 2 | P1 | A capped `updatedSince` pass forgot what it read (restarted from the old mark); no `createdAt` fallback. | `seen` is kept with the cursor; `createdAt` fallback. Test: 1,100 changes over two runs move the mark to the newest − 5 min. |
| 3 | P1 | A COD Lion row could mix a Minipack and a regular tariff between its two estimates. | Refused when `P` or the Minipack flag differ (`Tarif berubah, ulangi cek ongkir.`). |
| 4 | P1 | A Minipack row was capped by the gerai's Lion rate (cost overstated). | Rate `null` for a Minipack row: cost = Mengantar's net. |
| 5 | P1 | Label prints `REGPACK`; Paket Massal booked Minipack with no warning. | Minipack weights only on the counter quote and freeze (`/api/app`); Paket Massal, mini-site, `/api/v1`, MCP keep 1 kg. Label declined: Mengantar books both as `REG`. |
| 6 | P2 | A refused cursor wedged the daily pass. | A 400 clears `rescan_cursor`. |
| 7 | P2 | 250 changes a day could fall behind. | 100 a page, 10 pages a run, continued by a new queue message (≤ 20 steps). |
| 8 | P2 | Partial-batch read-back can keep a sibling read-back-only. | Declined here: pre-existing logic, unchanged by this task. |
| 9 | P2 | ≤ 0.3 kg sent when Mengantar did not price Minipack. | Declined: estimate and create use the same weight, so the price matches; counter only. |
| 10 | P2 | Pay-unpaid schema rejected `null` fields. | Nullable. |
| 11 | P3 | 503 `IDEMPOTENCY_UNAVAILABLE` treated as unknown. | Declined: safe (read back first). |
| 12 | P3 | Replay flag ignored the body field. | Header or body. |

## Verification round

R1 items 2–7, 10, 12 resolved; 8, 9, 11 and the label part of 5 accepted as declined. New:

| # | Sev | Finding | Resolution |
|---|---|---|---|
| N1 | P1 | Reuse matched only the manual read-back's error text, so `recoverUnpaid` (error left as `ambiguous` / `NULL`) paid with a new key. | Reuse no longer depends on the error text: any failed attempt that sent its own key and was not answered for certain. Test: timeout → `recoverUnpaid` re-sends the same key. |
| N2 | P1 | A decided 4xx (e.g. low balance) on a re-sent key would be replayed to every retry for 23 h. | Every decided answer retires the key (4xx except 401/403/408/429, replays, `UNRESOLVED`). Test: re-sent key answered low balance → the next payment uses a new key and pays. |
| N3 | P2 | Continuation via `msg.retry` could exceed `max_retries: 3`. | A new delayed message with a `step` counter, then ack. |
