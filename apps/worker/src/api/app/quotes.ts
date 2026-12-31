// Check shipping prices, freeze one into an INV, price an INV again, open a mini-site booking or an INV.
import { AppError, ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { MoneyRuleError } from "@gx/domain/money"
import { absorbShortfall, cashierCard, chosenCard, frozenFrom, ownerCard, parseQuoteInput, runQuote } from "../../pricing/quote/service"
import { vaultFor } from "../../do/gerai-vault/stub"
import { cancelOnly, refusedOrderOpen } from "../../do/gerai-vault/dispatch"
import { type AppCtx, type Route, now, body, slugParam, vaultErr, voidedByOwner, detail } from "./context"

export function mountQuotes(r: Route): void {
  // Quotes (TASK-303). `POST /quotes` is `Cek Ongkir Cepat`: no slug, no draft, nothing stored except the discount
  // observations. `POST /quotes/freeze` re-runs the quote on the server, allocates the INV slug and freezes the
  // chosen card (create-order sends those values unchanged, TASK-304). Kasir responses carry customer prices only.
  const quoteOrigin = async (c: AppCtx) => {
    const m = c.get("membership")!
    const vault = vaultFor(c.env, m.tenantId)
    const o = await vault.defaultOutlet(m.tenantId)
    if (!o.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    if (o.value?.areaId) return o.value.areaId
    // Gerai approved before the default outlet existed: take the pickup point from the approved application once.
    const a = await c.env.DB.prepare("SELECT outlet_json, contact_whatsapp FROM tenant_applications WHERE tenant_id = ? AND state = 'approved' ORDER BY decided_at DESC LIMIT 1").bind(m.tenantId).first<{ outlet_json: string; contact_whatsapp: string | null }>()
    const out = a ? (JSON.parse(a.outlet_json) as { name?: string; picName?: string; picPhone?: string; areaId?: string; areaLabel?: string; streetAddress?: string; postalCode?: string | null; latitude?: number | null; longitude?: number | null }) : null
    if (!out?.areaId) throw new AppError(409, "NO_PICKUP_AREA", "Titik jemput gerai belum diatur.")
    await vault.upsertDefaultOutlet(m.tenantId, { name: out.name ?? m.tenantName, picName: out.picName, picPhone: out.picPhone, whatsapp: a?.contact_whatsapp ?? null, areaId: out.areaId, areaLabel: out.areaLabel, street: out.streetAddress, postalCode: out.postalCode ?? null, latitude: out.latitude ?? null, longitude: out.longitude ?? null })
    return out.areaId
  }
  r("POST", "/quotes", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const input = parseQuoteInput(await body(c), await quoteOrigin(c))
    const q = await runQuote(c.env, m.tenantId, input, now(), { minipack: true })
    const view = m.role === "gerai_admin" ? q.cards.map(ownerCard) : q.cards.map(cashierCard)
    // Non-COD only (COD is not charged at creation): advisory, so a failed read leaves the quote as it is (spec 09 §3.1).
    const open = input.mode === "none" ? q.cards.filter((x) => x.available) : []
    const cover = open.length ? await vaultFor(c.env, m.tenantId).balanceCovers(m.tenantId, open.map((x) => x.N)).catch(() => null) : null
    const sufficient = new Map(cover?.ok ? open.map((x, i) => [x.serviceCode, cover.value.sufficient[i] ?? null]) : [])
    const balance = cover?.ok ? { synced_balance_idr: cover.value.synced_balance_idr, balance_at: cover.value.balance_at } : null
    return ok(projectFor(m.role, { cards: view.map((x) => ({ ...x, balanceSufficient: sufficient.get(x.serviceCode) ?? null })), balance, medals: q.medals, quotedAt: q.quotedAt, expiresAt: q.expiresAt }))
  })
  r("POST", "/quotes/freeze", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const input = parseQuoteInput(b, await quoteOrigin(c))
    // Outlet-funded promo is the owner's to give (spec 02 §1); no Kasir screen sends it.
    if (input.promoIdr > 0 && m.role !== "gerai_admin") throw new AppError(403, "OWNER_ONLY", "Hanya pemilik gerai yang bisa memberi promo.")
    const q = await runQuote(c.env, m.tenantId, input, now(), { minipack: true })
    const card = chosenCard(q, b.serviceCode)
    const vault = vaultFor(c.env, m.tenantId)
    // A claimed QR pre-booking keeps its own INV (TASK-501): the quote freezes under the same slug.
    const qr = typeof b.slug === "string" && /^[23456789abcdefghjkmnpqrstvwxyz]{7}$/.test(b.slug) ? b.slug : null
    if (qr) {
      const claim = await vault.claimMinisiteDraft(m.tenantId, qr, c.get("session").user.id)
      if (!claim.ok) return vaultErr(claim)
    }
    const slug = qr ? { ok: true as const, value: qr } : await vault.allocateSlug(m.tenantId, "draft")
    if (!slug.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    const frozen = await vault.freezeQuote(m.tenantId, frozenFrom(slug.value, q, card))
    if (!frozen.ok && frozen.refused === "SHIPMENT_LOCKED") throw new AppError(409, "SHIPMENT_LOCKED", "Kiriman ini sudah dibayar, diterbitkan, atau sedang diproses. Buka kiriman untuk melanjutkan.")
    if (!frozen.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    const view = m.role === "gerai_admin" ? ownerCard(card) : cashierCard(card)
    return ok(projectFor(m.role, { slug: slug.value, quoteId: frozen.value, card: view, expiresAt: q.expiresAt }), 201)
  })

  // INV page: re-quote an INV that is not issued yet (quote expired, refused by Mengantar, or another courier wanted).
  // Weight, COD and add-ons come from the frozen quote, the destination from the attached recipient. Without
  // `serviceCode` it lists today's cards; with it, the card is frozen only while its customer amounts are the ones the
  // operator saw. A paid INV keeps its payment, so only an equal counter amount is accepted; for a higher one the owner
  // may send `absorbIdr`, exactly the difference on screen, and the gerai bears it as outlet-funded promo.
  r("POST", "/shipments/:slug/requote", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const slug = slugParam(c)
    const b = await body(c)
    if (b.absorbIdr !== undefined) {
      if (m.role !== "gerai_admin") throw new AppError(403, "OWNER_ONLY", "Hanya pemilik gerai yang bisa menanggung selisih ongkir. Minta pemilik membuka kiriman ini, atau minta pemilik membatalkan pembayaran lama, lalu catat pembayaran baru.")
      if (!Number.isSafeInteger(b.absorbIdr) || Number(b.absorbIdr) <= 0) throw new AppError(422, "INVALID_AMOUNT", "Nominal selisih tidak valid. Hitung ulang ongkir lalu pilih lagi.")
    }
    const actorId = c.get("session").user.id
    const vault = vaultFor(c.env, m.tenantId)
    const d = await vault.shipmentDetail(m.tenantId, slug, actorId, false)
    if (!d.ok) return vaultErr(d)
    if (!d.value?.quote) throw new AppError(404, "SHIPMENT_NOT_FOUND", "Kiriman tidak ditemukan.")
    const { shipment: s, quote: old, recipient } = d.value
    const locked = () => new AppError(409, "SHIPMENT_LOCKED", "Kiriman ini sudah diterbitkan atau sedang diproses, jadi ongkirnya tidak bisa diubah. Muat ulang halaman ini.")
    if (!["draft", "failed"].includes(String(s.dispatch_state))) throw locked()
    if (cancelOnly(s)) {
      const refused = refusedOrderOpen(s.dispatch_error)
      throw new AppError(refused.status, refused.code, refused.message)
    }
    const input = parseQuoteInput(
      {
        destinationAreaId: recipient?.mengantar_area_id ?? old.destination_area_id,
        mode: old.cod_fee_mode,
        weightGram: old.actual_weight_gram,
        lengthCm: old.length_cm,
        widthCm: old.width_cm,
        heightCm: old.height_cm,
        codGoodsIdr: old.cod_goods_amount_idr,
        packingIdr: old.packing_addon_idr,
        serviceFeeIdr: old.counter_service_fee_idr,
        promoIdr: d.value.ownPromoIdr,
        declaredValueIdr: old.declared_value_idr,
        dangerousGoods: old.is_dangerous_goods === 1,
      },
      await quoteOrigin(c),
    )
    // Paket Massal weights are typed estimates: no Lion Minipack there (DEC-273), as when the batch was quoted.
    const q = await runQuote(c.env, m.tenantId, input, now(), { minipack: s.bulk_batch_id === null })
    const paidIdr = s.counter_payment_status === "paid" ? Number(s.counter_due_idr) : null
    if (b.serviceCode === undefined) return ok(projectFor(m.role, { cards: q.cards.map(m.role === "gerai_admin" ? ownerCard : cashierCard), serviceCode: old.service_code, paidIdr, expiresAt: q.expiresAt }))
    const card = chosenCard(q, b.serviceCode)
    const f = card.flow
    const moved = () => new AppError(409, "PRICE_CHANGED", "Ongkir baru saja berubah dan belum dipakai. Hitung ulang lalu pilih lagi.")
    const paymentChanged = () => new AppError(409, "PAYMENT_CHANGED", "Pembayaran INV ini sudah berubah, jadi selisihnya belum ditanggung gerai. Muat ulang halaman ini.")
    if (b.counterDueIdr !== f.counterDueIdr || b.codCollectionTotalIdr !== f.codCollectionTotalIdr || b.senderCodPayableIdr !== f.senderCodPayableIdr) throw moved()
    let chosen = { q, card }
    const absorbedIdr = b.absorbIdr as number | undefined
    if (absorbedIdr !== undefined) {
      if (paidIdr === null) throw paymentChanged()
      try {
        chosen = absorbShortfall(q, card, absorbedIdr)
      } catch (err) {
        if (err instanceof MoneyRuleError) throw new AppError(422, err.code, err.userMessage)
        throw err
      }
      if (chosen.card.flow.counterDueIdr !== paidIdr) throw moved()
    }
    const frozen = await vault.freezeQuote(m.tenantId, frozenFrom(slug, chosen.q, chosen.card), { actorId, absorbedIdr })
    if (!frozen.ok && frozen.refused === "PAYMENT_CHANGED") throw paymentChanged()
    if (!frozen.ok && frozen.refused === "PAID_AMOUNT_DIFFERS") throw new AppError(409, "PAID_AMOUNT_DIFFERS", "Tagihan baru berbeda dengan pembayaran yang sudah tercatat, jadi ongkir belum diganti. Batalkan pembayaran lama dulu, lalu hitung ulang ongkir dan catat pembayaran baru." + voidedByOwner(m.role))
    if (!frozen.ok && frozen.refused === "SHIPMENT_LOCKED") throw locked()
    if (!frozen.ok) throw new AppError(503, "TENANT_NOT_READY", "Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
    return detail(c, slug, false)
  })

  // QR pre-booking from the mini-site (TASK-501): the counter opens it, contacts are created/reused, the INV keeps
  // its slug. Returns what the quote form needs; the counter then freezes with `{ slug }` and checks out normally.
  r("POST", "/minisite-drafts/:slug/claim", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).claimMinisiteDraft(m.tenantId, slugParam(c), c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    const d = r.value.draft
    return ok({ slug: d.slug, senderId: r.value.senderId, recipientId: r.value.recipientId, destination: { id: d.recipient_area_id, label: d.recipient_area_label ?? "" }, weightGram: d.weight_gram, cod: d.cod === 1, codGoodsIdr: d.cod_goods_idr, content: d.content })
  })
  // `Tandai Spam` (TASK-876): the booking goes and its number cannot book online for a while; the counter still serves it.
  r("POST", "/minisite-drafts/:slug/spam", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).markBookingSpam(m.tenantId, slugParam(c), c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    return ok({ blocked: true })
  })
  r("GET", "/shipments/:slug", "app_member", "role", (c) => detail(c, slugParam(c)))
}
