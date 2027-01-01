import { useState, type FormEvent } from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { ActivityIcon, LoaderIcon, PackageCheckIcon, PercentIcon, SearchCheckIcon, SearchIcon, ShieldAlertIcon, Undo2Icon, WalletIcon } from "lucide-react"
import { FormAlert } from "@shared/components/auth/auth-card"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, MetricCard, MetricGrid, PageHeader, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { Textarea } from "@shared/components/ui/textarea"
import { courierLabel, statusColour, statusLabel } from "@shared/lib/status"
import { formatDate, GeraiLink, RecheckButton, ReloadButton } from "../../components/page"
import { api, ApiError } from "../../lib/api"
import { stepUp } from "../../lib/step-up"
import { useApi } from "../../lib/use-api"
import { GeraiConditions } from "./kondisi"
import { FailedActions } from "./tombol"

// Super Admin `Pengawasan` (visual 07 §3.3): cross-tenant read-only search and the COD risk radar (risk_review +
// recent TOTP + audited read). No action here changes a gerai's shipments (DEC-209).
type Tab = "kiriman" | "tombol" | "risiko"

export function PengawasanPage() {
  const { tab } = useSearch({ strict: false }) as { tab?: Tab }
  const navigate = useNavigate()
  const current: Tab = tab ?? "kiriman"
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title="Pengawasan" description="Semua gerai" />
      <Tabs value={current} onValueChange={(v) => navigate({ to: "/pengawasan", search: { tab: v === "kiriman" ? undefined : (v as Exclude<Tab, "kiriman">) } })} className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 scroll-fade-x [scrollbar-width:none] md:mx-0 md:px-0">
          <TabsList aria-label="Bagian pengawasan" className="w-max max-w-none min-w-full flex-nowrap md:min-w-0">
            <TabsTrigger value="kiriman">Kiriman & Sinkronisasi</TabsTrigger>
            <TabsTrigger value="tombol">Tombol Bermasalah</TabsTrigger>
            <TabsTrigger value="risiko">Radar Risiko COD</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
      {current === "kiriman" ? <Shipments /> : current === "tombol" ? <FailedActions /> : <RiskRadar />}
    </div>
  )
}

function Shipments() {
  const queues = useApi<Antrean>("/pengawasan/antrean")
  return (
    <>
      <SyncQueues queues={queues} />
      <GeraiConditions ready={!queues.loading} />
      <ShipmentSearch />
    </>
  )
}

interface QueueRow { tenant_slug: string; tenant_name: string; status: string; n: number; oldest_at: number }
interface Antrean { queues: Array<{ status: string; n: number }>; tenants: QueueRow[]; tenantRows: number; discountMismatch: number }
const nf = new Intl.NumberFormat("id-ID")

