// `Email 7 hari` (spec 12 §7): which mails fail, why one person got none, and releasing a bounced address. The outbox is
// read by `to_email_hash` only; no answer or audit row holds an address, a code or a link.
import { redactString } from "@gx/telemetry"
import { auditStatement, requireReason, type OwnerCtx } from "../../api/owner"
import { clear, hit } from "../../auth/throttle"
import { emailHash, normalizeEmail } from "../../email/outbox"
import { AppError } from "../../http/envelope"
import { emailBounceRate, emailFailureRate } from "../../telemetry/checks"

const DAY = 86_400_000
const LOOKUP_ROWS = 20
/** Mails nobody received: refused, expired unsent (not one withdrawn for a newer mail), or bounced. */
const LOST_SQL = "(state = 'failed' OR (state = 'expired' AND COALESCE(last_error_code, '') <> 'SUPERSEDED') OR (state = 'suppressed' AND last_error_code = 'E_DELIVERY_FAILED'))"

const noSnapshots = { snapshots: async () => [], fetchImpl: fetch }

/** Signal card: a fault only under the same 5 % rules as the alerts, `attention` for single losses. */
export async function emailSignal(env: Env, now: number): Promise<{ state: "healthy" | "attention" | "degraded" | "unknown"; detail: string; lastAt: null; lost: number }> {
  const [r, failing, bouncing] = await Promise.all([
    env.DB.prepare(`SELECT COALESCE(SUM(${LOST_SQL}), 0) AS lost, COALESCE(SUM(state = 'sent'), 0) AS sent FROM email_outbox WHERE created_at >= ?`).bind(now - 7 * DAY).first<{ lost: number; sent: number }>(),
    emailFailureRate(env, now, noSnapshots),
    emailBounceRate(env, now, noSnapshots),
  ])
  const { lost, sent } = r ?? { lost: 0, sent: 0 }
  const detail = lost ? `${lost} email gagal atau terpental dari ${lost + sent} yang diproses.` : sent ? `${sent} email terkirim.` : "Belum ada email dalam 7 hari."
  return { state: failing || bouncing ? "degraded" : lost ? "attention" : sent ? "healthy" : "unknown", detail, lastAt: null, lost }
}

export async function emailSummary(db: D1Database, now: number) {
  const rows = await db
    .prepare("SELECT template_id AS template, state, last_error_code AS code, COUNT(*) AS n FROM email_outbox WHERE created_at >= ? GROUP BY template_id, state, last_error_code ORDER BY template_id, n DESC")
    .bind(now - 7 * DAY)
    .all<{ template: string; state: string; code: string | null; n: number }>()
  return { items: rows.results }
}

/** The reason is free text: an address or number typed there is redacted before it reaches the audit log. */
async function readAddress(c: OwnerCtx, b: Record<string, unknown>): Promise<{ hash: string; reason: string }> {
  const email = typeof b.email === "string" ? normalizeEmail(b.email) : ""
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(422, "INVALID_EMAIL", "Isi email yang valid.", { email: "Isi email yang valid." })
  return { hash: await emailHash(c.env.AUTH_SESSION_PEPPER, email), reason: redactString(requireReason(b.reason)) }
}
/** Enough to match two audit rows about one address, too short to be a lookup key. */
const prefix = (hash: string) => hash.slice(0, 12)

/** `Cek email seseorang`: what happened to the mails to one address. Audited before anything is read. */
export async function emailLookup(c: OwnerCtx, b: Record<string, unknown>) {
  const now = Date.now()
  const actorId = c.get("session").user.id
  const { hash, reason } = await readAddress(c, b)
  if (!(await hit(c.env.DB, `owner-email-lookup:${actorId}`, 10, 60_000, now)).allowed) throw new AppError(429, "RATE_LIMITED", "Terlalu banyak pencarian. Coba lagi sebentar lagi.")
  await auditStatement(c.env, { actorId, action: "email.lookup", targetType: "email", targetId: prefix(hash), reason, now }).run()
  const [rows, blocked] = await Promise.all([
    c.env.DB.prepare(
      `SELECT template_id AS template, state, last_error_code AS code, created_at AS createdAt, sent_at AS sentAt FROM email_outbox WHERE to_email_hash = ? ORDER BY created_at DESC LIMIT ${LOOKUP_ROWS}`,
    )
      .bind(hash)
      .all<{ template: string; state: string; code: string | null; createdAt: number; sentAt: number | null }>(),
    c.env.DB.prepare("SELECT created_at FROM email_suppressions WHERE to_email_hash = ?").bind(hash).first<{ created_at: number }>(),
  ])
  return { items: rows.results, blockedAt: blocked?.created_at ?? null }
}

/**
 * `Buka blokir alamat ini` (KONSOL-15): forgets our own block after a bounce and sends nothing; the next mail is tried
 * again and a new bounce blocks again. Once per address per 24 hours, so a dead mailbox cannot be mailed over and over.
 */
export async function releaseEmail(c: OwnerCtx, b: Record<string, unknown>) {
  const now = Date.now()
  const { hash, reason } = await readAddress(c, b)
  if (!(await c.env.DB.prepare("SELECT 1 FROM email_suppressions WHERE to_email_hash = ?").bind(hash).first())) throw new AppError(409, "EMAIL_NOT_BLOCKED", "Alamat ini tidak sedang diblokir.")
  const key = `email-release:${hash}`
  if (!(await hit(c.env.DB, key, 1, DAY, now)).allowed) throw new AppError(429, "RELEASE_LIMITED", "Blokir alamat ini sudah dibuka dalam 24 jam terakhir. Coba lagi besok.")
  try {
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM email_suppressions WHERE to_email_hash = ?").bind(hash),
      auditStatement(c.env, { actorId: c.get("session").user.id, action: "email.release", targetType: "email", targetId: prefix(hash), reason, now, onlyIfChanged: true }),
    ])
  } catch (err) {
    // Nothing was released: the one try of the day is still open.
    await clear(c.env.DB, key).run()
    throw err
  }
  return { released: true }
}
