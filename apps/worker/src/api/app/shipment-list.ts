// Search and filter the shipment list, and export it.
import { ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { BACKLOG, STUCK_DAYS, TABS, type ListQuery, type Tab } from "../../do/gerai-vault/listing"
import { resolvePreset, wibDay } from "@gx/domain/period"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, vaultErr, askedPeriod } from "./context"

export function mountShipmentList(r: Route): void {
  // Kiriman list (TASK-311, DEC-213/220): tabs with counts, search, period (default 30 days, WIB; `Belum Dibayar` and
  // `Menunggu Saldo` default to every open INV), courier and print filters, keyset pages. Kasir rows lose cost/margin through the projection; the CSV is owner-only.
  const listQuery = (c: AppCtx) => {
    const t = now()
    const asked = askedPeriod(c, t)
    const period = asked ?? resolvePreset("30d", t)
    const tab = (TABS as readonly string[]).includes(c.req.query("tab") ?? "") ? (c.req.query("tab") as Tab) : "semua"
    const printed = c.req.query("cetak") === "sudah" ? "sudah" : c.req.query("cetak") === "belum" ? "belum" : "semua"
    const courier = /^[A-Za-z&]{2,20}$/.test(c.req.query("kurir") ?? "") ? c.req.query("kurir")! : null
    // DEC-251C `?macet=2|3|5|7`: only issued, still-moving shipments without a courier scan for that many days.
    const macet = Number(c.req.query("macet"))
    const stuckDays = (STUCK_DAYS as readonly number[]).includes(macet) ? (macet as (typeof STUCK_DAYS)[number]) : 0
    const rawPage = Number(c.req.query("page"))
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : null
    const rawLimit = Number(c.req.query("limit"))
    const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(200, Math.floor(rawLimit)) : page ? 20 : 50
    return { tab, q: (c.req.query("q") ?? "").slice(0, 60), fromMs: period.fromMs, toMs: period.toMs, defaultPeriod: asked === null, courier, printed, cursor: c.req.query("cursor") ?? null, page, limit, stuckDays, issuedOnly: c.req.query("terbit") === "1", phones: "staff" } satisfies ListQuery
  }
  r("GET", "/shipments", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).shipmentList(m.tenantId, listQuery(c))
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, r.value))
  })
  r("GET", "/shipments-export.csv", "app_owner", "none", async (c) => {
    const m = c.get("membership")!
    const q = listQuery(c)
    const r = await vaultFor(c.env, m.tenantId).shipmentCsv(m.tenantId, q)
    if (!r.ok) return vaultErr(r)
    const span = q.defaultPeriod && BACKLOG.has(q.tab) ? "semua-waktu" : `${wibDay(q.fromMs)}-${wibDay(q.toMs - 1)}`
    return new Response(r.value.csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="kiriman-${m.tenantSlug}-${span}${r.value.truncated ? "-terpotong" : ""}.csv"`, "cache-control": "no-store", "x-rows": String(r.value.rows), "x-truncated": String(r.value.truncated) } })
  })
}
