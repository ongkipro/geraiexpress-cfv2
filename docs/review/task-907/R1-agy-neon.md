### Review of TASK-907 (DEC-412)

---

### Critical Findings

1. **Missing `sameCity` filter in `refreshAreas` stores wrong-city kelurahan under a kecamatan key**
   - **Severity:** Critical
   - **Location:** `apps/worker/src/couriers/areas.ts:119` (also `apps/worker/src/couriers/areas.ts:99`)
   - **Failing scenario:** `refreshAreas` queries `fetchAreas(env, fullName(k))` and filters only with `sameKecamatan(k, a.district)` (unlike the fallback on line 122, which also checks `sameCity(k, a.city)`). When Mengantar's token search for `fullName(k)` returns an identically named kecamatan from a neighboring or Kota/Kabupaten-twin city (e.g., `Bandung` vs `Bandung Barat`, `Tangerang` vs `Tangerang Selatan`, `Kota Bogor` vs `Kab. Bogor`), rows from the wrong city are persisted under `kec = kecKey(k)` with `whole = 1`. Subsequent D1 lookups return wrong-city kelurahan, allowing Paket Massal to auto-select a destination in the wrong city.
   - **Fix:** Require `sameCity(k, a.city)` on `both` in `areas.ts:119` (and `areas.ts:99`): `full.filter((a) => sameKecamatan(k, a.district) && sameCity(k, a.city))`. Also verify `kecKey(k)` cannot collide across Kota/Kabupaten or provinces in `allKecamatan()` (`area-store.ts:19, 71`).

2. **`ALL` (`*`) is marked `whole = 1` even when kecamatan are empty or cut off at 50 rows, causing wrong/incomplete kelurahan and postal-code matches**
   - **Severity:** Critical
   - **Location:** `apps/worker/src/couriers/area-store.ts:43-48, 55-56, 72, 90-91`
   - **Failing scenario:** `save()` inserts an `area_sync` row with `whole = 0` when Mengantar returns `items: []` or `cut: true` (`>= 50` rows), yet leaves any prior/partial rows in `areas`. In `syncAreas()`, `missing` only checks `!known.has(key)` (ignoring `whole`), so once every kecamatan has been *attempted* once, `left === 0` and `('*', now, 1)` is written. Thereafter, when Paket Massal searches a kelurahan or postal code (`listed = []`, e.g., `"Dago"` intending Desa Dago, Parung Panjang, Bogor while Parung Panjang is `whole = 0`), `keys.every(...)` is vacuously `true`, `read.has(ALL)` is `true`, and `named` queries `areas` without checking `area_sync.whole = 1`. D1 returns only `Dago, Coblong, Bandung` with `partial: false` and never falls back to Mengantar, routing the parcel to the wrong city. The same occurs for stale rows kept after a re-sync returns `[]` or partial rows from a `cut: true` kecamatan.
   - **Fix:** Only write `kec = '*', whole = 1` when **zero** kecamatan have `whole = 0` and all `wanted` keys are present (and clear/set `whole = 0` on `*` whenever any `save()` writes `whole = 0` or `allKecamatan()` grows). In `storedAreas()`, when `kecamatanOnly` is `false`, require `named` rows to come only from `whole = 1` kecamatan and refuse to trust `ALL` if any kecamatan is `whole = 0`.

