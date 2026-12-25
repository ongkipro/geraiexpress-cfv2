// Fixed-window counters and locks in D1 (never KV: limits must be consistent). Keys are hashed by callers.
export interface ThrottleResult {
  allowed: boolean
  count: number
  retryAfterMs: number
}

/** ?1 key, ?2 now, ?3 window: a window that is over starts again at 1. */
const COUNT_ONE = `ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN auth_throttle.window_started_at <= ?2 - ?3 THEN 1 ELSE auth_throttle.count + 1 END,
         window_started_at = CASE WHEN auth_throttle.window_started_at <= ?2 - ?3 THEN ?2 ELSE auth_throttle.window_started_at END`

/** Counts one event in a window; refuses when `limit` is exceeded or a lock is active. */
export async function hit(db: D1Database, key: string, limit: number, windowMs: number, now: number): Promise<ThrottleResult> {
  const row = await db
    .prepare(
      `INSERT INTO auth_throttle (key, count, window_started_at) VALUES (?1, 1, ?2)
       ${COUNT_ONE}
       RETURNING count, window_started_at, locked_until`,
    )
    .bind(key, now, windowMs)
    .first<{ count: number; window_started_at: number; locked_until: number | null }>()
  if (!row) return { allowed: false, count: 0, retryAfterMs: windowMs }
  if (row.locked_until && row.locked_until > now) return { allowed: false, count: row.count, retryAfterMs: row.locked_until - now }
  if (row.count > limit) return { allowed: false, count: row.count, retryAfterMs: row.window_started_at + windowMs - now }
  return { allowed: true, count: row.count, retryAfterMs: 0 }
}

/** In a batch: counts one event only when the statement before it changed a row (several of them may follow each other); returns the new count. */
export function hitIfChanged(db: D1Database, key: string, windowMs: number, now: number): D1PreparedStatement {
  return db.prepare(`INSERT INTO auth_throttle (key, count, window_started_at) SELECT ?1, 1, ?2 WHERE changes() = 1 ${COUNT_ONE} RETURNING count`).bind(key, now, windowMs)
}

/** Gives one counted event back. */
export function refund(db: D1Database, key: string): D1PreparedStatement {
  return db.prepare("UPDATE auth_throttle SET count = MAX(0, count - 1) WHERE key = ?").bind(key)
}

/** The same limit read without counting: is the window already full? Used before a second counter is spent. */
export async function full(db: D1Database, key: string, limit: number, windowMs: number, now: number): Promise<number | null> {
  const row = await db.prepare("SELECT window_started_at FROM auth_throttle WHERE key = ? AND count >= ? AND window_started_at > ?").bind(key, limit, now - windowMs).first<{ window_started_at: number }>()
  return row ? row.window_started_at + windowMs - now : null
}

export async function lockedUntil(db: D1Database, key: string, now: number): Promise<number | null> {
  const row = await db.prepare("SELECT locked_until FROM auth_throttle WHERE key = ?").bind(key).first<{ locked_until: number | null }>()
  return row?.locked_until && row.locked_until > now ? row.locked_until : null
}

/** Locks a key; a longer lock already there stays. */
export function lock(db: D1Database, key: string, until: number, now: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO auth_throttle (key, count, window_started_at, locked_until) VALUES (?1, 0, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET locked_until = MAX(COALESCE(auth_throttle.locked_until, 0), ?3), count = 0, window_started_at = ?2`,
    )
    .bind(key, now, until)
}

/** Wrong tries of one secret: `limit` in a window, then a lock as long as the window. */
export interface Tries {
  key: string
  lockKey: string
  limit: number
  windowMs: number
}

const PENDING_WAIT_MS = 200
const PENDING_WAITS = 15

/**
 * Takes one try BEFORE the secret is compared, so parallel guesses are never compared more often than `limit` allows.
 * While every try is taken but none has locked yet, the others are still being compared: this one waits for them (at
 * most 3 s), because a right secret among them gives the tries back (`triesBack`). Wrong ones end in `triesLock`.
 */
export async function takeTry(db: D1Database, t: Tries, now: number): Promise<{ count: number } | { retryAfterMs: number }> {
  for (let i = 0; ; i++) {
    const row = await db
      .prepare(
        `INSERT INTO auth_throttle (key, count, window_started_at)
         SELECT ?1, 1, ?2 WHERE NOT EXISTS (SELECT 1 FROM auth_throttle WHERE key = ?4 AND locked_until > ?2)
         ${COUNT_ONE}
         WHERE auth_throttle.count < ?5 OR auth_throttle.window_started_at <= ?2 - ?3
         RETURNING count`,
      )
      .bind(t.key, now, t.windowMs, t.lockKey, t.limit)
      .first<{ count: number }>()
    if (row) return row
    const locked = await lockedUntil(db, t.lockKey, now)
    if (locked) return { retryAfterMs: locked - now }
    if (i >= PENDING_WAITS) return { retryAfterMs: (await full(db, t.key, t.limit, t.windowMs, now)) ?? t.windowMs }
    await new Promise((r) => setTimeout(r, PENDING_WAIT_MS))
  }
}

/** After a wrong secret that took the last try: locks, unless a right one gave the tries back meanwhile. */
export function triesLock(db: D1Database, t: Tries, now: number): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO auth_throttle (key, count, window_started_at, locked_until)
       SELECT ?1, 0, ?2, ?3 WHERE EXISTS (SELECT 1 FROM auth_throttle WHERE key = ?4 AND count >= ?5)
       ON CONFLICT(key) DO UPDATE SET locked_until = MAX(COALESCE(auth_throttle.locked_until, 0), ?3), count = 0, window_started_at = ?2`,
    )
    .bind(t.lockKey, now, now + t.windowMs, t.key, t.limit)
}

/** After the right secret: all tries are free again. */
export const triesBack = (db: D1Database, t: Tries): D1PreparedStatement[] => [clear(db, t.key), clear(db, t.lockKey)]

export function clear(db: D1Database, key: string): D1PreparedStatement {
  return db.prepare("DELETE FROM auth_throttle WHERE key = ?").bind(key)
}

/** Clears `key` and every key below it (`key:…`; `;` is the character after `:`). */
export function clearUnder(db: D1Database, key: string): D1PreparedStatement {
  return db.prepare("DELETE FROM auth_throttle WHERE key = ?1 OR (key >= ?1 || ':' AND key < ?1 || ';')").bind(key)
}
