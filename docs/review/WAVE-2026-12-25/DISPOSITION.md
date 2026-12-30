# Independent review of the 2026-12-25 wave: disposition

Reviewer: Gemini family through the agy CLI, read-only, diff only. Implementer: Claude family. The raw reviews stay out of this public repository. Every finding was accepted and repaired; none was rejected.

## 1. Sign-in by email code (`010699a9..ab8bfa9c`): CHANGES_REQUIRED, all fixed

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P2 | The text part of the email showed the code in an inbox preview | Fixed in `1c5ee3d6` (warning first) |
| 2 | P3 | `Kirim ulang` lost the keyboard focus | Fixed in `1c5ee3d6` |
| 3 | P3 | A dropped phone tab lost the code request | Fixed in `1c5ee3d6` (survives in session storage) |

## 2. Dispatch, cancel and payment (`2198b246..15816edb`): CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | An issue during a cancel in flight can create the order twice | Fixed, TASK-803 |
| 2 | P1 | Cancel asks to void the payment before it knows whether a cancel is possible | Fixed, TASK-803 |
| 3 | P1 | The accepted-payment fence can be lost, which allows a second `pay-unpaid` | Fixed, TASK-803 |
| 4 | P2 | Checks of a queued Paket Massal go on for a suspended gerai | Fixed, TASK-803 |
| 5 | P3 | A restricted seller still changes its pickup address at Mengantar | Fixed, TASK-803 |

## 3. Money, claims and finance (`2198b246..15816edb`): CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | `isi_kurang` is refused from the start of the return, before the parcel is back | Fixed, TASK-804 |
| 2 | P1 | A refund can pay the wrong claim, or a second one on a settled INV | Fixed, TASK-804 |
| 3 | P2 | A ticket can reopen a closed claim on a settled INV | Fixed, TASK-804 |
| 4 | P2 | A loss window counts from the last scan although no loss was reported | Fixed, TASK-804 |
| 5 | P2 | An invoice without a status shows as settled in Mutasi and its CSV | Fixed, TASK-804 |
| 6 | P3 | `Resi` is blank or shows Mengantar's order number for some invoice lines | Fixed, TASK-804 |

## 4. Backup, restore, erasure, console, hostnames (`2198b246..15816edb`): CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | Another gerai can take over a custom hostname whose CNAME already points here | Fixed, TASK-805 |
| 2 | P1 | An erased recipient phone can stay in the cross-gerai risk index after a restore | Fixed, TASK-805 |
| 3 | P1 | After a point-in-time restart the object is briefly not held | Fixed, TASK-805 |
| 4 | P2 | A hostname update can write to the row of another gerai | Fixed, TASK-805 |
| 5 | P2 | A repeated `hold` replaces the snapshot without an audit row | Fixed, TASK-805 |

## 5. Account hardening (up to `43467f89`): CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P2 | A stranger could keep a known email out of password sign-in and use up its reset links | Fixed, TASK-813, DEC-321 |
| 2 | P3 | A second factor replaced during a check could still pass it | Fixed, TASK-813 |

## 6. Loket, console and money of the audit lanes: CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P2 | Search confirmed the true sender of a masked INV | Fixed, TASK-814 |
| 2 | P2 | An old pickup address could be used, or registered twice, after a move | Fixed, TASK-814 |
| 3 | P2 | A later slot of one courier moved another courier to a later day | Fixed, TASK-814 |
| 4 | P3 | Beranda and Laba per Kiriman counted returned COD differently | Fixed, TASK-804 |

## 7. Repairs of dispatch, Paket Massal and tickets: CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | A half-paid batch could lock an INV that was never paid | Fixed, TASK-803 third round |
| 2 | P1 | A batch paid in Mengantar's own app could be paid again while one read-back lagged | Fixed, TASK-803 third round |
| 3 | P2 | A handover could be undone after a courier reported the parcel missing | Fixed, TASK-803 third round |
| 4 | P2 | `Tidak Perlu Dibalas` closed a claim ticket that was not decided | Fixed, TASK-803 third round |

## 8. Repairs of claims and finance: CHANGES_REQUIRED

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | An adjustment on a returned or lost COD parcel was in neither Saldo Aman nor Laba Kas | Fixed, TASK-804 third round |
| 2 | P2 | Some reports from before the pickup counted as after it and closed a claim too early | Fixed, TASK-804 third round |
| 3 | P2 | Some spellings of a return debit replaced the shipping cost | Fixed, TASK-804 third round |
| 4 | P2 | A claim of a courier without a published window could not end | Fixed, TASK-804 third round |
| 5 | P2 | A refund that came before the claim could not settle it once the window was over | Fixed, TASK-804 third round |
| 6 | P2 | A Selisih row stayed open after its adjustment failed or changed | Fixed, TASK-804 third round |
| 7 | P3 | A partly unknown invoice was summed instead of staying unknown | Fixed, TASK-804 third round |

## 9. Final pass over all repairs (`8cb1a0d2`..`610fe1b6`): CHANGES_REQUIRED

This pass covered the third repair rounds, the customer display code (TASK-806), the resume of Paket Massal (TASK-808)
and TASK-815.

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | A click that crashed while it read back a half-paid batch could mark the unpaid INV as paid for good | Fixed: the new attempt carries `partial` from its first row, and one conclusive read-back closes every open attempt of the batch |
| 2 | P1 | An outlet moved to another area during the issue sent the parcel from there at the old price | Fixed: `pickupFor` and the check before the journal refuse with `QUOTE_EXPIRED` |
| 3 | P2 | An invitation accepted while the password changed or the account was blocked still joined and opened a session | Fixed: the invitation and the session are both bound to the compared password hash and an active account |

## 10. Not reviewed by the second family

The three fixes of section 9 and the split of the CI jobs. Each fix has a test that fails on the code before it.

## 11. Second wave (`274a6f3b`..`68d5f538`, TASK-816 to TASK-822): APPROVE

No P1 or P2. Reviewer: another model family than the implementer.

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P3 | `Buat n Kiriman` did not ask the label preset, its quota, the shop name and the sender verification again, so it could create INVs that never issue | Fixed: the same check runs before any INV exists (`b5aa4ad7`) |
| 2 | P3 | A page whose meta says `noindex` still sent `x-robots-tag: all` in production | Fixed: the header follows the page (`b5aa4ad7`) |
| 3 | P3 | A wrong district that failed for another reason could not be corrected in the row | Fixed: the district picker is always offered |

