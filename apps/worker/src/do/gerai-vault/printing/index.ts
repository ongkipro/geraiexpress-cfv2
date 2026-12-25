// Printing (TASK-306, visual 05): the label data, the print record and the list behind `Cetak Resi Massal`.
import { latestQuote, type DispatchError } from "../dispatch"
import { noResi } from "../dispatch/cause"
import { DEFAULT_UNBOXING_REMARK } from "../settings"
import type { LabelData, LabelFormat } from "@gx/thermal-print"
import { labelDataFrom } from "../../../labels/build"
import { readShipment } from "../status"
import type { VaultHost } from "../core/host"

/** Print settings for this gerai (default format, unboxing remark). */
export function printSettings(sql: SqlStorage): { format: LabelFormat; remark: string } {
  const r = sql.exec<{ default_label_format: LabelFormat; unboxing_remark_text: string }>("SELECT default_label_format, unboxing_remark_text FROM tenant_settings LIMIT 1").toArray()[0]
  return { format: r?.default_label_format ?? "label_10x15_with_stub", remark: r?.unboxing_remark_text ?? DEFAULT_UNBOXING_REMARK }
}

/**
 * Label data for issued INVs and a print record: the first print sets `first_printed_at`; any later print needs a
 * reason (audited). Shipments without an AWB (unpaid hold, draft, cancelled) are refused per slug, and so is an issued one
 * the courier cancelled: no courier accepts that parcel. Its paid proof stays printable.
 * `proof`: data for the sender's stub/receipt only (visual 05 §4). It needs a paid INV, is never counted
 * as a print and asks no reason; a recorded one leaves an audit row with the actor and the INV.
 */
export function preparePrint(host: VaultHost, tenantId: string, p: { slugs: string[]; reason?: string; actorId: string; trackingHost: string; record: boolean; proof?: boolean }): { ok: true; value: { items: LabelData[]; refused: Array<{ slug: string; code: string; message: string }> } } | { ok: false; error: DispatchError } {
  if (p.slugs.length === 0 || p.slugs.length > 50) return { ok: false, error: { status: 422, code: "BULK_LIMIT", message: "Pilih 1 sampai 50 kiriman untuk dicetak." } }
  const { sql } = host.storage
  const record = p.record && !p.proof
  const settings = sql.exec<{ unboxing_remark_text: string }>("SELECT unboxing_remark_text FROM tenant_settings LIMIT 1").toArray()[0]
  const remark = settings?.unboxing_remark_text ?? DEFAULT_UNBOXING_REMARK
  const now = Date.now()
  const items: LabelData[] = []
  const out: Array<{ slug: string; code: string; message: string }> = []
  const reason = (p.reason ?? "").trim()
  const reprints = p.slugs.filter((slug) => (sql.exec<{ print_count: number }>("SELECT print_count FROM shipments WHERE slug = ?", slug).toArray()[0]?.print_count ?? 0) > 0)
  if (record && reprints.length && (reason.length < 3 || reason.length > 200)) return { ok: false, error: { status: 422, code: "REPRINT_REASON_REQUIRED", message: "Kiriman ini sudah pernah dicetak. Tulis alasan cetak ulang.", fields: { reason: "Wajib untuk cetak ulang." } } }
  host.storage.transactionSync(() => {
    for (const slug of p.slugs) {
      const s = readShipment(sql, slug) as unknown as Record<string, SqlStorageValue> | null
      if (!s) {
        out.push({ slug, code: "SHIPMENT_NOT_FOUND", message: "Kiriman tidak ditemukan." })
        continue
      }
      if (s.dispatch_state !== "issued" || !s.awb_number) {
        out.push({ slug, code: "NO_AWB", message: noResi(sql, slug)?.message ?? (s.dispatch_state === "cancelled" ? "Kiriman ini sudah dibatalkan." : "Label hanya bisa dicetak setelah resi terbit.") })
        continue
      }
      if (!p.proof && s.provider_status === "cancelled") {
        out.push({ slug, code: "CANCELLED", message: "Kiriman sudah dibatalkan, resi tidak bisa dicetak." })
        continue
      }
      if (p.proof && s.counter_payment_status !== "paid") {
        out.push({ slug, code: "PROOF_NOT_PAID", message: "Bukti bayar hanya bisa dicetak setelah kiriman ditandai lunas." })
        continue
      }
      const pay = sql.exec<Record<string, SqlStorageValue>>("SELECT * FROM counter_receipts WHERE shipment_slug = ? AND event = 'mark_paid' ORDER BY created_at DESC LIMIT 1", slug).toArray()[0] ?? null
      const reprint = p.proof || Number(s.print_count ?? 0) > 0
      const d = labelDataFrom(s, { quote: (latestQuote(sql, slug) as unknown as Record<string, SqlStorageValue>) ?? null, lastPayment: pay, remark, trackingHost: p.trackingHost, now, reprint })
      if (!d) {
        out.push({ slug, code: "LABEL_DATA_MISSING", message: "Data label belum lengkap." })
        continue
      }
      items.push(d)
      if (record) {
        sql.exec("UPDATE shipments SET print_count = print_count + 1, first_printed_at = COALESCE(first_printed_at, ?), updated_at = ? WHERE slug = ?", now, now, slug)
        if (reprint) host.audit(tenantId, now, "user", p.actorId, "label.reprint", { slug, reason })
      } else if (p.record && p.proof) host.audit(tenantId, now, "user", p.actorId, "label.proof_reprint", { slug })
    }
  })
  return { ok: true, value: { items, refused: out } }
}