3. **In-place `/lacak` updates via `LOKET_SCRIPT` risk leaking unmasked gerai WhatsApp/shell on masked parcels and breaking Turnstile (`LOKET_SCRIPT` also missing from packet)**
   - **Severity:** Critical
   - **Location:** `apps/worker/src/minisite/index.ts:538-539, 555-556`
   - **Failing scenario:**
     1. A visitor opens `/lacak` with no `q`: `found` is `null`, so `page(trackWa(s, null), ...)` renders the unmasked page shell (real gerai WhatsApp link/contact, no `x-gx-masked: 1`). The visitor then searches a **masked** parcel. The server returns a masked shell (`trackWa(s, found)` with `x-gx-masked: 1`), but an in-place swap of only the tracking result leaves the initial unmasked outer shell (gerai WhatsApp/identity) in the DOM alongside the masked parcel.
     2. On initial `/lacak` (no `q`), there is no `.cf-turnstile` container when `TURNSTILE_SCRIPT` executes; inserting a `trackBody` unlock gate in-place without calling `turnstile.render(...)` leaves the recipient-name gate unrendered/broken.
     3. `LOKET_SCRIPT` is not included in the review packet, so its DOM target, sanitization, `x-gx-masked`, and `404`/`429` handling cannot be verified.
   - **Fix:** Include `LOKET_SCRIPT` in the change/review packet. Ensure `LOKET_SCRIPT` forces a full navigation (`location.assign`) or updates the `trackWa`-controlled shell whenever `x-gx-masked` is present or changes (and when entering/leaving `unlockGate`), and explicitly initializes Turnstile widgets after any in-place DOM insert (or skips in-place swap when Turnstile is present).

---

### High Findings

4. **Prefix-only `word` query + silent `LIMIT 100` drops valid destinations without falling back to Mengantar**
   - **Severity:** High
   - **Location:** `apps/worker/src/couriers/area-store.ts:35-48`, `apps/worker/src/couriers/areas.ts:27, 58, 77-78, 137-138`
   - **Failing scenario:**
     1. **Mid-word kelurahan hidden:** Searching `"Gede"` (for `"Lebak Gede"` or `"Pondok Gede"`), `"Baru"` (`"Pasar Baru"`), or `"Putih"` (`"Cempaka Putih"`) returns `null` only in the 2-kecamatan test (`area-store.test.ts:34`). With all ~7,285 Indonesian kecamatan loaded, `"gede"` matches Kecamatan Gedebage/Gedeg, so `found.length > 0` short-circuits D1 and completely hides `"Lebak Gede"` / `"Pondok Gede"`.
     2. **Silent `LIMIT 100` truncation:** Common prefixes (`"suka"`, `"karang"`, `"mekar"`, `"tanjung"`, 3-digit zip prefixes) have `>100` kelurahan nationwide; `ORDER BY word, city, id LIMIT 100` silently drops alphabetically later cities and returns `partial: false` to Paket Massal.
     3. **`byDistrict` false empty result:** In `searchDistricts`, if D1 returns `>= 50` kelurahan rows for a query whose district name does not match, `byDistrict` (`areas.ts:58`) treats `items.length >= 50` (`!complete(items)`) as truncated and returns `[]`.
   - **Fix:** Fetch `LIMIT ${MAX_WORDS + 1}` and return `null` (fall back) whenever `named.results.length > MAX_WORDS` instead of silently truncating. Index subdistrict/district/city tokens (e.g., FTS5 or a token table) so non-prefix words and `"kelurahan kota"` queries do not get masked by unrelated prefix hits. Pass an explicit `isComplete` flag to `byDistrict` instead of inferring completeness from `items.length < 50`.

5. **Cron permanently stalls on both `old` refreshes and `missing` backfills when failures occur**
   - **Severity:** High
   - **Location:** `apps/worker/src/couriers/area-store.ts:72-86`
   - **Failing scenario:**
     1. **`old` never rotates:** Once `missing.length === 0`, `old` is always sorted oldest-first (`area-store.ts:73`), and `from` only rotates `missing` (`area-store.ts:75-76`). If the 3 oldest kecamatan consistently fail (e.g., upstream 500 or bad row), their `read_at` is never updated, `failed` hits `MAX_FAILED` (3) immediately, and every 5-minute run forever retries those same 3 entries and aborts — stalling all 30-day refreshes and 7-day retries permanently.
     2. **`missing` rotation sticks at `from = 0`:** Because `perRun = 60` is highly composite, whenever `missing.length` divides 60 (60, 30, 20, 15, 12, 10, 6, 5, 4, 3), `(Math.floor(now / 300_000) * 60) % missing.length === 0` on **every** tick. If the first 3 remaining kecamatan fail, the initial backfill stalls forever and `*` is never written.
     3. **Swallowed exceptions (`area-store.ts:84-86`):** `catch { failed++ }` drops error details completely, so `index.ts:170` logs only counts with no cause or `kec`.
   - **Fix:** Track a `next_retry_at` / backoff timestamp (or failure count) per `kec` in `area_sync` so failing kecamatan move behind due items (e.g., 24h backoff), or rotate both `missing` and `old` with a stride coprime to list length (e.g., `tick % len`). Log failure code/message and `kec` (never raw Mengantar URLs or keys).

