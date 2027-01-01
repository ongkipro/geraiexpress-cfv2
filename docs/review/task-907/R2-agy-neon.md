### Round 1 Verification

- **F1 (`areas.ts` `refreshAreas`)**: Verified fixed. `here` and `byName` require `sameCity`, while `both` (different city spelling) is saved with `cut: true` (`whole = 0`) and keeps Mengantar's own `city` label.
- **F2 (`areas.ts` `searchAreas`)**: Verified fixed. `searchAreas` reads KV and Mengantar only, never D1.
- **F3 (`loket.js`, `minisite/index.ts`)**: Verified handled. `bR` checks `msk(rs, nd) || (pg && msk(rs, d))` and `bUl` checks `msk(rs, nd)` to force full navigation on masked parcels; `bUl` calls `rTs(uf)` on imported `#rincian` forms and `xTs(uf)` on error.
- **F4 (`area-store.ts`, `areas.ts`)**: Mostly fixed (`LIMIT MAX_WORDS + 1` fallback, `byDistrict(..., whole)` flag, documented prefix ceiling), with one remaining gap on `whole = 0` empty kecamatan in `kecamatanOnly` mode (Finding 1 below).
- **F5 (`area-store.ts` `syncAreas`, `index.ts`)**: Verified fixed. Both `missing` and `old` rotate by prime step `7919`; failure causes log `kec` + code/error name without exposing upstream URLs.
- **F6 (`index.ts`, `area-store.ts`)**: Verified fixed. Runs after `dispatchDue`, bounded by `BUDGET_MS = 120_000` and `AT_ONCE = 2`.
- **F7 (`ongkir.ts`)**: Refusal accepted. Same-origin server HTML, `DOMParser` scripts do not execute on `importNode`, missing `#hasil`/`#ck` falls back to `location.assign`, 429 renders `#hasil`, and each `.fld` has one input.
- **F8 (`cek-resi/page.tsx`)**: Generation guard and `live` resets are in place across search transitions, with a duplicate misindented `setLive(false)` introduced in `.catch` (Finding 2 below).
- **F9 (`minisite/index.ts`)**: Refusal accepted. `minisiteTrack` enforces tenant refusal itself, `!s` discards `t` before rendering, and charging the caller's own IP rate-limit key is harmless.
- **F10 (`area-store.ts`, `0037_areas.sql`)**: Refusal accepted. ~2.1M row reads/day is negligible on Workers Paid D1; `listed` is capped at 20 kecamatan and `named` uses the `areas_word`/`areas_zip` index prefix order with `LIMIT 101`.
- **F11 (`spa.ts`)**: Verified fixed using a replacer function.

---

### Findings

1. **[Medium] `apps/worker/src/couriers/area-store.ts:47-52` (with `59-60`) — `kecamatanOnly` accepts `whole = 0` entries that have zero rows in `areas`**
   - **Failing scenario:** During initial sync, Mengantar returns an empty array `[]` for kecamatan `K1` (either a transient glitch as noted in `save()`'s comment, or a name/spelling mismatch). `save()` writes `area_sync(K1, now, whole = 0)` and leaves 0 rows in `areas` for `K1`. On public Cek Ongkir (`searchDistricts` → `storedAreas(..., kecamatanOnly = true)`), a user types a prefix matching `[K1, K2]` (or matching `K1` while `named` hits a kelurahan in another kecamatan). Because `read` includes every `area_sync` row when `kecamatanOnly` is true (`x.whole || kecamatanOnly`), `keys.every((k) => read.has(k))` passes, `found` is non-empty from `K2`/`named`, and `storedAreas` returns a result that silently omits `K1` instead of returning `null` to fall back to Mengantar for up to 7 days (`RETRY_MS`).
   - **Fix:** For `kecamatanOnly`, only let a `whole = 0` `area_sync` entry satisfy a `kec` key when `rows.results` actually contains at least one row for that `kec` (e.g., compute `const hasRow = new Set(rows.results.map((r) => r.kec))` and filter `sync.results` with `x.whole || (kecamatanOnly && (x.kec === ALL || hasRow.has(x.kec)))`). This still keeps previously populated rows usable on a later transient empty refresh while falling back to Mengantar when `areas` has no rows for `K1`.

2. **[Low] `apps/web-app/src/routes/kasir/cek-resi/page.tsx:95-96` — Duplicate misindented `setLive(false)` in `load` `.catch` handler**
   - **Failing scenario:** Code defect in the F8 fix delta: `setLive(false)` is called twice consecutively with broken indentation on line 96 (`    setLive(false)` immediately after `        setLive(false)`).
   - **Fix:** Remove the duplicate `setLive(false)` on line 96.

REQUEST_CHANGES
