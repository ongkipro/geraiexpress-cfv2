// Our own copy of Mengantar's areas in control D1 (TASK-907, DEC-412). Mengantar has no list to download, only a search of
// at most 50 rows, so a cron reads it one official kecamatan at a time and starts over after 30 days. A search reads D1;
// Mengantar is asked only for what the copy does not know.
import { tight, type Kecamatan } from "./kecamatan"
import type { AreaItem } from "./areas"

export const REFRESH_MS = 30 * 86_400_000
/** Kecamatan per run of five minutes: the first round takes about ten hours and never crowds out a counter. */
export const PER_RUN = 60
/** Not found under its official name, or more rows than Mengantar gives: asked again the next day. */
const RETRY_MS = 86_400_000
/** A Worker holds six connections and the same run also sends parcels: two are ours. */
const AT_ONCE = 2
const MAX_FAILED = 3
/** No new read after this long: a slow Mengantar must not let two runs meet. */
const BUDGET_MS = 120_000
/** `area_sync` row that says every kecamatan has been read. */
const ALL = "*"
const MAX_WORDS = 100

export const kecKey = (k: Kecamatan) => `${tight(k.name)}|${tight(k.city)}`

type Row = { id: string; kelurahan: string | null; kecamatan: string | null; city: string | null; province: string | null; zip: string | null }
const item = (r: Row): AreaItem => ({
  id: r.id,
  label: [r.kelurahan, r.kecamatan, r.city, r.province].filter(Boolean).join(", "),
  postalCode: r.zip, subdistrict: r.kelurahan, district: r.kecamatan, city: r.city, province: r.province,
})
const COLS = "id, kelurahan, kecamatan, city, province, zip"

/**
 * The kelurahan of the `listed` kecamatan in their order, then kelurahan that begin with the text or kode pos. Null when the
 * copy cannot answer: a listed kecamatan was not read yet, or nothing matches. One that was read and
 * has no rows is unknown to Mengantar, and asking again at every search would find nothing either. An operator picks a parcel's own
 * kelurahan from this list, so without `kecamatanOnly` every listed kecamatan must also be whole and the first round over.
 * lazy: a kelurahan is found by how its name begins, not by a word inside it; add a word table if anyone misses that.
 */
export async function storedAreas(db: D1Database, text: string, listed: Kecamatan[], kecamatanOnly: boolean): Promise<AreaItem[] | null> {
  const keys = listed.map(kecKey), word = tight(text), digits = /^\d{3,5}$/.test(word)
  if (word.length < 3) return null
  const marks = keys.map(() => "?").join(",")
  const [sync, rows, named] = (await db.batch([
    db.prepare(`SELECT kec, whole FROM area_sync WHERE kec IN (${[...keys, ALL].map(() => "?").join(",")})`).bind(...keys, ALL),
    keys.length ? db.prepare(`SELECT kec, ${COLS} FROM areas WHERE kec IN (${marks}) ORDER BY kelurahan, id`).bind(...keys) : db.prepare("SELECT NULL WHERE 0"),
    // Letters and digits only, so `~` ends the range of everything that begins with the text.
    db.prepare(`SELECT ${COLS} FROM areas WHERE ${digits ? "zip" : "word"} >= ?1 AND ${digits ? "zip" : "word"} < ?1 || '~' ORDER BY ${digits ? "zip" : "word"}, city, id LIMIT ${MAX_WORDS + 1}`).bind(word),
  ])) as unknown as [D1Result<{ kec: string; whole: number }>, D1Result<Row & { kec: string }>, D1Result<Row>]
  const read = new Set(sync.results.filter((x) => x.whole || kecamatanOnly).map((x) => x.kec))
  if (!keys.every((k) => read.has(k)) || !(read.has(ALL) || (kecamatanOnly && keys.length))) return null
  // More than fits: the word is too short to say which, as Mengantar's own 50 rows were.
  if (!keys.length && named.results.length > MAX_WORDS) return null
  const found = [...keys.flatMap((k) => rows.results.filter((r) => r.kec === k)), ...named.results]
  return found.length ? [...new Map(found.map((r) => [r.id, item(r)])).values()] : null
}

export type Reading = { items: AreaItem[]; cut: boolean }

/** One kecamatan replaced as a whole. An empty answer keeps the rows there are: Mengantar may have had a bad minute. */
async function save(db: D1Database, kec: string, { items, cut }: Reading, now: number): Promise<void> {
  const stamp = db.prepare("INSERT INTO area_sync (kec, read_at, whole) VALUES (?1, ?2, ?3) ON CONFLICT(kec) DO UPDATE SET read_at = excluded.read_at, whole = excluded.whole").bind(kec, now, items.length && !cut ? 1 : 0)
  if (!items.length) return void (await stamp.run())
  const rows = items.map((a) => ({ i: a.id, l: a.subdistrict ?? null, k: a.district ?? null, c: a.city ?? null, p: a.province ?? null, z: a.postalCode, w: tight(a.subdistrict ?? "") }))
  await db.batch([
    db.prepare("DELETE FROM areas WHERE kec = ?").bind(kec),
    db.prepare(
      `INSERT OR REPLACE INTO areas (kec, id, kelurahan, kecamatan, city, province, zip, word)
       SELECT ?1, value ->> 'i', value ->> 'l', value ->> 'k', value ->> 'c', value ->> 'p', value ->> 'z', value ->> 'w' FROM json_each(?2)`,
    ).bind(kec, JSON.stringify(rows)),
    stamp,
  ])
}

/** One run: kecamatan never read first, then those read 30 days ago. Gives up after three failures; the next run goes on. */
export async function syncAreas(db: D1Database, all: Kecamatan[], read: (k: Kecamatan) => Promise<Reading>, now: number, perRun = PER_RUN): Promise<{ read: number; failed: number; left: number; why?: string }> {
  const started = Date.now()
  const known = new Map((await db.prepare("SELECT kec, read_at, whole FROM area_sync").all<{ kec: string; read_at: number; whole: number }>()).results.map((r) => [r.kec, r.read_at + (r.whole ? REFRESH_MS : RETRY_MS)]))
  const wanted = [...new Map(all.map((k) => [kecKey(k), k])).entries()]
  const missing = wanted.filter(([key]) => !known.has(key))
  const old = wanted.filter(([key]) => (known.get(key) ?? now) < now)
  // One that always fails must not hold up the rest: every run starts at another place (a prime step never repeats one).
  const turned = <T>(list: T[]) => { const at = list.length ? (Math.floor(now / 300_000) * 7919) % list.length : 0; return [...list.slice(at), ...list.slice(0, at)] }
  const due = [...turned(missing), ...turned(old)].slice(0, perRun)
  let done = 0, failed = 0, doneMissing = 0, why: string | undefined
  const lane = async () => {
    for (let next = due.shift(); next && failed < MAX_FAILED && Date.now() - started < BUDGET_MS; next = due.shift()) {
      try {
        await save(db, next[0], await read(next[1]), now)
        done++
        if (!known.has(next[0])) doneMissing++
      } catch (e) {
        failed++
        why = `${next[0]} ${(e as { code?: string })?.code ?? (e instanceof Error ? e.name : "")}`
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, lane))
  const left = missing.length - doneMissing
  if (!left && !known.has(ALL)) await db.prepare("INSERT OR IGNORE INTO area_sync (kec, read_at, whole) VALUES (?, ?, 1)").bind(ALL, now).run()
  return { read: done, failed, left, ...(why ? { why } : {}) }
}
