import { useMemo, useState, type FormEvent } from "react"
import { geraiHost } from "../../lib/gerai-host"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { CheckIcon, ClockIcon, DownloadIcon, Grid3x3Icon, PercentIcon, SearchIcon, Settings2Icon, SlidersHorizontalIcon, SparklesIcon, StoreIcon, TrendingDownIcon, type LucideIcon } from "lucide-react"
import { toast } from "@shared/components/ui/sonner"
import { CourierLogo } from "@shared/components/admin/courier-logo"
import { DataTableShell, type Column } from "@shared/components/admin/data-table"
import { AnchorButton, LinkButton } from "@shared/components/admin/link-button"
import { EmptyState, ErrorState, LoadingState, MetricCard, MetricGrid, PageHeader, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "@shared/components/admin/pagination"
import { Button } from "@shared/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@shared/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@shared/components/ui/tabs"
import { Textarea } from "@shared/components/ui/textarea"
import { CauseBadges, formatDate, MetricStrip, RecheckButton } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { api, ApiError } from "../../lib/api"
import { useApi } from "../../lib/use-api"
import { stepUp } from "../../lib/step-up"
import { bpsText, CAUSE_TILE, recheckAllText, type CauseCounts } from "../../lib/discount"
import { RequestList } from "./permintaan"

type Tab = "gerai" | "permintaan" | "kebijakan"
type GeraiFilter = "semua" | "perlu" | "sesuai"

interface GeraiRow {
  id: string
  name: string
  slug: string
  sesuai: number
  /** Open discounts by cause, null when every one is `sesuai`; `perlu` = those someone has to act on. */
  causes: CauseCounts | null
  perlu: number
  /** Regular services whose discount is above the partner master (estimate, as in the per-gerai editor). */
  margin_negatif: number
  total: number
}

interface Band {
  defaultBps: number
  minBps: number
  maxBps: number
}

interface PartnerSchedule {
  masterDiscountBps: number
  extraPromoBps: number
  extraPromoNote: string | null
  platformMarginBps: number
  targetGeraiBps: number
}

interface BaseRow {
  serviceCode: string
  name: string
  serviceClass: string
  minBps?: number
  maxBps?: number
  label?: string | null
  prevMinBps?: number | null
  prevMaxBps?: number | null
  changedAt?: number | null
}

interface CourierPolicyRow {
  courierCode: string
  name: string
  band: Band | null
  schedule: PartnerSchedule | null
  base: BaseRow[]
}

interface PolicyData {
  platform: Band & { applySlaMinutes: number }
  couriers: CourierPolicyRow[]
  baseObservedAt: number | null
}

const rangeText = (min: number, max: number) => (min === max ? bpsText(min) : `${bpsText(min)}–${bpsText(max)}`)
/** A change within 7 days of the last check is flagged next to the value. */
const RECENT_MS = 7 * 86_400_000
const bandText = (b: Band) => `Min ${bpsText(b.minBps)} · Default ${bpsText(b.defaultBps)} · Maks ${bpsText(b.maxBps)}`
const toBps = (s: string) => {
  const t = s.trim().replace(",", ".")
  if (t === "") return Number.NaN
  return Math.round(Number(t) * 100)
}
const toPctInput = (bps: number) => String(bps / 100)
const totpRedirect = () => stepUp(window.location.pathname + window.location.search)

const META: Record<Tab, { title: string; description: string }> = {
  gerai: {
    title: "Diskon Gerai",
    description: "Pantau penerapan diskon ongkir per gerai. Pelanggan selalu membayar tarif normal Mengantar; selisih diskon dipantau otomatis terhadap estimasi live.",
  },
  permintaan: {
    title: "Permintaan ke Mengantar",
    description: "Diskon gerai yang belum sama dengan yang terbaca di Mengantar: sebabnya, langkah berikutnya, dan satu pesan siap kirim.",
  },
  kebijakan: {
    title: "Kebijakan Diskon",
    description: "Kelola tarif master partner Mengantar, margin platform 5%, dan batas diskon per ekspedisi.",
  },
}

const FILTER_TABS: Array<{ id: GeraiFilter; label: string }> = [
  { id: "semua", label: "Semua" },
  { id: "perlu", label: "Perlu ditindaklanjuti" },
  { id: "sesuai", label: "Semua sesuai" },
]

const activeFilterCls = (on: boolean) => (on ? "border-primary bg-brand-tint font-medium text-primary hover:bg-brand-tint-strong/60" : undefined)

export function TarifPage() {
  const { tab: raw } = useSearch({ strict: false }) as { tab?: string }
  const tab: Tab = raw === "permintaan" || raw === "kebijakan" ? raw : "gerai"
  const navigate = useNavigate()
  const [reloadTick, setReloadTick] = useState(0)
  const meta = META[tab]
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageHeader title={meta.title} description={meta.description}>
        {tab === "gerai" ? (
          <>
            <RecheckButton
              label="Verifikasi Ulang Diskon"
              busyLabel="Memverifikasi…"
              path="/tarif/verifikasi-ulang"
              onDone={() => setReloadTick((k) => k + 1)}
              done={(d) => recheckAllText(d as Parameters<typeof recheckAllText>[0])}
            />
            <Button variant="outline" onClick={() => void navigate({ to: "/tarif", search: { tab: "kebijakan" } })}>
              <SlidersHorizontalIcon aria-hidden /> Kebijakan &amp; Master
            </Button>
          </>
        ) : null}
        {tab === "permintaan" ? (
          <AnchorButton variant="outline" href="/api/owner/tarif/permintaan.csv">
            <DownloadIcon aria-hidden /> Unduh CSV
          </AnchorButton>
        ) : null}
        {tab === "kebijakan" ? (
          <Button variant="outline" onClick={() => void navigate({ to: "/tarif", search: {} })}>
            Lihat Daftar Gerai
          </Button>
        ) : null}
      </PageHeader>
      <Tabs value={tab} onValueChange={(v) => void navigate({ to: "/tarif", search: v === "gerai" ? {} : { tab: v as "permintaan" | "kebijakan" } })} className="min-w-0">
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
          <TabsList aria-label="Bagian tarif" className="w-max max-w-none min-w-full flex-nowrap md:min-w-0">
            <TabsTrigger value="gerai">Diskon Gerai</TabsTrigger>
            <TabsTrigger value="permintaan">Permintaan</TabsTrigger>
            <TabsTrigger value="kebijakan">Kebijakan Diskon</TabsTrigger>
          </TabsList>
        </div>
      </Tabs>
      {tab === "gerai" ? <GeraiList key={reloadTick} /> : tab === "permintaan" ? <RequestList /> : <Policy />}
    </div>
  )
}

