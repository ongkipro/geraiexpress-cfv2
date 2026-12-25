// Daily D1 cleanup: only rows expired for more than 30 days go, bounded per run, and the member list keeps each user's
// newest session. Emails go after 90 days, invitations 12 months after expiry and devices 12 months after their last use,
// without a second application email or a false new-device alert. The tenant object drops phone lookups that expired 30 days ago with its daily export.
import { env } from "cloudflare:workers"
import { createExecutionContext, createScheduledController, runInDurableObject, waitOnExecutionContext } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import worker from "../../src/index"
import m0028 from "../../../../packages/db/migrations/control/0028_known_devices_last_seen.sql"
import { login } from "../../src/auth/flows"
import { CODE_WRONG } from "../../src/auth/login-code"
import { full } from "../../src/auth/throttle"
import { APP_IDLE_MS, readSession } from "../../src/auth/session"
import { EMAIL_OUTBOX_KEEP_MS, PRUNE_GRACE_MS, pruneExpired, YEAR_MS } from "../../src/cron/prune"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { notifyQueuedApplications, submitApplication } from "../../src/onboarding/service"
import { checkoutGerai } from "../dispatch/helpers"
import { adminSession, appUser, application } from "../onboarding/helpers"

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

describe("sign-in codes and 30-day limits", () => {
  it("a sign-in code goes 30 days after it expired; a 30-day window or a lock that still limits is never deleted", async () => {
    const now = Date.now()
    const cut = now - 30 * DAY
    const code = (id: string, exp: number) => env.DB.prepare("INSERT INTO login_codes (id, email_hash, code_hash, ip_hash, expires_at, created_at) VALUES (?1, 'h', 'c', 'i', ?2, ?2)").bind(id, exp)
    const thr = (k: string, start: number) => env.DB.prepare("INSERT INTO auth_throttle (key, count, window_started_at) VALUES (?, 30, ?)").bind(k, start)
    await env.DB.batch([code("lc-old", cut - 1), code("lc-edge", cut), code("lc-new", now), thr("lc-live", cut + 1), thr("lc-over", cut - 1)])
    expect(await full(env.DB, "lc-live", 30, 30 * DAY, now)).toBe(1)
    expect(await pruneExpired(env.DB, now)).toMatchObject({ login_codes: 1, auth_throttle: 1 })
    expect(await full(env.DB, "lc-live", 30, 30 * DAY, now)).toBe(1)
    const ids = (await env.DB.prepare("SELECT id AS k FROM login_codes WHERE id LIKE 'lc-%' ORDER BY 1").all<{ k: string }>()).results.map((r) => r.k)
    expect(ids).toEqual(["lc-edge", "lc-new"])
    // Every window in the code fits the grace; a longer one would be deleted while it still limits.
    for (const w of CODE_WRONG) expect(w.windowMs).toBeLessThanOrEqual(PRUNE_GRACE_MS)
  })
})