/** `Antrean Sinkronisasi` (DEC-244): the cross-tenant stuck queues from `/pengawasan/antrean`, plus the finance fan-out. */
function SyncQueues({ queues }: { queues: ReturnType<typeof useApi<Antrean>> }) {
  const { data, error, loading, refreshing, reload } = queues
  const n = (status: string) => data?.queues.find((q) => q.status === status)?.n ?? 0
  return (
    <SectionCard
      id="antrean-sinkronisasi"
      icon={ActivityIcon}
      title="Antrean Sinkronisasi"
      action={
        <span className="flex flex-wrap gap-2">
          <ReloadButton size="sm" loading={loading || refreshing} onClick={reload} />
          <RecheckButton
            size="sm"
            label="Sinkronkan Keuangan Semua Gerai"
            busyLabel="Menjadwalkan…"
            path="/pengawasan/sinkron-keuangan"
            onDone={reload}
            done={(d) => `${(d as { enqueued: number }).enqueued} gerai dijadwalkan sinkron keuangan.`}
          />
        </span>
      }
      flush
    >
      {loading ? (
        <div className="p-4 md:p-5"><LoadingState label="Memuat antrean sinkronisasi" /></div>
      ) : error ? (
        <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
      ) : (
        <div className="@container flex flex-col">
          <div className={`p-4 md:p-5 ${data?.tenants.length ? "border-b border-slate-100" : ""}`}>
            <MetricGrid>
              <MetricCard icon={SearchCheckIcon} label={statusLabel("reconciliation_needed")} value={nf.format(n("reconciliation_needed"))} footer="Status penerbitan belum pasti" tone={n("reconciliation_needed") ? "warn" : undefined} />
              <MetricCard icon={WalletIcon} label="Menunggu saldo" value={nf.format(n("provider_unpaid_hold"))} footer="Saldo Mengantar gerai kurang" tone={n("provider_unpaid_hold") ? "warn" : undefined} />
              <MetricCard icon={LoaderIcon} label="Sedang diterbitkan" value={nf.format(n("issuing_in_flight"))} footer="Permintaan resi berjalan" />
              <MetricCard icon={PercentIcon} label="Diskon perlu ditindaklanjuti" value={nf.format(data?.discountMismatch ?? 0)} footer="Lihat Permintaan ke Mengantar" tone={data?.discountMismatch ? "warn" : undefined} to="/tarif?tab=permintaan" />
            </MetricGrid>
          </div>
          {data?.tenants.length ? (
            <DataTableShell
              bare
              caption="Antrean per gerai"
              rows={data.tenants}
              rowKey={(r) => `${r.tenant_slug}:${r.status}`}
              columns={[
                { key: "gerai", header: "Gerai", wrap: true, cell: (r) => <GeraiLink slug={r.tenant_slug} name={r.tenant_name} /> },
                {
                  key: "status",
                  header: "Status",
                  cell: (r) => (
                    <StatusBadge tone={r.status === "issuing_in_flight" ? "muted" : "warn"}>
                      {r.status === "provider_unpaid_hold" ? "Menunggu saldo" : statusLabel(r.status)}
                    </StatusBadge>
                  ),
                },
                { key: "n", header: "Kiriman", align: "right", cell: (r) => nf.format(r.n) },
                { key: "sejak", header: "Paling lama sejak", align: "right", cell: (r) => <span className="text-muted-foreground tabular-nums">{formatDate(r.oldest_at)}</span> },
              ]}
              mobile={(r) => (
                <div className="flex flex-col gap-1.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <GeraiLink slug={r.tenant_slug} name={r.tenant_name} />
                    <span className="shrink-0 pt-2.5 text-sm font-semibold text-slate-950 tabular-nums md:pt-0">{nf.format(r.n)} kiriman</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge tone={r.status === "issuing_in_flight" ? "muted" : "warn"}>
                      {r.status === "provider_unpaid_hold" ? "Menunggu saldo" : statusLabel(r.status)}
                    </StatusBadge>
                    <span className="text-xs text-muted-foreground tabular-nums">Sejak {formatDate(r.oldest_at)}</span>
                  </div>
                </div>
              )}
              footer={data.tenantRows > data.tenants.length ? `Menampilkan ${data.tenants.length} dari ${nf.format(data.tenantRows)} baris, yang terlama lebih dulu.` : undefined}
            />
          ) : null}
        </div>
      )}
    </SectionCard>
  )
}

interface Hit { tenant_slug: string; tenant_name: string; slug: string; awb_number: string | null; courier_code: string | null; status: string; updated_at: number }

