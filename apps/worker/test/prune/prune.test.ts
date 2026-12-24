// Daily D1 cleanup: only rows expired for more than 30 days go, bounded per run, and the member list keeps each user's
// newest session. The tenant object drops phone lookups that expired 30 days ago with its daily export.
import { env } from "cloudflare:workers"
import { createExecutionContext, createScheduledController, runInDurableObject, waitOnExecutionContext } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import worker from "../../src/index"
import { pruneExpired } from "../../src/cron/prune"
import { checkoutGerai } from "../dispatch/helpers"

const DAY = 86_400_000

describe("daily cleanup of expired rows", () => {
  it("deletes rows expired > 30 days, keeps recent ones, live locks and each user's newest session; bounded; daily cron only", async () => {
    const now = Date.now()
    const old = now - 31 * DAY
    const recent = now - 29 * DAY
    await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, email_verified_at, password_changed_at, created_at, updated_at) VALUES ('pr-u', 'pr@contoh.test', 'P', 'x', 1, 1, 1, 1)").run()
    const session = (h: string, seen: number, exp: number) => env.DB.prepare("INSERT INTO sessions (token_hash, user_id, host_context, active_tenant_id, created_at, last_seen_at, expires_at, absolute_expires_at) VALUES (?1, 'pr-u', 'app', 'pr-t', ?2, ?2, ?3, ?3)").bind(h, seen, exp)
    const otp = (id: string, exp: number) => env.DB.prepare("INSERT INTO email_otps (id, purpose, email_hash, email_encrypted, code_hash, ip_hash, expires_at, created_at) VALUES (?1, 'signup', 'h', 'e', 'c', 'i', ?2, ?2)").bind(id, exp)
    const reset = (h: string, exp: number) => env.DB.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?1, 'pr-u', ?2, ?2)").bind(h, exp)
    const thr = (k: string, start: number, locked: number | null) => env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at, locked_until) VALUES (?, 1, ?, ?)").bind(k, start, locked)
    const left = async (table: string, col: string, like = "pr-%") => (await env.DB.prepare(`SELECT ${col} AS k FROM ${table} WHERE ${col} LIKE ? ORDER BY 1`).bind(like).all<{ k: string }>()).results.map((r) => r.k)

    // The user's newest session is itself long expired: it stays for "terakhir aktif".
    await env.DB.batch([session("pr-s1", old - 9 * DAY, old - 2), session("pr-s2", old - 8 * DAY, old - 1), session("pr-s3", old - 7 * DAY, old)])
    await env.DB.batch([otp("pr-old", old), otp("pr-new", recent), reset("pr-old", old), reset("pr-new", recent), thr("pr-old", old, null), thr("pr-new", recent, null), thr("pr-lock", old, now + DAY)])

    expect((await pruneExpired(env.DB, now, 1)).sessions).toBe(1)
    expect(await left("sessions", "token_hash")).toHaveLength(2)

    const hourly = createExecutionContext()
    await worker.scheduled!(createScheduledController({ cron: "0 * * * *", scheduledTime: now }), env, hourly)
    await waitOnExecutionContext(hourly)
    expect(await left("sessions", "token_hash")).toHaveLength(2)
    const daily = createExecutionContext()
    await worker.scheduled!(createScheduledController({ cron: "0 19 * * *", scheduledTime: now }), env, daily)
    await waitOnExecutionContext(daily)
    expect(await left("sessions", "token_hash")).toEqual(["pr-s3"])
    expect(await left("email_otps", "id")).toEqual(["pr-new"])
    expect(await left("password_resets", "token_hash")).toEqual(["pr-new"])
    expect(await left("auth_throttle", "key")).toEqual(["pr-lock", "pr-new"])
  })

  it("the daily export removes phone lookups 30 days after their 24 h lifetime", async () => {
    const t = await checkoutGerai("prunehp")
    const now = Date.now()
    await runInDurableObject(t.vault, (_i, st) => {
      for (const [p, age] of [["old", 32], ["new", 30]] as const) st.storage.sql.exec("INSERT INTO receiver_score_cache (phone, state, fetched_at) VALUES (?, 'ok', ?)", p, now - age * DAY)
    })
    expect((await t.vault.exportBackup(t.tenantId, now)).ok).toBe(true)
    expect(await runInDurableObject(t.vault, (_i, st) => st.storage.sql.exec<{ phone: string }>("SELECT phone FROM receiver_score_cache").toArray().map((r) => r.phone))).toEqual(["new"])
  })
})
