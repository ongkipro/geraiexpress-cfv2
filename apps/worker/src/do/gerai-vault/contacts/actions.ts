// What the contact RPCs of the vault do (TASK-302, spec 05 §5): each one runs whole in its own transaction.
import { normalizePhone08 } from "@gx/domain/contacts"
import { recentInvs } from "../dispatch"
import type { ContactOp, ContactOpResult, VaultResult } from "../types"
import type { VaultHost } from "../core/host"
import { archiveContact, badgeForPhone, badgeOf, contactShipmentHistory, createRecipient, createSender, markWaVerified, readRecipient, readSender, recordCodOutcome, searchRecipients, searchSenders, senderCounts, unarchiveContact, updateRecipient, updateSender } from "./index"
import { contactPhone, eraseContact, moveRisk, publishRisk, type ContactKind, type PhoneKey } from "./erase"

export async function contactOp(host: VaultHost, tenantId: string, op: ContactOp, actorId: string, now: number): Promise<VaultResult<ContactOpResult>> {
  const sql = host.storage.sql
  let out: ContactOpResult = { kind: "none" }
  // An edited recipient phone moves its COD counts in D1 (spec 01 §2.6); the HMACs are async, so they come first.
  let phones: { from: PhoneKey; to: PhoneKey } | null = null
  if (op.op === "update_recipient") {
    const from = contactPhone(sql, "recipient", op.id)
    const to = normalizePhone08(op.input.phone)
    if (from && to && from !== to) phones = { from: { phone: from, hmac: await host.phoneKey(from) }, to: { phone: to, hmac: await host.phoneKey(to) } }
  }
  host.storage.transactionSync(() => {
    switch (op.op) {
      case "list_senders": {
        const res = searchSenders(sql, op.q ?? "", op.filter ?? "all", op.limit ?? 50, op.page ?? 1, op.archived)
        out = { kind: "senders", ...res, counts: senderCounts(sql) }
        return
      }
      case "list_recipients": {
        const res = searchRecipients(sql, op.q ?? "", op.limit ?? 50, op.page ?? 1, op.archived)
        out = { kind: "recipients", ...res, items: res.items.map((r) => ({ ...r, risk: badgeOf(r) })) }
        return
      }
      case "get_sender": {
        const item = readSender(sql, op.id)
        if (item) {
          item.shipments_count = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE sender_contact_id = ? AND dispatch_state != 'draft'", item.id).one().n
        }
        out = { kind: "sender", item }
        return
      }
      case "get_recipient": {
        const r = readRecipient(sql, op.id)
        if (r) {
          r.shipments_count = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM shipments WHERE recipient_contact_id = ? AND dispatch_state != 'draft'", r.id).one().n
        }
        out = { kind: "recipient", item: r ? { ...r, risk: badgeOf(r) } : null }
        return
      }
      case "sender_history": {
        const exists = !!readSender(sql, op.id)
        if (!exists) {
          out = { kind: "contact_history", found: false, items: [], summary: { total: 0, in_progress: 0, delivered: 0, rts: 0, cancelled: 0, lost: 0, failed: 0, total_due_idr: 0, last_shipment_at: null }, total: 0, page: 1, pageSize: op.limit ?? 20, totalPages: 1 }
          return
        }
        out = { kind: "contact_history", found: true, ...contactShipmentHistory(sql, "sender", op.id, op.page ?? 1, op.limit ?? 20) }
        return
      }
      case "recipient_history": {
        const exists = !!readRecipient(sql, op.id)
        if (!exists) {
          out = { kind: "contact_history", found: false, items: [], summary: { total: 0, in_progress: 0, delivered: 0, rts: 0, cancelled: 0, lost: 0, failed: 0, total_due_idr: 0, last_shipment_at: null }, total: 0, page: 1, pageSize: op.limit ?? 20, totalPages: 1 }
          return
        }
        out = { kind: "contact_history", found: true, ...contactShipmentHistory(sql, "recipient", op.id, op.page ?? 1, op.limit ?? 20) }
        return
      }
      case "create_sender":
      case "update_sender": {
        const r = op.op === "create_sender" ? createSender(sql, tenantId, op.input, now) : updateSender(sql, op.id, op.input, now)
        if (r.ok) host.audit(tenantId, now, "user", actorId, op.op === "create_sender" ? "contact.sender_create" : "contact.sender_update", { id: r.value.id })
        out = r.ok ? { kind: "sender", item: r.value } : { kind: "errors", errors: r.errors }
        return
      }
      case "create_recipient":
      case "update_recipient": {
        // Another edit changed the phone while the HMACs were made: nothing is guessed.
        if (op.op === "update_recipient" && phones && contactPhone(sql, "recipient", op.id) !== phones.from.phone) {
          out = { kind: "errors", errors: [{ field: "id", message: "Data kontak ini baru saja berubah. Muat ulang halaman, lalu coba lagi." }] }
          return
        }
        const r = op.op === "create_recipient" ? createRecipient(sql, tenantId, op.input, now) : updateRecipient(sql, op.id, op.input, now)
        if (r.ok) host.audit(tenantId, now, "user", actorId, op.op === "create_recipient" ? "contact.recipient_create" : "contact.recipient_update", { id: r.value.id })
        if (r.ok && phones) moveRisk(sql, r.value.id, phones.from, phones.to, now)
        out = r.ok ? { kind: "recipient", item: { ...r.value, risk: badgeOf(r.value) } } : { kind: "errors", errors: r.errors }
        return
      }
      case "verify_wa": {
        const r = markWaVerified(sql, op.id, actorId, now)
        if (r) host.audit(tenantId, now, "user", actorId, "contact.wa_verified", { id: op.id, method: "operator_confirmed" })
        out = { kind: "sender", item: r }
        return
      }
      case "archive": {
        const done = archiveContact(sql, op.contact, op.id, now)
        if (done) host.audit(tenantId, now, "user", actorId, "contact.archive", { id: op.id, contact: op.contact })
        out = { kind: "archived", done }
        return
      }
      case "badge":
        out = { kind: "badge", badge: badgeForPhone(sql, op.phone) }
        return
      case "recent_inv":
        out = { kind: "recent_inv", slugs: recentInvs(sql, op.senderId, op.recipientId, now) }
        return
    }
  })
  if (phones) await host.armOutbox()
  return { ok: true, value: out }
}

