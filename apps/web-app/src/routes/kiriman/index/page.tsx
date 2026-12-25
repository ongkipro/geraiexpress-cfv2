import { courierLabel, shipmentColour, statusLabel } from "../../../lib/status"
import { COD_MODE_LABEL as MODE, PAYMENT_LABEL, PAYMENT_METHOD_LABEL as METHOD } from "@gx/domain/status"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject } from "react"
import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { ArrowUpRightIcon, DownloadIcon, EllipsisIcon, InfoIcon, LayersIcon, PackageIcon, PrinterIcon, SearchIcon, SearchXIcon, XIcon } from "lucide-react"
import { Checkbox } from "../../../components/ui/checkbox"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../../components/ui/dropdown-menu"
import { useIsMobile } from "../../../hooks/use-mobile"
import { MAX_SPAN_DAYS, paramsOf, periodFromParams, rangeLabel, resolvePreset, wibDay, type Period } from "@gx/domain/period"
import { PeriodFilter } from "../../../components/period-filter/period-filter"
import { CourierFilter } from "../../../components/admin/courier-filter"
import { DataTableShell } from "../../../components/admin/data-table"
import { CalloutAlert, SectionCard, StatusBadge } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav } from "../../../components/admin/pagination"
import { Button } from "../../../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../../../components/ui/dialog"
import { Field, FieldLabel } from "../../../components/ui/field"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { Input } from "../../../components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../../components/ui/select"
import { api, ApiError } from "../../../lib/api"
import { FROM_LIST } from "../../../lib/use-back-to-list"
import { rawParam, wibClock } from "../../../lib/utils"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { rp } from "../../kasir/quote-panel"
import { PickupQueue } from "../pickup/page"
import { MejaRetur } from "../retur/page"
import { Kendala } from "../kendala/page"
import { AnchorButton, LinkButton } from "../../../components/admin/link-button"

// `Kiriman` (visual 06 §1, visual 07 `/kiriman`, DEC-213/220): tabs with counts → search + period + courier + print
// filters → table (cards under 768 px) with `Pembayaran` and the `Tandai Lunas` row action. Specialist tabs
// (Pickup, Kendala, Retur, Draf QR) list their INVs here; their own screens arrive with their tasks.
interface Row {
  slug: string
  created_at: number
  courier_code: string
  service_code: string
  awb_number: string | null
  print_count: number
  sender: string | null
  sender_brand: string | null
  recipient: string | null
  recipient_area: string | null
  cod_fee_mode: string
  counter_due_idr: number
  cod_collection_total_idr: number
  counter_payment_status: string
  counter_payment_method: string | null
  status: string
  dispatch_state: string
  /** Refused by the courier: it can only be cancelled, never paid at the counter. */
  courier_refused: number
  /** The courier's newest event says the pickup failed and the parcel is still here (spec 04 §1). */
  pickup_failed_at?: number | null
  /** 1 = counts in Beranda and Keuangan; only then is the profit shown. */
  is_issued?: number
  estimated_margin_idr?: number | null
  /** Set only on a mini-site pre-booking the counter has not saved yet: no amount, no payment, no INV page. */
  booking_expires_at?: number | null
  booking_claimed_at?: number | null
  booking_weight_gram?: number | null
}
type Tab = "semua" | "belum-dibayar" | "draf-qr" | "menunggu-saldo" | "pickup" | "kendala" | "retur"
interface ListResp { items: Row[]; nextCursor: string | null; counts: Record<Tab, number>; total: number; page: number; pageSize: number; totalPages: number }

