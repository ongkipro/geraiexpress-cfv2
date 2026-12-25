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

## 12. After the staging release (`9aa9bc14`..`e398dc25` and `6d648f4f`, TASK-825 to TASK-827)

Reviewer: another model family than the implementer. No finding in the vault split (TASK-827) or the console pages (TASK-825).
CHANGES_REQUIRED for the test tools:

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P2 | The route fixture counted as red also when the scan no longer caught the injected route | Fixed: it matches the injected route by name; with the rule switched off the fixture run fails |
| 2 | P3 | The unit fixture could count as red without its assertion running | Fixed: it matches the failed assertion |
| 3 | P3 | One flush in the contacts test could join a running one and miss a newer row | Fixed: it asks until no due row waits |

The three fixes were not reviewed again.
