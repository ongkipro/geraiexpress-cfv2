# TASK-878, TASK-880: review round 1 by Gemini 4 Neon High (2027-01-01)

Range `a95e3996..976266da`, read-only, packets only.

## Server, data and API switch

### Findings

#### 1. [P2] `areaName()` corrupts real Indonesian place names and diverges from `placeName()`
- **Location:** `packages/domain/src/geo.ts:105-108` (used by `apps/worker/src/do/gerai-vault/minisite/index.ts:28,57` and `packages/domain/src/situs/index.ts:113`)
- **Code:**
  ```ts
  if (!label || /[a-z]/.test(label)) return label
  return label.replace(/[A-Z]+/g, (w, at: number) => (/^(DKI|DI|D|I|II|III|IV|V|VI|VII|VIII|IX|X)$/.test(w) && !(w === "DI" && at > 0 && label[at - 2] !== ",") ? w : w[0] + w.slice(1).toLowerCase()))
  ```
- **Failing scenario:** `apps/worker/test/couriers/couriers.test.ts:115` documents real Mengantar area strings (`XIII KOTO KAMPAR`, `PALENGA'AN`, `SEI/SUNGAI BEDUK`, `BOGOR BARAT - KOTA`, `BERAMPU (BRAMPU)`, `NUSA TENGGARA TIMUR (NTT)`). Passing those through `areaName()` produces:
  - `"XIII KOTO KAMPAR, KAMPAR, RIAU"` → `"Xiii Koto Kampar, Kampar, Riau"` (only `I`–`X` are preserved; `XI`–`XIII`+ are lowercased).
  - `"PALENGA'AN, PAMEKASAN, JAWA TIMUR"` → `"Palenga'An, Pamekasan, Jawa Timur"` (`[A-Z]+` splits on `'` and capitalizes `An`).
  - `"BOGOR BARAT - KOTA, BOGOR, JAWA BARAT"` / `"SEI/SUNGAI BEDUK, ..."` / `"BERAMPU (BRAMPU), ..."` keep raw Mengantar suffixes, prefixes, and parentheticals on the gerai's public profile, public MCP response, and SEO `<title>`/`<meta description>` while Cek Ongkir renders the tidied names.
  - `"DEPOK,SLEMAN,DI YOGYAKARTA"` (missing space after comma) fails `label[at - 2] !== ","` and renders `"Di Yogyakarta"`.
- **Smallest fix:** Move `placeName()` (and the `Nanggroe Aceh` → `Aceh` rule) into `packages/domain/src/geo.ts` and implement `areaName()` by splitting on `,`, formatting each all-caps segment via `placeName()`, and rejoining with `", "`.

#### 2. [P1 / NEEDS-CHECK] `district()` drops the kecamatan if `subdistrict_name` is 3-part `kecamatan, kota, provinsi`
- **Location:** `packages/domain/src/geo.ts:104,110-114` and `packages/domain/src/situs/index.ts:113`
- **Code:**
  ```ts
  /** Area names arrive in capitals (`WARU, SIDOARJO, JAWA TIMUR`); ... */
  ...
  /** `Dago, Coblong, Kota Bandung` → `Coblong, Kota Bandung` (kecamatan + kota). */
  export function district(area: string | null): string | null {
    const parts = (area ?? "").split(",").map((x) => x.trim()).filter(Boolean)
    return (parts.length >= 3 ? parts.slice(1, 3) : parts.slice(-2)).join(", ") || null
  }
  ```
