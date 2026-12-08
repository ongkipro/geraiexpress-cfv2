# TASK-737 — Phone choice lists and dates use shadcn components (DEC-265) — review record

Risk R1 (UI only).

| Round | Reviewer | Verdict | Findings fixed |
|---|---|---|---|
| R1 | codex | REQUEST CHANGES | WIB `today` marker; controlled month; no navigation on re-choosing the applied preset; accessible name of a draft; fit at 125% text; long packing names |
| R2 | codex | REQUEST CHANGES | controlled highlight (`onSelect`); 44 px days at 360 px / 125%; preset dates wrap; unbroken packing names |
| R3 | codex | REQUEST CHANGES | stable Calendar components (focus kept across months); WebKit runs the dashboard test; 320 px floor recorded in DEC-265 |
| R4 | agy, Gemini 4 Carbon (High) | REQUEST CHANGES | calendar no longer a size container; `Terapkan` normalises the draft and does not navigate for the applied range; two-tap range asserted |
| R5 | agy, Gemini 4 Neon (High) | **APPROVE** | — |

Accepted: at 320 px with 125% text a day is 40 px (DEC-265); in landscape (600–767 px) the calendar grows with the
width; a truncated `Select` value may be cut without an ellipsis (existing `SelectTrigger` rule); no browser test
for a packing list over six items or the 180-day limit on phones (the limit is covered by the domain tests).

Evidence: Playwright dashboard + kiriman + mobile-search + onboarding + brand 45 passed on desktop-1280, phone-390
and iphone-webkit; rendered at 390 px (open list, one day chosen, applied range).
