// Mengantar tickets & claims (TASK-745, DEC-275, spec 04 §4): the header mirror, the incremental walk, list/tab SQL,
// input validation and the one-sentence Indonesian copy for every provider refusal. The conversation is never stored.
import { normalizeSlug } from "@gx/domain/slug"
import { COURIERS, MengantarError, TICKET_CATEGORIES, TICKET_TYPES, type Courier, type MengantarPublicClient, type Ticket, type TicketMessage, type TicketCategory, type TicketPriority, type TicketType } from "@gx/mengantar-sdk"

/** Mengantar asks for at most one sync per 5 minutes per account; read-trigger, `Perbarui` and the timer share it. */
export const TICKET_SYNC_GAP_MS = 5 * 60_000
/** Background walk while a ticket that is not done is mirrored. */
export const TICKET_TIMER_MS = 30 * 60_000
/** A `Closed` ticket whose last message is ours can still get an answer: the timer waits this long for it. */
export const TICKET_ANSWER_WAIT_MS = 7 * 86_400_000
export const TICKET_FIRST_WINDOW_MS = 90 * 86_400_000
/** `GET /ticket` refuses an `updatedFrom` range longer than 6 months (400 INVALID_PARAMETER); stay inside it with margin. */
export const TICKET_MAX_WINDOW_MS = 175 * 86_400_000
export const TICKET_WALK_PAGES = 5
export const TICKET_PAGE_SIZE = 100
export const TICKET_LIST_PAGE = 20
/** Delay before the single retry after `REQUEST_IN_PROGRESS` (docs: "send it again a few seconds later"). Tests lower it. */
export const ticketTiming = { inProgressRetryMs: 3_000 }

export const TICKET_TABS = ["perlu_dibalas", "diproses", "selesai", "semua"] as const
export type TicketTab = (typeof TICKET_TABS)[number]
export const TICKET_KINDS = ["order", "klaim", "klaim_ditolak"] as const
/** `klaim_ditolak`: claims Mengantar disapproved, which a reply can still appeal. */
export type TicketKindFilter = (typeof TICKET_KINDS)[number]
/**
 * `Diproses` / `Selesai` membership. Mengantar sets a claim to `Closed` right after a reply when its order is DELIVERED
 * (reply-ticket.md), while the decision is still open: such a claim stays in process until it is decided or locked.
 */
const OPEN_CLOSED_CLAIM_SQL = "(status = 'Closed' AND type IN ('rts','damaged') AND is_force_closed = 0 AND COALESCE(claim_result, '') IN ('Pending','Checking','Waiting','Appeal'))"
/** `Tidak Perlu Dibalas`: no answer came after the one a member marked. `isHandled` is the same rule for one row. */
const TICKET_HANDLED_SQL = "(status = 'Replied' AND handled_at IS NOT NULL AND handled_at >= COALESCE(last_reply_at, updated_at))"
/** Marked, but the claim itself waits for Mengantar's decision: nobody has to answer, and it is not finished. */
const HANDLED_CLAIM_SQL = `(${TICKET_HANDLED_SQL} AND type IN ('rts','damaged') AND is_force_closed = 0 AND COALESCE(claim_result, '') NOT IN ('Approved','Disapproved'))`
export const TICKET_IN_PROCESS_SQL = `(status IN ('Open','Pending') OR ${OPEN_CLOSED_CLAIM_SQL} OR ${HANDLED_CLAIM_SQL})`
/** A claim Mengantar has not decided yet (Beranda `claimsOpen` and Detail Gerai). */
export const TICKET_CLAIM_OPEN_SQL = `(type IN ('rts','damaged') AND ${TICKET_IN_PROCESS_SQL})`
/** Finished at Mengantar. `Tidak Perlu Dibalas` is not: a newer answer must still be found (`armTicketTimer`). */
const TICKET_DONE_SQL = `(status = 'Closed' AND NOT ${OPEN_CLOSED_CLAIM_SQL})`
/** `Perlu Dibalas`: the one rule behind the tab, the badge, Beranda and the Super Admin counts. */
export const TICKET_NEEDS_REPLY_SQL = `(status = 'Replied' AND NOT ${TICKET_HANDLED_SQL})`
const TICKET_FINISHED_TAB_SQL = `(${TICKET_DONE_SQL} OR (${TICKET_HANDLED_SQL} AND NOT ${HANDLED_CLAIM_SQL}))`
export type TicketCounts = { perlu_dibalas: number; diproses: number; selesai: number; semua: number }
export type SyncState = "ok" | "key_missing" | "forbidden" | "failed"

