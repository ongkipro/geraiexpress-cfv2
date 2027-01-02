// Outlet application → Super Admin approval → Mengantar seller provisioning (TASK-203, PR-01..03, DEC-203, spec 10
// §4.3). Approval needs recent TOTP + reason (route guard), activates `<slug>.geraimitra.com` (a D1 row, no Cloudflare call),
// migrates the tenant object, and enqueues exactly one `application_status` email IN THE SAME D1 batch as the state
// change. Provisioning never creates two sellers for one tenant: `externalUserId` = tenant id (idempotent at
// Mengantar), and an unknown outcome is resolved by reading back `sellers/list { externalUserId }`.
import { syncDirectory } from "../directory"
import { TENANT_SCHEMA_VERSION } from "@gx/db/tenant"
import { emit } from "@gx/telemetry"
import { listedSeller } from "../do/gerai-vault/credentials/rotation"
import { vaultFor } from "../do/gerai-vault/stub"
import type { OnboardingState } from "../do/gerai-vault/connection"
import { geraiName } from "@gx/domain/contacts"
import { validatePinpoint } from "@gx/domain/geo"
import { searchAreas } from "../couriers/areas"
import { enqueueEmailStatement } from "../email/outbox"
import { hit } from "../auth/throttle"
import { hostCache, platformHostOf } from "../host/lookup"
import { AppError } from "../http/envelope"
import { providerEnv } from "../lib/sandbox"
import { isPlatformRefusal, PLATFORM_CODES, resolvePartnerClient } from "../mengantar/factory"
import { quotaFor } from "../do/partner-quota"
import { platformPolicy, seedRulesOnApproval, syncDiscountsFromMengantar, verifyTenantDiscountsNow } from "../pricing/rules"

export const RESERVED_SLUGS = new Set([
  "www", "app", "api", "owner", "admin", "hq", "hooks", "relay", "custom", "mcp", "docs", "mail", "mengantar",
  "jne", "jnt", "sicepat", "spx", "pos", "lion", "sap", "paxel", "anteraja", "idexpress", "ninja", "tiki",
  "cname", "fallback", "probe", "staging", "static", "assets", "status", "demo",
])
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/

/** spec 06 §1: 3–30 chars, charset, reserved words, no `-stg` suffix. Returns an Indonesian problem or null. */
export function slugProblem(slug: string): string | null {
  if (!SLUG_RE.test(slug)) return "Alamat situs gerai 3–30 karakter: huruf kecil, angka, dan tanda hubung (tidak di awal/akhir)."
  if (RESERVED_SLUGS.has(slug)) return "Alamat situs gerai ini tidak dapat dipakai. Pilih nama lain."
  if (slug.endsWith("-stg")) return "Alamat situs gerai tidak boleh berakhiran -stg."
  if (slug.includes("--")) return "Alamat situs gerai tidak boleh memuat dua tanda hubung berurutan."
  return null
}

/**
 * Step 1 of `/daftar` asks this while the name is typed, so a taken address is caught before the account and OTP
 * (it used to surface only on submit, after the OTP, and send the applicant back to step 1). Advisory only: the submit
 * re-checks inside its batch. Slugs are public subdomains already, so availability reveals nothing new.
 */
export async function slugAvailability(env: Env, raw: string): Promise<{ available: boolean; message: string | null }> {
  const slug = raw.trim().toLowerCase()
  const problem = slugProblem(slug)
  if (problem) return { available: false, message: problem }
  const taken = await env.DB.prepare("SELECT 1 FROM tenants WHERE slug = ?").bind(slug).first()
  return taken ? { available: false, message: "Alamat situs gerai sudah dipakai. Pilih nama lain." } : { available: true, message: null }
}

const PHONE_RE = /^(?:\+?62|0)8\d{8,12}$/
export const normalizePhone = (raw: string) => raw.replace(/[\s\-().]/g, "")

export interface OutletInput {
  name: string
  picName: string
  picPhone: string
  areaId: string
  areaLabel: string
  streetAddress: string
  postalCode?: string | null
  latitude?: number | null
  longitude?: number | null
  /** The applicant ticked `Gerai Terdekat` (DEC-404). */
  listed?: boolean
}

export interface ApplicationInput {
  slug: unknown
  businessName: unknown
  contactWhatsapp: unknown
  sellerEmail: unknown
  outlet: unknown
  consentMengantar: unknown
  /** Optional tick: show this gerai on `/gerai-terdekat`. */
  showInDirectory?: unknown
}

function str(v: unknown, field: string, max: number, label: string): string {
  const s = typeof v === "string" ? v.trim() : ""
  if (!s || s.length > max) throw new AppError(422, "INVALID_FIELD", `${label} wajib diisi (maksimal ${max} karakter).`, { [field]: `${label} wajib diisi.` })
  return s
}

/** A gerai name under the one rule of `@gx/domain/contacts`, stored the way the rule reads it. */
function nameOf(v: unknown, field: "businessName" | "outletName"): string {
  const r = geraiName(v)
  if (!r.ok) throw new AppError(422, "INVALID_FIELD", r.message, { [field]: r.message })
  return r.name
}

/** Partner `register` refuses an email over 254 characters (Partner docs v2.0.0): reject it here, not after approval. */
function sellerEmailOf(raw: unknown): string {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : ""
  if (email.length > 254 || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/.test(email)) throw new AppError(422, "INVALID_EMAIL", "Email akun Mengantar tidak valid.", { sellerEmail: "Gunakan email yang Anda baca." })
  return email
}

function picPhoneOf(raw: unknown): string {
  const picPhone = normalizePhone(typeof raw === "string" ? raw : "")
  if (!PHONE_RE.test(picPhone)) throw new AppError(422, "INVALID_PHONE", "Nomor HP penanggung jawab tidak valid.", { picPhone: "Contoh: 0812xxxxxxxx" })
  return picPhone
}

function requireConsent(v: unknown): void {
  if (v !== true) throw new AppError(422, "CONSENT_REQUIRED", "Setujui pembuatan akun Mengantar atas nama gerai Anda.", { consentMengantar: "Wajib disetujui." })
}

export function validateApplication(input: ApplicationInput): { slug: string; businessName: string; contactWhatsapp: string; sellerEmail: string; outlet: OutletInput } {
  const slug = typeof input.slug === "string" ? input.slug.trim().toLowerCase() : ""
  const sp = slugProblem(slug)
  if (sp) throw new AppError(422, "INVALID_SLUG", sp, { slug: sp })
  const businessName = nameOf(input.businessName, "businessName")
  const wa = normalizePhone(typeof input.contactWhatsapp === "string" ? input.contactWhatsapp : "")
  if (!PHONE_RE.test(wa)) throw new AppError(422, "INVALID_PHONE", "Nomor WhatsApp harus nomor HP Indonesia (08…).", { contactWhatsapp: "Contoh: 0812xxxxxxxx" })
  const email = sellerEmailOf(input.sellerEmail)
  const o = (input.outlet ?? {}) as Record<string, unknown>
  const areaId = typeof o.areaId === "string" ? o.areaId : ""
  // PR-01: submission is blocked until the pickup area resolved against Mengantar address search (24-hex id).
  if (!/^[0-9a-f]{24}$/.test(areaId)) throw new AppError(422, "AREA_REQUIRED", "Pilih kelurahan/kecamatan titik jemput dari hasil pencarian.", { areaId: "Cari lalu pilih wilayah titik jemput." })
  const picPhone = picPhoneOf(o.picPhone)
  requireConsent(input.consentMengantar)
  const pin = validatePinpoint(o.latitude, o.longitude)
  if (!pin.ok) throw new AppError(422, "INVALID_PINPOINT", pin.message, pin.errors)
  // The same rule as Pengaturan › Profil (`do/gerai-vault/settings`): empty or five digits.
  const postalCode = o.postalCode === "" || o.postalCode == null ? null : String(o.postalCode)
  if (postalCode !== null && !/^\d{5}$/.test(postalCode)) throw new AppError(422, "INVALID_FIELD", "Kode pos harus 5 angka.", { postalCode: "Kode pos 5 angka." })
  return {
    slug,
    businessName,
    contactWhatsapp: wa,
    sellerEmail: email,
    outlet: {
      // Pengaturan › Profil shows and edits this one as `Nama gerai`: the same rule as the name above.
      name: o.name == null ? businessName : nameOf(o.name, "outletName"),
      picName: str(o.picName, "picName", 80, "Nama penanggung jawab"),
      picPhone,
      areaId,
      areaLabel: str(o.areaLabel, "areaLabel", 200, "Wilayah"),
      streetAddress: str(o.streetAddress, "streetAddress", 300, "Alamat lengkap"),
      postalCode,
      latitude: pin.latitude,
      longitude: pin.longitude,
      listed: input.showInDirectory !== false,
    },
  }
}

