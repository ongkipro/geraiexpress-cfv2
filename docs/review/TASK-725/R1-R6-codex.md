# TASK-725 — codex R1–R6 (summary)

- R1 (REQUEST CHANGES): P2 a rotation across 768 px remounted the open contact form (typed data, errors and the
  single-save guard lost); P2 checkout could issue for the contact being replaced while the inline form was open; P2
  the fixed commit bar stayed up with the keyboard (DEC-260 §1.4); P3 focus lost when the form or the cancel fold
  closed; P3 the kiriman card padding was not part of the target.
- R2 (REQUEST CHANGES): P2 the focus-based bar rule could keep the bar hidden after a keyboard closed without a blur
  and matched date / read-only fields; P2 focus return also ran after a save and could land off screen; P3 the
  checkout guard test could pass without a visible button; P3 the card test did not touch the padding.
- R3 (REQUEST CHANGES): P2 a second `X baru` press reset the open inline form (and could post twice); P2 the draft
  checkout bar on `/kiriman/:slug` lacked the marker; P3 the edge-tap test depended on the scroll position.
- R4 (REQUEST CHANGES): P2 `Batal` emptied the phone contact search; P3 Done-when and visual 10 §1.4 wording broader
  than the code; P3 no keyboard test on the draft bar.
- R5 (REQUEST CHANGES): P2 visual 10 §1.4 still claimed every fixed layer hides and every sheet fits the visible
  area; P3 the draft keyboard test could pass on the print bar.
- R6: APPROVE (no P1/P2 open).

Dispositions: `DISPOSITION.md`.