/** The wire shape (spec 04 §4.4). `claimAmountIdr` is owner-only (stripped by `projectFor` for a cashier). */
export interface TicketRow {
  ticketId: string
  type: TicketType
  courier: string | null
  trackingId: string | null
  slug: string | null
  category: string | null
  priority: string | null
  status: string
  claimResult: string | null
  claimAmountIdr: number | null
  isPrioritized: boolean
  priorityProgress: string | null
  isForceClosed: boolean
  isPastDeadline: boolean
  lastReplyFrom: string | null
  lastReplyAt: number | null
  createdAt: number | null
  updatedAt: number
  unread: boolean
  /** `Tidak Perlu Dibalas` marked here; `status` stays what Mengantar says. */
  handled: boolean
}

export type TicketMirror = {
  ticket_id: string
  type: TicketType
  courier: string | null
  tracking_id: string | null
  order_id: string | null
  shipment_slug: string | null
  category: string | null
  priority: string | null
  status: string
  claim_result: string | null
  claim_amount_idr: number | null
  priority_progress: string | null
  is_prioritized: number
  is_force_closed: number
  is_past_deadline: number
  last_reply_from: string | null
  last_reply_at: number | null
  created_at: number | null
  updated_at: number
  seen_at: number | null
  handled_at: number | null
  mirrored_at: number
}

export type SyncRow = {
  last_sync_at: number | null
  last_ok_at: number | null
  mark: number | null
  cursor: string | null
  walk_max: number | null
  first_walk_done: number
  state: SyncState
}

export type ClaimDecision = "Approved" | "Disapproved"

export const msOf = (iso: string | null | undefined): number | null => {
  const t = Date.parse(iso ?? "")
  return Number.isFinite(t) ? t : null
}

export function rowOf(m: TicketMirror): TicketRow {
  return {
    ticketId: m.ticket_id,
    type: m.type,
    courier: m.courier,
    trackingId: m.tracking_id,
    slug: m.shipment_slug,
    category: m.category,
    priority: m.priority,
    status: m.status,
    claimResult: m.claim_result,
    claimAmountIdr: m.claim_amount_idr,
    isPrioritized: m.is_prioritized === 1,
    priorityProgress: m.priority_progress,
    isForceClosed: m.is_force_closed === 1,
    isPastDeadline: m.is_past_deadline === 1,
    lastReplyFrom: m.last_reply_from,
    lastReplyAt: m.last_reply_at,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    // A reply from Mengantar, the courier or the system that no member opened yet.
    unread: m.last_reply_from !== null && m.last_reply_from !== "SELLER" && m.last_reply_at !== null && (m.seen_at === null || m.seen_at < m.last_reply_at),
    handled: isHandled(m),
  }
}

/** The answer a member sees: its time, or `updatedAt` when Mengantar gives none. */
const answerAt = (m: TicketMirror): number => m.last_reply_at ?? m.updated_at
const isHandled = (m: TicketMirror): boolean => m.status === "Replied" && m.handled_at !== null && m.handled_at >= answerAt(m)

/**
 * `Tidak Perlu Dibalas` and its undo: local only, Mengantar keeps its status. `seenAnswerAt` is the answer on the
 * member's screen, so one that arrived meanwhile is never put away unread.
 */
