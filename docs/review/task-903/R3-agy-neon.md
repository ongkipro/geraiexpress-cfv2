# TASK-903, round 3: agy (Gemini Neon High), 2027-01-01

**Verdict: APPROVE**

### Findings (by severity)

None. All three Round 2 findings are completely and accurately resolved without introducing new user-facing defects:

1. **Round 2 #1 (`apps/web-app/src/lib/api.ts:21-46`, `apps/web-app/src/lib/api-session.test.ts:12-36`)**: Replacing `performance.now()` with monotonic request ordering (`order`, `okAt`, `endedAt`) eliminates the same-millisecond coarsened-clock failure (removing the `5 ms` sleeps in `api-session.test.ts`) and ignores stale pre-login `401 UNAUTHENTICATED` responses (`started > okAt`), while still preventing earlier in-flight `200` responses from clearing a newer `401` (`endedAt = ++order`).
2. **Round 2 #2 (`apps/web-app/src/routes/kasir/display-dialog.tsx:36-37, 106-113, 126-130`)**: Gating `back()` on `e.persisted && shown.current.kind === "checkout"` stops bfcache restores from republishing expired `"paid"` or `"idle"` states, and tracking publication with `live.current` (set only when the 250 ms timer publishes a `"checkout"` and cleared in `leave()`) prevents duplicate `"idle"` sends on quick bfcache back-and-leave while still clearing a published checkout if the user leaves during the 250 ms debounce after transitioning away from `"checkout"`.
3. **Round 2 #3 (`apps/web-app/src/routes/kasir/display-dialog.tsx:35, 80, 109`, `apps/web-app/src/routes/kasir/display-sync.ts:44`)**: Recording `sentSeq.current = seq` synchronously at the start of `send()` and computing `Math.max(Date.now(), serverSeq.current + 1, sentSeq.current + 1)` in `leave()` guarantees `leave()` strictly outranks any in-flight checkout (including retries when the server clock is ahead) without pushing `seq` `+1 ms` into the future past `Date.now()`.
4. **Closed Round 2 open points (`state.kembali` and `/totp`)**: The provided grep listing shows all `/totp` navigations (`apps/web-owner/src/lib/step-up.ts:45`, `apps/web-owner/src/routes/masuk/page.tsx:47`) pass `kembali` via router `state` rather than the URL query string, `apps/web-owner/src/routes/totp/page.tsx:40` forwards `target` rather than `/totp` to `/masuk`, and `apps/web-app/src/lib/return-path.test.ts:27` covers rejecting `/totp?...` as a return path.

---

### What I Could Not Verify

- **Test & build execution**: No tools were run in this read-only review, so `api-session.test.ts`, `display-sync` tests, typechecking, and builds were not executed.
- **`apps/web-owner` `sessionEnded` parity**: The grep output references `ended` in `apps/web-owner/src/components/page.tsx:110`, but `apps/web-owner`'s API client was not included in the packet; I could not verify whether `web-owner` shares `apps/web-app/src/lib/api.ts`, uses a separate `api.ts` that also needs the monotonic-counter fix, or derives `ended` directly from the caught error.
- **Unshown `state.kembali` call sites & sanitization**: Only single-line grep matches were included for `apps/web-owner/src/lib/step-up.ts:45`, `apps/web-owner/src/components/page.tsx:110`, `apps/web-owner/src/routes/masuk/page.tsx:47`, `apps/web-owner/src/routes/totp/page.tsx:40`, `apps/web-app/src/components/admin/page.tsx:280`, and `apps/web-app/src/routes/masuk/kode/page.tsx:149`, so I could not inspect how `kembali`/`back`/`target` are constructed and validated in those files, nor whether `apps/web-app/src/routes/masuk/page.tsx` forwards `state.kembali` when switching to `/masuk/kode`.
- **Remaining `display-dialog.tsx` (lines 146+) and backend `/customer-display/state`**: I could not inspect `CustomerDisplayButton` unpair/re-pair handlers below line 145 or the server-side `seq` comparison and `{ stale: true, seq }` contract.
