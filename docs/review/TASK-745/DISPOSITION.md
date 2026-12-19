# TASK-745 review disposition

Reviewer: agy, Gemini 4 Neon XHigh, read-only (`--mode plan`), one round over `git diff main..task-745` at `f127993`.
Tree hash before and after the run was identical. Verdict: REQUEST_CHANGES (1 × P1, 2 × P2, 3 × P3).

| # | Sev | Finding | Disposition |
|---|---|---|---|
| 1 | P1 | `mark` older than Mengantar's 6-month `updatedFrom` range strands the sync (400 INVALID_PARAMETER forever) | **Fixed.** Verified in `get-tickets.md` (range at most 6 months). A new walk clamps `from` to `now − 175 days` (`TICKET_MAX_WINDOW_MS`); a paused cursor keeps its own filters and a refused cursor is cleared, so the next walk heals. The mock refuses ranges over 6 months like Mengantar. Test: `sync.test.ts` "a mark older than Mengantar's 6-month range is clamped…". |
| 2 | P2 | `isPastDeadline` from a live detail read is dropped when the list walk mirrored the ticket first (same `updatedAt`) | **Fixed.** `upsertTicket` writes `is_past_deadline` on an unchanged `updatedAt` when the value differs. The mock list no longer carries `isPastDeadline` (detail/create only, as documented). Test: "a late claim mirrored from the list gets isPastDeadline from the live detail read". |
| 3 | P2 | `ticketSync` stamps the 5-minute gate when no key is stored | **Fixed.** No stored key → `key_missing` without stamping `last_sync_at`. Test: the key_missing case asserts `last_sync_at` stays null. |
| 4 | P3 | Reply read-back can match an earlier identical message within 10 minutes | **Fixed.** Only a SELLER message created within 60 s of the request with the same attachment count counts as landed. |
| 5 | P3 | `seen_at` behind `last_reply_at` under upstream clock skew | **Fixed.** `seen_at = MAX(now, last_reply_at)`. |
| 6 | P3 | Attachment links not restricted to `https://`, duplicate keys; `waitText` showed a date near WIB midnight | **Fixed.** Chips keep `https://` URLs only, keyed by index; `waitText` formats with `messageTime(retryAt, retryAt)` (clock time). |

Checks after the fixes: `pnpm typecheck`, `pnpm lint` 0; Workers `test/tickets` + `test/migrations` 36/36; web `routes/tiket` 15/15.