export function setHandled(sql: SqlStorage, ticketId: string, handled: boolean, seenAnswerAt: number | null): { ok: true; row: TicketMirror; changed: boolean } | { ok: false; status: number; code: string; message: string } {
  const m = readMirror(sql, ticketId)
  if (!m) return { ok: false, status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." }
  if (handled && m.status !== "Replied") return { ok: false, status: 409, code: "TICKET_NOT_WAITING", message: "Tiket ini tidak sedang menunggu balasan gerai." }
  if (handled && seenAnswerAt !== answerAt(m)) return { ok: false, status: 409, code: "TICKET_NEWER_ANSWER", message: "Ada jawaban baru di tiket ini. Baca dulu sebelum menandainya." }
  if (handled === isHandled(m)) return { ok: true, row: m, changed: false }
  sql.exec("UPDATE mengantar_tickets SET handled_at = ? WHERE ticket_id = ?", handled ? answerAt(m) : null, ticketId)
  return { ok: true, row: readMirror(sql, ticketId)!, changed: true }
}

export const readMirror = (sql: SqlStorage, ticketId: string): TicketMirror | null => sql.exec<TicketMirror>("SELECT * FROM mengantar_tickets WHERE ticket_id = ?", ticketId).toArray()[0] ?? null

export const readSync = (sql: SqlStorage): SyncRow =>
  sql.exec<SyncRow>("SELECT last_sync_at, last_ok_at, mark, cursor, walk_max, first_walk_done, state FROM ticket_sync WHERE id = 1").toArray()[0] ?? {
    last_sync_at: null,
    last_ok_at: null,
    mark: null,
    cursor: null,
    walk_max: null,
    first_walk_done: 0,
    state: "ok",
  }

/** Next moment a walk may run (null = now). */
export function syncRetryAt(s: SyncRow, now: number): number | null {
  return s.last_sync_at !== null && now - s.last_sync_at < TICKET_SYNC_GAP_MS ? s.last_sync_at + TICKET_SYNC_GAP_MS : null
}

/**
 * Upserts one ticket header. A row whose `updatedAt` did not change is skipped (`changed: false`), and so is a header
 * older than the stored one (a list page read before our reply but stored after it). Fields a list item lacks
 * (`isPastDeadline`) keep their stored value. News counts only once the first walk is done (`notify`): `becameReplied`
 * when the ticket moved to `Replied` or got another message that is not ours while `Replied`; `decided` when
 * Mengantar approved or disapproved the claim.
 */
export function upsertTicket(sql: SqlStorage, t: Ticket, now: number, notify: boolean): { row: TicketMirror; changed: boolean; becameReplied: boolean; decided: ClaimDecision | null } | null {
  if (!(TICKET_TYPES as readonly string[]).includes(t.type)) return null
  const updatedAt = msOf(t.updatedAt)
  if (updatedAt === null) return null
  const prev = readMirror(sql, t.ticketId)
  if (prev && updatedAt < prev.updated_at) return { row: prev, changed: false, becameReplied: false, decided: null }
  if (prev && prev.updated_at === updatedAt) {
    // `isPastDeadline` comes only from detail/create and can flip without `updatedAt` moving.
    if (typeof t.isPastDeadline === "boolean" && (t.isPastDeadline ? 1 : 0) !== prev.is_past_deadline) {
      sql.exec("UPDATE mengantar_tickets SET is_past_deadline = ? WHERE ticket_id = ?", t.isPastDeadline ? 1 : 0, t.ticketId)
      return { row: readMirror(sql, t.ticketId)!, changed: true, becameReplied: false, decided: null }
    }
    return { row: prev, changed: false, becameReplied: false, decided: null }
  }
  const slug =
    prev?.shipment_slug ?? (t.trackingId ? (sql.exec<{ slug: string }>("SELECT slug FROM shipments WHERE awb_number = ? ORDER BY created_at DESC LIMIT 1", t.trackingId).toArray()[0]?.slug ?? null) : null)
  const amount = typeof t.claimAmount === "number" && Number.isFinite(t.claimAmount) ? Math.round(t.claimAmount) : null
  const pastDeadline = typeof t.isPastDeadline === "boolean" ? (t.isPastDeadline ? 1 : 0) : (prev?.is_past_deadline ?? 0)
  sql.exec(
    `INSERT INTO mengantar_tickets (ticket_id, type, courier, tracking_id, order_id, shipment_slug, category, priority, status, claim_result, claim_amount_idr, priority_progress,
       is_prioritized, is_force_closed, is_past_deadline, last_reply_from, last_reply_at, created_at, updated_at, seen_at, mirrored_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
     ON CONFLICT(ticket_id) DO UPDATE SET type = excluded.type, courier = excluded.courier, tracking_id = excluded.tracking_id, order_id = excluded.order_id,
       shipment_slug = excluded.shipment_slug, category = excluded.category, priority = excluded.priority, status = excluded.status, claim_result = excluded.claim_result,
       claim_amount_idr = excluded.claim_amount_idr, priority_progress = excluded.priority_progress, is_prioritized = excluded.is_prioritized,
       is_force_closed = excluded.is_force_closed, is_past_deadline = excluded.is_past_deadline, last_reply_from = excluded.last_reply_from,
       last_reply_at = excluded.last_reply_at, created_at = excluded.created_at, updated_at = excluded.updated_at, mirrored_at = excluded.mirrored_at`,
    t.ticketId,
    t.type,
    t.courier ?? null,
    t.trackingId ?? null,
    t.orderId ?? null,
    slug,
    t.category ?? null,
    t.priority ?? null,
    t.status,
    t.claimResult ?? null,
    amount,
    t.priorityProgress ?? null,
    t.isPrioritized ? 1 : 0,
    t.isForceClosed ? 1 : 0,
    pastDeadline,
    t.lastReplyFrom ?? null,
    msOf(t.lastReplyAt),
    msOf(t.createdAt),
    updatedAt,
    now,
  )
  const row = readMirror(sql, t.ticketId)!
  const newMessage = row.last_reply_from !== null && row.last_reply_from !== "SELLER" && row.last_reply_at !== null && row.last_reply_at > (prev?.last_reply_at ?? 0)
  const becameReplied = notify && row.status === "Replied" && (prev?.status !== "Replied" || newMessage)
  const decision = row.claim_result === "Approved" || row.claim_result === "Disapproved" ? row.claim_result : null
  return { row, changed: true, becameReplied, decided: notify && decision !== prev?.claim_result ? decision : null }
}

/**
 * Keeps `ticket_sync` armed while a ticket that is not done is mirrored, or a `Closed` one may still get an answer to
 * our last message (an existing schedule is kept); none → no timer.
 */
export function armTicketTimer(sql: SqlStorage, now: number): void {
  const open = sql.exec(`SELECT 1 FROM mengantar_tickets WHERE NOT ${TICKET_DONE_SQL} OR (is_force_closed = 0 AND last_reply_from = 'SELLER' AND last_reply_at > ?) LIMIT 1`, now - TICKET_ANSWER_WAIT_MS).toArray().length > 0
  if (open) sql.exec("INSERT INTO vault_timers (name, due_at) VALUES ('ticket_sync', ?) ON CONFLICT(name) DO NOTHING", now + TICKET_TIMER_MS)
  else sql.exec("DELETE FROM vault_timers WHERE name = 'ticket_sync'")
}

export interface WalkResult {
  pages: number
  upserted: number
  replied: TicketMirror[]
  decided: TicketMirror[]
  complete: boolean
  error: unknown
}

/**
 * One incremental walk: `GET /ticket?updatedFrom=mark&sort=updatedAt&asc=1&size=100`, at most 5 pages, continuing a
 * paused cursor with the same filters. The first walk starts at now − 90 days. Upstream errors stop the walk and are
 * returned; the mirror is never emptied.
 */
export async function walkTickets(sql: SqlStorage, client: MengantarPublicClient, now: number): Promise<WalkResult> {
  const s = readSync(sql)
  // A paused cursor keeps its filters; a new walk clamps `mark` inside Mengantar's 6-month range.
  const from = s.mark === null ? now - TICKET_FIRST_WINDOW_MS : s.cursor ? s.mark : Math.max(s.mark, now - TICKET_MAX_WINDOW_MS)
  if (s.mark !== from) sql.exec("UPDATE ticket_sync SET mark = ? WHERE id = 1", from)
  let cursor = s.cursor
  let max = s.walk_max
  const out: WalkResult = { pages: 0, upserted: 0, replied: [], decided: [], complete: false, error: null }
  try {
    while (out.pages < TICKET_WALK_PAGES) {
      const res = await client.listTickets({ updatedFrom: new Date(from).toISOString(), sort: "updatedAt", asc: 1, size: TICKET_PAGE_SIZE, cursor })
      out.pages++
      for (const t of res.items) {
        const u = upsertTicket(sql, t, now, s.first_walk_done === 1)
        if (!u) continue
        if (u.changed) out.upserted++
        if (u.becameReplied) out.replied.push(u.row)
        if (u.decided) out.decided.push(u.row)
        // The header's own time, not the row's: a row newer than this page must not move `mark` past unread changes.
        max = Math.max(max ?? 0, msOf(t.updatedAt)!)
      }
      cursor = res.nextCursor
      if (!cursor) {
        sql.exec("UPDATE ticket_sync SET mark = ?, cursor = NULL, walk_max = NULL, first_walk_done = 1 WHERE id = 1", max ?? from)
        out.complete = true
        break
      }
      sql.exec("UPDATE ticket_sync SET cursor = ?, walk_max = ? WHERE id = 1", cursor, max)
    }
  } catch (err) {
    // A cursor Mengantar no longer accepts restarts the walk from `mark` next time (rows are upserted idempotently).
    if (err instanceof MengantarError && err.status === 400 && err.code === "INVALID_PARAMETER" && cursor) sql.exec("UPDATE ticket_sync SET cursor = NULL, walk_max = NULL WHERE id = 1")
    out.error = err
  }
  return out
}

export function ticketCounts(sql: SqlStorage): TicketCounts {
  const r = sql
    .exec<{ r: number | null; d: number | null; s: number | null; a: number }>(
      `SELECT SUM(${TICKET_NEEDS_REPLY_SQL}) AS r, SUM(${TICKET_IN_PROCESS_SQL}) AS d, SUM(${TICKET_FINISHED_TAB_SQL}) AS s, COUNT(*) AS a FROM mengantar_tickets`,
    )
    .one()
  return { perlu_dibalas: r.r ?? 0, diproses: r.d ?? 0, selesai: r.s ?? 0, semua: r.a }
}

/**
 * Whether the mirror can be trusted, and what is waiting: states, counts and times only (spec 04 §4.6). `key_missing`
 * follows the stored key itself: the row only knows what the last walk found. The next one comes within 30 minutes while
 * tickets are open; without open tickets nothing walks until the gerai opens Tiket.
 */
export function ticketHealth(sql: SqlStorage, hasKey: boolean): { syncState: SyncState; syncedAt: number | null; oldestWaitingAt: number | null; claimsOpen: number } {
  const s = readSync(sql)
  const syncState = !hasKey ? "key_missing" : s.state === "key_missing" ? "ok" : s.state
  const r = sql
    .exec<{ waiting: number | null; claims: number | null }>(`SELECT MIN(CASE WHEN ${TICKET_NEEDS_REPLY_SQL} THEN COALESCE(last_reply_at, updated_at) END) AS waiting, SUM(${TICKET_CLAIM_OPEN_SQL}) AS claims FROM mengantar_tickets`)
    .one()
  return { syncState, syncedAt: s.last_ok_at, oldestWaitingAt: r.waiting, claimsOpen: r.claims ?? 0 }
}

export const ticketBadge = (sql: SqlStorage): number => sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM mengantar_tickets WHERE ${TICKET_NEEDS_REPLY_SQL}`).one().n

export interface ListQuery {
  tab: TicketTab | null
  type: TicketKindFilter | null
  q: string | null
  page: number
}

/** Tabs: `perlu_dibalas` = Replied, `diproses` = Open/Pending or a claim still undecided that is Closed or marked `Tidak Perlu Dibalas`, `selesai` = the other Closed and marked ones; default `perlu_dibalas` when it has rows. */
export function listTicketRows(sql: SqlStorage, q: ListQuery): { items: TicketRow[]; counts: TicketCounts; tab: TicketTab; page: number; pages: number; total: number } {
  const counts = ticketCounts(sql)
  const tab: TicketTab = q.tab ?? (counts.perlu_dibalas > 0 ? "perlu_dibalas" : "semua")
  const where: string[] = []
  const args: (string | number)[] = []
  if (tab === "perlu_dibalas") where.push(TICKET_NEEDS_REPLY_SQL)
  else if (tab === "diproses") where.push(TICKET_IN_PROCESS_SQL)
  else if (tab === "selesai") where.push(TICKET_FINISHED_TAB_SQL)
  if (q.type === "order") where.push("type = 'order'")
  else if (q.type === "klaim") where.push("type IN ('rts','damaged')")
  else if (q.type === "klaim_ditolak") where.push("type IN ('rts','damaged') AND claim_result = 'Disapproved'")
  const term = (q.q ?? "").trim().slice(0, 60)
  if (term) {
    const slug = normalizeSlug(term)
    where.push("(ticket_id = ? COLLATE NOCASE OR tracking_id = ? COLLATE NOCASE OR shipment_slug = ?)")
    args.push(term, term, slug ?? "")
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : ""
  const total = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM mengantar_tickets ${w}`, ...args).one().n
  const pages = Math.max(1, Math.ceil(total / TICKET_LIST_PAGE))
  const page = Math.min(Math.max(1, Math.floor(q.page) || 1), pages)
  // `Perlu Dibalas` is a queue: the longest wait for our answer comes first (docs/research/04 §3). Other tabs: newest first.
  const order = tab === "perlu_dibalas" ? "COALESCE(last_reply_at, updated_at) ASC" : "updated_at DESC"
  const rows = sql.exec<TicketMirror>(`SELECT * FROM mengantar_tickets ${w} ORDER BY ${order}, ticket_id LIMIT ? OFFSET ?`, ...args, TICKET_LIST_PAGE, (page - 1) * TICKET_LIST_PAGE).toArray()
  return { items: rows.map(rowOf), counts, tab, page, pages, total }
}