/** `Pulihkan` (spec 05 §5.1): owner only; brings an archived contact back; a repeat answers `already`. */
export function unarchive(host: VaultHost, tenantId: string, kind: ContactKind, id: string, actorId: string, now: number): { ok: true; value: { already: boolean } } | { ok: false; error: { status: number; code: string; message: string } } {
  const r = host.storage.transactionSync(() => {
    const out = unarchiveContact(host.storage.sql, kind, id, now)
    if (out.ok && !out.already) host.audit(tenantId, now, "user", actorId, "contact.unarchive", { id, contact: kind })
    return out
  })
  return r.ok ? { ok: true, value: { already: r.already } } : r
}

/** `Hapus Data Pribadi` (IAM-11, spec 05 §5): owner only, irreversible; a repeat answers `already`. */
export async function erase(host: VaultHost, tenantId: string, kind: ContactKind, id: string, actorId: string, now: number): Promise<{ ok: true; value: { already: boolean } } | { ok: false; error: { status: number; code: string; message: string } }> {
  const sql = host.storage.sql
  const phone = contactPhone(sql, kind, id) ?? ""
  const phoneKey = await host.phoneKey(phone)
  const r = host.storage.transactionSync(() => {
    const out = eraseContact(sql, { kind, id, phone, phoneHmac: phoneKey, dispatching: host.dispatching }, now)
    if (out.ok && !out.already) host.audit(tenantId, now, "user", actorId, "contact.erase", { id, contact: kind })
    return out
  })
  if (!r.ok) return r
  if (!r.already) await host.armOutbox()
  return { ok: true, value: { already: r.already } }
}

/**
 * A terminal COD outcome for a recipient: bumps local counters and publishes the absolute, versioned counts to D1
 * `recipient_risk_index` (phone HMAC only) in the same transaction (spec 01 §2.6).
 */
export async function recordRecipientCodOutcome(host: VaultHost, recipientId: string, outcome: "delivered" | "rts", now: number): Promise<VaultResult<{ delivered: number; rts: number; version: number } | null>> {
  const sql = host.storage.sql
  let phone: string | null
  let key: string
  // The phone may be edited while its HMAC is made: the counts go under the number the contact has now.
  do {
    phone = contactPhone(sql, "recipient", recipientId)
    if (phone === null) return { ok: true, value: null }
    key = await host.phoneKey(phone)
  } while (contactPhone(sql, "recipient", recipientId) !== phone)
  let res: { delivered: number; rts: number; version: number } | null = null
  host.storage.transactionSync(() => {
    const r = recordCodOutcome(sql, recipientId, outcome, now)
    if (r) res = { delivered: r.delivered, rts: r.rts, version: publishRisk(sql, r.phone, key, 0, now)! }
  })
  await host.armOutbox()
  return { ok: true, value: res }
}
