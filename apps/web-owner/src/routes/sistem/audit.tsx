import { lazy, Suspense, useState, type FormEvent } from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { ScrollTextIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, SectionCard } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Field, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@shared/components/ui/select"
import { toast } from "@shared/components/ui/sonner"
import { formatDate, GeraiLink, ReloadButton } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { auditLines, type AuditDetail } from "../../lib/audit-detail"
import { AUDIT_PERIODS, auditFilters, auditPath, dayLong, wibDay, type AuditFilters, type AuditPeriod } from "../../lib/period"
import { totpRedirect } from "../../lib/step-up"
import { useApi } from "../../lib/use-api"

interface AuditRow { id: string; at: number; actor_type: string; actor_name: string | null; tenant_slug: string | null; action: string; target_type: string | null; reason: string | null; detail: AuditDetail | null }

// The calendar library is loaded only when dates are chosen.
const RangeCalendar = lazy(() => import("@shared/components/period-filter/inline-calendar").then((m) => ({ default: m.RangeCalendar })))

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
  "tenant.api": "API gerai diubah",
  "tenant.onboarding_retry": "Pendaftaran seller diulang",
  "tenant.registration_correct": "Data akun Mengantar diperbaiki pemilik",
  "tenant.dashboard.read": "Dashboard gerai dibuka",
  "tenant.ticket_counts.read": "Jumlah tiket gerai dibuka",
  "tenant.return_address.read": "Tujuan retur gerai dibuka",
  "tenant.contact_read": "Kontak pemilik gerai dibuka",
  "tenant.conditions_read": "Kondisi per gerai diperiksa",
  "tenant.sync_recheck": "Gerai disinkronkan ulang",
  "seller_key.rotate": "Rotasi kunci seller dijalankan",
  "seller_key.resolve": "Rotasi tertunda diperiksa",
  "seller_key.sync": "Pengambilan ulang kunci seller dijalankan",
  "pricing.rule_update": "Diskon gerai diubah",
  "pricing.rule_bulk_preset": "Aturan Diskon diterapkan ke gerai",
  "pricing.sync_from_mengantar": "Diskon ditarik dari Mengantar",
  "pricing.request_sent": "Permintaan ditandai sudah dikirim",
  "pricing.discount_recheck": "Diskon diverifikasi ulang",
  "pricing.base_discount_check": "Diskon dasar Mengantar dicek",
  "pricing.platform_policy_update": "Batas umum diskon diubah",
  "pricing.partner_schedule_update": "Aturan diskon ekspedisi diubah",
  "pricing.courier_policy_update": "Batas diskon ekspedisi diubah",
  "pricing.courier_policy_reset": "Batas ekspedisi dikembalikan ke default",
  "pricing.courier_policy_preset_apply": "Batas standar partner diterapkan",
  "platform.mengantar_config_updated": "Konfigurasi Mengantar diubah",
  "platform.mengantar_config_test": "Koneksi Mengantar diuji",
  "platform.health_recheck": "Sinyal sistem diperiksa ulang",
  "platform.alert_test": "Uji kirim peringatan",
  "email.lookup": "Email seseorang diperiksa",
  "email.release": "Blokir alamat email dibuka",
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
  { value: "pricing.", label: "Diskon ongkir" },
  { value: "seller_key.", label: "Kunci seller" },
  { value: "hostname.", label: "Domain mitra" },
  { value: "platform.", label: "Integrasi & kesehatan" },
  { value: "email.", label: "Email" },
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
      {label ? null : <span className="font-mono text-xs break-all text-muted-foreground">{code}</span>}
    </span>
  )
}

interface AuditPage { items: AuditRow[]; hasMore: boolean }

const PERIODS = [{ value: "", label: "Semua waktu" }, ...AUDIT_PERIODS, { value: "tanggal", label: "Pilih tanggal" }]