6. **Cron can starve `dispatchDue` parcel dispatch, hit Worker subrequest/wall-clock limits, and overload Mengantar**
   - **Severity:** High
   - **Location:** `apps/worker/src/index.ts:168-172`, `apps/worker/src/couriers/area-store.ts:9, 13`, `apps/worker/src/couriers/areas.ts:117-123`
   - **Failing scenario:** `refreshAreas` is scheduled first in the same `*/5 * * * *` handler as `dispatchDue(env)`, `runChecks(env)`, and daily R2 backups. At `PER_RUN = 60` with 1–2 Mengantar fetches + 1 D1 batch per kecamatan, `refreshAreas` performs 120–182 subrequests and holds 2 of the Worker isolate's 6 simultaneous outbound connections continuously with no wall-clock deadline and no pacing/429 backoff. If Mengantar is slow (e.g., 5s/call × 2 × 30 iterations per lane = 300s), runs overlap across 5-minute ticks, double upstream load on the shared `MENGANTAR_PUBLIC_READ_KEY`, and compete with or starve `dispatchDue` in the same invocation. Also, because all ~7,285 kecamatan finish in one ~10-hour burst, all ~7,285 expire together 30 days later in another burst.
   - **Fix:** Run `refreshAreas` only after `dispatchDue(env)` resolves (or on a dedicated cron trigger), add a strict wall-clock budget (e.g., 20–25s per tick), stop immediately on HTTP 429/503, and jitter `REFRESH_MS` (e.g., 25–35 days) to smooth ongoing load.

7. **Unsafe DOM import and unvalidated URL handling in `ONGKIR_SCRIPT` in-place results**
   - **Severity:** High
   - **Location:** `apps/worker/src/brand/ongkir.ts:128-144`
   - **Failing scenario:**
     1. `DOMParser` + `d.importNode(node, true)` (`ongkir.ts:132, 135, 138`) imports raw elements from the fetched HTML directly into the live document without verifying same-origin (`url` and `r.url`), `content-type: text/html`, or stripping `<script>`, `<iframe>`, and inline `on*` event handlers. If any field in `#hasil`, `.ck-err`, or `.ck-pick` is ever rendered unescaped, or if a `.ck-pick a` `href` is non-same-origin or `javascript:`, `load()` either imports executable markup or throws at `history.replaceState` and jumps to `.catch(() => location.assign(url))`, triggering XSS or an open redirect.
     2. When the server returns `429` or an error page without `#hasil`/`#ck`, `if (!no || !nf) throw 0` falls into `location.assign(url)`, hitting the failing/rate-limited endpoint a second time.
     3. `was[i].querySelector("input")` (`ongkir.ts:136`) updates only the *first* `<input>` inside each `.fld`; if `.fld` also contains a hidden area-ID input (not visible in the diff), that hidden input stays stale on subsequent submits, and `all("*", no)` (`ongkir.ts:138`) drops direct text nodes under `#hasil`.
   - **Fix:** Validate `new URL(url, location.href).origin === location.origin` and `https?:` protocol before fetching/navigating; verify `r.url` is same-origin and `content-type` is `text/html`; sanitize imported nodes (remove `<script>`, `<iframe>`, `on*` attributes, `javascript:` URLs) or return JSON and build DOM nodes with `textContent`; sync all inputs inside each `.fld` by `name`; avoid blind `location.assign` retries on `429`/`4xx`.

