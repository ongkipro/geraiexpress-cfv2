// The pickup reference and the saved dropshipper that one create-order sends, looked up at Mengantar when missing.
import { publicClient } from "../../../mengantar/factory"
import { pickupVolume, RATE_KEY_ALIASES, type Courier } from "@gx/mengantar-sdk"
import { movedOrigin, QUOTE_EXPIRED, type DispatchError, type PickupRef } from "./index"
import { noPickupMessage, SPX_NO_SLOT_AT_ISSUE_MESSAGE } from "../../../pricing/quote/messages"
import { choosePickupSlot, pickupHour, reservedSlots, type SpxWindows } from "../pickup/slot"
import type { VaultHost } from "../core/host"
import { accessRefusal } from "../core/refusals"
import { noPickup } from "../../../pricing/quote/rate-row"

/** The default outlet as the pickup needs it. */
export function pickupOutlet(host: VaultHost) {
  return (
    host.storage.sql
      .exec<{ id: string; name: string; pic_name: string | null; pic_phone: string | null; whatsapp: string | null; mengantar_area_id: string | null; mengantar_address_id: string | null; street_address: string | null; latitude: number | null; longitude: number | null }>(
        "SELECT id, name, pic_name, pic_phone, whatsapp, mengantar_area_id, mengantar_address_id, street_address, latitude, longitude FROM tenant_outlets WHERE is_default = 1 LIMIT 1",
      )
      .toArray()[0] ?? null
  )
}

/**
 * Pickup reference for one create-order (Mengantar v2.0.0, DEC-238): registers the outlet address once (with
 * `PICKUP_PIC`/`PICKUP_PIC_PHONE`, and `pinpointData` when the outlet has coordinates); a `scheduledPickup` reuses or
 * reserves a `POST /time` slot ≥ 120 min ahead in WIB (SPX: inside an open `pickupSchedule` window) and sends the
 * vehicle `volume` from the billable weight. Pos Indonesia scheduled pickup needs the outlet coordinates. A courier
 * that does not pick up at the origin is refused unless the gerai chose `Antar ke agen`; the mode is never switched.
 * The outlet is read again after every wait: another parcel may have registered its address meanwhile, and the owner
 * may have moved it, in which case the lookups start over.
 */
