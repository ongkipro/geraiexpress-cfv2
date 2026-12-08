// One Indonesian label per shipment status, dispatch state and local custody event (AGENTS.md §2: never show
// raw identifiers). Unknown values fall back to a neutral phrase, never the identifier itself.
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
  provider_returned: "Retur diterima kurir",
  rts_at_gerai: "Retur di gerai",
  rts_returned_to_sender: "Retur sudah diambil pengirim",
  cancel_in_flight: "Sedang dibatalkan",
  cancel_unknown: "Pembatalan diperiksa",
  cancelled: "Dibatalkan",
  cancelled_local: "Dibatalkan di gerai",
  lost: "Hilang",
  received_at_gerai: "Diterima di gerai",
}

export const statusLabel = (s: string | null | undefined): string => (s ? STATUS_LABEL[s] ?? "Status lain" : "—")

// A courier history row is an event, not the shipment's summary status: `mapMengantarCategory` folds several
// categories into one status (PICKUP FAILED → ready_for_pickup), which is right for the shipment and wrong as the
// name of that event. Categories whose summary label would misname the event get their own label here.
const EVENT_LABEL: Record<string, string> = {
  "PENDING PICKUP": "Menunggu dijemput kurir",
  "PICKUP FAILED": "Penjemputan gagal",
  "PICKED UP": "Dijemput kurir",
  PICKED: "Dijemput kurir",
  "HANDOVER COURIER": "Diserahkan ke kurir",
  "ON DELIVERY": "Sedang diantar kurir",
  "DELIVERY COURIER": "Sedang diantar kurir",
  "PREPARING FOR RTS": "Retur disiapkan",
  "DELIVERY RETURN": "Retur sedang diantar",
  RETURNED: "Retur sudah diantar kembali",
  "RTS DELIVERED": "Retur sudah diantar kembali",
  "RETURN DELIVERED": "Retur sudah diantar kembali",
}

/** Label of one history event: its own name when the category has one, else the mapped status label; null if neither. */
export const eventLabel = (rawCategory: string | null | undefined, mapped: string | null | undefined): string | null =>
  EVENT_LABEL[(rawCategory ?? "").trim().toUpperCase()] ?? (mapped ? statusLabel(mapped) : null)

const COURIER_LABEL: Record<string, string> = {
  jne: "JNE",
  jt: "J&T Express",
  sicepat: "SiCepat",
  sap: "SAP Express",
  lion: "Lion Parcel",
  anteraja: "Anteraja",
  idexpress: "iDexpress",
  pos: "Pos Indonesia",
  spx: "SPX Express",
}

export const courierLabel = (code: string | null | undefined): string => (code ? COURIER_LABEL[code.toLowerCase()] ?? code : "—")

const CLAIM_KIND_LABEL: Record<string, string> = {
  rusak: "rusak",
  hilang: "hilang",
  isi_kurang: "isi kurang",
  terlambat: "terlambat",
}

export const claimKindLabel = (kind: string | null | undefined): string => (kind ? CLAIM_KIND_LABEL[kind] ?? "lainnya" : "—")
