import { useEffect, useState, type FormEvent } from "react"
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { rememberOpsStatus, type OpsIcon } from "@shared/components/admin/operational-status"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { Button } from "@shared/components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@shared/components/ui/select"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { EmptyBlock, ErrorBlock, formatDate, LoadingBlock, ONBOARDING_LABEL, PageHead, RecheckButton, ReloadButton, Section, StatusChip } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { useApi } from "../../lib/use-api"
import { loadOwnerOps, OWNER_OPS_KEY } from "../../lib/ops-status"
import { Textarea } from "@shared/components/ui/textarea"
import { ReasonAction } from "../../components/reason-dialog"
import { stepUp } from "../../lib/step-up"

// Super Admin `Sistem & Audit` (visual 07 §3.3): integration & relay health, Mengantar Partner API config, audit log, admin access, company profile.
type Tab = "kesehatan" | "mengantar" | "audit" | "admin" | "profil"

const EMAIL_STATE: Record<string, string> = { queued: "antre", sending: "sedang dikirim", sent: "terkirim", failed: "gagal", expired: "kedaluwarsa", suppressed: "diblokir penerima" }

// Reads only; a form uses `stepUp`, which also says on return that nothing was saved.
const totpRedirect = (back: string) => window.location.assign(`/totp?mode=required&kembali=${encodeURIComponent(back)}`)

export function SistemPage() {
  const { tab } = useSearch({ strict: false }) as { tab?: Tab }
  const navigate = useNavigate()
  const current: Tab = tab ?? "kesehatan"
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHead title="Sistem & Audit" description="Kesehatan integrasi, konfigurasi Mengantar API, log audit, daftar admin, dan profil perusahaan." />
      <Tabs value={current} onValueChange={(v) => navigate({ to: "/sistem", search: v === "kesehatan" ? {} : { tab: v as Exclude<Tab, "kesehatan"> } })} className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <TabsList aria-label="Bagian sistem" className="w-full md:w-max md:max-w-none">
            <TabsTrigger value="kesehatan">Kesehatan & Relay</TabsTrigger>
            <TabsTrigger value="mengantar">Integrasi Mengantar</TabsTrigger>
            <TabsTrigger value="audit">Log Audit</TabsTrigger>
            <TabsTrigger value="admin">Akses Admin</TabsTrigger>
            <TabsTrigger value="profil">Profil Perusahaan</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
      {current === "kesehatan" ? <Health /> : current === "mengantar" ? <MengantarConfig /> : current === "audit" ? <AuditLog /> : current === "admin" ? <Admins /> : <Profile />}
    </div>
  )
}

interface Signal { id: string; title: string; state: "healthy" | "attention" | "degraded" | "unknown"; detail: string; lastAt: number | null }
interface HealthData {
  relay: { transport: string; reachable: boolean | null; latencyMs: number | null }
  partnerQuota: { minute: number; day: number } | null
  partnerLimits: { perMinute: number; registrationsPerDay: number }
  onboarding: Array<{ onboarding_state: string; n: number }>
  email: Array<{ state: string; n: number }>
  tenantsInRecovery: number
  signals: Signal[]
  overall: { tone: "healthy" | "problem"; title: string; checkedAt: number }
  icon: OpsIcon
}
const SIG: Record<Signal["state"], { tone: "safe" | "warn" | "danger" | "muted"; label: string }> = { healthy: { tone: "safe", label: "Sehat" }, attention: { tone: "warn", label: "Perlu ditindaklanjuti" }, degraded: { tone: "danger", label: "Perlu dicek" }, unknown: { tone: "muted", label: "Belum ada data" } }

