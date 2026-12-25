// The Indonesian words for a shipment's codes, one set for the screens and the Kiriman CSV (AGENTS.md §2: never show raw
// identifiers). One label per shipment status, dispatch state and local custody event.
export const STATUS_LABEL: Record<string, string> = {
  draft: "Draf",
  issuing_in_flight: "Sedang diterbitkan",
  reconciliation_needed: "Sedang diperiksa",
  provider_unpaid_hold: "Menunggu saldo",
  failed: "Gagal diterbitkan",
  issued: "Resi terbit",
  ready_for_pickup: "Siap dijemput",
  handed_to_courier: "Diserahkan ke kurir",
  in_transit: "Dalam perjalanan",
  undelivery_hold: "Gagal antar",
  delivered: "Terkirim",
  rts_in_transit: "Retur dalam perjalanan",
  provider_returned: "Retur sudah diantar kembali",
  rts_at_gerai: "Retur di gerai",
  rts_returned_to_sender: "Retur sudah diambil pengirim",
  cancel_in_flight: "Sedang dibatalkan",
  cancel_unknown: "Pembatalan belum pasti",
  cancelled: "Dibatalkan",
  cancelled_local: "Dibatalkan di gerai",
  lost: "Hilang",
  received_at_gerai: "Diterima di gerai",
}

export const COD_MODE_LABEL: Record<string, string> = { none: "Non-COD", buyer_bears_fee: "COD", sender_bears_fee: "COD", cod_all_in: "COD", dfod: "COD Ongkir" }
export const PAYMENT_LABEL: Record<string, string> = { paid: "Lunas", unpaid: "Belum dibayar", not_required: "Tanpa tagihan", voided: "Dibatalkan" }
export const PAYMENT_METHOD_LABEL: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }

/** The label of a code: null for no code, and a neutral phrase for an unknown one, never the code itself. */
export const codeLabel = (labels: Record<string, string>, code: string | null): string | null => (code ? (labels[code] ?? "Status lain") : null)