/**
 * INVs for `Cetak Resi Massal`: issued and not cancelled by the courier, newest first, at most 200 listed; `total` counts every match so the page can
 * say when the list is cut. `pick` (the Kiriman bulk bar) are INVs asked for by name: first, outside filters and cap.
 */
export function printableList(sql: SqlStorage, f: { status: "belum" | "sudah" | "semua"; courier?: string | null; fromMs?: number | null; toMs?: number | null; pick?: string[] }): { items: Array<{ slug: string; awb: string; courier: string; recipient: string; print_count: number; issued_at: number }>; total: number } {
  const ready = "dispatch_state = 'issued' AND awb_number IS NOT NULL AND COALESCE(provider_status, '') != 'cancelled'"
  const where = [ready]
  const params: SqlStorageValue[] = []
  if (f.status !== "semua") where.push(f.status === "belum" ? "print_count = 0" : "print_count > 0")
  if (f.courier) {
    where.push("courier_code = ?")
    params.push(f.courier)
  }
  if (f.fromMs != null && f.toMs != null) {
    where.push("issued_at >= ? AND issued_at < ?")
    params.push(f.fromMs, f.toMs)
  }
  type R = { slug: string; awb_number: string; courier_code: string; true_recipient_json: string | null; print_count: number; issued_at: number }
  const read = (w: string, limit: number, p: SqlStorageValue[]) => sql.exec<R>(`SELECT slug, awb_number, courier_code, true_recipient_json, print_count, issued_at FROM shipments WHERE ${w} ORDER BY issued_at DESC LIMIT ${limit}`, ...p).toArray()
  const pick = [...new Set(f.pick ?? [])].slice(0, 50)
  const picked = pick.length ? read(`${ready} AND slug IN (${pick.map(() => "?").join(",")})`, 50, pick) : []
  const first = new Set(picked.map((r) => r.slug))
  const rows = [...picked, ...read(where.join(" AND "), 200, params).filter((r) => !first.has(r.slug))]
  const total = sql.exec<{ c: number }>(`SELECT COUNT(*) AS c FROM shipments WHERE ${where.join(" AND ")}`, ...params).one().c
  return { total, items: rows.map((r) => ({ slug: r.slug, awb: r.awb_number, courier: r.courier_code, recipient: r.true_recipient_json ? (JSON.parse(r.true_recipient_json) as { name: string }).name : "—", print_count: r.print_count, issued_at: r.issued_at })) }
}
