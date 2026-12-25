/**
 * The weight Mengantar bills for an INV, in grams: the kilograms its price and order were made with, after the
 * courier's own rounding. A quote without a readable one falls back to the stored weight.
 */
export function billedGram(q: { provider_weight_kg_text?: string | null; billable_weight_gram: number }): number {
  const gram = Math.round(Number(q.provider_weight_kg_text) * 1000)
  return gram > 0 ? gram : q.billable_weight_gram
}
