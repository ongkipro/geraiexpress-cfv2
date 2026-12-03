# TASK-716 — Independent Review R2 (codex, delta + full sources attached)

- **Date:** 2026-12-03 · **Range:** R1 fix wave `d90d41b` plus full `area-picker.tsx`, `ui/combobox.tsx`, `useSettingsForm`
- **Verdict:** CHANGES REQUIRED — disposition in `DISPOSITION.md` (Round 2).

CHANGES REQUIRED

1. **P2 — `apps/web-app/src/components/area-picker.tsx:425`, `:472` — Kelurahan search can offer an area outside the selected kecamatan.** Both fetch paths fall back to the unfiltered response when no rows pass the district filter. They also ignore province when matching rows. If Mengantar returns only results from a namesake district in another city, the operator can select one and silently replace the district and postal code. Keep an empty result when nothing matches, enforce the selected district identity across both paths, and validate that identity before accepting a pick.

2. **P2 — `apps/web-app/src/components/area-picker.tsx:456`, `:486` — Remote results can carry over between districts.** The cached response is matched by search text plus district name, omitting city and province. Search for a kelurahan in one Sukodono, switch to another Sukodono, and enter the same term: when there is no local match, the first district’s results can appear and be selected before the new request finishes. Key the response and the display check by endpoint, full district key, and query.

3. **P2 — `apps/web-app/src/components/area-picker.tsx:368` — An external reset to an empty area leaves the old selection visible.** If a settings form starts without an area, the operator selects one, then cancels, the parent can restore `value` to `null` while the picker still displays the discarded kecamatan and kelurahan. Clear the local district, both queries, and both popup intents on an external transition to `null`. Preserve the separate path for edits initiated inside the picker.

4. **P3 — `apps/web-app/src/components/area-picker.tsx:145`, `:156` — Escape does not cancel a pending open.** The blur guard handles Tab, but pressing Escape before the response arrives leaves focus in the field and the open intent set while Base UI’s popup is closed. The results can then open after Escape. Clear the pending intent on Escape while the popup is closed, preserving the typed text.

5. **P3 — `apps/web-app/src/components/ui/combobox.tsx:113` — P2-3 remains open for explicit anchors.** The `data-[chips=true]` rule overrides the clamped minimum with the full anchor width, and `SearchCombo` passes an explicit anchor. If the available width is smaller than the field, CSS gives the minimum priority over the maximum and the popup can overflow. Clamp the anchored minimum to `min(var(--anchor-width), var(--available-width))` too.

6. **P3 — `apps/web-app/src/components/area-picker.tsx:435`, `:475` — Kelurahan request failures are invisible.** Both fetch paths store errors that the field never renders. When a direct lookup fails, the spinner disappears and the operator gets neither results nor an explanation. Render the active request’s error with localized recovery guidance and associate it with the field.

The delta addresses P1-1’s Tab case, adds the built-in trigger and clear sizing and accessible names (P2-1/P2-2), makes the popup input height override desktop-only (P2-4), and strengthens both test assertions (P3-1/P3-2). P1-2’s desktop sizing matches the stated contract. P2-5’s no-caller rationale is sound if the reported caller inventory is complete; the attachments don’t establish that inventory. The `input-group.tsx` source is also missing, so the final rendered mobile geometry can’t be independently confirmed from the text.
