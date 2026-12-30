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


## 13. Recheck of 2026-12-27, console access, Keuangan sums and sign-in (`d9441541..d1c34e52`): APPROVE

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

### 13.1 Verification of the answers and of the later commits (`d1c34e52..d1341ffa`): APPROVE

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


### 13.2 Probe retry and Y3 (`3dfd5217..46f49740`): APPROVE

Same reviewer family, read only, 2026-12-27. Both commits meet their contract: a probe is asked again only for a slow
answer or a run into its time limit, and the session statement of a re-add runs only for the batch that wrote its own
audit row. The two statements a losing batch still runs were read and cannot harm the re-added admin.

- **P3, taken in part:** no test had a wrong answer that is also slow; two such cases were added. Not taken: a test that
  runs `probes.mjs` itself, so the `RETRY` line is covered by one local run against a stub only.
- The scheduled production round uses the same CLI and gets the same single retry; the external prober does not.
- Not run by the reviewer: tests, typecheck, build, the probes, D1.

### 13.3 Idempotent shift open and close (`c6241d6d..0fa04250`, TASK-1227-S2): APPROVE

Same reviewer family, read only, 2026-12-27. No P1 or P2: a replay cannot touch a newer open shift, cannot read the
shift of another cashier, and answers the totals of the first close; nothing deletes tenant audit rows, and backup and
restore copy them.

- **P3, taken:** the close form kept its spent key when another tab had opened the next shift before the page reloaded.
  The form is now bound to its shift, so a new shift starts with a new key. This one line was not read again.
- Not run by the reviewer: tests, typecheck, build, the browser.


## 17. The full review of 2026-12-29 read by the second family (`33a148d4..97424aa0`, TASK-845) and its answers (TASK-846)

First round, 2026-12-30: the diff in 19 parts, read only. Five parts APPROVE (A3, C1, C2, F2, F3), fourteen CHANGES REQUIRED. Every claim was checked against the code by an agent that had not written it:
about 20 held and were fixed, the others described code outside the part that already handled the case.

A second pass of the first family read what TASK-845 had not covered: 73 findings, 69 confirmed (37 P2, 32 P3). Nothing was
found in tenant and role isolation, backup, restore and the scheduled work.

The answers are DEC-354 to DEC-364, made in eleven branches; each diff was read and repaired by an agent that had not written
it, three risky ones (money, order, key) twice; the second reading of the status part stopped on a usage limit.

### 17.1 Verification of the answers (up to `40e369e4`): two APPROVE, six CHANGES REQUIRED, answered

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
