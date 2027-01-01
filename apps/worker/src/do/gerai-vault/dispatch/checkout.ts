// What the checkout RPCs of the vault do before an INV is issued: the frozen quote, the parties, Detail Kiriman.
import { slugTaken } from "../slug"
import { recipientOfShipment, senderOfShipment } from "../contacts"
import { cancelOnly, ensureDraft, latestQuote, setParties, type DispatchError } from "./index"
import { causeFields } from "./cause"
import { releaseOpensAt } from "./release"
import { receiptsFor } from "../payment"
import { bookedPickup } from "../pickup"
import { returnFinished, returnRecord } from "../returns"
import { courierCancel } from "../exceptions"
import { readShipment, returnElsewhere, shownEvents, type ShipmentRow } from "../status"
import type { VaultHost } from "../core/host"
import type { FrozenQuote, ShipmentDetail, VaultRefusal, VaultResult } from "../types"

export const NO_ADVICE: ShipmentDetail["preflight"] = { balance_sufficient: null, synced_balance_idr: null, balance_at: null, balance_note: null, estimated_debit_idr: null }

/**
 * Stores a server-computed frozen quote for an allocated INV slug (TASK-304 dispatch sends these values). `requote`
 * (the INV page) also accepts an INV Mengantar refused, and a paid one only when the counter amount stays exactly what
 * was paid: the recorded payment is never changed here. `absorbedIdr` is the part of the promo with which the gerai
 * bears a higher price for an INV already paid: it can be added only while the INV is paid, and it is audited. A void
 * keeps it on the bill until the next re-quote, so a payment recorded with the wrong method can be entered again.
 */
