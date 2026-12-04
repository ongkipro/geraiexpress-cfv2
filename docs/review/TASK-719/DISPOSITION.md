# TASK-719 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only; its shell and browser could not start, so it ran no tests). Implementer ran
every check (typecheck, lint, `pnpm check`, Playwright on 390/768/1280, two mutations).

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | 4 × P2, 3 × P3 | P2 focus moving to another field kept the old search open; lock ownership | Fixed: the search ends when focus lands outside the field and its results (R2 moved this to a document `focusin` listener); the page lock is a counted `html[data-search-lock]` attribute, not the Dialog-owned inline `overflow`. Test: `Kode pos` focus ends the search and releases the lock (mutation: removing the listener fails it). |
| R1 | | P2 rotation past `md` re-opened an abandoned search | Fixed: leaving the phone layout resets the immersive state. |
| R1 | | P2 contact sheet not full at 640–767 px (`sm:` width/height won) | Fixed: desktop size rules start at `md`; test `Contact sheet: full screen up to md` (700×900 → 0,0,700,900). |
| R1 | | P2 iOS keyboard may pan the visual viewport above the pinned field | Fixed: the field follows `visualViewport.offsetTop`. Device behaviour still needs a real-phone check (no OS keyboard in Playwright). |
| R1 | | P3 Escape during IME composition | Fixed: ignored while composing (phone search only, see R2-3). |
| R1 | | P3 desktop Batal/Simpan moved left (`empty:hidden`) | Fixed: `max-sm:empty:hidden`; desktop test asserts Simpan sits at the dialog's right edge. |
| R1 | | P3 Escape test read the inline style | Fixed: asserts the lock attribute is set while open and gone after Escape. |
| R2 | 2 × P2, 2 × P3 | P2 focus leaving through the popup or through nothing kept the search | Fixed: document `focusin` listener (any focus outside anchor and `[data-slot=combobox-content]` ends it). |
| R2 | | P2 pinch-zoom horizontal pan hid the back arrow | Fixed in R2 by following the viewport width; reverted in R3 (see R3). Accepted: at high zoom the operator pans as on any page; Escape and the screen-reader `Tutup pencarian` inside the popup remain. |
| R2 | | P3 IME guard changed desktop Escape | Fixed: guard applies only in the phone search. |
| R2 | | P3 retry assertion could match the covered field | Fixed: `auth-stage.spec.ts` asserts the status and `Coba lagi` inside the popup layer. |
| R3 | 1 × P2 | Following the zoomed viewport width squeezed the field to ~34 px at 400 % | Fixed: only `offsetTop` is followed; width stays CSS `inset-x-0`. |
| R4 | APPROVE | — | No new finding in the R3 fix. |

Also found while testing (not by the reviewer): the field's own `Coba lagi` is covered by the full-screen layer, so the
layer offers its own retry; Base UI marks everything outside the input and popup `aria-hidden`, so the visible back
arrow is presentational and a screen-reader `Tutup pencarian` button sits inside the popup.
