import { useEffect, useState } from "react"
import { geraiHost } from "../../lib/gerai-host"
import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { ArrowDownWideNarrowIcon, ArrowRightIcon, CircleCheckIcon, GlobeIcon, HourglassIcon, InboxIcon, PauseCircleIcon, SearchIcon, StoreIcon } from "lucide-react"
import { Button } from "@shared/components/ui/button"
import { Input } from "@shared/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { EmptyState, ErrorState, FilterChip, LoadingState, MetricCard, MetricGrid, MetricStrip, PageHeader, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { DataTableShell } from "@shared/components/admin/data-table"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "@shared/components/admin/pagination"
import { DEMO_NOTE, formatDate, GeraiLink, ONBOARDING_LABEL, RecheckButton, ReloadButton, returnRateText, type ReturnRate } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { dayText, dirChips, volumeText, type DirStatus } from "../../lib/directory"
import { sellerLine, type SellerState } from "../../lib/seller-state"
import { useApi } from "../../lib/use-api"

type Decision = "ditolak" | "semua"
type Tab = "pengajuan" | "direktori" | "domain"
/** One page, cut by the server. */
interface Paged<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number }
const nf = new Intl.NumberFormat("id-ID")

interface AppItem { id: string; business_name: string; slug: string; area: string | null; submitted_at: number; decided_at: number | null; decision_reason: string | null; state: string }
interface GeraiItem extends SellerState { id: string; slug: string; name: string; status: string; masking_enabled: number; approved_at: number | null; returns: ReturnRate; paket_7h: number | null; paket_7h_sebelumnya: number | null; terakhir_kirim: string | null; baru: boolean; demo?: boolean }
interface Summary { pending: number; active: number; suspended: number; onboarding: number; statuses: Record<DirStatus, number> }

export function GeraiPage() {
  const { tab, status, sort, keputusan, halaman } = useSearch({ strict: false }) as { tab?: Tab; status?: DirStatus; sort?: "volume"; keputusan?: Decision; halaman?: number }
  const navigate = useNavigate()
  const router = useRouter()
  const current: Tab = tab ?? "direktori"
  const [refreshTick, setRefreshTick] = useState(0)
  const summary = useApi<Summary>("/gerai/summary")
  const s = summary.data
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title="Gerai" inlineActions>
        <ReloadButton loading={summary.loading || summary.refreshing} onClick={() => { summary.reload(); setRefreshTick((t) => t + 1); void router.invalidate() }} />
      </PageHeader>
      {/* DEC-244: platform-wide summary strip from /gerai/summary. */}
      {summary.error && !s ? <ErrorState message={summary.error} onRetry={summary.reload} /> : null}
      <MetricStrip
        items={[
          { label: "Perlu ditinjau", value: s ? nf.format(s.pending) : "—", tone: s?.pending ? "warn" : undefined, to: "/gerai?tab=pengajuan" },
          { label: "Gerai aktif", value: s ? nf.format(s.active) : "—", to: "/gerai?tab=direktori&status=aktif" },
          { label: "Tertunda", value: s ? nf.format(s.onboarding) : "—", tone: s?.onboarding ? "warn" : undefined, to: "/gerai?tab=direktori&status=tertunda" },
          { label: "Dibekukan", value: s ? nf.format(s.suspended) : "—", to: "/gerai?tab=direktori&status=dibekukan" },
        ]}
      />
      <div className="@container hidden md:block">
        <MetricGrid>
          <MetricCard icon={InboxIcon} label="Perlu ditinjau" value={s ? nf.format(s.pending) : "—"} tone={s?.pending ? "warn" : undefined} to="/gerai?tab=pengajuan" />
          <MetricCard icon={StoreIcon} tone="safe" label="Gerai aktif" value={s ? nf.format(s.active) : "—"} footer="Situs gerai dan ruang kerja aktif" to="/gerai?tab=direktori&status=aktif" />
          <MetricCard icon={HourglassIcon} label="Pendaftaran tertunda" value={s ? nf.format(s.onboarding) : "—"} footer="Pendaftaran seller belum pasti" tone={s?.onboarding ? "warn" : undefined} to="/gerai?tab=direktori&status=tertunda" />
          <MetricCard icon={PauseCircleIcon} tone={s?.suspended ? "danger" : undefined} label="Gerai dibekukan" value={s ? nf.format(s.suspended) : "—"} footer="Situs gerai ditutup" to="/gerai?tab=direktori&status=dibekukan" />
        </MetricGrid>
      </div>
      <Tabs value={current} onValueChange={(v) => navigate({ to: "/gerai", search: { tab: v as Tab } })} className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 scroll-fade-x [scrollbar-width:none] md:mx-0 md:px-0">
          <TabsList aria-label="Bagian gerai" className="w-max max-w-none min-w-full flex-nowrap md:min-w-0">
            <TabsTrigger value="direktori">Direktori Gerai</TabsTrigger>
            <TabsTrigger value="pengajuan" className="gap-1.5">
              Perlu Ditinjau
              {s && s.pending > 0 ? <span className="rounded-full bg-warn-bg px-1.5 py-0.5 text-xs font-semibold text-warn tabular-nums">{nf.format(s.pending)}</span> : null}
            </TabsTrigger>
            <TabsTrigger value="domain">Domain Mitra</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
      {current === "pengajuan" ? <Applications refreshTick={refreshTick} decision={keputusan} page={halaman} /> : current === "direktori" ? <Directory refreshTick={refreshTick} status={status} sort={sort} page={halaman} counts={s?.statuses} /> : <Domains refreshTick={refreshTick} />}
    </div>
  )
}

