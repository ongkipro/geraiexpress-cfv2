# TASK-725 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, `pnpm check`, the full
Playwright suite on 390/768/1280 (R2 state), and the affected specs on every size after each round.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 rotation remounted the form | Fixed: the container (inline or dialog) is chosen when the form opens and kept for that session. e2e: open the dialog on desktop, resize to 390, typed number stays. |
| R1 | | P2 checkout for the old contact | Fixed: `PartyStep` reports an open form to `KasirScreen`; the commit buttons are disabled and `submit()` returns. e2e: visible bar button disabled, enabled again after `Batal`. |
| R1 | | P2 fixed bar with the keyboard | Fixed in R2: `[data-commit-bar]` hides under `html[data-keyboard]`, read from `visualViewport`. |
| R1 | | P3 focus lost on fold | Fixed: inline `Batal` → `X baru`; cancel `Tutup` → `Batalkan kiriman…`. e2e both. |
| R1 | | P3 card padding dead zone | Fixed: the stretched link's wrapper reaches over the row padding. e2e taps the card's left edge. |
| R2 | REQUEST CHANGES | P2 focus-based bar rule | Fixed: `useKeyboardFlag` (visible area > 150 px shorter, unzoomed); focus is not used. e2e mocks `visualViewport`: hidden with the keyboard, back after it closes with the field still focused. |
| R2 | | P2 focus after save / off screen | Fixed: only the inline `Batal` refocuses, then `scrollIntoView({ block: "nearest" })`. |
| R2 | | P3 tests | Fixed: guard test on the visible bar button; edge tap at the card's left padding. |
| R3 | REQUEST CHANGES | P2 second `X baru` press | Fixed: `setSheet(true)` is a no-op while the form is open. e2e presses it mid-save on phones: value and the pending save stay. |
| R3 | | P2 draft bar marker | Fixed: `CheckoutView` bar carries `data-commit-bar`. |
| R3 | | P3 scroll-dependent tap | Fixed: the row is centred before measuring. |
| R4 | REQUEST CHANGES | P2 `Batal` emptied the search | Fixed: picker / chosen card stay mounted (`hidden`) behind the inline form. e2e: `Daftarkan … Sekarang` → `Batal` keeps the query. |
| R4 | | P3 docs wording; draft test | Fixed in R5 (below). |
| R5 | REQUEST CHANGES | P2 visual 10 §1.4 broader than the code | Fixed: §1.4 states the bar rule and lists two known gaps (reprint sheet uses layout height; Android resizes-content). TASKS records both as ceilings. |
| R5 | | P3 draft test could pass on the print bar | Fixed: bar filtered by `Total`, `Tunai` + `Uang diterima` focused, bar back with focus kept. |
| R6 | APPROVE | — | — |
