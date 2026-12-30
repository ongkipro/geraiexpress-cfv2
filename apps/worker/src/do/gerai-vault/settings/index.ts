// Tenant settings forms (TASK-310, visual 08 §2.3, spec 01 §2.4, DEC-218). Each form validates its own fields and
// returns Indonesian field errors; `settingsWrite` saves it inside `transactionSync` with an audit row. NPWP is stored encrypted by the
// caller and never returned in plain text (only a masked tail).
import { cleanText, geraiName, normalizePhone08, validStreet } from "@gx/domain/contacts"
import { parseCoordinate, validatePinpoint } from "@gx/domain/geo"
import { decryptString, encryptString } from "../../../crypto/aead"
import type { VaultHost } from "../core/host"
import type { SettingsView } from "../types"

export type FieldErrors = Record<string, string>
export type FormResult<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors }

const AREA = /^[0-9a-f]{24}$/
const FORMATS = ["label_10x15_with_stub", "label_10x10", "label_10x15", "roll_58mm"] as const
const ENTITY = ["perorangan", "ud", "cv", "pt", "koperasi", "lainnya"] as const

export interface ProfileForm {
  name: string
  whatsapp: string | null
  openingHours: string | null
  areaId: string
  areaLabel: string | null
  street: string
  postalCode: string | null
  /** `undefined` = keep existing logo; `null` = clear logo; UUID = replace logo. */
  logoMediaId: string | null | undefined
  /** Pickup pinpoint (Mengantar `pinpointData`, required for a Pos Indonesia scheduled pickup); both or neither. */
  latitude: number | null
  longitude: number | null
}

/** Parses an optional decimal coordinate (`-6.9456` or `-6,9456`); `undefined` = invalid, null = empty. */
export const coordinate = parseCoordinate

/**
 * `stored` is the name the default outlet holds at this write, the one the form shows. A name saved before the one
 * rule existed can break it: sent back exactly as stored it is kept, so the other fields can still be saved; changed
 * by one character it is a new name under the rule.
 */
export function parseProfile(b: Record<string, unknown>, stored: string | null = null): FormResult<ProfileForm> {
  const e: FieldErrors = {}
  const named = geraiName(b.name)
  const name = named.ok ? named.name : stored !== null && b.name === stored ? stored : null
  if (!named.ok && name === null) e.name = named.message
  const wa = b.whatsapp === "" || b.whatsapp == null ? null : normalizePhone08(b.whatsapp)
  if (b.whatsapp && !wa) e.whatsapp = "Nomor WhatsApp tidak valid."
  const hours = b.openingHours === "" || b.openingHours == null ? null : cleanText(b.openingHours, 80)
  const areaId = typeof b.areaId === "string" && AREA.test(b.areaId) ? b.areaId : ""
  if (!areaId) e.areaId = "Pilih kecamatan dari daftar."
  const street = validStreet(b.street)
  if (!street) e.street = "Alamat minimal dua kata."
  const postal = b.postalCode === "" || b.postalCode == null ? null : /^\d{5}$/.test(String(b.postalCode)) ? String(b.postalCode) : undefined
  if (postal === undefined) e.postalCode = "Kode pos 5 angka."
  const logo = b.logoMediaId === undefined ? undefined : typeof b.logoMediaId === "string" && /^[0-9a-f-]{36}$/.test(b.logoMediaId) ? b.logoMediaId : null
  const pin = validatePinpoint(b.latitude, b.longitude)
  if (!pin.ok) Object.assign(e, pin.errors)
  if (Object.keys(e).length) return { ok: false, errors: e }
  return { ok: true, value: { name: name!, whatsapp: wa, openingHours: hours, areaId, areaLabel: cleanText(b.areaLabel, 160), street: street!, postalCode: postal ?? null, logoMediaId: logo, latitude: pin.ok ? pin.latitude : null, longitude: pin.ok ? pin.longitude : null } }
}

export interface BusinessForm {
  entityType: (typeof ENTITY)[number] | null
  legalName: string | null
  brandName: string | null
  nib: string | null
  /** `undefined` = keep the stored NPWP; `null` = clear it; string = digits to encrypt. */
  npwp: string | null | undefined
  registeredAddress: string | null
  picName: string | null
  picRole: string | null
  picEmail: string | null
  picPhone: string | null
}

const opt = (v: unknown, max: number) => (v === "" || v == null ? null : cleanText(v, max))

