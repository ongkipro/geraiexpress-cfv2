// Shared input sanitisers for numeric-only and numeric-formatted fields across web-app forms.
// Phone keeps `+`, `-`, spaces, `()`, `.` so Indonesian copy-paste (`+62 812-3456-7890`) works while stray letters are blocked.

import { isWeightInBounds, unitMistake } from "@gx/domain/weight"

export const sanitizePhone = (raw: string) => raw.replace(/[^\d+\s\-().]/g, "").slice(0, 20)
export const sanitizeDigits = (raw: string, max: number) => raw.replace(/\D/g, "").slice(0, max)
export const sanitizeDecimal = (raw: string) => raw.replace(/[^\d.,]/g, "").slice(0, 12)
export const sanitizeCoord = (raw: string) => raw.replace(/[^\d.,-]/g, "").slice(0, 20)
export const sanitizeNpwp = (raw: string) => raw.replace(/[^\d.\-\s]/g, "").slice(0, 24)
export const sanitizeDateDmy = (raw: string) => raw.replace(/[^\d/]/g, "").slice(0, 10)

/** Parse weight input per unit: in gram mode treat Indonesian thousand separators (`1.500` → 1500 g). */
export function parseWeight(raw: string, u: "gram" | "kg"): number {
  const s = raw.trim()
  if (!s) return 0
  if (u === "gram") {
    // Strip dot thousand grouping (`1.500`, `10.000`) while still tolerating a decimal comma (`1000,5`).
    const normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s.replace(",", ".")
    const n = Number(normalized)
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
  }
  const n = Number(s.replace(",", "."))
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0
}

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
