// Senders and recipients: search, save, archive, erase, and the risk of a recipient.
import { AppError, ok } from "../../http/envelope"
import { labelAddress, labelName, labelTooLong } from "@gx/domain/contacts"
import { projectFor } from "../../dto/projection"
import type { ContactOp } from "../../do/gerai-vault"
import type { RecipientInput, SenderInput } from "../../do/gerai-vault/contacts"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, body, vaultErr, pageParam } from "./context"

export function mountContacts(r: Route): void {
  // Kontak › Pengirim / Penerima (TASK-302, DEC-212). WA verification only by an interactive counter action of a
  // signed-in member (API keys never reach these routes).
  const contacts = async (c: AppCtx, op: ContactOp, status = 200) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).contacts(m.tenantId, op, c.get("session").user.id)
    if (!r.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    const v = r.value
    if (v.kind === "errors") throw new AppError(422, "INVALID_CONTACT", v.errors[0]!.message, Object.fromEntries(v.errors.map((e) => [e.field, e.message])))
    if (((v.kind === "sender" || v.kind === "recipient") && !v.item) || (v.kind === "contact_history" && !v.found)) throw new AppError(404, "CONTACT_NOT_FOUND", "Kontak tidak ditemukan.")
    return ok(projectFor(m.role, v), status)
  }
  /** The outlet app saves no recipient name or address longer than the label; the public API keeps its own limits. */
  const recipientInput = async (c: AppCtx) => {
    const input = (await body(c)) as RecipientInput
    const name = labelName(input.name).over
    const address = labelAddress(input.street, input.note).over
    if (name || address) {
      const fields = { ...(name ? { name: labelTooLong(name) } : {}), ...(address ? { [input.note ? "note" : "street"]: labelTooLong(address) } : {}) }
      throw new AppError(422, "INVALID_CONTACT", labelTooLong(name || address, name ? "Nama penerima" : "Alamat penerima"), fields)
    }
    return input
  }
  // `Hapus Data Pribadi` (IAM-11): irreversible, so only an archived contact with nothing left to do, and only the owner.
  const erase = async (c: AppCtx, kind: "sender" | "recipient") => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).eraseContact(m.tenantId, kind, c.req.param("id") ?? "", c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    return ok({ erased: true, already: r.value.already })
  }
  /** `Pulihkan`: undoes `Arsipkan`; refused for an erased contact and for a phone an active contact already has. */
  const unarchive = async (c: AppCtx, kind: "sender" | "recipient") => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).unarchiveContact(m.tenantId, kind, c.req.param("id") ?? "", c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    return ok({ unarchived: true, already: r.value.already })
  }
  /** `jenis=arsip`: the owner's list of archived contacts; for a Kasir it is the normal list. */
  const archivedOf = (c: AppCtx) => c.req.query("jenis") === "arsip" && c.get("membership")!.role === "gerai_admin"
  const filterOf = (x: string | undefined) => (x === "walk_in" || x === "reseller_dropship" ? x : "all")
  const limitParam = (c: AppCtx, fallback: number) => {
    const n = Number(c.req.query("limit"))
    return Number.isFinite(n) && n >= 1 ? Math.min(200, Math.floor(n)) : fallback
  }
  r("GET", "/contacts/senders", "app_member", "role", (c) => contacts(c, { op: "list_senders", q: (c.req.query("q") ?? "").slice(0, 60), filter: filterOf(c.req.query("jenis")), archived: archivedOf(c), page: pageParam(c), limit: limitParam(c, c.req.query("page") ? 20 : 50) }))
  r("GET", "/contacts/senders/:id", "app_member", "role", (c) => contacts(c, { op: "get_sender", id: c.req.param("id") ?? "" }))
  r("GET", "/contacts/senders/:id/shipments", "app_member", "role", (c) => contacts(c, { op: "sender_history", id: c.req.param("id") ?? "", page: pageParam(c), limit: limitParam(c, 20) }))
  r("POST", "/contacts/senders", "app_member", "role", async (c) => contacts(c, { op: "create_sender", input: (await body(c)) as SenderInput }, 201))
  r("POST", "/contacts/senders/:id", "app_member", "role", async (c) => contacts(c, { op: "update_sender", id: c.req.param("id") ?? "", input: (await body(c)) as SenderInput }))
  r("POST", "/contacts/senders/:id/verify-wa", "app_member", "role", (c) => contacts(c, { op: "verify_wa", id: c.req.param("id") ?? "" }))
  r("POST", "/contacts/senders/:id/archive", "app_owner", "role", (c) => contacts(c, { op: "archive", contact: "sender", id: c.req.param("id") ?? "" }))
  r("POST", "/contacts/senders/:id/unarchive", "app_owner", "role", (c) => unarchive(c, "sender"))
  r("POST", "/contacts/senders/:id/erase", "app_owner", "role", (c) => erase(c, "sender"))
  r("GET", "/contacts/recipients", "app_member", "role", (c) => contacts(c, { op: "list_recipients", q: (c.req.query("q") ?? "").slice(0, 60), archived: archivedOf(c), page: pageParam(c), limit: limitParam(c, c.req.query("page") ? 20 : 50) }))
  r("GET", "/contacts/recipients/:id", "app_member", "role", (c) => contacts(c, { op: "get_recipient", id: c.req.param("id") ?? "" }))
  r("GET", "/contacts/recipients/:id/shipments", "app_member", "role", (c) => contacts(c, { op: "recipient_history", id: c.req.param("id") ?? "", page: pageParam(c), limit: limitParam(c, 20) }))
  r("POST", "/contacts/recipients", "app_member", "role", async (c) => contacts(c, { op: "create_recipient", input: await recipientInput(c) }, 201))
  r("POST", "/contacts/recipients/:id", "app_member", "role", async (c) => contacts(c, { op: "update_recipient", id: c.req.param("id") ?? "", input: await recipientInput(c) }))
  r("POST", "/contacts/recipients/:id/archive", "app_owner", "role", (c) => contacts(c, { op: "archive", contact: "recipient", id: c.req.param("id") ?? "" }))
  r("POST", "/contacts/recipients/:id/unarchive", "app_owner", "role", (c) => unarchive(c, "recipient"))
  r("POST", "/contacts/recipients/:id/erase", "app_owner", "role", (c) => erase(c, "recipient"))
  r("GET", "/contacts/risk-badge", "app_member", "role", (c) => contacts(c, { op: "badge", phone: c.req.query("phone") ?? "" }))
  // A new parcel for a recipient who already has an INV from the last 24 hours: the counter shows it, nothing is blocked.
  r("GET", "/contacts/recent-inv", "app_member", "role", (c) => contacts(c, { op: "recent_inv", senderId: c.req.query("pengirim") ?? "", recipientId: c.req.query("penerima") ?? "" }))
  // DEC-238: Mengantar receiver score (cross-seller COD history, A..E-), cached 24 h in the tenant object.
  r("GET", "/contacts/receiver-score", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).receiverScore(m.tenantId, c.req.query("phone") ?? "")
    if (!r.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    return ok(r.value)
  })
}
