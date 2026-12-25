// Layar Pelanggan (TASK-701, PR-22, spec 03 §5): paired customer displays. The object stores only SHA-256(token); a
// member has at most one live pairing; a pairing made inside an open shift dies with that shift. The display state is
// built here field by field from a closed schema. No free text from the request reaches it (Sol R1 F1): the courier is
// the catalog name the Worker resolved from `serviceCode`, the destination is the area label the Worker resolved from
// `destinationAreaId`, the ETA must match a short "N(-M) hari|jam" pattern, a packing name must be one of this gerai's
// own `packing_items`, and a paid screen reads the courier from the shipment itself.
import { openShiftOf } from "../shift"
import type { VaultHost } from "../core/host"

export const DISPLAY_TTL_MS = 12 * 3600_000
/** A `paid` state shows `Terima kasih` this long, then the display reads as idle. */
export const PAID_HOLD_MS = 20_000
const MAX_IDR = 100_000_000

export type DisplayError = { status: number; code: string; message: string }
type LineKind = "ongkir" | "asuransi" | "packing" | "layanan" | "promo"
const LINE_LABELS: Record<LineKind, string> = { ongkir: "Ongkos kirim", asuransi: "Asuransi", packing: "Packing", layanan: "Biaya layanan loket", promo: "Potongan promo" }
const METHODS = ["qris", "tunai", "transfer", "later"] as const
type Method = (typeof METHODS)[number]

export type DisplayLine = { kind: LineKind; label: string; amountIdr: number }
/** Server-resolved display text (the Worker looks these up; the request only names ids). */
export type DisplayResolved = { courier: string; destination: string | null }
const ETA_RE = /^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*(hari|days?|jam|hours?)$/i
/** Mengantar's ETA ("2 - 3 hari", "1 - 2 Days") in one canonical Indonesian form ("2-3 hari"); anything else is dropped. */
export function canonicalEta(v: unknown): string | null {
  const m = typeof v === "string" ? ETA_RE.exec(v.trim()) : null
  return m ? `${m[1]}${m[2] ? `-${m[2]}` : ""} ${/^(hari|day)/i.test(m[3]!) ? "hari" : "jam"}` : null
}
export type DisplayState =
  | { kind: "idle" }
  | {
      kind: "checkout"
      courier: string
      eta: string | null
      billableWeightGram: number | null
      destination: string | null
      method: Method | null
      lines: DisplayLine[]
      totalIdr: number
      codCollectionIdr: number | null
      senderPayoutIdr: number | null
    }
  | {
      kind: "paid"
      inv: string
      courier: string | null
      awb: string | null
      paymentStatus: string
      method: string | null
      totalIdr: number
      cashReceivedIdr: number | null
      changeIdr: number | null
      trackingUrl: string
    }

const IDLE: DisplayState = { kind: "idle" }
const bad = (code: string, message: string): { ok: false; error: DisplayError } => ({ ok: false, error: { status: 422, code, message } })
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.replace(/\s+/g, " ").trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null)
const idr = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= MAX_IDR ? v : null)

/** The gerai's own active packing item with exactly this name (its stored spelling), or null. */
export function packingNameOf(sql: SqlStorage, name: unknown): string | null {
  const n = text(name, 40)
  if (!n) return null
  return sql.exec<{ name: string }>("SELECT name FROM packing_items WHERE name = ? AND is_active = 1 LIMIT 1", n).toArray()[0]?.name ?? null
}

/** The `checkout` state: closed line set (own keys only — Sol R1 F4), integer IDR, a total that must add up, and display
 *  text only from `resolved` (catalog courier, resolved area), the ETA pattern and the gerai's packing catalogue. */