function GeraiList() {
  const { data, error, loading, reload } = useApi<{ items: GeraiRow[]; counts: CauseCounts; work: number }>("/tarif/gerai")
  const [q, setQ] = useState("")
  const [filter, setFilter] = useState<GeraiFilter>("semua")
  const pageKey = `${q.trim()}|${filter}`
  const [pageState, setPageState] = useState({ key: pageKey, page: 1 })
  const page = pageState.key === pageKey ? pageState.page : 1

  const items = useMemo(() => data?.items ?? [], [data])
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return items.filter((g) => {
      if (filter === "perlu" && g.perlu === 0) return false
      if (filter === "sesuai" && (g.total === 0 || g.sesuai !== g.total)) return false
      if (!needle) return true
      return g.name.toLowerCase().includes(needle) || g.slug.toLowerCase().includes(needle)
    })
  }, [items, q, filter])
  const paged = paginate(filtered, page, DEFAULT_PAGE_SIZE)
  const hasFilter = Boolean(q.trim() || filter !== "semua")

  if (loading) return <LoadingState />
  if (error || !data) return <ErrorState message={error ?? "Gagal memuat daftar gerai."} onRetry={reload} />

  const cols: Array<Column<GeraiRow>> = [
    {
      key: "name",
      header: "Gerai",
      wrap: true,
      cell: (g) => (
        <div className="flex max-w-64 min-w-0 flex-col">
          <span className="font-medium break-words text-slate-950" title={g.name}>{g.name}</span>
          <span className="text-xs break-all text-muted-foreground">{geraiHost(g.slug)}</span>
        </div>
      ),
    },
    {
      // One status column (three count columns pushed `Atur Diskon` off a 1280 px screen).
      key: "status",
      header: "Status layanan",
      wrap: true,
      cell: (g) => (
        <div className="flex flex-wrap gap-1.5 tabular-nums">
          <CauseBadges sesuai={g.sesuai} causes={g.causes} />
          {g.margin_negatif > 0 ? <StatusBadge tone="danger">{g.margin_negatif} margin negatif</StatusBadge> : null}
        </div>
      ),
    },
    {
      key: "total",
      header: "Total layanan",
      align: "right",
      wide: true,
      cell: (g) => <span className="tabular-nums text-muted-foreground">{g.total}</span>,
    },
    {
      key: "act",
      header: "Aksi",
      align: "right",
      cell: (g) => (
        <LinkButton size="sm" variant="outline" to="/tarif/$tenantId" params={{ tenantId: g.id } as never}>
          Atur Diskon
        </LinkButton>
      ),
    },
  ]

  const metrics: Array<{ label: string; value: number; tone?: "warn"; icon: LucideIcon; to?: string }> = [
    { icon: StoreIcon, label: "Gerai aktif", value: items.length },
    { icon: CheckIcon, label: "Layanan sesuai", value: items.reduce((n, g) => n + g.sesuai, 0) },
    { icon: ClockIcon, label: "Perlu ditindaklanjuti", value: data.work, tone: data.work ? "warn" : undefined, to: "/tarif?tab=permintaan" },
    { icon: TrendingDownIcon, label: CAUSE_TILE.lebih_rendah, value: data.counts.lebih_rendah, tone: data.counts.lebih_rendah ? "warn" : undefined, to: "/tarif?tab=permintaan&sebab=lebih_rendah" },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <MetricStrip items={metrics} />
      <div className="@container hidden md:block">
        <MetricGrid>
          {metrics.map((m) => <MetricCard key={m.label} {...m} />)}
        </MetricGrid>
      </div>

      <SectionCard icon={PercentIcon} title="Ringkasan Diskon per Gerai" description="Klik Atur Diskon untuk melihat perbandingan Master Mengantar, Margin Platform, dan Diskon Gerai per layanan." flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 md:flex-row md:items-center md:justify-between md:px-5">
          <div className="relative w-full md:max-w-xs">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama atau slug gerai…" className="pl-9" aria-label="Cari gerai" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status diskon">
            {FILTER_TABS.map((f) => {
              const on = filter === f.id
              return (
                <Button key={f.id} type="button" size="sm" variant="outline" aria-pressed={on} className={`max-md:min-h-11 ${activeFilterCls(on) ?? ""}`} onClick={() => setFilter(f.id)}>
                  {f.label}
                </Button>
              )
            })}
          </div>
        </div>
        <DataTableShell
          bare
          caption="Diskon per gerai"
          columns={cols}
          rows={paged.items}
          rowKey={(g) => g.id}
          footer={paged.totalPages > 1 ? <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={(p) => setPageState({ key: pageKey, page: p })} itemLabel="gerai" /> : undefined}
          empty={
            <EmptyState
              title={items.length === 0 ? "Belum ada gerai" : "Tidak ada gerai cocok"}
              body={items.length === 0 ? "Aturan diskon dibuat otomatis saat pengajuan gerai disetujui." : "Ubah kata kunci atau filter status di atas."}
              action={hasFilter ? <Button type="button" variant="outline" size="sm" onClick={() => { setQ(""); setFilter("semua") }}>Hapus Filter</Button> : undefined}
            />
          }
          mobile={(g) => (
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-slate-950">{g.name}</div>
                  <div className="text-xs break-all text-muted-foreground">{geraiHost(g.slug)}</div>
                </div>
                <LinkButton size="sm" variant="outline" to="/tarif/$tenantId" params={{ tenantId: g.id } as never}>
                  Atur
                </LinkButton>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
                <CauseBadges sesuai={g.sesuai} causes={g.causes} />
                {g.margin_negatif > 0 ? <StatusBadge tone="danger">{g.margin_negatif} margin negatif</StatusBadge> : null}
              </div>
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}

function Policy() {
  const { data, error, loading, reload } = useApi<PolicyData>("/tarif/kebijakan")
  const [editBandCourier, setEditBandCourier] = useState<CourierPolicyRow | null>(null)
  const [editMasterCourier, setEditMasterCourier] = useState<CourierPolicyRow | null>(null)

  if (loading) return <LoadingState />
  if (error || !data) return <ErrorState message={error ?? "Gagal memuat kebijakan diskon."} onRetry={reload} />

  const cols: Array<Column<CourierPolicyRow>> = [
    {
      key: "courier",
      header: "Ekspedisi",
      cell: (c) => (
        <div className="flex items-center gap-2.5">
          <CourierLogo code={c.courierCode} name={c.name} decorative />
          <div className="min-w-0">
            <div className="font-medium text-slate-950">{c.name}</div>
            {c.schedule?.extraPromoNote ? <div className="max-w-48 text-xs whitespace-normal text-muted-foreground">{c.schedule.extraPromoNote}</div> : null}
          </div>
        </div>
      ),
    },
    {
      key: "master",
      header: "Master",
      align: "right",
      cell: (c) =>
        c.schedule ? (
          <span className="whitespace-nowrap font-medium text-slate-950">
            {bpsText(c.schedule.masterDiscountBps)}
            {c.schedule.extraPromoBps > 0 ? <span className="ml-1 text-xs font-medium text-primary">+{bpsText(c.schedule.extraPromoBps)}*</span> : null}
          </span>
        ) : (
          "—"
        ),
    },
    {
      key: "margin",
      header: "Margin",
      align: "right",
      cell: (c) => (c.schedule ? <span className="font-medium text-primary">{bpsText(c.schedule.platformMarginBps)}</span> : "—"),
    },
    {
      key: "target",
      header: "Target Gerai",
      align: "right",
      cell: (c) => (c.schedule ? <span className="font-semibold text-safe">{bpsText(c.schedule.targetGeraiBps)}</span> : "—"),
    },
    {
      key: "band",
      header: "Batas Aktif",
      wrap: true,
      wide: true,
      cell: (c) => {
        const eff = c.band ?? data.platform
        return (
          <div className="flex flex-col items-start gap-1 tabular-nums">
            <span className="whitespace-nowrap text-sm font-medium">Min {bpsText(eff.minBps)} · Maks {bpsText(eff.maxBps)}</span>
            <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-medium">
              Default {bpsText(eff.defaultBps)}
              <StatusBadge tone={c.band ? "safe" : "muted"}>{c.band ? "Khusus kurir" : "Default platform"}</StatusBadge>
            </span>
          </div>
        )
      },
    },
    {
      key: "act",
      header: "Aksi",
      align: "right",
      cell: (c) => (
        <div className="flex flex-wrap justify-end gap-1">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditBandCourier(c)}>
            Ubah Batas
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditMasterCourier(c)}>
            Ubah Master
          </Button>
        </div>
      ),
    },
  ]

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <SectionCard
        icon={Grid3x3Icon} title="Matriks Master Partner Mengantar & Batas per Ekspedisi"
        description="Tarif master dari Mengantar dikurangi Margin Platform (5%) menghasilkan Target Diskon Gerai (maks. 25% reguler, 10% Pos). Mengubah batas tidak otomatis menimpa aturan gerai yang sudah berjalan."
        action={
          <ReasonAction
            label="Terapkan Batas Standar Partner"
            confirmLabel="Terapkan ke Semua Ekspedisi"
            variant="outline"
            path="/tarif/kebijakan/terapkan-standar"
            onDone={reload}
            hint="Mengunci batas khusus per ekspedisi ke Target Gerai (Master − Margin: 20%–25% reguler, 10% Pos Indonesia) agar margin 5% platform terlindungi. Aturan gerai lama (seperti akun BYOK) tidak otomatis berubah."
          />
        }
        flush
      >
        <DataTableShell
          bare
          caption="Jadwal diskon master partner dan batas per ekspedisi"
          columns={cols}
          rows={data.couriers}
          rowKey={(c) => c.courierCode}
          mobile={(c) => {
            const eff = c.band ?? data.platform
            return (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                  <CourierLogo code={c.courierCode} name={c.name} decorative />
                  <span className="font-medium text-slate-950">{c.name}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs tabular-nums">
                  <div>
                    <div className="text-muted-foreground">Master</div>
                    <div className="font-medium">{c.schedule ? `${bpsText(c.schedule.masterDiscountBps)}${c.schedule.extraPromoBps ? ` +${bpsText(c.schedule.extraPromoBps)}*` : ""}` : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Margin</div>
                    <div className="font-medium text-primary">{c.schedule ? bpsText(c.schedule.platformMarginBps) : "—"}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Target Gerai</div>
                    <div className="font-semibold text-safe">{c.schedule ? bpsText(c.schedule.targetGeraiBps) : "—"}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <span className="text-muted-foreground">Batas aktif: <strong className="text-slate-900">{bandText(eff)}</strong></span>
                  <StatusBadge tone={c.band ? "safe" : "muted"}>{c.band ? "Khusus kurir" : "Default platform"}</StatusBadge>
                </div>
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditBandCourier(c)}>Ubah Batas</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setEditMasterCourier(c)}>Ubah Master</Button>
                </div>
              </div>
            )
          }}
        />
      </SectionCard>

      <BaseDiscounts data={data} onChecked={reload} />

      <SectionCard icon={Settings2Icon} title="Kebijakan Default Platform" description="Berlaku untuk ekspedisi yang belum memiliki batas khusus kurir serta batas waktu verifikasi penerapan Mengantar (SLA).">
        <PlatformBandForm platform={data.platform} onSaved={reload} />
      </SectionCard>

      {editBandCourier ? (
        <CourierBandDialog
          courier={editBandCourier}
          platform={data.platform}
          onClose={() => setEditBandCourier(null)}
          onSaved={() => {
            setEditBandCourier(null)
            reload()
          }}
        />
      ) : null}

      {editMasterCourier ? (
        <MasterScheduleDialog
          courier={editMasterCourier}
          onClose={() => setEditMasterCourier(null)}
          onSaved={() => {
            setEditMasterCourier(null)
            reload()
          }}
        />
      ) : null}
    </div>
  )
}