/**
 * Owner submits (or re-submits after a rejection) the application; creates the tenant in `pending_review`.
 * `notifyReview: false` leaves out the "under review" emails: `registerGerai` activates the gerai right away (DEC-264).
 */
export async function submitApplication(env: Env, userId: string, input: ApplicationInput, now: number, origin?: string, opts: { notifyReview?: boolean } = {}): Promise<{ tenantId: string; applicationId: string; submittedAt: number; resubmitted: boolean }> {
  const v = validateApplication(input)
  const exists = () => new AppError(409, "APPLICATION_EXISTS", "Pengajuan Anda sudah dikirim. Pantau statusnya di halaman Status Pendaftaran.")
  const own = await env.DB.prepare("SELECT a.id, a.tenant_id, a.state, a.submitted_at FROM tenant_applications a WHERE a.applicant_user_id = ? ORDER BY a.created_at DESC LIMIT 1").bind(userId).first<{ id: string; tenant_id: string; state: string; submitted_at: number }>()
  // Only a rejected application can be sent again; any other state (submitted, approved, a legacy draft) is final here.
  if (own && own.state !== "rejected") throw exists()
  // A member of another gerai (an invited Kasir, say) registers a new gerai with its own email, never inside this
  // account (TASK-739 review: the session would otherwise move to the new tenant).
  const member = await env.DB.prepare("SELECT 1 FROM tenant_members WHERE user_id = ? AND status = 'active' AND tenant_id IS NOT ?").bind(userId, own?.tenant_id ?? null).first()
  const elsewhere = () => new AppError(409, "ALREADY_MEMBER", "Akun ini sudah tergabung di gerai lain. Daftarkan gerai baru dengan email lain.")
  if (member) throw elsewhere()
  // The stored label is the one Mengantar's search gives for the id, never the text the client sent.
  v.outlet.areaLabel = await verifyArea(env, v.outlet.areaId, v.outlet.areaLabel, (input.outlet as { areaQuery?: unknown } | undefined)?.areaQuery)
  const slugOwner = await env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(v.slug).first<{ id: string }>()
  if (slugOwner && slugOwner.id !== own?.tenant_id) throw new AppError(409, "SLUG_TAKEN", "Alamat situs gerai sudah dipakai. Pilih nama lain.", { slug: "Sudah dipakai." })
  const tenantId = own?.tenant_id ?? crypto.randomUUID()
  const applicationId = own?.id ?? crypto.randomUUID()
  const stmts: D1PreparedStatement[] = []
  if (!own) {
    stmts.push(
      // One application per account, decided inside the batch: of two submits sent at once (two tabs, a double click
      // with different slugs) only the first inserts a tenant; the rest find the applicant already there and insert
      // nothing. The same for an invitation accepted since the read above, which is only the friendly early answer.
      env.DB.prepare(
        `INSERT INTO tenants (id, slug, name, status, owner_user_id, contact_whatsapp, created_at, updated_at)
         SELECT ?1, ?2, ?3, 'pending_review', ?4, ?5, ?6, ?6 WHERE NOT EXISTS (SELECT 1 FROM tenant_applications WHERE applicant_user_id = ?4) AND NOT EXISTS (SELECT 1 FROM tenant_members WHERE user_id = ?4 AND status = 'active')`,
      ).bind(tenantId, v.slug, v.businessName, userId, v.contactWhatsapp, now),
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) SELECT ?1, ?2, 'gerai_admin', 'active', ?3 WHERE EXISTS (SELECT 1 FROM tenants WHERE id = ?1)").bind(tenantId, userId, now),
      env.DB.prepare(
        `INSERT INTO tenant_applications (id, tenant_id, applicant_user_id, state, business_name, contact_whatsapp, seller_email, outlet_json, consent_mengantar_at, submitted_at, created_at, updated_at)
         SELECT ?1, ?2, ?3, 'submitted', ?4, ?5, ?6, ?7, ?8, ?8, ?8, ?8 WHERE EXISTS (SELECT 1 FROM tenants WHERE id = ?2)`,
      ).bind(applicationId, tenantId, userId, v.businessName, v.contactWhatsapp, v.sellerEmail, JSON.stringify(v.outlet), now),
    )
  } else {
    stmts.push(
      // Bound to the rejected version that was read (`submitted_at`): a second re-submit sent at once changes nothing.
      env.DB.prepare("UPDATE tenants SET slug = ?, name = ?, contact_whatsapp = ?, status = 'pending_review', updated_at = ? WHERE id = ? AND (SELECT state || ':' || submitted_at FROM tenant_applications WHERE id = ?) = ?").bind(v.slug, v.businessName, v.contactWhatsapp, now, tenantId, applicationId, `rejected:${own.submitted_at}`),
      env.DB.prepare(
        // `submitted_at` is the version of an application: it must move even when two re-submits share a millisecond.
        "UPDATE tenant_applications SET state = 'submitted', business_name = ?, contact_whatsapp = ?, seller_email = ?, outlet_json = ?, consent_mengantar_at = ?, submitted_at = MAX(?, submitted_at + 1), decided_at = NULL, decided_by = NULL, decision_reason = NULL, updated_at = ? WHERE id = ? AND state = 'rejected' AND submitted_at = ?",
      ).bind(v.businessName, v.contactWhatsapp, v.sellerEmail, JSON.stringify(v.outlet), now, now, now, applicationId, own.submitted_at),
    )
  }
  // The owner's session now works for this tenant (status page) — only when this call's application is the stored one.
  stmts.push(env.DB.prepare("UPDATE sessions SET active_tenant_id = ?1 WHERE user_id = ?2 AND host_context = 'app' AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM tenant_applications WHERE id = ?3 AND tenant_id = ?1)").bind(tenantId, userId, applicationId))

  // Confirmation email to applicant + notification email to active Super Admins in the same D1 batch.
  // Statement 0 is the transition (the tenant insert, or the rejected tenant going back to review): a concurrent
  // submit that lost changes no row and gets the same answer as a late one. Emails follow only a transition that won.
  const res = await env.DB.batch(stmts).catch((err: unknown) => {
    // Two accounts sent the same slug at once: the second insert meets the unique slug.
    if (err instanceof Error && /UNIQUE constraint failed: tenants\.slug/.test(err.message)) throw new AppError(409, "SLUG_TAKEN", "Alamat situs gerai sudah dipakai. Pilih nama lain.", { slug: "Sudah dipakai." })
    throw err
  })
  if ((res[0]?.meta.changes ?? 0) !== 1) throw own || (await env.DB.prepare("SELECT 1 FROM tenant_applications WHERE applicant_user_id = ?").bind(userId).first()) ? exists() : elsewhere()
  const submittedAt = own ? Math.max(now, own.submitted_at + 1) : now
  if (opts.notifyReview !== false) {
    const mails = await reviewMails(env, { applicationId, version: submittedAt, userId, businessName: v.businessName, slug: v.slug, areaLabel: v.outlet.areaLabel, now, origin })
    if (mails.length) await env.DB.batch(mails)
  }
  return { tenantId, applicationId, submittedAt, resubmitted: Boolean(own) }
}

/**
 * PR-01 on the server: the pickup area must be one Mengantar's address search returns. The id is looked up in the
 * search the picker made (`areaQuery`), then in searches for the label's own leading parts (a form prefilled from a
 * rejected application has no query). Returns Mengantar's label for that id; an id no search returns, or a search
 * outage, refuses the submission.
 */
