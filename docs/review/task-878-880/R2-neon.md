# TASK-878, TASK-880: review round 2 by Gemini 4 Neon High (2027-01-01)

Fixes of round 1 only.

## Code

No P0/P1 defects or regressions found in the packet. All scoped fixes (stale-quote tracking across in-flight requests, `AbortController` on tracking lookup, combobox/listbox ARIA + `Tab` cleanup, clipboard fallback honesty, multi-word district matching, shared `placeName`/`areaName`, `noindex` on closed booking, `503 no-store` on failed sitemap reads, and settings preview targets/roles) are sound.

Minor findings and external checks:

1. **P3 — Unconsumed `ASSETS` response body on `HEAD`** (`apps/worker/src/minisite/index.ts:660-665`)
   - **Code:** `const res = await env.ASSETS.fetch(new Request(new URL(\`/app/og-gerai/${key}.jpg\`, url.origin)))` followed by `return new Response(method === "HEAD" ? null : res.body, ...)`
   - **Scenario:** A `HEAD /bagikan/<color>.jpg` request fetches the full JPEG via `GET` and drops `res.body` without cancelling it, leaving an unread body stream open until GC (which can trigger resource-leak warnings/failures in `workerd`/Miniflare).
   - **Smallest fix:** Call `await res.body?.cancel()` when `method === "HEAD"` (or pass `{ method }` to `new Request(...)` if `env.ASSETS` handles `HEAD` with `200`).

2. **P3 — Stray commas in `bare` demote exact district matches** (`apps/worker/src/couriers/areas.ts:35-46`)
   - **Code:** `const bare = kw.replace(/\b(kota|kab|kabupaten|kec|kecamatan)\b\.?/g, " ").replace(/\s+/g, " ").trim() || kw`
   - **Scenario:** Searching `"kota, bandung"` or `"coblong, "` leaves a leading/trailing comma in `bare` (`", bandung"` / `"coblong,"`), so `starts` (`x.startsWith(bare)`) and `d.includes(bare)` fail and exact district hits tie at `rank = 1` with city/province hits. Also, `"kota,"` yields `bare = ","` and `words = []`, making `words.every(...)` vacuously `true` (`rank = 1` for every row).
   - **Smallest fix:** Normalise commas to spaces before stripping prefixes (e.g., `kw.replace(/,/g, " ")`) and guard `words.length > 0 && words.every(...)`.