// `Kesehatan & Relay` (DEC-244, AdsBookCMS OperationalStatus): verdict banner + `Periksa Ulang Semua Sinyal` (runs the
// operator checks now and refreshes the topbar icon), seven signal cards, and the counters the cards do not already
// state. Seller key rotation lives on the gerai detail page (fixed tenant).
function Health() {
  const { data, error, loading, reload } = useApi<HealthData>("/sistem/kesehatan")
  const [fresh, setFresh] = useState<HealthData | null>(null)
  const d = fresh ?? data
  useEffect(() => {
    if (data?.icon) rememberOpsStatus(OWNER_OPS_KEY, data.icon)
  }, [data])
  if (loading && !d) return <LoadingBlock />
  if ((error || !data) && !d) return <ErrorBlock message={error ?? "Gagal memuat."} onRetry={reload} />
  const h = d!
  const problem = h.overall.tone === "problem"
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <section aria-labelledby="sys-verdict" className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 md:p-5 ${problem ? "border-rose-200 bg-rose-50/60" : "border-emerald-200 bg-emerald-50/60"}`}>
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full ${problem ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}`}>{problem ? <TriangleAlertIcon className="size-5" /> : <CircleCheckIcon className="size-5" />}</span>
          <div className="flex min-w-0 flex-col gap-1">
            <h2 id="sys-verdict" className="text-base font-semibold text-slate-950">{h.overall.title}</h2>
            <p className="text-xs text-muted-foreground">Diperiksa {formatDate(h.overall.checkedAt)}</p>
          </div>
        </div>
        <RecheckButton
          label="Periksa Ulang Semua Sinyal"
          path="/sistem/kesehatan/periksa"
          onDone={(x) => {
            const v = x as HealthData
            setFresh(v)
            rememberOpsStatus(OWNER_OPS_KEY, v.icon)
          }}
          done={(x) => ((x as HealthData).overall.tone === "problem" || (x as HealthData).signals.some((g) => g.state === "attention") ? `Selesai: ${(x as HealthData).overall.title}.` : "Selesai: semua sinyal sehat.")}
        />
      </section>
      <div className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
        {h.signals.map((x) => (
          <article key={x.id} aria-labelledby={`sig-${x.id}`} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 md:p-5">
            <div className="flex items-start justify-between gap-2"><h3 id={`sig-${x.id}`} className="text-sm font-semibold text-slate-950">{x.title}</h3><StatusChip tone={SIG[x.state].tone}>{SIG[x.state].label}</StatusChip></div>
            <p className="text-sm text-slate-700">{x.detail}</p>
            {x.id === "antrean" && x.state === "degraded" ? <Link to="/pengawasan" className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-0">Lihat antrean per gerai</Link> : null}
            {x.id === "diskon" && x.state === "attention" ? <Link to="/tarif" search={{ tab: "permintaan" }} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-0">Buka Tarif › Permintaan</Link> : null}
            {x.lastAt ? <p className="mt-auto text-xs text-muted-foreground">Terakhir {formatDate(x.lastAt)}</p> : null}
          </article>
        ))}
      </div>
      {/* Only figures the signal cards above do not already state (route, recovery count and sent/failed email are there). */}
      <Section title="Rincian kuota & antrean">
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Kuota Partner API menit ini</dt><dd className="tabular-nums">{h.partnerQuota?.minute ?? "—"} / {h.partnerLimits.perMinute}</dd></div>
          <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Pendaftaran seller hari ini</dt><dd className="tabular-nums">{h.partnerQuota?.day ?? "—"} / {h.partnerLimits.registrationsPerDay}</dd></div>
          {h.onboarding.map((o) => (
            <div key={o.onboarding_state} className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Seller: {ONBOARDING_LABEL[o.onboarding_state]?.label ?? "status lain"}</dt><dd className="tabular-nums">{o.n}</dd></div>
          ))}
          {h.email.filter((e) => e.state !== "sent" && e.state !== "failed").map((e) => (
            <div key={e.state} className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Email 7 hari: {EMAIL_STATE[e.state] ?? "status lain"}</dt><dd className="tabular-nums">{e.n}</dd></div>
          ))}
        </dl>
      </Section>
      <p className="text-sm text-muted-foreground">Rotasi kunci seller dilakukan dari Gerai › Direktori Gerai › detail gerai › Koneksi Mengantar, supaya gerainya tidak salah ketik.</p>
    </div>
  )
}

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

