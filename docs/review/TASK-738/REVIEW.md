# TASK-738 — Scan fixes (DEC-267) — review record

Risk R4 (dispatch, pay-unpaid, cancel). Owner directive 2026-12-08/09: no external review rounds; the author's own
review plus tests. This deviates from `docs/WORKFLOW.md` §7 (R3/R4 independent review) by the owner's decision.

Source of the findings: three read-only scan agents (same model family as the author, so not an independent
review). Every finding listed in `BUILD-LOG.md` was confirmed by reading the code paths before the change.

Tests added: `dispatch.test.ts` "a payment Mengantar accepted whose read-back failed is never sent again" and "a
dispatch cut off before its outcome was recorded is read back"; SDK `public-client.test.ts` (unknown 2xx shape is
ambiguous).

Open, not fixed: see "Not done" in `BUILD-LOG.md` (TASK-738).
