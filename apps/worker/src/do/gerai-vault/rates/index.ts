// Live Mengantar estimates of this gerai (TASK-207, spec 02 §1): one estimate as plain values, and the discount probe.
import { MengantarError, RATE_KEY_ALIASES, type Courier, type CourierRate } from "@gx/mengantar-sdk"
import { publicClient } from "../../../mengantar/factory"
import { canonicalEta } from "../customer-display"
import { choosePickupSlot, pickupHour, reservedSlots } from "../pickup/slot"
import { isKeyRejected } from "../core/refusals"
import { isFlatRate, NORMAL_RATE_AREA_ID } from "../../../pricing/quote/engine"
import type { ObservedRate, VaultRefusal } from "../types"
import type { VaultHost } from "../core/host"

/** The courier that picks up a service: its cargo, ECO and Lite rows have no pickup of their own. */
const courierOfService = (service: string) => (service === "JTEco" ? "JT" : service === "SAPLite" ? "Sap" : service.replace(/Cargo$/, ""))

/** Any of the flags Seller Web reads as "Pickup tidak tercover"; a missing or null flag is unknown, not "no pickup". */
export const noPickup = (r: CourierRate) => r.unsupportedPickup === true || r.unsupportedOriginSicepat === true || r.unsupportedOriginSpx === true

/**
 * Probes `courier=all` estimates for discount verification & Mengantar sync.
 * Uses 1 kg first; in live Mengantar also runs a cross-area hub probe if any service was unsupported intra-area,
 * a probe to an area without flat rates while a courier is unread or answered only its flat one (DEC-379), and a 10 kg probe
 * whenever cargo discount fields were absent at 1 kg.
 */
export async function observeRates(host: VaultHost, tenantId: string, areaId: string): Promise<{ ok: true; value: Record<string, ObservedRate> } | { ok: false; refused: VaultRefusal | "NO_KEY" | "KEY_REJECTED" | "PROVIDER_ERROR" }> {
  const first = await host.estimateRates(tenantId, { originId: areaId, destinationId: areaId, courier: "all", weightKg: 1 })
  // Each refusal says something else to the operator: Mengantar that did not answer is not a missing key.
  if (!first.ok) return { ok: false, refused: first.refused }
  const merged: Record<string, ObservedRate> = { ...first.value }
  // Mengantar leaves J&T ECO out of the answer where it has no ECO tariff, instead of marking it unsupported (DEC-396).
  // Listed here as refused, so the other routes are tried and the service does not stay "unread" for ever.
  if (merged.JT && !merged.JTEco) merged.JTEco = { ...merged.JT, unsupported: true, price: null, discount: null, discountPercent: null, discountExtra: null, discountExtraPercent: null, estimatedPrice: null, estimatedSpecialPrice: null, flat: false }
  const hasCargoGap = (rates: Record<string, ObservedRate>) =>
    Object.entries(rates).some(
      ([k, r]) =>
        /cargo/i.test(k) &&
        (r.unsupported || (r.cargoDiscount === null && (r.cargoDiscountPercent ?? null) === null)),
    )
  const hasRegularGap = (rates: Record<string, ObservedRate>) =>
    Object.entries(rates).some(
      ([k, r]) => !/cargo/i.test(k) && (r.unsupported || (r.discount === null && r.discountPercent === null)),
    )

  // A flat rate says nothing about the account's percentage, so that is read on another route.
  const takeNormal = (rates: Record<string, ObservedRate>) => {
    for (const [k, r] of Object.entries(rates)) {
      const cur = merged[k]
      const unread = !cur || cur.unsupported || (cur.discount === null && cur.discountPercent === null)
      const readable = !r.unsupported && (r.discount !== null || r.discountPercent !== null)
      if (readable && (unread || (cur.flat && !r.flat))) merged[k] = r
    }
  }
  takeNormal(first.value)

  let destId = areaId
  let complete = true
  if (host.env.MENGANTAR_PUBLIC_ORIGIN !== "mock" && (hasRegularGap(merged) || hasCargoGap(merged))) {
    const key = await host.sellerKey(tenantId)
    if (key) {
      for (const kw of ["Gambir", "Coblong"]) {
        const hits = await publicClient(host.env, key.key, tenantId)
          .searchArea(kw)
          .catch(() => [])
        const alt = hits.find((h) => h._id && h._id !== areaId)?._id
        if (alt) {
          destId = alt
          break
        }
      }
    }
    if (destId !== areaId && hasRegularGap(merged)) {
      const cross = await host.estimateRates(tenantId, { originId: areaId, destinationId: destId, courier: "all", weightKg: 1 })
      if (cross.ok) takeNormal(cross.value)
      else complete = false
    }
  }
  if (hasRegularGap(merged) || Object.values(merged).some((r) => r.flat || r.unsupported)) {
    const far = await host.estimateRates(tenantId, { originId: areaId, destinationId: NORMAL_RATE_AREA_ID, courier: "all", weightKg: 1 })
    if (far.ok) takeNormal(far.value)
    else complete = false
  }

  if (hasCargoGap(merged)) {
    const cargo = await host.estimateRates(tenantId, { originId: areaId, destinationId: destId, courier: "all", weightKg: 10 })
    if (!cargo.ok) complete = false
    else {
      for (const [k, r] of Object.entries(cargo.value)) {
        if (!/cargo/i.test(k)) continue
        const hasCargoRate = !r.unsupported && (r.cargoDiscount !== null || (r.cargoDiscountPercent ?? null) !== null)
        if (!hasCargoRate) continue
        const cur = merged[k]
        merged[k] = cur
          ? {
              ...cur,
              unsupported: false,
              cargoPrice: r.cargoPrice ?? cur.cargoPrice,
              cargoDiscount: r.cargoDiscount ?? cur.cargoDiscount,
              cargoDiscountPercent: r.cargoDiscountPercent ?? cur.cargoDiscountPercent,
              cargoDiscountExtra: r.cargoDiscountExtra ?? cur.cargoDiscountExtra,
              cargoDiscountExtraPercent: r.cargoDiscountExtraPercent ?? cur.cargoDiscountExtraPercent,
              cargoEstimatedPrice: r.cargoEstimatedPrice ?? cur.cargoEstimatedPrice,
              cargoEstimatedSpecialPrice: r.cargoEstimatedSpecialPrice ?? cur.cargoEstimatedSpecialPrice,
              minimumWeightCargo: r.minimumWeightCargo ?? cur.minimumWeightCargo,
            }
          : r
      }
    }
  }
  for (const [k, r] of Object.entries(merged)) merged[k] = { ...r, ...(r.unsupported && !complete ? {} : { offered: !r.unsupported }) }
  return { ok: true, value: merged }
}