export type TicketRef = { ticketId: string; type: TicketType; status: string; /** `Tidak Perlu Dibalas`; absent when not. */ handled?: true }

/** The tickets of the INVs on screen (`Kendala & Klaim`, `Meja Retur`), newest first, in one read. */
export function ticketsOf(sql: SqlStorage, slugs: string[]): Map<string, TicketRef[]> {
  const out = new Map<string, TicketRef[]>()
  if (!slugs.length) return out
  // One JSON parameter: a list can hold more INVs than a statement may bind.
  for (const t of sql.exec<Omit<TicketRef, "handled"> & { slug: string; handled: number }>(`SELECT shipment_slug AS slug, ticket_id AS ticketId, type, status, ${TICKET_HANDLED_SQL} AS handled FROM mengantar_tickets WHERE shipment_slug IN (SELECT value FROM json_each(?)) ORDER BY updated_at DESC, ticket_id`, JSON.stringify(slugs)).toArray()) {
    out.set(t.slug, [...(out.get(t.slug) ?? []), { ticketId: t.ticketId, type: t.type, status: t.status, ...(t.handled ? { handled: true as const } : {}) }])
  }
  return out
}

/** Mengantar courier for a shipment's `courier_code` (`all` lets Mengantar find it when the code is not a booking courier). */
export const ticketCourier = (code: string | null): Courier | "all" => ((COURIERS as readonly string[]).includes(code ?? "") ? (code as Courier) : "all")

