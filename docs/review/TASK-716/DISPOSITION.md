# TASK-716 Review Disposition (codex R1)

- **Reviews:** `R1-codex.md`..`R3-codex.md` (CHANGES REQUIRED), `R4-codex.md` **APPROVE**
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

## Round 2 (`R2-codex.md`, CHANGES REQUIRED)

| ID | Sev | Disposition | Resolution and evidence |
|---|---|---|---|
| R2-1 | P2 | **Fixed** (pre-existing) | One `inDistrict` identity (district + city + province) filters both the kecamatan pool and the direct kelurahan search, with no fallback to unfiltered rows. Profil test types `baleharjo` inside Kec. Sukodono (Sidoarjo) and asserts no option from the Sragen namesake; restoring the fallback fails it (`Received: 1`). |
| R2-2 | P2 | **Fixed** (pre-existing) | Direct kelurahan results are keyed by endpoint + kecamatan identity + query. |
| R2-3 | P2 | **Fixed** (pre-existing) | An external change of `value` to `null` clears the kecamatan, both queries and both popup intents; in-picker edits clear `prevValueId` first, so they never take this path. |
| R2-4 | P3 | **Fixed** | Escape with no popup mounted drops the pending open intent. Quote test types, presses Escape, waits 1.5 s: list hidden, text kept; removing the handler fails it (`Received: visible`). |
| R2-5 | P3 | **Fixed** | Anchored popups clamp `min-width` to `min(anchor, available)`. |
| R2-6 | P3 | **Fixed** (pre-existing) | The failure of the kelurahan request the field waits on renders as a field error, linked with `aria-describedby` and marking the input invalid. |

Verification: `pnpm check` exit 0 (unit 309/309, Workers 516/516, bundle audit 0 maps / 0 secrets); `quote`, `settings`,
`checkout`, `contacts`, `admin-shell`, `auth-stage`, `kiriman`, `pickup` on 390 + 1280: 34 passed, 0 failed.

## Round 3 (`R3-codex.md`, CHANGES REQUIRED)

| ID | Sev | Disposition | Resolution and evidence |
|---|---|---|---|
| R3-1 | P2 | **Fixed** | A row belongs to the chosen kecamatan only when its city and province are present and equal (Mengantar area rows always carry both). Options come only from these filtered sets, so a pick cannot leave the identity. |
| R3-2 | P3 | **Fixed** | While the direct kelurahan search is active only its own state is shown; the pool error shows only when the field waits on the pool. |
| R3-3 | P3 | **Fixed** | One shown error (parent validation first, then fetch) drives the message, its id and `aria-describedby`. |

Verification: `pnpm check` exit 0 (unit 309/309, Workers 516/516); `quote`, `settings`, `checkout`, `contacts` on 390 + 1280:
18 passed, 0 failed.
