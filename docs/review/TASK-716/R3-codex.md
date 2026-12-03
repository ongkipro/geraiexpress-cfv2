# TASK-716 — Independent Review R3 (codex, R2 delta)

- **Date:** 2026-12-03 · **Range:** `88187b1`
- **Verdict:** CHANGES REQUIRED — disposition in `DISPOSITION.md` (Round 3).

CHANGES REQUIRED

1. **P2 — `area-picker.tsx:427` — R2-1 still accepts rows whose district identity cannot be verified.** After selecting Sukodono, Sidoarjo, a row from a namesake kecamatan passes either search filter if its district name matches and its city and province are missing. The diff also adds no check before accepting the pick. Require each known part of the selected identity to be present and match, and apply the same check before committing a kelurahan selection.

2. **P3 — `area-picker.tsx:504` — A failed pool fetch leaves the field invalid even when the direct search succeeds.** If the district list request fails and the operator then types a kelurahan that the direct search finds, valid options appear while the field still displays the pool error. Use the direct request’s state while direct search is active, including when it succeeds.

3. **P3 — `area-picker.tsx:646` — The field can point to an error element that isn’t rendered.** When a parent validation error and a fetch error coexist, `aria-describedby` points to `${kelId}-err`, but the validation error takes precedence and renders without that ID. Give the visible error the ID and derive both the rendered message and its ARIA link from the same state.
