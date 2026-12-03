# TASK-717 review disposition

## Round 1 (`R1-codex.md`, CHANGES REQUIRED)

| ID | Sev | Disposition | Resolution |
|---|---|---|---|
| R1 | P2 | **Fixed (narrowed)** | An emptied kode pos no longer drops a known code: submit sends `postalCode || area.postalCode || null`. An empty code stays allowed only when the Mengantar area itself has none (rural areas), as before TASK-717; a typed code must be 5 digits. |
| R2 | P2 | **Fixed** | `PreciseAreaPicker` shows `Coba lagi` under a failed kecamatan search; it re-runs the same query (retry tick in the effect) and the error is now the field's `aria-describedby` target. E2E: stubbed `503` → `Coba lagi` → results; fails when the retry tick is removed. Applies to Kasir and Profil too. |
| R3 | P3 | **Dispose** | After a kecamatan is chosen the old `/daftar` also added the kelurahan row and scrolled inside the centre column; DEC-250's one-viewport rule is checked on the step as opened, and inner scrolling on short viewports is asserted at 1280×560. |
| R4 | P3 | **Fixed** | E2E: with consent given and a multi-kelurahan kecamatan chosen, `Ajukan Gerai` stays disabled until a kelurahan is picked, then enables; fails when `!area` is removed from the gate. Rejected-application prefill keeps its existing coverage gap (none before TASK-717 either). |

## Round 2 (`R2-codex.md`, CHANGES REQUIRED)

| ID | Sev | Disposition | Resolution |
|---|---|---|---|
| R1 (again) | P2 | **Fixed (contract)** | TASKS now states the rule the code enforces: a typed kode pos must be 5 digits; an emptied one sends the area's own code; empty stays allowed only when Mengantar has no code for the area (pre-TASK-717 behaviour). E2E covers the 5-digit refusal (no request) and the emptied-code path (request body carries the area code); the latter fails when the `area.postalCode` fallback is removed. |
| R2-01 | P2 | **Fixed** | A late rejected-application prefill wrote the old kode pos next to a newer area. Prefill now applies area + kode pos as one pair and only while the applicant has not touched either (`areaTouched` ref set by the picker callbacks). New e2e `TASK-717: rejected application prefill…`: prefill fills Dago/40135; a gated prefill released after picking Panjunan leaves Panjunan/61216; fails when the guard is removed. |

Also in this round: `test/dispatch/dispatch.test.ts` "two overlapping cancels send one DELETE" (TASK-715) failed once in the
full run with `[200, 200]`: the two requests ran one after the other and the second cancel answered 200 idempotently for
the already-cancelled shipment (no DELETE). The test now asserts the invariant (exactly one DELETE; statuses 200 or 409, at
least one 200) instead of the overlap timing.

## Round 3 (`R3-codex.md`, CHANGES REQUIRED)

| ID | Sev | Disposition | Resolution |
|---|---|---|---|
| R3-01 | P2 | **Fixed** | A rejected application's stored kode pos may be the applicant's own override, so the prefilled area no longer carries it as the Mengantar code (`postalCode: null`); it fills the input only. Emptying the field then sends `null`, never the old override (under-claim). The prefill e2e asserts the request body's `postalCode` is `null`. |

## Round 4 (`R4-codex.md`, APPROVE)

No findings. Final verification on the reviewed head: `pnpm check` PASS (unit 310/310, Workers 524/524, bundle audit 183 files / 0 maps / 0 secrets); e2e auth-stage + settings + quote on 390/1280 16/16 PASS. One earlier `quote.spec.ts:6` phone failure passed 5/5 on repeat (flaky, unrelated to the picker).
