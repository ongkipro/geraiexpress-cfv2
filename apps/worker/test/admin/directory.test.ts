// Direktori Gerai, Ringkasan and Detail Gerai figures: every number equals the list it opens, the demo gerai is in none
// of them, a discount gap never turns the status icon red, and the readiness answer holds states only.
import { env, exports } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { beforeEach, describe, expect, it } from "vitest"
import { wibDay } from "@gx/domain/period"
import { DIR_FILTERS } from "../../../web-owner/src/lib/directory"
import { directoryCounts, VOLUME_SQL } from "../../src/admin/gerai/directory"
import { DEMO_TENANT_ID } from "../../src/demo/constants"
import { vaultFor } from "../../src/do/gerai-vault/stub"
import { hostCache } from "../../src/host/lookup"
import { mockAddresses, mockLog, resetMock } from "../../src/mengantar/mock"
import { adminSession, OWNER, ownerGet, submit } from "../onboarding/helpers"
import { seedConnected } from "../webhooks/helpers"
import "../../src/index"

const DAY = 86_400_000
beforeEach(() => {
  resetMock()
  hostCache.clear()
})

type Row = { slug: string; demo?: boolean; baru: boolean; paket_7h: number | null; paket_7h_sebelumnya: number | null; terakhir_kirim: string | null } & Record<string, unknown>
const data = async <T>(path: string, cookie: string) => ((await (await ownerGet(path, cookie)).json()) as { data: T }).data
const slugs = async (admin: string, query: string) => (await data<{ items: Row[] }>(`/gerai?${query}`, admin)).items.map((x) => x.slug)