describe("retention of emails, invitations and known devices", () => {
  const now = Date.now()
  const keys = async (sql: string) => (await env.DB.prepare(sql).all<{ k: string }>()).results.map((r) => r.k)

  it("deletes only finished emails, strictly after 90 days, bounded per run", async () => {
    const cut = now - EMAIL_OUTBOX_KEEP_MS
    expect(EMAIL_OUTBOX_KEEP_MS).toBe(90 * DAY)
    const mail = (id: string, state: string, created: number) =>
      env.DB.prepare("INSERT INTO email_outbox (id, template_id, to_email_hash, expires_at, state, next_attempt_at, created_at) VALUES (?1, 'signup_otp', 'h', ?3, ?2, ?3, ?3)").bind(id, state, created)
    const done = ["sent", "failed", "expired", "suppressed"]
    await env.DB.batch([
      ...done.flatMap((s) => [mail(`rt-${s}-edge`, s, cut), mail(`rt-${s}-old`, s, cut - 1)]),
      ...["queued", "sending"].map((s) => mail(`rt-${s}-old`, s, cut - 300 * DAY)),
    ])
    expect((await pruneExpired(env.DB, now, 3)).email_outbox).toBe(3)
    expect((await pruneExpired(env.DB, now, 3)).email_outbox).toBe(1)
    expect((await pruneExpired(env.DB, now)).email_outbox).toBe(0)
    expect(await keys("SELECT id AS k FROM email_outbox WHERE id LIKE 'rt-%' ORDER BY 1")).toEqual(["rt-expired-edge", "rt-failed-edge", "rt-queued-old", "rt-sending-old", "rt-sent-edge", "rt-suppressed-edge"])
  })

  it("an application still waiting after 90 days gets no second review email; a decided one releases its row", async () => {
    await adminSession()
    const u = await appUser("retensi@contoh.test")
    const at = now - 120 * DAY
    const { applicationId } = await submitApplication(env, u.id, application("retensilama", "retensi@contoh.test"), at)
    const mine = `(instr(id, 'app-submit:${applicationId}:') = 1 OR instr(id, 'admin-new-app:${applicationId}:') = 1)`
    const mails = () => keys(`SELECT id AS k FROM email_outbox WHERE ${mine}`)
    expect((await mails()).length).toBeGreaterThanOrEqual(2)
    await env.DB.prepare(`UPDATE email_outbox SET state = 'sent' WHERE ${mine}`).run()

    await pruneExpired(env.DB, now)
    expect(await mails()).toEqual([`app-submit:${applicationId}:${at}`])
    await notifyQueuedApplications(env, now)
    expect(await mails()).toEqual([`app-submit:${applicationId}:${at}`])

    await env.DB.prepare("UPDATE tenant_applications SET state = 'approved' WHERE id = ?").bind(applicationId).run()
    await pruneExpired(env.DB, now)
    await notifyQueuedApplications(env, now)
    expect(await mails()).toEqual([])
  })

  it("deletes an invitation strictly 12 months after it expired, used, canceled or not", async () => {
    const cut = now - YEAR_MS
    expect(YEAR_MS).toBe(365 * DAY)
    const u = await appUser("retensi.undang@contoh.test")
    const invite = (h: string, exp: number, consumed: number | null = null, revoked: number | null = null) =>
      env.DB.prepare("INSERT INTO invitations (token_hash, tenant_id, email_hash, email, role, invited_by, expires_at, consumed_at, revoked_at, created_at) VALUES (?1, 'rt-inv', 'h', 'kasir.retensi@contoh.test', 'cashier', ?2, ?3, ?4, ?5, ?6)").bind(h, u.id, exp, consumed, revoked, exp - 7 * DAY)
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('rt-inv', 'rt-inv', 'Retensi', 'active', 1, 1)"),
      // Created more than 12 months ago, but it expired exactly 12 months ago: the period counts from the expiry.
      invite("rt-edge", cut),
      invite("rt-old", cut - 1),
      invite("rt-used", cut - 1, cut - 2),
      invite("rt-canceled", cut - 1, null, cut - 2),
      invite("rt-open", now + DAY),
    ])
    expect((await pruneExpired(env.DB, now, 2)).invitations).toBe(2)
    expect((await pruneExpired(env.DB, now)).invitations).toBe(1)
    expect(await keys("SELECT token_hash AS k FROM invitations WHERE tenant_id = 'rt-inv' ORDER BY 1")).toEqual(["rt-edge", "rt-open"])
  })

  it("a device in use keeps its row and sends no new-device alert; 12 months without use deletes it", async () => {
    const u = await appUser("retensi.perangkat@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ('rt-dev', 'rt-dev', 'Retensi', 'active', 1, 1)"),
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES ('rt-dev', ?, 'gerai_admin', 'active', 1)").bind(u.id),
    ])
    const signIn = (at: number, hash = "rt-hp") =>
      login(env, { email: "retensi.perangkat@contoh.test", password: "pemilik-kuat-1", ctx: "app", ipHash: "rt-ip", device: { hash, legacyHash: null, userAgent: null }, origin: "http://app.geraiexpress.localhost:8787", now: at })
    const alerts = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE template_id = 'security_alert'").first<{ n: number }>())!.n
    const device = (h = "rt-hp") => env.DB.prepare("SELECT first_seen_at, last_seen_at FROM known_devices WHERE user_id = ? AND device_hash = ?").bind(u.id, h).first()
    const start = now - 800 * DAY
    const before = await alerts()
    expect((await signIn(start)).newDevice).toBe(true)
    expect(await alerts()).toBe(before + 1)

    // Signed in again after 300 days, then once more after another 300: known since 600 days, never idle for 12 months.
    const second = start + 300 * DAY
    expect((await signIn(second)).newDevice).toBe(false)
    expect(await device()).toEqual({ first_seen_at: start, last_seen_at: second })
    const third = second + 300 * DAY
    await pruneExpired(env.DB, third)
    const s = await signIn(third)
    expect(s.newDevice).toBe(false)
    expect(await alerts()).toBe(before + 1)

    // An open session counts as use as well, also one opened without a User-Agent before the device cookie existed.
    const quiet = await signIn(start, "unknown")
    await env.DB.prepare("UPDATE sessions SET device_hash = NULL WHERE user_id = ? AND device_hash = 'unknown'").bind(u.id).run()
    const later = start + APP_IDLE_MS - 1
    for (const [token, h, at] of [[quiet.sessionToken, "unknown", later], [s.sessionToken, "rt-hp", third + APP_IDLE_MS - 1]] as const) {
      expect(await readSession(env, new Request("http://app.geraiexpress.localhost:8787/", { headers: { cookie: `dev_ge_app=${token}` } }), "app", at)).not.toBeNull()
      expect(await device(h)).toMatchObject({ last_seen_at: at })
    }

    // Exactly 12 months after the last use it stays, one millisecond later it goes and the next sign-in alerts again.
    await pruneExpired(env.DB, later + YEAR_MS)
    expect(await device("unknown")).not.toBeNull()
    await pruneExpired(env.DB, later + YEAR_MS + 1)
    expect(await device("unknown")).toBeNull()
    expect(await device()).not.toBeNull()
    const sent = await alerts()
    expect((await signIn(later + YEAR_MS + 2, "unknown")).newDevice).toBe(true)
    expect(await alerts()).toBe(sent + 1)
  })

  it("devices known before control 0028 count from the day it runs; a later row of an older Worker from its first sign-in", async () => {
    const t0 = Date.now()
    const last = await runInDurableObject(vaultFor(env, "rt-0028"), (_i, s) => {
      s.storage.sql.exec("CREATE TABLE known_devices (user_id TEXT NOT NULL, device_hash TEXT NOT NULL, first_seen_at INTEGER NOT NULL, PRIMARY KEY (user_id, device_hash)); INSERT INTO known_devices VALUES ('u', 'lama', 1)")
      s.storage.sql.exec(m0028)
      return s.storage.sql.exec<{ last_seen_at: number }>("SELECT last_seen_at FROM known_devices").one().last_seen_at
    })
    expect(last).toBeGreaterThan(t0 - 1000) // whole seconds
    expect(last).toBeLessThanOrEqual(Date.now())

    const u = await appUser("retensi.lama@contoh.test")
    const old = (h: string, first: number) => env.DB.prepare("INSERT INTO known_devices (user_id, device_hash, first_seen_at) VALUES (?, ?, ?)").bind(u.id, h, first)
    await env.DB.batch([old("rt-edge", now - YEAR_MS), old("rt-old", now - YEAR_MS - 1)])
    await pruneExpired(env.DB, now)
    expect(await keys(`SELECT device_hash AS k FROM known_devices WHERE user_id = '${u.id}'`)).toEqual(["rt-edge"])
  })
})