function AuditLog() {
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

interface AdminRow { user_id: string; name: string; email: string; totp_state: string; status: string; risk_review: number }

function AdminActions({ a, onDone }: { a: AdminRow; onDone: () => void }) {
  const target = `${a.name} (${a.email})`
  const id = encodeURIComponent(a.user_id)
  if (a.status !== "active") return <ReasonAction label="Aktifkan kembali" confirmLabel="Aktifkan" variant="outline" path="/admins" extra={{ email: a.email }} onDone={onDone} target={target} hint="Akses konsol dibuka lagi dengan TOTP dan izin radar risiko yang terakhir berlaku." />
  return (
    <span className="flex flex-wrap gap-2">
      <ReasonAction label="Reset TOTP" confirmLabel="Reset TOTP" variant="outline" path={`/admins/${id}/totp-reset`} onDone={onDone} target={target} hint="Gunakan bila admin ini kehilangan HP dan kode pemulihannya. Sesi konsolnya berakhir, kode pemulihannya dihapus, dan ia mendaftarkan TOTP baru saat masuk lagi." />
      <ReasonAction label={a.risk_review ? "Cabut radar risiko" : "Izinkan radar risiko"} confirmLabel={a.risk_review ? "Cabut izin" : "Beri izin"} variant="outline" path={`/sistem/admin/${id}/risk-review`} extra={{ enabled: !a.risk_review }} onDone={onDone} target={target} hint="Radar Risiko COD menampilkan riwayat penerima COD lintas gerai." />
      <ReasonAction label="Cabut akses" confirmLabel="Ya, cabut akses" variant="destructive" path={`/admins/${id}/disable`} onDone={onDone} target={target} hint="Admin ini langsung keluar dari konsol dan tidak bisa masuk lagi sampai diaktifkan kembali. Akun gerainya, bila ada, tidak berubah." />
    </span>
  )
}

function Admins() {
  const { data, error, loading, reload } = useApi<{ items: AdminRow[]; me: string }>("/sistem/admin")
  if (loading) return <LoadingBlock />
  if (error || !data) return <ErrorBlock message={error ?? "Gagal memuat."} onRetry={reload} />
  return (
    <Section
      title="Daftar Super Admin"
      aside={
        <span className="flex flex-wrap gap-2">
          <ReloadButton size="sm" onClick={reload} />
          <ReasonAction
            label="Tambah Admin"
            confirmLabel="Beri akses"
            path="/admins"
            onDone={reload}
            hint="Orang ini mendapat akses pantauan ke semua gerai. Ia harus sudah punya akun GeraiExpress dan mendaftarkan TOTP saat pertama masuk ke konsol."
            field={{ name: "email", label: "Email akun", inputMode: "email", invalid: "Isi email yang valid.", parse: (raw) => (/^\S+@\S+\.\S+$/.test(raw) ? raw : undefined) }}
          />
        </span>
      }
    >
      <p className="mb-4 text-sm text-muted-foreground">Setiap perubahan butuh TOTP terbaru dan alasan, lalu dicatat di log audit. Akses Anda sendiri hanya bisa diubah oleh admin lain.</p>
      <DataTableShell
        caption="Daftar Super Admin"
        rows={data.items}
        rowKey={(a) => a.user_id}
        columns={[
          { key: "nama", header: "Nama", cell: (a) => <span className="flex flex-col"><span className="font-medium">{a.name}{a.user_id === data.me ? " (Anda)" : ""}</span><span className="text-xs text-muted-foreground">{a.email}</span></span> },
          { key: "totp", header: "TOTP", cell: (a) => <StatusChip tone={a.totp_state === "active" ? "safe" : "warn"}>{a.totp_state === "active" ? "TOTP aktif" : "TOTP belum aktif"}</StatusChip> },
          { key: "risiko", header: "Radar risiko", cell: (a) => <StatusChip tone={a.risk_review ? "primary" : "muted"}>{a.risk_review ? "Boleh lihat" : "Tidak"}</StatusChip> },
          { key: "status", header: "Status", cell: (a) => <StatusChip tone={a.status === "active" ? "safe" : "muted"}>{a.status === "active" ? "Aktif" : "Nonaktif"}</StatusChip> },
          { key: "aksi", header: "Aksi", cell: (a) => (a.user_id === data.me ? <span className="text-muted-foreground">—</span> : <AdminActions a={a} onDone={reload} />) },
        ]}
      />
    </Section>
  )
}

const PROFILE_LABEL: Record<string, string> = {
  legal_name: "Nama badan usaha",
  brand_name: "Nama merek",
  nib: "NIB",
  akta_number: "Nomor akta",
  akta_date: "Tanggal akta",
  sk_kemenkumham_number: "Nomor SK Kemenkumham",
  pse_registration_number: "Nomor PSE",
  registered_address: "Alamat terdaftar",
  correspondence_address: "Alamat surat-menyurat",
  support_email: "Email bantuan",
  support_whatsapp: "WhatsApp bantuan",
  privacy_contact_email: "Email kontak privasi",
  director_name: "Nama direktur",
}

function Profile() {
  const { data, error, loading, reload } = useApi<{ fields: Record<string, string | null>; npwpMasked: string | null; updatedAt: number | null }>("/sistem/profil-perusahaan")
  if (loading) return <LoadingBlock />
  if (error || !data) return <ErrorBlock message={error ?? "Gagal memuat."} onRetry={reload} />
  return <ProfileForm key={data.updatedAt ?? 0} data={data} onSaved={reload} />
}

function ProfileForm({ data, onSaved }: { data: { fields: Record<string, string | null>; npwpMasked: string | null; updatedAt: number | null }; onSaved: () => void }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(Object.entries(data.fields).map(([k, x]) => [k, x ?? ""])))
  const [npwp, setNpwp] = useState("")
  const [reason, setReason] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const dirty = Object.entries(v).some(([k, x]) => x !== (data.fields[k] ?? "")) || npwp.length > 0
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setErrors({})
    setMsg(null)
    const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== (data.fields[k] ?? "")))
    try {
      await api("/sistem/profil-perusahaan", { body: { fields: { ...changed, ...(npwp ? { npwp } : {}) }, reason } })
      toast.success("Profil perusahaan tersimpan.")
      setMsg({ tone: "safe", text: "Profil perusahaan tersimpan." })
      onSaved()
    } catch (err) {
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return stepUp("/sistem?tab=profil")
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setMsg({ tone: "danger", text: err.body.message })
      } else setMsg({ tone: "danger", text: "Gagal menyimpan." })
    } finally {
      setPending(false)
    }
  }
  return (
    <Section title="Profil perusahaan operator">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-muted-foreground">Kosongkan bila belum ada. Halaman publik dan email hanya menampilkan isian yang sudah terisi.{data.updatedAt ? ` Terakhir diubah ${formatDate(data.updatedAt)}.` : ""}</p>
        <div className="grid gap-4 md:grid-cols-2">
          {Object.keys(PROFILE_LABEL).map((k) => (
            <Field key={k} data-invalid={errors[k] ? true : undefined}>
              <FieldLabel htmlFor={`lp-${k}`}>{PROFILE_LABEL[k]}</FieldLabel>
              <Input id={`lp-${k}`} type={k === "akta_date" ? "date" : "text"} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} maxLength={300} aria-invalid={errors[k] ? true : undefined} />
              {errors[k] ? <FieldError>{errors[k]}</FieldError> : null}
            </Field>
          ))}
          <Field data-invalid={errors.npwp ? true : undefined}>
            <FieldLabel htmlFor="lp-npwp">NPWP</FieldLabel>
            <Input id="lp-npwp" value={npwp} onChange={(e) => setNpwp(e.target.value)} inputMode="numeric" autoComplete="off" placeholder={data.npwpMasked ?? "Belum diisi"} />
            {errors.npwp ? <FieldError>{errors.npwp}</FieldError> : <FieldDescription>Disimpan terenkripsi; hanya 4 digit terakhir yang ditampilkan.</FieldDescription>}
          </Field>
        </div>
        {/* Always present (disabled until something changed), so it is a plain footer row, not a sticky bar over the fields. */}
        <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end">
          <Field className="flex-1">
            <FieldLabel htmlFor="lp-reason">Alasan (wajib, dicatat di log audit)</FieldLabel>
            <Textarea id="lp-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
          </Field>
          <Button type="submit" disabled={pending || !dirty || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan"}</Button>
        </div>
        {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`text-sm font-medium ${msg.tone === "safe" ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p> : null}
      </form>
    </Section>
  )
}

interface MengantarConfigData {
  environment: "production" | "staging" | "local"
  transport: "relay" | "direct"
  partnerId: string
  partnerOrigin: string
  publicOrigin: string
  relayUrl: string
  hasPartnerSecret: boolean
  partnerSecretSource: "database" | "env" | "placeholder"
  partnerSecretMasked: string | null
  hasRelaySecret: boolean
  relaySecretSource: "database" | "env" | "placeholder"
  relaySecretMasked: string | null
  updatedAt: number | null
  partnerQuota?: { minute: number; day: number } | null
  partnerLimits?: { perMinute: number; registrationsPerDay: number }
}

const SOURCE_LABEL: Record<MengantarConfigData["partnerSecretSource"], string> = {
  database: "Disimpan terenkripsi di database",
  env: "Dari Worker secret (default)",
  placeholder: "Belum diisi (masih placeholder)",
}

function MengantarConfig() {
  const { data, error, loading, reload } = useApi<MengantarConfigData>("/sistem/mengantar")
  if (loading) return <LoadingBlock />
  if (error || !data) return <ErrorBlock message={error ?? "Gagal memuat konfigurasi Mengantar."} onRetry={reload} />
  return <MengantarConfigForm key={data.updatedAt ?? 0} data={data} onSaved={reload} />
}

function MengantarConfigForm({ data, onSaved }: { data: MengantarConfigData; onSaved: () => void }) {
  const [partnerId, setPartnerId] = useState(data.partnerId)
  const [partnerOrigin, setPartnerOrigin] = useState(data.partnerOrigin === "mock" ? "" : data.partnerOrigin)
  const [relayUrl, setRelayUrl] = useState(data.relayUrl)
  const [partnerSecret, setPartnerSecret] = useState("")
  const [relaySecret, setRelaySecret] = useState("")
  const [reason, setReason] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testOut, setTestOut] = useState<{ ok: boolean; message: string; latencyMs: number } | null>(null)

  const envLabel = data.environment === "production" ? "Produksi" : data.environment === "staging" ? "Staging / Sandbox" : "Lokal"
  const dirty =
    partnerId.trim() !== data.partnerId ||
    partnerOrigin.trim() !== (data.partnerOrigin === "mock" ? "" : data.partnerOrigin) ||
    relayUrl.trim() !== data.relayUrl ||
    partnerSecret.trim().length > 0 ||
    relaySecret.trim().length > 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setErrors({})
    setMsg(null)
    const payload: Record<string, unknown> = { reason }
    if (partnerId.trim() !== data.partnerId) payload.partnerId = partnerId.trim()
    if (partnerOrigin.trim() !== (data.partnerOrigin === "mock" ? "" : data.partnerOrigin)) payload.partnerOrigin = partnerOrigin.trim()
    if (relayUrl.trim() !== data.relayUrl) payload.relayUrl = relayUrl.trim()
    if (partnerSecret.trim()) payload.partnerSecret = partnerSecret.trim()
    if (relaySecret.trim()) payload.relaySecret = relaySecret.trim()
    try {
      await api("/sistem/mengantar", { body: payload })
      setPartnerSecret("")
      setRelaySecret("")
      setReason("")
      toast.success("Konfigurasi Mengantar Partner API tersimpan dan langsung aktif.")
      setMsg({ tone: "safe", text: "Konfigurasi Mengantar Partner API tersimpan terenkripsi dan langsung aktif." })
      onSaved()
      void loadOwnerOps()
        .then((icon) => {
          if (icon) rememberOpsStatus(OWNER_OPS_KEY, icon)
        })
        .catch(() => undefined)
    } catch (err) {
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return stepUp("/sistem?tab=mengantar")
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setMsg({ tone: "danger", text: err.body.message })
      } else {
        setMsg({ tone: "danger", text: "Gagal menyimpan konfigurasi." })
      }
    } finally {
      setPending(false)
    }
  }

  async function testConnection() {
    if (testing) return
    setTesting(true)
    setTestOut(null)
    try {
      const r = await api<{ ok: boolean; message: string; latencyMs: number }>("/sistem/mengantar/uji", { body: {} })
      setTestOut(r)
    } catch (err) {
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return stepUp("/sistem?tab=mengantar")
      setTestOut({ ok: false, message: err instanceof ApiError ? err.body.message : "Gagal menguji koneksi.", latencyMs: 0 })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <section className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border p-4 md:p-5 ${data.hasPartnerSecret ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/70"}`}>
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full ${data.hasPartnerSecret ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
            {data.hasPartnerSecret ? <CircleCheckIcon className="size-5" /> : <TriangleAlertIcon className="size-5" />}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-950">Mengantar Partner API ({envLabel})</h2>
              <StatusChip tone={data.hasPartnerSecret ? "safe" : "warn"}>{data.hasPartnerSecret ? "Secret terpasang" : "Perlu diisi"}</StatusChip>
            </div>
            <p className="text-xs text-slate-700">
              Jalur egress: <strong>{data.transport === "relay" ? "Partner Relay (IP statis 149.28.129.53)" : "Langsung (sandbox)"}</strong>
              {" · "}Sumber secret: {SOURCE_LABEL[data.partnerSecretSource]}
              {data.partnerQuota && data.partnerLimits
                ? ` · Kuota ${data.partnerQuota.minute}/${data.partnerLimits.perMinute} per menit · ${data.partnerQuota.day}/${data.partnerLimits.registrationsPerDay} registrasi/hari (WIB)`
                : ""}
              {data.updatedAt ? ` · Diperbarui ${formatDate(data.updatedAt)}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Button type="button" variant="outline" onClick={testConnection} disabled={testing || dirty}>
            {testing ? "Menguji…" : "Uji Koneksi Partner API"}
          </Button>
          {dirty ? <span className="text-xs text-muted-foreground">Simpan perubahan dulu sebelum menguji koneksi.</span> : null}
        </div>
      </section>

      {testOut ? (
        <p role={testOut.ok ? "status" : "alert"} className={`rounded-lg border px-4 py-3 text-sm font-medium ${testOut.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
          {testOut.message}
        </p>
      ) : null}

      <Section title="Kredensial & Endpoint Mengantar">
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <p className="text-sm text-muted-foreground">
            Semua secret dienkripsi AES-256-GCM sebelum disimpan dan tidak pernah ditampilkan ulang. Kosongkan kolom secret jika tidak ingin mengganti nilai yang sudah tersimpan.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <Field data-invalid={errors.partnerId ? true : undefined}>
              <FieldLabel htmlFor="mg-partner-id">Partner ID</FieldLabel>
              <Input id="mg-partner-id" value={partnerId} onChange={(e) => setPartnerId(e.target.value)} placeholder="ongkirich" autoComplete="off" />
              {errors.partnerId ? <FieldError>{errors.partnerId}</FieldError> : <FieldDescription>ID partner resmi dari tim Mengantar.</FieldDescription>}
            </Field>
            <Field data-invalid={errors.partnerSecret ? true : undefined}>
              <FieldLabel htmlFor="mg-partner-secret">Partner Secret</FieldLabel>
              <Input
                id="mg-partner-secret"
                type="password"
                value={partnerSecret}
                onChange={(e) => setPartnerSecret(e.target.value)}
                placeholder={data.partnerSecretMasked ? `Tersimpan (${data.partnerSecretMasked}) — isi untuk mengganti` : "Masukkan Partner Secret dari Mengantar"}
                autoComplete="new-password"
              />
              {errors.partnerSecret ? <FieldError>{errors.partnerSecret}</FieldError> : <FieldDescription>{SOURCE_LABEL[data.partnerSecretSource]}.</FieldDescription>}
            </Field>
            <Field data-invalid={errors.partnerOrigin ? true : undefined}>
              <FieldLabel htmlFor="mg-partner-origin">Partner API Origin</FieldLabel>
              <Input id="mg-partner-origin" value={partnerOrigin} onChange={(e) => setPartnerOrigin(e.target.value)} placeholder="https://app.mengantar.com" autoComplete="off" />
              {errors.partnerOrigin ? <FieldError>{errors.partnerOrigin}</FieldError> : <FieldDescription>{data.transport === "relay" ? "Origin HTTPS Partner API (tanpa path). Pada mode relay, upstream utama tetap dikunci di server relay." : "Origin HTTPS Partner API (tanpa path)."}</FieldDescription>}
            </Field>
            <Field>
              <FieldLabel htmlFor="mg-public-origin">Public API Origin</FieldLabel>
              <Input id="mg-public-origin" value={data.publicOrigin === "mock" ? "Mock lokal" : data.publicOrigin} readOnly aria-readonly="true" className="bg-muted" />
              <FieldDescription>Dipakai untuk cek ongkir & resi. Diatur lewat konfigurasi deploy, tidak dapat diubah di sini.</FieldDescription>
            </Field>
            <Field data-invalid={errors.relayUrl ? true : undefined}>
              <FieldLabel htmlFor="mg-relay-url">URL Partner Relay</FieldLabel>
              <Input id="mg-relay-url" value={relayUrl} onChange={(e) => setRelayUrl(e.target.value)} placeholder="https://relay.geraiexpress.com" autoComplete="off" />
              {errors.relayUrl ? <FieldError>{errors.relayUrl}</FieldError> : <FieldDescription>Di produksi, semua panggilan Partner API wajib lewat relay ini.</FieldDescription>}
            </Field>
            <Field data-invalid={errors.relaySecret ? true : undefined}>
              <FieldLabel htmlFor="mg-relay-secret">Relay Secret (opsional)</FieldLabel>
              <Input
                id="mg-relay-secret"
                type="password"
                value={relaySecret}
                onChange={(e) => setRelaySecret(e.target.value)}
                placeholder={data.relaySecretMasked ? `Tersimpan (${data.relaySecretMasked}) — biarkan kosong jika tetap` : "Biarkan kosong untuk memakai Worker secret"}
                autoComplete="new-password"
              />
              {errors.relaySecret ? <FieldError>{errors.relaySecret}</FieldError> : <FieldDescription>{SOURCE_LABEL[data.relaySecretSource]}.</FieldDescription>}
            </Field>
          </div>
          {/* Always present (disabled until something changed), same as Profil Perusahaan. */}
          <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end">
            <Field className="flex-1">
              <FieldLabel htmlFor="mg-reason">Alasan perubahan (wajib, dicatat di log audit)</FieldLabel>
              <Textarea id="mg-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="Contoh: Isi Partner Secret produksi resmi dari Mengantar" />
            </Field>
            <Button type="submit" disabled={pending || !dirty || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Konfigurasi"}</Button>
          </div>
          {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`text-sm font-medium ${msg.tone === "safe" ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p> : null}
        </form>
      </Section>
    </div>
  )
}
