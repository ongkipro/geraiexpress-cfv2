# TASK-724 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only, no browsers). Implementer ran typecheck, lint, `pnpm check`, the full
Playwright suite on 390/768/1280 (R1 state), the affected specs on every size after each round, and mutations.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 Escape closed the contact sheet | Fixed: with the phone list shown, Escape closes the list and stops (not while composing). e2e: sheet, typed name and query stay. |
| R1 | | P2 typing reset the sheet / page scroll | Fixed (with R2–R4): the phone list has its own short scroll box and the field is put back on the next frame after every change. |
| R1 | | P2 period draft lost on apply | Fixed: the two dates are a draft kept across applies; only an outside change resets it. e2e edits Sampai then Dari and checks the URL. |
| R1 | | P2 long packing names overflow | Fixed (with R2): chips wrap their label, the group is full width. |
| R1 | | P3 retry hidden behind a validation error | Fixed: `Coba lagi` shows beside the validation error too. |
| R1 | | P3 price contrast on the chosen chip | Fixed: the price inherits the chip colour. |
| R1 | | P3 sentinel collision | Fixed: every chip value is namespaced (`p:` + name). |
| R1 | | P3 keyboard path | Partly: the kecamatan chip takes focus on phones; Tab out → refocus → ↓ at phone width is a recorded ceiling (no Tab key on phones; ≥ 768 px keeps the desktop popup). Escape → ↓ reopens and highlights. |
| R2 | REQUEST CHANGES | P2 short list scroll reset | Fixed in R3/R4 (per-change restore). |
| R2 | | P2 Back → Forward stale draft | Fixed: an outside change forgets the last own apply. e2e covers Back and Forward. |
| R2 | | P2 unbroken packing names | Fixed: `w-full` group, `min-w-0` chips, `overflow-wrap: anywhere`. |
| R2 | | P3 specs said period chips | Fixed: TASKS, visual 08 and 10 name the platform `<select>` (eight choices, DEC-260 §1.3). |
| R3 | REQUEST CHANGES | P2 restore only after a pause; P2 lift survived a focus move | Fixed: `hold()` on every change; `settle()` cancels timer and frame on blur and unmount. |
| R4 | REQUEST CHANGES | P2 smooth lift could not be cancelled; test typed first | Fixed: the lift is instant; e2e on a scrollable page focuses the area field and moves on without typing, and removing `settle()` fails it (scroll 274 → 184). |
