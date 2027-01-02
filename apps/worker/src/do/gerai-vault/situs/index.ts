// Situs Gerai inside the tenant object (TASK-876, DEC-387): the owner's content, its photos, and the booking rules of
// `Kirim dari Rumah`. The rules live here, not at a route, so the form and the public MCP tool meet the same ones.
import { BOOKING_LIMITS, parseSitus, readSitus, type Situs } from "@gx/domain/situs"
import { addNotification } from "../notifications"
import { allocateSlug } from "../slug"
import { insertDraft, purgeDrafts, type DraftRow, type parseDraft } from "../minisite"
import type { VaultHost } from "../core/host"

type Refused = { ok: false; error: { status: number; code: string; message: string; fields?: Record<string, string> } }
type Parsed = Extract<ReturnType<typeof parseDraft>, { ok: true }>["value"]
const DAY = 86_400_000

export const situsOf = (sql: SqlStorage): Situs => readSitus(sql.exec<{ j: string }>("SELECT config_json AS j FROM situs_settings WHERE id = 1").toArray()[0]?.j)

/** The photos that can be served, in the owner's order: only images uploaded as `photo` by this gerai. */
export const situsPhotos = (sql: SqlStorage, tenantId: string, s: Situs = situsOf(sql)): Array<{ id: string; key: string; contentType: string }> =>
  s.photos.flatMap((id) => sql.exec<{ id: string; key: string; contentType: string }>("SELECT id, r2_key AS key, content_type AS contentType FROM media_objects WHERE id = ? AND tenant_id = ? AND purpose = 'photo' AND content_type IN ('image/png','image/jpeg','image/webp')", id, tenantId).toArray())

const packingOf = (sql: SqlStorage) => sql.exec<{ name: string; priceIdr: number }>("SELECT name, price_idr AS priceIdr FROM packing_items WHERE is_active = 1 ORDER BY sort_order, name").toArray()

const hasQris = (sql: SqlStorage) => sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1 AND qris_media_id IS NOT NULL").toArray().length > 0

/** What the public page may show beside the profile. Media ids stay inside: a photo is its place and a cache version. */
export function publicSitus(sql: SqlStorage, tenantId: string): { situs: Situs; photos: string[]; packing: Array<{ name: string; priceIdr: number }>; hasPacking: boolean; hasQris: boolean } {
  const s = situsOf(sql)
  const packing = packingOf(sql)
  return { situs: { ...s, photos: [] }, photos: situsPhotos(sql, tenantId, s).map((p, i) => `/foto/${i + 1}?v=${p.id.slice(0, 8)}`), packing: s.showPacking ? packing : [], hasPacking: packing.length > 0, hasQris: hasQris(sql) }
}

export type SitusView = { situs: Situs; photoIds: string[]; packing: Array<{ name: string; priceIdr: number }>; hasQris: boolean; blocked: Array<{ id: string; phone: string; until: number }> }

export function situsView(sql: SqlStorage, tenantId: string, now: number): SitusView {
  const situs = situsOf(sql)
  const photoIds = situsPhotos(sql, tenantId, situs).map((p) => p.id)
  return {
    situs: { ...situs, photos: photoIds },
    photoIds,
    packing: packingOf(sql),
    hasQris: hasQris(sql),
    blocked: sql.exec<{ id: string; last4: string; until: number }>("SELECT id, last4, blocked_until AS until FROM booking_numbers WHERE blocked_until > ? ORDER BY blocked_until DESC LIMIT 200", now).toArray().map((b) => ({ id: b.id, phone: `08••••••${b.last4}`, until: b.until })),
  }
}

export function writeSitus(host: VaultHost, tenantId: string, actorId: string, body: Record<string, unknown>, now: number): { ok: true } | Refused {
  const { sql } = host.storage
  const r = parseSitus(body)
  // Only a form that names the map switch moves it, and only that makes it the owner's own choice (DEC-416).
  if (r.ok) {
    const { listed, listedByOwner } = situsOf(sql)
    Object.assign(r.value, typeof body.listed === "boolean" ? { listed: body.listed, listedByOwner: true } : { listed, listedByOwner })
  }
  const fields = r.ok ? {} : r.errors
  if (r.ok && situsPhotos(sql, tenantId, r.value).length !== r.value.photos.length) fields.photos = "Foto tidak ditemukan. Unggah ulang."
  if (!r.ok || Object.keys(fields).length) return { ok: false, error: { status: 422, code: "INVALID_SETTINGS", message: Object.values(fields)[0]!, fields } }
  host.storage.transactionSync(() => {
    sql.exec("INSERT INTO situs_settings (id, tenant_id, config_json, updated_at) VALUES (1, ?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET config_json = ?2, updated_at = ?3", tenantId, JSON.stringify(r.value), now)
    host.audit(tenantId, now, "user", actorId, "settings.situs", { booking: r.value.booking, listed: r.value.listed })
  })
  return { ok: true }
}

