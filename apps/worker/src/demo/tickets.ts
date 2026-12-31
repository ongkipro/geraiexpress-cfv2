// The tickets of the demo account: its Mengantar account is simulated, so the list (seeded into the mirror) and the
// conversation behind each row both come from here, and nothing is asked of Mengantar. All text is synthetic.
import type { Ticket } from "@gx/mengantar-sdk"

const HOUR = 3_600_000

interface DemoTicket {
  ticketId: string
  /** The parcel it is about: index in the shipment plans of `seed-vault.ts`. */
  plan: number
  type: "order" | "rts" | "damaged"
  category?: "StuckProgress" | "RequestRedelivery" | "RequestUpdateStatus"
  status: "Open" | "Replied" | "Closed"
  claim?: { result: "Pending" | "Approved"; amountIdr: number }
  packageReceived?: "received" | "not_received"
  /** [hours before the last message, who, text]; the last one is `lastHoursAgo` old at seeding. */
  messages: Array<[number, "SELLER" | "MENGANTAR" | "EXPEDITION", string]>
  lastHoursAgo: number
}

export const DEMO_TICKETS: DemoTicket[] = [
  {
    ticketId: "TK900000001", plan: 12, type: "order", category: "RequestRedelivery", status: "Replied", lastHoursAgo: 1,
    messages: [
      [5, "SELLER", "Penerima sudah di rumah. Mohon diantar ulang besok pagi."],
      [0, "EXPEDITION", "Baik, kami jadwalkan antar ulang besok. Apakah patokan alamatnya masih sama?"],
    ],
  },
  {
    ticketId: "TK900000002", plan: 24, type: "order", category: "StuckProgress", status: "Replied", lastHoursAgo: 3,
    messages: [
      [22, "SELLER", "Paket belum bergerak beberapa hari. Mohon dicek posisinya."],
      [0, "MENGANTAR", "Paket sudah ditemukan di gudang transit dan dikirim malam ini. Mohon kabari jika besok belum bergerak."],
    ],
  },
  {
    ticketId: "TK900000003", plan: 37, type: "order", category: "RequestUpdateStatus", status: "Open", lastHoursAgo: 7,
    messages: [[0, "SELLER", "Status paket belum berubah. Mohon kabar terbaru dari kurir."]],
  },
  {
    ticketId: "TK900000004", plan: 32, type: "damaged", status: "Open", lastHoursAgo: 28, claim: { result: "Pending", amountIdr: 150_000 }, packageReceived: "not_received",
    messages: [
      [30, "SELLER", "Paket hilang di gudang tujuan. Kami ajukan klaim."],
      [6, "MENGANTAR", "Klaim diterima. Mohon kirim bukti nilai barang."],
      [0, "SELLER", "Nota pembelian sudah kami kirim."],
    ],
  },
  {
    ticketId: "TK900000005", plan: 26, type: "order", category: "StuckProgress", status: "Closed", lastHoursAgo: 120,
    messages: [
      [26, "SELLER", "Mohon bantu percepat, penerima menunggu."],
      [20, "MENGANTAR", "Sudah kami teruskan ke kurir."],
      [0, "MENGANTAR", "Paket sudah diterima. Tiket kami tutup."],
    ],
  },
]

/** One seeded ticket in Mengantar's own shape. `lastAt` = the time of its last message. */
export function demoTicket(d: DemoTicket, courier: string, trackingId: string, orderId: string, lastAt: number): Ticket {
  const iso = (hoursBefore: number) => new Date(lastAt - hoursBefore * HOUR).toISOString()
  return {
    ticketId: d.ticketId,
    type: d.type,
    courier,
    trackingId,
    orderId,
    category: d.category ?? null,
    priority: "Medium",
    status: d.status,
    claimResult: d.claim?.result ?? null,
    claimAmount: d.claim?.amountIdr ?? null,
    packageReceived: d.packageReceived ?? null,
    isPrioritized: false,
    isForceClosed: false,
    lastReplyFrom: d.messages.at(-1)![1],
    lastReplyAt: iso(0),
    createdAt: iso(d.messages[0]![0]),
    updatedAt: iso(0),
    messages: d.messages.map(([hours, from, message]) => ({ from, senderName: from === "SELLER" ? null : from === "MENGANTAR" ? "Mengantar" : "Kurir", message, attachments: [], createdAt: iso(hours) })),
  }
}
