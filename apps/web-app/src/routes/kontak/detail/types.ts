import type { StatusTone } from "../../../components/admin/page"
import { shipmentColour } from "../../../lib/status"
import type { RiskBadge } from "../shared"

export interface SenderDetail {
  id: string
  sender_kind: "walk_in" | "reseller_dropship"
  true_name: string
  true_phone: string
  wa_verified_at: number | null
  true_street: string | null
  true_area_id: string | null
  true_area_label: string | null
  true_postal_code?: string | null
  display_brand_name: string | null
  display_brand_phone: string | null
  hide_gerai_branding: number
  shipments_count: number
  is_archived: number
}

export interface RecipientDetail {
  id: string
  name: string
  phone: string
  mengantar_area_id: string | null
  subdistrict_name: string | null
  postal_code: string | null
  street_address: string
  address_note: string | null
  cod_delivered_count: number
  cod_rts_count: number
  shipments_count?: number
  is_archived: number
  risk: { badge: RiskBadge; rtsBps: number | null }
}

export interface HistoryRow {
  slug: string
  created_at: number
  issued_at: number | null
  courier_code: string
  service_code: string
  awb_number: string | null
  status: string
  dispatch_state: string
  cod_fee_mode: string
  counter_due_idr: number
  cod_collection_total_idr: number
  counter_payment_status: string
  counter_payment_method: string | null
  counterparty_id: string | null
  counterparty_name: string | null
  counterparty_area: string | null
  latest_event_category: string | null
  latest_event_status: string | null
  latest_event_text: string | null
  latest_event_at: number | null
}

export interface HistorySummary {
  total: number
  in_progress: number
  delivered: number
  rts: number
  cancelled: number
  lost: number
  failed: number
  total_due_idr: number
  last_shipment_at: number | null
}

export interface HistoryResp {
  items: HistoryRow[]
  summary: HistorySummary
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
export const day = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
export const waHref = (phone: string) => {
  const digits = phone.replace(/\D/g, "")
  return digits ? `https://wa.me/62${digits.replace(/^(62|0)/, "")}` : null
}
// DEC-278: one shipment colour map for every page (`lib/status.ts`).
export const statusTone = (dispatchState: string, status: string): StatusTone => shipmentColour(dispatchState, status)
export const METHOD_LABEL: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
