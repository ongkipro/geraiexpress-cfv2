import { useCallback, useEffect, useRef, useState } from "react"
import { QuickPeek } from "../quick-peek"
import { FreshLine } from "../../../components/admin/fresh-line"
import { useLoadedAt, useTabReturnReload } from "../../../lib/use-fresh"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../../components/ui/alert-dialog"
import { CourierLogo, courierKey } from "../../../components/admin/courier-logo"
import { LinkButton } from "../../../components/admin/link-button"
import { Button } from "../../../components/ui/button"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { claimKindLabel, courierCancelledText, courierLabel } from "../../../lib/status"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { EmptyState, ErrorState, LoadingState } from "../../../shell/states"
import { dashboardState } from "../../index/types"
import { RefreshFailed } from "../../index/work-cards"
import { rp } from "../../kasir/quote-panel"
import { FilterChip, Panel } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { formatKg } from "@gx/domain/weight"
import type { WeightAppeal } from "@gx/domain/claims"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../../components/admin/pagination"
import { CreateTicketLauncher } from "../../tiket/shipment-section"
import { shownStatus, suggestionFor, type SyncState, type TicketType } from "../../tiket/model"
import { AppealPanel, appealDeadline } from "./appeal"
import { ClaimForm, PacketPanel } from "./claim"
import { usePageParam } from "../use-page-param"
import { conflictText, movedText, stateText, ticketNotice, when, type Bucket } from "./row"

// `Kendala & Klaim` (spec 04 §3): six sub-filters, per-courier claim countdown chips (Mengantar help 8140017),
// claim records with a ready-to-send packet, owner notes on `Status Bertentangan`.
interface ClaimOption { kind: string; countdown: { label: string; tone: string; expired: boolean; closable: boolean; note: string | null } }
interface Row { slug: string; awb: string | null; courier: string; status: string; provider_status: string | null; recipient: string | null; last_scan_at: number | null; handed_over_at?: number | null; band: string | null; reported_lost: boolean; claim_kind: string | null; claim_options: ClaimOption[]; claim: { id: string; status: string; ticketId: string | null; refunded: boolean } | null; tickets: Array<{ ticketId: string; type: TicketType; status: string; handled?: boolean }>; courier_note: { text: string; at: number } | null; hold: { until: number | null; label: string; tone: string } | null; adjustment_idr: number | null; actual_weight_gram: number | null; billable_weight_gram: number | null; weight_appeal: WeightAppeal | null; conflict_note: string | null; dispatch_state?: string; needs: "paid_unissued" | "cancelled_after_handover" | null; courier_cancelled?: boolean; cod?: boolean }
/** `rows` stops at the server's limit, `counts` does not. `ticketsState` other than `ok`: the ticket and claim states in the rows are as old as `ticketsSyncedAt`. */
interface List { counts: Record<Bucket, number>; rows: Row[]; ticketsState?: SyncState; ticketsSyncedAt?: number | null }
const BUCKETS: Array<{ id: Bucket; label: string }> = [
  { id: "tidak_bergerak", label: "Tidak Bergerak" },
  { id: "gagal_antar", label: "Gagal Antar" },
  { id: "selisih_berat", label: "Selisih Berat / Tujuan" },
  { id: "bisa_klaim", label: "Bisa Klaim" },
  { id: "bertentangan", label: "Status Bertentangan" },
  { id: "perlu_tindakan", label: "Perlu Tindakan" },
]
const CLAIM_STATUS: Record<string, string> = { draft: "Draf klaim", submitted: "Diajukan", approved: "Disetujui", rejected: "Ditolak", paid: "Dibayar", expired: "Kedaluwarsa" }
const TONE: Record<string, string> = { danger: "bg-danger-bg text-danger border border-danger/30", warn: "bg-warn-bg text-warn border border-warn/30", safe: "bg-safe-bg text-safe border border-safe/30", muted: "bg-slate-100 text-slate-600 border border-slate-200" }
const kindTitle = (kind: string) => (kind === "isi_kurang" ? "Isi Kurang" : kind === "rusak" ? "Rusak" : "Hilang")
/** What is recorded about a claim outside a Mengantar ticket, each behind one confirmation. */
type Decision = "submitted" | "approved" | "rejected" | "paid" | "closed"
/** Saves, then re-reads the list. A success stands above the list, because the row can leave it; a failure goes to `fail`, in the row. */
type Act = (fn: () => Promise<unknown>, ok: string, fail: (text: string | null) => void) => Promise<boolean>
const DECISION: Record<Decision, { title: string; confirm: string; done: string; text: (inv: string, late: boolean) => string }> = {
  submitted: { title: "Klaim sudah dikirim ke Mengantar?", confirm: "Ya, Sudah Dikirim", done: "Klaim ditandai sudah diajukan ke Mengantar.", text: () => "Tandai hanya bila tiket klaim sudah dikirim. Hitungan batas waktu akan hilang." },
  approved: { title: "Tandai klaim disetujui?", confirm: "Ya, Disetujui", done: "Klaim disetujui.", text: (inv) => `Status klaim ${inv} akan dicatat sebagai Disetujui.` },
  rejected: { title: "Tandai klaim ditolak?", confirm: "Ya, Ditolak", done: "Klaim ditolak.", text: (inv) => `Status klaim ${inv} akan dicatat sebagai Ditolak.` },
  paid: { title: "Tandai klaim sudah dibayar?", confirm: "Ya, Sudah Dibayar", done: "Klaim ditandai sudah dibayar.", text: (inv) => `Catat bahwa ganti rugi ${inv} sudah diterima di saldo Mengantar. Catatan ini tidak mengubah saldo.` },
  closed: { title: "Tutup tanpa klaim?", confirm: "Ya, Tutup", done: "Kiriman sudah keluar dari Bisa Klaim.", text: (inv, late) => `Batas waktu klaim ${inv} ${late ? "sudah" : "mungkin sudah"} lewat. Kiriman ini dicatat Tidak diklaim dan keluar dari Bisa Klaim.` },
}