/** Opens what the row changed, under the row itself; a row that recorded nothing has no button. */
function Detail({ row }: { row: AuditRow }) {
  const [open, setOpen] = useState(false)
  if (!row.detail) return null
  return (
    <span className="flex flex-col items-start gap-1.5">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-ml-2.5 h-11 px-2.5 text-primary md:h-8"
        aria-expanded={open}
        aria-label={`${open ? "Tutup rincian" : "Lihat rincian"}: ${ACTION_LABEL[row.action] ?? row.action}`}
        onClick={() => setOpen(!open)}
      >
        {open ? "Tutup rincian" : "Lihat rincian"}
      </Button>
      {open ? (
        <span className="flex max-w-xl flex-col gap-0.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm whitespace-normal break-words text-slate-800 tabular-nums">
          {auditLines(row.detail).map((l, i) => <span key={i}>{l}</span>)}
        </span>
      ) : null}
    </span>
  )
}

export function AuditLog() {
  const { aksi, gerai, periode, dari, sampai } = useSearch({ strict: false }) as AuditFilters
  // The form is a draft of the URL; the key restarts it when a link or `Terapkan` changed the URL.
  return <AuditView key={JSON.stringify([aksi, gerai, periode, dari, sampai])} filters={{ aksi, gerai, periode, dari, sampai }} />
}

