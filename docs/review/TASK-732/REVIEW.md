# TASK-732 — codex review and disposition

Source: a screenshot review of every gerai workspace page at 1280 and 768 (delegated agent), each finding re-checked
on the screenshots by the implementer. Fixes by a delegated agent; the implementer read the diff and the before/after
renders, and made the R2 fixes. Reviewer: codex (`ai-ask codex`, diff-only).

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 Cek Resi named a `PICKUP FAILED` event "Siap dijemput" | Fixed: `eventLabel` names history events; courier text kept. |
| R1 | | P2 status copy promised hourly sync for an unconnected gerai | Fixed: sidebar states the connection only; status page words what is known. |
| R1 | | P2 Kiriman list lost courier + AWB at 768–1023 | Fixed: second line in the INV cell. |
| R1 | | P2 search min width overflowed a 360 px phone at 125 % | Fixed: `min-w-0 md:min-w-64`. |
| R1 | | P3 cancelled-by-courier shipment kept the green check | Fixed: `muted` tone branch. |
| R1 | | P3 DECISIONS still fixed five readiness steps | Fixed: DEC-262. |
| R2 | REQUEST CHANGES | P2 sidebar said "Terhubung" for a restricted account | Fixed: same `connected` / `byok_connected` criteria as Status Operasional. |
| R2 | | P3 print count missing from the tablet INV line | Fixed. |
| R3 | APPROVE | — | — |

## Follow-up: selected-toggle tint and `/kasir` phone courier rows

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 an 11 rem name minimum starved the price column at 125 % text | Fixed: shrinking minimum. |
| R1 | | P3 joined-edge shadow on the stacked `Biaya COD` items | Fixed: inset only below `sm`. |
| R2 | REQUEST CHANGES | P2 name and price overlapped at 390 px / 125 % | Fixed: name wraps inside its column; price on its own row under an 18 rem panel. |
| R3 | APPROVE | — | — |

## Follow-up: Indonesian names for history-only courier categories

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 ×3 OUTGOING / ORIGIN GATEWAY / ON HOLD labels named a place or an action the sheet does not assert | Fixed: neutral labels. |
| R1 | | P2 Detail Kiriman hid the new names for unmapped categories | Fixed: muted badge; raw category only when no name exists. |
| R1 | | P3 RETURN FAILED, REDELIVERY, CLOSE BY SYSTEM, TAKE SELF wording | Fixed. |
| R1 | | Cek Resi fallback rows ignore `status_text` | Not changed: the endpoint does not return it (worker contract, out of scope). |
| R2 | APPROVE | — | — |

Left open (recorded in BUILD-LOG): the tab
trigger height inside `TabsList`, the always-visible sidebar scrollbar thumb (not provable in headless Chrome).