type BaseLine = BaseRow & { courierCode: string; courierName: string; targetBps: number | null }

/**
 * `Diskon Dasar Mengantar` (TASK-739): the discount a regular Mengantar seller gets per service, read daily from
 * Mengantar's public estimate, next to the partner target. Reference only: nothing here changes a gerai or a default.
 */
function BaseDiscounts({ data, onChecked }: { data: PolicyData; onChecked: () => void }) {
  // "Recent" is measured from the last check, not the clock (render stays pure).
  const now = data.baseObservedAt ?? 0
  const rows: BaseLine[] = data.couriers.flatMap((c) =>
    c.base.map((b) => ({ ...b, courierCode: c.courierCode, courierName: c.name, targetBps: b.serviceClass === "cargo" ? null : (c.schedule?.targetGeraiBps ?? null) })),
  )
  const value = (b: BaseLine) => (b.minBps === undefined || b.maxBps === undefined ? "—" : rangeText(b.minBps, b.maxBps))
  const changed = (b: BaseLine) =>
    b.changedAt && now - b.changedAt < RECENT_MS ? (
      <StatusBadge tone="warn">
        Berubah {formatDate(b.changedAt)}
        {b.prevMinBps !== null && b.prevMinBps !== undefined && b.prevMaxBps !== null && b.prevMaxBps !== undefined ? ` (dari ${rangeText(b.prevMinBps, b.prevMaxBps)})` : ""}
      </StatusBadge>
    ) : null
  const cols: Array<Column<BaseLine>> = [
    {
      key: "svc",
      header: "Layanan",
      cell: (b) => (
        <div className="flex items-center gap-2.5">
          <CourierLogo code={b.courierCode} name={b.courierName} decorative />
          <span className="font-medium text-slate-950">{b.name}</span>
        </div>
      ),
    },
    { key: "base", header: "Dasar Mengantar", align: "right", cell: (b) => <span className="whitespace-nowrap font-medium tabular-nums">{value(b)}</span> },
    { key: "target", header: "Target Gerai", align: "right", cell: (b) => <span className="whitespace-nowrap tabular-nums text-safe">{b.targetBps === null ? "—" : bpsText(b.targetBps)}</span> },
    { key: "chg", header: "Perubahan", wrap: true, wide: true, cell: (b) => changed(b) ?? <span className="text-muted-foreground">—</span> },
  ]
  return (
    <SectionCard
      icon={PercentIcon} title="Diskon Dasar Mengantar"
      description={`Diskon seller biasa per layanan, dibaca otomatis tiap hari pukul 02.00 WIB dari cek ongkir publik Mengantar (tiga rute contoh; rentang berarti berbeda per rute). Hanya pembanding: tidak mengubah diskon gerai atau default. ${data.baseObservedAt ? `Terakhir dicek ${formatDate(data.baseObservedAt)}.` : "Belum pernah dicek."}`}
      action={
        <RecheckButton
          label="Cek Sekarang"
          path="/tarif/kebijakan/dasar-mengantar"
          onDone={onChecked}
          done={(d) => {
            const r = d as { services: number; changed: string[] }
            return r.changed.length ? `${r.changed.length} layanan berubah: ${r.changed.join("; ")}` : `${r.services} layanan dicek, tidak ada perubahan.`
          }}
        />
      }
      flush
    >
      <DataTableShell
        bare
        caption="Diskon dasar Mengantar per layanan"
        columns={cols}
        rows={rows}
        rowKey={(b) => b.serviceCode}
        mobile={(b) => (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2.5">
              <CourierLogo code={b.courierCode} name={b.courierName} decorative />
              <span className="font-medium text-slate-950">{b.name}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums">
              <span>Dasar Mengantar <strong className="text-slate-950">{value(b)}</strong></span>
              <span>Target Gerai <strong className="text-safe">{b.targetBps === null ? "—" : bpsText(b.targetBps)}</strong></span>
            </div>
            {changed(b)}
          </div>
        )}
      />
    </SectionCard>
  )
}