- **Failing scenario:** The file contradicts itself between lines 104 and 110. If `tenant_outlets.subdistrict_name` ever stores 3-part `KECAMATAN, KOTA, PROVINSI` (like line 104's example `"WARU, SIDOARJO, JAWA TIMUR"`), `parts.length === 3` triggers `parts.slice(1, 3)` and returns `"Sidoarjo, Jawa Timur"`, dropping the kecamatan `Waru` and causing `situsSeo()` to emit `"Jasa Kirim Paket di Sidoarjo, Jawa Timur"` / `"dari Sidoarjo"` instead of `"Waru, Sidoarjo"`.
- **NEEDS-CHECK:** Writers of `tenant_outlets.subdistrict_name` are not in this packet. If `subdistrict_name` is strictly always `kelurahan, kecamatan, kota[, provinsi]`, only the comment on line 104 is wrong; if 3-part `kecamatan, kota, provinsi` can exist, this is a **P1** SEO defect.
- **Smallest fix:** Verify the canonical format stored in `tenant_outlets.subdistrict_name`; if 3-part district-level strings can occur, only strip index 0 when `parts.length >= 4` (or read structured `district`/`city` columns instead of positional comma slicing).

#### 3. [P2] `byDistrict()` drops all results at the 50-row cap for multi-word `kota <city>` or `<kecamatan> <kota>` queries, and ranks/dedupes on untidied strings
- **Location:** `apps/worker/src/couriers/areas.ts:37-51`
- **Code:**
  ```ts
  const d = a.district.toLowerCase()
  const key = [a.district, a.city, a.province].join("|")
  if (!seen.has(key)) seen.set(key, { id: a.id, label, rank: d.startsWith(kw) ? 3 : d.includes(kw) ? 2 : a.city?.toLowerCase().includes(kw) ? 1 : 0 })
  ...
  const named = all.filter((x) => x.rank > 0)
  return (named.length ? named : items.length < UPSTREAM_ROWS ? all : []).map(({ id, label }) => ({ id, label }))
  ```
- **Failing scenario:**
  1. A user types `"kota bandung"` (when Mengantar's `a.city` is `"BANDUNG"`, as in `apps/worker/test/couriers/couriers.test.ts:110`) or `"coblong bandung"` and Mengantar returns 50 rows (`UPSTREAM_ROWS`). Neither `a.district` nor `a.city` contains the full `kw` string, so every row gets `rank = 0`, `named` is empty, `items.length < 50` is false, and `byDistrict()` returns `[]`.
  2. For `"SEI/SUNGAI BEDUK"` when searching `"sungai beduk"`, `d.startsWith(kw)` checks raw `a.district` instead of `placeName(a.district)`, giving it rank 2 instead of rank 3.
  3. Deduplication keys on raw `[a.district, a.city, a.province].join("|")` rather than normalized `label.toLowerCase()`, so inconsistent spacing/suffixes in upstream rows can still emit duplicate identical labels.
- **Smallest fix:** Score against tidied `placeName(a.district)` and `placeName(a.city ?? "")` (including a multi-token match across `district + " " + city` when all tokens in `kw` match), and dedupe by `label.toLowerCase()`.

#### 4. [P2] `api-switch.test.ts` never exercises the DB `DEFAULT 0` for new tenants
- **Location:** `apps/worker/test/admin/api-switch.test.ts:15` and `apps/worker/test/webhooks/helpers.ts:23`
- **Code:**
  ```ts
  // api-switch.test.ts:15
  const t = await seedConnected("apisaklar", { api: false })
  // webhooks/helpers.ts:23
  env.DB.prepare("INSERT INTO tenants (id, slug, name, status, api_enabled, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?)").bind(tenantId, slug, slug, opts.api === false ? 0 : 1, t, t)
  ```
- **Failing scenario:** The test asserts `"a new gerai has it off"`, yet `seedConnected` explicitly writes `api_enabled = 0`. If migration `0033_api_enabled.sql` or the production onboarding `INSERT INTO tenants` accidentally defaulted `api_enabled` to `1`, this test would still pass.
- **Smallest fix:** When `opts.api === false` (or in a dedicated assertion), omit `api_enabled` from the `INSERT INTO tenants` statement so SQLite applies the column's `DEFAULT 0` constraint.

---

### NEEDS-CHECK Items (Code Outside Packet)

1. **[P0 / NEEDS-CHECK] Direct callers of `authenticate()` bypass `api_enabled` (`apps/worker/src/api-v1/keys.ts:40-53`):**
   `authenticate()` now returns a non-null `ApiKeyPrincipal` even when `t.api_enabled === 0`, relying on `gate()` (`apps/worker/src/api-v1/index.ts:1064`) to check `key.apiEnabled`. Verify that no route or MCP handler calls `authenticate()` directly without checking `apiEnabled`. Even better, make `authenticate()` return a discriminated union (e.g. `{ ok: true; key } | { ok: false; reason: "invalid" | "disabled" }`) so bypassing the check is a compile error.
2. **[P1 / NEEDS-CHECK] Production wiring of `byDistrict()` (`apps/worker/src/couriers/areas.ts:37`):**
   `byDistrict()` is only called in `couriers.test.ts` within this packet. Verify the public Cek Ongkir area endpoint actually calls `byDistrict()` and strips kelurahan/postal codes from its response.
3. **[P1 / NEEDS-CHECK] Existing gerai with previously saved situs JSON (`packages/domain/src/situs/index.ts:73,250`):**
   Changing `DEFAULT_SITUS.booking` to `false` and `parseSitus` to `b.booking === true` leaves any pre-existing gerai whose `situs` JSON was saved under the old `b.booking !== false` default with `booking: true` still persisted. If production already has live gerai vaults (not a greenfield DB), verify whether a one-time reset is needed so online booking is actually off until explicitly enabled.
4. **[P2 / NEEDS-CHECK] TOTP enforcement and audit rendering on `POST /gerai/:slug/api` (`apps/worker/src/admin/gerai/routes.ts:308,318`, `apps/worker/src/admin/audit/detail.ts:42`):**
   - Confirm `"owner_recent"` enforces recent TOTP verification (`api-switch.test.ts` only tests `adminSession()` vs a gerai-owner cookie, not a non-recent TOTP Super Admin session).
   - Confirm `audit/detail.ts` formats numeric `metadata.enabled` (`0 | 1`, line 318) into Indonesian text rather than checking `typeof v === "boolean"` and rendering raw `0`/`1`.
5. **[P2 / NEEDS-CHECK] Removed export `situsSteps` (`packages/domain/src/situs/index.ts:95` → `135`):**
   `situsSteps()` was removed in favor of `SITUS_STEPS`; verify all callers outside this packet were updated and that `apps/worker/src/mcp/public.ts:47` (`minisiteShell(c.tenantId)`) matches the DO RPC signature.

VERDICT: CHANGES REQUIRED

## Public site routes

### Findings

#### 1. [P1] `GET /kirim` serves an indexable `200` (`x-robots-tag: all`) stub page when `booking !== true`
- **Location:** `apps/worker/src/minisite/index.ts:330-342` (`kirimClosed`, `kirimBrief`)
  ```ts
  function kirimClosed(env: Env, s: Shell, status: number): Response {
    ...
    return html(env, page({ ...s, noForm: true, title: `Kirim Langsung di Gerai - ${o.name}`, ... }, body), status)
  }

  async function kirimBrief(env: Env, c: Ctx, url: URL): Promise<Response> {
    const s = await shell(env, c, "kirim", BOOKING_BRIEF.title, ..., "/kirim")
    if (!s) return preparing(env, c)
    if (s.outlet.situs.booking !== true) return kirimClosed(env, s, 200)
  ```
- **Failing scenario:** This release switches `booking` from opt-out (`!== false`) to opt-in (`=== true`) and drops `/kirim` from `/sitemap.xml` and `/manifest.webmanifest` when disabled. However, `kirimBrief` calls `shell(...)` without `noindex` (6th argument omitted), and `kirimClosed` returns status `200` without adding `noindex`. In production, `html(...)` sees `status === 200 && !body.includes(NOINDEX)` and sends `x-robots-tag: all` with self-canonical `/kirim`. When search engines recrawl previously sitemapped `/kirim` URLs (or follow old links) on default gerai where booking is off, they index the "Kirim Langsung di Gerai" disabled-feature stub page.
- **Smallest fix:** Mark the shell as `noindex` inside `kirimClosed` (matching the flag set by `shell()`'s 6th parameter; **NEEDS-CHECK** exact property name on `Shell` in `apps/worker/src/minisite/html.ts`).

#### 2. [P2] `GET /sitemap.xml` returns `200` and caches for 1 hour on DO failure or unready ("preparing") gerai; unescaped XML interpolation
- **Location:** `apps/worker/src/minisite/index.ts:682-691`
  ```ts
  if (path === "/sitemap.xml" && m === "GET") {
    const sh = await vaultFor(env, c.tenantId).minisiteShell(c.tenantId)
    const booking = Boolean(sh.ok && sh.value?.situs.booking === true)
    const host = c.canonicalHost ?? c.host
    const photos = sh.ok && sh.value ? sh.value.photos.map(safePhotoPath).filter(Boolean).map((x) => `<image:image><image:loc>https://${host}${x}</image:loc></image:image>`).join("") : ""
    const urls = ["/", "/ongkir", ...(booking ? ["/kirim"] : [])].map((p) => `<url><loc>https://${host}${p}</loc>${p === "/" ? photos : ""}</url>`).join("")
    return new Response(`...`, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } })
  }
  ```
- **Failing scenarios:**
  1. On a transient `GeraiVaultDO` error (`!sh.ok`) for a gerai with `booking: true` and outlet photos, `/sitemap.xml` silently returns `200 OK` omitting `/kirim` and all `<image:image>` entries and caches that degraded sitemap publicly for 1 hour (`max-age=3600`).
  2. On a newly created gerai where `minisiteShell` returns `null` (`sh.ok && !sh.value`), `/` and `/ongkir` return `503` + `noindex` via `preparing()`, yet `/sitemap.xml` returns `200 OK` listing `/` and `/ongkir` as live URLs, cached for 1 hour.
  3. **NEEDS-CHECK** (`safePhotoPath` in `apps/worker/src/minisite/html.ts` is outside the packet): `${x}` is interpolated directly into `<image:loc>` without `e(...)` (unlike `beranda`, which passes `safePhotoPath` results through `e()`). If `safePhotoPath` can ever include query parameters with `&` or XML metacharacters, `/sitemap.xml` becomes malformed XML.
- **Smallest fix:** Return `503` with `cache-control: no-store` when `!sh.ok || !sh.value`, and escape `${e(host)}` and `${e(x)}` in `<loc>` and `<image:loc>`.

#### 3. [P2] Prohibited `aria-label` on generic `<div>` containers in `beranda`
- **Location:** `apps/worker/src/minisite/index.ts:168-174`
  ```ts
  const addrCard = hasAddrCard
    ? `<div class="addr-card" aria-label="Alamat gerai">...</div>`
    : `<div class="addr-card" aria-label="Alamat gerai">...</div>`
  ...
  const loket = `<div class="loket" data-loket><div class="loket-sw" aria-label="Pilihan layanan loket">...</div>...</div>`
  ```
- **Failing scenario:** `aria-label` is prohibited on `<div>` elements with no explicit landmark/widget role (ARIA `generic` role). Screen readers ignore `"Pilihan layanan loket"` and `"Alamat gerai"` on `GET /`, and accessibility audits (e.g., axe-core `aria-prohibited-attr`) fail.
- **Smallest fix:** Use `<nav class="loket-sw" aria-label="Pilihan layanan loket">` and `<section class="addr-card" aria-label="Alamat gerai">` (or add `role="region"`).

#### 4. [P2, NEEDS-CHECK] Turnstile widget moved after the submit button in all three forms
- **Location:**
  - `apps/worker/src/minisite/index.ts:302-303` (`ongkir`)
  - `apps/worker/src/minisite/index.ts:433-434` (`kirimForm`)
  - `apps/worker/src/minisite/index.ts:495` (`trackBody` / `unlockGate`)
- **Failing scenario:** **NEEDS-CHECK** `turnstile()` and `TURNSTILE_SCRIPT` in `apps/worker/src/minisite/html.ts` (not in packet). If Turnstile can present an interactive managed checkbox or renders a `refused` error message / alternate-host recovery link inside `turnstile(...)`, placing `${turnstile(...)}` after `<button type="submit">` inverts DOM focus order and mobile visual order: keyboard and screen-reader users focus and activate the submit button before reaching the verification control or refusal notice, causing failed submits and forcing Shift+Tab navigation after verification.
- **Smallest fix:** If `turnstile()` can render interactive challenges or `refused` feedback, keep `${turnstile(...)}` (or at least its `refused` alert/fallback) before `<div class="row"><button ... type="submit">`.

#### 5. [P3] `HEAD /bagikan/:key.jpg` returns a full JPEG body
- **Location:** `apps/worker/src/minisite/index.ts:657-664`, `708-709`
  ```ts
  async function sharePicture(env: Env, url: URL, key: string): Promise<Response> {
    ...
    return new Response(res.body, { headers: { ...STATIC_HEADERS, "content-type": "image/jpeg", "cache-control": "public, max-age=86400" } })
  }
  ...
  if (share && (m === "GET" || m === "HEAD")) return sharePicture(env, url, share[1]!)
  ```
- **Failing scenario:** A crawler or client issuing `HEAD /bagikan/<color>.jpg` receives a `Response` with a non-null JPEG body stream, violating HTTP `HEAD` semantics and diverging from `gambarAsset`, `loketScript`, and `ikonSprite` in the same patch.
- **Smallest fix:** Pass `m` into `sharePicture(env, url, share[1]!, m)` and pass `method === "HEAD" ? null : res.body` (or forward `{ method }` to `env.ASSETS.fetch` so the asset body stream is not left unconsumed on `HEAD`).

VERDICT: CHANGES REQUIRED