function AuditView({ filters }: { filters: AuditFilters }) {
  const navigate = useNavigate()
  const [now] = useState(() => Date.now())
  const today = wibDay(now)
  const [action, setAction] = useState(filters.aksi ?? "")
  const [tenant, setTenant] = useState(filters.gerai ?? "")
  const [badTenant, setBadTenant] = useState(false)
  const [period, setPeriod] = useState<string>(filters.dari ? "tanggal" : (filters.periode ?? ""))
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({ from: filters.dari ?? null, to: filters.sampai ?? null })
  // Folded again once applied: the field and the line under it name the days.
  const [picking, setPicking] = useState(false)
  const path = auditPath(filters, now)
  const back = () => totpRedirect(window.location.pathname + window.location.search)
  const { data, error, errorCode, loading, refreshing, reload } = useApi<AuditPage>(path)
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
      if (e instanceof ApiError && e.body.code === "TOTP_RECENT_REQUIRED") return back()
      toast.error(e instanceof ApiError ? e.body.message : "Catatan yang lebih lama gagal dimuat. Coba lagi.")
    } finally {
      setLoadingOlder(false)
    }
  }
  const needsTotp = errorCode === "TOTP_RECENT_REQUIRED"
  const dated = period === "tanggal"
  const incomplete = dated && !range.from
  const hasActiveFilters = Boolean(filters.aksi || filters.gerai || filters.periode || filters.dari || filters.sampai)
  function apply(e: FormEvent) {
    e.preventDefault()
    if (incomplete) return
    const next: AuditFilters = auditFilters({
      aksi: action || undefined,
      gerai: tenant.trim().toLowerCase() || undefined,
      periode: dated ? undefined : ((period || undefined) as AuditPeriod | undefined),
      dari: dated ? range.from! : undefined,
      sampai: dated ? (range.to ?? range.from!) : undefined,
    })
    // The URL would drop such an address and the list would silently show every gerai.
    const bad = tenant.trim() !== "" && !next.gerai
    setBadTenant(bad)
    if (bad) return
    setPicking(false)
    if (auditPath(next, now) === path) reload()
    else void navigate({ to: "/sistem", search: { tab: "audit", ...next } })
  }
  function clearFilters() {
    void navigate({ to: "/sistem", search: { tab: "audit" } })
  }
  return (
    <SectionCard id="log-audit" icon={ScrollTextIcon} title="Log audit" action={<ReloadButton size="sm" loading={loading || refreshing} onClick={reload} />} flush>
      <div className="border-b border-slate-100 p-4 md:p-5">
        <form onSubmit={apply} className="grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] items-end gap-3" role="search">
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
          <Field data-invalid={badTenant || undefined}>
            <FieldLabel htmlFor="f-gerai">Alamat gerai</FieldLabel>
            <Input id="f-gerai" value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="berkahjaya" aria-invalid={badTenant || undefined} />
            {badTenant ? <FieldError>Isi alamat gerai saja, misalnya berkahjaya.</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="f-periode">Periode</FieldLabel>
            <Select items={PERIODS} value={period} onValueChange={(v) => { setPeriod(v ?? ""); setPicking(v === "tanggal") }}>
              <SelectTrigger id="f-periode" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>{PERIODS.map((p) => <SelectItem key={p.value || "semua"} value={p.value}>{p.label}</SelectItem>)}</SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Button type="submit" variant="outline" disabled={incomplete}>Terapkan</Button>
          {dated ? (
            <div className="col-span-full flex flex-col items-start gap-2">
              <p className="flex flex-wrap items-center gap-x-3 text-sm tabular-nums">
                <span role="status">{range.from ? `${dayLong(range.from)}${range.to && range.to !== range.from ? ` sampai ${dayLong(range.to)}` : ""}` : "Pilih satu tanggal, atau tanggal awal dan akhir."}</span>
                {picking ? null : <Button type="button" variant="ghost" size="sm" className="h-11 text-primary md:h-8" onClick={() => setPicking(true)}>Ubah tanggal</Button>}
              </p>
              {picking ? <Suspense fallback={<LoadingState label="Memuat kalender" />}><RangeCalendar from={range.from} to={range.to} max={today} onChange={(from, to) => setRange({ from, to })} /></Suspense> : null}
            </div>
          ) : null}
        </form>
      </div>
      {loading ? (
        <div className="p-4 md:p-5"><LoadingState label="Memuat log audit" /></div>
      ) : error ? (
        <div className="p-4 md:p-5">
          {needsTotp ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm">Melihat log audit butuh verifikasi TOTP terbaru.</p>
              <Button onClick={back}>Verifikasi TOTP</Button>
            </div>
          ) : (
            <ErrorState message={error} onRetry={reload} />
          )}
        </div>
      ) : !items.length ? (
        <EmptyState
          icon={ScrollTextIcon}
          title="Tidak ada catatan pada periode ini."
          body="Ubah filter atau pilih periode yang lebih panjang."
          action={hasActiveFilters ? <Button type="button" variant="outline" onClick={clearFilters}>Hapus Filter</Button> : undefined}
        />
      ) : (
        <DataTableShell
          bare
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
            { key: "aksi", header: "Aksi", wrap: true, className: "max-w-48 @[56rem]:max-w-xs whitespace-normal", cell: (a) => <><ActionCell code={a.action} />{reasonText(a) ? <span className="block text-xs text-muted-foreground @[56rem]:hidden">“{reasonText(a)}”</span> : null}<Detail row={a} /></> },
            { key: "pelaku", header: "Pelaku", cell: actorText },
            { key: "gerai", header: "Gerai", cell: (a) => (a.tenant_slug ? <GeraiLink slug={a.tenant_slug} name={a.tenant_slug} /> : "—") },
            { key: "alasan", header: "Alasan", wrap: true, wide: true, cell: (a) => <span className="block max-w-xs whitespace-normal break-words text-muted-foreground">{reasonText(a) ?? "—"}</span> },
            { key: "waktu", header: "Waktu", align: "right", cell: (a) => <span className="text-muted-foreground tabular-nums">{formatDate(a.at)}</span> },
          ]}
          mobile={(a) => (
            <div className="flex flex-col gap-1 text-sm">
              <ActionCell code={a.action} />
              <span className="text-xs text-muted-foreground tabular-nums">{formatDate(a.at)} · {actorText(a)}{reasonText(a) ? ` · “${reasonText(a)}”` : ""}</span>
              {a.tenant_slug ? <GeraiLink slug={a.tenant_slug} name={a.tenant_slug} /> : null}
              <Detail row={a} />
            </div>
          )}
        />
      )}
    </SectionCard>
  )
}
