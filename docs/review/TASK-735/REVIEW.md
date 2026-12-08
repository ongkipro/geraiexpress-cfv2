# TASK-735 review — two flaky gates

Scope: `apps/worker/vitest.config.ts`, `e2e/brand.spec.ts`, `docs/WORKFLOW.md` §4. Test infrastructure only.
Reviewer: codex (independent CLI, read-only).

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 the unhandled-error filter matched a substring, so an application error wrapping that text was ignored too | Fixed: exact name, type and message. |
| R1 | | P3 `toPass` could mask a layout shift on the brand page; the comment claimed a reflow the trace does not prove | Measured: the stage does not move after one scroll (direct and after the resize). Comment states the cause is not proven. |
| R1 | | P3 `docs/WORKFLOW.md` §4 claimed the pool limit removed the teardown error | Fixed. |
| R2 | APPROVE | — | — |

Evidence: reproduction test 5/12 failures without the filter, 0/12 with it; another unhandled rejection still fails
the run; Raka test 10/10 at 1280 and 390.
