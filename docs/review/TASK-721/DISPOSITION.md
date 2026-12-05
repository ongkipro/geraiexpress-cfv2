# TASK-721 — review disposition

Reviewer: codex (`ai-ask codex`, diff-only; its sandbox could not run Playwright). Implementer ran typecheck, lint, the
affected Playwright specs on 390/768/1280 (`mobile-search`, `contacts`, `checkout`, `pos-guards`, `dashboard`,
`auth-stage`, `settings`, `onboarding`, `quote`) and a mutation of the first-error focus.

| Round | Verdict | Finding | Disposition |
|---|---|---|---|
| R1 | REQUEST CHANGES | P2 a shop-number error left behind after switching dropship → walk-in hid the banner while its field was gone | Fixed: brand keys count as on screen only for a dropship sender; e2e covers it. |
| R1 | | P2 an area error scrolled to Kecamatan while the message sits under Kelurahan | Fixed: the first error message is centred, not the first marked input. |
| R1 | | P2 desktop changed beyond the toggle colour (WhatsApp label, focus on error, toggle spacing) | Accepted: the shorter label and the focus on the first error are deliberate for all sizes (owner asked for shorter copy; the focus helps desktop too). |
| R1 | | P3 `Tambah alamat` dropped keyboard focus | Fixed: the group opens synchronously and its wrapper takes focus; e2e asserts it. |
| R1 | | P3 a saved postal code alone stayed hidden on edit | Fixed: any saved area, street or postal code opens the address. |
| R2 | REQUEST CHANGES | P2 the banner decision was taken at submit, so switching kind afterwards could hide an error | Fixed: the message keeps its field keys and the banner is decided at render from the current kind; e2e switches after a shop-name error. |
| R2 | | P3 a later plain invalid field got no focus when the first was an area search | Superseded by R3: focusing a field below the scrolled-to message can put focus under the footer; focus goes to the first invalid field only, when it is a plain input. |
| R3 | REQUEST CHANGES | P2 a banner-only error could sit below the visible body | Fixed: the banner scrolls into view when it appears (`useRevealBanner`); e2e asserts it is in the viewport. |
| R3 | | P3 focus could land on a field the scroll did not show | Fixed as above (first invalid field only). |
