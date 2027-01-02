// Test-only actions; each one answers 404 where it is closed (spec 07 §2.3).
import { AppError, fail, ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { resolvePartnerClient } from "../../mengantar/factory"
import { vaultFor } from "../../do/gerai-vault/stub"
import { sandboxEnv } from "../../lib/sandbox"
import { type Route, now, body, vaultErr } from "./context"

export function mountDev(r: Route): void {
  // Local development only: give the signed-in user an active synthetic tenant so flows that need a gerai can be
  // exercised before the outlet application exists (TASK-203). Refused unless GX_ENV is "local".
  r("POST", "/dev/seed-tenant", "app_session", "none", async (c) => {
    if (c.env.GX_ENV !== "local") return fail(404, "NOT_FOUND", "Alamat tidak ditemukan.")
    const b = await body(c)
    const slug = typeof b.slug === "string" && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(b.slug) ? b.slug : `dev${Date.now().toString(36)}`
    const id = crypto.randomUUID()
    const t = now()
    const s = c.get("session")
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO tenants (id, slug, name, status, owner_user_id, created_at, updated_at, approved_at) VALUES (?1, ?2, ?3, 'active', ?4, ?5, ?5, ?5)").bind(id, slug, typeof b.name === "string" ? b.name.slice(0, 80) : "Gerai Contoh", s.user.id, t),
      c.env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'gerai_admin', 'active', ?)").bind(id, s.user.id, t),
      c.env.DB.prepare("INSERT INTO tenant_hostnames (hostname, tenant_id, kind, state, created_at, activated_at) VALUES (?1, ?2, 'platform_subdomain', 'active', ?3, ?3)").bind(`${slug}.geraimitra.localhost`, id, t),
      c.env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE token_hash = ?").bind(id, s.row.token_hash),
    ])
    const { vaultFor } = await import("../../do/gerai-vault/stub")
    const vault = vaultFor(c.env, id)
    await vault.migrate(id)
    if (b.masking === true) await c.env.DB.prepare("UPDATE tenants SET masking_enabled = 1, masking_daily_quota = 20 WHERE id = ?").bind(id).run()
    if (b.pro === true) await c.env.DB.prepare("UPDATE tenants SET custom_domain_enabled = 1 WHERE id = ?").bind(id).run()
    if (b.api === true) await c.env.DB.prepare("UPDATE tenants SET api_enabled = 1 WHERE id = ?").bind(id).run()
    if (b.connect === true) {
      // The control plane's own record of the account, which the public map reads.
      if (b.onboarded === true) await c.env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, external_user_id, updated_at) VALUES (?1, 'sandbox', 'connected', ?1, ?2) ON CONFLICT DO NOTHING").bind(id, t).run()
      // Local only: a connected seller on the offline Mengantar mock, a pickup outlet and 20 % rules.
      const reg = await (await resolvePartnerClient(c.env)).register({ name: slug, email: `${slug}@seller.localhost`, phone: "081200000000", externalUserId: id })
      if (reg.kind === "ok" && reg.data.apiKey) await vault.recordOnboarding(id, { environment: "sandbox", state: "connected", sellerId: reg.data.sellerId, externalUserId: id, apiKey: reg.data.apiKey })
      await vault.upsertDefaultOutlet(id, { name: typeof b.name === "string" ? b.name.slice(0, 80) : "Gerai Contoh", picName: "Pemilik Contoh", picPhone: "081200000000", street: "Jl. Dago No. 1", areaId: "5fc62f5df8f44b34aa4c0d8c", areaLabel: "Dago, Coblong, Kota Bandung" })
      await c.env.DB.prepare(
        `INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, requested_at, updated_at)
         SELECT ?1, service_code, courier_code, service_class, 2000, ?2, ?2, ?2 FROM courier_service_catalog WHERE is_active = 1 ON CONFLICT DO NOTHING`,
      ).bind(id, t).run()
    }
    return ok({ tenantId: id, slug }, 201)
  })
  // Local only (mock Mengantar): the owner made a password and sent the verification at Mengantar (DEC-383).
  r("POST", "/dev/mock-verification", "app_owner", "none", async (c) => {
    if (c.env.GX_ENV !== "local" || c.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return fail(404, "NOT_FOUND", "Alamat tidak ditemukan.")
    const { mockSellerVerification } = await import("../../mengantar/mock")
    mockSellerVerification.set(c.get("membership")!.tenantId, { kycStatus: "pending", emailVerified: true, phoneVerified: true })
    return ok({ kycStatus: "pending" })
  })
  // Local only (mock Mengantar): synthesize `/invoices` rows for this gerai's issued INVs — a top-up, one Non-COD
  // batch payment or COD payout per INV, and one unknown type — so `/keuangan` can be rendered and e2e-tested.
  r("POST", "/dev/mock-invoices", "app_owner", "none", async (c) => {
    if (c.env.GX_ENV !== "local" || c.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return fail(404, "NOT_FOUND", "Alamat tidak ditemukan.")
    const m = c.get("membership")!
    const list = await vaultFor(c.env, m.tenantId).shipmentList(m.tenantId, { tab: "semua", q: "", fromMs: 0, toMs: Date.now() + 1, courier: null, printed: "semua", cursor: null, limit: 50 })
    if (!list.ok) return vaultErr(list)
    const { mockInvoices, mockSeller } = await import("../../mengantar/mock")
    const b = await body(c)
    // `{ sellerBalance }` sets the mock seller balance (0 → the next Non-COD issue is held); no rows are added.
    if (typeof b.sellerBalance === "number") {
      mockSeller.balanceIdr = b.sellerBalance
      return ok({ sellerBalance: mockSeller.balanceIdr })
    }
    // `{ topUp }` adds one cleared top-up row whose running balance continues from this gerai's newest row.
    const key = await vaultFor(c.env, m.tenantId).devMockSellerKey(m.tenantId)
    const seller = key.ok ? key.value : null
    if (!seller) return fail(409, "NOT_CONNECTED", "Gerai belum terhubung ke Mengantar.")
    if (typeof b.topUp === "number") {
      const mine = mockInvoices.filter((i) => i._seller === seller)
      const last = mine.reduce((a, i) => (String(i.createdAt) > String(a?.createdAt ?? "") ? i : a), undefined as Record<string, unknown> | undefined)
      const bal = Number(last?.balanceAmount ?? 0) + b.topUp
      mockInvoices.push({ _id: `dev-top-${crypto.randomUUID().slice(0, 8)}`, type: "typeAddBalance", status: "statusCleared", amount: b.topUp, balanceAmount: bal, createdAt: new Date().toISOString(), description: "Top up saldo", _seller: seller })
      mockSeller.balanceIdr = bal
      return ok({ balance: bal }, 201)
    }
    let balance = 500_000
    // All within the last minute: money from before the first order opens no Selisih, and the unknown type must open one.
    let t = Date.now() - 60_000
    const at = () => new Date((t += 1_000)).toISOString()
    const tag = m.tenantId.slice(0, 6)
    const push = (row: Record<string, unknown>) => mockInvoices.push({ ...row, _seller: seller })
    push({ _id: `dev-${tag}-top`, inv_number: "INV-MGT-DEV-1", type: "typeAddBalance", status: "statusCleared", amount: 500_000, balanceAmount: balance, createdAt: at(), description: "Top up saldo" })
    for (const row of list.value.items.filter((x) => x.awb_number)) {
      if (row.cod_fee_mode === "none") {
        balance -= 10_000
        push({ _id: `dev-${tag}-${row.slug}`, inv_number: `INV-MGT-${row.slug.toUpperCase()}`, type: "typePayment", status: "statusCleared", amount: -10_000, balanceAmount: balance, createdAt: at(), description: "Payment for Non-COD batch", subItems: [{ cnote_no: row.awb_number, amount: -10_000 }] })
      } else {
        const credit = (row.cod_collection_total_idr ?? 0) - 10_000
        balance += credit
        push({ _id: `dev-${tag}-${row.slug}`, inv_number: `INV-MGT-${row.slug.toUpperCase()}`, type: "typeReconciliation", status: "statusCleared", amount: credit, balanceAmount: balance, createdAt: at(), subItems: [{ cnote_no: row.awb_number, amount: credit }] })
      }
    }
    balance -= 1_000
    push({ _id: `dev-${tag}-x`, inv_number: "INV-MGT-DEV-X", type: "typeMismatchP", status: "statusCleared", amount: -1_000, balanceAmount: balance, createdAt: at(), description: "Selisih" })
    return ok({ rows: mockInvoices.filter((i) => i._seller === seller).length }, 201)
  })

  // Local only (mock Mengantar): a provider status update for one INV, standing in for a webhook.
  r("POST", "/dev/provider-status", "app_member", "none", async (c) => {
    if (c.env.GX_ENV !== "local" || c.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return fail(404, "NOT_FOUND", "Alamat tidak ditemukan.")
    const m = c.get("membership")!
    const b = await body(c)
    const r = await vaultFor(c.env, m.tenantId).devProviderStatus(m.tenantId, String(b.slug ?? ""), String(b.category ?? ""))
    if (!r.ok) return vaultErr(r)
    return ok({ status: r.value })
  })

  // Sandbox/local only (DEC-238): Mengantar `POST /order/simulation` moves one of this gerai's issued orders to
  // ON DELIVERY / DELIVERED / RTS (production answers 404, so the route is closed there). Owner only.
  r("POST", "/dev/simulate-status", "app_owner", "role", async (c) => {
    if (!sandboxEnv(c.env)) return fail(404, "NOT_FOUND", "Alamat tidak ditemukan.")
    const m = c.get("membership")!
    const b = await body(c)
    const status = String(b.status ?? "")
    if (!["ON DELIVERY", "DELIVERED", "RTS"].includes(status)) throw new AppError(422, "INVALID_STATUS", "Pilih status ON DELIVERY, DELIVERED atau RTS.")
    const r = await vaultFor(c.env, m.tenantId).simulateProviderStatus(m.tenantId, String(b.slug ?? "").toLowerCase(), status as "ON DELIVERY" | "DELIVERED" | "RTS", c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })

  // Non-production with the mock Mengantar only (e2e, TASK-745): Mengantar answers a mock ticket of this gerai; the
  // object resets its 5-minute ticket gate and walks once, so the mirror and `badges.tiket` show `Replied` at once.
  r("POST", "/dev/ticket-reply", "app_member", "role", async (c) => {
    if (!sandboxEnv(c.env) || c.env.MENGANTAR_PUBLIC_ORIGIN !== "mock") return fail(404, "NOT_FOUND", "Alamat tidak ditemukan.")
    const m = c.get("membership")!
    const b = await body(c)
    const msg = typeof b.message === "string" && b.message.trim() ? b.message.trim().slice(0, 2000) : "Sudah kami teruskan ke kurir, mohon ditunggu."
    const r = await vaultFor(c.env, m.tenantId).devTicketAnswer(m.tenantId, String(b.ticketId ?? "").slice(0, 64), b.from === "EXPEDITION" ? "EXPEDITION" : "MENGANTAR", msg)
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, { ticket: r.value }))
  })
}
