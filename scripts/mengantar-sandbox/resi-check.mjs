// Usage: secrets-env run -- node --experimental-transform-types scripts/mengantar-sandbox/resi-check.mjs [--dry] [--courier=JT] [--dest=<area keyword>]
// Evidence for the replay rule of dispatch/read-back.ts (`resendCreate`), taken from the Mengantar SANDBOX through the
// repo's own public client: create one COD drop-off order under key K1, time how soon `getOrder` (by order number and
// by AWB) lists it (0, 0.5, 1, 2, 5, 10 s), replay K1, reuse K1 with another body, delete the order, replay K1 again,
// create it once more under K2 and delete that too. Limits: it only ever talks to the sandbox host below and refuses
// any other host before a byte is sent; the key is read from GERAIEXPRESS_MENGANTAR_SANDBOX_SELLER_KEY and never
// printed, nor is any request URL (only templated paths such as `POST /{key}/order`); sender data is whatever pickup
// address the sandbox account already has, receiver data is synthetic; at most 4 orders are created per run and every
// one is deleted at the end. `--dry` stops after the reads (addresses, area search, estimate). Sandbox says nothing
// about production timing.
import { registerHooks } from "node:module"

/** Docs "Get started", Base URL: the sandbox host. Sandbox and production are separate deployments with separate keys. */
const SANDBOX_HOST = "sandbox.mengantar.com"
const MAX_ORDERS = 4
const OFFSETS_MS = [0, 500, 1000, 2000, 5000, 10_000]
// Regular services with no sandbox-only limit in the docs, no delete wait (anteraja) and no COD gate (pos).
const CANDIDATES = ["JT", "SiCepat", "iDexpress", "lion"]

