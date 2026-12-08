# TASK-730 — codex review and disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, re-shot `/kasir` at
390/768/1280, checked the compiled CSS rule, and ran the kasir-related specs on Chromium 390/768/1280.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 two party columns could start below 768 px while the in-card contact form is open | Fixed: `md:@lg:grid-cols-2` (viewport ≥ 768 px and column ≥ 32 rem). |
| R1 | | P3 comment promised 16 rem per card | Fixed: comment states the real thresholds. |
| R2 | APPROVE | — | No new findings. |

## Layout-shift fix (after the hosted CI failures)

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 one reserved row does not fit a list of 2–4 contacts | Fixed: the placeholder reserves the rows this tab last saw. |
| R1 | | P2 the chip can still grow on phones | Accepted ceiling (address wrap on phones); the chip itself is rendered while loading. |
| R1 | | P2 the test would pass if the chip regressed | Fixed: `pos-config` and contacts gated separately, three recipients. |
| R1 | | P3 chip status / link name | Link named `Ubah titik jemput`; no live region added (not a status change the operator acts on). |
| R2 | REQUEST CHANGES | P2 `sessionStorage` may throw | Fixed: guarded helpers, fallback one row. |
| R2 | | P2 reserved space under old rows while searching | Fixed: reserved only while no row is shown. |
| R2 | | P2 desktop tool row not forced under the title | Fixed: stacked header on `/kasir`. |
| R2 | | P3 stopwatch moved | Fixed in R3. |
| R3 | REQUEST CHANGES | P2 cache keyed by kind only (other pages use another limit) | Fixed: key is kind + limit. |
| R3 | | P3 the timed checkout included the layout probe | Fixed: the probe is its own test. |