let owner = ""
/** A gerai as the control plane knows it; the directory never reads the tenant object. */
async function gerai(id: string, o: { status?: string; state?: string; kyc?: string | null; active?: number | null; approvedDaysAgo?: number; days?: Record<number, number> } = {}, now = Date.now()) {
  owner ||= (await submit("direktoripemilik", "direktoripemilik.seller@contoh.test")).user.id
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenants (id, slug, name, contact_whatsapp, status, owner_user_id, approved_at, created_at, updated_at) VALUES (?1, ?1, ?1, '', ?2, ?3, ?4, 1, 1)").bind(id, o.status ?? "active", owner, now - (o.approvedDaysAgo ?? 60) * DAY),
    env.DB.prepare("INSERT INTO tenant_onboarding (tenant_id, onboarding_state, seller_kyc_status, seller_active, environment, external_user_id, updated_at) VALUES (?1, ?2, ?3, ?4, 'sandbox', ?1, 1)").bind(id, o.state ?? "connected", o.kyc ?? null, o.active ?? null),
    ...Object.entries(o.days ?? {}).map(([ago, n]) => env.DB.prepare("INSERT INTO tenant_daily_stats (tenant_id, day, shipments, cod_shipments, counter_paid_idr, cancelled, version, updated_at) VALUES (?, ?, ?, 0, 987654321, 0, 1, 1)").bind(id, wibDay(now - Number(ago) * DAY), n)),
  ])
}
const drop = (like: string) => env.DB.batch(["tenant_daily_stats", "tenant_onboarding", "shipment_index"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE tenant_id LIKE ?`).bind(like)).concat(env.DB.prepare("DELETE FROM tenants WHERE id LIKE ?").bind(like)))

describe("Direktori: Mengantar state", () => {
  it("a gerai in recovery is in the list its figure opens, on Ringkasan, Kesehatan and Direktori alike; the demo one in none", async () => {
    const admin = await adminSession()
    await gerai("pulih-satu")
    await gerai("pulih-beku", { status: "suspended" })
    await gerai("pulih-sehat")
    await env.DB.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, contact_whatsapp, status, owner_user_id, approved_at, created_at, updated_at) VALUES (?1, 'pulih-demo', 'demo', '', 'active', ?2, 1, 1, 1)").bind(DEMO_TENANT_ID, owner).run()
    const state = (id: string, s: string) => env.DB.prepare("INSERT INTO tenant_schema_versions (tenant_id, schema_version, state, updated_at) VALUES (?1, 1, ?2, 1) ON CONFLICT (tenant_id) DO UPDATE SET state = ?2").bind(id, s)
    await env.DB.batch([state("pulih-satu", "recovery"), state("pulih-beku", "recovery"), state("pulih-sehat", "ok"), state(DEMO_TENANT_ID, "recovery")])
    expect((await slugs(admin, "status=pemulihan")).sort()).toEqual(["pulih-beku", "pulih-satu"])
    expect((await data<{ statuses: Record<string, number> }>("/gerai/summary", admin)).statuses.pemulihan).toBe(2)
    expect((await data<{ kpi: Record<string, number> }>("/overview", admin)).kpi.tenants_in_recovery).toBe(2)
    const health = await data<{ tenantsInRecovery: number; signals: Array<{ id: string; detail: string }> }>("/sistem/kesehatan", admin)
    expect(health.tenantsInRecovery).toBe(2)
    expect(health.signals.find((s) => s.id === "onboarding")!.detail).toContain("2 gerai dalam pemulihan data")
    await env.DB.prepare("DELETE FROM tenant_schema_versions WHERE tenant_id LIKE 'pulih-%' OR tenant_id = ?").bind(DEMO_TENANT_ID).run()
    await env.DB.prepare("DELETE FROM tenants WHERE slug = 'pulih-demo'").run()
    await drop("pulih-%")
  })
  it("each filter lists exactly what its figure counts; NULL is not `unverified`, an own account is not read", async () => {
    const admin = await adminSession()
    await gerai("dir-batas", { state: "provider_restricted", kyc: "verified" })
    await gerai("dir-mati", { active: 0, kyc: "verified" })
    await gerai("dir-sendiri", { state: "existing_account_required" })
    await gerai("dir-belumkyc", { kyc: "unverified", active: 1 })
    await gerai("dir-tolak", { kyc: "rejected", active: 1 })
    await gerai("dir-null")
    await gerai("dir-byok", { state: "byok_connected", kyc: "rejected", active: 0 })
    await gerai("dir-beku", { status: "suspended", state: "provider_restricted", kyc: "rejected" })
    const list = async (status: string) => (await slugs(admin, `q=dir-&status=${status}`)).sort()
    expect(await list("dibatasi")).toEqual(["dir-batas", "dir-mati"])
    expect(await list("akun_sendiri_perlu")).toEqual(["dir-sendiri"])
    expect(await list("verifikasi")).toEqual(["dir-belumkyc", "dir-tolak"])
    expect(await list("verifikasi_ditolak")).toEqual(["dir-tolak"])
    expect(await list("dibekukan")).toEqual(["dir-beku"])
    // An unknown filter is no filter (never an SQL fragment).
    expect((await list("constructor")).length).toBe(8)
    const counts = (await data<{ statuses: Record<string, number>; active: number }>("/gerai/summary", admin)).statuses
    for (const [k, n] of Object.entries(counts)) expect((await slugs(admin, `status=${k}`)).length, k).toBe(n)
    // The console offers exactly these filters; an unknown name would list every gerai.
    expect(Object.keys(DIR_FILTERS).sort()).toEqual(Object.keys(counts).sort())
    const kpi = (await data<{ kpi: Record<string, number> }>("/overview", admin)).kpi
    expect(kpi).toMatchObject({ active_tenants: counts.aktif, restricted: counts.dibatasi, kyc_rejected: counts.verifikasi_ditolak, onboarding_stuck: counts.tertunda })
    expect((await data<{ items: Row[] }>("/gerai?q=dir-mati", admin)).items[0]).toMatchObject({ seller_kyc_status: "verified", seller_active: 0, seller_checked_at: null })
    await drop("dir-%")
  })
})

describe("Direktori: pages", () => {
  it("every gerai is on exactly one page, also with equal dates; a page past the end or a wrong one is a real page", async () => {
    const admin = await adminSession()
    const now = Date.now()
    const ids = Array.from({ length: 45 }, (_, i) => `hal-${String(i).padStart(2, "0")}`)
    for (const id of ids) await gerai(id, {}, now)
    type P = { items: Row[]; page: number; pageSize: number; total: number; totalPages: number }
    const get = (query: string) => data<P>(`/gerai?q=hal-&${query}`, admin)
    for (const sort of ["", "&sort=volume"]) {
      const pages = await Promise.all([1, 2, 3].map((n) => get(`page=${n}${sort}`)))
      expect(pages.map((p) => [p.items.length, p.page, p.total, p.totalPages])).toEqual([[20, 1, 45, 3], [20, 2, 45, 3], [5, 3, 45, 3]])
      expect(pages.flatMap((p) => p.items.map((x) => x.slug)).sort()).toEqual(ids)
    }
    expect((await get("page=9")).page).toBe(3)
    for (const wrong of ["0", "-1", "1.5", "1;DROP", ""]) expect((await get(`page=${encodeURIComponent(wrong)}`)).page, wrong).toBe(1)
    expect(await data<P>("/gerai?q=tidak-ada-sama-sekali", admin)).toMatchObject({ items: [], page: 1, total: 0, totalPages: 1 })
    await drop("hal-%")
  })
})

describe("Direktori: volume", () => {
  it("counts WIB days, never calls a new gerai quiet, never returns money, and reads by tenant", async () => {
    const admin = await adminSession()
    // Edges of the last 7 days: day 6 is in, day 7 is the previous week; day 36 is the last of the 30 before.
    await gerai("vol-ramai", { days: { 0: 2, 6: 3, 7: 4, 13: 5, 14: 100 } })
    await gerai("vol-sepi", { days: { 6: 0, 7: 1 } })
    await gerai("vol-sepilama", { days: { 36: 1 } })
    await gerai("vol-hilang", { days: { 37: 1 } })
    await gerai("vol-belum")
    await gerai("vol-nol", { days: { 1: 0 } })
    await gerai("vol-baru", { approvedDaysAgo: 6 })
    await gerai("vol-beku", { status: "suspended", days: { 1: 9 } })
    const list = async (status: string) => (await slugs(admin, `q=vol-&status=${status}`)).sort()
    expect(await list("mengirim")).toEqual(["vol-ramai"])
    expect(await list("sepi")).toEqual(["vol-sepi", "vol-sepilama"])
    expect(await list("belum_mulai")).toEqual(["vol-belum", "vol-nol"])
    const all = (await data<{ items: Row[] }>("/gerai?q=vol-&sort=volume", admin)).items
    const of = (slug: string) => all.find((x) => x.slug === slug)!
    expect(all[0]!.slug).toBe("vol-beku")
    expect(all[1]!.slug).toBe("vol-ramai")
    expect(of("vol-ramai")).toMatchObject({ paket_7h: 5, paket_7h_sebelumnya: 9, terakhir_kirim: wibDay(Date.now()), baru: false })
    expect(of("vol-nol")).toMatchObject({ paket_7h: 0, paket_7h_sebelumnya: 0, terakhir_kirim: null })
    // No daily figures at all: unknown, not zero.
    expect(of("vol-belum")).toMatchObject({ paket_7h: null, paket_7h_sebelumnya: null, terakhir_kirim: null })
    expect(of("vol-baru").baru).toBe(true)
    expect(JSON.stringify(all)).not.toMatch(/987654321|counter_paid/)
    const o = await data<{ volume: Record<string, number> }>("/overview", admin)
    for (const [k, n] of Object.entries(o.volume)) expect((await slugs(admin, `status=${k}`)).length, k).toBe(n)
    expect(o.volume.mengirim).toBe(1)
    const plan = (await env.DB.prepare(`EXPLAIN QUERY PLAN ${VOLUME_SQL}`).bind("[]", "a", "b", "c", "d").all<{ detail: string }>()).results.map((x) => x.detail).filter((d) => /\bd\b/.test(d))
    expect(plan.length).toBeGreaterThan(0)
    for (const d of plan) expect(d).toMatch(/SEARCH d USING .*tenant_id=\?/)
    await drop("vol-%")
  })

  it("the day turns at 00.00 WIB, not at 00.00 UTC", async () => {
    const at = Date.UTC(2026, 11, 20, 17, 30) // 21 December 00.30 WIB
    await gerai("wib-satu", { days: { 7: 1 } }, at)
    const before = await directoryCounts(env.DB, at)
    // Half an hour earlier that same parcel is still in the last 7 days.
    const earlier = await directoryCounts(env.DB, at - 3600_000)
    expect([before.mengirim, before.sepi]).toEqual([earlier.mengirim - 1, earlier.sepi + 1])
    // A parcel of the day that has just begun counts at once.
    await gerai("wib-dua", { days: { 0: 1 } }, at)
    expect((await directoryCounts(env.DB, at)).mengirim).toBe(before.mengirim + 1)
    await drop("wib-%")
  })
})

describe("the demo gerai", () => {
  it("is in no figure and carries `demo` in Direktori", async () => {
    const admin = await adminSession()
    const figures = async () => {
      const o = await data<{ kpi: Record<string, unknown>; series: unknown; volume: unknown }>("/overview", admin)
      const { kpi } = o
      delete kpi.partnerQuota
      const h = await data<{ signals: Array<{ id: string; state: string }>; stuckShipments: number; discountWork: number; onboarding: unknown }>("/sistem/kesehatan", admin)
      const q = await data<Record<string, unknown>>("/pengawasan/antrean", admin)
      const r = await data<{ total: number; work: number }>("/tarif/permintaan", admin)
      return { kpi, series: o.series, volume: o.volume, summary: await data("/gerai/summary", admin), stuck: h.stuckShipments, discounts: h.discountWork, onboarding: h.onboarding, antrean: h.signals.find((s) => s.id === "antrean")!.state, q, r: [r.total, r.work] }
    }
    const before = await figures()
    await gerai(DEMO_TENANT_ID, { state: "provider_restricted", kyc: "rejected", days: { 1: 5 } })
    await env.DB.batch([
      env.DB.prepare("INSERT INTO shipment_index (tenant_id, slug, status, created_at, updated_at, version) VALUES (?, 'demo222', 'provider_unpaid_hold', ?2, ?2, 1)").bind(DEMO_TENANT_ID, Date.now()),
      env.DB.prepare("INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, requested_at, verification_state, updated_at) VALUES (?, 'JNE', 'JNE', 'regular', 2500, 1, 1, 'selisih', 1)").bind(DEMO_TENANT_ID),
    ])
    expect(await figures()).toEqual(before)
    await gerai("nyata-satu")
    const items = (await data<{ items: Row[] }>("/gerai", admin)).items
    expect(items.find((x) => x.slug === DEMO_TENANT_ID)!.demo).toBe(true)
    expect(items.find((x) => x.slug === "nyata-satu")).not.toHaveProperty("demo")
    expect(await slugs(admin, "status=dibatasi")).not.toContain(DEMO_TENANT_ID)
    await env.DB.prepare("DELETE FROM tenant_discount_rules WHERE tenant_id = ?").bind(DEMO_TENANT_ID).run()
    await drop(DEMO_TENANT_ID)
    await drop("nyata-%")
  })
})

describe("Kesehatan: a fault and work for today are two things", () => {
  it("a discount gap alone keeps the icon healthy and is named in the verdict; stuck parcels do not", async () => {
    const admin = await adminSession()
    type H = { signals: Array<{ id: string; state: string }>; overall: { tone: string; title: string }; icon: { count: number; label: string } }
    const read = () => data<H>("/sistem/kesehatan", admin)
    const state = (h: H, id: string) => h.signals.find((s) => s.id === id)!.state
    const base = await read()
    expect(state(base, "diskon")).toBe("healthy")
    // Some signals have no data yet, so the icon only says that there is no fault (DEC-352).
    expect(base.signals.map((s) => s.state)).toContain("unknown")
    expect(base.icon).toMatchObject({ count: 0, label: "Status operasional: Tidak ada gangguan" })
    await gerai("sehat-satu")
    await env.DB.prepare("INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, observed_bps, effective_from, requested_at, verification_state, updated_at) VALUES ('sehat-satu', 'JNE', 'JNE', 'regular', 2500, 2000, 1, 1, 'selisih', 1)").run()
    const gap = await read()
    expect(state(gap, "diskon")).toBe("attention")
    expect(state(gap, "antrean")).toBe("healthy")
    expect(gap.icon).toEqual(base.icon)
    expect(gap.overall).toMatchObject({ tone: base.overall.tone, title: base.overall.title.replace("1 hal", "2 hal") })
    // Work for today is the whole verdict: "all healthy" never stands beside it.
    expect(gap.overall.title).toBe("2 hal perlu ditindaklanjuti")
    await env.DB.prepare("INSERT INTO shipment_index (tenant_id, slug, status, created_at, updated_at, version) VALUES ('sehat-satu', 'sehat22', 'reconciliation_needed', 1, 1, 1)").run()
    const stuck = await read()
    expect(state(stuck, "antrean")).toBe("degraded")
    expect(stuck.icon.count).toBe(base.icon.count + 1)
    await env.DB.prepare("DELETE FROM tenant_discount_rules WHERE tenant_id = 'sehat-satu'").run()
    await drop("sehat-%")
  })
})

describe("Detail Gerai: Kesiapan kirim", () => {
  it("answers states only; only the return address asks Mengantar, and that read is audited", async () => {
    const t = await seedConnected("siapkirim")
    const admin = await adminSession()
    const run = (q: string, ...b: unknown[]) => runInDurableObject(vaultFor(env, t.tenantId), (_i, s) => void s.storage.sql.exec(q, ...b))
    const read = async () => (await data<{ readiness: Record<string, unknown> }>("/gerai/siapkirim", admin)).readiness
    // No outlet and no settings row yet.
    expect(await read()).toEqual({ pickup: false, pinpoint: false, dropshipper: "off", score: "unknown", refusals: [] })
    await run("INSERT INTO tenant_settings (tenant_id, updated_at) VALUES (?, 1) ON CONFLICT(tenant_id) DO NOTHING", t.tenantId)
    await run("INSERT INTO tenant_outlets (id, tenant_id, name, is_default, mengantar_area_id, street_address, pic_phone, created_at, updated_at) VALUES ('o1', ?, 'Utama', 1, 'area-1', 'Jl. Contoh Rahasia 9', '6281200009999', 1, 1)", t.tenantId)
    mockLog.length = 0
    expect(await read()).toEqual({ pickup: true, pinpoint: false, dropshipper: "off", score: "unknown", refusals: [] })
    for (const col of ["mengantar_area_id", "street_address", "pic_phone"]) {
      await run(`UPDATE tenant_outlets SET ${col} = NULL WHERE is_default = 1`)
      expect((await read()).pickup, col).toBe(false)
      await run("UPDATE tenant_outlets SET mengantar_area_id = 'area-1', street_address = 'Jl. Contoh Rahasia 9', pic_phone = '6281200009999' WHERE is_default = 1")
    }
    await run("UPDATE tenant_outlets SET latitude = -6.91234, longitude = 107.61234 WHERE is_default = 1")
    await run("UPDATE tenant_settings SET mengantar_dropshipper_sync = 1, mengantar_dropshipper_state = NULL")
    const score = (phone: string, state: string, at: number) => run("INSERT INTO receiver_score_cache (phone, state, fetched_at) VALUES (?, ?, ?)", phone, state, at)
    await score("628120001", "ok", 1)
    expect(await read()).toEqual({ pickup: true, pinpoint: true, dropshipper: "on", score: "on", refusals: [] })
    await run("UPDATE tenant_settings SET mengantar_dropshipper_state = 'disabled'")
    await score("628120002", "forbidden", 2)
    expect(await read()).toMatchObject({ dropshipper: "refused", score: "off" })
    await score("628120003", "limited", 3)
    expect((await read()).score).toBe("on")
    const page = await (await ownerGet("/gerai/siapkirim", admin)).text()
    expect(page).not.toMatch(/Rahasia|0009999|6\.91234|628120001/)
    expect(mockLog).toEqual([])

    const returns = async () => (await data<{ returns: string | null }>("/gerai/siapkirim/alamat-retur", admin)).returns
    // Not registered at Mengantar yet: nothing to read.
    await run("UPDATE tenant_outlets SET mengantar_address_id = NULL WHERE is_default = 1")
    expect(await returns()).toBeNull()
    mockAddresses.set("alamat-1", {})
    await run("UPDATE tenant_outlets SET mengantar_address_id = 'alamat-1' WHERE is_default = 1")
    expect(await returns()).toBe("gerai")
    mockAddresses.set("alamat-1", { isReturnDifferentFromPickup: true })
    expect(await returns()).toBe("terpisah")
    expect(await env.DB.prepare("SELECT tenant_id, actor_type FROM audit_logs WHERE action = 'tenant.return_address.read' ORDER BY at DESC LIMIT 1").first()).toEqual({ tenant_id: t.tenantId, actor_type: "super_admin" })
    expect((await ownerGet("/gerai/tidakada/alamat-retur", admin)).status).toBe(404)
  })

  it("refuses a gerai session, no session and a Super Admin without TOTP", async () => {
    const t = await seedConnected("siaptolak")
    await adminSession()
    const h = { "content-type": "application/json", origin: OWNER }
    const login = await exports.default.fetch(`${OWNER}/api/owner/auth/login`, { method: "POST", headers: h, body: JSON.stringify({ email: "sa-onb@contoh.test", password: "admin-kuat-123", turnstileToken: "ok" }) })
    const aal1 = (login.headers.get("set-cookie") ?? "").split(";")[0]!
    expect(aal1).not.toBe("")
    for (const path of ["/gerai", "/gerai/summary", "/gerai/siaptolak", "/gerai/siaptolak/alamat-retur", "/gerai/siaptolak/tickets", "/tarif/permintaan"]) {
      for (const [who, cookie] of Object.entries({ gerai: t.cookie, none: "", aal1 })) expect([401, 403], `${who} ${path}`).toContain((await ownerGet(path, cookie)).status)
    }
  })
})
