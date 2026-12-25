import { useState } from "react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { Button } from "@shared/components/ui/button"
import { Field, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@shared/components/ui/select"
import { toast } from "@shared/components/ui/sonner"
import { EmptyBlock, ErrorBlock, formatDate, LoadingBlock, ReloadButton, Section } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { totpRedirect } from "../../lib/step-up"
import { useApi } from "../../lib/use-api"

interface AuditRow { id: string; at: number; actor_type: string; actor_name: string | null; tenant_slug: string | null; action: string; target_type: string | null; reason: string | null }

// Known audit action codes in operator words; the code stays as small secondary text. Unknown codes show the code only.
const ACTION_LABEL: Record<string, string> = {
  "super_admin.bootstrap": "Super Admin pertama dibuat",
  "super_admin.enrol": "Super Admin ditambahkan",
  "super_admin.disable": "Akses Super Admin dicabut",
  "super_admin.totp_reset": "TOTP admin direset",
  "super_admin.totp_rotated": "Autentikator diganti",
  "super_admin.recovery_codes_regenerate": "Kode pemulihan dibuat",
  "super_admin.recovery_code_used": "Masuk dengan kode pemulihan",
  "super_admin.profile_updated": "Profil admin diubah",
  "super_admin.password_changed": "Kata sandi diubah",
  "super_admin.email_changed": "Email admin diubah",
  "super_admin.session_revoked": "Sesi dikeluarkan",
  "admin.risk_review_grant": "Izin radar risiko diberikan",
  "admin.risk_review_revoke": "Izin radar risiko dicabut",
  "audit.read": "Log audit dibuka",
  "risk.read": "Radar risiko COD dicari",
  "application.read": "Detail pengajuan dibuka",
  "tenant.approve": "Pengajuan gerai disetujui",
  "tenant.reject": "Pengajuan gerai ditolak",
  "tenant.suspend": "Gerai dibekukan",
  "tenant.unsuspend": "Gerai diaktifkan kembali",
  "tenant.masking": "Izin masking diubah",
  "tenant.custom_domain": "Izin domain sendiri diubah",
  "tenant.onboarding_retry": "Pendaftaran seller diulang",
  "tenant.registration_correct": "Data akun Mengantar diperbaiki pemilik",
  "tenant.ticket_counts.read": "Jumlah tiket gerai dibuka",
  "tenant.sync_recheck": "Gerai disinkronkan ulang",
  "seller_key.rotate": "Rotasi kunci seller dijalankan",
  "seller_key.resolve": "Rotasi tertunda diperiksa",
  "seller_key.sync": "Pengambilan ulang kunci seller dijalankan",
  "pricing.rule_update": "Diskon gerai diubah",
  "pricing.rule_bulk_preset": "Target kebijakan diterapkan ke gerai",
  "pricing.sync_from_mengantar": "Diskon ditarik dari Mengantar",
  "pricing.request_sent": "Permintaan ditandai sudah dikirim",
  "pricing.discount_recheck": "Diskon diverifikasi ulang",
  "pricing.base_discount_check": "Diskon dasar Mengantar dicek",
  "pricing.platform_policy_update": "Kebijakan default platform diubah",
  "pricing.partner_schedule_update": "Jadwal master partner diubah",
  "pricing.courier_policy_update": "Batas diskon ekspedisi diubah",
  "pricing.courier_policy_reset": "Batas ekspedisi dikembalikan ke default",
  "pricing.courier_policy_preset_apply": "Batas standar partner diterapkan",
  "platform.mengantar_config_updated": "Konfigurasi Mengantar diubah",
  "platform.mengantar_config_test": "Koneksi Mengantar diuji",
  "platform.health_recheck": "Sinyal sistem diperiksa ulang",
  "legal_profile.update": "Profil perusahaan diubah",
  "hostname.recheck": "Domain diperiksa ulang",
  "hostname.delete": "Domain dihapus",
  "finance.fanout": "Sinkron keuangan dijadwalkan",
}
// Filter choices = action-code prefixes (`GET /sistem/audit?action=` is a prefix match).
const ACTION_GROUPS = [
  { value: "", label: "Semua aksi" },
  { value: "super_admin.", label: "Akun Super Admin" },
  { value: "admin.", label: "Izin admin" },
  { value: "tenant.", label: "Gerai" },
  { value: "pricing.", label: "Tarif & diskon" },
  { value: "seller_key.", label: "Kunci seller" },
  { value: "hostname.", label: "Domain mitra" },
  { value: "platform.", label: "Integrasi & kesehatan" },
  { value: "legal_profile.", label: "Profil perusahaan" },
  { value: "finance.", label: "Sinkron keuangan" },
  { value: "audit.", label: "Log audit dibuka" },
  { value: "risk.", label: "Radar risiko COD" },
]
// Groups first, then every known action: the page opens with the newest 50 of a prefix, so a rare action has its own filter.
const ACTION_FILTERS = [...ACTION_GROUPS, ...Object.entries(ACTION_LABEL).map(([value, label]) => ({ value, label }))]
const ACTOR_LABEL: Record<string, string> = { system: "Sistem", super_admin: "Super Admin", user: "Pengguna gerai" }
// Rows written before the bootstrap reason was localised at its source (ops/bootstrap-admin.ts).
const actorText = (a: AuditRow) => a.actor_name ?? ACTOR_LABEL[a.actor_type] ?? "Pelaku lain"
const reasonText = (a: AuditRow) => (a.reason === "first Super Admin" ? "Super Admin pertama (bootstrap)" : a.reason || null)
function ActionCell({ code }: { code: string }) {
  const label = ACTION_LABEL[code]
  return (
    <span className="flex min-w-0 flex-col">
      {label ? <span className="font-medium">{label}</span> : null}
      <span className="font-mono text-xs text-muted-foreground">{code}</span>
    </span>
  )
}

interface AuditPage { items: AuditRow[]; hasMore: boolean }

export function AuditLog() {
  const [action, setAction] = useState("")
  const [tenant, setTenant] = useState("")
  const [path, setPath] = useState("/sistem/audit")
  const { data, error, errorCode, loading, reload } = useApi<AuditPage>(path)
  // Older pages belong to the first page they continue; a reload or another filter starts over.
  const [older, setOlder] = useState<{ first: AuditPage; items: AuditRow[]; hasMore: boolean } | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const rest = older && older.first === data ? older : null
  const items = [...(data?.items ?? []), ...(rest?.items ?? [])]
  const hasMore = rest ? rest.hasMore : (data?.hasMore ?? false)
  async function loadOlder() {
    const last = items.at(-1)
    if (!data || !last || loadingOlder) return
    setLoadingOlder(true)
    try {
      const page = await api<AuditPage>(`${path}${path.includes("?") ? "&" : "?"}before=${last.at}&before_id=${encodeURIComponent(last.id)}`)
      setOlder({ first: data, items: [...(rest?.items ?? []), ...page.items], hasMore: page.hasMore })
    } catch (e) {
      if (e instanceof ApiError && e.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect("/sistem?tab=audit")
      toast.error(e instanceof ApiError ? e.body.message : "Catatan yang lebih lama gagal dimuat. Coba lagi.")
    } finally {
      setLoadingOlder(false)
    }
  }
  const needsTotp = errorCode === "TOTP_RECENT_REQUIRED"
  return (
    <Section title="Log audit" aside={<ReloadButton size="sm" onClick={reload} />}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const nextPath = `/sistem/audit?action=${encodeURIComponent(action.trim())}&tenant=${encodeURIComponent(tenant.trim())}`
          if (nextPath === path) reload()
          else setPath(nextPath)
        }}
        className="mb-4 grid gap-3 sm:grid-cols-3 sm:items-end"
        role="search"
      >
        <Field>
          <FieldLabel htmlFor="f-aksi">Jenis aksi</FieldLabel>
          <Select items={ACTION_FILTERS} value={action} onValueChange={(v) => setAction(v ?? "")}>
            <SelectTrigger id="f-aksi" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {ACTION_GROUPS.map((g) => <SelectItem key={g.value || "semua"} value={g.value}>{g.label}</SelectItem>)}
              </SelectGroup>
              <SelectGroup>
                {Object.entries(ACTION_LABEL).map(([code, label]) => <SelectItem key={code} value={code}>{label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field><FieldLabel htmlFor="f-gerai">Alamat gerai</FieldLabel><Input id="f-gerai" value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="berkahjaya" /></Field>
        <Button type="submit" variant="outline">Terapkan</Button>
      </form>
      {loading ? <LoadingBlock /> : error ? (
        needsTotp ? <div className="flex flex-col items-start gap-3"><p className="text-sm">Melihat log audit butuh verifikasi TOTP terbaru.</p><Button onClick={() => totpRedirect("/sistem?tab=audit")}>Verifikasi TOTP</Button></div> : <ErrorBlock message={error} onRetry={reload} />
      ) : !items.length ? (
        <EmptyBlock title="Tidak ada catatan" body="Coba ubah filter." />
      ) : (
        <DataTableShell
          caption="Log audit"
          rows={items}
          footer={
            <>
              <span>{hasMore ? `${items.length} catatan terbaru ditampilkan.` : `Semua ${items.length} catatan sudah ditampilkan.`}</span>
              {hasMore ? <Button type="button" variant="outline" size="sm" onClick={() => void loadOlder()} disabled={loadingOlder}>{loadingOlder ? "Memuat…" : "Muat yang lebih lama"}</Button> : null}
            </>
          }
          rowKey={(a) => a.id}
          columns={[
            { key: "aksi", header: "Aksi", cell: (a) => <ActionCell code={a.action} /> },
            { key: "pelaku", header: "Pelaku", cell: actorText },
            { key: "gerai", header: "Gerai", cell: (a) => a.tenant_slug ?? "—" },
            { key: "alasan", header: "Alasan", cell: (a) => <span className="block max-w-xs whitespace-normal break-words text-muted-foreground">{reasonText(a) ?? "—"}</span>, wide: true },
            { key: "waktu", header: "Waktu", align: "right", cell: (a) => <span className="text-muted-foreground">{formatDate(a.at)}</span> },
          ]}
          mobile={(a) => (
            <div className="flex flex-col gap-1 text-sm">
              <span className="flex flex-wrap justify-between gap-2"><ActionCell code={a.action} /><span className="text-xs text-muted-foreground tabular-nums">{formatDate(a.at)}</span></span>
              <span className="text-xs text-muted-foreground">{actorText(a)}{a.tenant_slug ? ` · ${a.tenant_slug}` : ""}{reasonText(a) ? ` · “${reasonText(a)}”` : ""}</span>
            </div>
          )}
        />
      )}
    </Section>
  )
}
