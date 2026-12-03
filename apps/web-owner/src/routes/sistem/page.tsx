import { useEffect, useState, type FormEvent } from "react"
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { rememberOpsStatus, type OpsIcon } from "@shared/components/admin/operational-status"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Button } from "@shared/components/ui/button"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@shared/components/ui/alert-dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { toast } from "@shared/components/ui/sonner"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { EmptyBlock, ErrorBlock, formatDate, LoadingBlock, ONBOARDING_LABEL, PageHead, RecheckButton, ReloadButton, Section, StatusChip } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { useApi } from "../../lib/use-api"
import { Textarea } from "@shared/components/ui/textarea"

// Super Admin `Sistem & Audit` (visual 07 §3.3): integration & relay health, Mengantar Partner API config, audit log, admin access, company profile.
type Tab = "kesehatan" | "mengantar" | "audit" | "admin" | "profil"

const EMAIL_STATE: Record<string, string> = { queued: "antre", sending: "sedang dikirim", sent: "terkirim", failed: "gagal", expired: "kedaluwarsa", suppressed: "diblokir penerima" }

const totpRedirect = (back: string) => window.location.assign(`/totp?mode=required&kembali=${encodeURIComponent(back)}`)

export function SistemPage() {
  const { tab } = useSearch({ strict: false }) as { tab?: Tab }
  const navigate = useNavigate()
  const current: Tab = tab ?? "kesehatan"
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHead title="Sistem & Audit" description="Kesehatan integrasi, konfigurasi Mengantar API, log audit, akses admin, dan profil perusahaan." />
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

interface Signal { id: string; title: string; state: "healthy" | "degraded" | "unknown"; detail: string; lastAt: number | null }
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
export const OWNER_OPS_KEY = "gx:ops-status:owner:v1"
export const loadOwnerOps = async (): Promise<OpsIcon | null> => (await api<HealthData>("/sistem/kesehatan")).icon
const SIG: Record<Signal["state"], { tone: "safe" | "danger" | "muted"; label: string }> = { healthy: { tone: "safe", label: "Sehat" }, degraded: { tone: "danger", label: "Perlu dicek" }, unknown: { tone: "muted", label: "Belum ada data" } }

// `Kesehatan & Relay` (DEC-244, AdsBookCMS OperationalStatus): verdict banner + `Periksa Ulang Semua Sinyal` (runs the
// operator checks now and refreshes the topbar icon), five signal cards, the raw counters, and seller key rotation.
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
          done={(x) => ((x as HealthData).overall.tone === "problem" ? `Selesai: ${(x as HealthData).overall.title}.` : "Selesai: semua sinyal sehat.")}
        />
      </section>
      <div className="grid gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
        {h.signals.map((x) => (
          <article key={x.id} aria-labelledby={`sig-${x.id}`} className="flex flex-col gap-2 rounded-xl border border-slate-200/85 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] md:p-5">
            <div className="flex items-start justify-between gap-2"><h3 id={`sig-${x.id}`} className="text-sm font-semibold text-slate-950">{x.title}</h3><StatusChip tone={SIG[x.state].tone}>{SIG[x.state].label}</StatusChip></div>
            <p className="text-sm text-slate-700">{x.detail}</p>
            {x.lastAt ? <p className="mt-auto text-xs text-muted-foreground">Terakhir {formatDate(x.lastAt)}</p> : null}
          </article>
        ))}
      </div>
      <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
        <Section title="Mengantar Partner API">
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Jalur</dt><dd>{h.relay.reachable === null ? (h.relay.transport === "relay" ? "Belum diperiksa" : "Langsung (tanpa relay)") : h.relay.reachable ? `Terjangkau · ${h.relay.latencyMs} ms` : "Relay tidak terjangkau"}</dd></div>
            <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Kuota menit ini</dt><dd className="tabular-nums">{h.partnerQuota?.minute ?? "—"} / {h.partnerLimits.perMinute}</dd></div>
            <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Pendaftaran seller hari ini</dt><dd className="tabular-nums">{h.partnerQuota?.day ?? "—"} / {h.partnerLimits.registrationsPerDay}</dd></div>
          </dl>
        </Section>
        <Section title="Data gerai & email">
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Gerai dalam pemulihan</dt><dd className="tabular-nums">{h.tenantsInRecovery}</dd></div>
            {h.onboarding.map((o) => (
              <div key={o.onboarding_state} className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Seller: {ONBOARDING_LABEL[o.onboarding_state]?.label ?? o.onboarding_state}</dt><dd className="tabular-nums">{o.n}</dd></div>
            ))}
            {h.email.map((e) => (
              <div key={e.state} className="flex flex-wrap justify-between gap-2"><dt className="text-xs text-muted-foreground">Email 7 hari: {EMAIL_STATE[e.state] ?? e.state}</dt><dd className="tabular-nums">{e.n}</dd></div>
            ))}
          </dl>
        </Section>
      </div>
      <Section title="Rotasi Kunci Seller">
        <RotateKey />
      </Section>
    </div>
  )
}

