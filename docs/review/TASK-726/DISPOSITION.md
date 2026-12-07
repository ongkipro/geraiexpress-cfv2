# TASK-726 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, `pnpm check`, the full
Playwright suite on 390/768/1280 (R2 state), `settings` + `minisite` on every size after each round, two mutations,
and a phone screenshot of the folded picker.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 late area answer after a pin | Fixed (with R2–R4): every operator location action bumps a counter; a lookup answer is dropped when it changed. |
| R1 | | P2 error without focus | Fixed: a new coordinate error opens the fold, focuses and centres the field; the message is its `aria-describedby`. e2e: lat only → Simpan → fold open, `#longitude` focused with the server message. |
| R1 | | P3 disclosure state | Fixed: the panel is always mounted (`hidden`), `aria-expanded` follows the state, the operator can close it. |
| R1 | | P3 map-follows-area proof | Fixed: the area answer is mocked to a known point; the exact z15 tile must load with no pin. |
| R2 | REQUEST CHANGES | P2 error at mount / repeated | Fixed: the seen error starts empty and is keyed by field and message; save clears errors first, so a repeat is a new error. |
| R2 | | P2 pin → `Hapus titik` → late answer | Fixed: counter, not "is pinned". e2e holds the answer through GPS and `Hapus titik`; the GPS z17 tile stays. |
| R2 | | P3 ids | Fixed: error ids derive from the input id. |
| R3 | REQUEST CHANGES | P2 manual zoom | Fixed: +/− buttons, Ctrl/Cmd+wheel and +/− keys bump the counter. e2e: held answer, Perbesar → z12 stays. |
| R3 | | P3 300 ms wait | Accepted: a mutation removing the guard fails the test inside that window. |
| R4 | REQUEST CHANGES | P2 GPS / search in progress | Fixed: the counter is bumped when a GPS fix or a map search starts. |
| R5 | REQUEST CHANGES | P2 timer-released search answer | Fixed: explicit gate; instant (non-retrying) tile count before release. Mutation removing the search bump fails it (a retrying count had hidden it). |
| R6 | APPROVE | — | — |