export function parseCheckout(b: Record<string, unknown>, resolved: DisplayResolved, packingName: (name: unknown) => string | null): { ok: true; value: DisplayState } | { ok: false; error: DisplayError } {
  const courier = text(resolved.courier, 60)
  if (!courier) return bad("DISPLAY_INVALID", "Pilih ekspedisi dulu.")
  if (!Array.isArray(b.lines) || b.lines.length > 5) return bad("DISPLAY_INVALID", "Rincian biaya tidak valid.")
  const lines: DisplayLine[] = []
  for (const raw of b.lines as unknown[]) {
    const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
    if (typeof l.kind !== "string" || !Object.hasOwn(LINE_LABELS, l.kind)) return bad("DISPLAY_INVALID", "Rincian biaya tidak valid.")
    const kind = l.kind as LineKind
    const amountIdr = idr(l.amountIdr)
    if (amountIdr === null || lines.some((x) => x.kind === kind)) return bad("DISPLAY_INVALID", "Rincian biaya tidak valid.")
    const name = kind === "packing" ? packingName(l.name) : null
    lines.push({ kind, label: name ? `${LINE_LABELS[kind]} (${name})` : LINE_LABELS[kind], amountIdr })
  }
  const total = lines.reduce((s, l) => s + (l.kind === "promo" ? -l.amountIdr : l.amountIdr), 0)
  if (idr(b.totalIdr) === null || b.totalIdr !== total) return { ok: false, error: { status: 422, code: "DISPLAY_TOTAL_MISMATCH", message: "Total tidak sama dengan rincian biaya." } }
  const weight = typeof b.billableWeightGram === "number" && Number.isSafeInteger(b.billableWeightGram) && b.billableWeightGram > 0 && b.billableWeightGram <= 1_000_000 ? b.billableWeightGram : null
  return {
    ok: true,
    value: {
      kind: "checkout",
      courier,
      eta: canonicalEta(b.eta),
      billableWeightGram: weight,
      destination: text(resolved.destination, 160),
      method: (METHODS as readonly string[]).includes(b.method as string) ? (b.method as Method) : null,
      lines,
      totalIdr: total,
      codCollectionIdr: idr(b.codCollectionIdr),
      senderPayoutIdr: idr(b.senderPayoutIdr),
    },
  }
}

/** The `paid` state, read from the shipment and its latest `mark_paid` receipt; the courier is the catalog name of the
 *  shipment's own service (`catalog` = service_code → display name, passed in by the Worker). Nothing from the request. */
export function paidState(sql: SqlStorage, slug: string, catalog: Record<string, string>, trackingHost: string): DisplayState | null {
  const s = sql
    .exec<{ slug: string; awb_number: string | null; counter_payment_status: string; counter_payment_method: string | null; counter_due_idr: number | null; service_code: string | null }>(
      "SELECT slug, awb_number, counter_payment_status, counter_payment_method, counter_due_idr, service_code FROM shipments WHERE slug = ?",
      slug,
    )
    .toArray()[0]
  if (!s) return null
  const r = sql
    .exec<{ cash_received_idr: number | null; change_idr: number | null }>("SELECT cash_received_idr, change_idr FROM counter_receipts WHERE shipment_slug = ? AND event = 'mark_paid' ORDER BY created_at DESC LIMIT 1", slug)
    .toArray()[0]
  const inv = s.slug.toUpperCase()
  return {
    kind: "paid",
    inv,
    courier: s.service_code && Object.hasOwn(catalog, s.service_code) ? text(catalog[s.service_code], 60) : null,
    awb: s.awb_number,
    paymentStatus: s.counter_payment_status,
    method: s.counter_payment_method,
    totalIdr: s.counter_due_idr ?? 0,
    cashReceivedIdr: s.counter_payment_status === "paid" ? (r?.cash_received_idr ?? null) : null,
    changeIdr: s.counter_payment_status === "paid" ? (r?.change_idr ?? null) : null,
    trackingUrl: `https://${trackingHost}/lacak?q=${inv}`,
  }
}

const LIVE = "revoked_at IS NULL AND expires_at > ?"