/** All optional (DEC-218): an empty profile never blocks anything. */
export function parseBusiness(b: Record<string, unknown>): FormResult<BusinessForm> {
  const e: FieldErrors = {}
  const entity = b.entityType === "" || b.entityType == null ? null : (ENTITY as readonly string[]).includes(String(b.entityType)) ? (b.entityType as BusinessForm["entityType"]) : undefined
  if (entity === undefined) e.entityType = "Pilih bentuk usaha dari daftar."
  const nib = b.nib === "" || b.nib == null ? null : String(b.nib).replace(/\D/g, "")
  if (nib !== null && nib.length !== 13) e.nib = "NIB terdiri dari 13 angka."
  // Omitted = keep the stored value; "" or null = clear; digits = replace.
  let npwp: string | null | undefined = undefined
  if (b.npwp === null || b.npwp === "") npwp = null
  else if (b.npwp !== undefined) {
    const d = String(b.npwp).replace(/\D/g, "")
    if (d.length !== 15 && d.length !== 16) e.npwp = "NPWP 15 atau 16 angka."
    else npwp = d
  }
  const email = b.picEmail === "" || b.picEmail == null ? null : String(b.picEmail).trim().toLowerCase()
  if (email !== null && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/.test(email)) e.picEmail = "Alamat email tidak valid."
  const phone = b.picPhone === "" || b.picPhone == null ? null : normalizePhone08(b.picPhone)
  if (b.picPhone && !phone) e.picPhone = "Nomor HP tidak valid."
  if (Object.keys(e).length) return { ok: false, errors: e }
  return {
    ok: true,
    value: { entityType: entity ?? null, legalName: opt(b.legalName, 120), brandName: opt(b.brandName, 80), nib, npwp, registeredAddress: opt(b.registeredAddress, 240), picName: opt(b.picName, 80), picRole: opt(b.picRole, 60), picEmail: email, picPhone: phone },
  }
}

/** `••••••••••••3456` — the only form an NPWP ever leaves the object in. */
export const maskNpwp = (digits: string) => `${"•".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`

/** What the label asks the recipient while the gerai has set nothing; the same text as the column default of `tenant_settings`. */
export const DEFAULT_UNBOXING_REMARK = "Rekam video saat buka paket untuk klaim"

export interface ReceiptForm {
  defaultLabelFormat: (typeof FORMATS)[number]
  unboxingRemark: string
  showCommission: boolean
}

