// What the Tiket RPCs of the vault do (TASK-745, DEC-275, spec 04 §4): the walk, and every ticket call to Mengantar.
import { existingTicketOf, MengantarError, type Ticket, type TicketType } from "@gx/mengantar-sdk"
import { redactString } from "@gx/telemetry"
import { readConnection } from "../connection"
import { publicClient } from "../../../mengantar/factory"
import { mockTicketAnswer, mockTickets } from "../../../mengantar/mock"
import { sandboxEnv } from "../../../lib/sandbox"
import { isDemoTenantId } from "../../../demo/constants"
import { DEMO_TICKETS, demoTicket } from "../../../demo/tickets"
import { isReportedLost } from "../exceptions"
import type { TicketListValue, TicketsOp, TicketsValue, VaultResult } from "../types"
import { followClaimTickets } from "../exceptions/actions"
import type { VaultHost } from "../core/host"
import { armTicketTimer, authorAt, findSellerMessage, isReturn, isTicketId, listTicketRows, msOf, readMirror, readSync, rowOf, setHandled, syncRetryAt, ticketAuthors, TICKET_COPY, ticketCounts, ticketCourier, ticketError, ticketHints, ticketHealth, ticketTiming, upsertTicket, walkTickets, type FieldError, type ListQuery as TicketListQuery, type TicketMirror, type TicketRow } from "./index"

export type TicketsError = FieldError & { retryAt?: number }

/** Super Admin Detail Gerai: mirror counts and sync state only (no messages, no amounts, no upstream call). */
export function ticketOverview(host: VaultHost): VaultResult<{ perlu_dibalas: number; diproses: number; selesai: number } & ReturnType<typeof ticketHealth>> {
  const sql = host.storage.sql
  const c = ticketCounts(sql)
  return { ok: true, value: { perlu_dibalas: c.perlu_dibalas, diproses: c.diproses, selesai: c.selesai, ...ticketHealth(sql, Boolean(readConnection(sql)?.encrypted_api_key)) } }
}

/**
 * One incremental walk when the 5-minute gate allows it (shared by list reads, `Perbarui` and the timer). Returns
 * false when the gate held it back. Upstream failure only changes `state`; the mirror stays.
 */
export async function ticketSync(host: VaultHost, tenantId: string, now: number): Promise<boolean> {
  if (host.ticketWalking) {
    await host.ticketWalking
    return true
  }
  const sql = host.storage.sql
  if (syncRetryAt(readSync(sql), now) !== null) return false
  // No key yet: nothing to call, so the 5-minute gate stays open for the moment the key is saved.
  if (!readConnection(sql)?.encrypted_api_key) {
    sql.exec("UPDATE ticket_sync SET state = 'key_missing' WHERE id = 1")
    return false
  }
  // The demo account's tickets are seeded; there is no Mengantar account behind them to read.
  if (isDemoTenantId(tenantId)) {
    sql.exec("UPDATE ticket_sync SET state = 'ok', last_sync_at = ?1, last_ok_at = ?1 WHERE id = 1", now)
    return true
  }
  // Claimed before the first await: a concurrent request sees the gate closed.
  sql.exec("UPDATE ticket_sync SET last_sync_at = ? WHERE id = 1", now)
  host.ticketWalking = (async () => {
    const key = await host.sellerKey(tenantId)
    if (!key) {
      sql.exec("UPDATE ticket_sync SET state = ? WHERE id = 1", readConnection(sql)?.encrypted_api_key ? "failed" : "key_missing")
      return
    }
    const r = await walkTickets(sql, publicClient(host.env, key.key, tenantId), now)
    if (r.error) {
      const e = r.error as { status?: number | null; code?: string | null; message?: string }
      sql.exec("UPDATE ticket_sync SET state = ? WHERE id = 1", e.status === 403 ? "forbidden" : "failed")
      // Provider text is logged redacted only (never the keyed URL, never shown to the operator).
      console.warn("TIKET_SYNC_FAILED", JSON.stringify({ status: e.status ?? 0, code: e.code ?? null, message: redactString(String(e.message ?? "")).slice(0, 200), pages: r.pages }))
    } else sql.exec("UPDATE ticket_sync SET state = 'ok', last_ok_at = CASE WHEN ? THEN ? ELSE last_ok_at END WHERE id = 1", r.complete ? 1 : 0, now) // a paused walk has not read the newest tickets
    for (const row of r.replied) await notifyTicketReplied(host, tenantId, row, now)
    for (const row of r.decided) await notifyClaimDecided(host, tenantId, row, now)
    followClaimTickets(host, tenantId, now)
    armTicketTimer(sql, now)
    await host.armAlarm()
  })().finally(() => {
    host.ticketWalking = null
  })
  await host.ticketWalking
  return true
}