// DEC-241: the list keeps only its four status filters; Pickup, Meja Retur and Kendala are workstations of their own
// (sidebar sub-tree under Kiriman), still served on `?tab=` so links and bookmarks keep working.
const EMPTY_BODY: Partial<Record<Tab, string>> = {
  "belum-dibayar": "Kiriman yang belum dibayar di loket akan muncul di sini.",
  "draf-qr": "Draf dari pemesanan QR pelanggan akan muncul di sini sebelum diproses di loket.",
  "menunggu-saldo": "Kiriman Non-COD yang tertahan karena saldo Mengantar belum cukup akan muncul di sini. Kiriman COD tidak memakai saldo.",
}
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "semua", label: "Semua" },
  { id: "belum-dibayar", label: "Belum Dibayar" },
  { id: "draf-qr", label: "Draf QR" },
  { id: "menunggu-saldo", label: "Menunggu Saldo" },
]
const STATION: Partial<Record<Tab, { title: string; description: string }>> = {
  pickup: { title: "Pickup & Surat Jalan", description: "Kelompokkan paket per ekspedisi, cetak surat jalan, dan serahkan ke kurir." },
  retur: { title: "Meja Retur", description: "Paket retur yang kembali ke gerai: terima, kirim kode ambil, lalu serahkan ke pengirim." },
  kendala: { title: "Kendala & Klaim", description: "Paket hilang, rusak, atau tertahan — pantau batas waktu klaim per ekspedisi." },
}
/** One CSV stops here (`CSV_MAX_ROWS` in the listing module); the page says so before the download. */
const CSV_MAX_ROWS = 5000
const time = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
const newKey = () => crypto.randomUUID().replace(/-/g, "")

type Search = { tab?: Tab; q?: string; periode?: string; dari?: string; sampai?: string; kurir?: string; cetak?: string; macet?: number | string; terbit?: number | string; page?: number | string; lihat?: string }