/** The newest copy of this message, with the same number of attachments (Mengantar drops duplicates), in the ticket's conversation. */
export const findSellerMessage = (t: Ticket, message: string, attachments: string[], since = 0): TicketMessage | undefined =>
  (t.messages ?? []).findLast((x) => x.from === "SELLER" && (x.message ?? "").trim() === message && (msOf(x.createdAt) ?? 0) >= since && (x.attachments?.length ?? 0) === new Set(attachments).size)

// ---- Who wrote it (spec 04 §4.4) ------------------------------------------------------------------------------------

/** Members who created or answered this ticket here: `at` is Mengantar's time of the message. `from` bounds the audit scan. */
export function ticketAuthors(sql: SqlStorage, ticketId: string, from: number): Array<{ at: number; actorId: string }> {
  return sql
    .exec<{ at: number; actorId: string }>(
      `SELECT json_extract(metadata_json, '$.at') AS at, actor_id AS actorId FROM audit_logs
       WHERE at >= ? AND action IN ('ticket.create','ticket.reply') AND actor_id IS NOT NULL AND json_extract(metadata_json, '$.ticketId') = ?`,
      from,
      ticketId,
    )
    .toArray()
}

/** The member whose recorded message is closest to `at`, at most one second away (the same stored time, however it is rounded). */
export function authorAt(rows: Array<{ at: number; actorId: string }>, at: number | null): string | null {
  if (at === null) return null
  const near = rows.filter((x) => Math.abs(x.at - at) <= 1000).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))
  return near[0]?.actorId ?? null
}

