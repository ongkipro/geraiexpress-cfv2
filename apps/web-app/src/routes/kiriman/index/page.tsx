import { MAX_SPAN_DAYS, paramsOf, periodFromParams, rangeLabel, resolvePreset, wibDay, type Period } from "@gx/domain/period"
import { COD_MODE_LABEL as MODE, PAYMENT_METHOD_LABEL as METHOD } from "@gx/domain/status"
import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { DownloadIcon, EllipsisIcon, LayersIcon, PanelRightOpenIcon, PrinterIcon, RotateCcwIcon, SearchIcon, SearchXIcon, SlidersHorizontalIcon, XIcon } from "lucide-react"
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { CourierFilter } from "../../../components/admin/courier-filter"
import { DataTableShell } from "../../../components/admin/data-table"
import { AnchorButton, LinkButton } from "../../../components/admin/link-button"
import { CalloutAlert, SectionCard, TabStrip } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav } from "../../../components/admin/pagination"
import { FormAlert } from "../../../components/auth/auth-card"
import { PeriodFilter } from "../../../components/period-filter/period-filter"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../../components/ui/alert-dialog"
import { Button } from "../../../components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../../components/ui/dropdown-menu"
import { Input } from "../../../components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../../components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { useIsMobile } from "../../../hooks/use-mobile"
import { api, ApiError } from "../../../lib/api"
import { courierLabel } from "../../../lib/status"
import { FROM_LIST } from "../../../lib/use-back-to-list"
import { rawParam, wibClock } from "../../../lib/utils"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { rp } from "../../kasir/quote-panel"
import { Kendala } from "../kendala/page"
import { PayDialog, type PayMethod } from "../pay-dialog"
import { PickupQueue } from "../pickup/page"
import { MejaRetur } from "../retur/page"
import { ListStatus, kg, BookingParties, BookingStatus, ProcessBooking, SpamBooking, PickupFailedChip, RowCheck, ArtiStatus, Payment } from "./cells"
import { type Row, type Tab, type ListResp, EMPTY_BODY, TABS, STATION, CSV_MAX_ROWS, time, newKey, type Search, LazyPeek, useWide, MAX_PILIH, isBooking, printable, unissued, payable, STUCK, countTone } from "./types"

export { ListStatus, Payment } from "./cells"