/** New pairing for this member: earlier live pairings of the member are revoked first. Call inside a transaction. */
export function pairDisplay(sql: SqlStorage, userId: string, tokenHash: string, now: number): { pairId: string; expiresAt: number; shiftBound: boolean } {
  sql.exec(`UPDATE customer_display_sessions SET revoked_at = ? WHERE created_by_user_id = ? AND revoked_at IS NULL`, now, userId)
  const shift = openShiftOf(sql, userId)
  const expiresAt = now + DISPLAY_TTL_MS
  // `pairId` is the row id: not a secret (it grants nothing), it only lets same-PC hints name their pairing (Sol R1 F2).
  const pairId = crypto.randomUUID()
  sql.exec(
    "INSERT INTO customer_display_sessions (id, token_hash, created_by_user_id, shift_id, state_json, state_updated_at, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    pairId,
    tokenHash,
    userId,
    shift?.id ?? null,
    JSON.stringify(IDLE),
    now,
    now,
    expiresAt,
  )
  return { pairId, expiresAt, shiftBound: !!shift }
}

/** This member's live pairing. `seq` is its stored publication high-water mark (Sol R3-F2): a counter seeds its
 *  numbering from it so a remounted page or a slower clock still publishes above it. */
export function displayStatus(sql: SqlStorage, userId: string, now: number): { paired: boolean; pairId: string | null; seq: number; expiresAt: number | null; shiftBound: boolean } {
  const r = sql
    .exec<{ id: string; state_seq: number; expires_at: number; shift_id: string | null }>(
      `SELECT d.id, d.state_seq, d.expires_at, d.shift_id FROM customer_display_sessions d LEFT JOIN cashier_shifts s ON s.id = d.shift_id
       WHERE d.created_by_user_id = ? AND d.revoked_at IS NULL AND d.expires_at > ? AND (d.shift_id IS NULL OR s.state = 'open')
       ORDER BY d.created_at DESC LIMIT 1`,
      userId,
      now,
    )
    .toArray()[0]
  return { paired: !!r, pairId: r?.id ?? null, seq: r?.state_seq ?? 0, expiresAt: r?.expires_at ?? null, shiftBound: !!r?.shift_id }
}

/** Replaces the state on this member's live pairings. With a counter `seq` (Sol R2-F1) only pairings whose last
 *  publication is older take it — 0 for a live pairing means this publication is stale and was dropped. Without one
 *  (a counter page from before R2-F1) the write applies as before and the stored order never moves backwards. */
export function setDisplayState(sql: SqlStorage, userId: string, state: DisplayState, now: number, seq: number | null): number {
  if (seq === null) {
    return sql.exec(`UPDATE customer_display_sessions SET state_json = ?, state_updated_at = ?, state_seq = state_seq + 1 WHERE created_by_user_id = ? AND ${LIVE}`, JSON.stringify(state), now, userId, now).rowsWritten
  }
  return sql.exec(
    `UPDATE customer_display_sessions SET state_json = ?, state_updated_at = ?, state_seq = ? WHERE created_by_user_id = ? AND ${LIVE} AND state_seq < ?`,
    JSON.stringify(state),
    now,
    seq,
    userId,
    now,
    seq,
  ).rowsWritten
}

/** The counter's publication order: a positive safe integer, else null (no ordering claim). */
export const publicationSeq = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null)

export function unpairDisplay(sql: SqlStorage, userId: string, now: number): number {
  return sql.exec("UPDATE customer_display_sessions SET revoked_at = ? WHERE created_by_user_id = ? AND revoked_at IS NULL", now, userId).rowsWritten
}

/** PR-22: closing a shift ends every pairing made inside it. Call in the shift-close transaction. */
export function revokeForShift(sql: SqlStorage, shiftId: string, now: number): number {
  return sql.exec("UPDATE customer_display_sessions SET revoked_at = ? WHERE shift_id = ? AND revoked_at IS NULL", now, shiftId).rowsWritten
}

export type DisplayRead = { kind: "none" } | { kind: "ended" } | { kind: "ok"; pairId: string; createdBy: string; state: DisplayState; updatedAt: number }

