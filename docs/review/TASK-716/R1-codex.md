# TASK-716 Admin UI anatomy + shadcn Combobox — Independent Review R1 (`cx` codex, `ai-ask codex`)

- **Reviewer:** codex via `ai-ask codex`, read-only. The codex shell sandbox fails on this device (`bwrap: loopback`),
  so the diff `90e9a89..task-716` was attached in three parts (≤ 52 KB each).
- **Date:** 2026-12-03 · **Base:** `90e9a89` · **Branch:** `task-716`
- **Verdict:** CHANGES REQUIRED (all parts) — disposition in `DISPOSITION.md`.

## Part 1 (area-picker, docs)

**CHANGES REQUIRED** — TASK-716, part 1.

1. **P2 — `apps/web-app/src/components/area-picker.tsx:146` — Pending results can open after the operator leaves the field.** Typing sets the caller’s `open` flag, but `SearchCombo` tells Base UI the popup is closed until items arrive. If the operator tabs to the next field during the debounce or request, there is no open popup to dismiss and the old blur handler is gone. The response can then open the list under the field the operator just left. Cancel the pending open intent on blur, or require the input to still have focus before opening on arrival. Preserve the deliberate focus handoff from kecamatan to kelurahan. Add a delayed-response test that tabs away before the response and verifies the list stays closed.

2. **P3 — `apps/web-app/src/components/area-picker.tsx:189` — Desktop icon buttons miss the 36 px control size.** At `md` and above, the clear and kelurahan dropdown buttons shrink to 32 × 32 px via `md:size-8`. Use `md:size-9` and adjust the addon spacing as needed to keep the field 36 px tall. The phone buttons already meet 44 px.

**Needs context**

- `ui/combobox.tsx` and `ui/input-group.tsx` are absent. The call site supplies a whole-field anchor, but ref forwarding, popup width, portal behavior, `aria-activedescendant`, keyboard selection after async results arrive, and Escape handling inside a dialog need the wrappers or runtime evidence.
- `useSettingsForm`, its three callers, and the responsive tabs diff are absent. The picker visibly emits area and postal code updates in the same event; whether both updates survive, including when the form is `null`, needs the hook and callers.
- The build log reports two useful mutation checks, but the E2E hunks are absent. The actual assertions and any coverage lost during the selector changes cannot be assessed from this part.

## Part 2 (ui/combobox, input-group, tabs, routes, settings forms)

**CHANGES REQUIRED**

1. **P2 — `apps/web-app/src/components/ui/combobox.tsx:69`**: The default dropdown trigger uses `icon-xs`, which sets a 24 px target in `input-group.tsx:74`. The clear button uses the same size at `combobox.tsx:40`. On a phone, tapping the chevron or clear icon still requires hitting that small button even though the surrounding field is 44 px tall. Give both buttons a 44 × 44 px hit area on phones and a 36 px control height on desktop; keep the icons small.

2. **P2 — `apps/web-app/src/components/ui/combobox.tsx:71`**: The built-in trigger renders only a chevron and supplies no accessible name. `ComboboxInput` also gives callers no way to name that trigger. The optional clear button has the same issue at line 77. A screen reader user needs to distinguish opening the options from clearing the selection. Give the internal buttons Indonesian accessible names, such as `Buka pilihan` and `Hapus pilihan`, and allow callers to override them where needed.

3. **P3 — `apps/web-app/src/components/ui/combobox.tsx:110`**: The default popup minimum width adds 28 px to the anchor width. CSS lets that minimum override `max-width`, so a 300 px anchor can force a 328 px popup on a 320 px viewport. Clamp the minimum to `--available-width` or remove the extra minimum width.

4. **P3 — `apps/web-app/src/components/ui/combobox.tsx:110`**: A combobox input group placed directly inside the popup is forced to `h-8` at every breakpoint. On a phone, its input fills a 32 px wrapper, below the 44 px target requirement. Remove that height override so the input group keeps its responsive sizing.

5. **P3 — `apps/web-app/src/components/ui/tabs.tsx:61`**: When horizontal tabs wrap on mobile, the `line` variant still draws its indicator 5 px below the active tab, with no gap between rows. Selecting a first-row tab can put its underline inside the next row. Move the indicator inside the tab on mobile or reserve enough space between rows.

**Needs context**

- `SearchCombo` is absent. The controlled `inputValue` and `value={null}` behavior, debounce and stale responses, selection callbacks, keyboard flow, input labeling, and actual anchor wiring cannot be verified from this part.
- The visible `patchForm` updater merges against the latest state and leaves a null form alone. The changed caller lines introduce no visible defect; the area and postal-code callback sequence is outside the excerpt.
- The list implementation and E2E diffs are absent, so list semantics and changes in assertion strength or coverage cannot be assessed.

## Part 3 (owner routes, contract, e2e)

**CHANGES REQUIRED** for this part. The visible defects are gaps in the new regression tests; the attachment does not establish a production defect.

1. **P2 — `e2e/settings.spec.ts:315`** — The profile test checks that the typed district survives, but it never checks that editing clears the old postal code. If the picker clears the district and leaves the previous postal code in the form, the test still passes: selecting Panjunan overwrites the stale value with `61216` before the only postal code assertion. Start with a known nonempty postal code and assert it is empty immediately after typing, before selecting a result. Keep the final `61216` assertion.
2. **P3 — `e2e/quote.spec.ts:100`** — The keyboard test checks that Tebet Barat is highlighted before Enter, then accepts any `Dipilih:` label and any input value other than `tebet`. A handler that commits a different option can pass. Assert that the committed selection identifies Tebet Barat after Enter.

**Needs context:** The attachment does not include `SearchCombo`, `ui/combobox`, `ui/input-group`, `patchForm`, or its callers. The controlled input reasons, null value and null form behavior, stale responses, debounce, selection callbacks, accessible names and popup association, anchor, and actual control sizes cannot be verified here. The tab width changes preserve the scroll wrapper, but narrow-screen behavior depends on the unseen `TabsList` and `TabsTrigger` styles. The visible locator migrations generally preserve the expected option text and update the role from button to option; the checkout locators move to page scope, whose necessity depends on where the popup renders.
