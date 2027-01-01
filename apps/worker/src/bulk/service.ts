// `Paket Massal` orchestration in the Worker (spec 03 §1.3, DEC-229): parse + validate rows, area match and quote
// through the `gx-bulk` Queue (never on the request path), then serialized dispatch inside the tenant object.
import { rowsFromCsv, validateRow, BULK_MAX_ROWS, type BulkRowInput, type ValidRow } from "@gx/domain/bulk"
import { searchAreas, type AreaItem } from "../couriers/areas"
import { AppError } from "../http/envelope"
import { frozenFrom, parseQuoteInput, runQuote } from "../pricing/quote/service"
import { vaultFor } from "../do/gerai-vault/stub"
import { openRestore } from "../do/gerai-vault/restore/state"
import { retryFailed } from "../telemetry/queue"
import { healRejectedKey } from "../do/gerai-vault/credentials/rotation"
import type { BulkRow, RowCheck } from "../do/gerai-vault/bulk"
import type { CodFeeMode } from "@gx/domain/money"

export type BulkMessage = { kind: "check" | "dispatch"; tenant_id: string; batch_id: string }
export type ParsedRow = { raw: Record<string, string>; valid: ValidRow | null; errors: string[]; area?: PickedArea | null }
export type PickedArea = { id: string; label: string }

const FIELDS: Array<keyof Omit<BulkRowInput, "rowNo">> = ["name", "phone", "street", "areaText", "postalCode", "content", "weightGram", "lengthCm", "widthCm", "heightCm", "codIdr", "declaredIdr", "note"]

/** Cells longer than this are cut. A name and an address keep more, so the operator shortens the whole text and not a cut one. */
const cellMax = (f: string) => (f === "street" || f === "name" ? 1000 : 300)

/** One manual/edited row (all cells as text) → validated row. `forLabel`: see `validateRow`. */
export function parseRow(cells: Record<string, unknown>, rowNo: number, forLabel = false): ParsedRow {
  const input = { rowNo } as BulkRowInput
  for (const f of FIELDS) input[f] = typeof cells[f] === "string" || typeof cells[f] === "number" ? String(cells[f]).slice(0, cellMax(f)).trim() : ""
  const raw = Object.fromEntries(FIELDS.map((f) => [f, input[f]]))
  const v = validateRow(input, forLabel)
  return v.ok ? { raw, valid: v.row, errors: [] } : { raw, valid: null, errors: v.errors }
}

/** The district picked in the browser for one row (`areaId` + `areaLabel`); it skips the text match. */
export const pickedArea = (b: Record<string, unknown>): PickedArea | null =>
  typeof b.areaId === "string" && /^[0-9a-f]{24}$/.test(b.areaId) ? { id: b.areaId, label: typeof b.areaLabel === "string" ? b.areaLabel.slice(0, 160) : "" } : null

/** Request body → rows (CSV text or manual rows). Throws Indonesian `AppError`s. */
export function parseRows(b: Record<string, unknown>, forLabel = false): { source: "manual" | "csv"; rows: ParsedRow[] } {
  if (typeof b.csv === "string") {
    const r = rowsFromCsv(b.csv)
    if (!r.ok) throw new AppError(422, "INVALID_FILE", r.message, { file: r.message })
    return { source: "csv", rows: r.rows.map((x) => parseRow(x as unknown as Record<string, unknown>, x.rowNo, forLabel)) }
  }
  const rows = Array.isArray(b.rows) ? (b.rows as unknown[]) : []
  if (rows.length === 0) throw new AppError(422, "NO_ROWS", "Tambahkan minimal satu baris paket.", { rows: "Tambahkan minimal satu baris." })
  if (rows.length > BULK_MAX_ROWS) throw new AppError(422, "TOO_MANY_ROWS", `Maksimal ${BULK_MAX_ROWS} baris per Paket Massal.`)
  return { source: "manual", rows: rows.map((x, i) => {
    const cells = (x && typeof x === "object" ? x : {}) as Record<string, unknown>
    return { ...parseRow(cells, i + 1, forLabel), area: pickedArea(cells) }
  }) }
}

/** Words that name the kind of place, not the place: `Kota Adm. Jakarta Selatan` is listed as `Jakarta Selatan`. */
const GENERIC = new Set(["kota", "adm", "administrasi", "prov", "kab", "kabupaten", "kec", "kecamatan", "kel", "kelurahan", "desa", "provinsi"])
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC.has(w) && !/^\d+$/.test(w))

