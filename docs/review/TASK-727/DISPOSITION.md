# TASK-727 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, `pnpm check`, the full
Playwright suite on 390/768/1280 (R1 state), the affected specs after every round, and a whole-app phone scan in
Chromium (iPhone UA) and WebKit.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 navigation hides the new page | Fixed: a location watcher ends the search (R2 adds same-route links). e2e: Cari → Menu akun → Profil Saya shows `/akun`. |
| R1 | | P2 focus / scroll on close | Fixed: `closeSearch(cancel)`; only cancel restores scroll and focuses the Cari button. e2e asserts focus. |
| R1 | | P2 state across 768 px | Fixed: one `useCommandSearch` session in `AdminShell`, one reset path. e2e: query typed on the phone is in the desktop dialog. |
| R1 | | P2 active row on phones | Fixed: highlighted on all widths, scrolled on arrow keys. |
| R1 | | P3 a11y | Fixed: `aria-controls`, `aria-autocomplete="list"`, count / empty message in `role=status` outside the listbox. |
| R1/R2 | | P3 checkbox / radio 42 px | Fixed: `after:-inset-3.25` on phones (18 px inner box + 26 px). |
| R2 | REQUEST CHANGES | P2 same-route link | Fixed: `onClickCapture` on the shell closes on any internal link outside the search. e2e from `/akun`. |
| R2 | | P2 cancel after resize | Fixed: cancel always restores and focuses the visible button. e2e 390 → 1024 → Esc on `/kasir`. |
| R2 | | P2 scroll margin | Fixed: `scroll-mt-36` on phones. |
| R2 | | P3 Esc on Batal | Fixed: handler on the `<section>`. e2e. |
| R3 | REQUEST CHANGES | P2 desktop hover shift | Fixed: `md:scroll-m-0`; R4 moves auto-scroll into the arrow handler. |
| R3 | | P2 segmented radio | Fixed: `after:hidden` on the segment's invisible radio (the label is 44 px). |
| R3 | | P3 resize test | Fixed: waits for `scrollY > 0`, asserts restore and focus. |
| R4 | REQUEST CHANGES | P2 ⌘K behind a dialog | Fixed: ignored while a `[role=dialog]` / `[role=alertdialog]` is open. e2e with Layar Pelanggan. |
| R4 | | P3 hover scroll | Fixed: only ArrowUp / ArrowDown scroll. |
| R5 | REQUEST CHANGES | P2 hidden first row on typing | Fixed: typing scrolls row 0 into view. e2e. |
| R6 | REQUEST CHANGES | P2 lower row after a view switch | Fixed: switching views resets the active row to 0 (query kept). e2e. |
| R6 | | P3 conditional hover test | Fixed: row 5 forced to be cut at the top edge. |
| R7 | APPROVE | — | — |
