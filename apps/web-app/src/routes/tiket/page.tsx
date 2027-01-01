import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import { MessageSquareIcon, PlusIcon, RefreshCwIcon, SearchIcon, TicketIcon } from "lucide-react"
import { cn } from "cn"
import { CalloutAlert, EmptyState, FilterChip, PageHeader, StatusBadge } from "../../components/admin/page"
import { LinkButton } from "../../components/admin/link-button"
import { PageNav } from "../../components/admin/pagination"
import { Button } from "../../components/ui/button"
import { Input } from "../../components/ui/input"
import { Sheet, SheetContent, SheetTitle } from "../../components/ui/sheet"
import { Skeleton } from "../../components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs"
import { api, ApiError } from "../../lib/api"
import { courierLabel } from "../../lib/status"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { Conversation } from "./conversation"
import { CreateTicketSheet } from "./create-sheet"
import { agoLabel, claimLabel, defaultTab, isClaim, listQuery, listTime, messageTime, parsePage, parseTab, parseType, rowChips, subjectOf, TABS, type TicketList, type TicketRow, type TicketTab, type TypeFilter } from "./model"
import { errorMessage, tiketKeys, useNow, useTicketList } from "./queries"

// `Tiket` (visual 06 §5, DEC-275): one workstation — tab counts are the summary, the list is the queue, the open ticket
// is a conversation. ≥ 1024 px split pane; 768–1023 list + right Sheet; < 768 list page → conversation page. The
// conversation is always the `/tiket/:ticketId` route, so Back and notification links work on every width.
type Layout = "phone" | "tablet" | "desktop"
const MQ = { phone: "(max-width: 767px)", desktop: "(min-width: 1024px)" }
function subscribe(cb: () => void) {
  const ms = [window.matchMedia(MQ.phone), window.matchMedia(MQ.desktop)]
  ms.forEach((m) => m.addEventListener("change", cb))
  return () => ms.forEach((m) => m.removeEventListener("change", cb))
}
const layoutNow = (): Layout => (window.matchMedia(MQ.phone).matches ? "phone" : window.matchMedia(MQ.desktop).matches ? "desktop" : "tablet")
const useLayout = () => useSyncExternalStore(subscribe, layoutNow, () => "desktop" as Layout)

interface Search { tab?: TicketTab; jenis?: TypeFilter; q?: string; page?: number }