/** The search knows names, not the words before them: `Kec. Tebet` is searched as `Tebet`. */
const searchable = (p: string) => p.replace(/^(?:kec(?:amatan)?|kel(?:urahan)?|desa|ds)(?:\.\s*|\s+)/i, "").trim() || p
const districtOf = (a: AreaItem) => [a.district, a.city, a.province].map((x) => (x ?? "").toLowerCase()).join("|")
/** At most eight, every kecamatan among them before a second kelurahan of any: the picker offers them by kecamatan. */
function shortlist(list: AreaItem[]): AreaItem[] {
  const seen = new Set<string>()
  const first = list.filter((a) => !seen.has(districtOf(a)) && seen.add(districtOf(a)))
  return [...first, ...list.filter((a) => !first.includes(a))].slice(0, 8)
}

/**
 * Destination text → one Mengantar area, or a reason. Searches by the first two comma parts (kelurahan, kecamatan), keeps
 * candidates whose label contains every typed word, and lets the postal code break ties, then a kelurahan the address
 * names as one (`Kel. Dago`; a street name is no proof). More than one left, a typed city that no candidate has, or a
 * postal code of another region = `Perlu Diperbaiki` with a picker, never a guess.
 */
export async function matchArea(env: Env, areaText: string, zip: string | null, street = ""): Promise<{ ok: true; area: AreaItem } | { ok: false; reason: string; candidates: AreaItem[] }> {
  const parts = areaText.split(/[,/]/).map((p) => p.trim()).filter(Boolean)
  const found = new Map<string, AreaItem>()
  for (const p of parts.slice(0, 2)) for (const a of (await searchAreas(env, searchable(p))).items) found.set(a.id, a)
  const typed = words(areaText)
  // `Coblong, Kota Bandung 40132`: a code typed with the place is a postal code, not a word of its name.
  const postalCode = zip ?? /\b\d{5}\b/.exec(areaText)?.[0] ?? null
  const hits = [...found.values()]
  if (hits.length === 0) return { ok: false, reason: "Kecamatan tidak ditemukan", candidates: [] }
  const matching = (ws: string[]) => hits.filter((a) => ws.every((w) => a.label.toLowerCase().includes(w)))
  const oneDistrict = (l: AreaItem[]) => l.length > 0 && new Set(l.map(districtOf)).size === 1
  let list = matching(typed)
  if (list.length === 0) {
    // Only the kelurahan is wrong when the rest of the text names one kecamatan.
    const rest = words(parts.slice(1).join(" "))
    const known = rest.length ? matching(rest) : []
    if (oneDistrict(known)) return { ok: false, reason: "Kelurahan tidak ditemukan, pilih yang benar", candidates: shortlist(known) }
    const byZip = (a: AreaItem) => (postalCode && a.postalCode === postalCode ? 0 : 1)
    return { ok: false, reason: "Kecamatan tidak cocok dengan kota yang ditulis, pilih yang benar", candidates: shortlist(hits.sort((a, b) => byZip(a) - byZip(b))) }
  }
  if (postalCode && list.length > 1) {
    const byZip = list.filter((a) => a.postalCode === postalCode)
    if (byZip.length) list = byZip
  }
  if (list.length > 1 && oneDistrict(list)) {
    const said = ` ${street.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `
    const named = list.filter((a) => a.subdistrict && ["kel", "kelurahan", "desa", "ds"].some((k) => said.includes(` ${k} ${a.subdistrict!.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `)))
    // `Kel. Tebet Barat` names Tebet Barat, not a shorter `Tebet`.
    const longest = named.sort((a, b) => b.subdistrict!.length - a.subdistrict!.length)[0]
    if (longest) list = [longest]
  }
  if (list.length === 1) {
    const area = list[0]!
    // Only another region counts: customers often write the code of a neighbouring kelurahan.
    if (postalCode && area.postalCode && area.postalCode.slice(0, 2) !== postalCode.slice(0, 2)) return { ok: false, reason: "Kode pos tidak cocok dengan kecamatan, pilih yang benar", candidates: list }
    return { ok: true, area }
  }
  return { ok: false, reason: oneDistrict(list) ? "Kelurahan belum diisi, pilih kelurahannya" : "Kecamatan lebih dari satu, pilih yang benar", candidates: shortlist(list) }
}

const CHECK_CHUNK = 10