const DECISIONS: Array<{ value?: Decision; label: string }> = [{ label: "Perlu ditinjau" }, { value: "ditolak", label: "Ditolak" }, { value: "semua", label: "Semua" }]
const DECIDED: Record<string, { tone: "safe" | "danger" | "warn"; label: string }> = { approved: { tone: "safe", label: "Disetujui" }, rejected: { tone: "danger", label: "Ditolak" }, submitted: { tone: "warn", label: "Menunggu ditinjau" } }

/** What was decided, when and why. */
function DecisionText({ a }: { a: AppItem }) {
  const d = DECIDED[a.state]
  return (
    <span className="flex flex-col items-start gap-1 whitespace-normal">
      <StatusBadge tone={d?.tone ?? "muted"}>{d?.label ?? "Status lain"}</StatusBadge>
      {a.decided_at ? <span className="text-xs text-muted-foreground tabular-nums">{formatDate(a.decided_at)}</span> : null}
      {a.decision_reason ? <span className="max-w-sm break-words text-sm">{a.decision_reason}</span> : null}
    </span>
  )
}

/** An approved application is a gerai now; every other one opens its own detail. */
function ApplicationName({ a, className }: { a: AppItem; className: string }) {
  return a.state === "approved" ? (
    <Link to="/gerai/$slug" params={{ slug: a.slug }} className={className}>{a.business_name}</Link>
  ) : (
    <Link to="/gerai/pengajuan/$id" params={{ id: a.id }} className={className}>{a.business_name}</Link>
  )
}