/**
 * Replaces the member id of each gerai message with a label: `Anda` for the viewer, the name of an active member of this
 * gerai, `Anggota lama` for one who left, and Mengantar's sender name when the message was not written here.
 */
export function labelAuthors<M extends { from: string; senderName: string | null; authorId: string | null }>(messages: M[], viewerId: string, names: Map<string, string>) {
  return messages.map(({ authorId, ...m }) => {
    const isMe = authorId === viewerId
    const name = authorId ? (names.get(authorId) ?? "Anggota lama") : m.senderName?.trim()
    return { ...m, author: m.from === "SELLER" ? { label: isMe ? "Anda" : name ? `Gerai · ${name}` : "Gerai", isMe } : null }
  })
}

// ---- Hints before a new ticket (they warn, never block; the local status can lag) -----------------------------------

const NO_AUTO_RETURN_CLAIM: readonly string[] = ["JNE", "SiCepat", "iDexpress", "spx"]
type HintShip = { courier_code: string | null; provider_status: string | null; custody_stage: string }

/** The parcel is on its way back or already returned. */
export const isReturn = (s: HintShip): boolean => s.provider_status === "rts_in_transit" || s.provider_status === "provider_returned" || s.custody_stage === "rts_at_gerai" || s.custody_stage === "rts_returned_to_sender"

export function ticketHints(ship: HintShip, owner: boolean, has: (t: TicketType) => boolean): { order?: string; damaged?: string } {
  const back = isReturn(ship)
  const hints: { order?: string; damaged?: string } = {}
  if (owner && !has("damaged") && !back && ship.provider_status !== "delivered" && ship.provider_status !== "lost") hints.damaged = "Biasanya klaim ini diterima setelah paket sampai, kembali, atau dinyatakan hilang."
  // Mengantar approves a return claim at once only while the order has no shipment ticket, and never for these couriers.
  if (back && !has("order") && !has("rts") && !NO_AUTO_RETURN_CLAIM.includes(ship.courier_code ?? ""))
    hints.order = owner ? "Klaim Retur bisa langsung disetujui selama belum ada tiket pengiriman. Pertimbangkan ajukan Klaim Retur dulu." : "Paket ini berstatus retur. Tanyakan pemilik gerai dulu sebelum membuat tiket."
  return hints
}

// ---- Validation (Indonesian field errors, before any upstream call) ---------------------------------------------

export type FieldError = { status: number; code: string; message: string; fields?: Record<string, string> }
const invalid = (field: string, message: string): FieldError => ({ status: 422, code: "INVALID_TICKET", message, fields: { [field]: message } })

export const MAX_ATTACHMENTS = 9
const URL_RE = /^https:\/\/[^\s"'<>]{8,600}$/

export function parseAttachments(raw: unknown): string[] | FieldError {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) return invalid("attachments", "Lampiran tidak valid. Unggah ulang foto atau video lalu coba lagi.")
  if (raw.length > MAX_ATTACHMENTS) return invalid("attachments", "Lampiran paling banyak 9 file.")
  if (!raw.every((u) => typeof u === "string" && URL_RE.test(u))) return invalid("attachments", "Lampiran tidak valid. Unggah ulang foto atau video lalu coba lagi.")
  return raw as string[]
}

function parseMessage(raw: unknown, min: number): string | FieldError {
  const m = typeof raw === "string" ? raw.trim() : ""
  if (m.length < min) return invalid("message", `Pesan minimal ${min} karakter.`)
  if (m.length > 2000) return invalid("message", "Pesan maksimal 2.000 karakter.")
  return m
}

export interface CreateInput {
  slug: string
  type: TicketType
  category: TicketCategory | null
  priority: TicketPriority
  packageReceived: "received" | "not_received" | null
  message: string
  attachments: string[]
}