---

### Medium Findings

8. **Race and stale `live` spinner state in Kasir two-step Cek Resi**
   - **Severity:** Medium
   - **Location:** `apps/web-app/src/routes/kasir/cek-resi/page.tsx:58, 70, 74-96`
   - **Failing scenario:**
     1. Operator searches `"INV-AAA"` (1 parcel with AWB): Step 1 resolves and sets `live = true`, starting slow Step 2 (`ask("")`). Operator immediately starts a new search `"INV-BBB"`. `load()` bumps `gen.current` without calling `setLive(false)`. When `"INV-AAA"`'s Step 2 finishes, `mine !== gen.current` skips `setLive(false)`, leaving the spinner active on stale `"INV-AAA"` results while `"INV-BBB"` loads.
     2. `clear()` (ending at line 70) was not updated to call `setLive(false)` (and if it does not increment `gen.current`, an in-flight Step 2 resolves after Clear and resurrects the cleared parcel via `setRes(fresh)`). Neither request uses an `AbortController`.
     3. Step 2's `.catch(() => undefined)` (`page.tsx:88`) silently swallows courier/network errors, leaving the operator thinking the cached timeline is freshly verified.
   - **Fix:** Call `setLive(false)` at the start of `load()` and in `clear()`, increment `gen.current` and abort an `AbortController` in `load()`, `clear()`, and unmount cleanup, and surface a small non-blocking warning when Step 2 fails.

9. **`/lacak` executes rate-limit write and DO tracking lookup in parallel with `shell()` readiness check**
   - **Severity:** Medium
   - **Location:** `apps/worker/src/minisite/index.ts:514-525`
   - **Failing scenario:** For an unready, unpublished, or suspended gerai (`shell()` returns `null` → should return `preparing(env, c)`), `GET /lacak?q=INV123` still writes a D1 rate-limit hit (`hit()`) and calls `vaultFor(env, c.tenantId).minisiteTrack(...)` before `if (!s)` discards `t`. Moreover, if `hit()` or `minisiteTrack()` throws on an unready tenant, `Promise.all` returns HTTP 500 instead of `preparing(env, c)`.
   - **Fix:** Gate `minisiteTrack` on `shell()` succeeding (or combine shell + track in one DO call only after tenant readiness is verified, and handle `search()` failures safely when `!s`).

10. **Full-table scan of `area_sync` every 5 minutes forever and unguarded `IN (...)` parameter count**
    - **Severity:** Medium
    - **Location:** `apps/worker/src/couriers/area-store.ts:39-44, 70`, `packages/db/migrations/control/0037_areas.sql:18-22`
    - **Failing scenario:** `syncAreas` runs `SELECT kec, read_at, whole FROM area_sync` every 5 minutes (~7,285 rows × 288 ticks/day ≈ 2.1M D1 row reads/day even during 29 idle days). Separately, `storedAreas` binds `keys.length + 1` parameters into `IN (...)` without guarding against D1's 100-parameter-per-statement limit if a caller ever passes `>= 100` kecamatan.
    - **Fix:** Add an indexed `next_due_at` column on `area_sync` so idle ticks query only due rows (`LIMIT`), and cap/slice `keys` in `storedAreas` to `<= 90`.

---

### Low Findings

11. **Unescaped interpolation and `$` replacement hazards in `<noscript>` injection**
    - **Severity:** Low
    - **Location:** `apps/worker/src/assets/spa.ts:62-63`
    - **Failing scenario:** `page.title`, `page.description`, and `origin` are interpolated raw into HTML, and `html.replace('<div id="root"></div>', ...)` interprets `$&`/`$'` patterns if future metadata text contains `$`.
    - **Fix:** HTML-escape interpolated strings and use a replacer callback `() => '<div id="root"></div>' + text`.

REQUEST_CHANGES