/** What a paired display may read for this token hash (unknown = `none`; revoked, expired or shift closed = `ended`). */
export function readDisplay(sql: SqlStorage, tokenHash: string, now: number): DisplayRead {
  const r = sql
    .exec<{ id: string; created_by_user_id: string; state_json: string; state_updated_at: number; expires_at: number; revoked_at: number | null; shift_state: string | null; shift_id: string | null }>(
      `SELECT d.id, d.created_by_user_id, d.state_json, d.state_updated_at, d.expires_at, d.revoked_at, d.shift_id, s.state AS shift_state
       FROM customer_display_sessions d LEFT JOIN cashier_shifts s ON s.id = d.shift_id WHERE d.token_hash = ?`,
      tokenHash,
    )
    .toArray()[0]
  if (!r) return { kind: "none" }
  if (r.revoked_at !== null || r.expires_at <= now || (r.shift_id !== null && r.shift_state !== "open")) return { kind: "ended" }
  const state = JSON.parse(r.state_json) as DisplayState
  if (state.kind === "paid" && now - r.state_updated_at > PAID_HOLD_MS) return { kind: "ok", pairId: r.id, createdBy: r.created_by_user_id, state: IDLE, updatedAt: r.state_updated_at + PAID_HOLD_MS }
  return { kind: "ok", pairId: r.id, createdBy: r.created_by_user_id, state, updatedAt: r.state_updated_at }
}