/**
 * Mengantar `/order/estimate` with this gerai's key (the key never leaves the object). Returns plain numbers only;
 * a provider failure is a refusal, never an exception across the RPC boundary.
 */
export async function estimateRates(host: VaultHost, tenantId: string, q: { originId: string; destinationId: string; courier: Courier | "all"; weightKg: number; codAmountIdr?: number; dangerousGoods?: boolean }, now: number): Promise<{ ok: true; value: Record<string, ObservedRate> } | { ok: false; refused: VaultRefusal | "NO_KEY" | "KEY_REJECTED" | "PROVIDER_ERROR"; message?: string; /** No answer, a 5xx or a 429: the same question may be answered later. */ transient?: boolean }> {
  if (host.restricted()) return { ok: false, refused: "KEY_REJECTED" }
  const key = await host.sellerKey(tenantId)
  if (!key) return { ok: false, refused: "NO_KEY" }
  let rates: Record<string, CourierRate>
  try {
    rates = await publicClient(host.env, key.key, tenantId).estimate({ originId: q.originId, destinationId: q.destinationId, courier: q.courier, weightKg: q.weightKg, codAmountIdr: q.codAmountIdr, dangerousGoods: q.dangerousGoods })
  } catch (err) {
    return { ok: false, refused: isKeyRejected(err) ? "KEY_REJECTED" : "PROVIDER_ERROR", message: err instanceof Error ? err.message.slice(0, 200) : "estimate failed", transient: err instanceof MengantarError && (err.ambiguous || err.status === 429) }
  }
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
  const outlet = host.storage.sql.exec<{ address_id: string | null; pinpoint: number }>("SELECT mengantar_address_id AS address_id, latitude IS NOT NULL AND longitude IS NOT NULL AS pinpoint FROM tenant_outlets WHERE is_default = 1 LIMIT 1").toArray()[0]
  const reserved = reservedSlots(host.storage.sql, outlet?.address_id ?? null)
  const preferredHour = pickupHour(host.storage.sql)
  const value: Record<string, ObservedRate> = {}
  for (const [rawKey, r] of Object.entries(rates)) {
    const k = RATE_KEY_ALIASES[rawKey] ?? rawKey
    const courier = courierOfService(k)
    value[k] = {
      unsupported: r.unsupported === true,
      unsupportedCod: r.unsupported_cod === true,
      unsupportedPickup: noPickup(r),
      price: n(r.price),
      discount: n(r.discount),
      discountPercent: n(r.discountPercent),
      discountExtra: n(r.discountExtra),
      discountExtraPercent: n(r.discountExtraPercent),
      flat: !/cargo/i.test(k) && isFlatRate(r),
      codFee: n(r.codFee),
      estimatedPrice: n(r.estimatedPrice),
      estimatedSpecialPrice: n(r.estimatedSpecialPrice),
      cargoPrice: n(r.cargoPrice),
      cargoDiscount: n(r.cargoDiscount),
      cargoDiscountPercent: n(r.cargoDiscountPercent),
      cargoDiscountExtra: n(r.cargoDiscountExtra),
      cargoDiscountExtraPercent: n(r.cargoDiscountExtraPercent),
      cargoEstimatedPrice: n(r.cargoEstimatedPrice),
      cargoEstimatedSpecialPrice: n(r.cargoEstimatedSpecialPrice),
      minimumWeightCargo: n(r.minimumWeightCargo),
      dgSupported: typeof r.isDangerousGoodsSupported === "boolean" ? r.isDangerousGoodsSupported : null,
      minipack: r.isMinipack === true,
      // Some couriers answer `-` (J&T) or "undefined", others English ("1 - 2 days"): one Indonesian form or none.
      eta: canonicalEta(r.estimate_delivery) ?? canonicalEta(r.estimatedDate),
      nextPickupAt: choosePickupSlot({ courier, windows: r.pickupSchedule ?? null, reserved, preferredHour, now })?.startsAtMs ?? null,
      pinpointMissing: courier === "pos" && outlet?.pinpoint !== 1,
    }
  }
  return { ok: true, value }
}
