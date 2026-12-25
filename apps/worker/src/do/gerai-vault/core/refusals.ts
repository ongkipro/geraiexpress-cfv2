// Refusals about the account or this system, never about a parcel.
import { MengantarError } from "@gx/mengantar-sdk"
import type { DispatchError } from "../dispatch"
import { ACCESS_COPY, type AccessCode } from "../dispatch/cause"

/**
 * Mengantar answers an invalid, replaced or unpermitted key with `403 "Not allowed"`: without a code, or with
 * `NOT_ALLOWED` on pay-unpaid. A 403 with any other code or text has another cause.
 */
export const isKeyRejected = (err: unknown) => err instanceof MengantarError && err.status === 403 && (!err.code || err.code === "NOT_ALLOWED") && /^not allowed\.?$/i.test(err.message.trim())
/** The account or this system was refused, not the parcel; `null` for every other error. */
export function accessRefusal(err: unknown): { code: AccessCode; message: string } | null {
  if (isKeyRejected(err)) return { code: "KEY_REJECTED", message: ACCESS_COPY.KEY_REJECTED }
  if (err instanceof MengantarError && err.status === 403 && (err.code === "IP_NOT_ALLOWED" || /^forbidden\.?$|\bip\b.{0,40}(not allowed|blocked)/i.test(err.message.trim()))) return { code: "ACCESS_BLOCKED", message: ACCESS_COPY.ACCESS_BLOCKED }
  return null
}
/** The refusal of `keyForDispatch` as the answer of an issue, a payment, a read-back or a cancel. */
export const keyRefusal = (code: "KEY_ROTATING" | "NO_KEY" | "KEY_REJECTED"): DispatchError => ({
  status: 409,
  code,
  message: code === "KEY_REJECTED" ? ACCESS_COPY.KEY_REJECTED : code === "KEY_ROTATING" ? "Kunci Mengantar sedang diganti. Coba lagi sebentar lagi." : "Gerai belum terhubung ke Mengantar.",
})
