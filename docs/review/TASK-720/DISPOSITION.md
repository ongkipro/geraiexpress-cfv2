# TASK-720 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only; its shell and browser could not start, so it ran no tests). Implementer ran
`pnpm check`, the full Playwright suite on 390/768/1280 and a mutation of the keyboard fit.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P1 sheet panel not anchored to the bottom while there are no results | Not applicable: while the phone search is open the results popup is always mounted (status line, `Coba lagi`) and fills to the bottom edge (`e2e/mobile-search.spec.ts` asserts it). |
| R1 | | P2 `Tutup` is `aria-hidden` before results show | Not applicable: the popup is open from the first tap and carries the screen-reader `Tutup pencarian` button. |
| R1 | | P2 a `100dvh` slide moves the focused input off screen while the keyboard opens | Fixed: the sheet rises 12rem with a fade, the input stays on screen. |
| R2 | REQUEST CHANGES | P2 keyboard detection read 0 when Safari panned the view to the bottom | Fixed: `keyboard` = layout height − visible height (independent of pan), `below` kept separately for the list padding; e2e pans a plain dialog to 464 px and asserts it stays inside the visible area. |
| R2 | | P2 palette cap ignored the safe-area top it adds | Fixed: `maxHeight` subtracts the same `max(0.5rem, safe-area-inset-top)`. |
| R2 | | P3 `touch-none` backdrops blocked pinch zoom | Fixed: `touch-action: pinch-zoom` (one-finger pan still blocked); e2e asserts it. |
| R3 | REQUEST CHANGES | P3 an 80 px threshold skipped short keyboard bars | Fixed: any visible-height loss fits the dialog (`keyboard > 0`). R3 confirmed the three R2 fixes. |