// ---- Booking rules ---------------------------------------------------------------------------------------------

/** One sentence for a full, a lapsed and a blocked number: whoever types a number learns nothing about it. A known number is never cut back, since anyone can type it. */
const NUMBER_REFUSED = "Nomor ini belum bisa membuat kode baru. Bawa dulu paket yang sudah punya kode, atau datang langsung ke gerai."
const COUNTER = "Silakan datang langsung ke gerai atau hubungi lewat WhatsApp."

/**
 * Stores a booking when the rules allow it (`BOOKING_LIMITS`). The same details sent twice give the code that is already
 * open, so a double tap or a script makes one row. A refusal never says whether a number is known or why it is blocked.
 */
export function book(host: VaultHost, tenantId: string, v: Parsed, phoneHash: string, ipHash: string, now: number): { ok: true; value: DraftRow } | { ok: false; errors: Record<string, string> } {
  const { sql } = host.storage
  const no = (form: string) => ({ ok: false as const, errors: { form } })
  return host.storage.transactionSync(() => {
    if (!situsOf(sql).booking) return no(`Gerai ini menerima paket langsung di loket. ${COUNTER}`)
    // Codes that lapsed since the last alarm count now, not hours later.
    countMissed(sql, now)
    purgeDrafts(sql, now)
    const n = sql.exec<{ missed: number; blocked_until: number | null }>("SELECT missed, blocked_until FROM booking_numbers WHERE phone_hash = ?", phoneHash).toArray()[0]
    if (n?.blocked_until && n.blocked_until > now) return no(NUMBER_REFUSED)
    const twin = sql
      .exec<DraftRow>(
        `SELECT * FROM minisite_drafts WHERE phone_hash = ? AND claimed_at IS NULL AND expires_at > ? AND cod = ? AND sender_name = ? AND COALESCE(sender_store, '') = ? AND recipient_name = ? AND recipient_phone = ?
           AND recipient_area_id = ? AND recipient_street = ? AND content = ? AND weight_gram = ? AND cod_goods_idr = ? LIMIT 1`,
        phoneHash, now, v.cod, v.sender_name, v.sender_store ?? "", v.recipient_name, v.recipient_phone, v.recipient_area_id, v.recipient_street, v.content, v.weight_gram, v.cod_goods_idr,
      )
      .toArray()[0]
    if (twin) return { ok: true as const, value: twin }
    const known = sql.exec("SELECT 1 FROM sender_contacts c JOIN shipments s ON s.sender_contact_id = c.id WHERE c.true_phone = ? AND s.dispatch_state <> 'draft' LIMIT 1", v.sender_phone).toArray().length > 0
    const open = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM minisite_drafts WHERE phone_hash = ? AND claimed_at IS NULL AND expires_at > ?", phoneHash, now).one().n
    // `countMissed` has already forgotten counts older than 30 days.
    const missed = n && n.missed >= BOOKING_LIMITS.missedCount
    if (open >= (known ? BOOKING_LIMITS.knownNumber : missed ? BOOKING_LIMITS.afterMissed : BOOKING_LIMITS.newNumber)) return no(NUMBER_REFUSED)
    if (!known && sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM minisite_drafts WHERE known = 0 AND ip_hash = ? AND claimed_at IS NULL AND expires_at > ?", ipHash, now).one().n >= BOOKING_LIMITS.newNumbersPerNetwork)
      return no(`Terlalu banyak kode dari jaringan ini. ${COUNTER}`)
    if (!known && sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM minisite_drafts WHERE known = 0 AND claimed_at IS NULL AND expires_at > ?", now).one().n >= BOOKING_LIMITS.newNumbersPerGerai) {
      // One notice a day: the owner may switch bookings off or mark the numbers.
      addNotification(sql, tenantId, { kind: "system", audience: "owner", title: "Kode Kirim dari Rumah sedang penuh", body: `${BOOKING_LIMITS.newNumbersPerGerai} kode dari nomor baru belum dibawa ke gerai. Periksa Draf QR dan tandai yang spam.`, link: "/kiriman?tab=draf-qr", dedupeKey: `booking-full:${Math.floor(now / DAY)}` }, now)
      return no(`Kirim dari Rumah sedang penuh. ${COUNTER}`)
    }
    const d = insertDraft(sql, tenantId, allocateSlug(host.storage, "minisite_qr", now), v, ipHash, now)
    sql.exec("UPDATE minisite_drafts SET phone_hash = ?, known = ? WHERE slug = ?", phoneHash, known ? 1 : 0, d.slug)
    return { ok: true as const, value: d }
  })
}

/** Counts lapsed bookings against their number (`missed_since` = the last one, so 30 days without a lapse start over), and forgets numbers with nothing left to remember. Before `purgeDrafts`. */
export function countMissed(sql: SqlStorage, now: number): void {
  const since = now - BOOKING_LIMITS.missedDays * DAY
  for (const d of sql.exec<{ h: string; l: string; n: number }>("SELECT phone_hash AS h, substr(MAX(sender_phone), -4) AS l, COUNT(*) AS n FROM minisite_drafts WHERE phone_hash IS NOT NULL AND claimed_at IS NULL AND expires_at < ? GROUP BY phone_hash", now).toArray()) {
    sql.exec(
      `INSERT INTO booking_numbers (phone_hash, id, last4, missed, missed_since, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
       ON CONFLICT(phone_hash) DO UPDATE SET missed = CASE WHEN COALESCE(missed_since, 0) > ?6 THEN missed + ?4 ELSE ?4 END, missed_since = ?5, updated_at = ?5`,
      d.h, crypto.randomUUID(), d.l, d.n, now, since,
    )
  }
  sql.exec("DELETE FROM booking_numbers WHERE COALESCE(missed_since, 0) <= ? AND COALESCE(blocked_until, 0) <= ?", since, now)
}

/** A parcel that came to the counter clears the missed codes of its number. */
export const bookingCame = (sql: SqlStorage, slug: string): void => void sql.exec("UPDATE booking_numbers SET missed = 0, missed_since = NULL WHERE phone_hash = (SELECT phone_hash FROM minisite_drafts WHERE slug = ?)", slug)

/** `Tandai Spam`: every open code of this number goes, and it cannot book online for 90 days. The counter still serves it. */
export function markSpam(host: VaultHost, tenantId: string, slug: string, phoneHashOf: string, actorId: string, now: number): { ok: true } | Refused {
  const { sql } = host.storage
  return host.storage.transactionSync(() => {
    const d = sql.exec<{ phone: string; claimed_at: number | null }>("SELECT sender_phone AS phone, claimed_at FROM minisite_drafts WHERE slug = ?", slug).toArray()[0]
    if (!d) return { ok: false as const, error: { status: 404, code: "DRAFT_NOT_FOUND", message: "Kode QR tidak ditemukan di gerai ini." } }
    if (d.claimed_at) return { ok: false as const, error: { status: 409, code: "DRAFT_ALREADY_USED", message: "Kode QR ini sudah dibuka di kasir, jadi tidak bisa ditandai spam." } }
    sql.exec(
      `INSERT INTO booking_numbers (phone_hash, id, last4, blocked_until, blocked_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(phone_hash) DO UPDATE SET blocked_until = ?4, blocked_by = ?5, updated_at = ?6`,
      phoneHashOf, crypto.randomUUID(), d.phone.slice(-4), now + BOOKING_LIMITS.blockedDays * DAY, actorId, now,
    )
    sql.exec("DELETE FROM minisite_drafts WHERE claimed_at IS NULL AND (slug = ? OR phone_hash = ? OR sender_phone = ?)", slug, phoneHashOf, d.phone)
    host.audit(tenantId, now, "user", actorId, "minisite.spam", { slug })
    return { ok: true as const }
  })
}

export function unblockNumber(host: VaultHost, tenantId: string, id: string, actorId: string, now: number): void {
  host.storage.transactionSync(() => {
    if (host.storage.sql.exec("DELETE FROM booking_numbers WHERE id = ? RETURNING id", id).toArray().length) host.audit(tenantId, now, "user", actorId, "minisite.unblock", {})
  })
}
