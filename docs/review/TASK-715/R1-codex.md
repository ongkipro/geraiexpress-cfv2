# TASK-715 Mengantar docs refresh — Independent Review R1 (`cx` codex, `ai-ask codex`)

- **Reviewer:** codex via `ai-ask codex`, read-only. The codex shell sandbox fails on this device (`bwrap: loopback`),
  so the diff `90e9a89..task-715` was attached in two parts (≤ 52 KB each); findings needing unseen code are listed as
  "Needs context" by the reviewer.
- **Date:** 2026-12-03 · **Base:** `90e9a89` · **Branch:** `task-715`
- **Verdict:** CHANGES REQUIRED (both parts) — disposition in `DISPOSITION.md`.

## Part 1 (product code, docs)

**CHANGES REQUIRED**

1. **P2 — `apps/worker/src/do/gerai-vault/credentials/rotation.ts:175`** — A key read-back that throws anything other than `NOT_PARTNER_SELLER` exits before `seller_key_rejected.<tenant>` is sent. For example, if Partner client initialization throws after the throttle admits the attempt, the finance consumer swallows the exception and subsequent attempts can be throttled for six hours. Send a sanitized tenant alert for unexpected failures too, and record a safe failure code without including the exception message, URL, or key.

2. **P2 — `apps/worker/src/do/gerai-vault/index.ts:1700`** — The stale-key trigger matches every Public API 403 except `IP_NOT_ALLOWED`, although the documented signal is the uncoded `403 "Not allowed"` response. A different coded permission refusal can spend the tenant’s six-hour slot, causing a later genuine stale-key rejection to skip healing. Match the documented rejection explicitly and test both that response and an unrelated 403.

3. **P3 — `apps/worker/test/admin/mengantar-config.test.ts:35`** — The stale D1 origin assertion runs in mock mode, where the old loader already ignored the D1 override. Restoring the production fallback to `row.public_origin` would leave this assertion green. Exercise the loader with a non-mock deploy origin and a different stored D1 origin, then assert that it returns the deploy value.

4. **P3 — `apps/worker/src/mengantar/mock.ts:353`** — The courier-canceled fixture marks the order refunded but leaves it in `mockCreated`. It therefore does not model the documented transition from “already canceled by the courier” to “deleted by the seller.” That distinction matters when DELETE succeeds but the response is lost and the app must reconcile by reading back. Model the post-delete lookup result and verify that a retry does not credit the balance again.

5. **P3 — `OBSERVABILITY.md:47`** — The runbook says `partner_api_deactivated` is outside the drill list, but `apps/worker/src/ops/alert-drill.ts:15` adds it. Update the runbook to match the drill registry.

6. **P3 — `TASKS.md:75`** — The allowed paths omit the `/daftar` and Super Admin gerai detail files even though the task explicitly calls for changes to both. They also omit the alert drill file changed in this part. Update the task boundary to cover those files explicitly.

**Needs context**

- **Seller-key healing:** The `hit` implementation, finance queue producer and binding, and full `syncSellerKey` flow are needed to verify atomic throttling, tenant and seller binding, and that provider error handling never persists or emits a URL containing the key.
- **Cancellation and refunds:** The DELETE, idempotency, and read-back code is outside the hunk. Check what distinguishes an order already canceled by the courier from a completed seller deletion, especially after a timeout or a duplicate request.
- **Finance and status mapping:** The invoice normalization and projection paths are needed to verify stripping at the actual `paymentSettings` field location, cashier projection, and preservation of integer money and `NULL` versus `0`. The status mapper and tests are needed to verify the unknown-category default and both `CANCELED` and `CANCELLED`.
- **Partner redirects and test evidence:** The transport wiring is needed to verify that `partnerObserved` sees the raw 3xx before any redirect is followed. The behavioral tests and spec hunks cited in the build log are outside this excerpt.

## Part 2 (tests, specs, status mapping)

**CHANGES REQUIRED** — The cancellation test verifies one refund on the first request, but it does not verify the advertised no-double-refund guarantee. The finance tests also fall short of proving the six-hour Partner call limit and the cron alert path.

1. **P2 — `apps/worker/test/dispatch/dispatch.test.ts:178`** — The test calls `/cancel` once. If the first DELETE refunds the order but the caller loses the response and retries, a second DELETE could reach Mengantar without failing this test. Repeat the same cancellation and assert both that the provider received exactly one DELETE and that the balance stayed at `afterIssue + order.cost`. Checking the balance alone could let an idempotent mock hide a duplicate dispatch.

2. **P2 — `apps/worker/test/key-rotation/rotation.test.ts:250`** — The rate-limit test checks that the stored key did not change and that a later direct heal call returns `"skipped"`. A second cron run could still call Partner, fail before storing the key, and pass both assertions. Count Partner key read-backs across the two queue runs and assert exactly one. Add a run for a second tenant inside the same window to prove the limit is tenant-scoped.

3. **P2 — `apps/worker/test/key-rotation/rotation.test.ts:263`** — The unchanged-key alert test invokes `financeSync` and `healRejectedKey` separately. It can pass even if the queue consumer acknowledges an invalid-key response without running the heal for that tenant. Drive this case through `consumeFinanceBatch` and assert the acknowledgement and the tenant-specific alert. Drive the IP-refusal case through the same entry point and assert zero Partner read-backs.

4. **P3 — `apps/worker/test/key-rotation/rotation.test.ts:272`** — The redirect test checks the returned error and the alert counter, but it does not observe outbound requests. It would miss a transport that follows the redirect and still reports the original `301`. Exercise the transport with a redirect carrying a `Location` and assert that no request reaches that destination.

**Needs context**

- The finance consumer, credential rotation implementation, and alert delivery code are needed to verify tenant binding, atomic rate limiting, terminal-refusal and BYOK handling, and seller-key redaction.
- The cancellation handler, status ingestion, and provider mock are needed to verify replay and unknown-outcome behavior. The new cancellation test writes `provider_status` directly, so it does not prove that an incoming `CANCELED` or `CANCELLED` event reaches that state.
- The invoice query behind `s.mirror`, the persistence path, and the cashier DTO are needed to establish whether the test inspects persisted `raw_json` and whether the cashier response strips restricted fields. The attached assertion only establishes what it checks on `s.mirror`.
- The full status mapper and its callers are needed to verify both cancellation spellings and the downstream handling of an unknown category. The factory and Super Admin save handler are needed to verify the documented read-only Public API origin. The attached docs and Wrangler comment do not establish those runtime behaviors.