function Applications({ refreshTick, decision, page = 1 }: { refreshTick: number; decision?: Decision; page?: number }) {
  const navigate = useNavigate()
  const { data, error, loading, refreshing, reload } = useApi<Paged<AppItem>>(`/gerai/applications?page=${page}${decision ? `&state=${decision === "ditolak" ? "rejected" : "all"}` : ""}`)
  useEffect(() => { if (refreshTick > 0) reload() }, [refreshTick, reload])
  return (
    <SectionCard icon={HourglassIcon} tone={decision === "ditolak" ? "danger" : !decision ? "warn" : "primary"} title={decision === "ditolak" ? "Pengajuan ditolak" : decision ? "Semua pengajuan" : "Menunggu ditinjau"} description={decision ? "Keputusan terbaru lebih dulu." : "Pengajuan ulang dan aktivasi yang gagal."} flush>
      <div role="group" aria-label="Saring pengajuan" className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3 md:px-5">
        {DECISIONS.map((d) => {
          const on = d.value === decision
          return (
            <FilterChip key={d.label} active={on} size="default" onClick={() => void navigate({ to: "/gerai", search: { tab: "pengajuan", keputusan: d.value } })}>{d.label}</FilterChip>
          )
        })}
      </div>
      {loading ? (
        <div className="p-4 md:p-5"><LoadingState /></div>
      ) : error ? (
        <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
      ) : (
        <DataTableShell
          bare
          caption={decision ? "Pengajuan gerai" : "Pengajuan gerai menunggu ditinjau"}
          rows={data?.items ?? []}
          rowKey={(a) => a.id}
          footer={data && data.totalPages > 1 ? <PageNav page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} loading={refreshing} onPageChange={(p) => void navigate({ to: "/gerai", search: { tab: "pengajuan", keputusan: decision, halaman: p } })} itemLabel="pengajuan" /> : undefined}
          empty={
            decision ? (
              <EmptyState title={decision === "ditolak" ? "Belum ada pengajuan yang ditolak." : "Belum ada pengajuan."} body="Keputusan tampil di sini beserta alasannya." />
            ) : (
              <EmptyState icon={CircleCheckIcon} tone="safe" title="Tidak ada pengajuan yang perlu ditinjau" body="Gerai baru langsung aktif dan tampil di Direktori Gerai." />
            )
          }
          columns={[
            { key: "name", header: "Gerai", wrap: true, cell: (a) => <ApplicationName a={a} className="font-medium text-primary underline-offset-4 hover:underline" /> },
            { key: "slug", header: "Alamat gerai", wrap: true, cell: (a) => <><span className="font-mono text-xs break-all">{geraiHost(a.slug)}</span>{decision && a.area ? <span className="block text-xs text-muted-foreground @[56rem]:hidden">{a.area}</span> : null}</> },
            ...(decision ? [{ key: "keputusan", header: "Keputusan", wrap: true, cell: (a: AppItem) => <DecisionText a={a} /> }] : []),
            { key: "area", header: "Wilayah titik jemput", wrap: true, wide: Boolean(decision), cell: (a) => a.area ?? "—" },
            { key: "submitted", header: "Diajukan", cell: (a) => <span className="text-muted-foreground tabular-nums">{formatDate(a.submitted_at)}</span> },
          ]}
          mobile={(a) => (
            <div className="flex flex-col gap-0.5">
              <ApplicationName a={a} className="flex min-h-11 items-center font-medium text-primary" />
              <span className="text-xs break-all text-muted-foreground">{geraiHost(a.slug)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{a.area ? `${a.area} · ` : ""}{formatDate(a.submitted_at)}</span>
              {decision ? <DecisionText a={a} /> : null}
            </div>
          )}
        />
      )}
    </SectionCard>
  )
}

/** Verification or the known reason, under the connection badge. */
function SellerLine({ g, now }: { g: GeraiItem; now: number }) {
  const line = sellerLine(g, now)
  if (!line) return null
  return (
    <span className="text-xs whitespace-normal text-muted-foreground">
      {line.text}
      {line.readAt ? <span className="block tabular-nums">Dibaca {formatDate(line.readAt)}</span> : null}
      {line.note ? <span className="block">{line.note}</span> : null}
    </span>
  )
}

function Marks({ g }: { g: GeraiItem }) {
  return (
    <>
      {g.demo ? <StatusBadge tone="primary">Demo</StatusBadge> : null}
      {g.baru && !g.demo ? <StatusBadge tone="primary">Baru</StatusBadge> : null}
    </>
  )
}

const VOLUME_NOTE = "Paket yang sudah terbit resi; diperbarui dalam beberapa menit."