function RotateKey() {
  const [slug, setSlug] = useState("")
  const [reason, setReason] = useState("")
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger" | "warn"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  async function executeRotate() {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      const r = await api<{ state: "rotated" | "unknown" | "failed"; code?: string; webhookUrlChanged?: boolean; secretKnown?: boolean }>(`/sistem/rotasi-kunci/${encodeURIComponent(slug.trim())}`, { body: { reason } })
      setMsg(
        r.state === "rotated"
          ? {
              tone: "safe",
              text: r.webhookUrlChanged
                ? "Kunci & Webhook Secret diganti otomatis. URL webhook gerai berubah — minta pemilik memperbarui URL webhook di Mengantar."
                : r.secretKnown
                  ? "Kunci & Webhook Secret diganti otomatis."
                  : "Kunci diganti. Jika gerai memakai webhook, minta pemilik menyalin ulang Webhook Secret dari Mengantar.",
            }
          : r.state === "unknown"
            ? { tone: "warn", text: "Hasil rotasi belum pasti. Sistem memeriksa kunci aktif otomatis; jangan ulangi rotasi." }
            : { tone: "danger", text: `Rotasi ditolak Mengantar (${r.code}). Kunci lama tetap berlaku.` },
      )
      setReason("")
      setConfirmOpen(false)
    } catch (err) {
      setConfirmOpen(false)
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect("/sistem")
      setMsg({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal merotasi kunci." })
    } finally {
      setPending(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || slug.trim().length < 3 || reason.trim().length < 5) return
    setConfirmOpen(true)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <p className="text-sm text-muted-foreground">Gunakan bila kunci API seller diduga bocor. Pengiriman gerai dijeda sebentar selama rotasi.</p>
      <Field>
        <FieldLabel htmlFor="rot-slug">Alamat gerai</FieldLabel>
        <Input id="rot-slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="berkahjaya" autoComplete="off" />
      </Field>
      <Field>
        <FieldLabel htmlFor="rot-reason">Alasan (wajib, dicatat di log audit)</FieldLabel>
        <Textarea id="rot-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
      </Field>
      <div><Button type="submit" variant="destructive" disabled={pending || slug.trim().length < 3 || reason.trim().length < 5}>{pending ? "Memproses…" : "Rotasi Kunci Seller"}</Button></div>
      {msg ? <p role="status" className={`border-l-4 py-1 pl-3 text-sm font-medium ${msg.tone === "safe" ? "border-safe text-safe" : msg.tone === "warn" ? "border-warn text-warn" : "border-danger text-danger"}`}>{msg.text}</p> : null}
      <AlertDialog open={confirmOpen} onOpenChange={(o) => !o && !pending && setConfirmOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotasi kunci seller {slug.trim()}?</AlertDialogTitle>
            <AlertDialogDescription>Kunci lama gerai <strong className="text-foreground">{slug.trim()}.geraimitra.com</strong> akan diganti dan pengiriman dijeda sebentar selama rotasi.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={() => void executeRotate()}>{pending ? "Memproses…" : "Ya, Rotasi Kunci"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}

interface AuditRow { id: string; at: number; actor_type: string; actor_name: string | null; tenant_slug: string | null; action: string; target_type: string | null; reason: string | null }

function AuditLog() {
  const [action, setAction] = useState("")
  const [tenant, setTenant] = useState("")
  const [path, setPath] = useState("/sistem/audit")
  const { data, error, errorCode, loading, reload } = useApi<{ items: AuditRow[] }>(path)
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
        <Field><FieldLabel htmlFor="f-aksi">Aksi (awalan)</FieldLabel><Input id="f-aksi" value={action} onChange={(e) => setAction(e.target.value)} placeholder="pricing." /></Field>
        <Field><FieldLabel htmlFor="f-gerai">Gerai</FieldLabel><Input id="f-gerai" value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="berkahjaya" /></Field>
        <Button type="submit" variant="outline">Terapkan</Button>
      </form>
      {loading ? <LoadingBlock /> : error ? (
        needsTotp ? <div className="flex flex-col items-start gap-3"><p className="text-sm">Melihat log audit butuh verifikasi TOTP terbaru.</p><Button onClick={() => totpRedirect("/sistem?tab=audit")}>Verifikasi TOTP</Button></div> : <ErrorBlock message={error} onRetry={reload} />
      ) : !data?.items.length ? (
        <EmptyBlock title="Tidak ada catatan" body="Coba ubah filter." />
      ) : (
        <DataTableShell
          caption="Log audit"
          rows={data.items}
          rowKey={(a) => a.id}
          columns={[
            { key: "aksi", header: "Aksi", cell: (a) => <span className="font-mono text-xs">{a.action}</span> },
            { key: "pelaku", header: "Pelaku", cell: (a) => a.actor_name ?? a.actor_type },
            { key: "gerai", header: "Gerai", cell: (a) => a.tenant_slug ?? "—" },
            { key: "alasan", header: "Alasan", cell: (a) => <span className="block max-w-xs whitespace-normal break-words text-muted-foreground">{a.reason ?? "—"}</span>, wide: true },
            { key: "waktu", header: "Waktu", align: "right", cell: (a) => <span className="text-muted-foreground">{formatDate(a.at)}</span> },
          ]}
          mobile={(a) => (
            <div className="flex flex-col gap-1 text-sm">
              <span className="flex flex-wrap justify-between gap-2"><span className="font-mono text-xs font-medium">{a.action}</span><span className="text-xs text-muted-foreground tabular-nums">{formatDate(a.at)}</span></span>
              <span className="text-xs text-muted-foreground">{a.actor_name ?? a.actor_type}{a.tenant_slug ? ` · ${a.tenant_slug}` : ""}{a.reason ? ` · “${a.reason}”` : ""}</span>
            </div>
          )}
        />
      )}
    </Section>
  )
}

interface AdminRow { user_id: string; name: string; email: string; totp_state: string; status: string; risk_review: number }

function Admins() {
  const { data, error, loading, reload } = useApi<{ items: AdminRow[]; me: string }>("/sistem/admin")
  if (loading) return <LoadingBlock />
  if (error || !data) return <ErrorBlock message={error ?? "Gagal memuat."} onRetry={reload} />
  return (
    <Section title="Super Admin" aside={<ReloadButton size="sm" onClick={reload} />}>
      <DataTableShell
        caption="Daftar Super Admin"
        rows={data.items}
        rowKey={(a) => a.user_id}
        columns={[
          { key: "nama", header: "Nama", cell: (a) => <span className="flex flex-col"><span className="font-medium">{a.name}{a.user_id === data.me ? " (Anda)" : ""}</span><span className="text-xs text-muted-foreground">{a.email}</span></span> },
          { key: "totp", header: "TOTP", cell: (a) => <StatusChip tone={a.totp_state === "active" ? "safe" : "warn"}>{a.totp_state === "active" ? "TOTP aktif" : "TOTP belum aktif"}</StatusChip> },
          { key: "risiko", header: "Radar risiko", cell: (a) => <StatusChip tone={a.risk_review ? "primary" : "muted"}>{a.risk_review ? "Boleh lihat" : "Tidak"}</StatusChip> },
          { key: "status", header: "Status", cell: (a) => (a.status === "active" ? "Aktif" : a.status), wide: true },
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
  akta_date: "Tanggal akta (YYYY-MM-DD)",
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
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect("/sistem?tab=profil")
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
              <Input id={`lp-${k}`} value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} maxLength={300} aria-invalid={errors[k] ? true : undefined} />
              {errors[k] ? <FieldError>{errors[k]}</FieldError> : null}
            </Field>
          ))}
          <Field data-invalid={errors.npwp ? true : undefined}>
            <FieldLabel htmlFor="lp-npwp">NPWP</FieldLabel>
            <Input id="lp-npwp" value={npwp} onChange={(e) => setNpwp(e.target.value)} inputMode="numeric" autoComplete="off" placeholder={data.npwpMasked ?? "Belum diisi"} />
            {errors.npwp ? <FieldError>{errors.npwp}</FieldError> : <FieldDescription>Disimpan terenkripsi; hanya 4 digit terakhir yang ditampilkan.</FieldDescription>}
          </Field>
        </div>
        {dirty ? (
          <div className="sticky bottom-0 z-10 flex flex-col gap-3 border-t bg-card pt-4 pb-1 sm:flex-row sm:items-end">
            <Field className="flex-1">
              <FieldLabel htmlFor="lp-reason">Alasan (wajib, dicatat di log audit)</FieldLabel>
              <Textarea id="lp-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
            </Field>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan"}</Button>
          </div>
        ) : null}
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
  const [publicOrigin, setPublicOrigin] = useState(data.publicOrigin === "mock" ? "" : data.publicOrigin)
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
    publicOrigin.trim() !== (data.publicOrigin === "mock" ? "" : data.publicOrigin) ||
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
    if (publicOrigin.trim() !== (data.publicOrigin === "mock" ? "" : data.publicOrigin)) payload.publicOrigin = publicOrigin.trim()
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
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect("/sistem?tab=mengantar")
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
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect("/sistem?tab=mengantar")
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
            <Field data-invalid={errors.publicOrigin ? true : undefined}>
              <FieldLabel htmlFor="mg-public-origin">Public API Origin</FieldLabel>
              <Input id="mg-public-origin" value={publicOrigin} onChange={(e) => setPublicOrigin(e.target.value)} placeholder="https://api-public.mengantar.com" autoComplete="off" />
              {errors.publicOrigin ? <FieldError>{errors.publicOrigin}</FieldError> : <FieldDescription>Origin HTTPS Public API untuk cek ongkir & resi.</FieldDescription>}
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
          {dirty ? (
            <div className="sticky bottom-0 z-10 flex flex-col gap-3 border-t bg-card pt-4 pb-1 sm:flex-row sm:items-end">
              <Field className="flex-1">
                <FieldLabel htmlFor="mg-reason">Alasan perubahan (wajib, dicatat di log audit)</FieldLabel>
                <Textarea id="mg-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder="Contoh: Isi Partner Secret produksi resmi dari Mengantar" />
              </Field>
              <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Konfigurasi"}</Button>
            </div>
          ) : null}
          {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`text-sm font-medium ${msg.tone === "safe" ? "text-emerald-700" : "text-rose-700"}`}>{msg.text}</p> : null}
        </form>
      </Section>
    </div>
  )
}