function ShipmentSearch() {
  const [q, setQ] = useState("")
  const [items, setItems] = useState<Hit[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function search(e: FormEvent) {
    e.preventDefault()
    if (pending || q.trim().length < 4) return
    setPending(true)
    setError(null)
    setItems(null)
    try {
      setItems((await api<{ items: Hit[] }>(`/pengawasan/kiriman?q=${encodeURIComponent(q.trim())}`)).items)
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : "Pencarian gagal.")
    } finally {
      setPending(false)
    }
  }
  function clearSearch() {
    setQ("")
    setItems(null)
    setError(null)
  }
  return (
    <SectionCard id="cari-kiriman-section" icon={SearchIcon} title="Cari kiriman di semua gerai" flush>
      <div className={`flex flex-col gap-3 p-4 md:p-5 ${items !== null ? "border-b border-slate-100" : ""}`}>
        <form onSubmit={search} className="grid gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" role="search">
          <Field>
            <FieldLabel htmlFor="cari-kiriman">INV atau nomor resi</FieldLabel>
            <Input id="cari-kiriman" value={q} onChange={(e) => setQ(e.target.value)} placeholder="INV 8K4M2P7 atau JNE0001" autoComplete="off" aria-describedby="cari-kiriman-help" />
          </Field>
          <Button type="submit" disabled={pending || q.trim().length < 4} className="max-sm:order-last">{pending ? "Mencari…" : "Cari"}</Button>
          <FieldDescription id="cari-kiriman-help">Minimal 4 karakter.</FieldDescription>
        </form>
        {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
      </div>
      {items === null ? null : items.length === 0 ? (
        <EmptyState
          icon={SearchIcon}
          title="Tidak ditemukan"
          body="Periksa kembali INV atau nomor resi."
          action={<Button type="button" variant="outline" onClick={clearSearch}>Cari Ulang</Button>}
        />
      ) : (
        <DataTableShell
          bare
          caption="Hasil pencarian kiriman"
          rows={items}
          rowKey={(h) => `${h.tenant_slug}:${h.slug}`}
          columns={[
            { key: "inv", header: "INV", cell: (h) => <><span className="font-medium tabular-nums">INV {h.slug.toUpperCase()}</span><span className="block text-xs whitespace-normal text-muted-foreground tabular-nums @[56rem]:hidden">{formatDate(h.updated_at)}</span></> },
            { key: "gerai", header: "Gerai", wrap: true, cell: (h) => <GeraiLink slug={h.tenant_slug} name={h.tenant_name} /> },
            { key: "resi", header: "Kurir & resi", className: "whitespace-normal", cell: (h) => <span className="tabular-nums">{courierLabel(h.courier_code)} · {h.awb_number ?? "belum ada resi"}</span> },
            { key: "status", header: "Status", cell: (h) => <StatusBadge tone={statusColour(h.status)}>{statusLabel(h.status)}</StatusBadge> },
            { key: "update", header: "Diperbarui", align: "right", wide: true, cell: (h) => <span className="text-muted-foreground tabular-nums">{formatDate(h.updated_at)}</span> },
          ]}
          mobile={(h) => (
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-950 tabular-nums">INV {h.slug.toUpperCase()}</span>
                <StatusBadge tone={statusColour(h.status)}>{statusLabel(h.status)}</StatusBadge>
              </div>
              <GeraiLink slug={h.tenant_slug} name={h.tenant_name} />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span>{courierLabel(h.courier_code)} · {h.awb_number ?? "belum ada resi"}</span>
                <span>{formatDate(h.updated_at)}</span>
              </div>
            </div>
          )}
        />
      )}
    </SectionCard>
  )
}

interface RiskResult { items: Array<{ tenant_id?: string; tenant_slug?: string; tenant_name: string; delivered_count: number; rts_count: number; last_event_at: number }>; total: { delivered: number; rts: number; rtsBps: number | null } }

function RiskRadar() {
  const [phone, setPhone] = useState("")
  const [reason, setReason] = useState("")
  const [result, setResult] = useState<RiskResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    // A previous number's result must never stay on screen under the error of a new search.
    setResult(null)
    try {
      setResult(await api<RiskResult>("/pengawasan/risiko", { body: { phone, reason } }))
    } catch (err) {
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") return stepUp("/pengawasan?tab=risiko")
      setError(err instanceof ApiError ? (err.body.field_errors.phone ?? err.body.message) : "Pencarian gagal.")
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="radar-risiko" icon={ShieldAlertIcon} title="Radar Risiko COD" description="Nomor diubah menjadi kode acak di server; setiap pencarian dicatat di log audit beserta alasannya." flush>
      <div className={`p-4 md:p-5 ${result ? "border-b border-slate-100" : ""}`}>
        <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="hp-risiko">Nomor HP penerima</FieldLabel>
              <Input id="hp-risiko" inputMode="tel" placeholder="08xx-xxxx-xxxx" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
            </Field>
            <Field>
              <FieldLabel htmlFor="alasan-risiko">Alasan (min. 5 karakter)</FieldLabel>
              <Textarea id="alasan-risiko" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} />
              <FieldDescription>Misalnya: laporan gerai tentang penerima COD.</FieldDescription>
            </Field>
          </div>
          {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
          <div>
            <Button type="submit" disabled={pending || phone.trim().length < 8 || reason.trim().length < 5}>
              {pending ? "Mencari…" : "Cari riwayat"}
            </Button>
          </div>
        </form>
      </div>
      {result ? (
        result.items.length === 0 ? (
          <EmptyState icon={ShieldAlertIcon} title="Belum ada riwayat" body="Nomor ini belum pernah menerima kiriman COD di jaringan." />
        ) : (
          <div className="flex flex-col">
            <div className="border-b border-slate-100 p-4 md:p-5">
              <MetricGrid cols={3}>
                <MetricCard icon={PackageCheckIcon} tone="safe" label="Total terkirim" value={nf.format(result.total.delivered)} />
                <MetricCard icon={Undo2Icon} label="Total retur (RTS)" value={nf.format(result.total.rts)} tone={result.total.rts > 0 ? "violet" : undefined} />
                <MetricCard
                  icon={PercentIcon}
                  label="Rasio retur"
                  value={result.total.rtsBps !== null ? `${(result.total.rtsBps / 100).toLocaleString("id-ID")}%` : "—"}
                  tone={result.total.rtsBps !== null && result.total.rtsBps > 0 ? "warn" : undefined}
                />
              </MetricGrid>
            </div>
            <DataTableShell
              bare
              caption="Riwayat penerima COD lintas gerai"
              rows={result.items}
              rowKey={(r) => r.tenant_id ?? r.tenant_slug ?? r.tenant_name}
              columns={[
                {
                  key: "gerai",
                  header: "Gerai",
                  wrap: true,
                  cell: (r) => (r.tenant_slug ? <GeraiLink slug={r.tenant_slug} name={r.tenant_name} /> : <span className="font-medium">{r.tenant_name}</span>),
                },
                { key: "delivered", header: "Terkirim", align: "right", cell: (r) => nf.format(r.delivered_count) },
                { key: "rts", header: "Retur", align: "right", cell: (r) => (r.rts_count > 0 ? <StatusBadge tone="danger">{nf.format(r.rts_count)}</StatusBadge> : "0") },
                { key: "last", header: "Kejadian terakhir", align: "right", cell: (r) => <span className="text-muted-foreground tabular-nums">{formatDate(r.last_event_at)}</span> },
              ]}
              mobile={(r) => (
                <div className="flex flex-col gap-1.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    {r.tenant_slug ? <GeraiLink slug={r.tenant_slug} name={r.tenant_name} /> : <span className="font-medium">{r.tenant_name}</span>}
                    {r.rts_count > 0 ? <StatusBadge tone="danger">{nf.format(r.rts_count)} retur</StatusBadge> : <span className="text-xs text-muted-foreground">0 retur</span>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                    <span>{nf.format(r.delivered_count)} terkirim</span>
                    <span>Terakhir {formatDate(r.last_event_at)}</span>
                  </div>
                </div>
              )}
            />
          </div>
        )
      ) : null}
    </SectionCard>
  )
}
