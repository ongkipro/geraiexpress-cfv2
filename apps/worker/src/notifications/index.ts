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

/**
 * What the bell says once nothing waits any more, for the kinds where the gerai was told that something is wrong. A
 * cancelled shipment, or a webhook that only got a new secret, also ends the wait, so the copy claims no more than that.
 */
const RESOLVED: Partial<Record<WaitingKind, { title: string; body: string }>> = {
  provider_unpaid_hold: { title: "Tidak ada lagi kiriman yang menunggu saldo", body: "Daftar Menunggu Saldo sudah kosong." },
  reconciliation_needed: { title: "Tidak ada lagi kiriman yang status penerbitannya belum pasti", body: "Tidak ada penerbitan yang perlu dicocokkan lagi." },
  webhook_inactive: { title: "Webhook Mengantar tidak dijeda lagi", body: "Status webhook terbaru ada di pengaturan Mengantar." },
}
/** Ids of these items. They are news, not work: never unread (`listNotifications`), and cleaned up after 90 days. */
export const RESOLVED_PREFIX = "resolved:"

/** A wait shorter than this (an unknown result that the same request cleared up) was never news, so its end is none. */
export const RESOLVED_MIN_WAIT_MS = 2 * 60_000

const remove = (sql: SqlStorage, id: string) => {
  sql.exec("DELETE FROM notification_reads WHERE notification_id = ?", id)
  sql.exec("DELETE FROM notifications WHERE id = ?", id)
}

/** Something new waits: puts the kind's single item on top and makes it unread again. Safe inside `transactionSync`. */
export function raiseWaiting(sql: SqlStorage, tenantId: string, kind: WaitingKind, now: number): void {
  const w = WAITING[kind]
  const id = `waiting:${kind}`
  remove(sql, `${RESOLVED_PREFIX}${kind}`)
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

/**
 * Removes the kind's item once nothing waits any more, so the bell never asks for work that is already done, and leaves
 * the kind's `RESOLVED` item in its place when the newest case waited long enough to be seen.
 */
export function settleWaiting(sql: SqlStorage, kind: WaitingKind, now = Date.now()): void {
  const id = `waiting:${kind}`
  const waiting = sql.exec<{ tenant_id: string; created_at: number }>("SELECT tenant_id, created_at FROM notifications WHERE id = ?", id).toArray()[0]
  if (!waiting) return
  const { open, audience, link } = WAITING[kind]
  if (typeof open === "string" ? sql.exec(open).toArray().length > 0 : open(sql, now)) return
  remove(sql, id)
  const done = RESOLVED[kind]
  // `raiseWaiting` removed the previous one, so the id is free.
  if (done && now - waiting.created_at >= RESOLVED_MIN_WAIT_MS) sql.exec("INSERT INTO notifications (id, tenant_id, kind, audience, title, body, link, created_at) VALUES (?, ?, 'system', ?, ?, ?, ?, ?)", `${RESOLVED_PREFIX}${kind}`, waiting.tenant_id, audience, done.title, done.body, link, now)
}

/** Only same-origin app paths are accepted as links (no open redirect through notifications). */
export function safeLink(link: string | null | undefined): string | null {
  if (!link) return null
  return /^\/[a-z0-9\-/]*(\?[a-z0-9=&\-_]*)?$/i.test(link) && !link.startsWith("//") ? link : null
}
