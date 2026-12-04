# TASK-718 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only; its shell could not start, so it did not run tests). Implementer ran every
check.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | CHANGES REQUIRED | P1 a replayed 200 with no order item became `rejected` (retryable) | Fixed: replay without `ORDER_ID` → `ambiguous` before the rejected branch; test `a replayed answer without an order id is unknown` (mutation: removing the check fails it). |
| R1 | | P2 slot and POS COD refusals lost the provider text | Fixed: journal-only `detail`; slot test asserts the journal text and its absence from the API body. |
| R1 | | P2 `/no order was created\|cannot ship/` matched non-destination causes | Fixed: only the documented `cannot ship any of the orders to their destination`; unit cases for a same-prefix weight refusal and Double Coverage (mutation: the loose regex fails it). |
| R2 | CHANGES REQUIRED | P1 a replayed 400 slot/POS refusal ran the rejection branch (slot dropped, re-issue) before the replay check | Fixed: the ambiguous/replayed check runs first in `catch`; test `a REPLAYED slot refusal is read back` keeps the slot, `reconciliation_needed`, one create call (mutation: old order fails it). |
| R2 | | P2 provider `code` dropped from the journal | Fixed: one `detail` = `<code> HTTP_<status> <text>` for all rejected branches; POS COD test asserts the journal text. |
| R3 | CHANGES REQUIRED | P2 an ambiguous outcome wrote the provider text to `shipments.dispatch_error` | Fixed: `reconciliation_needed` shows fixed Indonesian copy; the reason goes to `dispatch_journal.error`; the replay fixture has no code; test asserts detail copy, no English, journal text. |
| R4 | CHANGES REQUIRED (P3 only) | P3 key rotation overwrote the ambiguous provider detail in the journal | Fixed (one line): rotation prefixes `key rotated during dispatch; ` to an existing ambiguous reason. No re-review: diagnostics-only, no behaviour change; focused suites + key-rotation 71/71. |

Final: no open P0–P2. `pnpm check` (R3 code): unit 310, Workers 528, bundle audit PASS; after the R4 one-liner:
dispatch + contract + key-rotation 71/71, typecheck PASS.