export function Kendala() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const search = useSearch({ strict: false }) as { tab?: string; bucket?: string; umur?: string; perlu?: string; page?: unknown }
  const navigate = useNavigate()
  const bucket: Bucket = BUCKETS.some((b) => b.id === search.bucket) ? (search.bucket as Bucket) : "tidak_bergerak"
  // `umur` (from Beranda): the same age bands as its count, so the list holds exactly what was counted.
  const umur = bucket === "tidak_bergerak" && (search.umur === "2-4" || search.umur === "5+") ? search.umur : null
  // `perlu=ajukan` (from Beranda): only the claims that still have to be filed.
  const filing = bucket === "bisa_klaim" && search.perlu === "ajukan"
  const view = umur ? `${bucket}:${umur}` : filing ? `${bucket}:ajukan` : bucket
  const [page, setPage] = usePageParam()
  const selectBucket = (next: Bucket, age: string | null = null) => {
    const { umur: _u, perlu: _p, page: _page, ...rest } = search
    void navigate({ to: "/kiriman", search: { ...rest, tab: "kendala", bucket: next, ...(age ? { umur: age } : {}) } as never, replace: true })
  }
  const [d, setD] = useState<List | null>(null)
  /** The view `d` was read for. */
  const [loadedView, setLoadedView] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ qs: string; msg: string } | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // Only the latest bucket request may paint (a slower earlier bucket must not overwrite the one now selected).
  const gen = useRef(0)
  const { loadedAt, mark } = useLoadedAt()
  const load = useCallback(() => {
    const mine = ++gen.current
    api<List>(`/exceptions?bucket=${bucket}${umur ? `&umur=${encodeURIComponent(umur)}` : ""}${filing ? "&perlu=ajukan" : ""}`)
      .then((x) => {
        if (mine !== gen.current) return
        setFailed(null)
        setRetrying(false)
        setD(x)
        setLoadedView(view)
        mark()
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setFailed({ qs: view, msg: e instanceof ApiError ? e.body.message : "Kendala tidak dapat dimuat." })
        setRetrying(false)
      })
  }, [bucket, umur, filing, view, mark])
  useTabReturnReload(load, loadedAt)
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  // The rows stay when a refresh of the same view fails: a claim form with its photos may be open in one of them.
  const { error, refreshFailed, loading } = dashboardState(view, loadedView, failed)
  const retry = () => {
    setRetrying(true)
    load()
  }
  const act: Act = async (fn, ok, fail) => {
    if (busy) return false
    setBusy(true)
    setMsg(null)
    fail(null)
    try {
      await fn()
      setMsg(ok)
      load()
      return true
    } catch (e) {
      fail(e instanceof ApiError ? e.body.message : "Gagal menyimpan.")
      return false
    } finally {
      setBusy(false)
    }
  }
  const bucketBar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = bucketBar.current
    const active = bar?.querySelector<HTMLElement>("[aria-pressed=true]")
    if (!bar || !active || bar.scrollWidth <= bar.clientWidth) return
    const b = bar.getBoundingClientRect()
    const a = active.getBoundingClientRect()
    bar.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2)
  }, [bucket])
  const notice = ticketNotice(bucket, d)
  /** The list the rows on screen were read for: they keep its words while another one is being read. */
  const shown = (loadedView ?? view).split(":")[0] as Bucket
  return (
    <div className="mb-6 flex flex-col gap-4">
      {refreshFailed ? <RefreshFailed at={loadedAt} retrying={retrying} onRetry={retry} /> : <FreshLine at={loadedAt} onRefresh={load} />}
      <div ref={bucketBar} role="group" aria-label="Jenis kendala" className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 scroll-fade-x [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
        {BUCKETS.map((b) => (
          <FilterChip key={b.id} className="shrink-0" active={bucket === b.id} size="default" onClick={() => selectBucket(b.id)}>
            {b.label}{d ? <span className={`tabular-nums ${d.counts[b.id] > 0 ? "font-semibold text-danger" : bucket === b.id ? "text-primary/80" : "text-muted-foreground"}`}>({d.counts[b.id]})</span> : null}
          </FilterChip>
        ))}
      </div>
      {umur || filing ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          <span>{filing ? "Klaim belum diajukan" : `Tidak bergerak ${umur === "2-4" ? "2–4 hari" : "5 hari lebih"}`}</span>
          <Button type="button" variant="outline" className="h-11 md:h-8" onClick={() => selectBucket(bucket)}>
            Tampilkan semua
          </Button>
        </div>
      ) : null}
      {msg ? <FormAlert tone="safe">{msg}</FormAlert> : null}
      {notice ? (
        <p className="text-base text-muted-foreground md:text-sm">
          {notice} <Link to="/tiket" className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0">Buka Tiket</Link>
        </p>
      ) : null}
      {error ? (
        <ErrorState message={error} onRetry={retry} pending={retrying} />
      ) : !d ? (
        <LoadingState label="Memuat kendala" />
      ) : d.rows.length === 0 ? (
        <EmptyState who="p-rest" title="Tidak ada kiriman di kategori ini" />
      ) : (() => {
        const paged = paginate(d.rows, page, DEFAULT_PAGE_SIZE)
        return (
          <div className="flex flex-col gap-3">
            {/* The counts are of whole buckets: with `umur` or `perlu` the rows are a part by choice. */}
            {loadedView === shown && d.counts[shown] > d.rows.length ? <p role="status" className="text-base text-warn md:text-sm">Menampilkan {d.rows.length.toLocaleString("id-ID")} dari {d.counts[shown].toLocaleString("id-ID")} kendala. Sisanya muncul setelah daftar ini berkurang.</p> : null}
            <ul className={`flex flex-col gap-3 ${loading ? "opacity-60 transition-opacity" : ""}`}>
              {paged.items.map((r) => <KendalaRow key={r.slug} r={r} bucket={shown} owner={owner} busy={busy} act={act} />)}
            </ul>
            <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="kendala" loading={loading} />
            {paged.items.some((r) => r.claim_options.length > 0 && ["sicepat", "idexpress"].includes(courierKey(r.courier) ?? "")) ? <p className="text-base md:text-sm text-muted-foreground">Batas SiCepat dan iDexpress dihitung per hari kerja, belum termasuk hari libur nasional.</p> : null}
          </div>
        )
      })()}
    </div>
  )
}

