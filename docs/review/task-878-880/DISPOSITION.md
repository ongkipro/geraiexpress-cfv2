# TASK-878, TASK-880: disposition of review round 1

Checks after round 2: worker tests 53, e2e of the public site on phone-390, tablet-768 and desktop-1280, typecheck, lint, build.

Verdicts: CHANGES REQUIRED (Neon twice, Sonnet three times), APPROVE (Sonnet twice). No P0 was proven. Production run
`53037576131` of `976266da` was cancelled and replaced by the fixed commit. TASK-876 and TASK-877, tenant migration `0030`
included, were reviewed on 2026-12-31 (`BUILD-LOG.md`).

| Finding | Result |
|---|---|
| Prices of an older destination or weight shown as current | Fixed: marked as old when the form changed on the way; e2e |
| Cek Resi answers out of order | Fixed: the older request is aborted |
| `kota bandung`, `coblong bandung` find nothing in an answer of 50 rows | Fixed: all words against kecamatan, kota and province; test |
| `/kirim` indexable while booking is off | Fixed: `noindex`; test |
| Sitemap cached for an hour after a failed read | Fixed: 503, not stored |
| Area names: `Xiii`, `Palenga'An`, leftovers in brackets | Fixed: one `placeName` for search and profile; test |
| Area list unreadable for screen readers, opens again after Escape | Fixed: `option`, `aria-activedescendant`, closing drops the search; e2e |
| Error lines of `Rincian` stack up, Turnstile not renewed | Fixed |
| `Salin Alamat` says `Tersalin` without a copy | Fixed |
| Long words cut off on phones, menu not scrollable on low screens, focus in forced colours, 44 px location link | Fixed |
| `aria-label` on plain `div` | Fixed: `role="group"` |
| `hasMap` skips the link check, breadcrumb name, unescaped dates, body on `HEAD` | Fixed |
| Preview: 32 px choices on phones, `Petunjuk Arah` without an address, tabs without panels, invented couriers | Fixed |
| The test for "API off" wrote the 0 itself | Fixed: the column default decides |
| Callers of `authenticate()` may skip the switch | Not a defect: one caller, `gate()`, and it checks |
| `byDistrict()` may not be wired, `owner_recent`, audit text, saved booking choices | Not a defect: wired at `/area?per=kecamatan`; TOTP is tested for that route class; migration `0030` has never run in production |
| Masked tracking page links to `/` and `/ongkir` | Kept: known and tested behaviour (ADR-0005 strips the gerai from the page, the neutral menu stays) |
| Turnstile after the submit button | Kept for now: the check is `interaction-only`, so a visitor rarely sees it; order of focus to be looked at with the next form change |
| Three-part area label loses its kecamatan | Kept: the area search stores four parts |
| Text inside the shop drawing under 12 px | Kept: decorative, the same text stands beside it |

## Round 2 (fixes only): code APPROVE, renderer and tests CHANGES REQUIRED

| Finding | Result |
|---|---|
| Two e2e checks could pass without the late answer, one unit check depended on input order | Fixed: the answers are held and released; order asserted |
| Commas in the search words, unread body on `HEAD`, answer of a form that is gone | Fixed |
| Word breaking on `body` could split short labels | Fixed: only headings and paragraphs |
| `TABS.find(...)!`, `.hdr-dir` styles, `placeName` import, left-over `tabpanel` | Not a defect: every tab is in the list, the link is hidden at every width, no other importer, no `tabpanel` |

## After round 2, found on staging with real area data (not sent to a reviewer)

`kota bandung` gave one kecamatan in Jambi and `kec. cicendo` gave none: Mengantar matches the words as typed. Cek Ongkir now asks for the bare name as well (`searchDistricts`); test added.