export async function freezeQuote(host: VaultHost, tenantId: string, snap: FrozenQuote, requote: { actorId: string; absorbedIdr?: number } | null): Promise<VaultResult<string> | { ok: false; refused: "UNKNOWN_SLUG" | "SHIPMENT_LOCKED" | "PAID_AMOUNT_DIFFERS" | "PAYMENT_CHANGED" }> {
  if (!slugTaken(host.storage, snap.shipment_slug)) return { ok: false, refused: "UNKNOWN_SLUG" }
  const sql = host.storage.sql
  const id = crypto.randomUUID()
  const cols = Object.keys(snap) as (keyof FrozenQuote)[]
  return host.storage.transactionSync((): VaultResult<string> | { ok: false; refused: "SHIPMENT_LOCKED" | "PAID_AMOUNT_DIFFERS" | "PAYMENT_CHANGED" } => {
    // Re-quoting is allowed only while the INV is an unpaid draft; then the draft follows the new quote, so the
    // counter amount, courier and weight can never disagree with what is dispatched.
    const cur = sql.exec<{ dispatch_state: string; counter_payment_status: string; counter_due_idr: number; mengantar_order_code: string | null; dispatch_error: string | null }>("SELECT dispatch_state, counter_payment_status, counter_due_idr, mengantar_order_code, dispatch_error FROM shipments WHERE slug = ?", snap.shipment_slug).toArray()[0]
    const paid = cur?.counter_payment_status === "paid"
    if (cur && !(requote ? ["draft", "failed"] : ["draft"]).includes(cur.dispatch_state)) return { ok: false, refused: "SHIPMENT_LOCKED" }
    if (paid && !requote) return { ok: false, refused: "SHIPMENT_LOCKED" }
    // The courier refused the order that exists at Mengantar, or the owner released it: cancel only (spec 01 §3).
    if (cancelOnly(cur)) return { ok: false, refused: "SHIPMENT_LOCKED" }
    // A draft whose amount an API key already reserved (Paket Massal via `/api/v1`) keeps that frozen quote.
    if (cur && sql.exec("SELECT 1 FROM api_key_spend WHERE slug = ?", snap.shipment_slug).toArray().length) return { ok: false, refused: "SHIPMENT_LOCKED" }
    // A dispatch that already read this draft's quote (awaiting key/pickup) owns it until it journals or gives up.
    if (host.dispatching.has(snap.shipment_slug)) return { ok: false, refused: "SHIPMENT_LOCKED" }
    if (requote?.absorbedIdr && !paid) return { ok: false, refused: "PAYMENT_CHANGED" }
    if (cur && paid && cur.counter_due_idr !== snap.counter_due_idr) return { ok: false, refused: "PAID_AMOUNT_DIFFERS" }
    sql.exec(`INSERT INTO quote_snapshots (id, tenant_id, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})`, id, tenantId, ...cols.map((c) => snap[c] as SqlStorageValue))
    if (cur) {
      sql.exec(
        `UPDATE shipments SET courier_code = ?, service_code = ?, is_cargo = ?, cod_fee_mode = ?, quote_snapshot_id = ?, publish_shipping_idr = ?, gerai_shipping_cost_idr = ?,
           packing_addon_idr = ?, insurance_fee_idr = ?, cod_goods_amount_idr = ?, cod_service_fee_idr = ?, cod_collection_total_idr = ?, counter_due_idr = ?,
           expected_provider_cod_credit_idr = ?, sender_cod_payable_idr = ?, actual_weight_gram = ?, billable_weight_gram = ?, counter_service_fee_idr = ?, promo_discount_idr = ?,
           counter_payment_status = ?, updated_at = ? WHERE slug = ?`,
        snap.courier_code, snap.service_code, snap.service_class === "cargo" ? 1 : 0, snap.cod_fee_mode, id, snap.publish_shipping_idr, snap.effective_gerai_cost_idr,
        snap.packing_addon_idr, snap.insurance_fee_idr, snap.cod_goods_amount_idr, snap.cod_fee_idr, snap.cod_collection_total_idr, snap.counter_due_idr,
        snap.expected_provider_cod_credit_idr, snap.sender_cod_payable_idr, snap.actual_weight_gram, snap.billable_weight_gram, snap.counter_service_fee_idr, snap.promo_discount_idr,
        paid ? "paid" : snap.counter_due_idr === 0 ? "not_required" : "unpaid", Date.now(), snap.shipment_slug,
      )
    }
    if (cur && requote) {
      // The earlier refusal belonged to the old quote; the journal keeps it, and the next issue uses a new key.
      sql.exec("UPDATE shipments SET dispatch_state = 'draft', dispatch_error = NULL WHERE slug = ?", snap.shipment_slug)
      // Paket Massal totals and its one batch payment are shown from the row: they follow the INV.
      sql.exec(
        `UPDATE bulk_import_rows SET service_code = ?, publish_shipping_idr = ?, cod_fee_idr = ?, counter_due_idr = ?, cod_collection_total_idr = ?, sender_cod_payable_idr = ?, estimated_margin_idr = ?,
           dispatch_error = CASE WHEN dispatch_attempted_at IS NULL THEN NULL ELSE 'Ongkir sudah dihitung ulang. Terbitkan resinya dari halaman INV ini.' END
         WHERE shipment_slug = ?`,
        snap.service_code, snap.publish_shipping_idr, snap.cod_fee_idr, snap.counter_due_idr, snap.cod_collection_total_idr, snap.sender_cod_payable_idr, snap.estimated_margin_idr, snap.shipment_slug,
      )
      host.audit(tenantId, Date.now(), "user", requote.actorId, "shipment.requote", { slug: snap.shipment_slug, service: snap.service_code, due: snap.counter_due_idr, paid, ...(requote.absorbedIdr ? { absorbed: requote.absorbedIdr } : {}) })
    }
    return { ok: true, value: id }
  })
}

/**
 * Detail of one INV for the checkout screen (the API projects it per role). `advice: false` on the way to issuing:
 * the balance advice may wait 3 s for Mengantar, and nobody reads it there.
 */