export function displayOp(host: VaultHost, tenantId: string, userId: string, op: { op: "pair"; tokenHash: string } | { op: "status" } | { op: "unpair" } | { op: "state"; input: Record<string, unknown>; seq: number | null; trackingHost: string; resolved?: DisplayResolved; catalog?: Record<string, string> }, now: number): { ok: true; value: { paired: boolean; pairId: string | null; seq: number; expiresAt: number | null; shiftBound: boolean; hasQris: boolean; state?: DisplayState; stale?: boolean } } | { ok: false; error: DisplayError } {
  const { sql } = host.storage
  return host.storage.transactionSync(() => {
    const hasQris = !!sql.exec<{ q: string | null }>("SELECT qris_media_id AS q FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.q
    if (op.op === "pair") {
      if (!/^[0-9a-f]{64}$/.test(op.tokenHash)) return { ok: false as const, error: { status: 400, code: "DISPLAY_INVALID", message: "Permintaan tidak valid." } }
      const p = pairDisplay(sql, userId, op.tokenHash, now)
      host.audit(tenantId, now, "user", userId, "customer_display.pair", { shiftBound: p.shiftBound })
      return { ok: true as const, value: { paired: true, ...p, seq: 0, hasQris } }
    }
    if (op.op === "unpair") {
      if (unpairDisplay(sql, userId, now) > 0) host.audit(tenantId, now, "user", userId, "customer_display.unpair", {})
      return { ok: true as const, value: { ...displayStatus(sql, userId, now), hasQris } }
    }
    if (op.op === "state") {
      const kind = op.input.kind
      let state: DisplayState
      if (kind === "idle") state = { kind: "idle" }
      else if (kind === "checkout") {
        if (!op.resolved) return { ok: false as const, error: { status: 422, code: "DISPLAY_INVALID", message: "Pilih ekspedisi dulu." } }
        const c = parseCheckout(op.input, op.resolved, (name) => packingNameOf(sql, name))
        if (!c.ok) return c
        state = c.value
      } else if (kind === "paid") {
        const p = typeof op.input.slug === "string" ? paidState(sql, op.input.slug.toLowerCase(), op.catalog ?? {}, op.trackingHost) : null
        if (!p) return { ok: false as const, error: { status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." } }
        state = p
      } else return { ok: false as const, error: { status: 422, code: "DISPLAY_INVALID", message: "Status layar tidak dikenal." } }
      const applied = setDisplayState(sql, userId, state, now, op.seq)
      // Read after the write: `seq` is the pairing's high-water mark either way (Sol R3-F2).
      const status = displayStatus(sql, userId, now)
      // A live pairing that did not take the write already holds a newer publication: report it, keep it.
      if (applied === 0 && status.paired) return { ok: true as const, value: { ...status, hasQris, stale: true } }
      return { ok: true as const, value: { ...status, hasQris, state } }
    }
    return { ok: true as const, value: { ...displayStatus(sql, userId, now), hasQris } }
  })
}

/** The paired display's read (no session): state + outlet name and the R2 keys of its logo and QRIS (never returned). */
export function displayView(sql: SqlStorage, tokenHash: string, now: number): DisplayRead & { outlet?: { name: string; logo: { key: string; contentType: string } | null; qris: { key: string; contentType: string } | null } } {
  const read = readDisplay(sql, tokenHash, now)
  if (read.kind !== "ok") return read
  const o = sql.exec<{ name: string; logo_media_id: string | null; qris_media_id: string | null }>("SELECT name, logo_media_id, qris_media_id FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
  const media = (id: string | null | undefined, purpose: string) =>
    id ? (sql.exec<{ key: string; contentType: string }>("SELECT r2_key AS key, content_type AS contentType FROM media_objects WHERE id = ? AND purpose = ?", id, purpose).toArray()[0] ?? null) : null
  return { ...read, outlet: { name: o?.name ?? "", logo: media(o?.logo_media_id, "logo"), qris: media(o?.qris_media_id, "qris") } }
}

/** Outlet static QRIS (`Pengaturan › Printer & Struk`): read, or set/clear with a media id of purpose `qris`. */
export function outletQris(host: VaultHost, tenantId: string, set: { mediaId: string | null; actorId: string } | undefined, now: number): { ok: true; value: string | null } | { ok: false; error: DisplayError } {
  const { sql } = host.storage
  if (set) {
    if (set.mediaId !== null && !sql.exec("SELECT 1 FROM media_objects WHERE id = ? AND purpose = 'qris'", set.mediaId).toArray().length) {
      return { ok: false, error: { status: 422, code: "QRIS_NOT_FOUND", message: "Gambar QRIS tidak ditemukan. Unggah ulang gambarnya." } }
    }
    if (!sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1").toArray().length) return { ok: false, error: { status: 409, code: "OUTLET_REQUIRED", message: "Lengkapi Profil Gerai dulu." } }
    host.storage.transactionSync(() => {
      sql.exec("UPDATE tenant_outlets SET qris_media_id = ?, updated_at = ? WHERE is_default = 1", set.mediaId, now)
      host.audit(tenantId, now, "user", set.actorId, set.mediaId ? "settings.qris.set" : "settings.qris.clear", {})
    })
  }
  return { ok: true, value: sql.exec<{ q: string | null }>("SELECT qris_media_id AS q FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.q ?? null }
}

/** Outlet 1:1 logo & mini-site favicon (`Pengaturan › Profil Gerai`): read, or set/clear with a media id of purpose `logo`. */
export function outletLogo(host: VaultHost, tenantId: string, set: { mediaId: string | null; actorId: string } | undefined, now: number): { ok: true; value: string | null } | { ok: false; error: { status: number; code: string; message: string } } {
  const { sql } = host.storage
  if (set) {
    if (set.mediaId !== null && !sql.exec("SELECT 1 FROM media_objects WHERE id = ? AND purpose = 'logo'", set.mediaId).toArray().length) {
      return { ok: false, error: { status: 422, code: "LOGO_NOT_FOUND", message: "Logo gerai tidak ditemukan. Unggah ulang gambarnya." } }
    }
    if (!sql.exec("SELECT 1 FROM tenant_outlets WHERE is_default = 1").toArray().length) return { ok: false, error: { status: 409, code: "OUTLET_REQUIRED", message: "Lengkapi Profil Gerai dulu." } }
    host.storage.transactionSync(() => {
      sql.exec("UPDATE tenant_outlets SET logo_media_id = ?, updated_at = ? WHERE is_default = 1", set.mediaId, now)
      host.audit(tenantId, now, "user", set.actorId, set.mediaId ? "settings.logo.set" : "settings.logo.clear", {})
    })
  }
  return { ok: true, value: sql.exec<{ l: string | null }>("SELECT logo_media_id AS l FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]?.l ?? null }
}
