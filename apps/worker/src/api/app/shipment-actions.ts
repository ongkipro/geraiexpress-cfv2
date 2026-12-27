// What an operator does with one INV: set the parties, take the payment, issue, sync, cancel.
import { AppError, ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type Route, body, slugParam, vaultErr, issueErr, voidedByOwner, detail, idemKey, platformMasking } from "./context"

export function mountShipmentActions(r: Route): void {
  // Checkout, payment record, dispatch, cancellation (TASK-304). All state changes run in the tenant object; the
  // client sends an Idempotency-Key for money events. Kasir responses never contain cost or margin (projection).
  r("POST", "/shipments/:slug/parties", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const slug = slugParam(c)
    const b = await body(c)
    const r = await vaultFor(c.env, m.tenantId).setShipmentParties(m.tenantId, slug, { senderId: b.senderId, recipientId: b.recipientId, content: b.content, prohibitedAck: b.prohibitedAck, maskPreset: b.maskPreset, quantity: b.quantity, deliveryInstruction: b.deliveryInstruction }, undefined, c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    return detail(c, slug, false)
  })
  r("POST", "/shipments/:slug/payment", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const slug = slugParam(c)
    const b = await body(c)
    const op = b.op === "void_payment" ? "void_payment" : "mark_paid"
    // Kasir may void only within the same open shift (spec 03 §1.1); with no shift (TASK-307) the object refuses it.
    const r = await vaultFor(c.env, m.tenantId).recordPayment(m.tenantId, { op, slug, method: b.method, cashReceivedIdr: b.cashReceivedIdr, expectedDueIdr: b.expectedDueIdr, note: b.note, reason: b.reason, idempotencyKey: idemKey(c), actorId: c.get("session").user.id, role: m.role })
    if (!r.ok) return vaultErr(r)
    return ok({ receipt: r.value, replayed: r.replayed })
  })
  r("POST", "/shipments/:slug/dispatch", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const slug = slugParam(c)
    const r = await vaultFor(c.env, m.tenantId).dispatchShipment(m.tenantId, slug, c.get("session").user.id, Date.now(), await platformMasking(c))
    if (!r.ok) return issueErr(c, r)
    return ok(r.value)
  })
  r("POST", "/shipments/:slug/reconcile", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).reconcileDispatch(m.tenantId, slugParam(c))
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })
  // The owner settles an unknown issue by what Seller Web shows (TASK-836): the vault reads Mengantar before it
  // changes anything and audits every attempt. Workspace only: not on API v1, MCP or the console.
  r("POST", "/shipments/:slug/release", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const r = await vaultFor(c.env, m.tenantId).releaseUnknownIssue(m.tenantId, { slug: slugParam(c), action: b.action, orderId: b.orderId, confirm: b.confirm, idempotencyKey: idemKey(c), actorId: c.get("session").user.id, role: m.role })
    if (!r.ok) return issueErr(c, r)
    return ok({ ...r.value, replayed: r.replayed })
  })
  r("POST", "/shipments/:slug/sync", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).syncShipmentStatus(m.tenantId, slugParam(c))
    if (!r.ok) return vaultErr(r)
    if (!r.value) throw new AppError(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
    return ok(r.value)
  })
  // `Lihat Bukti Terima`: POST because it leaves an audit row. Workspace only: not on the mini-site, API v1, MCP or console.
  r("POST", "/shipments/:slug/proof", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).shipmentProof(m.tenantId, slugParam(c), c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, r.value))
  })
  r("POST", "/shipments/:slug/pay-unpaid", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).payUnpaid(m.tenantId, slugParam(c), c.get("session").user.id)
    if (!r.ok) return issueErr(c, r)
    return ok(r.value)
  })
  // `Cek Saldo` (spec 09 §3.1): the owner reads the Mengantar balance now; two clicks within 10 s share one read.
  r("POST", "/balance/refresh", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).refreshBalance(m.tenantId)
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, r.value))
  })
  r("POST", "/shipments/:slug/cancel", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const reason = typeof b.reason === "string" ? b.reason.trim() : ""
    if (reason.length < 3 || reason.length > 200) throw new AppError(422, "REASON_REQUIRED", "Tulis alasan pembatalan.", { reason: "Wajib diisi." })
    const r = await vaultFor(c.env, m.tenantId).cancelShipment(m.tenantId, slugParam(c), c.get("session").user.id, reason)
    if (!r.ok && r.error?.code === "VOID_PAYMENT_FIRST") throw new AppError(409, r.error.code, r.error.message + voidedByOwner(m.role))
    if (!r.ok) return issueErr(c, r)
    return ok(r.value)
  })
}