export function TiketPage() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const layout = useLayout()
  const { ticketId } = useParams({ strict: false }) as { ticketId?: string }
  const raw = useSearch({ strict: false }) as Record<string, unknown>
  const search: Search = { tab: parseTab(raw.tab), jenis: parseType(raw.jenis), q: typeof raw.q === "string" ? raw.q : undefined, page: parsePage(raw.page) }
  const navigate = useNavigate()
  const [createOpen, setCreateOpen] = useState(false)
  // `+ Buat › Buat Tiket` (DEC-276) lands on `/tiket?buat=1`: open the sheet, then drop the flag so Back and a reload
  // never reopen it.
  const wantsCreate = raw.buat != null
  if (wantsCreate && !createOpen) setCreateOpen(true)
  useEffect(() => {
    if (!wantsCreate) return
    const { buat: _buat, ...rest } = raw
    void navigate({ to: ticketId ? "/tiket/$ticketId" : "/tiket", params: ticketId ? { ticketId } : undefined, search: rest as never, replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsCreate])

  // Phone: the conversation is its own page (the list is one Back away).
  if (layout === "phone" && ticketId) {
    return <Conversation key={ticketId} id={ticketId} variant="page" owner={owner} />
  }

  const closeTicket = () => void navigate({ to: "/tiket", search: raw as never })
  const list = <TicketQueue search={search} raw={raw} selected={ticketId ?? null} owner={owner} onCreate={() => setCreateOpen(true)} layout={layout} />
  return (
    <div className={cn("flex flex-col gap-4", layout === "desktop" && "h-[calc(100svh-7.5rem)] min-h-[560px]")}>
      {list}
      {layout === "tablet" ? (
        <Sheet open={Boolean(ticketId)} onOpenChange={(o) => !o && closeTicket()}>
          <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:w-[min(100%,560px)] data-[side=right]:sm:max-w-[560px]">
            <SheetTitle className="sr-only">Percakapan tiket {ticketId}</SheetTitle>
            {ticketId ? <Conversation key={ticketId} id={ticketId} variant="pane" owner={owner} /> : null}
          </SheetContent>
        </Sheet>
      ) : null}
      <CreateTicketSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  )
}

function TicketQueue({ search, raw, selected, owner, onCreate, layout }: { search: Search; raw: Record<string, unknown>; selected: string | null; owner: boolean; onCreate: () => void; layout: Layout }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const now = useNow(30_000)
  const filters = { tab: search.tab, type: search.jenis, q: search.q, page: search.page }
  const list = useTicketList(filters)
  const data = list.data
  const tab: TicketTab = search.tab ?? defaultTab(data?.counts)
  const go = (next: Partial<Search>) => void navigate({ to: selected ? "/tiket/$ticketId" : "/tiket", params: selected ? { ticketId: selected } : undefined, search: { ...raw, ...next } as never, replace: true, resetScroll: !("q" in next) })

  // Debounced server-side search (`q`); the field follows the URL when it changes elsewhere (Back).
  const [text, setText] = useState(search.q ?? "")
  const [lastQ, setLastQ] = useState(search.q)
  if (lastQ !== search.q) {
    setLastQ(search.q)
    setText(search.q ?? "")
  }
  useEffect(() => {
    const v = text.trim()
    if (v === (search.q ?? "")) return
    const t = setTimeout(() => go({ q: v || undefined, page: undefined }), 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  // `Perbarui`: one sync through the server's 5-minute gate; inside the window it says when, never an error toast.
  const [syncing, setSyncing] = useState(false)
  const [retryAt, setRetryAt] = useState<number | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  async function refresh() {
    if (syncing) return
    setSyncing(true)
    setSyncError(null)
    try {
      const r = await api<TicketList>(`/tickets/sync?${listQuery(filters)}`, { body: {} })
      qc.setQueryData(tiketKeys.list(filters), r)
      void qc.invalidateQueries({ queryKey: ["tiket", "list"], refetchType: "none" })
      setRetryAt(null)
    } catch (e) {
      if (e instanceof ApiError && e.body.code === "TICKET_SYNC_TOO_SOON") {
        const at = Number((e.body as ApiError["body"] & { retryAt?: number }).retryAt)
        setRetryAt(Number.isFinite(at) && at > 0 ? at : Date.now() + 5 * 60_000)
      } else setSyncError(errorMessage(e, "Tiket belum bisa diperbarui. Coba lagi sebentar lagi."))
    } finally {
      setSyncing(false)
    }
  }
  const waitText = retryAt && retryAt > now ? `Bisa diperbarui lagi pukul ${messageTime(retryAt, retryAt)}` : null

  const header = (
    <PageHeader title="Tiket" description="Pertanyaan dan klaim ke Mengantar & kurir.">
      <Button onClick={onCreate} className="max-md:w-full">
        <PlusIcon aria-hidden data-icon="inline-start" /> Buat Tiket
      </Button>
    </PageHeader>
  )
  const fresh = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
      <span role="status">{waitText ?? (data ? agoLabel(data.syncedAt, now) : "")}</span>
      <Button type="button" variant="ghost" size="sm" className="-my-1 h-11 px-2 text-xs text-primary hover:text-primary md:h-8" onClick={() => void refresh()} disabled={syncing}>
        <RefreshCwIcon aria-hidden className={cn("size-3.5", syncing && "animate-spin")} /> {syncing ? "Memperbarui…" : "Perbarui"}
      </Button>
    </div>
  )

  // From 1024 px the tabs wrap, so every status stays visible. Below it they can be wider than the screen (large counts,
  // 125% text) and scroll without a scrollbar: keep the active one in view.
  // Only the tab list moves: scrollIntoView would also pull a scrolled phone page back up when the counts change.
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = tabs.current
    const active = bar?.querySelector('[role="tab"][aria-selected="true"]')
    if (!bar || !active) return
    const b = bar.getBoundingClientRect()
    const a = active.getBoundingClientRect()
    if (a.left < b.left) bar.scrollLeft -= b.left - a.left
    else if (a.right > b.right) bar.scrollLeft += a.right - b.right
  }, [tab, data?.counts, layout])

  const callouts = <SyncCallouts data={data} owner={owner} syncError={syncError} now={now} />

  const queue = (
    <section aria-label="Daftar tiket" className={cn("flex min-w-0 flex-col gap-3", layout === "desktop" && "min-h-0 rounded-xl border border-slate-200 bg-card p-3")}>
      <Tabs value={tab} onValueChange={(v) => go({ tab: v as TicketTab, page: undefined })}>
        <TabsList ref={tabs} aria-label="Status tiket" className="w-full max-md:scroll-fade-x max-md:flex-nowrap max-md:justify-start lg:flex-wrap lg:group-data-horizontal/tabs:h-auto">
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id} className="max-md:flex-none lg:h-auto lg:min-h-7 lg:flex-none lg:gap-1 lg:px-1.5 lg:text-xs xl:text-sm">
              {t.label}
              {/* DEC-278: the reply queue's count is amber while it holds tickets. */}
              {data ? <span className={cn("rounded-full px-1.5 text-xs font-medium tabular-nums", t.id === "perlu_dibalas" && data.counts[t.id] > 0 ? "bg-warn-bg text-warn" : "text-muted-foreground")}>{data.counts[t.id].toLocaleString("id-ID")}</span> : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="relative">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Cari INV, resi, atau nomor tiket" placeholder="INV, resi, atau nomor tiket" value={text} onChange={(e) => setText(e.target.value)} className="pl-9" />
      </div>
      <div role="group" aria-label="Jenis tiket" className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground max-md:hidden">Jenis:</span>
        {([undefined, "order", "klaim", "klaim_ditolak"] as const).map((j) => (
          <FilterChip
            key={j ?? "semua"}
            active={search.jenis === j}
            pill
            // A refused claim can sit in any status tab, so its chip looks at all of them.
            onClick={() => go({ jenis: j, page: undefined, ...(j === "klaim_ditolak" ? { tab: "semua" as const } : {}) })}
          >
            {j === "order" ? "Pengiriman" : j === "klaim" ? "Klaim" : j === "klaim_ditolak" ? "Klaim Ditolak" : "Semua"}
          </FilterChip>
        ))}
      </div>
      <Rows
        list={list}
        tab={tab}
        selected={selected}
        now={now}
        filtered={Boolean(search.q || search.jenis)}
        desktop={layout === "desktop"}
        onCreate={onCreate}
        onClearFilters={() => {
          setText("")
          go({ q: undefined, jenis: undefined, page: undefined })
        }}
      />
      {data && data.pages > 1 ? (
        typeof data.total === "number" ? (
          <PageNav page={data.page} totalPages={data.pages} total={data.total} onPageChange={(p) => go({ page: p > 1 ? p : undefined })} itemLabel="tiket" loading={list.isFetching} />
        ) : (
          <SimplePager page={data.page} pages={data.pages} loading={list.isFetching} onPage={(p) => go({ page: p > 1 ? p : undefined })} />
        )
      ) : null}
    </section>
  )

  if (layout !== "desktop") {
    return (
      <div className="flex flex-col gap-4">
        {header}
        {fresh}
        {callouts}
        {queue}
      </div>
    )
  }
  const emptyAll = !selected && data?.counts.semua === 0
  return (
    <>
      {header}
      {fresh}
      {callouts}
      <div className={cn("grid min-h-0 flex-1 gap-4", emptyAll ? "grid-cols-1" : "lg:grid-cols-[minmax(min(400px,calc(100%-22rem)),42%)_minmax(0,1fr)] xl:grid-cols-[minmax(420px,42%)_minmax(0,1fr)]")}>
        {queue}
        {emptyAll ? null : (
          <section aria-label="Percakapan" className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-card">
            {selected ? (
              <Conversation key={selected} id={selected} variant="pane" owner={owner} />
            ) : data?.counts.semua ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState icon={MessageSquareIcon} title="Pilih tiket" body="Pilih salah satu tiket di daftar untuk membaca percakapan dan membalas." />
              </div>
            ) : null}
          </section>
        )}
      </div>
    </>
  )
}