export function KirimanPage() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const phone = useIsMobile()
  const search = useSearch({ strict: false }) as Search
  const navigate = useNavigate()
  const [mountedAt] = useState(() => Date.now())
  const rawTab = search.tab
  const validTab = rawTab && (TABS.some((t) => t.id === rawTab) || rawTab in STATION) ? rawTab : "semua"
  const tab: Tab = validTab
  const asked = !!(search.periode || (search.dari && search.sampai))
  const period = useMemo(() => (asked ? periodFromParams(search, mountedAt) : resolvePreset("30d", mountedAt)), [asked, search, mountedAt])
  // Work queues: without a chosen period the server lists every open INV, so the Beranda count equals this list.
  const backlog = tab === "belum-dibayar" || tab === "menunggu-saldo"
  const allTime = backlog && !asked
  const searchQ = search.q ?? ""
  const [prevSearchQ, setPrevSearchQ] = useState(searchQ)
  const [q, setQ] = useState(searchQ)
  if (prevSearchQ !== searchQ) {
    setPrevSearchQ(searchQ)
    setQ(searchQ)
  }
  const [data, setData] = useState<ListResp | null>(null)
  const [loadedQs, setLoadedQs] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ qs: string; msg: string } | null>(null)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [justPaid, setJustPaid] = useState<string | null>(null)
  const [justPaidQs, setJustPaidQs] = useState<string | null>(null)
  const [payRow, setPayRow] = useState<Row | null>(null)
  const [payOpen, setPayOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const [payErr, setPayErr] = useState<string | null>(null)
  const [payKey, setPayKey] = useState(newKey)
  const [spamRow, setSpamRow] = useState<Row | null>(null)
  const [spamBusy, setSpamBusy] = useState(false)
  const [spamErr, setSpamErr] = useState<string | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const station = STATION[tab]
  const wide = useWide()
  const router = useRouter()
  const lihat = wide && search.lihat !== undefined ? rawParam("lihat") : null
  const [peekMounted, setPeekMounted] = useState(false)
  if (lihat && !peekMounted) setPeekMounted(true)
  // The slug whose panel this page pushed as a history entry: closing it then goes Back instead of pushing again.
  const [pushedPeek, setPushedPeek] = useState<string | null>(null)
  const peekReturn = useRef<string | null>(null)
  const tableRef = useRef<HTMLDivElement>(null)
  const macet = STUCK.some((o) => o.value && o.value === String(search.macet ?? "")) ? String(search.macet) : ""
  // `?terbit=1` (the Beranda figures): the INVs those figures count, on their issue time.
  const terbit = String(search.terbit ?? "") === "1"
  const rawPage = Number(search.page)
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1
  const filterQs = useMemo(() => new URLSearchParams({ tab, ...(search.q ? { q: search.q } : {}), ...(search.cetak ? { cetak: search.cetak } : {}), ...(macet ? { macet } : {}), ...(terbit ? { terbit: "1" } : {}), ...(search.kurir ? { kurir: search.kurir } : {}), ...(asked ? paramsOf(period) : {}) }).toString(), [tab, search.q, search.cetak, macet, terbit, search.kurir, asked, period])
  const qs = useMemo(() => `${filterQs}&page=${page}&limit=${DEFAULT_PAGE_SIZE}`, [filterQs, page])
  // Only the latest request may paint: an earlier (e.g. unfiltered) response that resolves after a search must not
  // overwrite the filtered list.
  const [loadedAt, setLoadedAt] = useState<number | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    if (station) return
    api<ListResp>(`/shipments?${qs}`)
      .then((d) => {
        if (mine !== gen.current) return
        setErrState(null)
        setData(d)
        setLoadedQs(qs)
        setLoadedAt(Date.now())
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ qs, msg: e instanceof ApiError ? e.body.message : "Daftar kiriman tidak dapat dimuat." })
        setLoadedQs(qs)
      })
  }, [qs, station])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  // DEC-276: no polling; coming back to the tab re-reads the list once it is 5 minutes old.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && loadedAt !== null && Date.now() - loadedAt > 5 * 60_000) load()
    }
    document.addEventListener("visibilitychange", onShow)
    return () => document.removeEventListener("visibilitychange", onShow)
  }, [load, loadedAt])
  const error = errState?.qs === qs ? errState.msg : null
  const refreshing = !station && data !== null && loadedQs !== qs && !error
  const go = (p: Partial<Search>) => {
    const resetPage = !("page" in p)
    void navigate({ to: "/kiriman", search: { ...search, ...p, lihat: undefined, ...(resetPage ? { page: undefined } : {}) } as never, resetScroll: !("q" in p) })
  }
  // Bulk selection (visual 11 §4): printable rows only, at most 50, cleared when the tab or a filter changes.
  const [sel, setSel] = useState<string[]>([])
  const [selFor, setSelFor] = useState(filterQs)
  const [selMsg, setSelMsg] = useState<string | null>(null)
  if (selFor !== filterQs) {
    setSelFor(filterQs)
    setSel([])
    setSelMsg(null)
  }
  const anchor = useRef<string | null>(null)
  const shiftHeld = useRef(false)
  function toggleRow(slug: string, checked: boolean) {
    const onPage = (data?.items ?? []).filter(printable).map((r) => r.slug)
    const from = anchor.current ? onPage.indexOf(anchor.current) : -1
    const to = onPage.indexOf(slug)
    const range = shiftHeld.current && from >= 0 && to >= 0 ? onPage.slice(Math.min(from, to), Math.max(from, to) + 1) : [slug]
    shiftHeld.current = false
    anchor.current = slug
    if (!checked) {
      setSel(sel.filter((x) => !range.includes(x)))
      setSelMsg(null)
      return
    }
    const add = range.filter((x) => !sel.includes(x))
    const room = Math.max(MAX_PILIH - sel.length, 0)
    setSelMsg(add.length > room ? `Maksimal ${MAX_PILIH} kiriman sekali cetak.` : null)
    setSel([...sel, ...add.slice(0, room)])
  }
  function clearSel() {
    setSel([])
    setSelMsg(null)
    anchor.current = null
  }
  function openPeek(slug: string) {
    peekReturn.current = slug
    setPushedPeek(slug)
    void navigate({ to: "/kiriman", search: { ...search, lihat: slug } as never })
  }
  function closePeek() {
    const pushed = pushedPeek !== null && pushedPeek === lihat
    // Opened from a shared link: focus still lands on that row's ↗ when it is on this page.
    peekReturn.current ??= lihat
    setPushedPeek(null)
    if (pushed) router.history.back()
    else void navigate({ to: "/kiriman", search: { ...search, lihat: undefined } as never, replace: true })
  }
  const peekFocus = () => {
    const slug = peekReturn.current ?? lihat
    return slug ? tableRef.current?.querySelector<HTMLElement>(`[data-peek="${slug}"]`) ?? null : null
  }
  // ≥ 1024 px: a click anywhere on a table row (not on its link, button or checkbox) opens the panel.
  function onTableClick(e: MouseEvent) {
    if (!wide) return
    const t = e.target as HTMLElement
    if (t.closest("a, button, input, label, [role=checkbox]")) return
    const btn = t.closest("tr")?.querySelector<HTMLElement>("[data-peek]")
    const slug = btn?.dataset.peek
    if (slug) openPeek(slug)
  }
  function openPayDialog(r: Row) {
    setPayRow(r)
    setPayOpen(true)
    setPayErr(null)
    setPayKey(newKey())
  }
  async function confirmPay(method: PayMethod, cashReceivedIdr: number | undefined) {
    if (!payRow || paying) return
    setPaying(true)
    setPayErr(null)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/shipments/${payRow.slug}/payment`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "idempotency-key": payKey },
        body: JSON.stringify({ method, expectedDueIdr: payRow.counter_due_idr, cashReceivedIdr }),
      })
      const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
      if (!j?.ok) {
        setPayErr(j?.error?.message ?? "Pembayaran gagal dicatat. Coba lagi.")
        return
      }
      setMsg({ tone: "safe", text: `INV ${payRow.slug.toUpperCase()} ditandai lunas (${METHOD[method] ?? method}).` })
      setJustPaid(payRow.slug)
      setJustPaidQs(qs)
      setPayOpen(false)
      load()
    } catch {
      setPayErr("Koneksi terputus saat mencatat pembayaran. Coba lagi.")
    } finally {
      setPaying(false)
    }
  }
  async function confirmSpam() {
    if (!spamRow || spamBusy) return
    setSpamBusy(true)
    setSpamErr(null)
    try {
      await api<{ blocked: true }>(`/minisite-drafts/${encodeURIComponent(spamRow.slug)}/spam`, { body: {} })
      setMsg({ tone: "safe", text: `INV ${spamRow.slug.toUpperCase()} ditandai spam. Nomor diblokir dari Kirim dari Rumah selama 90 hari.` })
      setSpamRow(null)
      load()
    } catch (e) {
      setSpamErr(e instanceof ApiError ? e.body.message : "Gagal menandai spam. Coba lagi.")
    } finally {
      setSpamBusy(false)
    }
  }
  const rows = data?.items ?? []
  const exportHref = `/api/app/shipments-export.csv?${filterQs}`
  // The CSV holds INVs; a pre-booking has none yet, so its tab offers no file.
  const canExport = owner && tab !== "draf-qr"
  // A pre-booking has no courier, label or movement either: only search and period apply there.
  const parcels = tab !== "draf-qr"
  const filtered = !!(search.q || search.cetak || macet || terbit || search.kurir || asked)
  // The widest range the period filter accepts (MAX_SPAN_DAYS), offered when nothing matches a narrower one.
  const widest = { dari: wibDay(mountedAt - (MAX_SPAN_DAYS - 1) * 86_400_000), sampai: wibDay(mountedAt) }
  if (station) {
    return (
      <div className="min-w-0">
        <PageTitle title={station} />
        {tab === "pickup" ? <PickupQueue /> : tab === "retur" ? <MejaRetur /> : <Kendala />}
      </div>
    )
  }
  return (
    <div className={`flex flex-col gap-4 md:gap-5 min-w-0 ${refreshing ? "opacity-75 transition-opacity" : ""} ${sel.length ? "pb-24" : ""}`}>
      <PageTitle title="Kiriman" inlineActions={phone}>
        {phone ? (
          // DEC-260 (TASK-725): the bulk actions sit under one `⋯` on phones instead of two rows of buttons.
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" className="shrink-0" />}>
              <EllipsisIcon aria-hidden data-icon="inline-start" /> Aksi lain
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem render={<Link to="/kasir/multi" />}><LayersIcon aria-hidden /> Paket Massal</DropdownMenuItem>
              <DropdownMenuItem render={<Link to="/kiriman/cetak-massal" />}><PrinterIcon aria-hidden /> Cetak Resi Massal</DropdownMenuItem>
              {canExport ? <DropdownMenuItem render={<a href={exportHref} />}><DownloadIcon aria-hidden /> Ekspor CSV</DropdownMenuItem> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <>
            <LinkButton variant="outline" to="/kasir/multi"><LayersIcon aria-hidden data-icon="inline-start" /> Paket Massal</LinkButton>
            <LinkButton variant="outline" to="/kiriman/cetak-massal"><PrinterIcon aria-hidden data-icon="inline-start" /> Cetak Resi Massal</LinkButton>
            {canExport ? <AnchorButton variant="outline" href={exportHref}><DownloadIcon aria-hidden data-icon="inline-start" /> Ekspor CSV</AnchorButton> : null}
          </>
        )}
      </PageTitle>
      <TabStrip
        ariaLabel="Status kiriman"
        activeId={tab}
        items={TABS.map((t) => {
          const count = data?.counts[t.id]
          return {
            id: t.id,
            label: t.label,
            to: "/kiriman",
            search: { ...search, tab: t.id === "semua" ? undefined : t.id, page: undefined, jalan: undefined, selesai: undefined, lihat: undefined, ...(t.id === "draf-qr" ? { kurir: undefined, cetak: undefined, macet: undefined, terbit: undefined } : {}) },
            badge: count !== undefined && count !== null ? { count, tone: countTone(t.id, count, t.id === tab) } : null,
          }
        })}
      />
      {(() => {
        const secondaryFilterCount = [search.kurir, search.cetak, macet, terbit, asked].filter(Boolean).length
        const hasSecondary = secondaryFilterCount > 0
        // The search text stays: it has its own field and clear button.
        const resetFilters = () => {
          go({ cetak: undefined, macet: undefined, terbit: undefined, kurir: undefined, periode: undefined, dari: undefined, sampai: undefined })
        }
        const searchForm = (
          <form role="search" className="flex min-w-0 flex-1 items-center gap-1.5 max-md:basis-full md:min-w-48 lg:min-w-72" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() || undefined }) }}>
            <div className="relative min-w-0 flex-1">
              <label htmlFor="cari-kiriman" className="sr-only">Cari INV, resi, nama, atau HP</label>
              <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="cari-kiriman" type="search" className="pl-9" placeholder="Cari INV, resi, nama, atau HP" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Button type="submit" variant="outline">Cari</Button>
          </form>
        )
        return (
          <>
            {/* Phones: one search row + one Filter button that unfolds in place (DEC-260: no overlay), so rows start in the first viewport. */}
            <div className="flex flex-col gap-2 md:hidden">
              {phone ? searchForm : null}
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant={secondaryFilterCount > 0 ? "secondary" : "outline"}
                  data-mobile-filter-trigger
                  aria-expanded={filterOpen}
                  aria-controls={filterOpen ? "filter-kiriman" : undefined}
                  onClick={() => setFilterOpen(!filterOpen)}
                  className={secondaryFilterCount > 0 ? "shrink-0 border-primary/40 bg-brand-tint text-primary hover:bg-brand-tint-strong/70" : "shrink-0"}
                >
                  <SlidersHorizontalIcon aria-hidden data-icon="inline-start" />
                  Filter
                  {secondaryFilterCount > 0 ? (
                    <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs leading-none font-semibold text-white tabular-nums">
                      {secondaryFilterCount}
                    </span>
                  ) : null}
                </Button>
                <button type="button" aria-label={`Ubah periode: ${allTime ? "Semua waktu" : rangeLabel(period)}`} onClick={() => setFilterOpen(true)} className="inline-flex h-11 shrink-0 items-center rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-medium whitespace-nowrap text-slate-700">
                  {allTime ? "Semua waktu" : rangeLabel(period)}
                </button>
                {search.kurir ? (
                  <button type="button" aria-label={`Hapus filter: ${courierLabel(search.kurir)}`} onClick={() => go({ kurir: undefined })} className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-brand-tint px-3 text-xs font-medium whitespace-nowrap text-primary">
                    {courierLabel(search.kurir)} <XIcon aria-hidden className="size-3.5" />
                  </button>
                ) : null}
                {search.cetak ? (
                  <button type="button" aria-label={`Hapus filter: ${search.cetak === "belum" ? "Belum Cetak" : "Sudah Cetak"}`} onClick={() => go({ cetak: undefined })} className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-brand-tint px-3 text-xs font-medium whitespace-nowrap text-primary">
                    {search.cetak === "belum" ? "Belum Cetak" : "Sudah Cetak"} <XIcon aria-hidden className="size-3.5" />
                  </button>
                ) : null}
                {macet ? (
                  <button type="button" aria-label={`Hapus filter: Macet ≥ ${macet} hari`} onClick={() => go({ macet: undefined })} className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-warn/40 bg-warn-bg px-3 text-xs font-medium whitespace-nowrap text-warn">
                    Macet ≥ {macet} hari <XIcon aria-hidden className="size-3.5" />
                  </button>
                ) : null}
              </div>
              {filterOpen ? (
                <div id="filter-kiriman" role="group" aria-label="Filter kiriman" data-mobile-filter className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-3">
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Periode</span>
                    <PeriodFilter value={period} onChange={(p: Period) => go({ periode: undefined, dari: undefined, sampai: undefined, ...paramsOf(p) })} allTime={backlog ? { active: allTime, onPick: () => go({ periode: undefined, dari: undefined, sampai: undefined }) } : undefined} />
                  </div>
                  {parcels ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">Kurir</span>
                        <CourierFilter value={search.kurir ?? ""} onChange={(c) => go({ kurir: c || undefined })} />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">Status cetak</span>
                        <ToggleGroup aria-label="Status cetak" variant="outline" className="flex-wrap" value={[search.cetak ?? "semua"]} onValueChange={(v) => v[0] && go({ cetak: v[0] === "semua" ? undefined : (v[0] as "belum" | "sudah") })}>
                          {(["semua", "belum", "sudah"] as const).map((c) => (
                            <ToggleGroupItem key={c} value={c}>{c === "semua" ? "Semua" : c === "belum" ? "Belum Cetak" : "Sudah Cetak"}</ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-muted-foreground">Pergerakan paket</span>
                        <Select items={STUCK} value={macet} onValueChange={(v) => go({ macet: v ? Number(v) : undefined })}>
                          <SelectTrigger aria-label="Pergerakan paket" data-stuck-filter className={`w-full ${macet ? "font-medium text-warn" : ""}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {STUCK.map((o) => (
                                <SelectItem key={o.value || "semua"} value={o.value}>{o.label}</SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" disabled={!hasSecondary} onClick={resetFilters}>
                      <RotateCcwIcon aria-hidden data-icon="inline-start" /> Reset
                    </Button>
                    {/* Each choice applies at once; this only folds the panel. */}
                    <Button type="button" onClick={() => setFilterOpen(false)}>Selesai</Button>
                  </div>
                </div>
              ) : null}
            </div>
            {/* Desktop/tablet: not sticky; a pinned toolbar covered the row in focus and took three rows of a tablet. */}
            <div className="hidden flex-col gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3 md:flex">
              <div className="flex flex-wrap items-center gap-2">
                {!phone ? searchForm : null}
                <PeriodFilter value={period} onChange={(p: Period) => go({ periode: undefined, dari: undefined, sampai: undefined, ...paramsOf(p) })} allTime={backlog ? { active: allTime, onPick: () => go({ periode: undefined, dari: undefined, sampai: undefined }) } : undefined} />
              </div>
              {parcels ? (
                <div className="flex flex-wrap items-center gap-2">
                  <CourierFilter value={search.kurir ?? ""} onChange={(c) => go({ kurir: c || undefined })} />
                  <Select items={STUCK} value={macet} onValueChange={(v) => go({ macet: v ? Number(v) : undefined })}>
                    <SelectTrigger aria-label="Pergerakan paket" data-stuck-filter className={`w-48 ${macet ? "font-medium text-warn" : ""}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {STUCK.map((o) => (
                          <SelectItem key={o.value || "semua"} value={o.value}>{o.label}</SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <div className="flex flex-wrap items-center gap-2">
                    <span aria-hidden className="text-sm text-muted-foreground">Cetak:</span>
                    <ToggleGroup aria-label="Status cetak" variant="outline" className="flex-wrap" value={[search.cetak ?? "semua"]} onValueChange={(v) => v[0] && go({ cetak: v[0] === "semua" ? undefined : (v[0] as "belum" | "sudah") })}>
                      {(["semua", "belum", "sudah"] as const).map((c) => (
                        <ToggleGroupItem key={c} value={c}>{c === "semua" ? "Semua" : c === "belum" ? "Belum Cetak" : "Sudah Cetak"}</ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </div>
                  {hasSecondary ? (
                    <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={resetFilters}>
                      <RotateCcwIcon aria-hidden data-icon="inline-start" /> Reset filter
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </>
        )
      })()}
      {terbit ? (
        <Button variant="outline" className="w-fit" aria-label="Hapus filter: Resi terbit pada periode ini" onClick={() => go({ terbit: undefined })}>
          Resi terbit pada periode ini <XIcon aria-hidden data-icon="inline-end" />
        </Button>
      ) : null}
      {canExport && data && (data.total ?? 0) > CSV_MAX_ROWS ? (
        <CalloutAlert title="CSV akan terpotong">Daftar ini berisi {data.total.toLocaleString("id-ID")} kiriman, sedangkan satu CSV memuat {CSV_MAX_ROWS.toLocaleString("id-ID")} kiriman terbaru. Pilih periode yang lebih pendek agar semua kiriman ikut.</CalloutAlert>
      ) : null}
      {msg ? <FormAlert tone={msg.tone}>{msg.text}</FormAlert> : null}
      {error ? <ErrorState message={error} onRetry={load} /> : !data ? <LoadingState label="Memuat kiriman" rows={5} /> : rows.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={SearchXIcon}
            title="Tidak ada yang cocok"
            body={allTime ? "Tidak ada kiriman dengan pencarian atau filter ini." : `Tidak ada kiriman yang cocok pada periode ${rangeLabel(period, true)}.`}
            action={
              <span className="flex flex-wrap justify-center gap-2">
                {!allTime && period.from > widest.dari ? <Button variant="outline" onClick={() => go({ periode: undefined, ...widest })}>Cari di {MAX_SPAN_DAYS} hari terakhir</Button> : null}
                <Button variant="outline" onClick={() => { setQ(""); go({ q: undefined, cetak: undefined, macet: undefined, terbit: undefined, kurir: undefined, periode: undefined, dari: undefined, sampai: undefined }) }}>Hapus Filter</Button>
              </span>
            }
          />
        ) : (
          <EmptyState who="i-point" title="Belum ada kiriman di sini" body={EMPTY_BODY[tab] ?? "Kiriman yang resinya terbit akan muncul di daftar ini."} action={<LinkButton to="/kasir">Buat Kiriman</LinkButton>} />
        )
      ) : (
        <SectionCard
          id="daftar-kiriman"
          title={<span className="sr-only">Daftar kiriman</span>}
          description={loadedAt ? `Diperbarui ${wibClock(loadedAt)} WIB` : undefined}
          inlineAction
          // Beside `Diperbarui` while the rows are a list: 35.5rem of header is 38rem of card, where the table brings its own ⓘ.
          action={<span className="-mt-2 -mb-4 block md:@[35.5rem]/card-header:hidden"><ArtiStatus trigger="link" /></span>}
          flush
        >
          <div ref={tableRef} onClick={onTableClick} className="lg:[&_tbody_tr]:cursor-pointer">
          <DataTableShell
            bare
            caption="Daftar kiriman"
            rows={rows}
            rowKey={(r) => r.slug}
            rowClassName={(r) => {
              const cls = [lihat === r.slug ? "bg-brand-tint/45 hover:bg-brand-tint/55" : "", justPaid === r.slug && justPaidQs === qs ? "gx-mark" : ""].filter(Boolean).join(" ")
              return cls || undefined
            }}
            footer={
              <PageNav
                page={data.page ?? page}
                totalPages={data.totalPages ?? 1}
                total={data.total ?? rows.length}
                pageSize={data.pageSize ?? DEFAULT_PAGE_SIZE}
                onPageChange={(next) => go({ page: next <= 1 ? undefined : next })}
                itemLabel="kiriman"
                loading={refreshing}
              />
            }
            columns={[
              { key: "pilih", header: <span className="sr-only">Pilih untuk cetak</span>, className: "w-9 pr-0", cell: (r) => (printable(r) ? <RowCheck r={r} checked={sel.includes(r.slug)} onChange={toggleRow} shiftRef={shiftHeld} /> : null) },
              { key: "inv", header: "INV", cell: (r) => isBooking(r) ? <><span className="font-medium tabular-nums">INV {r.slug.toUpperCase()}</span><span className="block text-xs text-muted-foreground tabular-nums">{time(r.created_at)}</span><span className="block max-w-52 text-xs whitespace-normal text-muted-foreground @[56rem]:hidden"><BookingParties r={r} /> · {kg(r)}</span></> : <><Link to="/kiriman/$slug" params={{ slug: r.slug }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link><span className="block text-xs text-muted-foreground tabular-nums">{time(r.created_at)}</span>{/* Below 56rem of card the next two columns are hidden, so courier and AWB stay here, with the sender and recipient. */}<span className="block max-w-52 text-xs whitespace-normal text-muted-foreground tabular-nums @[56rem]:hidden"><span className="block">{r.sender_brand ?? r.sender ?? "—"} → {r.recipient ?? "—"}</span>{courierLabel(r.courier_code)} · {r.awb_number ?? "Resi belum terbit"}{r.print_count ? ` · ${r.print_count}× cetak` : ""}</span></> },
              { key: "kurir", header: "Kurir & resi", wide: true, cell: (r) => isBooking(r) ? <>Belum dipilih<span className="block text-xs text-muted-foreground tabular-nums">Berat {kg(r)}</span></> : <>{courierLabel(r.courier_code)}<span className="block text-xs text-muted-foreground tabular-nums">{r.awb_number ?? "Resi belum terbit"}</span>{r.print_count ? <span className="block text-xs text-muted-foreground tabular-nums">{r.print_count}× cetak</span> : null}</> },
              { key: "pihak", header: "Pengirim → Penerima", wide: true, wrap: true, cell: (r) => <>{r.sender_brand ?? r.sender ?? "—"}<span className="block text-xs text-muted-foreground">→ {r.recipient ?? "—"}{r.recipient_area ? ` (${r.recipient_area.split(",")[0]})` : ""}</span></> },
              { key: "tagihan", header: "Tagihan", align: "right", cell: (r) => isBooking(r) ? "—" : <>{rp(r.counter_due_idr)}<span className="block text-xs text-muted-foreground">{MODE[r.cod_fee_mode] ?? r.cod_fee_mode}{r.cod_collection_total_idr ? ` ${rp(r.cod_collection_total_idr)}` : ""}</span>{owner && r.is_issued && r.estimated_margin_idr != null ? <span className="block text-xs text-muted-foreground">laba {rp(r.estimated_margin_idr)}</span> : null}</> },
              { key: "bayar", header: "Pembayaran", cell: (r) => isBooking(r) ? (
                <span className="flex flex-wrap items-center gap-1.5">
                  <ProcessBooking r={r} size="sm" />
                  <SpamBooking r={r} size="sm" onClick={(row) => { setSpamRow(row); setSpamErr(null) }} />
                </span>
              ) : (
                <span className="flex flex-col items-start gap-1.5">
                  <Payment r={r} />
                  {payable(r) ? <Button variant="outline" size="sm" onClick={() => openPayDialog(r)}>Tandai Lunas</Button> : null}
                </span>
              ) },
              { key: "status", header: <span className="inline-flex items-center gap-1">Status <ArtiStatus trigger="icon" /></span>, className: "max-lg:pr-5", cell: (r) => isBooking(r) ? <BookingStatus r={r} /> : <span className="flex flex-col items-start gap-1"><ListStatus dispatchState={r.dispatch_state} status={r.status} /><PickupFailedChip at={r.pickup_failed_at} />{unissued(r) ? <span className="block text-xs text-warn">Sudah dibayar, resi belum terbit</span> : null}</span> },
              // As narrow as an icon: at 1280 px a wider column makes the table scroll sideways and its head stops sticking.
              // By the screen, as the side panel it opens; pinned to the card's right edge, so it stays in view when the table is wider than the card.
              { key: "aksi", header: <span className="sr-only">Aksi</span>, align: "right", className: "sticky right-0 hidden bg-white px-0 pr-3 lg:table-cell [thead_&]:bg-slate-50 [tr:hover_td&]:bg-row-hover", cell: (r) => isBooking(r) ? null : (
                // ≥ 1024 px: the row's keyboard entry to the side panel (Enter), and where focus returns when it closes.
                <Button
                  variant={lihat === r.slug ? "secondary" : "ghost"}
                  size="sm"
                  data-peek={r.slug}
                  aria-label={`Lihat ringkasan INV ${r.slug.toUpperCase()}`}
                  onClick={() => openPeek(r.slug)}
                  className={lihat === r.slug ? "flex-col gap-0.5 bg-brand-tint px-0.5 text-xs md:h-10 md:text-xs text-primary hover:bg-brand-tint-strong/70" : "flex-col gap-0.5 px-0.5 text-xs md:h-10 md:text-xs text-slate-600 hover:text-primary"}
                >
                  <PanelRightOpenIcon aria-hidden className="size-3.5" /> Ringkas
                </Button>
              ) },
            ]}
            mobile={(r) => isBooking(r) ? (
              <div className="flex flex-col gap-1.5 text-base md:text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium tabular-nums">INV {r.slug.toUpperCase()}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{time(r.created_at)}</span>
                </div>
                <p><BookingParties r={r} /></p>
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">Berat {kg(r)} <BookingStatus r={r} /></p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <ProcessBooking r={r} />
                  <SpamBooking r={r} onClick={(row) => { setSpamRow(row); setSpamErr(null) }} />
                </div>
              </div>
            ) : (
              // The whole card opens the shipment (stretched link, DEC-260); `Tandai Lunas` sits above it.
              // `-mx-4 -my-3 px-4 py-3` reaches over the row's own padding, so the edges are part of the target too.
              <div className="relative -mx-4 -my-3 flex flex-col gap-1.5 px-4 py-3 text-base md:text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-h-11 items-center gap-3">
                    {printable(r) ? <RowCheck r={r} checked={sel.includes(r.slug)} onChange={toggleRow} shiftRef={shiftHeld} /> : null}
                    <Link to="/kiriman/$slug" params={{ slug: r.slug }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{time(r.created_at)}</span>
                </div>
                <p>{courierLabel(r.courier_code)} · <span className="tabular-nums">{r.awb_number ?? "Resi belum terbit"}</span></p>
                <p className="text-xs text-muted-foreground">{r.sender_brand ?? r.sender ?? "—"} → {r.recipient ?? "—"}{r.cod_collection_total_idr ? <span className="tabular-nums"> · {MODE[r.cod_fee_mode] ?? r.cod_fee_mode} {rp(r.cod_collection_total_idr)}</span> : null}</p>
                <p className="flex flex-wrap items-center gap-2 tabular-nums">{rp(r.counter_due_idr)} <Payment r={r} /> <ListStatus dispatchState={r.dispatch_state} status={r.status} /> <PickupFailedChip at={r.pickup_failed_at} /></p>
                {unissued(r) ? <span className="block text-xs text-warn">Sudah dibayar, resi belum terbit</span> : null}
                {payable(r) ? <Button variant="outline" className="relative z-10 mt-1 w-fit" onClick={() => openPayDialog(r)}>Tandai Lunas</Button> : null}
              </div>
            )}
          />
          </div>
        </SectionCard>
      )}
      {sel.length > 0 ? (
        <div role="region" aria-label="Kiriman dipilih" data-bulk-bar className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 shadow-[0_1px_3px_rgba(15,23,42,0.12)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-medium tabular-nums md:text-sm" aria-live="polite">{sel.length} dipilih</span>
            <span className="flex items-center gap-1">
              <LinkButton to="/kiriman/cetak-massal" search={{ pilih: sel.join(",") } as never} className="h-11 md:h-9"><PrinterIcon aria-hidden data-icon="inline-start" /> Cetak Resi</LinkButton>
              <Button variant="ghost" size="icon" className="size-11 md:size-9" aria-label="Batal pilih" onClick={clearSel}><XIcon aria-hidden /></Button>
            </span>
          </div>
          {selMsg ? <FormAlert tone="warn">{selMsg}</FormAlert> : null}
        </div>
      ) : null}
      {peekMounted ? (
        <Suspense fallback={null}>
          <LazyPeek slug={lihat} onClose={closePeek} returnFocus={peekFocus} linkState={FROM_LIST} />
        </Suspense>
      ) : null}
      {payRow ? <PayDialog open={payOpen} slug={payRow.slug} dueIdr={payRow.counter_due_idr} busy={paying} error={payErr} onClose={() => setPayOpen(false)} onConfirm={(method, cashIdr) => void confirmPay(method, cashIdr)} /> : null}
      <AlertDialog open={spamRow !== null} onOpenChange={(o) => { if (!spamBusy && !o) { setSpamRow(null); setSpamErr(null) } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tandai INV {spamRow?.slug.toUpperCase()} sebagai spam?</AlertDialogTitle>
            <AlertDialogDescription>
              Kode QR ini akan dihapus dan nomor pengirim tidak bisa memesan lewat Kirim dari Rumah selama 90 hari. Pelanggan tetap bisa datang langsung ke loket.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {spamErr ? <FormAlert>{spamErr}</FormAlert> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={spamBusy}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={spamBusy} onClick={() => void confirmSpam()}>{spamBusy ? "Memproses…" : "Ya, Tandai Spam"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