/** `POST /tickets` body. Courier and resi are never read from the body (they come from the INV). */
export function parseCreate(b: Record<string, unknown>): CreateInput | FieldError {
  const slug = normalizeSlug(typeof b.slug === "string" ? b.slug : "")
  if (!slug) return invalid("slug", "Pilih INV yang akan dibuatkan tiket.")
  const type = b.type
  if (typeof type !== "string" || !(TICKET_TYPES as readonly string[]).includes(type)) return invalid("type", "Pilih jenis tiket.")
  let category: TicketCategory | null = null
  let priority: TicketPriority = "Medium"
  let packageReceived: CreateInput["packageReceived"] = null
  if (type === "order") {
    if (typeof b.category !== "string" || !(TICKET_CATEGORIES as readonly string[]).includes(b.category)) return invalid("category", "Pilih kategori masalah pengiriman.")
    category = b.category as TicketCategory
    if (b.priority !== undefined && b.priority !== null) {
      if (b.priority !== "Medium" && b.priority !== "High" && b.priority !== "Urgent") return invalid("priority", "Pilih prioritas Normal, Tinggi, atau Mendesak.")
      priority = b.priority
    }
  } else {
    if (b.packageReceived !== "received" && b.packageReceived !== "not_received") return invalid("packageReceived", "Pilih apakah paket sudah diterima.")
    packageReceived = b.packageReceived
  }
  const message = parseMessage(b.message, 30)
  if (typeof message !== "string") return message
  const attachments = parseAttachments(b.attachments)
  if (!Array.isArray(attachments)) return attachments
  return { slug, type: type as TicketType, category, priority, packageReceived, message, attachments }
}

export function parseReply(b: Record<string, unknown>): { message: string; attachments: string[] } | FieldError {
  const message = parseMessage(b.message, 5)
  if (typeof message !== "string") return message
  const attachments = parseAttachments(b.attachments)
  if (!Array.isArray(attachments)) return attachments
  return { message, attachments }
}

export const isTicketId = (v: string) => /^[A-Za-z0-9-]{4,40}$/.test(v)

// ---- Attachment file checks (before upload) ------------------------------------------------------------------------

export const PHOTO_MAX_BYTES = 2_097_152
export const VIDEO_MAX_BYTES = 10_485_760

/**
 * Name and content must agree (Mengantar checks the content too): JPG/JPEG/PNG photos ≤ 2 MB, MP4/MOV videos ≤ 10 MB.
 * Returns the kind, or an Indonesian refusal.
 */
