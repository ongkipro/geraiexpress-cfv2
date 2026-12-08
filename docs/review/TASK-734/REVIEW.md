# TASK-734 — codex review and disposition

Reviewer: codex (`ai-ask codex`, diff-only). First implementation by a delegated agent; the implementer re-read the
diff, re-ran the domain and webhook tests, and made the R1–R4 fixes.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 a losing booking event still cleared `stuck_attention_at` | Fixed: it no longer clears the flag; test asserts flag and event time. |
| R1 | | P2 shipments already pulled back are not corrected by a duplicate poll | Accepted, stated in DEC-261 / spec 01 §3: corrected by the next new courier event; no backfill. |
| R1 | | P3 spec wording (`collected` is an ordering bit; "next minute corrects") | Fixed. |
| R1 | | P3 extra polling fixture | Not added: one shared fold; the domain test covers both arrival orders. |
| R2 | REQUEST CHANGES | P2 a poll that restores such a shipment marked the webhook `paused` | Fixed: not counted when the webhook already delivered it. |
| R3 | REQUEST CHANGES | P2 an older webhook of the same status hid a later poll-only scan | Fixed: the webhook event must be at or after the scan time; test. |
| R4 | REQUEST CHANGES | P2 a different scan mapping to the same status still matched | Fixed: match on the raw category. |
| R5 | APPROVE | — | — |