/**
 * Local mock only (e2e): Mengantar answers one of this gerai's mock tickets, then the 5-minute gate is reset and one
 * walk runs at once, so the mirror (and the badge) show `Replied` immediately. Never with a live or sandbox origin.
 */
export async function devTicketAnswer(host: VaultHost, tenantId: string, ticketId: string, from: "MENGANTAR" | "EXPEDITION", message: string): Promise<{ ok: true; value: TicketRow | null } | { ok: false; error: TicketsError }> {
  if (!sandboxEnv(host.env) || host.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return { ok: true, value: null }
  const key = await host.sellerKey(tenantId)
  const t = mockTickets.get(ticketId)
  if (!key || !t || t.owner !== key.key) return { ok: false, error: { status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." } }
  mockTicketAnswer(ticketId, from, message)
  const sql = host.storage.sql
  sql.exec("UPDATE ticket_sync SET last_sync_at = NULL WHERE id = 1")
  await ticketSync(host, tenantId, Date.now())
  const row = readMirror(sql, ticketId)
  return { ok: true, value: row ? rowOf(row) : null }
}

async function notifyTicketReplied(host: VaultHost, tenantId: string, row: TicketMirror, now: number): Promise<void> {
  await host.addNotification(tenantId, { kind: "ticket_replied", audience: "all", title: `Tiket ${row.ticket_id} perlu dibalas`, link: `/tiket/${row.ticket_id}`, dedupeKey: `ticket_replied:${row.ticket_id}:${row.last_reply_at ?? row.updated_at}` }, now)
}

/** Mengantar's decision on a claim, for the owner; no amount and no name. */
async function notifyClaimDecided(host: VaultHost, tenantId: string, row: TicketMirror, now: number): Promise<void> {
  await host.addNotification(tenantId, { kind: "claim_decided", audience: "owner", title: `Klaim ${row.ticket_id} ${row.claim_result === "Approved" ? "disetujui" : "ditolak"}`, link: `/tiket/${row.ticket_id}`, dedupeKey: `claim_decided:${row.ticket_id}:${row.claim_result}:${row.updated_at}` }, now)
}

/**
 * Upserts a header read live (detail, create, reply read-back), then notifies and keeps the claim and the timer in
 * step. `seen`: a member is reading it now, so there is no reply notice; a decision a Kasir read first still reaches
 * the owner (`byOwner` false).
 */
async function mirrorTicket(host: VaultHost, tenantId: string, t: Ticket, now: number, seen: boolean, byOwner = true): Promise<TicketMirror | null> {
  const sql = host.storage.sql
  const u = upsertTicket(sql, t, now, readSync(sql).first_walk_done === 1)
  if (!u) return null
  if (seen) sql.exec("UPDATE mengantar_tickets SET seen_at = MAX(?, COALESCE(last_reply_at, 0)) WHERE ticket_id = ?", now, t.ticketId)
  if (u.becameReplied && !seen) await notifyTicketReplied(host, tenantId, u.row, now)
  if (u.decided && !(seen && byOwner)) await notifyClaimDecided(host, tenantId, u.row, now)
  followClaimTickets(host, tenantId, now)
  armTicketTimer(sql, now)
  await host.armAlarm()
  return readMirror(sql, t.ticketId)
}

/** Who wrote a ticket message (never its text or links); a message already recorded keeps its first author. */
function auditTicketMessage(host: VaultHost, tenantId: string, userId: string, action: "ticket.create" | "ticket.reply", meta: { ticketId: string; at: number; slug?: string; type?: TicketType }, now: number): void {
  if (ticketAuthors(host.storage.sql, meta.ticketId, meta.at - 86_400_000).some((x) => x.at === meta.at)) return
  host.audit(tenantId, now, "user", userId, action, meta)
}

/** The seeded conversation of a demo ticket; null for every real gerai. */
function demoTicketOf(sql: SqlStorage, tenantId: string, ticketId: string): Ticket | null {
  const d = isDemoTenantId(tenantId) ? DEMO_TICKETS.find((x) => x.ticketId === ticketId) : undefined
  const row = d && readMirror(sql, ticketId)
  return d && row ? demoTicket(d, row.courier!, row.tracking_id!, row.order_id!, row.updated_at) : null
}

function ticketList(host: VaultHost, query: TicketListQuery): TicketListValue {
  const sql = host.storage.sql
  const s = readSync(sql)
  return { ...listTicketRows(sql, query), syncedAt: s.last_ok_at, syncState: s.state, partial: s.cursor !== null }
}

export async function ticketsOp(host: VaultHost, tenantId: string, actor: { userId: string; role: "gerai_admin" | "cashier" }, op: TicketsOp, now: number): Promise<{ ok: true; value: TicketsValue } | { ok: false; error: TicketsError }> {
  const sql = host.storage.sql
  const fail = (error: TicketsError) => ({ ok: false as const, error })
  if (op.op === "list") {
    await ticketSync(host, tenantId, now)
    return { ok: true, value: ticketList(host, op.query) }
  }
  if (op.op === "sync") {
    const retryAt = syncRetryAt(readSync(sql), now)
    if (retryAt !== null && !host.ticketWalking) {
      const d = new Date(retryAt + 7 * 3_600_000)
      const hhmm = `${String(d.getUTCHours()).padStart(2, "0")}.${String(d.getUTCMinutes()).padStart(2, "0")}`
      return fail({ status: 409, code: "TICKET_SYNC_TOO_SOON", message: `Tiket baru saja diperbarui. Perbarui lagi setelah pukul ${hhmm} WIB.`, retryAt })
    }
    await ticketSync(host, tenantId, now)
    return { ok: true, value: ticketList(host, op.query) }
  }
  if (op.op === "shipment") {
    const ship = sql.exec<{ awb_number: string | null; courier_code: string | null; provider_status: string | null; custody_stage: string }>("SELECT awb_number, courier_code, provider_status, custody_stage FROM shipments WHERE slug = ?", op.slug).toArray()[0]
    if (!ship) return fail({ status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." })
    const rows = sql.exec<TicketMirror>("SELECT * FROM mengantar_tickets WHERE shipment_slug = ? ORDER BY updated_at DESC", op.slug).toArray()
    const has = (t: TicketType) => rows.some((r) => r.type === t)
    const reason = (t: TicketType): string | null => {
      if (!ship.awb_number) return "Belum ada resi"
      if (has(t)) return "Tiket jenis ini sudah ada"
      if (t !== "order" && actor.role !== "gerai_admin") return "Klaim hanya untuk pemilik gerai"
      if (t === "rts" && ship.courier_code === "spx") return "Klaim retur tidak tersedia untuk SPX"
      // A hint from the local status only; Mengantar decides on create. A damaged/lost claim is never blocked here
      // (Mengantar can enable it for an order whatever its status).
      if (t === "rts" && !isReturn(ship)) return "Klaim retur hanya untuk status RTS"
      return null
    }
    const can = (t: TicketType): true | string => reason(t) ?? true
    return { ok: true, value: { items: rows.map(rowOf), canCreate: { order: can("order"), rts: can("rts"), damaged: can("damaged") }, hints: ship.awb_number ? ticketHints(isReportedLost(sql, op.slug) ? { ...ship, provider_status: "lost" } : ship, actor.role === "gerai_admin", has) : {} } }
  }
  if (op.op === "handled") {
    return host.storage.transactionSync((): { ok: true; value: TicketsValue } | { ok: false; error: TicketsError } => {
      const r = setHandled(sql, op.ticketId, op.handled, op.answerAt)
      if (!r.ok) return fail({ status: r.status, code: r.code, message: r.message })
      if (r.changed) host.audit(tenantId, now, "user", actor.userId, "ticket.handled", { ticketId: op.ticketId, handled: op.handled })
      return { ok: true, value: { ticket: rowOf(r.row), warning: null } }
    })
  }
  // Everything below calls Mengantar with the gerai's own key.
  const key = await host.sellerKey(tenantId)
  if (!key) return fail({ status: 409, code: "TICKET_KEY_MISSING", message: TICKET_COPY.keyMissing })
  const client = publicClient(host.env, key.key, tenantId)
  const logRefusal = (where: string, err: unknown) => {
    const e = err as { status?: number | null; code?: string | null; message?: string }
    console.warn("TIKET_REFUSED", JSON.stringify({ where, status: e.status ?? 0, code: e.code ?? null, message: redactString(String(e.message ?? "")).slice(0, 200) }))
  }

  if (op.op === "detail") {
    if (!isTicketId(op.ticketId)) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
    let t: Ticket
    try {
      t = demoTicketOf(sql, tenantId, op.ticketId) ?? (await client.getTicket({ ticketId: op.ticketId }))
    } catch (err) {
      logRefusal("detail", err)
      return fail(ticketError(err))
    }
    const row = await mirrorTicket(host, tenantId, t, now, true, actor.role === "gerai_admin")
    if (!row) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
    // The audit time is this server's clock, `created_at` is Mengantar's: one day of margin.
    const authors = ticketAuthors(sql, row.ticket_id, (row.created_at ?? 86_400_000) - 86_400_000)
    const seller = (m: { from: string; createdAt?: string | null }) => (m.from === "SELLER" ? authorAt(authors, msOf(m.createdAt)) : null)
    return {
      ok: true,
      value: {
        ticket: rowOf(row),
        packageReceived: t.packageReceived === "received" ? true : t.packageReceived === "not_received" ? false : null,
        environment: readConnection(sql)?.environment ?? "production",
        messages: (t.messages ?? []).map((m) => ({ from: m.from, senderName: m.senderName ?? null, message: m.message ?? "", attachments: m.attachments ?? [], createdAt: msOf(m.createdAt), authorId: seller(m) })),
        deadlines: { returnClaim: t.returnClaimDeadline ?? null, lostClaim: t.lostClaimDeadline ?? null, damagedClaim: t.damagedClaimDeadline ?? null },
        canReply: !t.isForceClosed,
      },
    }
  }

  if (op.op === "upload") {
    try {
      const out = await client.uploadTicketAttachment(new Blob([op.bytes], { type: op.contentType }), op.fileName)
      return { ok: true, value: { url: out.url, fileName: out.fileName, fileType: out.fileType, size: out.size } }
    } catch (err) {
      logRefusal("upload", err)
      return fail(ticketError(err))
    }
  }

  if (op.op === "create") {
    const i = op.input
    if (i.type !== "order" && actor.role !== "gerai_admin") return fail({ status: 403, code: "CLAIM_OWNER_ONLY", message: TICKET_COPY.claimOwnerOnly })
    const ship = sql.exec<{ awb_number: string | null; courier_code: string | null }>("SELECT awb_number, courier_code FROM shipments WHERE slug = ?", i.slug).toArray()[0]
    if (!ship) return fail({ status: 404, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." })
    if (!ship.awb_number) return fail({ status: 422, code: "NO_TRACKING_NUMBER", message: TICKET_COPY.noAwb })
    const courier = ticketCourier(ship.courier_code)
    const ref = { courier, trackingId: ship.awb_number, type: i.type }
    const input = { ...ref, category: i.category ?? undefined, priority: i.priority, packageReceived: i.packageReceived ?? undefined, message: i.message, attachments: i.attachments }
    const done = async (t: Ticket, warning: string | null, existing: boolean, created = false) => {
      const row = await mirrorTicket(host, tenantId, t, now, true)
      if (!row) return fail({ status: 502, code: "TICKET_UPSTREAM_UNAVAILABLE", message: TICKET_COPY.unreachable })
      // Recorded only when this request wrote the ticket: a 201, or a read-back that finds the message made just now.
      const mine = findSellerMessage(t, i.message, i.attachments, now - 60_000) ?? (created ? t.messages?.[0] : undefined)
      if (mine || created) auditTicketMessage(host, tenantId, actor.userId, "ticket.create", { ticketId: row.ticket_id, slug: i.slug, type: i.type, at: msOf(mine?.createdAt) ?? row.created_at ?? now }, now)
      // Mengantar adds nothing to a ticket that already existed: tell the client whether this message is in it.
      return { ok: true as const, value: { ticket: rowOf(row), warning, existing, messageSent: created || findSellerMessage(t, i.message, i.attachments) !== undefined } }
    }
    const openExisting = async (err: unknown) => {
      const ex = existingTicketOf(err)
      const t = await client.getTicket(ex ? { ticketId: ex.ticketId } : ref)
      return done(t, null, true)
    }
    // Create is safe to retry (one ticket per resi and type): a lost answer is read back first, then sent once more.
    let inProgressRetried = false
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await client.createTicket(input)
        // A 201 is this message's own ticket: never reported as unsent, whatever text or attachments it echoes.
        return await done(r.ticket, r.warning ? TICKET_COPY.pastDeadline : null, false, true)
      } catch (err) {
        try {
          if (err instanceof MengantarError && err.code === "TICKET_ALREADY_EXISTS") return await openExisting(err)
          if (err instanceof MengantarError && err.code === "REQUEST_IN_PROGRESS" && !inProgressRetried) {
            inProgressRetried = true
            await new Promise((res) => setTimeout(res, ticketTiming.inProgressRetryMs))
            continue
          }
          if (!(err instanceof MengantarError) || !err.ambiguous || attempt > 0) {
            logRefusal("create", err)
            return fail(err instanceof MengantarError && err.ambiguous ? { status: 502, code: "TICKET_CREATE_UNCERTAIN", message: TICKET_COPY.createUncertain } : ticketError(err))
          }
          try {
            return await done(await client.getTicket(ref), null, false)
          } catch (readErr) {
            if (!(readErr instanceof MengantarError) || readErr.code !== "TICKET_NOT_FOUND") return fail({ status: 502, code: "TICKET_CREATE_UNCERTAIN", message: TICKET_COPY.createUncertain })
          }
        } catch (inner) {
          logRefusal("create", inner)
          return fail(ticketError(inner))
        }
      }
    }
    return fail({ status: 502, code: "TICKET_CREATE_UNCERTAIN", message: TICKET_COPY.createUncertain })
  }

  // op === "reply": never resent blindly — an unknown outcome reads the conversation back.
  if (!isTicketId(op.ticketId)) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
  if (host.ticketReplying.has(op.ticketId)) return fail({ status: 409, code: "TICKET_REPLY_IN_FLIGHT", message: TICKET_COPY.replyInFlight })
  host.ticketReplying.add(op.ticketId)
  try {
    let m = readMirror(sql, op.ticketId)
    if (!m || !m.tracking_id) {
      try {
        m = await mirrorTicket(host, tenantId, await client.getTicket({ ticketId: op.ticketId }), now, false)
      } catch (err) {
        logRefusal("reply", err)
        return fail(ticketError(err))
      }
      if (!m?.tracking_id) return fail({ status: 404, code: "TICKET_NOT_FOUND", message: "Tiket tidak ditemukan." })
    }
    const ref = { courier: ticketCourier(m.courier), trackingId: m.tracking_id, type: m.type }
    try {
      const r = await client.replyTicket({ ...ref, message: op.message, attachments: op.attachments })
      const at = msOf(r.message.createdAt) ?? now
      sql.exec(
        "UPDATE mengantar_tickets SET status = ?, claim_result = COALESCE(?, claim_result), last_reply_from = 'SELLER', last_reply_at = ?, updated_at = MAX(updated_at, ?), seen_at = ?, mirrored_at = ? WHERE ticket_id = ?",
        r.status,
        r.claimResult ?? null,
        at,
        at,
        now,
        now,
        m.ticket_id,
      )
      followClaimTickets(host, tenantId, now)
      armTicketTimer(sql, now)
      await host.armAlarm()
      auditTicketMessage(host, tenantId, actor.userId, "ticket.reply", { ticketId: m.ticket_id, at }, now)
      return { ok: true, value: { ticket: rowOf(readMirror(sql, m.ticket_id)!), warning: null } }
    } catch (err) {
      if (!(err instanceof MengantarError) || !err.ambiguous) {
        logRefusal("reply", err)
        return fail(ticketError(err))
      }
      // Read back: is our reply in the conversation now? Never send it again from here.
      try {
        const t = await client.getTicket({ ticketId: m.ticket_id })
        // Only a message created around this request counts, with the same number of attachments.
        const landed = findSellerMessage(t, op.message, op.attachments, now - 60_000)
        const row = await mirrorTicket(host, tenantId, t, now, true, actor.role === "gerai_admin")
        if (!landed) return fail({ status: 502, code: "TICKET_REPLY_UNCERTAIN", message: TICKET_COPY.replyUncertain })
        auditTicketMessage(host, tenantId, actor.userId, "ticket.reply", { ticketId: m.ticket_id, at: msOf(landed.createdAt) ?? now }, now)
        return { ok: true, value: { ticket: rowOf(row ?? m), warning: null } }
      } catch {
        return fail({ status: 502, code: "TICKET_REPLY_UNCERTAIN", message: TICKET_COPY.replyUncertain })
      }
    }
  } finally {
    host.ticketReplying.delete(op.ticketId)
  }
}