/** `Bisa Klaim — sisa 3 hari`; with two kinds each chip names its own. */
function chipText(o: ClaimOption, many: boolean): string {
  if (many) return `${kindTitle(o.kind)} — ${o.countdown.label}`
  return o.countdown.label.startsWith("sisa") ? `Bisa Klaim — ${o.countdown.label}` : o.countdown.label
}

function KendalaRow({ r, bucket, owner, busy, act }: { r: Row; bucket: Bucket; owner: boolean; busy: boolean; act: Act }) {
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState(r.conflict_note ?? "")
  const [confirmDecision, setConfirmDecision] = useState<Decision | null>(null)
  const [ticketOpen, setTicketOpen] = useState(false)
  const [claiming, setClaiming] = useState<string | null>(null)
  const [packetOpen, setPacketOpen] = useState(false)
  const [appealOpen, setAppealOpen] = useState(false)
  const appeal = r.awb && r.weight_appeal ? r.weight_appeal : null
  const due = appeal ? appealDeadline(appeal) : null
  const suggestion = suggestionFor(bucket)
  // One ticket per resi and type: an existing one is opened, never asked again.
  const ticket = r.tickets.find((t) => t.type === suggestion.type)
  const claimTicket = r.tickets.find((t) => t.type === "damaged")
  // The window is for filing: with a ticket or a claim that was sent it no longer matters (spec 04 §3.2).
  const unsent = !claimTicket && (!r.claim || r.claim.status === "draft" || r.claim.status === "expired")
  const options = r.claim_options
  const late = unsent && options.length > 0 && options.every((o) => o.countdown.expired)
  const closable = unsent && options.length > 0 && options.every((o) => o.countdown.closable)
  const openKinds = options.filter((o) => !o.countdown.expired)
  const state = stateText(bucket, r.dispatch_state)
  return (
    <Panel as="li" className="flex flex-col gap-2 md:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <CourierLogo code={r.courier} name={courierLabel(r.courier)} decorative className="size-7 shrink-0 p-0.5" />
            <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-0">INV {r.slug.toUpperCase()}</Link>
            <QuickPeek slug={r.slug} />
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">{courierLabel(r.courier)} · {r.awb ?? "—"} · {r.recipient ?? "—"}</span>
        </div>
        {/* DEC-275, spec 04 §4.7: a Mengantar ticket for this INV, type suggested by the bucket (needs a resi). */}
        {ticket ? (
          <LinkButton to="/tiket/$ticketId" params={{ ticketId: ticket.ticketId } as never} variant="outline" size="sm" className="w-fit shrink-0">Lihat Tiket · {shownStatus(ticket).label}</LinkButton>
        ) : r.awb ? (
          <Button variant="outline" size="sm" className="w-fit shrink-0" onClick={() => setTicketOpen(true)}>Buat Tiket</Button>
        ) : null}
      </div>
      {r.awb && !ticket ? <CreateTicketLauncher open={ticketOpen} onOpenChange={setTicketOpen} shipment={{ slug: r.slug, courier: r.courier, trackingId: r.awb }} suggested={suggestion} /> : null}
      {bucket === "bertentangan" ? <p className="text-base font-medium md:text-sm">{conflictText(r)}</p> : null}
      {r.needs === "paid_unissued" ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-base font-medium md:text-sm">Sudah dibayar, resi belum terbit</p>
          <LinkButton to="/kiriman/$slug" params={{ slug: r.slug } as never} variant="outline">Buka & Terbitkan</LinkButton>
        </div>
      ) : state ? (
        <p className="text-base font-medium md:text-sm">{state}</p>
      ) : (
      <p className="text-base md:text-sm">
        {movedText(bucket, r)}
        {r.adjustment_idr ? <span className="font-medium"> · penyesuaian Mengantar {rp(r.adjustment_idr)}</span> : null}
      </p>
      )}
      {r.needs === "cancelled_after_handover" ? <p className="text-base md:text-sm">Ekspedisi membatalkan kiriman ini setelah paket diserahkan. Minta paket kembali ke kurir dan tanyakan ongkirnya ke Mengantar lewat Buat Tiket. Saat paket tiba, pindai di Meja Retur.</p> : null}
      {r.hold ? <p className={`w-fit rounded-full px-3 py-1 text-base font-medium tabular-nums md:text-sm ${TONE[r.hold.tone] ?? TONE.muted}`}>{r.hold.label}</p> : null}
      {r.reported_lost && unsent && !late ? <p className="text-base md:text-sm">Kurir melaporkan paket hilang. Ajukan klaim sebelum batas waktunya.</p> : null}
      {r.courier_cancelled ? <p className="text-base md:text-sm">{courierCancelledText(owner && r.cod === false)}</p> : null}
      {bucket === "gagal_antar" ? (
        <p className="text-base break-words md:text-sm">
          {r.courier_note ? `Keterangan kurir: ${r.courier_note.text} · ${when(r.courier_note.at)}` : "Keterangan belum dikirim ekspedisi. Buka INV lalu tekan Sinkronkan Status."}
        </p>
      ) : null}
      {/* The outlet's own two figures to check the adjustment against; Mengantar does not report the courier's weight. */}
      {bucket === "selisih_berat" ? (
        <p className="text-base md:text-sm text-muted-foreground tabular-nums">
          Berat di loket {r.actual_weight_gram === null ? "—" : formatKg(r.actual_weight_gram)} · berat ditagih {r.billable_weight_gram === null ? "—" : formatKg(r.billable_weight_gram)}
        </p>
      ) : null}
      {appeal && due ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex min-h-8 items-center rounded-full px-3 py-1 text-base md:text-sm font-medium tabular-nums ${TONE[due.tone]}`}>{due.label}</span>
          <Button variant="outline" aria-expanded={appealOpen} onClick={() => setAppealOpen((x) => !x)}>Ajukan Banding</Button>
        </div>
      ) : null}
      {appeal && appealOpen ? <AppealPanel r={r} appeal={appeal} /> : null}
      {r.claim_kind && (r.claim || !claimTicket) ? (
        <div className="flex flex-wrap items-center gap-2">
          {unsent ? options.map((o) => <span key={o.kind} className={`inline-flex min-h-8 items-center rounded-full px-3 py-1 text-base md:text-sm font-medium ${TONE[o.countdown.tone] ?? TONE.muted}`}>{chipText(o, options.length > 1)}</span>) : null}
          {r.claim ? (
            <>
              <span className="text-base md:text-sm">Klaim {claimKindLabel(r.claim_kind)}: {r.claim.status === "paid" && !r.claim.refunded ? "Dibayar (dicatat pemilik)" : CLAIM_STATUS[r.claim.status] ?? r.claim.status}</span>
              <Button variant="outline" aria-expanded={packetOpen} onClick={() => setPacketOpen((x) => !x)}>Paket klaim</Button>
              {claimTicket && claimTicket !== ticket ? <LinkButton to="/tiket/$ticketId" params={{ ticketId: claimTicket.ticketId } as never} variant="outline">Lihat Tiket</LinkButton> : null}
              {unsent ? <Button variant="outline" disabled={busy} onClick={() => setConfirmDecision("submitted")}>Tandai Sudah Diajukan</Button> : null}
              {owner && r.claim.status === "submitted" && !claimTicket ? (
                <>
                  <Button variant="outline" disabled={busy} onClick={() => setConfirmDecision("approved")}>Disetujui</Button>
                  <Button variant="outline" disabled={busy} onClick={() => setConfirmDecision("rejected")}>Ditolak</Button>
                </>
              ) : null}
              {owner && r.claim.status === "approved" && !claimTicket ? <Button variant="outline" disabled={busy} onClick={() => setConfirmDecision("paid")}>Tandai Sudah Dibayar</Button> : null}
            </>
          ) : claiming ? null : options.length > 1 ? (
            openKinds.map((o) => <Button key={o.kind} disabled={busy} onClick={() => setClaiming(o.kind)}>{kindTitle(o.kind)}</Button>)
          ) : openKinds[0] ? (
            <Button disabled={busy} onClick={() => setClaiming(openKinds[0]!.kind)}>Ajukan Klaim</Button>
          ) : null}
          {owner && closable ? <Button variant="outline" disabled={busy} onClick={() => setConfirmDecision("closed")}>Tutup, Tidak Diklaim</Button> : null}
        </div>
      ) : null}
      {unsent && options.length > 1 && openKinds.length > 0 ? <p className="text-base text-muted-foreground md:text-sm">Paket tiba terbuka. Pilih jenis klaim yang sesuai.</p> : null}
      {unsent ? options.filter((o) => o.countdown.note).map((o) => <p key={o.kind} className="text-base text-muted-foreground md:text-sm">{o.countdown.note}</p>) : null}
      {late && r.claim ? <p className="text-base text-muted-foreground md:text-sm">Batas waktu sudah lewat. Tandai hanya bila tiket klaim sudah dikirim ke Mengantar.</p> : null}
      {claiming && !r.claim ? (
        <ClaimForm
          slug={r.slug}
          kind={claiming}
          busy={busy}
          onCancel={() => setClaiming(null)}
          onSubmit={(b) => void act(() => api(`/shipments/${r.slug}/claim`, { body: { kind: claiming, ...b } }), "Draf klaim dibuat. Pemilik gerai mengirimnya lewat Siapkan Klaim ke Mengantar.", setErr).then((ok) => {
            if (!ok) return
            setClaiming(null)
            setPacketOpen(true)
          })}
        />
      ) : null}
      <AlertDialog open={confirmDecision !== null} onOpenChange={(o) => !o && !busy && setConfirmDecision(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDecision ? DECISION[confirmDecision].title : ""}</AlertDialogTitle>
            <AlertDialogDescription>{confirmDecision ? DECISION[confirmDecision].text(`INV ${r.slug.toUpperCase()}`, late) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmDecision === "rejected" || confirmDecision === "closed" ? "destructive" : "default"}
              disabled={busy}
              onClick={() => {
                const d = confirmDecision
                setConfirmDecision(null)
                if (d === "closed") void act(() => api(`/shipments/${r.slug}/claim/close`, { body: { kind: r.claim_kind } }), DECISION.closed.done, setErr)
                else if (d && r.claim) void act(() => api(`/claims/${r.claim!.id}/status`, { body: { status: d } }), DECISION[d].done, setErr).then((ok) => {
                  // The packet was read while the claim was a draft: it would still offer to send it.
                  if (ok && d === "submitted") setPacketOpen(false)
                })
              }}
            >
              {confirmDecision ? DECISION[confirmDecision].confirm : ""}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {bucket === "bertentangan" && owner ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-base max-md:basis-full md:text-sm">Catatan pengecekan (min. 5 karakter)<Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Contoh: sudah dikonfirmasi ke pengirim" /></label>
          <Button variant="outline" disabled={busy || note.trim().length < 5} onClick={() => act(() => api(`/shipments/${r.slug}/conflict-note`, { body: { note: note.trim(), resolve: true } }), "Catatan disimpan dan kendala ditutup.", setErr)}>Simpan & Tutup</Button>
        </div>
      ) : null}
      {err ? <FormAlert>{err}</FormAlert> : null}
      {packetOpen && r.claim ? <PacketPanel claimId={r.claim.id} slug={r.slug} /> : null}
    </Panel>
  )
}