export function parseReceipt(b: Record<string, unknown>): FormResult<ReceiptForm> {
  const e: FieldErrors = {}
  const fmt = (FORMATS as readonly string[]).includes(String(b.defaultLabelFormat)) ? (b.defaultLabelFormat as ReceiptForm["defaultLabelFormat"]) : null
  if (!fmt) e.defaultLabelFormat = "Pilih format label."
  const remark = typeof b.unboxingRemark === "string" ? b.unboxingRemark.replace(/\s+/g, " ").trim() : ""
  if (remark.length > 50) e.unboxingRemark = "Maksimal 50 karakter."
  if (/<|>|https?:\/\//i.test(remark)) e.unboxingRemark = "Tanpa tautan atau tanda < >."
  if (Object.keys(e).length) return { ok: false, errors: e }
  return { ok: true, value: { defaultLabelFormat: fmt!, unboxingRemark: remark, showCommission: b.showCommission === true } }
}

export interface PackingForm {
  items: Array<{ id: string | null; name: string; priceIdr: number; active: boolean }>
  serviceFeeEnabled: boolean
  serviceFeeIdr: number | null
}

export function parsePacking(b: Record<string, unknown>): FormResult<PackingForm> {
  const e: FieldErrors = {}
  const raw = Array.isArray(b.items) ? (b.items as Array<Record<string, unknown>>) : []
  if (raw.length > 20) e.items = "Maksimal 20 item packing."
  const items: PackingForm["items"] = []
  raw.slice(0, 20).forEach((it, i) => {
    const name = cleanText(it?.name, 40)
    const price = typeof it?.priceIdr === "number" ? it.priceIdr : Number(it?.priceIdr)
    if (!name || name.length < 2) e[`items.${i}.name`] = "Nama item minimal 2 huruf."
    if (!Number.isSafeInteger(price) || price < 0 || price > 1_000_000) e[`items.${i}.priceIdr`] = "Harga Rp 0–Rp 1.000.000."
    items.push({ id: typeof it?.id === "string" && /^[0-9a-f-]{36}$/.test(it.id) ? it.id : null, name: name ?? "", priceIdr: price, active: it?.active !== false })
  })
  const enabled = b.serviceFeeEnabled === true
  const fee = b.serviceFeeIdr === null || b.serviceFeeIdr === "" || b.serviceFeeIdr === undefined ? null : Number(b.serviceFeeIdr)
  if (enabled && (fee === null || !Number.isSafeInteger(fee) || fee < 1000 || fee > 200_000)) e.serviceFeeIdr = "Biaya layanan Rp 1.000–Rp 200.000."
  if (Object.keys(e).length) return { ok: false, errors: e }
  return { ok: true, value: { items, serviceFeeEnabled: enabled, serviceFeeIdr: enabled ? fee : fee !== null && Number.isSafeInteger(fee) && fee >= 1000 && fee <= 200_000 ? fee : null } }
}

/** Default packing catalogue offered before the owner edits it (visual 08 §2.3 examples, prices editable). */
export const DEFAULT_PACKING: Array<{ name: string; priceIdr: number }> = [
  { name: "Plastik", priceIdr: 1000 },
  { name: "Bubble wrap", priceIdr: 3000 },
  { name: "Kardus kecil", priceIdr: 5000 },
  { name: "Kardus sedang", priceIdr: 8000 },
]

/** Reads every settings section the owner pages need (NPWP masked). */
export async function settingsView(host: VaultHost, tenantId: string): Promise<SettingsView> {
  const { sql } = host.storage
  const o = sql.exec<{ id: string; name: string; whatsapp: string | null; opening_hours: string | null; mengantar_area_id: string | null; subdistrict_name: string | null; street_address: string | null; postal_code: string | null; logo_media_id: string | null; latitude: number | null; longitude: number | null }>("SELECT * FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0] ?? null
  const st = sql.exec<{ default_label_format: string; unboxing_remark_text: string; show_commission_on_quick_check: number; counter_service_fee_enabled: number; counter_service_fee_default_idr: number | null; cashier_may_pay_sender_cod: number }>("SELECT * FROM tenant_settings LIMIT 1").toArray()[0]
  const bp = sql.exec<Record<string, string | null>>("SELECT * FROM tenant_business_profiles LIMIT 1").toArray()[0]
  let npwpMasked: string | null = null
  if (bp?.encrypted_npwp) npwpMasked = maskNpwp(await decryptString(host.env.KEK_SECRET, bp.encrypted_npwp, `npwp:${tenantId}`))
  const items = sql.exec<{ id: string; name: string; price_idr: number; is_active: number }>("SELECT id, name, price_idr, is_active FROM packing_items ORDER BY sort_order, name").toArray()
  return {
    profile: o ? { name: o.name, whatsapp: o.whatsapp, openingHours: o.opening_hours, areaId: o.mengantar_area_id, areaLabel: o.subdistrict_name, street: o.street_address, postalCode: o.postal_code, logoMediaId: o.logo_media_id, latitude: o.latitude, longitude: o.longitude } : null,
    business: { entityType: bp?.entity_type ?? null, legalName: bp?.legal_name ?? null, brandName: bp?.brand_name ?? null, nib: bp?.nib ?? null, npwpMasked, registeredAddress: bp?.registered_address ?? null, picName: bp?.pic_name ?? null, picRole: bp?.pic_role ?? null, picEmail: bp?.pic_email ?? null, picPhone: bp?.pic_phone ?? null },
    receipt: { defaultLabelFormat: st?.default_label_format ?? "label_10x15_with_stub", unboxingRemark: st?.unboxing_remark_text ?? DEFAULT_UNBOXING_REMARK, showCommission: st?.show_commission_on_quick_check === 1 },
    packing: { items: (items.length ? items : DEFAULT_PACKING.map((d) => ({ id: "", name: d.name, price_idr: d.priceIdr, is_active: 1 }))).map((i) => ({ id: i.id || null, name: i.name, priceIdr: i.price_idr, active: i.is_active === 1 })), serviceFeeEnabled: st?.counter_service_fee_enabled === 1, serviceFeeIdr: st?.counter_service_fee_default_idr ?? null },
    cashierMayPay: st?.cashier_may_pay_sender_cod === 1,
  }
}

/** Writes one settings form (owner only — the API refuses Kasir before this call). Audited. */
export async function settingsWrite(host: VaultHost, tenantId: string, actorId: string, form: "profile" | "business" | "receipt" | "packing" | "cashier_payout", b: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: { status: number; code: string; message: string; fields?: Record<string, string> } }> {
  const { sql } = host.storage
  const now = Date.now()
  const invalid = (errors: Record<string, string>) => ({ ok: false as const, error: { status: 422, code: "INVALID_SETTINGS", message: Object.values(errors)[0]!, fields: errors } })
  const ensureSettings = () => sql.exec("INSERT INTO tenant_settings (tenant_id, updated_at) VALUES (?, ?) ON CONFLICT(tenant_id) DO NOTHING", tenantId, now)
  if (form === "profile") {
    const r = parseProfile(b, (sql.exec("SELECT name FROM tenant_outlets WHERE is_default = 1").toArray()[0]?.name as string | undefined) ?? null)
    if (!r.ok) return invalid(r.errors)
    const v = r.value
    if (v.logoMediaId && !sql.exec("SELECT 1 FROM media_objects WHERE id = ? AND purpose = 'logo'", v.logoMediaId).toArray().length) return invalid({ logoMediaId: "Logo tidak ditemukan. Unggah ulang." })
    const contactBefore = host.registeredContact()
    await host.upsertDefaultOutlet(tenantId, { name: v.name, areaId: v.areaId, areaLabel: v.areaLabel, street: v.street, postalCode: v.postalCode, latitude: v.latitude, longitude: v.longitude }, now)
    host.storage.transactionSync(() => {
      sql.exec(
        "UPDATE tenant_outlets SET whatsapp = ?, opening_hours = ?, logo_media_id = CASE WHEN ?5 THEN logo_media_id ELSE ?3 END, updated_at = ?4 WHERE is_default = 1",
        v.whatsapp,
        v.openingHours,
        v.logoMediaId ?? null,
        now,
        v.logoMediaId === undefined ? 1 : 0,
      )
      host.audit(tenantId, now, "user", actorId, "settings.profile", {})
    })
    await host.syncPickupContact(tenantId, contactBefore)
    return { ok: true }
  }
  if (form === "business") {
    const r = parseBusiness(b)
    if (!r.ok) return invalid(r.errors)
    const v = r.value
    const enc = typeof v.npwp === "string" ? await encryptString(host.env.KEK_SECRET, v.npwp, `npwp:${tenantId}`) : v.npwp
    host.storage.transactionSync(() => {
      sql.exec(
        `INSERT INTO tenant_business_profiles (tenant_id, entity_type, legal_name, brand_name, nib, encrypted_npwp, registered_address, pic_name, pic_role, pic_email, pic_phone, updated_by, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
         ON CONFLICT(tenant_id) DO UPDATE SET entity_type = ?2, legal_name = ?3, brand_name = ?4, nib = ?5, encrypted_npwp = CASE WHEN ?14 THEN encrypted_npwp ELSE ?6 END,
           registered_address = ?7, pic_name = ?8, pic_role = ?9, pic_email = ?10, pic_phone = ?11, updated_by = ?12, updated_at = ?13`,
        tenantId,
        v.entityType,
        v.legalName,
        v.brandName,
        v.nib,
        enc ?? null,
        v.registeredAddress,
        v.picName,
        v.picRole,
        v.picEmail,
        v.picPhone,
        actorId,
        now,
        enc === undefined ? 1 : 0,
      )
      // Audit records that the NPWP changed, never its value.
      host.audit(tenantId, now, "user", actorId, "settings.business", { npwp: enc === undefined ? "kept" : enc === null ? "cleared" : "set" })
    })
    return { ok: true }
  }
  if (form === "receipt") {
    const r = parseReceipt(b)
    if (!r.ok) return invalid(r.errors)
    host.storage.transactionSync(() => {
      ensureSettings()
      sql.exec("UPDATE tenant_settings SET default_label_format = ?, unboxing_remark_text = ?, show_commission_on_quick_check = ?, updated_at = ?, updated_by = ?", r.value.defaultLabelFormat, r.value.unboxingRemark, r.value.showCommission ? 1 : 0, now, actorId)
      host.audit(tenantId, now, "user", actorId, "settings.receipt", { format: r.value.defaultLabelFormat })
    })
    return { ok: true }
  }
  if (form === "packing") {
    const r = parsePacking(b)
    if (!r.ok) return invalid(r.errors)
    host.storage.transactionSync(() => {
      ensureSettings()
      const keep = new Set<string>()
      r.value.items.forEach((it, i) => {
        const id = it.id ?? crypto.randomUUID()
        keep.add(id)
        sql.exec(
          "INSERT INTO packing_items (id, name, price_idr, is_active, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, price_idr = excluded.price_idr, is_active = excluded.is_active, sort_order = excluded.sort_order, updated_at = excluded.updated_at",
          id,
          it.name,
          it.priceIdr,
          it.active ? 1 : 0,
          i,
          now,
        )
      })
      for (const row of sql.exec<{ id: string }>("SELECT id FROM packing_items").toArray()) if (!keep.has(row.id)) sql.exec("DELETE FROM packing_items WHERE id = ?", row.id)
      sql.exec("UPDATE tenant_settings SET counter_service_fee_enabled = ?, counter_service_fee_default_idr = ?, updated_at = ?, updated_by = ?", r.value.serviceFeeEnabled ? 1 : 0, r.value.serviceFeeIdr, now, actorId)
      host.audit(tenantId, now, "user", actorId, "settings.packing", { items: r.value.items.length, serviceFee: r.value.serviceFeeEnabled })
    })
    return { ok: true }
  }
  // `Kasir boleh bayar COD` (instant switch on Anggota).
  host.storage.transactionSync(() => {
    ensureSettings()
    sql.exec("UPDATE tenant_settings SET cashier_may_pay_sender_cod = ?, updated_at = ?, updated_by = ?", b.enabled === true ? 1 : 0, now, actorId)
    host.audit(tenantId, now, "user", actorId, "settings.cashier_payout", { enabled: b.enabled === true })
  })
  return { ok: true }
}