if (process.features.typescript !== "transform") throw new Error("run with: node --experimental-transform-types")
// The SDK is TypeScript with extensionless relative imports.
registerHooks({ resolve: (s, ctx, next) => next(/^\.\.?\/[^?#]*\/?[^./?#]+$/.test(s) && ctx.parentURL?.includes("/packages/") ? `${s}.ts` : s, ctx) })
const sdk = (p) => import(new URL(`../../packages/mengantar-sdk/src/public/${p}`, import.meta.url).href)
const { MengantarPublicClient, MengantarError, scrubKey } = await sdk("client.ts")
const { request } = await sdk("transport.ts")

const args = process.argv.slice(2)
const dry = args.includes("--dry")
const forced = args.find((a) => a.startsWith("--courier="))?.slice(10)
const destKeyword = args.find((a) => a.startsWith("--dest="))?.slice(7) ?? "Kebayoran Baru"
const apiKey = process.env.GERAIEXPRESS_MENGANTAR_SANDBOX_SELLER_KEY ?? ""
if (!apiKey) throw new Error("GERAIEXPRESS_MENGANTAR_SANDBOX_SELLER_KEY is not set (run through secrets-env)")

const print = (label, value) => console.log(scrubKey(`${label} ${JSON.stringify(value)}`, apiKey))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Every request: refused unless it goes to the sandbox host over https and is never followed; logged without its URL. */
const calls = []
async function guardedFetch(input, init) {
  const url = new URL(String(input))
  if (url.protocol !== "https:" || url.host !== SANDBOX_HOST) throw new Error("refused: the target is not the sandbox host")
  if (init?.redirect !== "manual") throw new Error("refused: the transport would follow a redirect")
  const t0 = performance.now()
  const res = await fetch(url, init)
  calls.push({ req: `${init.method} ${url.pathname.replace(/^\/api\/public\/[^/]+/, "/{key}")}`, status: res.status, ms: Math.round(performance.now() - t0) })
  return res
}
const opts = { origin: `https://${SANDBOX_HOST}`, apiKey, fetchImpl: guardedFetch }
const client = new MengantarPublicClient(opts)

/** One call with its outcome as data: the parsed answer, or the SDK error's status, code and scrubbed message. */
async function call(fn) {
  const from = calls.length
  try {
    return { ok: true, value: await fn(), http: calls.slice(from) }
  } catch (err) {
    if (!(err instanceof MengantarError)) throw err
    return { ok: false, error: { kind: err.kind, status: err.status, code: err.code, message: err.message, replayed: err.idempotentReplayed, ambiguous: err.ambiguous }, http: calls.slice(from) }
  }
}
const brief = (o) => (o ? { _id: o._id, ORDER_ID: o.ORDER_ID, cnote_no: o.cnote_no ?? null, status: o.status ?? null, statusCategory: o.statusCategory ?? null, isPaid: o.isPaid ?? null, isDeleted: o.isDeleted ?? null, batch: o.batch ?? null, error: o.error ?? null } : null)
const wibDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(ms)

const runId = Date.now().toString(36)
const mark = `SBX${runId}`.toUpperCase()
const RECEIVER = "Uji Sandbox"
const created = new Map()

/** The raw reads (`readOrder`, which keeps an order marked deleted; `getOrder` hides it) by order number and by AWB, and the receiver-name list `findIssued` matches by mark. */
const seen = (r) => (r.ok ? { listed: r.value !== null, status: r.value?.status ?? null, cnote_no: r.value?.cnote_no ?? null, isDeleted: r.value?.isDeleted ?? null } : r.error)
async function reads(orderId, awb) {
  const [one, list, byAwb] = await Promise.all([
    call(() => client.readOrder({ orderId })),
    call(() => client.listOrders({ keyword: RECEIVER, dateRange: { startDate: wibDay(Date.now() - 86_400_000), endDate: wibDay(Date.now()) }, size: 100 })),
    awb ? call(() => client.readOrder({ trackingId: awb })) : null,
  ])
  return {
    getOrder: seen(one),
    getOrderMs: one.http[0]?.ms ?? null,
    ...(byAwb ? { getOrderByAwb: seen(byAwb) } : {}),
    listByMark: list.ok ? list.value.items.filter((o) => (o.destinationMark ?? "").toUpperCase() === mark).map((o) => o.ORDER_ID) : list.error,
  }
}
async function probe(label, order, since) {
  for (const at of OFFSETS_MS) {
    await sleep(Math.max(0, since + at - performance.now()))
    const startedMs = Math.round(performance.now() - since)
    print(`  ${label} t=${at}ms`, { startedMs, ...(await reads(order.ORDER_ID, order.cnote_no)) })
  }
}
async function create(label, key, body) {
  if (created.size >= MAX_ORDERS) return print(label, "skipped: order budget used")
  const r = await call(() => client.createOrder(body, key))
  const at = performance.now()
  if (r.ok) for (const o of r.value.data) if (o._id && !created.has(o._id)) created.set(o._id, { ORDER_ID: o.ORDER_ID, cnote_no: o.cnote_no ?? null, courier: body.courier, deleted: null })
  print(label, r.ok ? { http: r.http, success: r.value.success, replayed: r.value.idempotentReplayed === true, batch: r.value.batch ?? null, batch_id: r.value.batch_id ?? null, orders: r.value.data.map(brief), errors: r.value.errors ?? [], closed: (r.value.ordersClosedDestination ?? []).length } : { http: r.http, error: r.error })
  return r.ok ? { at, res: r.value, order: r.value.data[0] ?? null } : null
}
async function remove(label, id) {
  const o = created.get(id)
  const r = await call(() => client.deleteOrders(o.courier, { ids: [id] }))
  o.deleted = r.ok && r.value.deletedCount === 1
  print(label, r.ok ? { http: r.http, success: r.value.success, deletedCount: r.value.deletedCount ?? null, message: r.value.message ?? null, errorMessages: r.value.errorMessages ?? null } : { http: r.http, error: r.error })
  return performance.now()
}

print("target", { sandboxHost: SANDBOX_HOST, keyEnv: "GERAIEXPRESS_MENGANTAR_SANDBOX_SELLER_KEY", dry, runId, mark })
try {
  // 0. The sandbox account's own pickup address and one destination area (reads only).
  const addr = await call(() => request(opts, { method: "GET", path: "/address" }))
  if (!addr.ok) throw new Error(`GET /{key}/address failed: ${JSON.stringify(addr.error)}`)
  const addresses = addr.value.json?.data ?? []
  const pickup = addresses.find((a) => a._id === process.env.MENGANTAR_PICKUP_ADDRESS_ID) ?? addresses[0]
  print("0 addresses", { http: addr.http, count: addresses.length, envAddressIsOfThisAccount: addresses.some((a) => a._id === process.env.MENGANTAR_PICKUP_ADDRESS_ID), picked: pickup ? { _id: pickup._id, city: pickup.PICKUP_CITY, area: pickup.PICKUP_AUTOFILL, returnsElsewhere: pickup.isReturnDifferentFromPickup } : null })
  if (!pickup?.PICKUP_AUTOFILL) throw new Error("the sandbox account has no usable pickup address; none is created here")
  const areas = await call(() => client.searchArea(destKeyword))
  const dest = areas.ok ? areas.value[0] : null
  print("0 destination", { http: areas.http, count: areas.ok ? areas.value.length : null, picked: dest ? { _id: dest._id } : null, error: areas.ok ? undefined : areas.error })
  if (!dest?._id) throw new Error("no destination area")

  // 1. Estimate, and the cheapest candidate that serves the route with COD.
  const cod = 50_000
  const est = await call(() => client.estimate({ originId: pickup.PICKUP_AUTOFILL, destinationId: dest._id, courier: "all", weightKg: 1, codAmountIdr: cod }))
  if (!est.ok) throw new Error(`estimate failed: ${JSON.stringify(est.error)}`)
  const rates = Object.entries(est.value).map(([k, r]) => ({ k, price: r.price ?? null, special: r.estimatedSpecialPrice ?? null, codFee: r.codFee ?? null, unsupported: r.unsupported ?? null, unsupported_cod: r.unsupported_cod ?? null }))
  const usable = rates.filter((r) => CANDIDATES.includes(r.k) && r.unsupported === false && r.unsupported_cod === false && (r.special ?? r.price ?? 0) > 0).sort((a, b) => (a.special ?? a.price) - (b.special ?? b.price))
  const courier = forced ?? usable[0]?.k
  print("1 estimate", { http: est.http, rates, picked: courier ?? null })
  if (!courier) throw new Error("no candidate courier serves the route with COD")
  if (dry) throw new Error("dry run: stopping before the first write")

  const body = {
    courier,
    pickup: { type: "dropOff", address_id: pickup._id },
    orders: [{ COD: cod, customerName: RECEIVER, customerAddress: "TEST ALAMAT UJI SANDBOX JANGAN DIPROSES", customerAddressDataId: dest._id, customerPhone: "080000000000", parcelContent: "TEST uji sandbox", weight: 1, quantity: 1, destinationMark: mark }],
  }
  const K1 = `gx-sbx-${runId}-1`
  const K2 = `gx-sbx-${runId}-2`

  // 2 + 3. Create A, then the read-lag probe.
  const a = await create("2 create A (K1)", K1, body)
  if (!a?.order?._id || !a.order.ORDER_ID) throw new Error("order A was not created")
  await probe("3 read-lag A", a.order, a.at)

  // 4. Replay, then the read the product makes right after a replay.
  const rep = await create("4 replay K1, same body", K1, body)
  print("4 after replay", { sameOrder: rep?.order?._id === a.order._id, sameAwb: (rep?.order?.cnote_no ?? null) === (a.order.cnote_no ?? null), ...(await reads(a.order.ORDER_ID, a.order.cnote_no)) })

  // 5. Same key, another body (docs: 422 IDEMPOTENCY_KEY_REUSED, no batch).
  await create("5 K1, different body", K1, { ...body, orders: [{ ...body.orders[0], parcelContent: "TEST uji sandbox lain" }] })
  print("5 after reuse", await reads(a.order.ORDER_ID, a.order.cnote_no))

  // 8. Pay-unpaid with nothing unpaid (docs: charges nothing). Only for a paid order with its AWB. Sandbox, 2026-12-27:
  // `lion` answered 400 NO_UNPAID_ORDERS as documented; `JT` answered 400 INSUFFICIENT_BALANCE, not the documented 200.
  if (a.order.isPaid === true && a.order.cnote_no && a.res.batch_id) {
    const pay = await call(() => client.payUnpaid(courier, a.res.batch_id, `gx-sbx-pay-${runId}`))
    print("8 pay-unpaid, nothing unpaid", pay.ok ? { http: pay.http, success: pay.value.success, data: pay.value.data ?? null, cnote_no: pay.value.cnote_no ?? null, code: pay.value.code ?? null, message: pay.value.message ?? null } : { http: pay.http, error: pay.error })
  } else print("8 pay-unpaid", "skipped: order A is not paid with an AWB, a call could charge the balance")

  // 6. Delete A, how the reads see it, and K1 once more.
  const delAt = await remove("6 delete A", a.order._id)
  await probe("6a after delete A", a.order, delAt)
  const rep2 = await create("6b K1 after delete", K1, body)
  print("6c after replay of deleted", { sameOrder: rep2?.order?._id === a.order._id, sameAwb: (rep2?.order?.cnote_no ?? null) === (a.order.cnote_no ?? null), ordersCreatedSoFar: created.size, ...(await reads(a.order.ORDER_ID, a.order.cnote_no)) })

  // 7. A new key creates B.
  const b = await create("7 create B (K2)", K2, body)
  if (b?.order?._id && b.order.ORDER_ID && b.order._id !== a.order._id) {
    await probe("7 read-lag B", b.order, b.at)
    const at = await remove("7 delete B", b.order._id)
    await probe("7 after delete B", b.order, at)
  }
} catch (err) {
  print("stopped", err instanceof Error ? err.message : "unknown error")
  process.exitCode = dry ? 0 : 1
} finally {
  for (const [id, o] of created) if (o.deleted !== true) await remove(`cleanup delete ${o.ORDER_ID}`, id)
  print("orders created", [...created].map(([id, o]) => ({ _id: id, ...o })))
  // 9. No answer was a redirect (a 3xx would have thrown in the transport and shows here as its status).
  const byReq = {}
  for (const c of calls) (byReq[c.req] ??= []).push(c)
  print("9 calls", Object.entries(byReq).map(([req, cs]) => ({ req, n: cs.length, statuses: [...new Set(cs.map((c) => c.status))], msMin: Math.min(...cs.map((c) => c.ms)), msMax: Math.max(...cs.map((c) => c.ms)) })))
  print("9 redirects", { any3xx: calls.some((c) => c.status >= 300 && c.status < 400), total: calls.length })
}
