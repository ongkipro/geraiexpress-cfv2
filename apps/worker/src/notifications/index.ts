import { claimsToFile } from "../do/gerai-vault/exceptions"

// In-app notifications (TASK-301). Rows live in the tenant object; read state is per user. Feature tasks call
// `notify(...)` through the vault RPC (`addNotification`) when something needs a human.
// The final set of kinds is listed in visual 11 §2; a kind without a producer does not belong here.
export type NotificationKind =
  | WaitingKind
  /** Mengantar or the courier answered a ticket (Perlu Dibalas), TASK-745. */
  | "ticket_replied"
  /** Mengantar approved or disapproved a claim; owner only. */
  | "claim_decided"
  | "system"

export interface NotificationItem {
  id: string
  kind: NotificationKind
  title: string
  body: string | null
  link: string | null
  createdAt: number
  readAt: number | null
}

/** Work that waits until someone acts: one item per kind for the gerai, raised again instead of repeated. */
export type WaitingKind = "provider_unpaid_hold" | "reconciliation_needed" | "return_waiting" | "webhook_inactive" | "claim_waiting"

// Fixed copy: no name, phone, INV, count or amount, so an item never carries PII or money and never goes out of date.
// Top-up and webhook setup are owner work; the others are counter work. `open` finds one row still waiting, or decides it itself.
const WAITING: Record<WaitingKind, { audience: "all" | "owner"; title: string; body: string; link: string; open: string | ((sql: SqlStorage, now: number) => boolean) }> = {
  provider_unpaid_hold: {
    audience: "owner",
    title: "Ada kiriman yang menunggu saldo Mengantar",
    body: "Resinya belum terbit. Isi saldo Mengantar agar kiriman bisa diproses.",
    link: "/kiriman?tab=menunggu-saldo",
    open: "SELECT 1 FROM shipments WHERE dispatch_state = 'provider_unpaid_hold' LIMIT 1",
  },
  reconciliation_needed: {
    audience: "all",
    title: "Ada kiriman yang status penerbitannya belum pasti",
    body: "Sistem sedang mencocokkannya dengan Mengantar. Jangan buat ulang kirimannya.",
    link: "/kiriman?tab=kendala&bucket=perlu_tindakan",
    open: "SELECT 1 FROM shipments WHERE dispatch_state = 'reconciliation_needed' LIMIT 1",
  },
  return_waiting: {
    audience: "all",
    title: "Ada paket retur yang menunggu diambil pengirim",
    body: "Buka Meja Retur untuk mengirim Kode Ambil ke pengirim.",
    link: "/kiriman?tab=retur",
    open: "SELECT 1 FROM return_intakes WHERE handback_at IS NULL LIMIT 1",
  },
  webhook_inactive: {
    audience: "owner",
    title: "Webhook Mengantar dijeda",
    body: "Status kiriman tetap diperiksa berkala, tetapi bisa terlambat. Periksa pengaturan webhook di Mengantar.",
    link: "/pengaturan/mengantar",
    open: "SELECT 1 FROM mengantar_connections WHERE webhook_state = 'paused' LIMIT 1",
  },
  claim_waiting: {
    audience: "all",
    title: "Ada paket yang bisa diklaim",
    body: "Batas waktu tiap ekspedisi berbeda. Siapkan buktinya di Kendala & Klaim.",
    link: "/kiriman?tab=kendala&bucket=bisa_klaim",
    // The Beranda count: a claim whose window certainly closed is no work any more.
    open: (sql, now) => claimsToFile(sql, now) > 0,
  },
}

/** Something new waits: puts the kind's single item on top and makes it unread again. Safe inside `transactionSync`. */
export function raiseWaiting(sql: SqlStorage, tenantId: string, kind: WaitingKind, now: number): void {
  const w = WAITING[kind]
  const id = `waiting:${kind}`
  sql.exec("DELETE FROM notification_reads WHERE notification_id = ?", id)
  sql.exec(
    `INSERT INTO notifications (id, tenant_id, kind, audience, title, body, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET audience = excluded.audience, title = excluded.title, body = excluded.body, link = excluded.link, created_at = excluded.created_at`,
    id,
    tenantId,
    kind,
    w.audience,
    w.title,
    w.body,
    w.link,
    now,
  )
}

/** Removes the kind's item once nothing waits any more, so the bell never asks for work that is already done. */
export function settleWaiting(sql: SqlStorage, kind: WaitingKind, now = Date.now()): void {
  if (sql.exec("SELECT 1 FROM notifications WHERE id = ?", `waiting:${kind}`).toArray().length === 0) return
  const { open } = WAITING[kind]
  if (typeof open === "string" ? sql.exec(open).toArray().length > 0 : open(sql, now)) return
  sql.exec("DELETE FROM notification_reads WHERE notification_id = ?", `waiting:${kind}`)
  sql.exec("DELETE FROM notifications WHERE id = ?", `waiting:${kind}`)
}

/** Only same-origin app paths are accepted as links (no open redirect through notifications). */
export function safeLink(link: string | null | undefined): string | null {
  if (!link) return null
  return /^\/[a-z0-9\-/]*(\?[a-z0-9=&\-_]*)?$/i.test(link) && !link.startsWith("//") ? link : null
}
