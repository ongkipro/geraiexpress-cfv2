// Point-in-time recovery does not run locally (Cloudflare docs, sqlite-storage-api), so these tests replace the object's
// bookmark calls with full copies of its SQL and KV data. Everything around the bookmarks is the real code; what a real
// restart does (alarm, in-memory state) is measured by the staging drill in docs/runbooks/backups-and-restore.md.
import { runInDurableObject } from "cloudflare:test"
import { env, exports } from "cloudflare:workers"
import { hotp, newTotpSecret, stepAt } from "../../src/auth/totp"
import { encryptString } from "../../src/crypto/aead"
import { dumpTables, restoreTables, schemaDdl, userTables, type TableDump } from "../../src/do/gerai-vault/backup"
import { vaultFor } from "../../src/do/gerai-vault/stub"

type Copy = { time: number; ddl: Array<{ name: string; sql: string }>; tables: Record<string, TableDump>; kv: Array<[string, unknown]> }
type Fakeable = { pitr: Record<string, unknown>; bootId: string; holdChecked: boolean; env: Env }

export type FakePitr = { mark: () => Promise<number>; /** The next restarts do not apply the bookmark. */ broken: boolean; restarts: number }

const copyOf = (state: DurableObjectState, time: number): Copy => ({ time, ddl: schemaDdl(state.storage.sql), tables: dumpTables(state.storage.sql), kv: structuredClone([...state.storage.kv.list()]) })

export async function fakePitr(tenantId: string): Promise<FakePitr> {
  const copies: Copy[] = []
  let armed: number | null = null
  let undoOf = -1
  const fake: FakePitr = {
    broken: false,
    restarts: 0,
    mark: () =>
      runInDurableObject(vaultFor(env, tenantId), (_i, state) => {
        const time = Date.now()
        copies.push(copyOf(state, time))
        return time
      }),
  }
  await runInDurableObject(vaultFor(env, tenantId), (instance, state) => {
    const o = instance as unknown as Fakeable
    o.pitr = {
      current: async () => String(copies.push(copyOf(state, Infinity)) - 1),
      at: async (t: number) => String(copies.findLastIndex((c) => c.time <= t)),
      onNextStart: async (b: string) => {
        armed = Number(b)
        // The undo bookmark names the moment of the restart, which is still to come.
        undoOf = copies.push({ time: Infinity, ddl: [], tables: {}, kv: [] }) - 1
        return String(undoOf)
      },
      restart: () => {
        fake.restarts++
        if (armed !== null) copies[undoOf] = copyOf(state, Infinity)
        if (armed !== null && !fake.broken) {
          const to = copies[armed]!
          for (const t of userTables(state.storage.sql)) state.storage.sql.exec(`DROP TABLE "${t}"`)
          restoreTables(state.storage.sql, to.ddl, to.tables)
          for (const [k] of [...state.storage.kv.list()]) state.storage.kv.delete(k)
          for (const [k, v] of to.kv) state.storage.kv.put(k, v)
        }
        armed = null
        o.bootId = crypto.randomUUID()
        o.holdChecked = false
        throw new Error("restarted")
      },
    }
  })
  return fake
}

export async function superAdmin(email: string) {
  const id = crypto.randomUUID()
  const secret = newTotpSecret()
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email, name, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at) VALUES (?1, ?2, 'Admin', 'x', 'active', 1, 1, 1, 1)").bind(id, email),
    env.DB.prepare("INSERT INTO super_admins (user_id, totp_secret_encrypted, totp_state, status, created_at, updated_at) VALUES (?, ?, 'active', 'active', 1, 1)").bind(id, await encryptString(env.KEK_SECRET, secret, "totp")),
  ])
  return { id, email, secret }
}

export const OPS = "http://owner.geraiexpress.localhost:8787/internal/ops/tenant-restore"

/** One ops call with a fresh code. The replay guard is reset: tests do not wait 30 s between steps. */
export async function restoreCall(admin: Awaited<ReturnType<typeof superAdmin>>, slug: string, action: string, extra: Record<string, unknown> = {}) {
  await env.DB.prepare("UPDATE super_admins SET totp_last_step = NULL WHERE user_id = ?").bind(admin.id).run()
  const body = { action, slug, confirmSlug: slug, reason: "uji pemulihan data", admin: admin.email, code: await hotp(admin.secret, stepAt(Date.now())), ...extra }
  const res = await exports.default.fetch(OPS, { method: "POST", headers: { authorization: "Bearer test-ops-token" }, body: JSON.stringify(body) })
  return { status: res.status, ...((await res.json()) as { data?: Record<string, unknown>; error?: { code: string; message: string; field_errors?: Record<string, string> } }) }
}

/** Requests sent before the hold have drained after a minute. */
export const settle = (tenantId: string) => env.DB.prepare("UPDATE tenant_restores SET hold_at = hold_at - 61000 WHERE tenant_id = ? AND state != 'released'").bind(tenantId).run()
export const iso = (ms: number) => new Date(ms).toISOString()
export const pause = () => new Promise((r) => setTimeout(r, 5))