3. **P3 (pre-existing, incomplete scope) — In-flight unlock `POST` in `bUl` is not cancelled on a new tracking lookup** (`apps/web-app/public/situs/loket.js:219-235`, `246-258`)
   - **Scenario:** User searches waybill A, submits `#rincian` (`ufA`), and before that slow `POST` finishes, searches waybill B (which replaces `rb` with waybill B's `#hasil` and `ufB`). When `ufA`'s `POST` resolves, it has no `AbortSignal` or `uf.isConnected` check: `msk(...)` can navigate the page to waybill A, `say(...)` can announce waybill A's result/error over waybill B, and `bUl(bx, lk)` re-binds `rb` (now containing `ufB`) with waybill A's `lk`.
   - **Smallest fix:** Guard after `await post(...)` with `if (!uf.isConnected) return` (or share/abort an `AbortController` from the tracking submit handler).

4. **NEEDS-CHECK — Callers and markup outside the packet**
   - `apps/worker/src/couriers/areas.ts:1-26`: `placeName` is no longer exported from `areas.ts`; confirm no other module or test outside this packet still imports `placeName` from `apps/worker/src/couriers/areas.ts`.
   - `apps/web-app/src/routes/pengaturan/mini-site/preview.tsx:206-225`: The switcher moved from `role="tablist"`/`role="tab"` to `role="group"`/`aria-pressed`; confirm the rendered preview pane below line 225 does not retain an orphaned `role="tabpanel"`.

VERDICT: APPROVE

## Renderer and tests

### Confirmed Findings

1. **P2 — Vacuous "late answer after Escape" test** (`e2e/situs.spec.ts:627-630`)
   - **Code:**
     ```ts
     await dest.fill("coblong")
     await dest.press("Escape")
     await page.waitForResponse((r) => r.url().includes("/area?q=coblong"), { timeout: 1000 }).catch(() => null)
     await expect(list).toBeHidden()
     ```
   - **Failing scenario:** Because no route holds `/area?q=coblong` across `Escape` and `.catch(() => null)` swallows timeouts, the test silently passes without ever exercising a late response when: (a) `Escape` cancels a debounce timer before the request fires, (b) the response already arrived before `waitForResponse` attached, or (c) the URL filter does not match. Even if a late response does arrive, `expect(list).toBeHidden()` can evaluate on the HTTP response event before the client parses JSON and re-opens `list`, missing a real regression.
   - **Smallest fix:** Gate the area request with `page.route` and a deferred promise (mirroring lines 602–614), wait until the request is actually intercepted, press `Escape`, release the route and await the response without `.catch(() => null)`, wait for the client render tick (or assert after a short settle), verify `list` stays hidden, then `unroute`.

2. **P2 — Order-dependent assertion does not prove `"kota baru"` beats `"baru"`** (`apps/worker/test/couriers/couriers.test.ts:120`)
   - **Code:**
     ```ts
     expect(byDistrict([a("1", "X", "KOTA BARU", "JAMBI", "JAMBI"), a("2", "X", "BARU", "JAMBI", "JAMBI")], "kota baru")[0]!.id).toBe("1")
     ```
   - **Failing scenario:** `"KOTA BARU"` (`"1"`) is already first in the input array, and only `[0]!.id` is checked. If `byDistrict` naively strips `"kota"` so `"kota baru"` matches `"BARU"` equally well and preserves input order (`["1", "2"]`), this test still passes — yet when Mengantar returns `"BARU"` before `"KOTA BARU"`, users searching `"kota baru"` get `"Baru"` ranked first.
   - **Smallest fix:** Put `a("2", "X", "BARU", "JAMBI", "JAMBI")` before `a("1", "X", "KOTA BARU", "JAMBI", "JAMBI")` in the input array (and assert the expected order or exact IDs).

---

### NEEDS-CHECK Findings (depend on code outside this packet)

3. **P1 (NEEDS-CHECK) — Unchecked non-null assertion `TABS.find(...)![2]` in JSON-LD** (`apps/worker/src/minisite/html.ts:299`)
   - **Code:**
     ```ts
     itemListElement: [["Beranda", `${origin}/`], [TABS.find(([id]) => id === s.tab)![2], s.canonical]]
     ```
   - **Failing scenario:** `TABS`, `Shell["tab"]`, and the guard around `BreadcrumbList` are not in this packet. If any rendered page reaches `BreadcrumbList` with an `s.tab` not present in `TABS` (e.g., a sub-route, error page, or omitted/unlisted tab), `TABS.find(...)` returns `undefined` and `![2]` throws `TypeError`, causing an HTTP 500 during SSR.
   - **Smallest fix:** Verify `Shell["tab"]` and the enclosing guard make a miss impossible, or look up safely (`const tab = TABS.find(([id]) => id === s.tab)`) and omit/fallback cleanly when `tab` is undefined.

4. **P2 (NEEDS-CHECK) — Stripping `.hdr-dir` styling while retaining `.hdr-dir` selectors** (`apps/worker/src/minisite/html.ts:80`)
   - **Code:**
     ```diff
     -.hdr-dir{display:none!important;align-items:center;padding:0 4px;color:var(--ac);font-size:14px;font-weight:500;white-space:nowrap}.hdr-dir:hover{text-decoration:underline}
     +.hdr-dir{display:none!important}
     ```
   - **Failing scenario:** The desktop `@media(min-width:960px)` section of `CSS` is elided, while `.hdr-dir` remains in base `text-decoration:none` / `min-height:44px` rules and `.from-line a` is still hidden at `>=960px` (`html.ts:82`). If `@media(min-width:960px)` re-displays `.hdr-dir` without re-declaring those properties, the desktop header directions link loses vertical centering, padding, `14px`/500 typography, `white-space:nowrap`, and hover underline. (Harmless if `.hdr-dir` is never shown at any breakpoint.)
   - **Smallest fix:** Check `@media(min-width:960px)` for `.hdr-dir`; restore the removed declarations if `.hdr-dir` is still displayed on desktop.

5. **P2 (NEEDS-CHECK) — In-flight stale-quote E2E assertions may race ahead of response #3** (`e2e/situs.spec.ts:609-613`)
   - **Code:**
     ```ts
     free()
     await expect.poll(() => quotePosts).toBe(3)
     await expect(page.locator("#panel-ongkir .loket-res h2")).toBeVisible()
     await expect(page.locator("#panel-ongkir").getByRole("button", { name: "Hitung Ulang" })).toBeVisible()
     await expect(page.locator("#panel-ongkir .stale-note")).toBeVisible()
     ```
   - **Failing scenario:** `.loket-res h2` is already visible from quote #2 and `.stale-note` is already visible after `qw1.click()`. Neither `quotePosts` nor the client `qw1` handler is in this packet; if `quotePosts` increments on request (not response) and `qw1.click()` already switches the button from `"Menghitung…"` to `"Hitung Ulang"`, all four assertions can pass before response #3 is received and processed — failing to catch a regression where response #3 clears `.stale-note`.
   - **Smallest fix:** Register `const quoteRes = page.waitForResponse((r) => r.url() === `${site}/ongkir` && r.request().method() === "POST")` before clicking `"Hitung Ongkir"`, then `free(); await quoteRes` before asserting the post-response UI state.

6. **P3 (NEEDS-CHECK) — Global `body { overflow-wrap: anywhere }` shrinks `min-content` of compact flex controls** (`apps/worker/src/minisite/html.ts:80,85`)
   - **Code:**
     ```css
     body{...;overflow-x:clip;overflow-wrap:anywhere}
     .grid2.pair{grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:12px}
     .seg.unit{flex-wrap:nowrap;...}
     .seg.unit label{flex:1;...;padding:0 12px;...}
     ```
   - **Failing scenario:** Unlike `overflow-wrap: break-word`, `overflow-wrap: anywhere` reduces `min-content` widths to a single character on inherited descendants without `white-space: nowrap`. On a 360 px phone inside `.wrap` + `.card`, `.grid2.pair`'s `2fr` track leaves ~29 px content width per `.seg.unit label`; unless the elided tail of `FORM_CSS` sets `white-space: nowrap` on `.seg.unit label` (or the labels are 1–2 chars), labels like `"gram"` (and similarly any unguarded flex/grid prices or badges) can split mid-word (`gra` / `m`).
   - **Smallest fix:** Verify `white-space: nowrap` is set on `.seg.unit label`, buttons, badges, and `.num` cells, or scope `overflow-wrap: anywhere` to prose/text containers instead of `body`.

VERDICT: CHANGES REQUIRED
