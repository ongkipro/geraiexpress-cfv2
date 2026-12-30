// The owner's money pages: summary, mutations, profit per shipment, member activity, CSV.
import { AppError, ok } from "../../http/envelope"
import { CSV_KINDS, FINANCE_KINDS, isJenis, type Jenis } from "../../do/gerai-vault/finance/lists"
import { namedAccess, namedActivity, type ActivityMember } from "../../do/gerai-vault/finance/activity"
import { resolvePreset } from "@gx/domain/period"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, body, refuseOldTab, vaultErr, askedPeriod } from "./context"

export function mountFinance(r: Route): void {
  // Keuangan (TASK-401, spec 09): owner only; manual sync limited to 1 per 30 s inside the tenant object. The period
  // (TASK-1225, default 30 days, WIB) moves the profit summary, the two lists, the CSV and `Aktivitas Anggota`.
  const financePeriod = (c: AppCtx, t: number) => askedPeriod(c, t) ?? resolvePreset("30d", t)
  const financeKind = <K extends string>(c: AppCtx, kinds: readonly K[]): K => {
    const kind = kinds.find((k) => k === c.req.query("kind"))
    if (!kind) throw new AppError(422, "INVALID_KIND", "Pilih Mutasi Mengantar atau Laba per Kiriman.")
    return kind
  }
  const financeJenis = (c: AppCtx): Jenis => {
    const jenis = c.req.query("jenis") || "semua"
    if (!isJenis(jenis)) throw new AppError(422, "INVALID_JENIS", "Jenis mutasi tidak dikenal. Pilih jenis dari daftar.")
    return jenis
  }
  r("GET", "/finance", "app_owner", "role", async (c) => {
    refuseOldTab(c)
    const m = c.get("membership")!
    const t = now()
    const r = await vaultFor(c.env, m.tenantId).financeView(m.tenantId, t, financePeriod(c, t))
    if (!r.ok) return vaultErr(r)
    // The partial held sum is for API v1 only: here an amount with an unknown cost is not shown at all.
    const { unpaidHoldPartialIdr: _, ...view } = r.value
    return ok(view)
  })
  r("GET", "/finance/rows", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).financeRows(m.tenantId, financeKind(c, FINANCE_KINDS), financePeriod(c, now()), Number(c.req.query("page")), financeJenis(c))
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })
  r("GET", "/finance/payable", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).financePayable(m.tenantId, Number(c.req.query("page")))
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })
  r("GET", "/finance/mutasi/:invoiceId", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).financeMutation(m.tenantId, c.req.param("invoiceId") ?? "", Number(c.req.query("page")))
    if (!r.ok) return vaultErr(r)
    if (!r.value) throw new AppError(404, "MUTATION_NOT_FOUND", "Mutasi tidak ditemukan.")
    return ok(r.value)
  })
  r("GET", "/finance-export.csv", "app_owner", "none", async (c) => {
    const m = c.get("membership")!
    const kind = financeKind(c, CSV_KINDS)
    const jenis = kind === "laba" ? "semua" : financeJenis(c)
    const p = financePeriod(c, now())
    const r = await vaultFor(c.env, m.tenantId).financeCsv(m.tenantId, kind, p, jenis)
    if (!r.ok) return vaultErr(r)
    const name = `${kind}-${jenis === "semua" ? "" : `${jenis}-`}${m.tenantSlug}-${p.from}-${p.to}${r.value.truncated ? "-terpotong" : ""}.csv`
    return new Response(r.value.csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store", "x-rows": String(r.value.rows), "x-truncated": String(r.value.truncated) } })
  })
  const activeMembers = async (c: AppCtx) =>
    (await c.env.DB.prepare("SELECT u.id, u.name, m.role FROM tenant_members m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.status = 'active'").bind(c.get("membership")!.tenantId).all<ActivityMember>()).results
  r("GET", "/finance/activity", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const [r, members] = await Promise.all([
      vaultFor(c.env, m.tenantId).memberActivity(m.tenantId, financePeriod(c, now()), Number(c.req.query("page"))),
      activeMembers(c),
    ])
    if (!r.ok) return vaultErr(r)
    return ok(namedActivity(r.value, members))
  })
  r("GET", "/finance/access-log", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const [r, members] = await Promise.all([vaultFor(c.env, m.tenantId).accessLog(m.tenantId, financePeriod(c, now()), Number(c.req.query("page"))), activeMembers(c)])
    if (!r.ok) return vaultErr(r)
    return ok(namedAccess(r.value, members))
  })
  const closeDiscrepancies = async (c: AppCtx, ids: string[], given: unknown): Promise<number> => {
    const m = c.get("membership")!
    const reason = String(given ?? "").trim()
    if (reason.length < 5 || reason.length > 200) throw new AppError(422, "REASON_REQUIRED", "Tulis alasan (5–200 huruf), misalnya sudah dicek di Mengantar.", { reason: "Tulis alasan." })
    const r = await vaultFor(c.env, m.tenantId).resolveDiscrepancies(m.tenantId, ids, c.get("session").user.id, reason)
    if (!r.ok) return vaultErr(r)
    if (!r.value.resolved) throw new AppError(404, "NOT_FOUND", "Selisih tidak ditemukan atau sudah selesai.")
    return r.value.resolved
  }
  r("POST", "/finance/discrepancies/:id/resolve", "app_owner", "role", async (c) => {
    await closeDiscrepancies(c, [c.req.param("id") ?? ""], (await body(c)).reason)
    return ok({ resolved: true })
  })
  // Several with one reason; the page lists at most 100.
  r("POST", "/finance/discrepancies/resolve", "app_owner", "role", async (c) => {
    const b = await body(c)
    const ids = [...new Set(Array.isArray(b.ids) ? (b.ids as unknown[]) : [])]
    if (!ids.length || ids.length > 100 || !ids.every((x): x is string => typeof x === "string")) throw new AppError(422, "INVALID_IDS", "Pilih 1 sampai 100 Selisih.")
    return ok({ resolved: await closeDiscrepancies(c, ids, b.reason) })
  })
  r("POST", "/finance/sync", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).financeSync(m.tenantId, "manual")
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })
}
