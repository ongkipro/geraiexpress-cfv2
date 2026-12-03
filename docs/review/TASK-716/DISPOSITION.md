# TASK-716 Review Disposition (codex R1)

- **Review:** `docs/review/TASK-716/R1-codex.md` (CHANGES REQUIRED, 3 parts)
- **Date:** 2026-12-03 · No assertion was loosened.

| ID | Sev | File | Disposition | Resolution and evidence |
|---|---|---|---|---|
| P1-1 | P2 | `area-picker.tsx` | **Fixed** | While no popup is mounted, leaving the field drops the open intent, so results that arrive after a Tab stay closed (Base UI still owns dismissal once the popup is open; the kecamatan → kelurahan handoff is unchanged). `quote.spec.ts` types, tabs away, waits 1.5 s and asserts the list hidden; mutation removing the guard fails it (`Received: visible`). |
| P1-2 | P3 | `area-picker.tsx` | **Disposed (contract)** | `design/admin-contract.json` (DEC-239) allows 32/36/40 px desktop buttons; a 32 px icon button inside the 36 px field is the contract's icon size, and admin geometry reports 0 FAIL. Phones stay 44 px. |
| P2-1 | P2 | `ui/combobox.tsx` | **Fixed** | Built-in trigger and clear are 44 px below `md` (`max-md:size-11`). Not used by any current caller (`showTrigger={false}`), fixed so a future caller inherits the contract. |
| P2-2 | P2 | `ui/combobox.tsx` | **Fixed** | Default accessible names `Buka pilihan` / `Hapus pilihan`, overridable by props. |
| P2-3 | P3 | `ui/combobox.tsx` | **Fixed** | Popup minimum width clamped to `--available-width`. Current callers pass a whole-field anchor (`data-chips` → `min-w` = anchor). |
| P2-4 | P3 | `ui/combobox.tsx` | **Fixed** | The in-popup input group keeps its responsive height (44 px phone); `h-8` applies from `md`. |
| P2-5 | P3 | `ui/tabs.tsx` | **Disposed (no caller)** | No `variant="line"` tabs exist in `web-app` or `web-owner`; the wrap applies to the default variant only. |
| P3-1 | P2 | `settings.spec.ts` | **Fixed** | Postal code is set to `40135` first and asserted empty right after typing a new kecamatan, before `61216` is chosen. |
| P3-2 | P3 | `quote.spec.ts` | **Fixed** | After Enter the test asserts `Dipilih: … Tebet Barat`. |
| Needs context | — | — | **Round 2** | The R2 delta review attaches the full `SearchCombo`, `ui/combobox.tsx`, `ui/input-group.tsx` and `useSettingsForm`. |

Verification after the fix wave: `pnpm check` exit 0 (unit 309/309, Workers 516/516, bundle audit 0 maps / 0 secrets);
`quote`, `settings`, `checkout`, `contacts`, `admin-shell`, `auth-stage` on 390 + 1280: 30 passed, 0 failed.