function PlatformBandForm({ platform, onSaved }: { platform: Band & { applySlaMinutes: number }; onSaved: () => void }) {
  const [min, setMin] = useState(toPctInput(platform.minBps))
  const [def, setDef] = useState(toPctInput(platform.defaultBps))
  const [max, setMax] = useState(toPctInput(platform.maxBps))
  const [sla, setSla] = useState(String(platform.applySlaMinutes))
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    const minBps = toBps(min)
    const defaultBps = toBps(def)
    const maxBps = toBps(max)
    const applySlaMinutes = sla.trim() === "" ? Number.NaN : Number(sla)
    if (!Number.isFinite(minBps) || !Number.isFinite(defaultBps) || !Number.isFinite(maxBps) || !Number.isInteger(applySlaMinutes)) {
      setErr("Isi semua kolom persentase dan SLA dengan angka yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api("/tarif/kebijakan/platform", {
        body: { band: { minBps, defaultBps, maxBps }, applySlaMinutes, reason },
      })
      setReason("")
      toast.success("Kebijakan default platform tersimpan.")
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan kebijakan.")
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field>
          <FieldLabel htmlFor="pol-min">Minimum (%)</FieldLabel>
          <Input id="pol-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-def">Default gerai baru (%)</FieldLabel>
          <Input id="pol-def" inputMode="decimal" value={def} onChange={(e) => setDef(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-max">Maksimum (%)</FieldLabel>
          <Input id="pol-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className="tabular-nums" />
        </Field>
        <Field>
          <FieldLabel htmlFor="pol-sla">SLA Mengantar (menit)</FieldLabel>
          <Input id="pol-sla" inputMode="numeric" value={sla} onChange={(e) => setSla(e.target.value)} className="tabular-nums" />
        </Field>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field className="flex-1">
          <FieldLabel htmlFor="pol-reason">Alasan perubahan (wajib, dicatat di log audit)</FieldLabel>
          <Textarea id="pol-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Contoh: Penyesuaian SLA penerapan tim Mengantar" />
        </Field>
        <Button type="submit" disabled={pending || reason.trim().length < 5}>
          {pending ? "Menyimpan…" : "Simpan Default Platform"}
        </Button>
      </div>
      {err ? <FieldError>{err}</FieldError> : null}
    </form>
  )
}

function CourierBandDialog({ courier, platform, onClose, onSaved }: { courier: CourierPolicyRow; platform: Band; onClose: () => void; onSaved: () => void }) {
  const cur = courier.band ?? platform
  const [min, setMin] = useState(toPctInput(cur.minBps))
  const [def, setDef] = useState(toPctInput(cur.defaultBps))
  const [max, setMax] = useState(toPctInput(cur.maxBps))
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  function fillFromMaster() {
    if (!courier.schedule) return
    const target = courier.schedule.targetGeraiBps
    const minBps = Math.min(platform.minBps, target)
    setMin(toPctInput(minBps))
    setDef(toPctInput(target))
    setMax(toPctInput(target))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const minBps = toBps(min)
    const defaultBps = toBps(def)
    const maxBps = toBps(max)
    if (!Number.isFinite(minBps) || !Number.isFinite(defaultBps) || !Number.isFinite(maxBps)) {
      setErr("Isi kolom minimum, default, dan maksimum dengan angka persentase yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/kurir/${courier.courierCode}`, {
        body: { band: { minBps, defaultBps, maxBps }, reason },
      })
      toast.success(`Batas diskon ${courier.name} diperbarui.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan batas kurir.")
    } finally {
      setPending(false)
    }
  }

  async function resetToPlatform() {
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/kurir/${courier.courierCode}`, { body: { band: null, reason } })
      toast.success(`${courier.name} dikembalikan ke batas default platform.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal mereset batas kurir.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Batas Diskon — {courier.name}</DialogTitle>
          <DialogDescription>
            {courier.schedule
              ? `Master Mengantar ${bpsText(courier.schedule.masterDiscountBps)}${courier.schedule.extraPromoBps ? ` + ${bpsText(courier.schedule.extraPromoBps)}*` : ""} · Margin Platform ${bpsText(courier.schedule.platformMarginBps)} · Target Gerai ${bpsText(courier.schedule.targetGeraiBps)}.`
              : "Batas minimum, default, dan maksimum yang diizinkan untuk ekspedisi ini."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          {courier.schedule ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
              <span className="text-muted-foreground">Kunci default &amp; plafon atas ke Target Gerai?</span>
              <Button type="button" size="sm" variant="outline" onClick={fillFromMaster}>
                <SparklesIcon aria-hidden /> Pakai Target Gerai
              </Button>
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="cb-min">Minimum (%)</FieldLabel>
              <Input id="cb-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-def">Default (%)</FieldLabel>
              <Input id="cb-def" inputMode="decimal" value={def} onChange={(e) => setDef(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-max">Maksimum (%)</FieldLabel>
              <Input id="cb-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className="tabular-nums" />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="cb-reason">Alasan perubahan (wajib, dicatat di log audit)</FieldLabel>
            <Textarea id="cb-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} />
          </Field>
          {err ? <FieldError>{err}</FieldError> : null}
          <DialogFooter className="flex-wrap justify-between gap-2 sm:justify-between">
            {courier.band ? (
              <Button type="button" variant="ghost" disabled={pending || reason.trim().length < 5} onClick={() => void resetToPlatform()}>
                Kembalikan ke Bawaan Platform
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Batal</Button>
              <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Batas"}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MasterScheduleDialog({ courier, onClose, onSaved }: { courier: CourierPolicyRow; onClose: () => void; onSaved: () => void }) {
  const s = courier.schedule
  const [master, setMaster] = useState(toPctInput(s?.masterDiscountBps ?? 3000))
  const [extra, setExtra] = useState(toPctInput(s?.extraPromoBps ?? 0))
  const [margin, setMargin] = useState(toPctInput(s?.platformMarginBps ?? 500))
  const [note, setNote] = useState(s?.extraPromoNote ?? "")
  const [reason, setReason] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const masterBps = toBps(master)
  const marginBps = toBps(margin)
  const validPreview = Number.isFinite(masterBps) && Number.isFinite(marginBps) && masterBps >= marginBps
  const targetPreview = validPreview ? masterBps - marginBps : null

  async function save(e: FormEvent) {
    e.preventDefault()
    const masterDiscountBps = toBps(master)
    const extraPromoBps = extra.trim() === "" ? 0 : toBps(extra)
    const platformMarginBps = toBps(margin)
    if (!Number.isFinite(masterDiscountBps) || !Number.isFinite(extraPromoBps) || !Number.isFinite(platformMarginBps)) {
      setErr("Isi kolom master, promo ekstra, dan margin dengan angka persentase yang valid.")
      return
    }
    setPending(true)
    setErr(null)
    try {
      await api(`/tarif/kebijakan/master/${courier.courierCode}`, {
        body: {
          masterDiscountBps,
          extraPromoBps,
          platformMarginBps,
          extraPromoNote: note.trim() || null,
          reason,
        },
      })
      toast.success(`Jadwal master ${courier.name} tersimpan.`)
      onSaved()
    } catch (e2) {
      if (e2 instanceof ApiError && e2.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect()
      setErr(e2 instanceof ApiError ? e2.body.message : "Gagal menyimpan jadwal master.")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Jadwal Master Partner — {courier.name}</DialogTitle>
          <DialogDescription>Referensi tarif resmi dari Mengantar dan porsi margin platform GeraiExpress.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="ms-master">Master (%)</FieldLabel>
              <Input id="ms-master" inputMode="decimal" value={master} onChange={(e) => setMaster(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="ms-extra">Promo ekstra (%)</FieldLabel>
              <Input id="ms-extra" inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} className="tabular-nums" />
            </Field>
            <Field>
              <FieldLabel htmlFor="ms-margin">Margin platform (%)</FieldLabel>
              <Input id="ms-margin" inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} className="tabular-nums" />
            </Field>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs tabular-nums">
            Target Diskon Gerai: <strong className="text-safe">{targetPreview !== null ? bpsText(targetPreview) : "—"}</strong>
            {Number.isFinite(toBps(extra)) && toBps(extra) > 0 ? <span className="text-muted-foreground"> (+ {bpsText(toBps(extra))}* promo ekstra)</span> : null}
          </div>
          <Field>
            <FieldLabel htmlFor="ms-note">Catatan promo (opsional)</FieldLabel>
            <Input id="ms-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Contoh: Promo ekstra berlaku mengikuti ketentuan Mengantar" />
            <FieldDescription>Ditampilkan di bawah nama ekspedisi pada tabel kebijakan.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="ms-reason">Alasan perubahan (wajib, dicatat di log audit)</FieldLabel>
            <Textarea id="ms-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} />
          </Field>
          {err ? <FieldError>{err}</FieldError> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Batal</Button>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Simpan Master"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