function Directory({ refreshTick, status, sort, page = 1, counts }: { refreshTick: number; status?: DirStatus; sort?: "volume"; page?: number; counts?: Record<DirStatus, number> }) {
  const navigate = useNavigate()
  const [now] = useState(() => Date.now())
  const [q, setQ] = useState("")
  const [debouncedQ, setDebouncedQ] = useState("")
  useEffect(() => {
    if (q.trim() === debouncedQ) return
    const t = setTimeout(() => {
      setDebouncedQ(q.trim())
      // Other words, another list: it starts at its first page.
      void navigate({ to: "/gerai", search: { tab: "direktori", status, sort }, replace: true })
    }, 250)
    return () => clearTimeout(t)
  }, [q, debouncedQ, navigate, status, sort])
  const { data, error, loading, refreshing, reload } = useApi<Paged<GeraiItem>>(`/gerai?page=${page}&q=${encodeURIComponent(debouncedQ)}${status ? `&status=${status}` : ""}${sort ? `&sort=${sort}` : ""}`, { keepPrevious: true })
  useEffect(() => { if (refreshTick > 0) reload() }, [refreshTick, reload])
  const hasFilter = Boolean(debouncedQ || status)
  return (
    <SectionCard icon={StoreIcon} title="Semua gerai" flush>
      <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-5">
        <div className="relative w-full lg:max-w-xs">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cari gerai" placeholder="Cari nama atau alamat gerai…" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status gerai">
          {[{ id: undefined, label: "Semua", n: null }, ...dirChips(counts, status)].map(({ id, label, n }) => {
            const on = status === id
            return (
              <FilterChip key={label} active={on} onClick={() => void navigate({ to: "/gerai", search: { tab: "direktori", status: id, sort } })}>
                {label}{n === null ? null : <span className="tabular-nums">{nf.format(n)}</span>}
              </FilterChip>
            )
          })}
          <FilterChip active={sort === "volume"} onClick={() => void navigate({ to: "/gerai", search: { tab: "direktori", status, sort: sort ? undefined : "volume" } })}>
            <ArrowDownWideNarrowIcon aria-hidden /> Paket terbanyak
          </FilterChip>
        </div>
      </div>
      {loading ? (
        <div className="p-4 md:p-5"><LoadingState /></div>
      ) : error ? (
        <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
      ) : (
        <div className={refreshing ? "opacity-60 transition-opacity" : ""}>
          <DataTableShell
            bare
            caption="Semua gerai"
            rows={data?.items ?? []}
            rowKey={(g) => g.id}
            footer={
              data?.items.length ? (
                <div className="flex w-full flex-col gap-3">
                  <PageNav page={data.page} totalPages={data.totalPages} total={data.total} pageSize={data.pageSize} loading={refreshing} onPageChange={(p) => void navigate({ to: "/gerai", search: { tab: "direktori", status, sort, halaman: p } })} itemLabel="gerai" />
                  <span>{VOLUME_NOTE}</span>
                </div>
              ) : undefined
            }
            empty={
              <EmptyState
                title={hasFilter ? "Tidak ada gerai yang cocok" : "Belum ada gerai aktif"}
                body={hasFilter ? "Ubah kata kunci atau filter status." : "Gerai yang sudah mendaftar akan tampil di sini."}
                action={
                  hasFilter ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => { setQ(""); setDebouncedQ(""); void navigate({ to: "/gerai", search: { tab: "direktori" } }) }}>
                      Hapus Filter
                    </Button>
                  ) : undefined
                }
              />
            }
            columns={[
              {
                key: "gerai",
                header: "Gerai",
                wrap: true,
                cell: (g) => (
                  <div className="flex max-w-56 min-w-0 flex-col">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Link to="/gerai/$slug" params={{ slug: g.slug }} title={g.name} className="font-medium break-words text-primary underline-offset-4 hover:underline">
                        {g.name}
                      </Link>
                      <Marks g={g} />
                    </span>
                    <span className="text-xs break-all text-muted-foreground">{geraiHost(g.slug)}</span>
                    {g.demo ? <span className="text-xs text-muted-foreground">{DEMO_NOTE}</span> : null}
                    <span className="text-xs text-muted-foreground tabular-nums @[56rem]:hidden">Terakhir kirim: {dayText(g.terakhir_kirim)} · Retur 30 hari: {returnRateText(g.returns)}</span>
                  </div>
                ),
              },
              { key: "status", header: "Status", cell: (g) => (g.status === "suspended" ? <StatusBadge tone="danger">Dibekukan</StatusBadge> : <StatusBadge tone="safe">Aktif</StatusBadge>) },
              {
                key: "mengantar",
                header: "Mengantar",
                wrap: true,
                cell: (g) => {
                  const ob = ONBOARDING_LABEL[g.onboarding_state ?? "not_connected"] ?? ONBOARDING_LABEL.not_connected!
                  return (
                    <div className="flex max-w-56 flex-col items-start gap-1">
                      <StatusBadge tone={ob.tone} className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">{ob.label}</StatusBadge>
                      <SellerLine g={g} now={now} />
                    </div>
                  )
                },
              },
              {
                key: "volume",
                header: "Paket 7 hari",
                align: "right",
                className: "whitespace-normal",
                cell: (g) => <span className="block max-w-28 text-right tabular-nums">{volumeText(g)}</span>,
              },
              { key: "last", header: "Terakhir kirim", align: "right", wide: true, cell: (g) => dayText(g.terakhir_kirim) },
              {
                key: "returns",
                header: "Retur 30 hari",
                wrap: true,
                wide: true,
                cell: (g) => <span className="block max-w-36 text-xs leading-snug text-slate-700 tabular-nums">{returnRateText(g.returns)}</span>,
              },
              {
                key: "aksi",
                header: <span className="sr-only">Aksi</span>,
                align: "right",
                cell: (g) => (
                  <Link
                    to="/gerai/$slug"
                    params={{ slug: g.slug }}
                    aria-label={`Buka detail ${g.name}`}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-primary/40 hover:bg-brand-tint/40 hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    Detail <ArrowRightIcon aria-hidden className="size-3.5" />
                  </Link>
                ),
              },
            ]}
            mobile={(g) => {
              const ob = ONBOARDING_LABEL[g.onboarding_state ?? "not_connected"] ?? ONBOARDING_LABEL.not_connected!
              return (
                <div className="flex flex-col gap-2">
                  <div>
                    <GeraiLink slug={g.slug} name={g.name} />
                    <div className="text-xs break-all text-muted-foreground">{geraiHost(g.slug)}</div>
                    {g.demo ? <div className="text-xs text-muted-foreground">{DEMO_NOTE}</div> : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Marks g={g} />
                    {g.status === "suspended" ? <StatusBadge tone="danger">Dibekukan</StatusBadge> : <StatusBadge tone="safe">Aktif</StatusBadge>}
                    <StatusBadge tone={ob.tone}>{ob.label}</StatusBadge>
                    <StatusBadge tone="muted">Masking: {g.masking_enabled ? "Aktif" : "Nonaktif"}</StatusBadge>
                  </div>
                  <SellerLine g={g} now={now} />
                  <p className="text-xs text-muted-foreground tabular-nums">Paket 7 hari: {volumeText(g)} · Terakhir kirim: {dayText(g.terakhir_kirim)}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">Retur 30 hari: {returnRateText(g.returns)}</p>
                </div>
              )
            }}
          />
        </div>
      )}
    </SectionCard>
  )
}