// DEC-276 (visual 11 §4, TASK-752): the side panel is its own chunk, fetched on the first open.
const LazyPeek = lazy(() => import("../peek").then((m) => ({ default: m.KirimanPeek })))
// The panel exists only at ≥ 1024 px; narrower screens keep the full route (row → `/kiriman/$slug`).
const WIDE = "(min-width: 1024px)"
const subscribeWide = (f: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener("change", f)
  return () => m.removeEventListener("change", f)
}
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false)
// Cetak Massal prints only issued INVs with a resi, at most 50 at once (`/print/list`, MAX in cetak-massal/page.tsx).
const MAX_PILIH = 50
const isBooking = (r: Row) => r.booking_expires_at != null
const printable = (r: Row) => r.dispatch_state === "issued" && !!r.awb_number
// The same INVs `POST /shipments/:slug/payment` accepts: none that is cancelled, whose
// cancel is not settled, or that the courier refused.
/** Paid at the counter while the INV is still a draft (spec 04 §3.1). */
const unissued = (r: Row) => r.dispatch_state === "draft" && r.counter_payment_status === "paid"
const payable = (r: Row) => !isBooking(r) && r.counter_payment_status === "unpaid" && !["cancelled", "cancel_in_flight", "cancel_unknown"].includes(r.dispatch_state) && !r.courier_refused
// `Arti status`: every label the Status pill of this list can show (`statusLabel(issued ? status : dispatch_state)`),
// in list order. Each sentence says what the status means here and nothing about Mengantar beyond that.
const ARTI_STATUS: Array<[string, string]> = [
  ["draft", "Kiriman masih disiapkan di loket dan belum dikirim ke Mengantar."],
  ["issuing_in_flight", "Permintaan resi sedang dikirim ke Mengantar. Tunggu sebentar."],
  ["reconciliation_needed", "Hasil penerbitan resi belum pasti, jadi diperiksa ulang sebelum ada tindakan lain."],
  ["provider_unpaid_hold", "Kiriman sudah tercatat di Mengantar, tetapi resi Non-COD ini belum terbit karena saldo belum cukup."],
  ["failed", "Resi tidak terbit. Buka detail kiriman untuk melihat alasannya."],
  ["cancel_in_flight", "Permintaan pembatalan sedang dikirim ke Mengantar."],
  ["cancel_unknown", "Hasil pembatalan belum pasti. Buka INV ini untuk memeriksa lagi dan melanjutkan pembatalannya."],
  ["cancelled", "Kiriman dibatalkan dan tidak diproses lagi."],
  ["ready_for_pickup", "Resi sudah terbit; paket menunggu dijemput atau diserahkan ke kurir."],
  ["handed_to_courier", "Gerai mencatat paket sudah diserahkan ke kurir."],
  ["in_transit", "Paket sudah diterima kurir dan sedang dalam perjalanan."],
  ["undelivery_hold", "Kurir melaporkan paket belum berhasil diantar ke penerima."],
  ["delivered", "Kurir melaporkan paket sudah sampai di penerima."],
  ["rts_in_transit", "Paket sedang dikirim kembali (retur)."],
  ["provider_returned", "Kurir melaporkan paket retur sudah dikembalikan; gerai belum mencatat paket itu diterima."],
  ["rts_at_gerai", "Paket retur sudah diterima di gerai dan menunggu diambil pengirim."],
  ["rts_returned_to_sender", "Paket retur sudah diserahkan kembali ke pengirim."],
  ["lost", "Kurir melaporkan paket hilang. Pantau di Kendala & Klaim."],
]
// DEC-251C `Pergerakan`: issued INVs the courier has not scanned for N days (from the last courier event or issue time).
// The URL carries a plain number (`?macet=3`); a string would be JSON-quoted by the router.
const STUCK = [
  { value: "", label: "Semua pergerakan" },
  { value: "2", label: "Macet ≥ 2 hari" },
  { value: "3", label: "Macet ≥ 3 hari" },
  { value: "5", label: "Macet ≥ 5 hari" },
  { value: "7", label: "Macet ≥ 7 hari" },
]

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
  const [payRow, setPayRow] = useState<Row | null>(null)
  const [payMethod, setPayMethod] = useState<"qris" | "tunai" | "transfer">("qris")
  const [payCash, setPayCash] = useState("")
  const [paying, setPaying] = useState(false)
  const [payErr, setPayErr] = useState<string | null>(null)
  const [payKey, setPayKey] = useState(newKey)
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
    void navigate({ to: "/kiriman", search: { ...search, ...p, lihat: undefined, ...(resetPage ? { page: undefined } : {}) } as never })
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
    setPayMethod("qris")
    setPayCash("")
    setPayErr(null)
    setPayKey(newKey())
  }
  const payCashNum = Number(payCash.replace(/\D/g, ""))
  async function confirmPay() {
    if (!payRow || paying) return
    setPaying(true)
    setPayErr(null)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/shipments/${payRow.slug}/payment`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "idempotency-key": payKey },
        body: JSON.stringify({ method: payMethod, expectedDueIdr: payRow.counter_due_idr, cashReceivedIdr: payMethod === "tunai" ? payCashNum : undefined }),
      })
      const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
      if (!j?.ok) {
        setPayErr(j?.error?.message ?? "Pembayaran gagal dicatat. Coba lagi.")
        return
      }
      const mLabel = METHOD[payMethod] ?? payMethod
      setMsg({ tone: "safe", text: `INV ${payRow.slug.toUpperCase()} ditandai lunas (${mLabel}).` })
      setPayRow(null)
      load()
    } catch {
      setPayErr("Koneksi terputus saat mencatat pembayaran. Coba lagi.")
    } finally {
      setPaying(false)
    }
  }
  const rows = data?.items ?? []
  const exportHref = `/api/app/shipments-export.csv?${filterQs}`
  // The CSV holds INVs; a pre-booking has none yet, so its tab offers no file.
  const canExport = owner && tab !== "draf-qr"
  const filtered = !!(search.q || search.cetak || macet || terbit || search.kurir || asked)
  // The widest range the period filter accepts (MAX_SPAN_DAYS), offered when nothing matches a narrower one.
  const widest = { dari: wibDay(mountedAt - (MAX_SPAN_DAYS - 1) * 86_400_000), sampai: wibDay(mountedAt) }
  if (station) {
    return (
      <div className="min-w-0">
        <PageTitle title={station.title} description={station.description} />
        {tab === "pickup" ? <PickupQueue /> : tab === "retur" ? <MejaRetur /> : <Kendala />}
      </div>
    )
  }
  return (
    <div className={`flex flex-col gap-4 md:gap-5 min-w-0 ${refreshing ? "opacity-75 transition-opacity" : ""} ${sel.length ? "pb-24" : ""}`}>
      <PageTitle title="Kiriman">
        {phone ? (
          // DEC-260 (TASK-725): the bulk actions sit under one `⋯` on phones instead of two rows of buttons.
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Aksi lain" />}>
              <EllipsisIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem render={<Link to="/kasir/multi" />}><LayersIcon aria-hidden /> Paket Massal</DropdownMenuItem>
              <DropdownMenuItem render={<Link to="/kiriman/cetak-massal" />}><PrinterIcon aria-hidden /> Cetak Resi Massal</DropdownMenuItem>
              {canExport ? <DropdownMenuItem render={<a href={exportHref} />}><DownloadIcon aria-hidden /> Ekspor CSV</DropdownMenuItem> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <>
            <LinkButton variant="outline" to="/kasir/multi">Paket Massal</LinkButton>
            <LinkButton variant="outline" to="/kiriman/cetak-massal"><PrinterIcon aria-hidden data-icon="inline-start" /> Cetak Resi Massal</LinkButton>
            {canExport ? <AnchorButton variant="outline" href={exportHref}><DownloadIcon aria-hidden data-icon="inline-start" /> Ekspor CSV</AnchorButton> : null}
          </>
        )}
      </PageTitle>
      <nav aria-label="Status kiriman" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <ul className="flex w-max gap-0.5 rounded-lg bg-slate-100/90 p-1 md:w-fit md:max-w-full md:flex-wrap">
          {TABS.map((t) => {
            const active = t.id === tab
            const count = data?.counts[t.id]
            const cls = `flex h-11 items-center gap-1.5 rounded-md px-3 text-base whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-8 md:text-sm ${active ? "bg-white font-medium text-primary shadow-[0_1px_2px_rgba(15,23,42,0.08)]" : "text-muted-foreground hover:text-slate-900 active:text-slate-950"}`
            return (
              <li key={t.id}>
                <Link to="/kiriman" search={{ ...search, tab: t.id === "semua" ? undefined : t.id, page: undefined, lihat: undefined } as never} aria-current={active ? "page" : undefined} className={cls}>
                  {t.label}{count !== undefined && count !== null ? <span className={`rounded-full px-1.5 text-xs font-medium tabular-nums ${countTone(t.id, count, active)}`}>{count}</span> : null}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      <div className="flex flex-wrap items-end gap-2">
        <form role="search" className="flex min-w-0 flex-1 items-center gap-1.5 max-md:basis-full md:min-w-64" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() || undefined }) }}>
          <div className="relative min-w-0 flex-1">
            <label htmlFor="cari-kiriman" className="sr-only">Cari INV, resi, nama, atau HP</label>
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="cari-kiriman" type="search" className="pl-9" placeholder="Cari INV, resi, nama, atau HP" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">Cari</Button>
        </form>
        <PeriodFilter value={period} onChange={(p: Period) => go({ periode: undefined, dari: undefined, sampai: undefined, ...paramsOf(p) })} allTime={backlog ? { active: allTime, onPick: () => go({ periode: undefined, dari: undefined, sampai: undefined }) } : undefined} />
        <CourierFilter value={search.kurir ?? ""} onChange={(c) => go({ kurir: c || undefined })} />
        <div className="flex flex-wrap items-center gap-2">
          <span aria-hidden className="text-base text-muted-foreground md:text-sm">Cetak:</span>
          <ToggleGroup aria-label="Status cetak" variant="outline" className="flex-wrap" value={[search.cetak ?? "semua"]} onValueChange={(v) => v[0] && go({ cetak: v[0] === "semua" ? undefined : (v[0] as "belum" | "sudah") })}>
            {(["semua", "belum", "sudah"] as const).map((c) => (
              <ToggleGroupItem key={c} value={c}>{c === "semua" ? "Semua" : c === "belum" ? "Belum Cetak" : "Sudah Cetak"}</ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <Select items={STUCK} value={macet} onValueChange={(v) => go({ macet: v ? Number(v) : undefined })}>
          <SelectTrigger aria-label="Pergerakan paket" data-stuck-filter className={`w-full sm:w-44 ${macet ? "border-warn/60 text-warn" : ""}`}>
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
      {terbit ? (
        <Button variant="outline" className="w-fit" aria-label="Hapus filter: Resi terbit pada periode ini" onClick={() => go({ terbit: undefined })}>
          Resi terbit pada periode ini <XIcon aria-hidden data-icon="inline-end" />
        </Button>
      ) : null}
      {canExport && data && (data.total ?? 0) > CSV_MAX_ROWS ? (
        <CalloutAlert title="CSV akan terpotong">Daftar ini berisi {data.total.toLocaleString("id-ID")} kiriman, sedangkan satu CSV memuat {CSV_MAX_ROWS.toLocaleString("id-ID")} kiriman terbaru. Pilih periode yang lebih pendek agar semua kiriman ikut.</CalloutAlert>
      ) : null}
      {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`text-base md:text-sm font-medium ${msg.tone === "danger" ? "text-danger" : "text-safe"}`}>{msg.text}</p> : null}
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
          <EmptyState icon={PackageIcon} title="Belum ada kiriman di sini" body={EMPTY_BODY[tab] ?? "Kiriman yang resinya terbit akan muncul di daftar ini."} action={<LinkButton to="/kasir">Buat Kiriman</LinkButton>} />
        )
      ) : (
        <SectionCard id="daftar-kiriman" icon={PackageIcon} title="Daftar kiriman" description={`${(data.total ?? rows.length).toLocaleString("id-ID")} kiriman total · maks. ${DEFAULT_PAGE_SIZE} per halaman${loadedAt ? ` · Diperbarui ${wibClock(loadedAt)} WIB` : ""}`} flush>
          <div className="px-4 pb-1 md:hidden"><ArtiStatus trigger="link" /></div>
          <div ref={tableRef} onClick={onTableClick} className="lg:[&_tbody_tr]:cursor-pointer">
          <DataTableShell
            bare
            caption="Daftar kiriman"
            rows={rows}
            rowKey={(r) => r.slug}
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
              { key: "pilih", header: <span className="sr-only">Pilih untuk cetak</span>, className: "w-10 pr-0", cell: (r) => (printable(r) ? <RowCheck r={r} checked={sel.includes(r.slug)} onChange={toggleRow} shiftRef={shiftHeld} /> : null) },
              { key: "inv", header: "INV", cell: (r) => isBooking(r) ? <><span className="font-medium tabular-nums">INV {r.slug.toUpperCase()}</span><span className="block text-xs text-muted-foreground tabular-nums">{time(r.created_at)}</span><span className="hidden max-w-36 text-xs whitespace-normal text-muted-foreground md:max-lg:block"><BookingParties r={r} /> · {kg(r)}</span></> : <><Link to="/kiriman/$slug" params={{ slug: r.slug }} state={FROM_LIST} className="font-medium text-primary underline-offset-4 hover:underline tabular-nums">INV {r.slug.toUpperCase()}</Link><span className="block text-xs text-muted-foreground tabular-nums">{time(r.created_at)}</span>{/* 768–1023 px: the Kurir & resi column is hidden, so courier and AWB stay here. */}<span className="hidden max-w-36 text-xs whitespace-normal text-muted-foreground tabular-nums md:max-lg:block">{courierLabel(r.courier_code)} · {r.awb_number ?? "Resi belum terbit"}{r.print_count ? ` · ${r.print_count}× cetak` : ""}</span></> },
              { key: "kurir", header: "Kurir & resi", wide: true, cell: (r) => isBooking(r) ? <>Belum dipilih<span className="block text-xs text-muted-foreground tabular-nums">Berat {kg(r)}</span></> : <>{courierLabel(r.courier_code)}<span className="block text-xs text-muted-foreground tabular-nums">{r.awb_number ?? "Resi belum terbit"}{r.print_count ? ` · ${r.print_count}× cetak` : ""}</span></> },
              { key: "pihak", header: "Pengirim → Penerima", wide: true, wrap: true, cell: (r) => <>{r.sender_brand ?? r.sender ?? "—"}<span className="block text-xs text-muted-foreground">→ {r.recipient ?? "—"}{r.recipient_area ? ` (${r.recipient_area.split(",")[0]})` : ""}</span></> },
              { key: "tagihan", header: "Tagihan", align: "right", cell: (r) => isBooking(r) ? "—" : <>{rp(r.counter_due_idr)}<span className="block text-xs text-muted-foreground">{MODE[r.cod_fee_mode] ?? r.cod_fee_mode}{r.cod_collection_total_idr ? ` ${rp(r.cod_collection_total_idr)}` : ""}</span>{owner && r.is_issued && r.estimated_margin_idr != null ? <span className="block text-xs text-muted-foreground">laba {rp(r.estimated_margin_idr)}</span> : null}</> },
              { key: "bayar", header: "Pembayaran", cell: (r) => isBooking(r) ? <ProcessBooking r={r} size="sm" /> : (
                <span className="flex flex-col items-start gap-1.5">
                  <Payment r={r} />
                  {payable(r) ? <Button variant="outline" size="sm" onClick={() => openPayDialog(r)}>Tandai Lunas</Button> : null}
                </span>
              ) },
              { key: "status", header: <span className="inline-flex items-center gap-1">Status <ArtiStatus trigger="icon" /></span>, cell: (r) => isBooking(r) ? <BookingStatus r={r} /> : <span className="flex flex-col items-start gap-1"><ListStatus dispatchState={r.dispatch_state} status={r.status} /><PickupFailedChip at={r.pickup_failed_at} />{unissued(r) ? <span className="block text-xs text-warn">Sudah dibayar, resi belum terbit</span> : null}</span> },
              // Pinned to the card's right edge, so the panel button stays in view when the table is wider than the card.
              { key: "aksi", header: <span className="sr-only">Aksi</span>, align: "right", wide: true, className: "sticky right-0 bg-white px-1 [tr:hover_&]:bg-slate-50", cell: (r) => isBooking(r) ? null : (
                // ≥ 1024 px: the row's keyboard entry to the side panel (Enter), and where focus returns when it closes.
                <Button variant="ghost" size="icon-sm" data-peek={r.slug} aria-label={`Lihat ringkasan INV ${r.slug.toUpperCase()}`} onClick={() => openPeek(r.slug)}>
                  <ArrowUpRightIcon aria-hidden />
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
                <ProcessBooking r={r} />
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
                <p className="text-xs text-muted-foreground">{r.sender_brand ?? r.sender ?? "—"} → {r.recipient ?? "—"}</p>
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
        <div role="region" aria-label="Kiriman dipilih" data-bulk-bar className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-30 flex w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-1 rounded-xl border bg-white px-3 py-2 shadow-lg motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base font-medium tabular-nums md:text-sm" aria-live="polite">{sel.length} dipilih</span>
            <span className="flex items-center gap-1">
              <LinkButton to="/kiriman/cetak-massal" search={{ pilih: sel.join(",") } as never} className="h-11 md:h-9"><PrinterIcon aria-hidden data-icon="inline-start" /> Cetak Resi</LinkButton>
              <Button variant="ghost" size="icon" className="size-11 md:size-9" aria-label="Batal pilih" onClick={clearSel}><XIcon aria-hidden /></Button>
            </span>
          </div>
          {selMsg ? <p role="alert" className="text-sm text-warn">{selMsg}</p> : null}
        </div>
      ) : null}
      {peekMounted ? (
        <Suspense fallback={null}>
          <LazyPeek slug={lihat} onClose={closePeek} returnFocus={peekFocus} linkState={FROM_LIST} />
        </Suspense>
      ) : null}
      <Dialog open={payRow !== null} onOpenChange={(o) => !o && !paying && setPayRow(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai Lunas {payRow ? `INV ${payRow.slug.toUpperCase()}` : ""}</DialogTitle>
            <DialogDescription>Pilih metode pembayaran yang diterima di loket sebesar <strong className="tabular-nums">{payRow ? rp(payRow.counter_due_idr) : ""}</strong>.</DialogDescription>
          </DialogHeader>
          {payRow ? (
            <div className="flex flex-col gap-3">
              <ToggleGroup value={[payMethod]} onValueChange={(v) => v[0] && setPayMethod(v[0] as typeof payMethod)} variant="outline" aria-label="Metode pembayaran" className="grid w-full grid-cols-3 gap-1.5">
                <ToggleGroupItem value="qris" className="w-full">QRIS</ToggleGroupItem>
                <ToggleGroupItem value="tunai" className="w-full">Tunai</ToggleGroupItem>
                <ToggleGroupItem value="transfer" className="w-full">Transfer</ToggleGroupItem>
              </ToggleGroup>
              {payMethod === "tunai" ? (
                <Field>
                  <FieldLabel htmlFor="pay-dialog-cash">Uang diterima</FieldLabel>
                  <Input id="pay-dialog-cash" inputMode="numeric" className="tabular-nums" value={payCash} onChange={(e) => setPayCash(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} />
                  <div className="flex flex-wrap gap-1.5">
                    {[payRow.counter_due_idr, Math.ceil(payRow.counter_due_idr / 50000) * 50000, 100000].filter((v, i, a) => v >= payRow.counter_due_idr && a.indexOf(v) === i).slice(0, 3).map((v) => (
                      <button key={v} type="button" onClick={() => setPayCash(v.toLocaleString("id-ID"))} className="h-11 rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-600 tabular-nums hover:bg-slate-50 md:h-9 md:px-2.5 md:text-xs">
                        {v === payRow.counter_due_idr ? "Uang pas" : rp(v)}
                      </button>
                    ))}
                  </div>
                  {payCashNum >= payRow.counter_due_idr ? <p className="text-sm font-medium text-safe tabular-nums">Kembalian {rp(payCashNum - payRow.counter_due_idr)}</p> : <p className="text-xs text-muted-foreground">Masukkan uang diterima atau klik Uang pas.</p>}
                </Field>
              ) : null}
              {payErr ? <p role="alert" className="text-sm font-medium text-danger">{payErr}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" disabled={paying} onClick={() => setPayRow(null)}>Batal</Button>
            <Button disabled={paying || !payRow || (payMethod === "tunai" && payCashNum < payRow.counter_due_idr)} onClick={confirmPay}>{paying ? "Menyimpan…" : "Simpan Lunas"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** The list's status pill (also the side panel header): issued INVs show their delivery status, others their dispatch state. */
export function ListStatus({ dispatchState, status }: { dispatchState: string; status: string }) {
  return <StatusBadge tone={shipmentColour(dispatchState, status)}>{statusLabel(dispatchState === "issued" ? status : dispatchState)}</StatusBadge>
}

const kg = (r: Row) => `${((r.booking_weight_gram ?? 0) / 1000).toLocaleString("id-ID")} kg`
const BookingParties = ({ r }: { r: Row }) => <>{r.sender_brand ?? r.sender ?? "—"} → {r.recipient ?? "—"}{r.recipient_area ? ` (${r.recipient_area.split(",")[0]})` : ""}</>
const BookingStatus = ({ r }: { r: Row }) =>
  r.booking_claimed_at ? <StatusBadge tone="muted">Sudah dibuka di loket</StatusBadge> : <StatusBadge tone="warn">Berlaku sampai {time(r.booking_expires_at!)}</StatusBadge>
/** Opens the pre-booking in Kiriman Satuan, as scanning its QR does. */
const ProcessBooking = ({ r, size }: { r: Row; size?: "sm" }) => (
  <LinkButton variant="outline" size={size} className="w-fit" to="/kasir" search={{ qr: r.slug } as never} aria-label={`Proses di Loket INV ${r.slug.toUpperCase()}`}>Proses di Loket</LinkButton>
)

const PickupFailedChip = ({ at }: { at: number | null | undefined }) => (at ? <StatusBadge tone="warn">Penjemputan gagal · {time(at)}</StatusBadge> : null)

/** One row's print checkbox; Shift held on the press selects the range from the last toggled row (desktop). */
function RowCheck({ r, checked, onChange, shiftRef }: { r: Row; checked: boolean; onChange: (slug: string, v: boolean) => void; shiftRef: RefObject<boolean> }) {
  return (
    <Checkbox
      className="z-10"
      aria-label={`Pilih INV ${r.slug.toUpperCase()} untuk cetak`}
      checked={checked}
      onPointerDown={(e) => { shiftRef.current = e.shiftKey }}
      onKeyDown={(e) => { shiftRef.current = e.shiftKey }}
      onCheckedChange={(v) => onChange(r.slug, v)}
    />
  )
}

/** `Arti status`: the header `ⓘ` (tablet/desktop) or a text link above the cards (phones) opens the explainer. */
function ArtiStatus({ trigger }: { trigger: "icon" | "link" }) {
  return (
    <Dialog>
      {trigger === "icon" ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Arti status" className="text-muted-foreground" />}>
          <InfoIcon aria-hidden />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline" />}>
          <InfoIcon aria-hidden className="size-4" /> Arti status
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Arti status</DialogTitle>
          <DialogDescription>Status yang bisa muncul di daftar kiriman ini.</DialogDescription>
        </DialogHeader>
        <dl className="-mx-1 flex max-h-[60vh] flex-col divide-y overflow-y-auto px-1 text-sm">
          {ARTI_STATUS.map(([key, text]) => (
            <div key={key} className="flex flex-col gap-0.5 py-2">
              <dt className="font-medium">{statusLabel(key)}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}

export function Payment({ r }: { r: Pick<Row, "counter_payment_status" | "counter_payment_method"> }) {
  if (r.counter_payment_status === "paid") {
    const m = r.counter_payment_method ? METHOD[r.counter_payment_method] ?? r.counter_payment_method : null
    return <StatusBadge tone="safe">{m ? `Lunas · ${m}` : "Lunas"}</StatusBadge>
  }
  if (r.counter_payment_status === "unpaid") return <StatusBadge tone="warn">{PAYMENT_LABEL.unpaid}</StatusBadge>
  return <StatusBadge tone="muted">{PAYMENT_LABEL[r.counter_payment_status] ?? PAYMENT_LABEL.not_required}</StatusBadge>
}

/** DEC-278: a tab count is amber or red when that tab is work waiting (Belum Dibayar, Menunggu Saldo), blue when active. */
function countTone(tab: string, n: number, active: boolean): string {
  if (n > 0 && tab === "menunggu-saldo") return "bg-danger-bg text-danger"
  if (n > 0 && (tab === "belum-dibayar" || tab === "draf-qr")) return "bg-warn-bg text-warn"
  return active ? "bg-brand-tint text-primary" : "bg-slate-100 text-slate-600"
}