/** Checks pending rows of a batch in chunks. Returns `more` when rows remain (rate limit / provider hiccup / chunk) and how many rows this call settled. */
export async function checkBatch(env: Env, tenantId: string, batchId: string, now: number = Date.now()): Promise<{ more: boolean; checked: number }> {
  // Suspended: nothing is asked for it at Mengantar. The batch stays `checking`, so `bulkView` nudges it on once active.
  if ((await env.DB.prepare("SELECT status FROM tenants WHERE id = ?").bind(tenantId).first<{ status: string }>())?.status === "suspended") return { more: false, checked: 0 }
  const vault = vaultFor(env, tenantId)
  const o = await vault.defaultOutlet(tenantId)
  // Not ready (a deploy still rolling out, a migration in recovery) is not an answer about the rows: the step is
  // retried, never dropped, and never read as "no pickup point".
  if (!o.ok) return { more: o.refused === "TENANT_NOT_READY", checked: 0 }
  const origin = o.value?.areaId
  const pending = await vault.bulkPending(tenantId, batchId, CHECK_CHUNK)
  if (!pending.ok) return { more: pending.refused === "TENANT_NOT_READY", checked: 0 }
  if (!pending.value) return { more: false, checked: 0 }
  const { codFeeMode, serviceCode, rows } = pending.value
  let checked = 0
  let refused: string | null = null
  // A result the object did not take (put on hold, not ready) leaves the row pending: the step stops there.
  const apply = async (row: BulkRow, check: RowCheck) => {
    const r = await vault.bulkApplyCheck(tenantId, batchId, row.row_no, check, { raw_json: row.raw_json, area_id: row.area_id })
    if (r.ok) checked++
    else refused = r.refused
    return r.ok
  }
  const stopped = () => ({ more: refused === "TENANT_NOT_READY", checked })
  if (!origin) {
    for (const r of rows) if (!(await apply(r, { kind: "needs_fix", errors: ["Titik jemput gerai belum diatur"] }))) return stopped()
    return { more: rows.length === CHECK_CHUNK, checked }
  }
  for (const r of rows) {
    let area: AreaItem | null = r.area_id ? { id: r.area_id, label: r.area_label ?? r.area_text ?? "", postalCode: r.postal_code } : null
    if (!area) {
      const m = await matchArea(env, r.area_text ?? "", r.postal_code, r.street ?? "")
      if (!m.ok) {
        if (!(await apply(r, { kind: "needs_fix", errors: [m.reason], candidates: m.candidates.map((c) => ({ id: c.id, label: c.label, postalCode: c.postalCode })) }))) return stopped()
        continue
      }
      area = m.area
    }
    // A row with a COD amount uses the batch COD mode (buyer pays the fee when the batch is Non-COD).
    const mode: CodFeeMode = r.cod_goods_idr > 0 ? (codFeeMode === "none" || codFeeMode === "dfod" ? "buyer_bears_fee" : (codFeeMode as CodFeeMode)) : "none"
    let check: RowCheck
    try {
      const input = parseQuoteInput({ destinationAreaId: area.id, weightGram: r.weight_gram, lengthCm: r.length_cm, widthCm: r.width_cm, heightCm: r.height_cm, mode, codGoodsIdr: r.cod_goods_idr, declaredValueIdr: r.declared_value_idr }, origin)
      // Paket Massal weights are typed estimates with no per-row Minipack warning: Lion keeps its 1 kg minimum (DEC-273).
      const q = await runQuote(env, tenantId, input, now, { rateKey: `bulkquote:${tenantId}`, perMinute: 240, serviceCode })
      const card = q.cards.find((c) => c.serviceCode === serviceCode)
      if (!card || !card.available) check = { kind: "needs_fix", errors: [card?.unavailableReason?.replace(/\.$/, "") ?? "Kurir tidak melayani rute"] }
      else {
        const snap = frozenFrom("pending", q, card)
        // The listed code comes unchecked. A contact takes five digits only: any other code would refuse the row at create.
        const postalCode = /^\d{5}$/.test(area.postalCode ?? "") ? area.postalCode : null
        check = { kind: "ready", areaId: area.id, areaLabel: area.label, postalCode, serviceCode: card.serviceCode, P: card.P, F: card.F, due: card.flow.counterDueIdr, C: card.flow.codCollectionTotalIdr, payable: card.flow.senderCodPayableIdr, margin: card.flow.outletMarginIdr, quoteJson: JSON.stringify(snap), quotedAt: q.quotedAt }
      }
    } catch (e) {
      if (e instanceof AppError && (e.status === 429 || e.status === 502 || e.status === 503)) return { more: true, checked }
      check = { kind: "needs_fix", errors: [e instanceof AppError ? e.userMessage.replace(/\.$/, "") : "Ongkir tidak bisa dihitung"] }
    }
    if (!(await apply(r, check))) return stopped()
  }
  return { more: rows.length === CHECK_CHUNK, checked }
}

