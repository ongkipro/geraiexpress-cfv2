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
  cancel_unknown: "Pembatalan belum pasti",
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
  PICKUP_FAILED_API: "Penjemputan gagal",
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
  "RETURN FAILED": "Pengembalian paket gagal",
  // Categories below are history-only (no status change, spec 01 §3) except ORIGIN GATEWAY, which maps to
  // in_transit: named so the operator never reads provider English. Labels stay neutral — one category groups
  // different courier scans (JNE ORIGIN GATEWAY covers a counter drop and a sorting centre) and several occur on
  // both the forward and the return leg, so none names a place, a direction or a finished action.
  // Category names per the Mengantar Order Status Reference Sheet, read 2026-12-08.
  OUTGOING: "Diproses dalam perjalanan",
  INCOMING: "Tiba di fasilitas kurir",
  "IN WAREHOUSE": "Di gudang kurir",
  "ON TRANSIT": "Dalam perjalanan",
  "ON PROCESS": "Diproses kurir",
  "ORIGIN GATEWAY": "Diproses di wilayah asal",
  "GATEWAY PROCESS": "Diproses dalam jaringan kurir",
  "INBOUND PROCESS": "Diproses dalam jaringan kurir",
  "ON HOLD": "Paket menunggu proses lanjutan",
  REDELIVERY: "Pengantaran ulang",
  "DELIVERY PROBLEM": "Kendala pengantaran",
  "SHIPPING PROBLEM": "Kendala pengiriman",
  "SHIPMENT PROBLEM": "Kendala pengiriman",
  "SHIPMENT ISSUE": "Kendala pengiriman",
  "SHIPMENT BREACH": "Kendala pengiriman",
  IRREGULARITY: "Kendala pengiriman",
  "SHIPMENT DAMAGE": "Paket rusak",
  MISSING: "Paket dilaporkan hilang",
  "PARCEL LOST": "Paket dilaporkan hilang",
  "CLAIM PROCESS": "Klaim sedang diproses",
  "CLOSE BY SYSTEM": "Ditutup otomatis",
  // Local: the owner took this INV back out of a handover (`Paket Masih di Gerai`, spec 04 §1.8).
  HANDOVER_UNDONE: "Paket masih di gerai",
  "TAKE SELF": "Pengambilan mandiri",
}

/** Label of one history event: its own name when the category has one, else the mapped status label; null if neither. */
export const eventLabel = (rawCategory: string | null | undefined, mapped: string | null | undefined): string | null =>
  EVENT_LABEL[(rawCategory ?? "").trim().toUpperCase()] ?? (mapped ? statusLabel(mapped) : null)

export const isPickupFailed = (rawCategory: string | null | undefined): boolean => ["PICKUP FAILED", "PICKUP_FAILED_API"].includes((rawCategory ?? "").trim().toUpperCase())

/** The courier cancelled an issued INV and Mengantar still has it (spec 04 §3). The money sentence is for the owner. */
export const courierCancelledText = (tellRefund: boolean): string =>
  `Kurir membatalkan kiriman ini. Tekan Batalkan Kiriman untuk menyelesaikannya di Mengantar, lalu buat kiriman baru.${tellRefund ? " Ongkirnya kembali ke saldo Mengantar setelah pembatalan selesai." : ""}`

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

/**
 * DEC-278 status colour (visual 11 §7): delivered green, moving blue, waiting amber, problem red, return violet,
 * finished-without-delivery grey. Unknown statuses stay blue (in progress), never red.
 */
export type StatusColour = "safe" | "primary" | "warn" | "danger" | "violet" | "muted"
const COLOUR: Record<string, StatusColour> = {
  delivered: "safe",
  received_at_gerai: "safe",
  draft: "muted",
  cancelled: "muted",
  cancelled_local: "muted",
  issuing_in_flight: "warn",
  reconciliation_needed: "warn",
  provider_unpaid_hold: "warn",
  cancel_in_flight: "warn",
  cancel_unknown: "warn",
  failed: "danger",
  undelivery_hold: "danger",
  lost: "danger",
  rts_in_transit: "violet",
  provider_returned: "violet",
  rts_at_gerai: "violet",
  rts_returned_to_sender: "violet",
}
export const statusColour = (s: string | null | undefined): StatusColour => (s ? COLOUR[s] ?? "primary" : "muted")

/** A shipment row's colour: its dispatch state until a resi is issued, then the courier status (DEC-278). */
export const shipmentColour = (dispatchState: string, status: string | null | undefined): StatusColour =>
  statusColour(dispatchState === "issued" ? status : dispatchState)

/** Mengantar's KYC outcome for the seller account (Pengaturan › Mengantar, first-shipment card). */
export const KYC_LABEL = { verified: "Terverifikasi", pending: "Sedang ditinjau Mengantar", unverified: "Belum diverifikasi", rejected: "Verifikasi ditolak" } as const