Not reviewed by the second family: these three fixes, the later vault steps and the route split of TASK-820 and TASK-821
(moves, checked by the whole test suite), and TASK-823 (written by the reviewer's family, compared line by line by the implementer).

## 12. `main` after the second wave (`68d5f538`..`12d3db77`): three APPROVE, one CHANGES_REQUIRED

Four read-only lanes on 2026-12-26, each with its diff, by another model family than the implementer. This closes the
"not reviewed" list of section 11 except TASK-823, which the reviewer's own family wrote.

| Lane | Range | What | Verdict |
|---|---|---|---|
| A | `68d5f538..3831acaf` | Vault index split, steps 2 to 5 (moves) | APPROVE, no finding |
| B | `3831acaf..c209d163` | `app.ts` split into one file per route group, sign-in bundle | APPROVE, two P3 |
| C | `c209d163..9aa9bc14` | The three fixes of section 11, visual round 7, `Pulihkan` | APPROVE, three P3 |
| D | `9aa9bc14..12d3db77` | Masuk and Daftar (DEC-326, DEC-327), `geraiexpress.com` (DEC-328) | CHANGES_REQUIRED, three P2, one P3 |

| # | Sev | Finding | Disposition |
|---|---|---|---|
| D1 | P2 | `?nama=` stayed in the address: a reload put the first name back over an edit and sent step 2 back to step 1; a link could rename a half-filled registration or a rejected application | Fixed (DEC-329): the name leaves the address before the router starts and is read once; a draft on step 2, a hand-typed address and a signed-in applicant keep everything |
| D2 | P2 | A name with zero-width, control or bidi characters passed step 1 and failed only after the account existed | Fixed: those characters are dropped on arrival; step 1 asks the server's rule for `Nama gerai` and names the allowed characters |
| D3 | P2 | Brand pages sent no `X-Robots-Tag` outside production and said `noindex` on staging only | Fixed: every environment but production says `noindex` in the page and in the header, on the sitemap too. Older than the reviewed range |
| D4 | P3 | The browser check that `/simulasi-kasir` calls no API and no MCP was lost with the old hero test | Fixed: asserted again in the simulation test, after a courier is chosen |
| C1 | P3 | `POST /api/v1/bulk-imports/{id}/commit` checked a counter batch as if masking were off, so a `dropship_toko` batch was refused (from `b5aa4ad7`) | Fixed: the commit passes the gerai's own masking settings, as `/issue` does |
| C2 | P3 | A second masked batch created INVs although the first one's unissued rows would use the quota, and its rows failed at dispatch | Fixed: the check subtracts the masked parcels of batches still being issued that hold no slot yet; the slot is still taken once per parcel at issue |
| C3 | P3 | A row that listed district matches offered no search, so a district outside the list needed two edits | Fixed: `Atau cari kecamatan lain` below the list |
| B1 | P3 | The sandbox routes and the `sandboxTools` hint closed only for `GX_ENV = production`, so an unknown value would open them | Fixed: they open for `local` and `staging` by name. Older than the reviewed range |
| B2 | P3 | `React.lazy` keeps a failed import, so `Coba lagi` could not load a page again after a network error | Not taken: a missing chunk answers 404 (never the page shell), and every failed chunk load in Chrome, Firefox and Safari gives a message that `CHUNK_ERR_RE` matches, so `Coba lagi` reloads the page. An import error that does not match comes from the module itself, which a second try cannot repair |

Each code fix has a test that fails on the code before it, except B1 (a change of default with no reachable case today;
the rule has its own unit test). D4 is the restored check itself.

### 12.1 Verification of the answers (`0b45de94..e9c57250`): APPROVE

One read-only round on 2026-12-26 by the same second family, on the diff of the answers. No P1 or P2: D1, D2, D3, C1, C2,
C3, D4 and B1 are closed, no assertion was weakened, and the reason for not taking B2 holds in the code. Five P3 in the
delta and one group older than it:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| V1 | P3 | A 404 of the brand host carries no `X-Robots-Tag` outside production | Not taken: a 404 is never indexed and its page says `noindex` in every environment, so the header would state a third time what two things already settle. Visual 09 §3.2 now says so |
| V2 | P3 | Variation selectors, a combining grapheme joiner, unassigned tag characters and fillers survived the clean-up of the name unseen, and the cut at 80 could leave half of a character; both made step 1 refuse a name with nothing to delete | Fixed: everything Unicode calls ignorable by default is dropped, a letter with a separate accent becomes the one letter the rule knows, and half a character left by the cut goes too |
| V3 | P3 | A member of an active gerai who opened `/daftar?nama=` was sent to the workspace with the name still in memory; a registration opened later in the same page load took it | Fixed: the redirect drops the name |
| V4 | P3 | In a Paket Massal row, searching a district and then choosing a listed match kept the searched district's postal code, which was saved on the recipient | Fixed: a listed match puts the row's own postal code back |
| V5 | P3 | A batch stopped before Mengantar (refused key, suspended gerai) kept its place in the masking quota after its prices ran out, until the next run drained it | Fixed: a queued parcel whose price ran out holds no place; priced again while unattempted it is counted again. One reading of "ran out" (`latestQuote`) |
| V6 | P3 | Older than the delta: other places read `GX_ENV === "production"` and fall to sandbox behaviour on an unknown value (relay requirement, the environment a partner webhook expects, the environment stamped on a connection) | Fixed as its own task (TASK-834, DEC-331): one reading, `providerEnv`, sandbox for `local` and `staging` by name. No deployed Worker had an unknown value: both name theirs and the type is generated from that configuration |

V2 to V6 each have a test that fails on the code before the fix. Found while reproducing V3, not a review finding: the
demo banner's `Daftar Gerai Gratis` never reached Daftar (TASK-833, DEC-330).

### 12.2 The changes after the verification (`e9c57250..d4b3bd94`): APPROVE

The answers to V2 to V5, TASK-833 (a sign-in flow) and TASK-834 (webhook environment, relay rule, connection stamps) are
new code on R3 paths, so they got their own read-only round by the second family on 2026-12-26. No P1 or P2; no test
assertion was removed or loosened, and the reason for not taking V1 holds. Seven P3:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| W1 | P3 | The router reads a page ahead when a link to it is pointed at, touched or focused, so resting on a link to Daftar ended the demo session without a visit | Fixed: the read-ahead of Daftar does nothing; the visit itself asks again and ends the session |
| W2 | P3 | The count of parcels ahead in the masking queue read every waiting row inside the transaction, also when its answer was not used (no quota, a preset that masks no sender, a quota already used up) | Fixed: the count is asked only when a quota has room left to measure against. Not taken: one SQL statement for the price check, because `latestQuote` stays the one reading of "ran out" and the read stays in the gerai's own storage, at most 200 rows for each batch being issued (the number of such batches has no cap of its own) |
| W3 | P3 | A listed district match kept the postal code of the file, also one that fits none of the matches | Fixed: a match brings its own postal code, as a searched district does; a match stored before this keeps what the row said |
| W4 | P3 | The clean-up of the name composed letters before it dropped unseen characters, so one left between a letter and its accent kept the two apart, and half a character between two spaces left both spaces | Fixed: whitespace first, then the unseen characters and halves, then composition. The order proposed in the review (drop first) is not taken: it would join two words across a line break |
| W5 | P3 | Older than the delta: the console named an unknown `GX_ENV` `local`; custom domains are refused for `staging` by name only | Console fixed: `envName` shows such a deployment as production, what it is held to. Custom domains not taken: an unknown value takes the production path, which is the rule of DEC-331, and that path fails closed without a zone id and token (the fake is `local` only) |
| W6 | P3 | The relay test ran under the mock Partner origin, where the transport is always direct, so it proved only the refusal | Fixed: the test reads the transport with a real-looking origin (mutation: a constant `direct` fails it) |
| W7 | P3 | The text said a partner webhook "must name" its environment, while only a delivery marked sandbox is refused; the demo seed stamped `production` in the gerai's storage whatever the control plane said | Text corrected (DEC-331, TASK-834, `sandbox.ts`). The seed passes its environment into the storage, as `recordOnboarding` does for every gerai |

W1 to W5 and the seed of W7 each have a test that fails on the code before the fix. Named by the review and left as
they are: the scan of `sandbox.test.ts` knows one spelling of the old expression (others would need a type-aware rule;
the five places it guarded now call `providerEnv`).

### 12.3 Verification of the answers to §12.2 (`d4b3bd94..7c6e52fa`): APPROVE

One read-only round on 2026-12-26 by the same second family, on the diff of the answers. No P1 or P2: W1 to W7 are
closed, no assertion was removed or loosened, and the three refusals hold in the code (one SQL statement for the queue,
the custom-domain guards, the order of the name clean-up). Four P3, answered without a further round (one round and one
verification per change; the answers are a client-side clean-up, a client-side choice and two tests, R2 at most):

| # | Sev | Finding | Disposition |
|---|---|---|---|
| X1 | P3 | A byte-order mark is whitespace to JavaScript, so the clean-up of the name made it a space before it could be dropped: between a letter and its accent it kept the two apart, between two letters it made two words | Fixed: it is removed before whitespace is read |
| X2 | P3 | A listed match whose area has no postal code kept a code of the file that fits no match, while the same area chosen by search saves none | Fixed: none is saved for it; only a match stored before the matches carried their code keeps what the row said (`matchPostalCode`, with a unit test) |
| X3 | P3 | The browser test of W1 waited for a quiet network, which can be quiet before the read-ahead starts, so it could pass on code that still ends the session | Fixed: the test waits until a script of the registration page has been fetched, which the router does only after the guard of the route has answered. With the guard taken out it fails on all three screen sizes |
| X4 | P3 | §12.2 said W5 had a test that fails on the code before the fix; that test covered the new helper, not the answer of the console | Fixed: a test reads `GET /sistem/mengantar` under an unknown `GX_ENV`; with the old expression in the route it fails |

Corrected after the round: the bound stated for W2 in §12.2, and the text of TASK-835 (Profil refuses markup and links).

Found by the gate, not by the review: `test/dispatch/pickup-coverage.test.ts` "parcels issued at the same moment share
one address and one slot" read the clock of the run. From Saturday 16:00 to Sunday 16:00 WIB JNE's next slot is Monday
while the other two couriers of the test still have Sunday, so two slots are right there and the test fails (seen on
2026-12-26 at 16:05 WIB). Its clock is now a fixed Wednesday morning; no product code changed.

## 13. After the staging release (`9aa9bc14`..`e398dc25` and `6d648f4f`, TASK-825 to TASK-827)

Reviewer: another model family than the implementer. No finding in the vault split (TASK-827) or the console pages (TASK-825).
CHANGES_REQUIRED for the test tools:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P2 | The route fixture counted as red also when the scan no longer caught the injected route | Fixed: it matches the injected route by name; with the rule switched off the fixture run fails |
| 2 | P3 | The unit fixture could count as red without its assertion running | Fixed: it matches the failed assertion |
| 3 | P3 | One flush in the contacts test could join a running one and miss a newer row | Fixed: it asks until no due row waits |

The three fixes were not reviewed again.

## 14. One rule for the gerai name (`01c42341..20e82148`, TASK-835, DEC-332): APPROVE

Reviewer: another model family than the implementer (Gemini 4 Neon XHigh), read only, 2026-12-26. No P1 or P2. Five P3:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| Y1 | P3 | Older than the diff: Pengaturan › Profil writes the gerai name to D1 after the gerai's storage, in no fixed order, so of two saves at once the older name could stay in D1 (workspace header, console, emails, the name a registration retry sends) while the storage held the newer one | Fixed: the save reads the storage back after its write to D1 and writes again until both hold one name (five turns at most); its answer carries the name that is stored. A test holds one save at its D1 write while a second one runs to its end |
| Y2 | P3 | The test of a refused save compared the names only, not the status or the other fields of the form | Fixed: 422 is asserted and the outlet row (name, hours, street, postal code) is compared before and after |
| Y3 | P3 | The test over every code point skipped lone surrogates and would have passed a rule that dropped an unseen character without a word | Fixed: surrogates are read, and an unseen character must be refused unless it is a gap (inside a name) or what `trim()` takes (at an end) |
| Y4 | P3 | The outlet name was tested for characters only | Fixed: empty, one character, and no letter or digit are asserted for it too |
| Y5 | P3 | Documents said a name stored before the rule is not rewritten; one the rule accepts is stored the way the rule reads it at the next save | Fixed in DEC-332, `TASKS.md` and spec 01: only a stored name the rule refuses is kept as it is |

The reviewer also named the names registration took before and refuses now. Kept on purpose and listed in DEC-332: a
Hangul filler, a single character, no letter or digit, a letter that Unicode keeps as a letter and a mark once composed,
and compatibility ideographs that pass 80 units once composed. One class is taken back: a byte-order mark at either end
was refused by the first version of the rule; `trim()` takes it off again, as registration always did.

**Verification of the answers (`20e82148..5757af6f`, same reviewer family, 2026-12-26): APPROVE.** All five closed, no
new finding. Two notes on wording were taken: DEC-332 names all six scripts of the letters that end as a letter and a
mark (59 letters), and names the five turns of the read-back. No further round.

## 15. One discount rule per courier (`ccdd762b..3771635a`, TASK-828, DEC-325): CHANGES_REQUIRED, answered

Reviewer: another model family than the implementer (Gemini 4 Neon XHigh), read only, 2026-12-26, a day after the
build: the task had gone without its second-family round. Held: integer bands, no ceiling above the rule after any pair
of saves, no courier with a rule and no band, no rewrite of a gerai's discount, the counts of `Margin kurang`, the
Super Admin guard, the console against the API. Findings:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| Z1 | P2 | The audit row and the answer of `Ubah Aturan` took the band from a read before the batch; with a platform or `Batas Khusus` save in between they named another band than the one stored (`Terapkan standar` likewise) | Fixed: both audit rows are written in SQL inside the batch from the stored rows, and the answer reads the stored band in the same batch |
| Z2 | P2 | The test of saves at once forced no order and could pass on the code before its fix; one check had no assertion; `aboveTarget` was held to `>= 1` | Fixed: a test puts the other save between the reads and the batch (platform minimum, `Batas Khusus`, another rule, `Terapkan standar`); the count is exact and falls by one for a gerai on its own account, a cargo rule and a gerai that is not active, and to none for a service switched off; new tests for the replaced `Batas Khusus` with its audit row, for a reset without a rule, and for gerai discounts left alone. Seven mutations each turned a test red |
| Z3 | P3 | A `Batas Khusus` that changes only the minimum can equal the band of the rule under some platform minimum, and then moves with the next platform minimum | Not taken: floor only, the ceiling is the rule's either way; a marker column needs a migration. Marked in the code, spec 02 §2.1 and `TASKS.md` |
| Z4 | P3 | `SELECT *` still read the retired cashback column into two console answers | Fixed: rule columns are selected by name; a test reads both answers |
| Z5 | P3 | PRD PR-11 named the 20 to 30 % band; DEC-325 and spec 02 did not say that `Ubah Aturan` replaces a `Batas Khusus` | Fixed, with the console name in README and spec 02 |

Named by the reviewer and older than the range, not taken here: `updateRule` checks the ceiling against a read before
its write, so a rule save in the same moment can let one edit through above the new ceiling (`TASKS.md`); a pull from
Mengantar stores what Mengantar gives, also above the ceiling, on purpose (DEC-255).
**Verification of the answers (`ab0c2b7a..61f7f18f`, same reviewer family, 2026-12-26): APPROVE.** Z1, Z2, Z4 and Z5
closed. Three P3, all taken: the limit of Z3 covers every `Batas Khusus` that changes only the minimum, not only a lower
one; the test of a save in between reads the newest audit row by commit order, not by clock; the test of gerai discounts
left alone now saves a ceiling below and a minimum above running rules. No further round.

## 16. Money and dispatch against the Mengantar docs (`099a25f0..2cd62cea`, TASK-836, DEC-337): CHANGES_REQUIRED, answered

Reviewer: another model family than the implementer (Gemini family through the agy CLI), read only, 2026-12-27. Held:
every keyed caller of the public client handles a refused redirect without a loop or a leak; a restarted history walk
carries its progress over later runs; the mirror and COD writes stay idempotent. Findings:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| R1 | P1 | A replayed order that `GET /order` did not list (a read that lags) sent the INV back to draft: a live, charged order without a recorded AWB, and the next issue would make a second one | Fixed in `99a84daa`, as a fail-safe: an unknown issue returns to draft only when the read by the order number lists the order with `isDeleted: true`, or when the resend itself is refused with a 400/422 or answers without an order. Not listed, no answer, an unresolved key, a replayed 5xx and an attempt older than the key (the former 23-hour fallback) all keep `reconciliation_needed`. The SDK parses `isDeleted` (literal `true` only); `getOrder` never returns a deleted order, so every other reader sees it as not listed. The mock answers a deleted order as the sandbox did. Eight tests red before, two mutations red |
| R2 | P2 | `pay-unpaid` took the nothing-to-pay text as a paid batch also under another code or on a 5xx | Fixed in `4ee17d03`: 4xx only, by code or by a message without a code; the low-balance text likewise. `INSUFFICIENT_BALANCE` stays a low balance (spec 09 §5.4 item 10) |
| R3 | P2 | An issue that read back as not created answered ok without a resi: a held Paket Massal row with no reason, and a Kasir panel that said the outcome was still being checked | Fixed in `df28f078` and `af4b438e`: the row fails with the reason, the cause message of the draft is the stored reason, Kasir says the resi was not issued. `/api/v1` `/issue` and MCP keep the documented 200 with `state: "draft"` and `cause: "not_issued"`; no contract change |
| R4 | P3 | After a restart that failed midway, a four-page history was capped for one more run by a stale place to continue | Fixed in `e8ad606e`; the restart flag is cleared in the same transaction as that place |
| R5 | P3 | The test of a live replay passed without the fix; the API tap of the tests threw on a `Request` | Fixed in `4c61c662`: the listed order carries another AWB than the replay; the tap takes a `Request` |
| R6 | P3 | Spec 09 §5 said every call goes through the redacting transport and that all gateway categories are history-only; §3 said the message is matched only without a code | Fixed in `65d59ceb` (the unkeyed estimate read follows no redirect) and in the spec: the sentence names keyed calls, `ORIGIN GATEWAY` is named as mapped, §3 matches the code |

Not taken from the reviewer's R1 proposal: an operator release of an INV that stays unknown, and a release on a
synced refund row. Both are new behaviour and an owner decision (`TASKS.md`, TASK-836). Until then such an INV stays in
`Perlu Tindakan` and can be neither issued nor cancelled.
Sandbox reads of 2026-12-27 behind R1 and R2 are sandbox evidence only; what production answers is an open question
(spec 09 §5.4 items 3, 9 and 10).

### 16.1 Verification round (`2cd62cea..145bceb3`): CHANGES_REQUIRED, answered

Same reviewer family, read only, 2026-12-27. R2 to R6 closed. R1 not closed because of V1. Each answer has a test
written first (red before the fix) and one mutation check.

| # | Sev | Finding | Answer | Commit |
|---|---|---|---|---|
| V1 | P1 | The refused resend still freed a live order: a gateway or WAF page with 400/422 (not Mengantar's answer) and a 2xx without `data` were taken as "no order" | A refusal counts only as Mengantar's own (400/422 with its JSON error envelope, no `IDEMPOTENCY_*` code). A 2xx without an order is never a refusal. Stricter than proposed, because the docs do not say that the key is looked up before the body is validated: the refusal frees the INV only when no send of the key went unanswered in the last 10 minutes and a search made after the refusal still lists no order. An INV with an order number on record is never sent again | `05714186` |
| V2 | P2 | An order number on record that read back deleted left a `draft` with that number: payment, a new quote and a courier switch were possible on an INV that could not be issued | Such an INV is `failed` with the reason shown, so the existing guards apply (`payableWhere`, `markPaid`, `/requote`, `freezeQuote`, the issue, the INV page, `Perlu Tindakan`); cancel works, after a void when paid. The simpler alternative of the reviewer | `d69d785d` |
| V3 | P2 | An INV unknown for good re-armed the one-minute poll for ever; each tick also polled up to 50 other shipments and searched with an open end date | The alarm reads an unknown issue every minute for an hour, hourly after, and no more after 23 hours without an order number; `Periksa Status ke Mengantar` still reads it. Alarm ticks of a gerai with an unknown issue poll only shipments whose own interval has passed (`last_polled_at`, an existing column). The search ends 48 hours after the create. Before this branch (`next-1226`): the one-minute re-arm, the 50-shipment batch without a due filter and the open end date all existed, but the INV went back to draft after 23 hours, which ended the loop; the fail-safe of R1 made it permanent | `1155c44f` |
| V4 | P3 | Four doc sentences disagreed with the code (24 h for 23 h, way 3 "can only be cancelled", "every reader", ADR-0004 grouping) | Spec 09 §5.3, DEC-337, ADR-0004 and TASK-836 rewritten to the final rule | this commit |
| V5 | - | Owner's observation (production, one order, 2026-12-27): a create answer carried `COD_FEE: 332.99999999999994` | No code change needed: the SDK accepts it, the vault stores only its text and compares exact decimal text; no money column takes it. Three tests with that number; rule and open question in spec 09 §2.1 and §5.4 item 13 | `b8c2d95d` |

Still open, not built: an operator-confirmed release of an INV that stays unknown for good (`TASKS.md`, TASK-836,
owner decision). Not changed in this round: a first create answered by a non-JSON 4xx was still a refusal (a failed
INV, new key at the next issue); named here as a residual risk, and taken up as W2 below.

### 16.2 Second verification (`145bceb3..02f50b96`): CHANGES_REQUIRED, answered

Same reviewer family, read only, 2026-12-27. V2 closed. The owner's rule for the answers: "prefer a fail-safe that
cannot issue twice", applied literally. Each fix has a test that fails without it.

| # | Sev | Finding | Answer | Commit |
|---|---|---|---|---|
| W1 | P1 | The refused resend (way 2 of §16.1) could still free a live order: the docs do not put the key lookup before validation, the search by name can miss the order (more than 500 matches, a changed name, WIB midnight, a late listing), and 10 minutes is no documented bound | Way 2 is removed. A refused resend never returns an INV to draft; the order is searched once more and recorded when listed, else the INV stays `reconciliation_needed`. The settle time and its constant are gone. The search by name throws when pages are left after the fifth, and starts one WIB day before the create | `eb184f06` |
| W2 | P2 | A first create answered by a non-JSON 4xx, a 408, or a 2xx that says success without an order was recorded as refused, so the next issue took a new key | Those answers are unknown outcomes: `reconciliation_needed`, read back and sent again under the one key. Mengantar's own JSON 4xx still fails the INV (the docs: such a rejection releases the key), as does a 2xx that names a closed destination | `8e30e7a6` |
| W3 | P2 | The poll timer pushed a skipped shipment out by a whole interval once the last unknown issue settled, and turned a shipment marked for a read at once into "read now" | The wait for the other shipments is always the oldest read plus their interval, between a minute and the interval; never read counts as due. One test per case | `abcb1760` |
| W4 | P2 | Under the cap of five a tick, older hourly unknown issues were read before a first-hour one | First-hour ones first, then by due time | `fa339e03` |
| W5 | P3 | `/parties` still changed a `failed` INV that keeps an order number; `REFUSED_ORDER_OPEN` said the courier refused an order that was deleted | `setParties` refuses it. The refusal of issue, payment, re-quote and parties carries the deleted-at-Mengantar text when that is the stored reason; the code is unchanged | `4dceec49` |
| W6 | P3 | Docs: the 10-minute bound not named as ours, §5.4 item 3 "nothing depends on it", `/api/v1` state after a deleted order on record, ADR-0004 on the search window and on the create turn during a read-back | Spec 09 §5.3 and §5.4 (items 3 and 12), DEC-337, ADR-0004 and TASK-836 rewritten to the rule above; the 10-minute bound is recorded as removed | this commit |

Consequence, stated for the owner: more INVs can now stay `reconciliation_needed` for good (a create that timed out
and whose resend Mengantar refuses; a first create answered by a gateway page while reads are blocked too, past 23
hours). None of them can be issued twice; none can be cancelled or issued until the operator-confirmed release
exists (`TASKS.md`, TASK-836, not built, owner decision).

### 16.3 Third verification (`02f50b96..fc102962`): CHANGES_REQUIRED, answered

Same reviewer family, read only, 2026-12-27. W1, W3, W4 and W5 closed; W2 and W6 not fully. Each finding was checked
in code before its fix and all three held. Each fix has a test that fails without it.

| # | Sev | Finding | Answer | Commit |
|---|---|---|---|---|
| X1 | P2 | A first create still failed the INV when an order may exist: an empty-body 4xx (the transport reads it as an HTTP error without a body), the JSON of a gateway, a 499, an `IDEMPOTENCY_*` code, and a 2xx `success: false` that carries an order | A first create is a refusal only on a 4xx in Mengantar's own envelope (plain object, `success: false`, not 408 or 499, no `IDEMPOTENCY_*` code), a 2xx `success: false` without an order, or a closed destination. Everything else is `reconciliation_needed` under the same key. A 2xx `success: false` with an order is an unknown outcome, not a recorded issue: the answer contradicts itself, so the read-back decides from what Mengantar lists; either choice keeps the key, and this one never shows a resi Mengantar may have refused | `2e2a70e0` |
| X2 | P2 | An unpaid INV in `reconciliation_needed` or `issuing_in_flight` stayed payable: `Belum Dibayar`, the Beranda count, `Tandai Lunas`, `POST /shipments/:slug/payment` past the quote, and the Paket Massal payment | Not a recorded decision: no spec, DEC or ADR says a sender may pay while the issue is being confirmed, and the rule dates from `7efb45a6`, which named only cancels. The counter flow pays the draft before it issues, so it is unaffected. `payableWhere` and the web rule leave both states out; `markPaid` answers `409 DISPATCH_UNRESOLVED`. A receipt recorded before the issue became unknown stays, with its place in the cash book (tested) | `4768fe9f` |
| X3 | P2 | `reconcileNow` and the alarm's pace picked the journal row by `created_at` without its state: an older attempt settled as failed, stamped later by another Worker, could be replayed and free the INV through way 1 while the order of the open attempt lived | Only the newest row in state `unknown`, by `rowid`. An INV with an order number and no unknown row takes its newest row that is not failed, for the search dates only. Tested with an inverted and an equal stamp | `85ee4875` |
| X4 | P3 | DEC-337 and ADR-0004 left out that a 2xx `success: false` and a closed destination also fail a first create; all documents overstated W2 | DEC-337, ADR-0004 and spec 09 §5.3 state the full first-create rule as it is after X1, the attempt that is read back, and the payment rule; spec 03 §1.1; spec 09 §5.4 item 14; TASK-836 | this commit |

Consequence, stated for the owner: the set of INVs that can stay `reconciliation_needed` for good grows again (a first
create answered with an empty body, the JSON of a gateway, a 499 or an `IDEMPOTENCY_*` code, when no read settles it),
and while an INV is there it now takes no counter payment either. A Paket Massal paid while one of its INVs is
unsettled is marked paid without that INV; once it is issued it is paid on its own page.

### 16.4 Fourth verification (`fc102962..5b042f53`): APPROVE

Same reviewer family, read only, 2026-12-27. X1 to X4 closed; no interleaving found in which one INV ends with two live
orders, or with a live charged order, no record and an INV free to issue again. The reviewer ran no test or build and
could not check Mengantar's live error envelopes (spec 09 §5.4 item 14). Five P3, recorded and not taken, so that the
reviewed head stays the head (`TASKS.md`, TASK-837):

| # | Sev | Finding |
|---|---|---|
| Z1 | P3 | `recordRefused` and `releaseIssueClaims` still pick the journal row by `created_at`: under clock skew the error text lands on an older attempt's row, or the masking count of the wrong WIB day is lowered. Neither frees an INV |
| Z2 | P3 | A second payment request with a new key on an INV that is paid and unsettled answers `DISPATCH_UNRESOLVED` ("pembayaran belum dicatat") where `NOT_UNPAID` is true |
| Z3 | P3 | Paket Massal banner: a batch paid while one INV was unsettled says it is paid in full after that INV is issued; a batch whose non-COD INVs are all unsettled says "semua COD" |
| Z4 | P3 | The equal-timestamp case of the journal test passes without its fix (SQLite breaks the tie by rowid); the skewed case is the guard |
| Z5 | P3 | Defensive gaps of the first-create rule: a 4xx envelope that carries `data` counts as a refusal; the 2xx `success: false` branch does not look for an `IDEMPOTENCY_*` code; an empty `code` hides `errorCode` |

### 16.5 TASK-837 and the owner's release of TASK-836 (`a024f07a..`): built, second-family read open

Owner instruction of 2026-12-27: continue on the recommendations. No migration, no call to a Mengantar host.

**TASK-837, the five P3 of §16.4.**

| # | Answer | Commit |
|---|---|---|
| Z1 | `recordRefused` takes the newest attempt by `rowid` that was not refused before, `releaseIssueClaims` the newest by `rowid`. Test: a refusal read back under an inverted stamp lands on the attempt that made the order and gives back that day's masking slot | `27730d2d` |
| Z2 | `markPaid` answers `DISPATCH_UNRESOLVED` only for an unpaid INV; a paid one answers `NOT_UNPAID` | `b8609642` |
| Z3 | The Paket Massal payment note is one tested function (`payNote`): a paid batch with an INV owed again says so and points to that INV's page; an unpaid batch whose only bills wait for a certain status says that instead of "semua COD" | `b99599f8` |
| Z4 | The test says which case is the guard | `46c93dbc` |
| Z5 | A 4xx envelope that carries `data` is no refusal (first create and resend); a 2xx `success: false` with an `IDEMPOTENCY_*` code is read back; an empty `code` no longer hides `errorCode` (SDK transport) | `5993eb24` |

**The owner's release (DEC-338, spec 09 §5.3).** Built as designed by the coordinator, with these points decided
while building, each stated in DEC-338:

1. **The wait also counts from the last resend of the key**, not only from the create. A resend can create the order
   (the first send never arrived) seconds before the owner presses; a search right after may not list it yet. The
   journal row's `updated_at` is stamped at each resend. Effect: no release in the first hour, while the alarm
   resends every minute; afterwards 15 minutes after the hourly resend or after `Periksa Status ke Mengantar`.
2. **The lock of a released INV is its stored reason.** A released INV has no order number, and the closed `CHECK`
   lists of `dispatch_state`, `payment_sync_state` and the journal leave no other mark without a migration. One
   predicate (`cancelOnly`, `cancelOnlyWhere`) now carries every "cancel only" rule: issue, the claim inside the
   create transaction, payment, `payableWhere`, re-quote, freeze, parties, the Kiriman list. The text must never be
   reworded in place; a `released_at` column is the upgrade.
3. **"The order exists" with a deleted order searches once more** before the INV fails: another live order of the
   INV (a later attempt) is recorded instead.
4. **An order of the INV without a resi yet** is not refused: its number is stored, the INV stays unknown and is read
   by that number from then on.
5. **"There is no order" is refused for an INV that keeps an order number**; that one is settled by the read of its
   number.
6. **Audit and idempotency share one store**: `audit_logs` of the vault, action `shipment.release`. Only an attempt
   that changed something is replayed by its key; a refused attempt changed nothing, is audited, and may be sent
   again. A role refusal at the route (cashier) never reaches the vault and leaves no row; the vault refuses the
   role too and audits that.

Commits: the vault, API and tests; the web-app section with its Playwright test; these documents (see `git log`).
Not proven: Mengantar's read-after-write lag (spec 09 §5.4 item 15) and an order under another receiver name; the
release cannot issue twice, but it can leave such an order unrecorded.

### 16.6 Second-family read of the owner's release (`a024f07a..51c7df2d`): CHANGES_REQUIRED, answered

Full text: `review-r3-mengantar-release.out` (agy cache of the wave). Three P2 and two P3; Z1 to Z5, the text lock
and the duplicate checks passed. Each finding was verified in the code first: all five hold. No migration, no call
to a Mengantar host.

| # | Sev | Finding | Answer | Commit |
|---|---|---|---|---|
| R1 | P2 | `order_exists` acted on an INV that already keeps an order number: a deleted earlier order could replace the number of a live one; the UI offered a dead `no_order` | Both actions answer `RELEASE_HAS_ORDER` before any read; `releaseOpensAt` is `null` for such an INV, so the detail offers neither and `Periksa Status ke Mengantar` stays; the journal row is closed by its key; release.ts no longer uses the fallback of `unknownCreate` | `e4a3677c` |
| R2 | P2 | `order_noted` did not arm `status_poll`; past 23 h the INV was never read again | `setTimer("status_poll", +1 min, "earliest")` in that branch; test with the timer row deleted | `93e495a3` |
| R3 | P2 | Replay before the role check; a replay with another `orderId` answered the first result; one key could commit on two INVs side by side | Role first; `orderId` is part of the replay match; the key is fenced in `host.dispatching` and looked up again inside `transactionSync`, the loser changes nothing and answers `409 IDEMPOTENCY_KEY_REUSED`; the UI takes a new key when the order number changes | `6ef5b416` |
| R4 | P3 | Free text, a phone number and the raw action went into `audit_logs` | `orderId` only for `order_exists`, only in order-number shape, through `redactString`; an unknown action is `invalid` | `f4d8b02a` |
| R5 | P3 | The UI hour was not rounded up and never ticked; no test of the released claims or of the key across INVs; spec 09 §5.3 lacked the two Z5 clauses | `opensClock` rounds up like the vault (unit test); a timer opens the actions when the hour passes (Playwright); tests of the masking slot and API spend for both ends, mutation-checked; the cross-INV key tests are in R3; spec amended | `7a5a0183` |

Notes for the next read:

- **Fence and re-check are tested apart.** The fence: a second call under the same key on another INV, made while
  the first is reading Mengantar, is refused and the first commits (fails with the fence disabled). The re-check: a
  committed row of the key inserted while Mengantar is read makes the release change nothing. Two HTTP requests sent
  together do not interleave in the test runtime, so that case alone proves neither.
- **Replay match on a redacted number.** The audit row stores a phone-shaped order number redacted, and the replay
  compares the redacted forms: two phone-shaped numbers with the same last four digits under one key would replay
  the first answer. A replay never changes anything, so this cannot record or release a second time.
- **After R1 the `order_noted` end closes the release for that INV**: from then on only the read by its number
  settles it. If Mengantar never gives that order a resi, a status or a deletion, the INV stays unknown with its
  number; that is the fail-safe side.

### 16.7 Verification of the release answers (`51c7df2d..bd29817b`): APPROVE

Same reviewer family, read only, 2026-12-27. R1 to R5 closed; no new P1 or P2. The key fence is removed on every path and
no other reader of that set takes it for an INV; after `order_noted` the INV is read each hour for as long as it is open.

- **P3, taken:** the change for the opening hour had also rounded up `fmtWib`, so past events on the INV page showed one
  minute late. `fmtWib` shows the minute of the event again, with a test. Display only; not read again.
- **Left to Mengantar:** if production does not list deleted orders (spec 09 §5.4 item 9), an INV with an order number
  that is gone stays unknown and is read each hour, with no action for the owner.

## 17. Recheck of 2026-12-27, console access, Keuangan sums and sign-in (`d9441541..d1c34e52`): APPROVE

Renumbered at the merge of `main` into `task-1227-recheck-r3` (2026-12-27): on `main` these four sections were §13, §13.1, §13.2 and §13.3; §13 to §16 here are the branch's own.

One read-only round by the second family on 2026-12-27, on the diff of four fixes on R3 paths: a re-added Super Admin
starts a new TOTP enrolment (`ebb0c47e`), the Keuangan summary keeps an unknown sum as `null` (`afcd0903`), a domain
delete or seller-key rotation that throws is audited (`bb410286`), `/masuk` sends a signed-in operator to the
workspace (`52135ba3`). No P1 or P2. All eight claims hold: the old secret, step, backup codes and sessions of a
disabled admin never return; the audit row of the re-add reads the upsert; the last-active and never-self guards are
untouched; no reader of the finance view shows a partial sum; only codes are stored for a failed attempt; no assertion
was removed or loosened beyond the three named ones. Two P3, both taken:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| Y1 | P3 | A password sign-in on the console that passed the "active admin?" check just before a disable wrote its `aal1` session after the disable had ended the others. A re-add within 12 h made that session valid again: TOTP enrolment without entering the password. It could not reach `aal2` with the old factor | Fixed, both parts (`aac0a3b2`): the re-add ends the user's console sessions (last statement of the batch, so the audit row still reads `changes()` of the upsert), and the console sign-in opens a session only while the `super_admins` row is still active, in the same statement that proves the password. The app host is unchanged |
| Y2 | P3 | No test reached the batch of the re-add with two requests at once (the second of two sequential requests stops at the read before it), and none made a seller-key rotation throw anything other than a refusal | Fixed (`2acd295c`): two re-adds held until both passed the read give one `201`, one `409` and one audit row; a call to Mengantar that throws is audited once as `unknown` / `EXCEPTION`, without the error text |

Y1 has two tests that fail on the code before the fix, one per part. The tests of Y2 pass on the reviewed code and
fail under mutation: the `WHERE` of the upsert removed, the audit row not tied to `changes()`, the session statement
placed before the audit row, a thrown error left unaudited.

Not run by the reviewer (read-only): the test suites, typecheck, the browser.

After review, in the verification round (not part of the reviewed diff):

- `dbdca873`: API v1 `/finance/summary` keeps its integer contract. `afcd0903` had declared three fields nullable
  there; without proof that no client reads them, an unknown profit answers 0 on API v1 and MCP, and only the app route
  answers `null`.
- `6e57a1eb`: Beranda reads an unknown profit sum as `Menunggu`, like Keuangan, not `Rp0`.
- `d09143ff`: found by the implementer on `dbdca873`, not by the review. That commit answered 0 for a held amount that
  is only partly known, where API v1 used to answer the sum with an unknown net cost counted as 0 (12,000 and an
  unknown with 500 insurance: 12,500). API v1 answers that sum again; the view carries it under an internal name that
  the app route removes, so Keuangan still shows no amount while a cost is unknown.
- `aac0a3b2`, `2acd295c`: the answers to Y1 and Y2 above. `19f77914`: the password-race test of the console signed in
  with a stubbed admin check and no `super_admins` row, which Y1 no longer lets through; its fixture got the row, its
  assertions are unchanged.

### 17.1 Verification of the answers and of the later commits (`d1c34e52..d1341ffa`): APPROVE

Same reviewer, read only. Y1 and Y2 closed. The commits made after the first round were read too: the API v1 and MCP
answers are what they were before `afcd0903` for an empty period, all unknown, a partly known hold and a fully known
one; `unpaidHoldPartialIdr` leaves through no app route and reaches no Kasir; Beranda and Keuangan share one rule
and one set of rows.

- **Y3 (P3), not taken, recorded as TASK-1227-Y3:** two Super Admins re-add one disabled admin at the same moment;
  the winner's target signs in before enrolling a new TOTP; the loser's batch then answers 409, but its session
  statement still matches (no TOTP secret yet) and ends that fresh sign-in. The cost is one more sign-in; no access,
  no audit row and no factor is wrong. The proposed answer (gate the statement on the audit row of this batch) changes
  the batch that was just approved, so it waits for a change that is reviewed with it.
- Not run by the reviewer: tests, typecheck, build, the browser.


### 17.2 Probe retry and Y3 (`3dfd5217..46f49740`): APPROVE

Same reviewer family, read only, 2026-12-27. Both commits meet their contract: a probe is asked again only for a slow
answer or a run into its time limit, and the session statement of a re-add runs only for the batch that wrote its own
audit row. The two statements a losing batch still runs were read and cannot harm the re-added admin.

- **P3, taken in part:** no test had a wrong answer that is also slow; two such cases were added. Not taken: a test that
  runs `probes.mjs` itself, so the `RETRY` line is covered by one local run against a stub only.
- The scheduled production round uses the same CLI and gets the same single retry; the external prober does not.
- Not run by the reviewer: tests, typecheck, build, the probes, D1.

### 17.3 Idempotent shift open and close (`c6241d6d..0fa04250`, TASK-1227-S2): APPROVE

Same reviewer family, read only, 2026-12-27. No P1 or P2: a replay cannot touch a newer open shift, cannot read the
shift of another cashier, and answers the totals of the first close; nothing deletes tenant audit rows, and backup and
restore copy them.

- **P3, taken:** the close form kept its spent key when another tab had opened the next shift before the page reloaded.
  The form is now bound to its shift, so a new shift starts with a new key. This one line was not read again.
- Not run by the reviewer: tests, typecheck, build, the browser.

## 18. The merges of `main` into this branch (`f41f9366`, `8f79a722`): APPROVE

Same reviewer family, read only, 2026-12-28. Both sides had been read on their own; this read covers the combination.
Every change of `main` and of this branch was found again at `8f79a722`; no contradiction between two kept rules.

- **P3, taken:** the merge had kept a second, identical copy of TASK-829 to TASK-834 in `TASKS.md`; removed.
- **P3, taken:** `STATUS.md` named `next-1226` as the branch that joins `main`; it names this branch now.
- Not run by the reviewer: tests, typecheck, build, the browser.

## 19. The band of a gerai discount at the commit of its save (`158954bd`, second small item of TASK-828): APPROVE

Same reviewer family, read only, 2026-12-28. The `UPDATE` of `updateRule` holds the value to the stored band, and only a
save that wrote has an audit row. No P1 or P2, three P3:

- **Taken:** two saves in one millisecond kept the same `updated_at`, so the second could overwrite the first unseen.
  Every admin write of a rule now moves the version forward, as the verifier already did.
- **Taken:** the test did not refuse a value above the platform band for a courier without a band of its own.
- **Not taken:** a rule deleted during the save answers 409 and not 404. No code deletes a rule.

The two taken points were not read again by the reviewer; the test fails without the first.

## 20. The full review of 2026-12-29 read by the second family (`33a148d4..97424aa0`, TASK-845) and its answers (TASK-846)

First round, 2026-12-30: the diff in 19 parts, read only. Five parts APPROVE (A3, C1, C2, F2, F3), fourteen CHANGES REQUIRED. Every claim was checked against the code by an agent that had not written it:
about 20 held and were fixed, the others described code outside the part that already handled the case.

A second pass of the first family read what TASK-845 had not covered: 73 findings, 69 confirmed (37 P2, 32 P3). Nothing was
found in tenant and role isolation, backup, restore and the scheduled work.

The answers are DEC-354 to DEC-364, made in eleven branches; each diff was read and repaired by an agent that had not written
it, three risky ones (money, order, key) twice; the second reading of the status part stopped on a usage limit.

### 20.1 Verification of the answers (up to `40e369e4`): two APPROVE, six CHANGES REQUIRED, answered

Same second family, 2026-12-30, read only, eight parts. A3 (status rules, claims) and B2 APPROVE; A1, A2, B1 and C1 to C3 CHANGES
REQUIRED, all P2 or P3. Each claim was checked in the code.

- **Fixed:** a key change is refused when the running parcels cannot be read; a booking filed as `ON PROCESS` counts as no
  scan; an appeal date starts from no delivery or return the courier took back; a cleared Kode Pos does not come back and a
  picked district brings its own; the public page shows a repeated step as one line; the lists of Keuangan say when a refresh
  failed; four small display points.
- **Not taken, with reason:** API v1 answers an unknown profit as 0 (published contract); the refusal of an old tab exempts
  cashiers, who get no profit figures; the first order of a gerai is read from the journal, which every order writes and
  nothing deletes; a new key is accepted when Mengantar cannot be reached.
- **Not read by the second family:** these last fixes (`f17704cc`, `37ea2db1`), the colour and motion branch and `36460d20`.
- Not run by the reviewer: tests, typecheck, build, the browser. They were run by the implementer (`BUILD-LOG.md`).

## 21. The merge of this wave with `main` (`dc5e1c22`, parents `c01cf5c2` and `eb3a976a`): APPROVE

Same second family (Gemini 4 Neon High), 2026-12-30, read only, nine parts: issue, checkout and pickup, cancel, Paket Massal,
finance sync, the conflict resolutions of payment and key change, pay and release and counter payment as one money read,
discount rules, status poll. All nine APPROVE; no P1 or P2.

- **P3, taken afterwards (TASK-858, not read again by the reviewer):** `updatePlatformPolicy` read the `from` of its audit row before the batch, so two Super Admins who save
  the platform policy at the same moment can record an outdated `from`. The stored values stay right; only that audit field can be off.
- **Points the reviewer could not see, checked in the code by the implementer:** `getOrder` answers null for a deleted
  order; `dispatchShipment` passes `perMinute`; `armOutbox` arms the alarm; `followClaimTickets` is synchronous.
- Not run by the reviewer: tests, typecheck, build, the browser.