export async function shipmentDetail(host: VaultHost, tenantId: string, slug: string, actorId: string, advice: boolean): Promise<VaultResult<ShipmentDetail | null>> {
  const sql = host.storage.sql
  // A create or cancel cut off long ago opens as the unknown outcome, whose page offers the way out.
  await host.adoptInterrupted(Date.now())
  let draft: ShipmentRow | null = null
  host.storage.transactionSync(() => {
    const r = ensureDraft(sql, tenantId, slug, actorId, Date.now())
    draft = r.ok ? r.value : null
  })
  if (!draft) return { ok: true, value: null }
  // Before the reads below: it may wait for Mengantar, and the INV shown must be the current one.
  const preflight = advice ? await host.preflight(tenantId, slug) : { ...NO_ADVICE }
  const s0 = readShipment(sql, slug) as unknown as Record<string, SqlStorageValue>
  const q = latestQuote(sql, slug)
  // ADR-0005 §2: once a masked INV is issued, the true sender is shown only through the audited
  // `reveal-sender` (reason required); the detail carries the printed identity instead.
  const hidden = !["draft", "failed"].includes(String(s0.dispatch_state)) && s0.mask_preset !== null && s0.mask_preset !== "standar_gerai"
  // The contact id goes too: it opens the same name and phone in the contact book.
  const s = hidden ? { ...s0, true_sender_json: null, sender_contact_id: null } : s0
  // Being issued from the first step on, not only from the journal: the lookups before it can take a minute, and an INV
  // that still reads `draft` then would let the counter make a second one after a lost answer.
  const issuing = host.dispatching.has(slug) && ["draft", "failed"].includes(String(s0.dispatch_state))
  return {
    ok: true,
    value: {
      shipment: issuing ? { ...s, dispatch_state: "issuing_in_flight" } : s,
      quote: q as unknown as Record<string, SqlStorageValue> | null,
      // lazy: the smallest promo this INV was ever quoted with, as only a borne difference raises it and no screen edits
      // a promo; an editable promo needs its own column for the borne part.
      ownPromoIdr: sql.exec<{ v: number | null }>("SELECT MIN(promo_discount_idr) AS v FROM quote_snapshots WHERE shipment_slug = ?", slug).one().v ?? 0,
      sender: hidden ? null : s.sender_contact_id ? senderOfShipment(sql, String(s.sender_contact_id), s.true_sender_json as string | null) : null,
      recipient: s.recipient_contact_id ? recipientOfShipment(sql, String(s.recipient_contact_id), s.true_recipient_json as string | null) : null,
      receipts: receiptsFor(sql, slug),
      return_intake: returnRecord(sql, slug),
      preflight,
      ...causeFields(sql, slug),
      ...courierCancel(sql, slug),
      return_elsewhere: returnElsewhere(s0),
      return_finished: returnFinished(sql, { slug, status: String(s0.status), courier_code: String(s0.courier_code) }),
      pickup: bookedPickup(sql, slug),
      cancel_only: cancelOnly(s0),
      release_opens_at: releaseOpensAt(sql, slug),
      cashier_may_pay_cod: sql.exec<{ v: number }>("SELECT cashier_may_pay_sender_cod AS v FROM tenant_settings LIMIT 1").toArray()[0]?.v === 1,
      events: shownEvents(sql, slug, 50),
    },
  }
}

/** `userId`: the member at the counter, stored as the INV's creator (`apiActor` names an API key and is also audited). */
export async function setShipmentParties(host: VaultHost, tenantId: string, slug: string, p: { senderId?: unknown; recipientId?: unknown; content?: unknown; prohibitedAck?: unknown; maskPreset?: unknown; quantity?: unknown; deliveryInstruction?: unknown }, apiActor?: string, userId?: string): Promise<{ ok: true } | { ok: false; refused?: VaultRefusal; error?: DispatchError }> {
  let e: DispatchError | null = null
  host.storage.transactionSync(() => {
    const isNew = !readShipment(host.storage.sql, slug)
    const d = ensureDraft(host.storage.sql, tenantId, slug, apiActor ?? userId ?? "system", Date.now())
    // Spec 08 §5: a draft created by an API key or MCP client names that key, also when its parties are refused below.
    if (d.ok && isNew && apiActor) host.audit(tenantId, Date.now(), "user", apiActor, "shipment.draft_create", { slug })
    e = d.ok ? setParties(host.storage.sql, slug, p, Date.now(), !apiActor) : d.error
  })
  return e ? { ok: false, error: e } : { ok: true }
}