function SyncCallouts({ data, owner, syncError, now }: { data: TicketList | undefined; owner: boolean; syncError: string | null; now: number }) {
  const state = data?.syncState
  if (state === "key_missing") {
    return (
      <CalloutAlert title="Hubungkan API Key Mengantar di Pengaturan untuk memakai tiket." action={owner ? <LinkButton size="sm" variant="outline" to="/pengaturan/mengantar">Buka Pengaturan</LinkButton> : undefined}>
        {owner ? "Tiket dibuat dan dibalas dengan API Key Mengantar gerai." : "Minta pemilik gerai menghubungkan API Key Mengantar."}
      </CalloutAlert>
    )
  }
  if (state === "forbidden") return <CalloutAlert title="API Key Mengantar tidak mengizinkan tiket">Aktifkan izin “Create order” pada API Key di dashboard Mengantar.</CalloutAlert>
  if (state === "failed" || syncError) {
    return (
      <CalloutAlert title="Tiket belum bisa diperbarui dari Mengantar">
        {syncError ?? "Daftar di bawah adalah data terakhir yang berhasil dibaca"}
        {data?.syncedAt ? ` (${agoLabel(data.syncedAt, now).toLowerCase()}).` : "."}
      </CalloutAlert>
    )
  }
  if (data?.partial) return <p role="status" className="text-sm text-muted-foreground">Tiket terbaru masih dimuat. Tekan Perbarui 5 menit lagi.</p>
  return null
}

