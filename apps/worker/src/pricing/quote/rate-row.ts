// One Mengantar rate row as plain values, the same for the gerai's keyed estimate and the public one (DEC-409).
import type { CourierRate } from "@gx/mengantar-sdk"
import { canonicalEta } from "../../do/gerai-vault/customer-display"
import type { ObservedRate } from "../../do/gerai-vault/types"
import { isFlatRate } from "./engine"

/** Any of the flags Seller Web reads as "Pickup tidak tercover"; a missing or null flag is unknown, not "no pickup". */
export const noPickup = (r: CourierRate) => r.unsupportedPickup === true || r.unsupportedOriginSicepat === true || r.unsupportedOriginSpx === true

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)

/** `k`: the service code after `RATE_KEY_ALIASES`. */
export const rateRow = (k: string, r: CourierRate): ObservedRate => ({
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
})
