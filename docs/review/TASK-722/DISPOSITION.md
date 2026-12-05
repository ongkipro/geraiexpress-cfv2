# TASK-722 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only; its sandbox could not run Playwright). Implementer ran typecheck, lint,
`pnpm check`, the affected Playwright specs on 390/768/1280 (`mobile-search`, `settings`, `auth-stage`, `checkout`,
`contacts`, `onboarding`, `pos-guards`, `quote`, `minisite`) and a mutation of the kode pos input staying open.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 optional sender lost the kode-pos-only path; emptying a saved postal-only code closed the input | Fixed: `Isi kode pos saja` opens the input with focus; a saved code without an area opens with the input; the input stays once typed into until the area changes. e2e covers both. |
| R1 | | P2 ✕ in the kelurahan list dropped the kecamatan | Fixed: in the kelurahan list ✕ is `Hapus pencarian kelurahan` and clears only the filter; the chip goes back. e2e asserts the chip and both kelurahan remain. |
| R1 | | P3 `Ubah kode pos` removed the focused control without moving focus | Fixed: the input opens synchronously and takes focus; e2e asserts it. |
| R1 | | P3 the way back from the kelurahan list was not announced | Fixed: an sr-only Backspace hint in the description and a focusable sr-only `Ganti kecamatan (Kec. X)` button inside the open list (Base UI hides the chip while the list is open). |
| R2 | REQUEST CHANGES | P2 ✕ on an unfinished search cleared a separately typed kode pos | Fixed: before an area is chosen ✕ is `Hapus pencarian wilayah` and clears only the query; `Hapus pilihan wilayah` appears once an area is chosen. e2e covers it. |
| R2 | | P3 tests did not prove the input stays open once typed into, nor the list's back button | Fixed: `settings.spec.ts` keeps typing into the input after it is filled (removing `setEditPostal(true)` on change fails it at line 318); the back button is exercised. |
| R3 | REQUEST CHANGES (P3 only) | P3 back-button test used `dispatchEvent`; P3 ✕ test did not assert the field emptied | Fixed: the button is found by role and name, focused and activated with Enter; the field is asserted empty. |