async function verifyArea(env: Env, areaId: string, areaLabel: string, areaQuery: unknown): Promise<string> {
  // The combined queries come first for a label without a query: a single common name ("Sukamaju", "Barat") can
  // return more areas than the search keeps, and the picker itself searches "kelurahan kecamatan" / "kecamatan kota".
  const parts = areaLabel.split(",").map((x) => x.trim()).filter(Boolean)
  const tries = [typeof areaQuery === "string" ? areaQuery : "", parts.slice(0, 2).join(" "), parts.slice(1, 3).join(" "), ...parts.slice(0, 2)].map((x) => x.trim()).filter((x, i, all) => x.length >= 3 && all.indexOf(x) === i)
  for (const q of tries) {
    const found = (await searchAreas(env, q)).items.find((i) => i.id === areaId)
    if (found) return found.label
  }
  throw new AppError(422, "AREA_REQUIRED", "Pilih kelurahan/kecamatan titik jemput dari hasil pencarian.", { areaId: "Cari lalu pilih wilayah titik jemput." })
}

/** The "under review" emails: a receipt to the applicant and a notice to every active Super Admin (`active`: the notice only, worded as a new active gerai). */
async function reviewMails(env: Env, a: { applicationId: string; version: number; userId: string; businessName: string; slug: string; areaLabel: string; now: number; origin?: string; active?: boolean; onlyIf?: { sql: string; params: unknown[] } }): Promise<D1PreparedStatement[]> {
  const { applicationId, userId, now, origin } = a
  const v = { businessName: a.businessName, slug: a.slug, outlet: { areaLabel: a.areaLabel } }
  const stmts: D1PreparedStatement[] = []
  const baseAppOrigin = origin ?? (env.GX_ENV === "staging" ? `https://app-staging.${env.PLATFORM_APEX}` : env.GX_ENV === "local" ? `http://app.${env.PLATFORM_APEX}:8787` : `https://app.${env.PLATFORM_APEX}`)
  const baseOwnerOrigin = baseAppOrigin.replace("://app-staging.", "://owner-staging.").replace("://app.", "://owner.")
  const applicant = await env.DB.prepare("SELECT email FROM users WHERE id = ? AND status = 'active'").bind(userId).first<{ email: string }>()
  // An active gerai gets the approval email from `approveApplication` instead of a receipt.
  if (applicant?.email && !a.active) {
    const receiptMail = await enqueueEmailStatement(env, {
      // Keyed by the application version: a second attempt (the cron after a crash) adds nothing.
      id: `app-submit:${applicationId}:${a.version}`,
      templateId: "application_submitted",
      toEmail: applicant.email,
      vars: { outletName: v.businessName, slug: platformHostOf(env, v.slug), link: `${baseAppOrigin}/daftar/status` },
      expiresAt: now + 7 * 24 * 3600_000,
      now,
      ...(a.onlyIf ? { onlyIf: a.onlyIf } : {}),
    })
    stmts.push(receiptMail.statement)
  }
  const admins = await env.DB.prepare("SELECT u.email FROM super_admins s JOIN users u ON u.id = s.user_id WHERE s.status = 'active' AND u.status = 'active' LIMIT 10").all<{ email: string }>()
  for (const [idx, adm] of admins.results.entries()) {
    const adminMail = await enqueueEmailStatement(env, {
      id: `${a.active ? "admin-active" : "admin-new-app"}:${applicationId}:${a.version}:${idx}`,
      templateId: "admin_new_application",
      toEmail: adm.email,
      vars: { outletName: v.businessName, slug: platformHostOf(env, v.slug), areaLabel: v.outlet.areaLabel, link: a.active ? `${baseOwnerOrigin}/gerai/${v.slug}` : `${baseOwnerOrigin}/gerai/pengajuan/${applicationId}`, ...(a.active ? { active: true } : {}) },
      expiresAt: now + 7 * 24 * 3600_000,
      now,
      ...(a.onlyIf ? { onlyIf: a.onlyIf } : {}),
    })
    stmts.push(adminMail.statement)
  }
  return stmts
}

/** Why a gerai was activated without a Super Admin decision (audit reason and `decision_reason`). */
export const AUTO_APPROVE_REASON = "Aktif otomatis saat pendaftaran: verifikasi seller dilakukan Mengantar (DEC-264)"

/**
 * Registration without a review queue (DEC-264): the application is recorded and approved by the system in the same
 * request, so the gerai is active when the form returns; Mengantar verifies the seller on its side. Two cases stay in
 * the Super Admin queue with the usual emails: a re-submission after a rejection (a human said no once), and an
 * activation that failed before the application was decided.
 */
export async function registerGerai(env: Env, userId: string, input: ApplicationInput, now: number, origin: string): Promise<{ tenantId: string; applicationId: string; state: "approved" | "submitted" }> {
  const res = await submitApplication(env, userId, input, now, origin, { notifyReview: false })
  const queue = async () => {
    // A Super Admin may have decided it meanwhile: the review emails follow only an application still waiting, and
    // they are keyed by its version, so this and the cron (`notifyQueuedApplications`) never send them twice.
    const a = await loadApplication(env, res.applicationId)
    if (a.state === "submitted") await queueReviewMails(env, a, now, origin)
    return { tenantId: res.tenantId, applicationId: res.applicationId, state: a.state === "approved" ? ("approved" as const) : ("submitted" as const) }
  }
  if (res.resubmitted) return queue()
  try {
    // Bound to the version this call stored: a rejection and re-submission in between is never activated from here.
    await approveApplication(env, { applicationId: res.applicationId, version: res.submittedAt, actorId: null, reason: AUTO_APPROVE_REASON, origin, now })
  } catch (err) {
    // Decided already (storage or seller setup failed after the approval batch): the gerai is active and those steps
    // retry from Detail Gerai and `retryStuckOnboarding` (cron). Not decided: a person reviews it.
    console.error("AUTO_APPROVE_FAILED", err instanceof AppError ? err.code : err instanceof Error ? err.name : "unknown")
    if ((await loadApplication(env, res.applicationId)).state !== "approved") return queue()
  }
  return { tenantId: res.tenantId, applicationId: res.applicationId, state: "approved" }
}

async function queueReviewMails(env: Env, a: AppRow, now: number, origin?: string) {
  // Checked again when the rows are written: an application decided or re-submitted in between gets no stale email.
  const onlyIf = { sql: "(SELECT state || ':' || submitted_at FROM tenant_applications WHERE id = ?8) = ?9", params: [a.id, `submitted:${a.submitted_at}`] }
  const mails = await reviewMails(env, { applicationId: a.id, version: a.submitted_at, userId: a.applicant_user_id, businessName: a.business_name, slug: a.slug, areaLabel: (JSON.parse(a.outlet_json) as OutletInput).areaLabel, now, origin, onlyIf })
  if (mails.length) await env.DB.batch(mails)
}

/**
 * Cron: an application that waits for a person but whose review emails were never stored (the isolate stopped between
 * the submit batch and the emails) gets them here. Same ids as the request path, so nothing is sent twice.
 */
