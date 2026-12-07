# TASK-727 — codex R1–R7 (summary)

- R1 (REQUEST CHANGES): P2 a header / account-menu navigation left the new page hidden under the phone search; P2
  focus lost on close and the old page's scroll restored after a result navigation; P2 separate query state on each
  side of 768 px and a ⌘K close that skipped the reset; P2 the active row was not highlighted or scrolled on phones;
  P3 `aria-controls`, `aria-autocomplete`, empty message inside the listbox; P3 checkbox / radio target 42 px.
- R2 (REQUEST CHANGES): P2 a same-route link changed no URL and kept the search open; P2 cancel after crossing 768 px
  lost the scroll; P2 scroll margin smaller than header + sticky field; P3 Esc only on the input; P3 checkbox 42 px wide.
- R3 (REQUEST CHANGES): P2 the phone scroll margin also applied on desktop, so a hover could shift rows; P2 the
  segmented radio pseudo-element reached the neighbouring segment; P3 resize test could pass with no scroll.
- R4 (REQUEST CHANGES): P2 ⌘K on a phone opened the search behind another open dialog; P3 hover on a cut row scrolled.
- R5 (REQUEST CHANGES): P2 typing reset the active row to a hidden first row; P3 hover not asserted.
- R6 (REQUEST CHANGES): P2 switching views kept a lower active row the new view had not scrolled to; P3 hover test
  was conditional.
- R7: APPROVE (no P1/P2 open).