function Rows({
  list,
  tab,
  selected,
  now,
  filtered,
  desktop,
  onCreate,
  onClearFilters,
}: {
  list: ReturnType<typeof useTicketList>
  tab: TicketTab
  selected: string | null
  now: number
  filtered: boolean
  desktop: boolean
  onCreate: () => void
  onClearFilters: () => void
}) {
  if (list.isPending) {
    return (
      <ul aria-busy="true" aria-label="Memuat tiket" className={cn("flex flex-col gap-2", desktop && "min-h-0 flex-1 overflow-hidden")}>
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className="flex flex-col gap-1.5 rounded-lg p-3">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3.5 w-3/5" />
          </li>
        ))}
      </ul>
    )
  }
  if (list.isError) {
    return (
      <CalloutAlert title="Tiket tidak dapat dimuat" tone="destructive" action={<Button variant="outline" size="sm" onClick={() => void list.refetch()}>Coba lagi</Button>}>
        {errorMessage(list.error, "Periksa koneksi lalu coba lagi.")}
      </CalloutAlert>
    )
  }
  const d = list.data
  if (d.items.length === 0) {
    const empty = d.counts.semua === 0 && !filtered ? (
      <EmptyState
        who="p-rest"
        title="Belum ada tiket"
        body="Paket bermasalah? Buat tiket di sini."
        action={
          <Button variant="outline" onClick={onCreate}>
            <PlusIcon aria-hidden data-icon="inline-start" /> Buat Tiket
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon={TicketIcon}
        title="Tidak ada tiket di sini"
        body={filtered ? "Tidak ada tiket yang cocok dengan pencarian atau jenis ini." : "Tiket dengan status ini akan muncul di sini."}
        action={
          filtered ? (
            <Button variant="outline" onClick={onClearFilters}>
              Hapus Filter
            </Button>
          ) : undefined
        }
      />
    )
    // The desktop pane is as high as the screen: what does not fit scrolls inside it, like the filled list.
    return desktop ? <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{empty}</div> : empty
  }
  return (
    <ul aria-label="Tiket" className={cn("flex flex-col gap-1", desktop && "-mx-1 min-h-0 flex-1 overflow-y-auto px-1", list.isPlaceholderData && "opacity-60 transition-opacity")}>
      {d.items.map((t) => (
        <TicketItem key={t.ticketId} t={t} tab={tab} active={t.ticketId === selected} now={now} />
      ))}
    </ul>
  )
}

function TicketItem({ t, tab, active, now }: { t: TicketRow; tab: TicketTab; active: boolean; now: number }) {
  const decision = isClaim(t.type) ? claimLabel(t.claimResult) : null
  return (
    <li>
      <Link
        to="/tiket/$ticketId"
        params={{ ticketId: t.ticketId }}
        search={(prev: Record<string, unknown>) => prev as never}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex min-h-11 flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
          active ? "border-primary/40 bg-brand-tint/70" : "border-slate-200 bg-white hover:bg-row-hover md:border-transparent md:bg-transparent",
        )}
      >
        <span className="flex items-center gap-2">
          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", t.unread ? "bg-primary" : "bg-transparent")} />
          {t.unread ? <span className="sr-only">Balasan baru:</span> : null}
          <span className={cn("tabular-nums text-slate-950", t.unread ? "font-semibold" : "font-medium")}>{t.ticketId}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{subjectOf(t)}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{listTime(t.lastReplyAt ?? t.updatedAt ?? t.createdAt, now)}</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-4 text-xs text-muted-foreground tabular-nums">
          <span className="min-w-0 break-words">
            {t.slug ? `INV ${t.slug.toUpperCase()}` : (t.trackingId ?? "—")} · {courierLabel(t.courier)}
            {decision ? ` · ${decision}` : ""}
          </span>
          {rowChips(t, tab).map((c) => <StatusBadge key={c.label} tone={c.tone}>{c.label}</StatusBadge>)}
        </span>
      </Link>
    </li>
  )
}

function SimplePager({ page, pages, loading, onPage }: { page: number; pages: number; loading: boolean; onPage: (p: number) => void }) {
  return (
    <nav aria-label="Navigasi halaman tiket" className="flex items-center justify-between gap-2">
      <Button variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => onPage(page - 1)} aria-label="Halaman sebelumnya">‹</Button>
      <span className="text-xs text-muted-foreground tabular-nums">Halaman {page} dari {pages}</span>
      <Button variant="outline" size="sm" disabled={loading || page >= pages} onClick={() => onPage(page + 1)} aria-label="Halaman berikutnya">›</Button>
    </nav>
  )
}