export async function notifyQueuedApplications(env: Env, now: number): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT a.id FROM tenant_applications a WHERE a.state = 'submitted' AND a.submitted_at < ?1
       AND NOT EXISTS (SELECT 1 FROM email_outbox e WHERE e.id = 'app-submit:' || a.id || ':' || a.submitted_at) ORDER BY a.submitted_at LIMIT 5`,
  )
    .bind(now - 2 * 60_000)
    .all<{ id: string }>()
  for (const r of rows.results) await queueReviewMails(env, await loadApplication(env, r.id), now).catch(() => console.error("REVIEW_MAILS_FAILED"))
  return rows.results.length
}

interface AppRow {
  id: string
  tenant_id: string
  applicant_user_id: string
  state: string
  business_name: string
  contact_whatsapp: string
  seller_email: string
  outlet_json: string
  slug: string
  applicant_email: string
  submitted_at: number
}

async function loadApplication(env: Env, applicationId: string): Promise<AppRow> {
  const a = await env.DB.prepare(
    `SELECT a.id, a.tenant_id, a.applicant_user_id, a.state, a.business_name, a.contact_whatsapp, a.seller_email, a.outlet_json, a.submitted_at, t.slug, u.email AS applicant_email
     FROM tenant_applications a JOIN tenants t ON t.id = a.tenant_id JOIN users u ON u.id = a.applicant_user_id WHERE a.id = ?`,
  )
    .bind(applicationId)
    .first<AppRow>()
  if (!a) throw new AppError(404, "APPLICATION_NOT_FOUND", "Pengajuan tidak ditemukan.")
  return a
}

/** The decision was made on an older version than the stored one (`submitted_at`): the applicant re-submitted. */
const changed = () => new AppError(409, "APPLICATION_CHANGED", "Pengajuan ini sudah diperbarui pemohon. Muat ulang halaman lalu periksa lagi.")

/**
 * A decision withdraws the "under review" emails of that version that are still waiting or being sent (a send that
 * fails is not queued again, see the mailer), so the applicant never reads "sedang ditinjau" after the decision. One
 * already on its way to the provider cannot be recalled. Same guard as the transition.
 */
function withdrawReviewMails(env: Env, applicationId: string, version: number, nonce: string) {
  return env.DB.prepare(
    `UPDATE email_outbox SET state = 'expired', payload_encrypted = NULL, to_email_encrypted = NULL, lease_until = NULL, last_error_code = 'SUPERSEDED'
     WHERE state IN ('queued', 'sending') AND (id = ?1 OR instr(id, ?2) = 1) AND (SELECT decision_nonce FROM tenant_applications WHERE id = ?3) = ?4`,
  ).bind(`app-submit:${applicationId}:${version}`, `admin-new-app:${applicationId}:${version}:`, applicationId, nonce)
}

/** Audit row written only when THIS call decided the application (same guard as the transition). */
function auditStmt(env: Env, actorId: string | null, action: string, tenantId: string, reason: string, now: number, applicationId: string, nonce: string) {
  return env.DB.prepare(
    `INSERT INTO audit_logs (id, at, actor_type, actor_id, tenant_id, action, target_type, target_id, reason)
     SELECT ?1, ?2, ?9, ?3, ?4, ?5, 'tenant', ?4, ?6
     WHERE (SELECT decision_nonce FROM tenant_applications WHERE id = ?7) = ?8`,
  ).bind(crypto.randomUUID(), now, actorId, tenantId, action, reason, applicationId, nonce, actorId === null ? "system" : "super_admin")
}

/**
 * Approve: in ONE D1 batch the application becomes approved, the tenant active, `<slug>.geraimitra.com` active, the email
 * enqueued and the audit written — guarded so a second call (double click, mailer retry) changes nothing.
 * Then the tenant object is migrated and the seller provisioned (outside the batch: external call).
 * `actorId: null` is the system activating a gerai at registration (DEC-264): audited as `system`, no `decided_by`.
 */
export async function approveApplication(env: Env, input: { applicationId: string; version: number; actorId: string | null; reason: string; origin: string; now: number }) {
  const a = await loadApplication(env, input.applicationId)
  if (a.state !== "submitted") throw new AppError(409, "APPLICATION_NOT_PENDING", "Pengajuan ini sudah diputuskan.")
  if (a.submitted_at !== input.version) throw changed()
  // A per-call nonce identifies THIS call's transition inside the batch: a concurrent or repeated approve (even by the
  // same admin in the same millisecond) matches zero rows, so nothing below it (host, email, audit) happens twice.
  const nonce = crypto.randomUUID()
  const thisCall = { sql: "(SELECT decision_nonce FROM tenant_applications WHERE id = ?8) = ?9", params: [a.id, nonce] }
  const mail = await enqueueEmailStatement(env, {
    // One decision email per submission even if two decisions race in the same millisecond (PK dedupe).
    id: `app-decision:${a.id}:${a.submitted_at}`,
    templateId: "application_status",
    toEmail: a.applicant_email,
    vars: { outletName: a.business_name, decision: "approved", link: `${appOrigin(input.origin)}/`, slug: platformHostOf(env, a.slug) },
    expiresAt: input.now + 7 * 24 * 3600_000,
    now: input.now,
    onlyIf: thisCall,
  })
  // DEC-264: a gerai activated by the system tells the Super Admins in the same batch as the activation.
  const notices = input.actorId === null ? await reviewMails(env, { applicationId: a.id, version: a.submitted_at, userId: a.applicant_user_id, businessName: a.business_name, slug: a.slug, areaLabel: (JSON.parse(a.outlet_json) as OutletInput).areaLabel, now: input.now, origin: input.origin, active: true, onlyIf: thisCall }) : []
  const policy = await platformPolicy(env.DB)
  const res = await env.DB.batch([
    // `submitted_at` is the version that was read: a decision never lands on a re-submission made in between.
    env.DB.prepare("UPDATE tenant_applications SET state = 'approved', decided_at = ?1, decided_by = ?2, decision_reason = ?3, decision_nonce = ?5, updated_at = ?1 WHERE id = ?4 AND state = 'submitted' AND submitted_at = ?6").bind(input.now, input.actorId, input.reason, a.id, nonce, input.version),
    env.DB.prepare("UPDATE tenants SET status = 'active', approved_at = ?1, masking_daily_quota = COALESCE(masking_daily_quota, 20), routing_version = routing_version + 1, updated_at = ?1 WHERE id = ?2 AND (SELECT decision_nonce FROM tenant_applications WHERE id = ?3) = ?4").bind(input.now, a.tenant_id, a.id, nonce),
    env.DB.prepare(
      `INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at, activated_at)
       SELECT ?1, ?2, 'platform_subdomain', 'primary', 'active', ?3, ?3 WHERE (SELECT decision_nonce FROM tenant_applications WHERE id = ?4) = ?5
       ON CONFLICT(hostname) DO UPDATE SET state = 'active', activated_at = ?3`,
    ).bind(platformHostOf(env, a.slug), a.tenant_id, input.now, a.id, nonce),
    mail.statement,
    ...notices,
    withdrawReviewMails(env, a.id, input.version, nonce),
    auditStmt(env, input.actorId, "tenant.approve", a.tenant_id, input.reason, input.now, a.id, nonce),
    // The onboarding row exists from the approval on, so a crash after this batch is always retryable.
    env.DB.prepare(
      `INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, last_error_code, updated_at)
       SELECT ?1, ?2, 'registration_pending', NULL, ?1, NULL, ?3 WHERE (SELECT decision_nonce FROM tenant_applications WHERE id = ?4) = ?5
       ON CONFLICT(tenant_id) DO NOTHING`,
    ).bind(a.tenant_id, providerEnv(env), input.now, a.id, nonce),
    // TASK-207 / DEC-258: every active service starts at the courier target default (25% regulars, 10% pos), `Belum diterapkan`.
    seedRulesOnApproval(env, { tenantId: a.tenant_id, applicationId: a.id, nonce, now: input.now, defaultBps: policy.defaultBps }),
  ])
  if ((res[0]?.meta.changes ?? 0) !== 1) throw new AppError(409, "APPLICATION_NOT_PENDING", "Pengajuan ini sudah diputuskan.")
  hostCache.clear()
  const migrated = await vaultFor(env, a.tenant_id).migrate(a.tenant_id)
  if (!migrated.ok) throw new AppError(500, "TENANT_MIGRATION_FAILED", "Penyimpanan gerai gagal disiapkan. Coba lagi dari halaman gerai.")
  // The application's pickup point becomes the default outlet (quote origin, labels, pickup, mini-site WhatsApp).
  const o = JSON.parse(a.outlet_json) as OutletInput
  const outlet = await vaultFor(env, a.tenant_id).upsertDefaultOutlet(a.tenant_id, { name: o.name, whatsapp: a.contact_whatsapp, picName: o.picName, picPhone: o.picPhone, areaId: o.areaId, areaLabel: o.areaLabel, street: o.streetAddress, postalCode: o.postalCode ?? null, latitude: o.latitude ?? null, longitude: o.longitude ?? null }, input.now)
  if (!outlet.ok) throw new AppError(500, "TENANT_NOT_READY", "Titik jemput gerai gagal disimpan. Coba lagi dari halaman gerai.")
  await recordListing(env, a.tenant_id, o, input.now)
  const provisioning = await provisionSeller(env, { tenantId: a.tenant_id, name: a.business_name, email: a.seller_email, contactWhatsapp: a.contact_whatsapp, outlet: o, now: input.now })
  return { tenantId: a.tenant_id, slug: a.slug, provisioning }
}

/** Never stops an activation: the owner finds the same switch in Situs Gerai. */
async function recordListing(env: Env, tenantId: string, outlet: OutletInput, now: number): Promise<void> {
  await vaultFor(env, tenantId).listAtRegistration(tenantId, outlet.listed !== false, now).then(() => syncDirectory(env, tenantId)).catch(() => console.error("DIRECTORY_SYNC_FAILED"))
}

const appOrigin = (ownerOrigin: string) => ownerOrigin.replace("://owner-staging.", "://app-staging.").replace("://owner.", "://app.")

export async function rejectApplication(env: Env, input: { applicationId: string; version: number; actorId: string; reason: string; origin: string; now: number }) {
  const a = await loadApplication(env, input.applicationId)
  if (a.state !== "submitted") throw new AppError(409, "APPLICATION_NOT_PENDING", "Pengajuan ini sudah diputuskan.")
  if (a.submitted_at !== input.version) throw changed()
  const nonce = crypto.randomUUID()
  const thisCall = { sql: "(SELECT decision_nonce FROM tenant_applications WHERE id = ?8) = ?9", params: [a.id, nonce] }
  const mail = await enqueueEmailStatement(env, {
    // One decision email per submission even if two decisions race in the same millisecond (PK dedupe).
    id: `app-decision:${a.id}:${a.submitted_at}`,
    templateId: "application_status",
    toEmail: a.applicant_email,
    vars: { outletName: a.business_name, decision: "rejected", reason: input.reason, link: `${appOrigin(input.origin)}/daftar` },
    expiresAt: input.now + 7 * 24 * 3600_000,
    now: input.now,
    onlyIf: thisCall,
  })
  const res = await env.DB.batch([
    env.DB.prepare("UPDATE tenant_applications SET state = 'rejected', decided_at = ?1, decided_by = ?2, decision_reason = ?3, decision_nonce = ?5, updated_at = ?1 WHERE id = ?4 AND state = 'submitted' AND submitted_at = ?6").bind(input.now, input.actorId, input.reason, a.id, nonce, input.version),
    env.DB.prepare("UPDATE tenants SET status = 'draft_application', updated_at = ?1 WHERE id = ?2 AND (SELECT decision_nonce FROM tenant_applications WHERE id = ?3) = ?4").bind(input.now, a.tenant_id, a.id, nonce),
    mail.statement,
    withdrawReviewMails(env, a.id, input.version, nonce),
    auditStmt(env, input.actorId, "tenant.reject", a.tenant_id, input.reason, input.now, a.id, nonce),
  ])
  if ((res[0]?.meta.changes ?? 0) !== 1) throw new AppError(409, "APPLICATION_NOT_PENDING", "Pengajuan ini sudah diputuskan.")
  return { tenantId: a.tenant_id }
}

// -------------------------------------------------------------------------------------------------------------
// Seller provisioning (PR-02): never two sellers per tenant; unknown outcome → read-back; 409 → BYOK.

async function mirror(env: Env, tenantId: string, state: OnboardingState, sellerId: string | null, code: string | null, now: number) {
  await env.DB.prepare(
    `INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, last_error_code, updated_at) VALUES (?1, ?2, ?3, ?4, ?1, ?5, ?6)
     ON CONFLICT(tenant_id) DO UPDATE SET onboarding_state = excluded.onboarding_state, seller_id = COALESCE(excluded.seller_id, tenant_onboarding.seller_id), last_error_code = excluded.last_error_code, updated_at = excluded.updated_at`,
  )
    .bind(tenantId, providerEnv(env), state, sellerId, code, now)
    .run()
}

/**
 * One seller-setup attempt per gerai at a time (the approval, Detail Gerai, the cron and the owner's own key can all
 * start one): a D1 lock that expires after 5 minutes — at most twelve Partner calls (ten are list pages) and the discount probe at 15 s each, 35 s for the registration, stay
 * well under it — and is released by its holder only (`locked_until` is the holder's token, so an attempt that
 * outlived its lock never frees the next one). A second caller changes nothing.
 */
const BUSY = "ATTEMPT_IN_PROGRESS"
async function attempt<T>(env: Env, tenantId: string, fn: () => Promise<T>): Promise<T | { state: OnboardingState; code: typeof BUSY }> {
  const key = `onboarding-attempt:${tenantId}`
  const at = Date.now()
  const token = at + 300_000 + crypto.getRandomValues(new Uint16Array(1))[0]! % 1000
  const got = await env.DB.prepare(
    `INSERT INTO auth_throttle (key, count, window_started_at, locked_until) VALUES (?1, 0, ?2, ?3)
     ON CONFLICT(key) DO UPDATE SET locked_until = ?3, window_started_at = ?2 WHERE auth_throttle.locked_until IS NULL OR auth_throttle.locked_until <= ?2 RETURNING key`,
  )
    .bind(key, at, token)
    .first()
  if (!got) {
    const cur = await env.DB.prepare("SELECT onboarding_state FROM tenant_onboarding WHERE tenant_id = ?").bind(tenantId).first<{ onboarding_state: OnboardingState }>()
    return { state: cur?.onboarding_state ?? "registration_pending", code: BUSY }
  }
  try {
    return await fn()
  } finally {
    await env.DB.prepare("UPDATE auth_throttle SET locked_until = NULL WHERE key = ? AND locked_until = ?").bind(key, token).run().catch(() => undefined)
  }
}
/** True when an attempt did not run because another one holds the gerai. */
export const attemptBusy = (r: { code?: string } | null): boolean => r?.code === BUSY

/**
 * The tenant object already holds an outcome (connected, or an answer from Mengantar that a person has to act on).
 * Its D1 copy is written after the object, so one failed write leaves D1 behind (status page, finance cron) and the
 * cron would ask Mengantar again: bring D1 level here instead, which is where the cron lands for such a gerai.
 */
const SETTLED = new Set<OnboardingState>(["connected", "byok_connected", "existing_account_required", "provider_restricted"])
async function settled(env: Env, tenantId: string, state: OnboardingState, sellerId: string | null, now: number): Promise<{ state: OnboardingState }> {
  await env.DB.prepare(
    "UPDATE tenant_onboarding SET onboarding_state = ?1, seller_id = CASE WHEN ?1 = 'byok_connected' THEN NULL ELSE COALESCE(?4, seller_id) END, last_error_code = CASE WHEN ?1 IN ('connected', 'byok_connected') THEN NULL ELSE COALESCE(last_error_code, 'SEE_TENANT') END, updated_at = ?2 WHERE tenant_id = ?3 AND onboarding_state <> ?1",
  )
    .bind(state, now, tenantId, sellerId)
    .run()
  return { state }
}

/** What an owner whose account is not connected yet can expect (never the provider code itself). */
export type ConnectWait = "retrying" | "daily_limit" | "platform" | "name" | "support"
export function connectWait(state: string | null, code: string | null): ConnectWait | null {
  if ((state !== "registration_pending" && state !== "registration_unknown") || refusedField(state, code)) return null
  if (isPlatformRefusal(code)) return "platform"
  if (state === "registration_pending" && code === "INVALID_NAME") return "name"
  if (code === "DAILY_REGISTRATION_LIMIT") return "daily_limit"
  return autoRetried(state, code) ? "retrying" : "support"
}

/**
 * A Partner call has just been accepted, so whatever refused the platform is repaired: every registration it stopped
 * may be tried again by the cron (a refused call created nothing). While the platform is refused nothing is polled per
 * gerai; the daily seller refresh and the console's connection test are the calls that find out.
 */
export async function releasePlatformRefusals(env: Env): Promise<number> {
  const r = await env.DB.prepare(`UPDATE tenant_onboarding SET last_error_code = NULL WHERE onboarding_state IN ('registration_pending', 'registration_unknown') AND ${PLATFORM_SQL}`).run()
  return r.meta.changes ?? 0
}
const PLATFORM_SQL = `(last_error_code IN (${PLATFORM_CODES.map((c) => `'${c}'`).join(", ")}) OR last_error_code GLOB 'HTTP_3[0-9][0-9]')`

/** Codes after which a pending registration is tried again without a person: nothing reached Mengantar, or nothing was found there. */
const AUTO_RETRY_CODES = ["RATE_LIMITED", "DAILY_REGISTRATION_LIMIT", "NOT_FOUND_ON_READBACK", "REGISTER_IN_FLIGHT"]
/** What the status page may promise: true when the cron will try again, false when a person has to act. */
export const autoRetried = (state: string | null, code: string | null): boolean =>
  (state === "registration_unknown" && !isPlatformRefusal(code)) || (state === "registration_pending" && (code === null || AUTO_RETRY_CODES.includes(code) || code.startsWith("relay_")))

type SellerInput = { tenantId: string; name: string; email: string; contactWhatsapp?: string | null; outlet: OutletInput; now: number }
export const provisionSeller = (env: Env, input: SellerInput): Promise<{ state: OnboardingState; code?: string }> => attempt(env, input.tenantId, () => doProvision(env, input))
/** `registration_unknown` → `sellers/list { externalUserId }` → fetch the key → `connected`, or stay unknown. */
export const reconcileRegistration = (env: Env, tenantId: string, now: number): Promise<{ state: OnboardingState; code?: string }> => attempt(env, tenantId, () => doReconcile(env, tenantId, now))

async function doProvision(env: Env, input: SellerInput): Promise<{ state: OnboardingState; code?: string }> {
  const vault = vaultFor(env, input.tenantId)
  // Idempotent preparation (a retry after a crash between approval and provisioning finds an unprepared object).
  const migrated = await vault.migrate(input.tenantId)
  if (!migrated.ok) throw new AppError(500, "TENANT_MIGRATION_FAILED", "Penyimpanan gerai gagal disiapkan. Coba lagi dari halaman gerai.")
  await env.DB.prepare(
    `INSERT INTO tenant_schema_versions (tenant_id, schema_version, state, last_error, updated_at) VALUES (?1, ?2, 'ok', NULL, ?3)
     ON CONFLICT(tenant_id) DO UPDATE SET schema_version = excluded.schema_version, state = 'ok', last_error = NULL, updated_at = excluded.updated_at`,
  )
    .bind(input.tenantId, TENANT_SCHEMA_VERSION, input.now)
    .run()
  const hasOutlet = await vault.defaultOutlet(input.tenantId)
  if (hasOutlet.ok && !hasOutlet.value) {
    await vault.upsertDefaultOutlet(input.tenantId, { name: input.outlet.name, whatsapp: input.contactWhatsapp ?? null, picName: input.outlet.picName, picPhone: input.outlet.picPhone, areaId: input.outlet.areaId, areaLabel: input.outlet.areaLabel, street: input.outlet.streetAddress, postalCode: input.outlet.postalCode ?? null, latitude: input.outlet.latitude ?? null, longitude: input.outlet.longitude ?? null }, input.now)
  }
  // Also on a retry: the tick is written once, and an owner who has saved Situs Gerai since keeps that choice.
  await recordListing(env, input.tenantId, input.outlet, input.now)
  const environment = providerEnv(env)
  const record = async (state: OnboardingState, extra: { sellerId?: string | null; apiKey?: string | null } = {}, code: string | null = null) => {
    const r = await vault.recordOnboarding(input.tenantId, { environment, state, externalUserId: input.tenantId, ...extra })
    if (!r.ok) throw new AppError(500, "TENANT_NOT_READY", "Penyimpanan gerai belum siap.")
    await mirror(env, input.tenantId, state, extra.sellerId ?? null, code, input.now)
  }
  // Inside the lock the stored state is current: a connected gerai is left alone, and a request that may have reached
  // Mengantar is read back, never sent again.
  const cur = await vault.connectionView(input.tenantId)
  const state = cur.ok ? cur.value?.onboardingState : undefined
  if (state && SETTLED.has(state)) return settled(env, input.tenantId, state, cur.ok ? (cur.value?.sellerId ?? null) : null, input.now)
  if (state === "registration_unknown") return doReconcile(env, input.tenantId, input.now)
  await record("registration_pending")
  // Resolved before a registration unit is taken: a configuration error here spends nothing.
  const client = await resolvePartnerClient(env)
  const quota = await quotaFor(env).reserve("register", input.now)
  if (!quota.ok) {
    await mirror(env, input.tenantId, "registration_pending", null, quota.reason === "day" ? "DAILY_REGISTRATION_LIMIT" : "RATE_LIMITED", input.now)
    return { state: "registration_pending", code: quota.reason === "day" ? "DAILY_REGISTRATION_LIMIT" : "RATE_LIMITED" }
  }
  // Accents are folded (`Café` → `Cafe`) before the character filter.
  const cleanName = input.name.normalize("NFKD").replace(/\p{M}/gu, "").slice(0, 100).replace(/[^\p{L}\p{N} '\-_.@]/gu, " ").replace(/\s+/g, " ").trim() || "Gerai Mitra"
  // Crash-safe: the request is marked unknown before it leaves. If this isolate dies while Mengantar is creating the
  // seller, the next attempt (Detail Gerai or the cron) reads back first instead of registering blindly.
  await record("registration_unknown", {}, "REGISTER_IN_FLIGHT")
  const out = await client.register({ name: cleanName, email: input.email, phone: input.outlet.picPhone, externalUserId: input.tenantId })
  emit("mengantar.partner_api", { route: "/sellers", status: "status" in out ? out.status : 0, outcome: out.kind }, { tenantId: input.tenantId }, { env: env.GX_ENV })
  if (out.kind === "ok" && out.data.apiKey) {
    await record("connected", { sellerId: out.data.sellerId, apiKey: out.data.apiKey })
    // DEC-258: immediate best-effort discount check against Mengantar so locked partner sellers turn `sesuai` on second 0.
    await verifyTenantDiscountsNow(env, input.tenantId, input.now).catch(() => null)
    return { state: "connected" }
  }
  if (out.kind === "ok") {
    await record("provider_restricted", { sellerId: out.data.sellerId }, "API_KEY_DISABLED")
    return { state: "provider_restricted", code: "API_KEY_DISABLED" }
  }
  if (out.kind === "error") {
    // KEY_PROVISIONING_FAILED means Mengantar already created the seller: the registration unit is spent.
    if (out.code !== "KEY_PROVISIONING_FAILED") await quotaFor(env).releaseRegistration(input.now)
    if (out.code === "EMAIL_ALREADY_REGISTERED") {
      await record("existing_account_required", {}, out.code)
      return { state: "existing_account_required", code: out.code }
    }
    if (out.code === "SELLER_DEACTIVATED" || out.code === "API_KEY_DISABLED") {
      await record("provider_restricted", {}, out.code)
      return { state: "provider_restricted", code: out.code }
    }
    if (out.code === "KEY_PROVISIONING_FAILED") {
      await record("registration_unknown", {}, out.code)
      return doReconcile(env, input.tenantId, input.now)
    }
    await record("registration_pending", {}, out.code)
    return { state: "registration_pending", code: out.code }
  }
  // The relay refused before calling Mengantar: nothing was created — give the unit back, stay pending.
  if (out.kind === "relay_refused") {
    await quotaFor(env).releaseRegistration(input.now)
    await record("registration_pending", {}, out.code)
    return { state: "registration_pending", code: out.code }
  }
  // maybe_sent: never register again blindly — read back.
  await record("registration_unknown", {}, out.reason)
  return doReconcile(env, input.tenantId, input.now)
}

async function doReconcile(env: Env, tenantId: string, now: number): Promise<{ state: OnboardingState; code?: string }> {
  const client = await resolvePartnerClient(env)
  const vault = vaultFor(env, tenantId)
  const environment = providerEnv(env)
  const record = async (state: OnboardingState, extra: { sellerId?: string | null; apiKey?: string | null }, code: string | null) => {
    const r = await vault.recordOnboarding(tenantId, { environment, state, externalUserId: tenantId, ...extra })
    if (!r.ok) throw new AppError(500, "TENANT_NOT_READY", "Penyimpanan gerai belum siap.")
    await mirror(env, tenantId, state, extra.sellerId ?? null, code, now)
  }
  // Inside the lock the stored state is current: a gerai connected meanwhile keeps its key (a late read-back would
  // put an older key over a rotated one).
  const cur = await vault.connectionView(tenantId)
  const held = cur.ok ? cur.value?.onboardingState : undefined
  if (held && SETTLED.has(held)) return settled(env, tenantId, held, cur.ok ? (cur.value?.sellerId ?? null) : null, now)
  // A read-back that could not run still counts as an attempt: the row moves, so the cron takes the next gerai first.
  const stay = async (code: string) => {
    await env.DB.prepare("UPDATE tenant_onboarding SET last_error_code = ?, updated_at = ? WHERE tenant_id = ?").bind(code, now, tenantId).run()
    return { state: "registration_unknown" as const, code }
  }
  // Only the seller whose externalUserId is exactly this tenant (never another gerai's seller from a loose filter), and
  // "not created" only when the whole list was read: a seller on a later page must never be registered twice.
  const listed = await listedSeller(env, client, tenantId, null, now)
  if (!listed.ok) return stay(listed.failed.code)
  const seller = listed.seller
  if (!seller) {
    // Mengantar never created it: back to pending (a later retry registers with the same externalUserId).
    await record("registration_pending", {}, "NOT_FOUND_ON_READBACK")
    return { state: "registration_pending", code: "NOT_FOUND_ON_READBACK" }
  }
  if (seller.active === false) {
    await record("provider_restricted", { sellerId: seller.sellerId }, "SELLER_DEACTIVATED")
    return { state: "provider_restricted", code: "SELLER_DEACTIVATED" }
  }
  const q2 = await quotaFor(env).reserve("call", now)
  if (!q2.ok) return stay("RATE_LIMITED")
  const key = await client.apiKey(seller.sellerId)
  if (key.kind !== "ok") {
    const errCode = key.kind === "error" ? key.code : key.kind
    const nextState: OnboardingState = errCode === "SELLER_DEACTIVATED" || errCode === "API_KEY_DISABLED" ? "provider_restricted" : "registration_unknown"
    await record(nextState, { sellerId: seller.sellerId }, errCode)
    return { state: nextState, code: errCode }
  }
  if (!key.data.apiKey) {
    await record("provider_restricted", { sellerId: seller.sellerId }, "API_KEY_DISABLED")
    return { state: "provider_restricted", code: "API_KEY_DISABLED" }
  }
  await record("connected", { sellerId: seller.sellerId, apiKey: key.data.apiKey }, null)
  // DEC-258: immediate best-effort discount check after read-back recovery connects the seller.
  await verifyTenantDiscountsNow(env, tenantId, now).catch(() => null)
  return { state: "connected" }
}

/** BYOK fallback (PR-02): the verified owner pastes the key of their existing Mengantar account. */
/** States from which the owner may connect their own key. */
const BYOK_FROM = new Set<OnboardingState>(["existing_account_required", "byok_connected", "registration_pending"])

/** BYOK takes the attempt lock too: a registration in flight can no longer put a Partner seller over the owner's key. */
export async function connectByok(env: Env, tenantId: string, apiKey: string, now: number): Promise<{ state: OnboardingState }> {
  const r = await attempt(env, tenantId, () => doConnectByok(env, tenantId, apiKey, now))
  if ("code" in r && r.code === BUSY) throw new AppError(409, "ONBOARDING_BUSY", "Akun Mengantar gerai ini sedang diproses. Tunggu beberapa menit lalu coba lagi.")
  return r
}

async function doConnectByok(env: Env, tenantId: string, apiKey: string, now: number): Promise<{ state: OnboardingState }> {
  const key = apiKey.trim()
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) throw new AppError(422, "INVALID_KEY", "Format API key Mengantar tidak valid.", { apiKey: "Salin dari Mengantar › Pengaturan › Integrasi, tab API Key." })
  const vault = vaultFor(env, tenantId)
  const environment = providerEnv(env)
  // ADR-0003: a BYOK account is not a Partner seller of ours — no sellerId, no externalUserId (never reconciled
  // through `sellers/list`). A Partner-connected gerai keeps its Partner key (no overwrite).
  const cur = await vault.connectionView(tenantId)
  if (cur.ok && cur.value?.onboardingState === "connected") throw new AppError(409, "ALREADY_CONNECTED", "Gerai sudah terhubung lewat GeraiExpress. Hubungi tim bila perlu mengganti akun.")
  // Checked here, inside the lock: an attempt that ran just before may have left a request Mengantar might have
  // applied (`registration_unknown`) or a restriction, and the owner's key must not go over either.
  if (!cur.ok || !cur.value || !BYOK_FROM.has(cur.value.onboardingState)) throw new AppError(409, "BYOK_NOT_AVAILABLE", "Hubungkan akun sendiri hanya tersedia bila email Anda sudah terdaftar di Mengantar.")
  const r = await vault.recordOnboarding(tenantId, { environment, state: "byok_connected", apiKey: key, sellerId: null, externalUserId: null })
  if (!r.ok) {
    if (r.refused === "KEY_ROTATING") throw new AppError(409, "KEY_ROTATING", "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi.")
    if (r.refused === "ALREADY_CONNECTED") throw new AppError(409, "ALREADY_CONNECTED", "Gerai sudah terhubung lewat GeraiExpress. Hubungi tim bila perlu mengganti akun.")
    throw new AppError(409, "TENANT_NOT_READY", "Gerai belum disetujui.")
  }
  await env.DB.prepare(
    // D1 mirror: `external_user_id` is NOT NULL there (it keys the row to the tenant); the authoritative BYOK record in
    // the tenant object has no externalUserId, and `seller_id` is cleared so reconciliation never targets it.
    `INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, last_error_code, updated_at) VALUES (?1, ?2, 'byok_connected', NULL, ?1, NULL, ?3)
     ON CONFLICT(tenant_id) DO UPDATE SET onboarding_state = 'byok_connected', seller_id = NULL, last_error_code = NULL, updated_at = ?3`,
  )
    .bind(tenantId, environment, now)
    .run()
  // DEC-258: automatically adopt live per-expedition discounts from the existing Mengantar account (best-effort,
  // rate-limited per tenant, and guarded against a concurrent Partner connection race).
  const syncLim = await hit(env.DB, `byok-sync:${tenantId}`, 3, 60_000, now).catch(() => ({ allowed: false }))
  if (syncLim.allowed) {
    const latest = await vault.connectionView(tenantId).catch(() => null)
    if (latest?.ok && latest.value?.onboardingState === "byok_connected") {
      await syncDiscountsFromMengantar(env, {
        tenantId,
        actorId: "system",
        actorType: "system",
        reason: "Sinkron otomatis diskon akun Mengantar (BYOK)",
        now,
      }).catch(() => null)
    }
  }
  return { state: "byok_connected" }
}

/**
 * One more attempt at connecting an approved gerai: `registration_unknown` is read back, never registered again;
 * `registration_pending` / `not_connected` registers with the same `externalUserId`. Shared by Detail Gerai and the
 * cron; the state is read inside the attempt lock. `budget` (the cron) spends one of the gerai's six attempts a day,
 * taken only once the lock is held.
 */
export const retryOnboarding = (env: Env, tenantId: string, now: number, opts: { budget?: boolean } = {}): Promise<{ state: OnboardingState; code?: string } | null> => attempt(env, tenantId, () => doRetry(env, tenantId, now, opts))

async function doRetry(env: Env, tenantId: string, now: number, opts: { budget?: boolean } = {}): Promise<{ state: OnboardingState; code?: string } | null> {
  const t = await env.DB.prepare(
    `SELECT t.id, t.name, t.contact_whatsapp, COALESCE(o.onboarding_state, 'not_connected') AS onboarding_state, a.seller_email, a.outlet_json
     FROM tenants t LEFT JOIN tenant_onboarding o ON o.tenant_id = t.id JOIN tenant_applications a ON a.tenant_id = t.id WHERE t.id = ? AND a.state = 'approved'`,
  )
    .bind(tenantId)
    .first<{ id: string; name: string; contact_whatsapp: string | null; onboarding_state: OnboardingState; seller_email: string; outlet_json: string }>()
  if (!t) return null
  const unknown = t.onboarding_state === "registration_unknown"
  if (!unknown && t.onboarding_state !== "registration_pending" && t.onboarding_state !== "not_connected") return null
  if (opts.budget && !(await hit(env.DB, `onboarding-cron:${tenantId}`, 6, 24 * 3600_000, now)).allowed) return { state: t.onboarding_state, code: "RETRY_BUDGET_SPENT" }
  if (unknown) return doReconcile(env, t.id, now)
  return doProvision(env, { tenantId: t.id, name: t.name, email: t.seller_email, contactWhatsapp: t.contact_whatsapp, outlet: JSON.parse(t.outlet_json) as OutletInput, now })
}

/** Partner refusals the owner can fix (Partner docs v2.2.1 "Errors"), by the field Mengantar refused. */
const REFUSED_FIELD: Record<string, "phone" | "email"> = { INVALID_PHONE: "phone", PHONE_NOT_ALLOWED: "phone", INVALID_EMAIL: "email", EMAIL_NOT_ALLOWED: "email" }
/** The seller field the owner has to correct before a retry can succeed; null when no correction applies. */
export const refusedField = (state: string | null, code: string | null): "phone" | "email" | null => (state === "registration_pending" && code ? (REFUSED_FIELD[code] ?? null) : null)

/**
 * The owner corrects the seller phone or email Mengantar refused, then the registration runs once more with the same
 * `externalUserId`. Everything happens inside the attempt lock: the tenant object must still be `registration_pending`
 * (a connected or possibly registered gerai is never touched) and the last answer a refusal of that data. A new email
 * needs a new consent. The pickup contact in Profil Gerai is separate and stays as it is.
 */
export async function correctRegistration(env: Env, input: { tenantId: string; actorId: string; sellerEmail: unknown; picPhone: unknown; consentMengantar: unknown; now: number; /** Password check, run once the data is known to be correctable: a mistake in the form never spends an attempt. */ confirm: () => Promise<void> }): Promise<{ state: OnboardingState; code?: string }> {
  const email = sellerEmailOf(input.sellerEmail)
  const phone = picPhoneOf(input.picPhone)
  const unavailable = () => new AppError(409, "CORRECTION_NOT_AVAILABLE", "Data akun Mengantar gerai ini tidak perlu diperbaiki. Muat ulang halaman untuk melihat status terbaru.")
  const r = await attempt(env, input.tenantId, async () => {
    const [conn, a] = await Promise.all([
      vaultFor(env, input.tenantId).connectionView(input.tenantId),
      env.DB.prepare(
        `SELECT a.id, a.seller_email, a.outlet_json, o.onboarding_state, o.last_error_code
         FROM tenant_applications a JOIN tenant_onboarding o ON o.tenant_id = a.tenant_id WHERE a.tenant_id = ? AND a.state = 'approved'`,
      )
        .bind(input.tenantId)
        .first<{ id: string; seller_email: string; outlet_json: string; onboarding_state: string; last_error_code: string | null }>(),
    ])
    const field = a ? refusedField(a.onboarding_state, a.last_error_code) : null
    if (!a || !field || !conn.ok || conn.value?.onboardingState !== "registration_pending") throw unavailable()
    const outlet = JSON.parse(a.outlet_json) as OutletInput
    const local = (p: string) => p.replace(/^\+?62/, "0")
    const emailChanged = email !== a.seller_email
    const phoneChanged = local(phone) !== local(outlet.picPhone)
    // The refused value sent again gets the same answer.
    if (field === "phone" && !phoneChanged) throw new AppError(422, "UNCHANGED", "Mengantar menolak nomor HP ini. Masukkan nomor lain.", { picPhone: "Masukkan nomor lain." })
    if (field === "email" && !emailChanged) throw new AppError(422, "UNCHANGED", "Mengantar menolak email ini. Masukkan email lain.", { sellerEmail: "Masukkan email lain." })
    if (emailChanged) requireConsent(input.consentMengantar)
    await input.confirm()
    const res = await env.DB.batch([
      env.DB.prepare(
        "UPDATE tenant_applications SET seller_email = ?1, outlet_json = ?2, consent_mengantar_at = CASE WHEN ?3 = 1 THEN ?4 ELSE consent_mengantar_at END, updated_at = ?4 WHERE id = ?5 AND state = 'approved' AND EXISTS (SELECT 1 FROM tenant_onboarding WHERE tenant_id = ?6 AND onboarding_state = 'registration_pending')",
      ).bind(email, JSON.stringify({ ...outlet, picPhone: phoneChanged ? phone : outlet.picPhone }), emailChanged ? 1 : 0, input.now, a.id, input.tenantId),
      // What changed, never the address or number itself.
      env.DB.prepare(
        `INSERT INTO audit_logs (id, at, actor_type, actor_id, tenant_id, action, target_type, target_id, metadata_json)
         SELECT ?1, ?2, 'user', ?3, ?4, 'tenant.registration_correct', 'tenant', ?4, ?5 WHERE changes() = 1`,
      ).bind(crypto.randomUUID(), input.now, input.actorId, input.tenantId, JSON.stringify({ refused: a.last_error_code, emailChanged, phoneChanged })),
    ])
    if ((res[0]?.meta.changes ?? 0) !== 1) throw unavailable()
    return doRetry(env, input.tenantId, input.now)
  })
  if (attemptBusy(r)) throw new AppError(409, "ONBOARDING_BUSY", "Akun Mengantar gerai ini sedang diproses. Tunggu beberapa menit lalu coba lagi.")
  if (!r) throw unavailable()
  return r
}

/**
 * Cron (DEC-264): a gerai is active without a person watching its registration, so an attempt cut short (isolate
 * gone, quota, relay down) is picked up here. Eligible: `registration_unknown`, or `registration_pending` with no
 * error or one that says nothing reached Mengantar or nothing was found there; a refusal Mengantar gave on purpose
 * waits for a person, and a refusal of the platform waits for `releasePlatformRefusals`. Per run: three attempts, the gerai untouched longest first (10 minutes at least;
 * 2 when it was approved within 15 minutes and Mengantar had not finished creating its seller at the read-back, TASK-862). Per gerai:
 * six cron attempts a day, then it waits for a person in Detail Gerai. Every gerai looked at moves to the back of the
 * line, whatever happened to it, so one that keeps failing never holds the others.
 */
export async function retryStuckOnboarding(env: Env, now: number): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT o.tenant_id FROM tenant_onboarding o JOIN tenants t ON t.id = o.tenant_id
     WHERE t.status = 'active' AND (o.updated_at < ?1 OR (o.last_error_code = 'NOT_FOUND_ON_READBACK' AND o.updated_at < ?3
       AND EXISTS (SELECT 1 FROM tenant_applications a WHERE a.tenant_id = o.tenant_id AND a.decided_at > ?4))) AND (COALESCE(o.last_error_code, '') <> 'DAILY_REGISTRATION_LIMIT' OR o.updated_at < ?2) AND (
       (o.onboarding_state = 'registration_unknown' AND NOT COALESCE(${PLATFORM_SQL}, 0))
       OR (o.onboarding_state = 'registration_pending' AND (o.last_error_code IS NULL OR o.last_error_code IN (${AUTO_RETRY_CODES.map((c) => `'${c}'`).join(", ")}) OR instr(o.last_error_code, 'relay_') = 1)))
     ORDER BY o.updated_at LIMIT 10`,
  )
    // Mengantar's daily registration quota opens again at 00.00 WIB: a gerai it stopped waits for that, instead of
    // spending its own attempts against a closed quota.
    .bind(now - 10 * 60_000, Math.floor((now + 7 * 3600_000) / 86_400_000) * 86_400_000 - 7 * 3600_000, now - 2 * 60_000, now - 15 * 60_000)
    .all<{ tenant_id: string }>()
  let tried = 0
  for (const r of rows.results) {
    if (tried === 3) break
    const res = await retryOnboarding(env, r.tenant_id, now, { budget: true }).catch(() => ({ code: "FAILED" }))
    // Another attempt holds it (that one writes the row), or its attempts for today are spent: neither took a slot.
    if (!attemptBusy(res) && res?.code !== "RETRY_BUDGET_SPENT") tried++
    // A gerai picked again after 00.00 WIB whose attempt did not reach the quota (attempts spent, a transient error)
    // drops yesterday's quota code with the move, or the day filter above would hold it for another whole day.
    if (!attemptBusy(res)) {
      await env.DB.prepare("UPDATE tenant_onboarding SET updated_at = MAX(updated_at, ?1), last_error_code = CASE WHEN ?3 = 1 AND last_error_code = 'DAILY_REGISTRATION_LIMIT' THEN NULL ELSE last_error_code END WHERE tenant_id = ?2")
        .bind(now, r.tenant_id, res?.code === "DAILY_REGISTRATION_LIMIT" ? 0 : 1)
        .run()
    }
    // The minute is closed for every gerai, not only this one: the next run goes on.
    if (res?.code === "RATE_LIMITED") break
  }
  return tried
}
