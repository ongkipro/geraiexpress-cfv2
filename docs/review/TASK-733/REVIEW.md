# TASK-733 — codex review and disposition

Source: a screenshot review of the Super Admin console, the public mini-site and the customer display (delegated
agent). Fixes by a delegated agent; the implementer read the diff and the after-renders and made the R1–R10 fixes.
Reviewer: codex (`ai-ask codex`, diff-only). One agent change was reverted before review: a gerai chat on the QR
card, which an existing test forbids on purpose.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 free-text audit reason used as an object index | Fixed: direct comparison. |
| R1 | | P3 `Tercepat` badge with one ETA; rotation dialog without the slug; SSL labels read as done | Fixed (all three). |
| R2 | REQUEST CHANGES | P2 rotation outcome only in a toast | Fixed: persistent message on Detail Gerai. |
| R2 | | P2 audit filter lost per-action search | Fixed: groups, then every known action. |
| R3 | REQUEST CHANGES | P2 `platform.mengantar_config_test` had no filter entry | Fixed; every action literal the Worker writes has a label. |
| R3 | | P2 the pending-rotation check did not update the message | Fixed. |
| R4 | REQUEST CHANGES | P2 the check could say "Kunci diganti" for an unchanged key | Fixed: own wording, never claims a change. |
| R5–R6 | REQUEST CHANGES | P2 same claim after a timed-out rotate (pre-existing) and after a refused read-back | Fixed: `readBack` on every outcome of that path; test. |
| R7 | REQUEST CHANGES | P2 audit label claimed the rotation succeeded; refusal said the old key stays valid for a restricted account | Fixed: labels name the attempt; restricted wording. |
| R8 | REQUEST CHANGES | P2 `seller_key.sync` label; stale `NO_ROTATION_PENDING` left the page without a rotate button | Fixed: attempt label; `onError` reloads. |
| R9–R10 | REQUEST CHANGES | P2 the note after that reload over-claimed, then pointed at a hidden row | Fixed: neutral note; `Status rotasi kunci` always shown. |
| R11 | APPROVE | — | — |