export async function pickupFor(host: VaultHost, tenantId: string, q: { courier_code: string; service_code: string; billable_weight_gram: number; origin_area_id: string; destination_area_id: string; provider_weight_kg_text: string }, apiKey: string, now: number): Promise<{ ok: true; value: PickupRef & { outletId: string } } | { ok: false; error: DispatchError }> {
  const sql = host.storage.sql
  const o = pickupOutlet(host)
  if (!o?.mengantar_area_id) return { ok: false, error: { status: 409, code: "NO_PICKUP_AREA", message: "Titik jemput gerai belum diatur." } }
  // The outlet moved to another area after the price was read: that price is not for the new place.
  if (movedOrigin(sql, q.origin_area_id)) return { ok: false, error: QUOTE_EXPIRED }
  // Mengantar requires PICKUP_PIC_PHONE and PICKUP_ADDRESS when the address is registered (v2.0.0 add-users-address).
  if (!o.mengantar_address_id && (!(o.whatsapp ?? o.pic_phone) || !o.street_address)) {
    return { ok: false, error: { status: 409, code: "PICKUP_CONTACT_REQUIRED", message: "Alamat lengkap dan nomor WhatsApp gerai belum diisi. Lengkapi di Pengaturan › Profil Gerai." } }
  }
  const pref = sql.exec<{ pickup_mode: string }>("SELECT pickup_mode FROM tenant_courier_prefs WHERE courier_code = ?", q.courier_code).toArray()[0]
  const type: "dropOff" | "scheduledPickup" = pref?.pickup_mode === "drop_off_only" ? "dropOff" : "scheduledPickup"
  const pinpoint = typeof o.latitude === "number" && typeof o.longitude === "number" ? { lat: o.latitude, lng: o.longitude } : null
  if (type === "scheduledPickup" && q.courier_code === "pos" && !pinpoint) {
    return { ok: false, error: { status: 409, code: "PICKUP_PINPOINT_REQUIRED", message: "Penjemputan Pos Indonesia butuh titik koordinat gerai. Isi Latitude dan Longitude di Pengaturan › Profil Gerai." } }
  }
  const client = publicClient(host.env, apiKey, tenantId)
  // SPX only books inside a slot it has open; the estimate tells which (absent → no SPX-specific narrowing).
  let windows: SpxWindows | null = null
  if (type === "scheduledPickup") {
    // Coverage is read again here, for the area the courier is sent to now: the quote may be older than a change of
    // coverage, outlet or the gerai's own choice. A failed estimate says nothing about pickup, so it refuses nothing.
    const est = await client.estimate({ originId: o.mengantar_area_id, destinationId: q.destination_area_id, courier: q.courier_code as Courier, weightKg: Number(q.provider_weight_kg_text) }).catch(() => null)
    if (Object.entries(est ?? {}).some(([k, r]) => [q.courier_code, q.service_code].includes(RATE_KEY_ALIASES[k] ?? k) && noPickup(r))) {
      return { ok: false, error: { status: 409, code: "PICKUP_UNAVAILABLE", message: `${noPickupMessage(q.courier_code)} Kiriman belum diterbitkan.` } }
    }
    windows = est?.spx?.pickupSchedule ?? null
  }
  const { mengantar_address_id: _known, ...place } = o
  /** The registered address as it is now; `moved` once the owner changed the outlet these lookups were made for. */
  const current = (): { moved: boolean; addressId: string | null } => {
    const { mengantar_address_id: addressId = null, ...at } = pickupOutlet(host) ?? {}
    return { moved: JSON.stringify(at) !== JSON.stringify(place), addressId }
  }
  const contact = { areaId: o.mengantar_area_id, name: o.name, pic: o.pic_name ?? o.name, phone: o.whatsapp ?? o.pic_phone ?? "", address: o.street_address ?? o.name, pinpoint }
  // Two parcels issued at the same moment share one registration and one slot: Mengantar makes a new one per call. An
  // address made for an outlet that moved meanwhile is not stored.
  const register = () =>
    host.shared(JSON.stringify(contact), async () => {
      const id = await client.saveAddress(contact)
      if (!current().moved) sql.exec("UPDATE tenant_outlets SET mengantar_address_id = ?, updated_at = ? WHERE id = ? AND mengantar_address_id IS NULL", id, Date.now(), o.id)
    })
  let retried = false
  for (;;) {
    const { moved, addressId } = current()
    if (moved) return host.pickupFor(tenantId, q, apiKey, now)
    if (!addressId) {
      try {
        await register()
      } catch (err) {
        const access = accessRefusal(err)
        if (access) return { ok: false, error: { status: 409, ...access } }
        return { ok: false, error: { status: 502, code: "PICKUP_ADDRESS_FAILED", message: "Alamat jemput gerai belum bisa didaftarkan ke Mengantar. Coba lagi." } }
      }
      continue
    }
    if (type === "dropOff") return { ok: true, value: { type, addressId, outletId: o.id } }
    const slot = choosePickupSlot({ courier: q.courier_code, windows, reserved: reservedSlots(sql, addressId), preferredHour: pickupHour(sql), now })
    if (!slot) return { ok: false, error: { status: 409, code: "NO_PICKUP_SLOT", message: SPX_NO_SLOT_AT_ISSUE_MESSAGE } }
    if (slot.timeId) return { ok: true, value: { type, addressId, timeId: slot.timeId, slotAt: slot.startsAtMs, volume: pickupVolume(q.billable_weight_gram), outletId: o.id } }
    try {
      await host.shared(`${addressId} ${slot.date} ${slot.time}`, async () => {
        const timeId = await client.reserveTime(addressId, slot.date, slot.time)
        sql.exec("INSERT OR REPLACE INTO pickup_time_slots (address_id, slot_date, slot_time, time_id, starts_at, created_at) VALUES (?, ?, ?, ?, ?, ?)", addressId, slot.date, slot.time, timeId, slot.startsAtMs, Date.now())
        sql.exec("DELETE FROM pickup_time_slots WHERE starts_at < ?", now - 86_400_000)
      })
    } catch (err) {
      const access = accessRefusal(err)
      if (access) return { ok: false, error: { status: 409, ...access } }
      // `404 address not found`: the saved pickup address was deleted at Mengantar. It is forgotten only while it is
      // still the saved one: another parcel may have registered the new one, with its slot, already.
      if ((err as { status?: number | null }).status !== 404 || retried) return { ok: false, error: { status: 502, code: "PICKUP_TIME_FAILED", message: "Jadwal jemput belum bisa dipesan ke Mengantar. Coba lagi." } }
      retried = true
      sql.exec("UPDATE tenant_outlets SET mengantar_address_id = NULL WHERE id = ? AND mengantar_address_id = ?", o.id, addressId)
    }
  }
}

/** Saved Mengantar dropshipper for a sender brand (cached on the contact by exact name|phone), or null. */
export async function dropshipperFor(host: VaultHost, tenantId: string, apiKey: string, senderId: string, name: string, phone: string): Promise<{ id: string; name: string; phone: string } | null> {
  const sql = host.storage.sql
  const n = name.slice(0, 30).trim()
  const k = `${n}|${phone}`
  const hit = sql.exec<{ mengantar_dropshipper_id: string | null; mengantar_dropshipper_key: string | null }>("SELECT mengantar_dropshipper_id, mengantar_dropshipper_key FROM sender_contacts WHERE id = ?", senderId).toArray()[0]
  if (hit?.mengantar_dropshipper_id && hit.mengantar_dropshipper_key === k) return { id: hit.mengantar_dropshipper_id, name: n, phone }
  try {
    const d = await publicClient(host.env, apiKey, tenantId).saveDropshipper(n, phone)
    host.storage.transactionSync(() => {
      sql.exec("UPDATE sender_contacts SET mengantar_dropshipper_id = ?, mengantar_dropshipper_key = ? WHERE id = ?", d.id, k, senderId)
      sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = 'ok'")
    })
    return { id: d.id, name: d.name, phone: d.phone }
  } catch (err) {
    // Only the documented "feature is off"; a rejected key or a blocked IP says nothing about the feature.
    const e = err as { status?: number | null; message?: string }
    if (e.status === 403 && /dropshipper feature is not enabled/i.test(e.message ?? "")) sql.exec("UPDATE tenant_settings SET mengantar_dropshipper_state = 'disabled'")
    return null
  }
}
