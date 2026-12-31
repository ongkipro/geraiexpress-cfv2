// Fixtures for checkout/dispatch tests: a connected gerai with an outlet, 20 % rules, a verified sender, a recipient
// in the destination area, and a frozen quote for one INV.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { expect } from "vitest"
import { resolvePartnerClient } from "../../src/mengantar/factory"
import { APP, appPost, seedConnected } from "../webhooks/helpers"

export const ORIGIN = "5fc62f5df8f44b34aa4c0d8c"
export const DEST = "5fc64714f8f44b34aa4cdd60"

export async function checkoutGerai(slug: string) {
  const t = await seedConnected(slug)
  // A real (mock) seller so POST /order works with this gerai's key.
  const reg = await (await resolvePartnerClient(env)).register({ name: slug, email: `${slug}@seller.test`, phone: "081200000000", externalUserId: t.tenantId })
  if (reg.kind !== "ok" || !reg.data.apiKey) throw new Error("mock register failed")
  await t.vault.recordOnboarding(t.tenantId, { environment: "sandbox", state: "connected", sellerId: reg.data.sellerId, externalUserId: t.tenantId, apiKey: reg.data.apiKey })
  await t.vault.upsertDefaultOutlet(t.tenantId, { name: slug, areaId: ORIGIN, picPhone: "081200000000", street: "Jl. Dago No. 1" })
  await env.DB.prepare(
    `INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, requested_at, updated_at)
     SELECT ?1, service_code, courier_code, service_class, 2000, 1, 1, 1 FROM courier_service_catalog WHERE is_active = 1`,
  ).bind(t.tenantId).run()
  const sender = ((await (await appPost("/contacts/senders", t.cookie, { name: "Ibu Siti", phone: "081234567890" })).json()) as { data: { item: { id: string } } }).data.item.id
  await appPost(`/contacts/senders/${sender}/verify-wa`, t.cookie, {})
  const recipient = ((await (await appPost("/contacts/recipients", t.cookie, { name: "Rina Kartika", phone: "085712348821", street: "Jl. Tebet Barat No. 14", areaId: DEST, areaLabel: "Tebet Barat" })).json()) as { data: { item: { id: string } } }).data.item.id
  return { ...t, sender, recipient }
}

/** `Kirim dari Rumah` is off until the owner switches it on (DEC-389). */
export const openBooking = async (t: { cookie: string }) => expect((await appPost("/settings/situs", t.cookie, { booking: true })).status).toBe(200)

/** Freezes a quote and fills parties; returns the INV slug ready to dispatch. */
export async function readyInv(t: Awaited<ReturnType<typeof checkoutGerai>>, quote: Record<string, unknown> = {}) {
  const f = await appPost("/quotes/freeze", t.cookie, { destinationAreaId: DEST, weightGram: 1000, mode: "none", serviceCode: "JT", packingIdr: 3000, ...quote })
  expect(f.status).toBe(201)
  const slug = ((await f.json()) as { data: { slug: string } }).data.slug
  const p = await appPost(`/shipments/${slug}/parties`, t.cookie, { senderId: t.sender, recipientId: t.recipient, content: "Pakaian", prohibitedAck: true })
  expect(p.status).toBe(200)
  return slug
}

export const post = (path: string, cookie: string, b: unknown, key?: string) =>
  exports.default.fetch(`${APP}/api/app${path}`, { method: "POST", headers: { "content-type": "application/json", origin: APP, cookie, ...(key ? { "idempotency-key": key } : {}) }, body: JSON.stringify(b) })

/** What a finance sync stores once Mengantar's `/invoices` settles the COD of an INV. */
export const settleCod = (vault: Awaited<ReturnType<typeof seedConnected>>["vault"], slug: string, amountIdr: number) =>
  runInDurableObject(vault, (_i, s) => void s.storage.sql.exec("UPDATE shipments SET reconciled_provider_cod_credit_idr = ? WHERE slug = ?", amountIdr, slug))

/**
 * Puts `hook` between one gerai's vault and the Public API mock, for an answer the mock cannot give (a documented
 * refusal of one request). `forward` asks the mock, optionally with another URL. Returns the undo; call it in `afterEach`.
 */
export async function tapPublicApi(vault: Awaited<ReturnType<typeof seedConnected>>["vault"], hook: (url: URL, init: RequestInit | undefined, forward: (url?: URL) => Promise<Response>) => Response | Promise<Response>) {
  const WIRE = "https://wire.mengantar.test"
  const realFetch = globalThis.fetch
  const { mockFetch } = await import("../../src/mengantar/mock")
  await runInDurableObject(vault, (i) => void ((i as unknown as { env: Env }).env = { ...env, MENGANTAR_PUBLIC_ORIGIN: WIRE } as unknown as Env))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    // A `Request` carries its own method, headers and body: they are passed on as the `init` the hook and the mock read.
    const req = input instanceof Request ? input : null
    const url = new URL(req ? req.url : String(input))
    if (url.origin !== WIRE) return realFetch(input, init)
    const sent: RequestInit | undefined = req ? { method: req.method, headers: req.headers, body: req.body ? await req.clone().text() : undefined, ...init } : init
    return hook(url, sent, (other) => mockFetch(`https://mock.mengantar.local${(other ?? url).pathname}${(other ?? url).search}`, sent))
  }) as typeof fetch
  return async () => {
    globalThis.fetch = realFetch
    await runInDurableObject(vault, (i) => void ((i as unknown as { env: Env }).env = env))
  }
}
