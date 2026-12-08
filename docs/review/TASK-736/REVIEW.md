# TASK-736 — Registration activates the gerai (DEC-264) — review record

Risk R3 (tenant data, onboarding, seller key). Independent, read-only reviews; every finding was checked in the code
before it was fixed. Verdict of the last external round: REQUEST CHANGES with one P2, fixed and tested afterwards
(not sent out again: one round plus one verification round is the rule from this task on).

| Round | Reviewer | Verdict | Findings fixed |
|---|---|---|---|
| R1 | codex | REQUEST CHANGES | two submits at once made two gerai; a decision could land on a re-submission; area id not verified on the server; a crash after Mengantar accepted `register` re-registered blindly; no recovery cron; copy |
| R2 | codex | REQUEST CHANGES | decisions carry the reviewed version; one seller-setup attempt per gerai; relay answers after forwarding treated as "may have been sent"; cron eligibility before `LIMIT`; canonical area label; emails with the transition |
| R3 | codex | REQUEST CHANGES | read-back re-checks state in the lock; BYOK under the lock; holder-only lock release; cron budget and ordering; guarded review emails; busy retry reported |
| R4 | codex | REQUEST CHANGES | D1 copy brought level when the tenant object already holds an outcome; status copy; review emails withdrawn on a decision |
| R5 | codex | REQUEST CHANGES | settled outcomes include Mengantar's refusals; emails being sent are withdrawn too; no retry schedule promised |
| R6 | agy, Gemini 4 Carbon (High) | REQUEST CHANGES (3 P2) | daily registration quota no longer spends a gerai's attempts; area error shown on `/daftar`; withdrawn emails out of the failure alert |
| R6 | agy, Gemini 4 Neon (XHigh) | REQUEST CHANGES (3 P2) | area lookup tries combined label parts; BYOK allowed states re-checked in the lock; hero step tab `02 Aktif`; slug race answers 409 |
| R7 | agy, Gemini 4 Neon (XHigh) | REQUEST CHANGES (1 P2) | the cron drops a stale daily-quota code when it moves a gerai (test added) |

Accepted, not fixed here:
- The applicant's request waits for the Partner calls.
- No self-service correction of seller data (for example the PIC phone) after activation; the status page sends the
  owner to support. Existed with manual approval.
- A BYOK save whose D1 write fails after the tenant object write leaves D1 behind until the owner saves the key
  again. Existed before.
- `POST /onboarding/byok` answers `BYOK_NOT_AVAILABLE` instead of `ONBOARDING_BUSY` while a registration is in
  flight (data is safe; the state is re-checked in the lock).
- `doProvision` does not check the result of its fallback default-outlet write (the approval path does).
- No test for the combined-part area lookup without a query (the mock search never truncates its results). The BYOK
  refusal from `registration_unknown` and the slug race between two accounts got tests after the last round.

Evidence: Workers suite 547/547; Playwright 147 passed on desktop-1280, phone-390 and iphone-webkit before the last
two rounds, 45 passed on the changed screens after them.