export async function platformOf(env: Env, tenantId: string) {
  const t = await env.DB.prepare("SELECT masking_enabled, masking_daily_quota FROM tenants WHERE id = ?").bind(tenantId).first<{ masking_enabled: number; masking_daily_quota: number | null }>()
  return { maskingEnabled: t?.masking_enabled === 1, dailyQuota: t?.masking_daily_quota ?? null }
}

/**
 * `gx-bulk` consumer: one message per step (never blocks the counter). A step that settled rows and has more to do
 * continues under a NEW message: `retry()` counts against `max_retries` (3), which stopped a 200-row batch after 40
 * checked rows and a batch over the 20-per-minute issue limit part-way. Retries are kept for a step that moved
 * nothing (rate limit, provider down, an exception); the row count bounds the chain.
 */
export async function consumeBulkBatch(batch: MessageBatch<BulkMessage>, env: Env): Promise<void> {
  for (const msg of batch.messages) {
    const m = msg.body
    if (!m || typeof m.tenant_id !== "string" || typeof m.batch_id !== "string" || (m.kind !== "check" && m.kind !== "dispatch")) {
      msg.ack()
      continue
    }
    // A gerai on hold for a restore refuses every step, and `retry()` would drop the batch after three: the step waits
    // as a new message until the restore is released. Asked again after a step that ended, moved nothing or threw: the
    // hold may be the reason, and this may be the last retry.
    const waits = async () => {
      if (!(await openRestore(env.DB, m.tenant_id))) return false
      await env.BULK_QUEUE.send(m, { delaySeconds: 600 })
      msg.ack()
      return true
    }
    try {
      if (await waits()) continue
      if (m.kind === "check") {
        const r = await checkBatch(env, m.tenant_id, m.batch_id)
        if ((!r.more || r.checked === 0) && (await waits())) continue
        if (r.more && r.checked === 0) msg.retry({ delaySeconds: 30 })
        else {
          if (r.more) await env.BULK_QUEUE.send(m, { delaySeconds: 1 })
          msg.ack()
        }
      } else {
        const r = await vaultFor(env, m.tenant_id).bulkDispatch(m.tenant_id, m.batch_id, await platformOf(env, m.tenant_id))
        const moved = r.ok && r.value.issued + r.value.held + r.value.failed > 0
        if (!(r.ok && r.value.more && moved) && (await waits())) continue
        // Mengantar refused the stored key: read the current one back (once per 6 h) and go on only with a new one. Any
        // other stop waits for the open batch screen, which asks for the step again.
        const healed = r.ok && r.value.stopped === "KEY_REJECTED" ? await healRejectedKey(env, m.tenant_id, Date.now()).catch(() => null) : null
        const keyChanged = typeof healed === "object" && healed?.state === "synced" && healed.changed
        // A busy answer counts per row, so it continues as a new message: `retry()` would drop the batch after three.
        if (r.ok ? r.value.more && !r.value.busy && !moved : r.refused === "TENANT_NOT_READY") msg.retry({ delaySeconds: 30 })
        else {
          if (r.ok && (r.value.more || keyChanged)) await env.BULK_QUEUE.send(m, { delaySeconds: r.value.more ? 30 : 1 })
          msg.ack()
        }
      }
    } catch (e) {
      if (await waits().catch(() => false)) continue
      retryFailed(env, batch.queue, msg, 30, e)
    }
  }
}

/** The scheduled half of `bulkView`'s nudge: queues the lost steps of batches nobody has open. What it cannot move is counted by `healthSnapshot`. */
export async function resumeBulk(env: Env, tenantId: string): Promise<void> {
  const r = await vaultFor(env, tenantId).bulkResume(tenantId)
  if (r.ok) for (const b of r.value) await enqueue(env, { kind: b.kind, tenant_id: tenantId, batch_id: b.id })
}

/** Enqueue a step; a failed send is not fatal (the screen offers `Periksa lagi` / the next view re-enqueues). */
export async function enqueue(env: Env, m: BulkMessage): Promise<void> {
  try {
    await env.BULK_QUEUE.send(m)
  } catch {
    // Best effort; the batch stays in its state and can be nudged again.
  }
}
