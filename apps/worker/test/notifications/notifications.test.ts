// TASK-301 notification read state is per user; owner-only items never reach a cashier.
import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { insertShipment } from "../../src/do/gerai-vault/status"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { runInDurableObject } from "cloudflare:test"
import { mockFaults, mockOrders, mockSeller, resetMock } from "../../src/mengantar/mock"
import { raiseWaiting, RESOLVED_MIN_WAIT_MS, settleWaiting } from "../../src/notifications"
import { ownerOnlyKeysIn } from "../../src/dto/projection"
import { checkoutGerai, post, readyInv } from "../dispatch/helpers"
import { appUser } from "../onboarding/helpers"
import { appGet, appPost, configureWebhook, deliver, seedConnected } from "../webhooks/helpers"

type List = { data: { items: Array<{ id: string; title: string; readAt: number | null; link: string | null }>; unread: number } }
const list = async (cookie: string) => ((await (await appGet("/notifications", cookie)).json()) as List).data

describe("notifications", () => {
  it("read state per user, owner-only audience, safe links, mark all", async () => {
    const o = await seedConnected("notifsatu")
    const k = await appUser("kasir.notif@contoh.test")
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(o.tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(o.tenantId, k.id),
    ])
    const v = vaultFor(env, o.tenantId)
    const a = await v.addNotification(o.tenantId, { kind: "return_waiting", audience: "all", title: "3 paket siap dijemput J&T", link: "/kiriman?tab=pickup" })
    await v.addNotification(o.tenantId, { kind: "system", audience: "owner", title: "Diskon JNE belum sesuai", link: "https://evil.example/x" })
    const ownerList = await list(o.cookie)
    expect(ownerList.items).toHaveLength(2)
    expect(ownerList.items.find((x) => x.title.startsWith("Diskon"))!.link).toBeNull() // external link dropped
    const kasirList = await list(k.cookie)
    expect(kasirList.items.map((x) => x.title)).toEqual(["3 paket siap dijemput J&T"])
    // Owner reads one item; the cashier's state is unchanged.
    expect((await appPost("/notifications/read", o.cookie, { ids: [a.ok ? a.value : ""] })).status).toBe(200)
    expect((await list(o.cookie)).unread).toBe(1)
    expect((await list(k.cookie)).unread).toBe(1)
    // A cashier cannot mark owner-only items (they are not visible to them).
    const ownerOnly = ownerList.items.find((x) => x.title.startsWith("Diskon"))!.id
    await appPost("/notifications/read", k.cookie, { ids: [ownerOnly] })
    expect((await list(o.cookie)).items.find((x) => x.id === ownerOnly)!.readAt).toBeNull()
    await appPost("/notifications/read", k.cookie, { all: true })
    expect((await list(k.cookie)).unread).toBe(0)
    expect((await list(o.cookie)).unread).toBe(1)
    // Workspace badge mirrors the unread count.
    expect(((await (await appGet("/workspace", o.cookie)).json()) as { data: { badges: { notifications: number } } }).data.badges.notifications).toBe(1)
  })

  it("another gerai never sees these notifications", async () => {
    const a = await seedConnected("notifdua")
    const b = await seedConnected("notiftiga")
    await vaultFor(env, a.tenantId).addNotification(a.tenantId, { kind: "system", audience: "all", title: "Hanya untuk gerai A" })
    expect((await list(b.cookie)).items.map((x) => x.title)).not.toContain("Hanya untuk gerai A")
  })

  const kasirOf = async (tenantId: string, email: string) => {
    const k = await appUser(email)
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at) VALUES (?, ?, 'cashier', 'active', ?)").bind(tenantId, k.id, Date.now()),
      env.DB.prepare("UPDATE sessions SET active_tenant_id = ? WHERE user_id = ?").bind(tenantId, k.id),
    ])
    return k.cookie
  }
  const kinds = async (cookie: string) => (await list(cookie)).items.map((x) => (x as unknown as { kind: string }).kind)

  it("held for balance: one owner item for several orders, unread again on a new one, gone when none waits; never for Kasir", async () => {
    resetMock()
    const t = await checkoutGerai("notifsaldo")
    const kasir = await kasirOf(t.tenantId, "kasir.saldo@contoh.test")
    const slugs = [await readyInv(t), await readyInv(t), await readyInv(t)]
    mockSeller.balanceIdr = 0
    await post(`/shipments/${slugs[0]}/dispatch`, t.cookie, {})
    await post(`/shipments/${slugs[1]}/dispatch`, t.cookie, {})
    expect(await list(t.cookie)).toMatchObject({ unread: 1, items: [{ kind: "provider_unpaid_hold", link: "/kiriman?tab=menunggu-saldo", readAt: null }] })
    expect(await list(kasir)).toEqual({ items: [], unread: 0 })
    await appPost("/notifications/read", t.cookie, { all: true })
    expect((await list(t.cookie)).unread).toBe(0)
    await post(`/shipments/${slugs[2]}/dispatch`, t.cookie, {})
    expect(await kinds(t.cookie)).toEqual(["provider_unpaid_hold"])
    expect((await list(t.cookie)).unread).toBe(1)
    mockSeller.balanceIdr = 1_000_000
    for (const s of slugs.slice(0, 2)) expect((await post(`/shipments/${s}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(await kinds(t.cookie)).toEqual(["provider_unpaid_hold"])
    expect((await post(`/shipments/${slugs[2]}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    expect(await kinds(t.cookie)).toEqual([])
  })

  it("held for balance: a cancel with an unknown outcome leaves no item, a refused one brings it back", async () => {
    resetMock()
    const t = await checkoutGerai("notifbatal")
    const slug = await readyInv(t)
    mockSeller.balanceIdr = 0
    await post(`/shipments/${slug}/dispatch`, t.cookie, {})
    expect(await kinds(t.cookie)).toEqual(["provider_unpaid_hold"])
    mockFaults.deleteOrder = "refused"
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "Pengirim batal" })).status).toBe(409)
    expect(await kinds(t.cookie)).toEqual(["provider_unpaid_hold"])
    mockFaults.deleteOrder = "timeout_before_delete"
    mockFaults.readBack = "timeout"
    expect((await post(`/shipments/${slug}/cancel`, t.cookie, { reason: "Pengirim batal" })).status).toBe(503)
    expect(await kinds(t.cookie)).toEqual([]) // `Menunggu Saldo` is empty too
  })

  it("unknown issue result: shown to Kasir without PII or money, gone once resolved; a result resolved at once leaves nothing", async () => {
    resetMock()
    const t = await checkoutGerai("notifpasti")
    const kasir = await kasirOf(t.tenantId, "kasir.pasti@contoh.test")
    const quick = await readyInv(t)
    mockFaults.order = "timeout_after_create"
    expect((await post(`/shipments/${quick}/dispatch`, t.cookie, {})).status).toBe(200)
    expect(await kinds(kasir)).toEqual([])
    const slug = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await post(`/shipments/${slug}/dispatch`, t.cookie, {})).status).toBe(503)
    const seen = await list(kasir)
    expect(seen).toMatchObject({ unread: 1, items: [{ kind: "reconciliation_needed" }] })
    expect(ownerOnlyKeysIn(seen)).toEqual([])
    // Without the timestamps: an epoch can contain "08" and a digit.
    expect(JSON.stringify(seen, (_k, v: unknown) => (typeof v === "number" ? undefined : v))).not.toMatch(new RegExp(`${slug}|Rina|Siti|08\\d|Rp`, "i"))
    mockFaults.order = undefined
    mockFaults.readBack = undefined
    expect((await post(`/shipments/${slug}/reconcile`, t.cookie, {})).status).toBe(200)
    expect(await kinds(kasir)).toEqual([])
  })

  /** As if the open items had waited long enough to be seen. */
  const waited = (t: { vault: ReturnType<typeof vaultFor> }) =>
    runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE notifications SET created_at = created_at - ? WHERE id LIKE 'waiting:%'", RESOLVED_MIN_WAIT_MS))
  const ids = async (cookie: string) => (await list(cookie)).items.map((x) => x.id)

  it("the end of a wait leaves one quiet item for the same audience, also after a cancel, until the kind waits again", async () => {
    resetMock()
    const t = await checkoutGerai("notifberes")
    const kasir = await kasirOf(t.tenantId, "kasir.beres@contoh.test")
    mockSeller.balanceIdr = 0
    const paid = await readyInv(t)
    await post(`/shipments/${paid}/dispatch`, t.cookie, {})
    await waited(t)
    mockSeller.balanceIdr = 1_000_000
    expect((await post(`/shipments/${paid}/pay-unpaid`, t.cookie, {})).status).toBe(200)
    const done = await list(t.cookie)
    expect(done).toMatchObject({ unread: 0, items: [{ id: "resolved:provider_unpaid_hold", kind: "system", title: "Tidak ada lagi kiriman yang menunggu saldo", link: "/kiriman?tab=menunggu-saldo", readAt: expect.any(Number) as number }] })
    expect(JSON.stringify(done, (_k, v: unknown) => (typeof v === "number" ? undefined : v))).not.toMatch(new RegExp(`${paid}|Rina|Siti|08\\d|Rp`, "i"))
    expect(await list(kasir)).toEqual({ items: [], unread: 0 })
    // Waiting again replaces it; the next end, here a cancel, leaves one item and not two.
    mockSeller.balanceIdr = 0
    const cancelled = await readyInv(t)
    await post(`/shipments/${cancelled}/dispatch`, t.cookie, {})
    expect(await ids(t.cookie)).toEqual(["waiting:provider_unpaid_hold"])
    expect((await list(t.cookie)).unread).toBe(1)
    await waited(t)
    expect((await post(`/shipments/${cancelled}/cancel`, t.cookie, { reason: "Pengirim batal" })).status).toBe(200)
    expect(await ids(t.cookie)).toEqual(["resolved:provider_unpaid_hold"])
    // An unknown result is counter work, so Kasir reads that it is settled.
    mockSeller.balanceIdr = 1_000_000
    const unsure = await readyInv(t)
    mockFaults.order = "timeout_before_create"
    mockFaults.readBack = "timeout"
    expect((await post(`/shipments/${unsure}/dispatch`, t.cookie, {})).status).toBe(503)
    await waited(t)
    mockFaults.order = undefined
    mockFaults.readBack = undefined
    expect((await post(`/shipments/${unsure}/reconcile`, t.cookie, {})).status).toBe(200)
    expect(await ids(kasir)).toEqual(["resolved:reconciliation_needed"])
    expect((await list(kasir)).unread).toBe(0)
    // News, not open work: the 90-day clean-up drops it.
    await t.vault.addNotification(t.tenantId, { kind: "system", audience: "all", title: "Baru" }, Date.now() + 91 * 24 * 3600_000)
    expect((await list(t.cookie)).items.map((x) => x.title)).toEqual(["Baru"])
  })

  it("only a fault leaves that item: webhook yes, returns and claims no", async () => {
    const t = await seedConnected("notifjenis")
    await runInDurableObject(t.vault, (_i, st) => {
      for (const kind of ["webhook_inactive", "return_waiting", "claim_waiting"] as const) {
        raiseWaiting(st.storage.sql, t.tenantId, kind, 1)
        settleWaiting(st.storage.sql, kind)
      }
    })
    expect(await ids(t.cookie)).toEqual(["resolved:webhook_inactive"])
  })

  it("return taken in at the desk waits until the last handback", async () => {
    resetMock()
    const t = await checkoutGerai("notifretur")
    const slug = await readyInv(t)
    const awb = ((await (await post(`/shipments/${slug}/dispatch`, t.cookie, {})).json()) as { data: { awb: string } }).data.awb
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE shipments SET custody_stage = 'handed_to_courier' WHERE slug = ?", slug))
    expect((await post("/returns/intake", t.cookie, { code: awb, condition: "baik" })).status).toBe(200)
    expect(await kinds(t.cookie)).toEqual(["return_waiting"])
    const code = ((await (await post(`/returns/${slug}/code`, t.cookie, {})).json()) as { data: { code: string } }).data.code
    expect((await post(`/returns/${slug}/handback`, t.cookie, { code })).status).toBe(200)
    expect(await kinds(t.cookie)).toEqual([])
  })

  it("a missed update on the partner webhook marks the state but asks nothing of the owner", async () => {
    resetMock()
    const t = await seedConnected("notifpartner")
    const since = Date.parse("2026-10-31T02:00:00Z")
    await runInDurableObject(t.vault, (_i, st) => {
      insertShipment(st.storage.sql, { tenantId: t.tenantId, slug: "k2k2k2k", courierCode: "JNE", orderCode: "ORD-k2k2k2k", awb: "JNEJEDA3", status: "ready_for_pickup" }, Date.now())
      st.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'active', webhook_last_event_at = ?", since)
    })
    mockOrders.set("JNEJEDA3", { cnote_no: "JNEJEDA3", ORDER_ID: "ORD-k2k2k2k", status: "DELIVERED", history: [{ date: "01-11-2026 09:00", desc: "DELIVERED TO [CONTOH | BANDUNG]", code: "D02" }] })
    await t.vault.pollStatus(t.tenantId)
    expect(await t.vault.webhookStatus(t.tenantId)).toMatchObject({ value: { webhookState: "paused", partnerWebhook: true } })
    expect(await kinds(t.cookie)).toEqual([])
  })

  it("paused webhook: an owner item until the next accepted delivery", async () => {
    resetMock()
    const t = await seedConnected("notifjeda")
    const kasir = await kasirOf(t.tenantId, "kasir.jeda@contoh.test")
    // An own API key: the gerai's own webhook is the channel, so its owner is the one to fix it.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE mengantar_connections SET onboarding_state = 'byok_connected', seller_id = NULL"))
    const { url } = await configureWebhook(t.cookie)
    await deliver(url, { cnote_no: "OTHER", status_category: "ON DELIVERY" })
    await runInDurableObject(t.vault, (_i, st) => insertShipment(st.storage.sql, { tenantId: t.tenantId, slug: "j2j2j2j", courierCode: "JNE", orderCode: "ORD-j2j2j2j", awb: "JNEJEDA2", status: "ready_for_pickup" }, Date.now()))
    mockOrders.set("JNEJEDA2", { cnote_no: "JNEJEDA2", ORDER_ID: "ORD-j2j2j2j", status: "DELIVERED", history: [{ date: "01-11-2026 09:00", desc: "DELIVERED TO [CONTOH | BANDUNG]", code: "D02" }] })
    // The webhook was already delivering when this change happened, so the missed delivery counts as a pause.
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("UPDATE webhook_inbox SET received_at = ?", Date.parse("2026-10-31T02:00:00Z")))
    await t.vault.pollStatus(t.tenantId)
    expect(await kinds(t.cookie)).toEqual(["webhook_inactive"])
    expect(await kinds(kasir)).toEqual([])
    // Still open after 90 days: the clean-up that runs with every new notification drops old news, not open work.
    await t.vault.addNotification(t.tenantId, { kind: "system", audience: "all", title: "Lama" }, Date.now() - 1000)
    await t.vault.addNotification(t.tenantId, { kind: "system", audience: "all", title: "Baru" }, Date.now() + 91 * 24 * 3600_000)
    expect((await list(t.cookie)).items.map((x) => (x as unknown as { title: string }).title).sort()).toEqual(["Baru", "Webhook Mengantar dijeda"])
    await runInDurableObject(t.vault, (_i, st) => void st.storage.sql.exec("DELETE FROM notifications WHERE title = 'Baru'"))
    await deliver(url, { cnote_no: "OTHER2", status_category: "ON DELIVERY" })
    expect(await kinds(t.cookie)).toEqual([])
    // Saving the secret again is the owner's repair: the item goes without waiting for a delivery.
    await runInDurableObject(t.vault, (_i, st) => {
      st.storage.sql.exec("UPDATE mengantar_connections SET webhook_state = 'paused'")
      raiseWaiting(st.storage.sql, t.tenantId, "webhook_inactive", Date.now())
    })
    expect(await kinds(t.cookie)).toEqual(["webhook_inactive"])
    await t.vault.saveWebhookSecret(t.tenantId, "rahasia-contoh-baru", "pemilik")
    expect(await kinds(t.cookie)).toEqual([])
  })
})