interface DomainItem { hostname: string; role: string; state: string; cf_status: string | null; cf_ssl_status: string | null; created_at: number; last_checked_at: number | null; probe_ok_at: number | null; probe_failures: number; slug: string; name: string }
// Cloudflare custom-hostname and certificate states, in operator words (never the raw provider value, AGENTS.md §2).
const CF_STATE: Record<string, string> = { active: "aktif", pending: "menunggu DNS", pending_validation: "menunggu validasi", pending_issuance: "menunggu penerbitan sertifikat", pending_deployment: "menunggu pemasangan sertifikat", initializing: "disiapkan", moved: "DNS berubah", blocked: "diblokir", deleted: "dihapus", pending_deletion: "sedang dihapus", expired: "kedaluwarsa", validation_timed_out: "validasi kehabisan waktu", issuance_timed_out: "penerbitan kehabisan waktu" }
const cfText = (v: string | null) => (v ? (CF_STATE[v] ?? "status lain") : "—")
const DOMAIN_STATE: Record<string, { label: string; tone: "safe" | "warn" | "danger" }> = { pending: { label: "Menunggu DNS", tone: "warn" }, active: { label: "Aktif", tone: "safe" }, failed: { label: "Gagal", tone: "danger" }, moved: { label: "DNS berubah", tone: "danger" }, suspended: { label: "Dibekukan", tone: "danger" } }

