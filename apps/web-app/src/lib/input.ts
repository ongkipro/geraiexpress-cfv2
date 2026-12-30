// Shared input sanitisers for numeric-only and numeric-formatted fields across web-app forms.
// Phone keeps `+`, `-`, spaces, `()`, `.` so Indonesian copy-paste (`+62 812-3456-7890`) works while stray letters are blocked.

import { isWeightInBounds, parseWeight, unitMistake } from "@gx/domain/weight"

export { parseWeight }

export const sanitizePhone = (raw: string) => raw.replace(/[^\d+\s\-().]/g, "").slice(0, 20)
export const sanitizeDigits = (raw: string, max: number) => raw.replace(/\D/g, "").slice(0, max)
export const sanitizeDecimal = (raw: string) => raw.replace(/[^\d.,]/g, "").slice(0, 12)
export const sanitizeCm = (raw: string) => raw.replace(/[^\d.,]/g, "").slice(0, 5)
/** A typed size as whole cm, rounded up (`12,5` is 13): the API takes integers. Unreadable text is NaN. */
export const wholeCm = (raw: string) => Math.ceil(Number(raw.replace(",", ".")))
export const sanitizeCoord = (raw: string) => raw.replace(/[^\d.,-]/g, "").slice(0, 20)
export const sanitizeNpwp = (raw: string) => raw.replace(/[^\d.\-\s]/g, "").slice(0, 24)
export const sanitizeDateDmy = (raw: string) => raw.replace(/[^\d/]/g, "").slice(0, 10)

/**
 * One-tap fix for a unit mistake (spec 03 Path B.1): the same typed number read in the other unit, or null when there
 * is no mistake or the other reading is not a valid weight either.
 */
export function weightUnitFix(raw: string, u: "gram" | "kg"): { unit: "gram" | "kg"; gram: number } | null {
  const parsed = parseWeight(raw, u)
  if (!parsed || !unitMistake(u === "gram" ? parsed : parsed / 1000, u)) return null
  const unit = u === "gram" ? "kg" : "gram"
  const gram = parseWeight(raw, unit)
  return isWeightInBounds(gram) ? { unit, gram } : null
}
