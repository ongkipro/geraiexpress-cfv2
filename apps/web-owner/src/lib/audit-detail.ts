// `detail` of a `GET /sistem/audit` row (allowlisted by the server) in operator words.
export type AuditValue = string | number | boolean | null
export interface AuditDetail {
  changes: Array<{ key: string; name?: string; from?: AuditValue; to: AuditValue; unit: "bps" | "menit" | "teks" }>
  more: number
  fields: string[]
  facts: Array<{ key: string; value: AuditValue }>
}

// The plain gerai discount needs no word of its own: `JNE Reguler: 25% menjadi 22%`.
const CHANGE: Record<string, string> = {
  assignedBps: "",
  cashbackBps: "cashback",
  defaultBps: "diskon default",
  minBps: "batas bawah",
  maxBps: "batas atas",
  applySlaMinutes: "batas waktu penerapan",
  masterDiscountBps: "diskon Mengantar",
  extraPromoBps: "promo ekstra",
  platformMarginBps: "margin GeraiExpress",
  targetGeraiBps: "diskon gerai",
}
const FACT: Record<string, string> = {
  updated: "Diubah",
  unchanged: "Tidak berubah",
  total: "Total",
  synced: "Disamakan",
  skipped: "Dilewati",
  tenants: "Gerai dibaca",
  observed: "Diskon terbaca",
  unread: "Belum terbaca",
  routes: "Rute dicek",
  services: "Layanan dicek",
  changed: "Berubah",
  ok: "Berhasil",
  state: "Hasil",
  code: "Kode",
  outcome: "Hasil",
  enabled: "Diizinkan",
  quota: "Kuota harian",
  onboardingState: "Status akun seller",
  financeSync: "Sinkron keuangan",
  domainsChecked: "Domain diperiksa",
  refused: "Ditolak Mengantar",
  emailChanged: "Email diubah",
  phoneChanged: "Nomor diubah",
  webhookUrlChanged: "URL webhook berubah",
  webhookSecretReset: "Webhook Secret perlu disalin ulang",
  checked: "Domain diperiksa",
  enqueued: "Gerai dijadwalkan",
  remaining: "Sisa kode pemulihan",
  resetTotp: "TOTP direset",
  action: "Jenis aksi",
  tenant: "Gerai",
  dari: "Dari",
  sampai: "Sampai",
}
const VALUE: Record<string, string> = {
  sent: "terkirim",
  failed: "gagal",
  suppressed: "belum 30 menit",
  not_configured: "webhook belum dipasang",
  deleted: "dihapus",
  rotated: "diganti",
  unknown: "belum pasti",
  synced: "tersimpan",
  restricted: "masih dibatasi",
  queued: "dijadwalkan",
}
const value = (key: string, v: AuditValue): string =>
  v === null ? (key === "quota" ? "tanpa batas" : "kosong") : typeof v === "boolean" ? (v ? "ya" : "tidak") : typeof v === "number" ? v.toLocaleString("id-ID") : (VALUE[v] ?? v)
const measured = (v: AuditValue, unit: string): string =>
  v === null ? "belum ada" : typeof v !== "number" ? String(v) : unit === "bps" ? `${(v / 100).toLocaleString("id-ID")}%` : unit === "menit" ? `${v.toLocaleString("id-ID")} menit` : v.toLocaleString("id-ID")

/** One line per change, the names of changed fields, then the outcome. */
export function auditLines(d: AuditDetail): string[] {
  const lines = d.changes.map((c) => {
    const what = [c.name, CHANGE[c.key] ?? c.key].filter(Boolean).join(", ") || "Diskon"
    return `${what[0]!.toUpperCase()}${what.slice(1)}: ${c.from === undefined ? "menjadi" : `${measured(c.from, c.unit)} menjadi`} ${measured(c.to, c.unit)}`
  })
  if (d.more) lines.push(`dan ${d.more.toLocaleString("id-ID")} lainnya`)
  if (d.fields.length) lines.push(`Isian yang diubah: ${d.fields.join(", ")}`)
  return [...lines, ...d.facts.map((f) => `${FACT[f.key] ?? f.key}: ${value(f.key, f.value)}`)]
}