export function checkAttachment(fileName: string, size: number, head: Uint8Array): { kind: "image" | "video"; contentType: string } | FieldError {
  const ext = (/\.([a-z0-9]+)$/i.exec(fileName)?.[1] ?? "").toLowerCase()
  const unsupported = { status: 415, code: "UNSUPPORTED_FILE_TYPE", message: "Jenis file tidak didukung. Kirim foto JPG/PNG atau video MP4/MOV.", fields: { file: "Jenis file tidak didukung." } }
  const box = String.fromCharCode(...head.slice(4, 8))
  let kind: "image" | "video"
  let contentType: string
  if (ext === "jpg" || ext === "jpeg") {
    if (!(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) return unsupported
    ;[kind, contentType] = ["image", "image/jpeg"]
  } else if (ext === "png") {
    if (!(head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47)) return unsupported
    ;[kind, contentType] = ["image", "image/png"]
  } else if (ext === "mp4" || ext === "mov") {
    // ISO base media (`ftyp`); an older QuickTime MOV starts with another atom and is accepted as `.mov` only.
    const ok = box === "ftyp" || (ext === "mov" && ["moov", "mdat", "wide", "free", "skip", "pnot"].includes(box))
    if (!ok) return unsupported
    ;[kind, contentType] = ["video", ext === "mov" ? "video/quicktime" : "video/mp4"]
  } else return unsupported
  if (size <= 0) return unsupported
  if (size > (kind === "image" ? PHOTO_MAX_BYTES : VIDEO_MAX_BYTES)) return { status: 413, code: "FILE_TOO_LARGE", message: "File terlalu besar. Foto maksimal 2 MB, video maksimal 10 MB.", fields: { file: "File terlalu besar." } }
  return { kind, contentType }
}

// ---- Provider outcomes → one Indonesian sentence (spec 04 §4.5) ---------------------------------------------------

export const TICKET_COPY = {
  keyMissing: "Hubungkan API Key Mengantar di Pengaturan untuk memakai tiket.",
  forbidden: "API Key Mengantar tidak mengizinkan tiket.",
  unreachable: "Mengantar belum bisa dihubungi. Coba lagi sebentar.",
  createUncertain: "Mengantar belum menjawab. Coba kirim lagi sebentar — tiket tidak akan dobel.",
  replyUncertain: "Balasan belum pasti terkirim — periksa percakapan",
  pastDeadline: "Diajukan setelah batas waktu kurir; Mengantar bisa menolak.",
  claimOwnerOnly: "Klaim retur dan klaim rusak/hilang hanya bisa diajukan pemilik gerai.",
  noAwb: "INV ini belum punya resi, jadi belum bisa dibuatkan tiket.",
  replyInFlight: "Balasan sebelumnya masih dikirim. Tunggu sebentar lalu periksa percakapan.",
} as const

const REFUSALS: Record<string, { status: number; message: string }> = {
  INVALID_PARAMETER: { status: 422, message: "Data tiket belum sesuai. Periksa isian lalu coba lagi." },
  ORDER_NOT_FOUND: { status: 404, message: "Pesanan ini tidak ditemukan di akun Mengantar gerai." },
  TICKET_NOT_FOUND: { status: 404, message: "Tiket tidak ditemukan." },
  ORDER_NOT_PAID: { status: 422, message: "Pesanan ini belum dibayar di Mengantar, jadi belum bisa dibuatkan tiket." },
  NO_TRACKING_NUMBER: { status: 422, message: "Pesanan ini belum punya resi, jadi belum bisa dibuatkan tiket." },
  TICKET_ALREADY_EXISTS: { status: 409, message: "Tiket jenis ini sudah ada untuk resi ini." },
  STATUS_NOT_ELIGIBLE: { status: 422, message: "Status kiriman belum memenuhi syarat untuk jenis tiket ini." },
  NOT_AVAILABLE_FOR_COURIER: { status: 422, message: "Jenis tiket ini tidak tersedia untuk kurir kiriman ini." },
  PACKAGE_DECLARED_NOT_RECEIVED: { status: 422, message: "Paket sudah dinyatakan tidak diterima, jadi ajukan Klaim Rusak/Hilang, bukan Klaim Retur." },
  OTHER_PLATFORM_ORDER: { status: 422, message: "Klaim pesanan ini diurus di platform asal pesanan." },
  UNSUPPORTED_FILE_TYPE: { status: 415, message: "Jenis file tidak didukung. Kirim foto JPG/PNG atau video MP4/MOV." },
  FILE_TOO_LARGE: { status: 413, message: "File terlalu besar. Foto maksimal 2 MB, video maksimal 10 MB." },
  INVALID_ATTACHMENT: { status: 422, message: "Lampiran tidak valid. Unggah ulang foto atau video lalu coba lagi." },
  TOO_MANY_ATTACHMENTS: { status: 422, message: "Lampiran paling banyak 9 file." },
  TICKET_LOCKED: { status: 409, message: "Tiket ditutup karena klaim disetujui penuh, jadi tidak bisa dibalas." },
  REQUEST_IN_PROGRESS: { status: 409, message: "Permintaan untuk resi ini masih diproses Mengantar. Coba lagi beberapa detik lagi." },
  TOO_MANY_REQUESTS: { status: 429, message: "Terlalu banyak unggahan ke Mengantar. Tunggu sebentar lalu coba lagi." },
}

/** Mengantar's upload limit (20 per minute, 200 per 24 hours): says how long to wait, since a refused retry counts too. */
function uploadWait(seconds: number, now: number): FieldError & { retryAt: number } {
  const retryAt = now + seconds * 1000
  const code = "TOO_MANY_REQUESTS"
  if (seconds <= 60) return { status: 429, code, message: `Terlalu banyak unggahan ke Mengantar. Coba lagi dalam ${Math.ceil(seconds)} detik.`, retryAt }
  // WIB (UTC+7), rounded up to the minute so the shown time is never too early.
  const at = new Date(Math.ceil(retryAt / 60_000) * 60_000 + 7 * 3_600_000).toISOString()
  const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10) === at.slice(0, 10)
  return { status: 429, code, message: `Batas unggahan ke Mengantar tercapai. Coba lagi setelah pukul ${at.slice(11, 16).replace(":", ".")} WIB${today ? "" : " besok"}.`, retryAt }
}

/** Every refusal becomes one Indonesian sentence; provider text never reaches the operator. */
export function ticketError(err: unknown, now = Date.now()): FieldError & { retryAt?: number } {
  if (err instanceof MengantarError) {
    if (err.code === "KEY_MISSING") return { status: 409, code: "TICKET_KEY_MISSING", message: TICKET_COPY.keyMissing }
    if (err.status === 403) return { status: 403, code: "TICKET_FORBIDDEN", message: TICKET_COPY.forbidden }
    if (err.code === "TOO_MANY_REQUESTS" && err.retryAfterSeconds !== null) return uploadWait(err.retryAfterSeconds, now)
    const known = err.code ? REFUSALS[err.code] : undefined
    if (known && err.kind === "http") return { status: known.status, code: err.code!, message: known.message }
    if (err.kind === "http" && (err.status ?? 0) >= 400 && (err.status ?? 0) < 500) return { status: 502, code: "TICKET_REFUSED", message: "Mengantar menolak permintaan tiket ini. Coba lagi atau hubungi CS Mengantar." }
  }
  return { status: 502, code: "TICKET_UPSTREAM_UNAVAILABLE", message: TICKET_COPY.unreachable }
}