// `Gerai › Domain Mitra` (spec 11 §7): every custom hostname, Cloudflare status, last probe, `Hapus` (TOTP + reason).
function Domains({ refreshTick }: { refreshTick: number }) {
  const [page, setPage] = useState(1)
  const { data, error, loading, reload } = useApi<{ items: DomainItem[]; quota: { used: number; allocated: number; checked_at: number } | null }>("/domains")
  useEffect(() => { if (refreshTick > 0) reload() }, [refreshTick, reload])
  const quota = data?.quota ? `Kuota Cloudflare ${data.quota.used}/${data.quota.allocated} · dicek ${formatDate(data.quota.checked_at)}` : "Kuota belum dicek"
  const done = (d: unknown) => `Pemeriksaan selesai: ${(d as { checked?: number }).checked ?? 0} domain diperiksa.`
  const paged = paginate(data?.items ?? [], page, DEFAULT_PAGE_SIZE)
  return (
    <SectionCard
      icon={GlobeIcon} title="Domain Mitra"
      description={`${quota}. Setelah domain aktif, tambahkan host ke widget Turnstile (runbook 2.1).`}
      action={<RecheckButton size="sm" label="Periksa Semua Domain" path="/domains/periksa" onDone={reload} done={done} />}
      flush
    >
      {loading ? (
        <div className="p-4 md:p-5"><LoadingState /></div>
      ) : error ? (
        <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
      ) : (
        <DataTableShell
          bare
          caption="Domain Mitra"
          rows={paged.items}
          rowKey={(d) => d.hostname}
          footer={paged.totalPages > 1 ? <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="domain" /> : undefined}
          empty={<EmptyState icon={GlobeIcon} title="Belum ada domain sendiri" body="Setiap gerai aktif memakai alamat <slug>.geraimitra.com. Domain sendiri gerai Pro tampil di sini." />}
          columns={[
            {
              key: "host",
              header: "Domain",
              wrap: true,
              cell: (d) => (
                <div className="max-w-52">
                  <span className="font-mono text-xs break-all text-slate-950">{d.hostname}</span>
                  {d.role === "redirect" ? <div className="text-xs text-muted-foreground">www → domain utama</div> : null}
                  <div className="text-xs text-muted-foreground @[56rem]:hidden">Domain {cfText(d.cf_status)} · SSL {cfText(d.cf_ssl_status)}{d.probe_ok_at ? ` · dicek ${formatDate(d.probe_ok_at)}` : ""}{d.probe_failures ? <> · <span className="font-medium text-danger">gagal {d.probe_failures}×</span></> : null}</div>
                </div>
              ),
            },
            {
              key: "gerai",
              header: "Gerai",
              wrap: true,
              cell: (d) => <Link to="/gerai/$slug" params={{ slug: d.slug }} title={d.name} className="block max-w-44 font-medium break-words text-primary underline-offset-4 hover:underline">{d.name}</Link>,
            },
            {
              key: "status",
              header: "Status",
              cell: (d) => {
                const st = DOMAIN_STATE[d.state] ?? { label: "Status lain", tone: "warn" as const }
                return <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
              },
            },
            {
              key: "cf",
              header: "Cloudflare / SSL",
              wrap: true,
              wide: true,
              cell: (d) => (
                <div className="flex max-w-44 flex-col gap-0.5 text-xs leading-snug text-muted-foreground">
                  <span>Domain: {cfText(d.cf_status)}</span>
                  <span>SSL: {cfText(d.cf_ssl_status)}</span>
                </div>
              ),
            },
            {
              key: "probe",
              header: "Pemeriksaan",
              wrap: true,
              wide: true,
              cell: (d) => (
                <div className="flex max-w-36 flex-col gap-0.5 text-xs leading-snug text-muted-foreground tabular-nums">
                  <span>{formatDate(d.probe_ok_at)}</span>
                  {d.probe_failures ? <span className="font-medium text-danger">Gagal {d.probe_failures}×</span> : null}
                </div>
              ),
            },
            {
              key: "act",
              header: <span className="sr-only">Aksi</span>,
              align: "right",
              cell: (d) => (
                <span className="inline-flex flex-wrap justify-end gap-1.5">
                  <RecheckButton size="sm" variant="ghost" label="Periksa Ulang" path="/domains/periksa" body={{ hostname: d.hostname }} onDone={reload} done={done} />
                  <ReasonAction label="Hapus" confirmLabel="Hapus domain" variant="destructive" path={`/domains/${encodeURIComponent(d.hostname)}/delete`} onDone={reload} target={`${d.hostname} (${d.name})`} hint="Menghapus custom hostname di Cloudflare (berhenti ditagih). Situs gerai kembali ke alamat bawaan." />
                </span>
              ),
            },
          ]}
          mobile={(d) => {
            const st = DOMAIN_STATE[d.state] ?? { label: "Status lain", tone: "warn" as const }
            return (
              <div className="flex flex-col gap-2 text-sm">
                <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs break-all text-slate-950">{d.hostname}</span><StatusBadge tone={st.tone}>{st.label}</StatusBadge></div>
                <Link to="/gerai/$slug" params={{ slug: d.slug }} className="flex min-h-11 items-center text-sm font-medium text-primary">{d.name}</Link>
                <p className="text-xs text-muted-foreground">Cloudflare: domain {cfText(d.cf_status)} · SSL {cfText(d.cf_ssl_status)}{d.probe_failures ? ` · gagal ${d.probe_failures}×` : ""}</p>
                <div className="flex flex-wrap gap-2">
                  <RecheckButton size="sm" label="Periksa Ulang" path="/domains/periksa" body={{ hostname: d.hostname }} onDone={reload} done={done} />
                  <ReasonAction label="Hapus" confirmLabel="Hapus domain" variant="destructive" path={`/domains/${encodeURIComponent(d.hostname)}/delete`} onDone={reload} target={`${d.hostname} (${d.name})`} hint="Menghapus custom hostname di Cloudflare (berhenti ditagih). Situs gerai kembali ke alamat bawaan." />
                </div>
              </div>
            )
          }}
        />
      )}
    </SectionCard>
  )
}
