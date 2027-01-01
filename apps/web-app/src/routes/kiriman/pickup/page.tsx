import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent } from "react"
import { FreshLine } from "../../../components/admin/fresh-line"
import { useLoadedAt, useTabReturnReload } from "../../../lib/use-fresh"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import { CameraIcon, ChevronDownIcon, ClockIcon, FileTextIcon, PackageCheckIcon, ScanLineIcon, TriangleAlertIcon, TruckIcon } from "lucide-react"
import { CourierLogo } from "../../../components/admin/courier-logo"
import { AnchorButton } from "../../../components/admin/link-button"
import { Button } from "../../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { sanitizePhone } from "../../../lib/input"
import { prepareImage } from "../../../lib/prepare-image"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { Panel, SectionCard, SplitBar, StatusBadge } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { PageNav } from "../../../components/admin/pagination"
import { courierLabel } from "../../../lib/status"
import { pickupTime } from "../../../lib/utils"
import { RefreshFailed } from "../../index/work-cards"
import { usePageParam } from "../use-page-param"
import { cutoffText, hasAgent, missedHelp, slotText } from "./slot"

// `Pickup & Manifest` (spec 04 §1, visual 07 `/kiriman/pickup/:batch`): per-courier queue → scan into the manifest
// (red banner + tone on block, amber on counter-unpaid) → driver fields + on-screen signature, or a photo of the
// printed sheet the courier signed → Surat Jalan PDF.
interface Late { slug: string; awb: string | null; at: number }
interface Group { courier_code: string; ready: number; weight_gram: number; vehicle: string; open_batch: string | null; scanned: number; unpaid: number; drop_off?: number; next_slot_at: number | null; next_slot_count?: number; pickup_cutoff: { hour: number; late: boolean } | null; pickup_failed?: Late[]; overdue?: Late[] }
interface Item { slug: string; awb: string | null; recipient: string | null; weight_gram: number | null; unpaid_warning: number; undone_at?: number | null }
interface Batch { id: string; courier_code: string; status: string; scanned_count: number; undone_count?: number; driver_name: string | null; handed_over_at: number | null; has_signature?: boolean; has_signed_manifest_photo?: boolean; items: Item[]; missing: Array<{ slug: string; awb: string | null; recipient: string | null }> }
type Scanned = { result: "added" | "duplicate"; slug: string; awb: string; warning: string | null }
type ScanRes = Scanned | { result: "blocked"; code: string; message: string; slug: string | null }
const kg = (g: number) => `${(g / 1000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} kg`

interface HistoryBatch { id: string; courier_code: string; status: string; scanned_count: number; undone_count?: number; driver_name: string | null; created_at: number; handed_over_at: number | null; has_signature?: boolean; has_signed_manifest_photo?: boolean }
interface History { batches: HistoryBatch[]; page: number; pageSize: number; total: number; totalPages: number }

/** `Paket Masih di Gerai` (spec 04 §1.8): the count stays what was signed for, with the lines taken back beside it. */
const undoneText = (n: number | undefined) => (n ? ` · ${n} dibatalkan dari serah terima` : "")

/** The handover evidence the courier left: opens the stored signature or the photo of the signed paper. */
function HandoverProof({ b }: { b: { id: string; has_signature?: boolean; has_signed_manifest_photo?: boolean } }) {
  const cls = "inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-9 md:text-xs"
  return (
    <>
      {b.has_signature ? <a href={`/api/app/pickup/${b.id}/bukti/tanda-tangan`} target="_blank" rel="noopener noreferrer" className={cls}>Tanda tangan kurir</a> : null}
      {b.has_signed_manifest_photo ? <a href={`/api/app/pickup/${b.id}/bukti/foto`} target="_blank" rel="noopener noreferrer" className={cls}>Foto Surat Jalan</a> : null}
    </>
  )
}

/** `3 paket gagal dijemput`, `2 paket lewat jadwal jemput`: the count opens the parcels in place, oldest first, with what to do. */
function Missed({ rows, courier, label, badge }: { rows: Late[]; courier: string; label: string; badge: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="inline-flex min-h-11 items-center gap-1.5 text-base font-medium text-warn underline-offset-4 hover:underline md:min-h-6 md:text-sm">
        <TriangleAlertIcon aria-hidden className="size-4" /> {rows.length} paket {label} <ChevronDownIcon aria-hidden className={`size-4 ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <>
        <p className="pb-1.5 text-base md:text-sm">{missedHelp(courier)}</p>
        <ul className="divide-y border-t">
          {rows.map((r) => (
            <li key={r.slug} className="flex flex-wrap items-center justify-between gap-x-3 py-1">
              <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center text-base font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-8 md:text-sm">INV {r.slug.toUpperCase()}</Link>
              <StatusBadge tone="warn" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">{badge} · {pickupTime(r.at)}</StatusBadge>
            </li>
          ))}
        </ul>
        </>
      ) : null}
    </div>
  )
}

/** Queue + past manifest history shown inside the `Pickup & Manifest` tab. */
export function PickupQueue() {
  const navigate = useNavigate()
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [history, setHistory] = useState<History | null>(null)
  const [histPage, setHistPage] = usePageParam()
  const [error, setError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [starting, setStarting] = useState<string | null>(null)
  const [actErr, setActErr] = useState<string | null>(null)
  const { loadedAt, mark } = useLoadedAt()
  const [now, setNow] = useState(() => Date.now())
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    Promise.all([
      api<{ groups: Group[] }>("/pickup"),
      // The queue is the work of the moment: it shows also when the history cannot be read.
      api<History>(`/pickup/history?page=${histPage}`).catch(() => null),
    ])
      .then(([d, h]) => {
        if (mine !== gen.current) return
        setError(null)
        setGroups(d.groups)
        if (h) setHistory(h)
        mark()
      })
      .catch((e) => {
        if (mine === gen.current) setError(e instanceof ApiError ? e.body.message : "Antrean pickup tidak dapat dimuat.")
      })
      .finally(() => {
        if (mine === gen.current) setRetrying(false)
      })
  }, [mark, histPage])
  useEffect(load, [load])
  const retry = () => {
    setRetrying(true)
    load()
  }
  // The remaining time keeps counting while the queue stays open on the desk; a slot that passes is read again as missed.
  useEffect(() => {
    const t = setInterval(() => {
      const at = Date.now()
      setNow(at)
      if (groups?.some((g) => g.next_slot_at !== null && g.next_slot_at < at)) load()
    }, 30_000)
    return () => clearInterval(t)
  }, [groups, load])
  useTabReturnReload(load, loadedAt)
  async function start(courier: string) {
    if (starting) return
    setStarting(courier)
    setActErr(null)
    try {
      const r = await api<{ batch: { id: string } }>("/pickup/open", { body: { courier } })
      await navigate({ to: "/kiriman/pickup/$batch", params: { batch: r.batch.id } })
    } catch (e) {
      setActErr(e instanceof ApiError ? e.body.message : "Gagal membuka Surat Jalan.")
    } finally {
      setStarting(null)
    }
  }
  if (error && !groups) return <ErrorState message={error} onRetry={load} />
  if (!groups) return <LoadingState label="Memuat antrean pickup" />
  return (
    <div className="mb-5 flex flex-col gap-5">
      {error ? <RefreshFailed at={loadedAt} retrying={retrying} onRetry={retry} /> : <FreshLine at={loadedAt} onRefresh={load} />}
      {actErr ? <FormAlert>{actErr}</FormAlert> : null}
      {!groups.length ? (
        <EmptyState who="k-arrive" title="Tidak ada paket menunggu kurir" body="Paket yang resinya terbit dan belum diserahkan akan muncul di sini per ekspedisi." />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => (
            <Panel as="li" key={g.courier_code} className="flex flex-col gap-2.5 md:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex max-w-full items-center gap-2.5">
                  <CourierLogo code={g.courier_code} name={courierLabel(g.courier_code)} decorative className="size-8 shrink-0 p-0.5" />
                  <p className="min-w-0 text-sm font-semibold break-words md:text-base">{courierLabel(g.courier_code)}</p>
                </div>
                {g.ready ? (
                  <StatusBadge tone={g.unpaid ? "warn" : "primary"} className="shrink-0 tabular-nums">{g.ready} paket · {kg(g.weight_gram)}</StatusBadge>
                ) : (
                  <StatusBadge tone="warn" className="shrink-0">Tertunda</StatusBadge>
                )}
              </div>
              {g.ready ? (
                <p className="flex items-start gap-2 text-base md:text-sm text-muted-foreground"><TruckIcon aria-hidden className="mt-1 size-4 shrink-0 md:mt-0.5" /> <span>{g.drop_off === g.ready ? "Antar ke agen, tidak dijemput kurir" : `Kendaraan: ${g.vehicle}${g.drop_off ? ` · ${g.drop_off} paket diantar ke agen` : ""}`}{g.unpaid ? <span className="font-medium text-warn"> · {g.unpaid} belum dibayar</span> : null}</span></p>
              ) : (
                <p className="text-base md:text-sm font-medium text-warn tabular-nums">Surat Jalan belum selesai: {g.scanned} paket sudah dipindai</p>
              )}
              {g.next_slot_at !== null ? <p className="flex items-start gap-2 text-base md:text-sm text-muted-foreground tabular-nums"><ClockIcon aria-hidden className="mt-1 size-4 shrink-0 md:mt-0.5" /> <span>Jemput {slotText(g.next_slot_at, now)}{g.next_slot_count ? ` · ${g.next_slot_count} paket` : ""}</span></p> : null}
              {g.pickup_cutoff ? <p className={`text-base md:text-sm tabular-nums ${g.pickup_cutoff.late ? "font-medium text-warn" : "text-muted-foreground"}`}>{cutoffText(g.pickup_cutoff)}</p> : null}
              {g.overdue?.length ? <Missed rows={g.overdue} courier={g.courier_code} label="lewat jadwal jemput" badge="Jadwal" /> : null}
              {g.pickup_failed?.length ? <Missed rows={g.pickup_failed} courier={g.courier_code} label="gagal dijemput" badge="Penjemputan gagal" /> : null}
              {g.open_batch && g.ready ? <SplitBar total={Math.max(g.ready, g.scanned)} parts={[{ value: g.scanned, tone: "safe" }]} /> : null}
              <div className="mt-auto pt-1"><Button disabled={starting !== null} onClick={() => start(g.courier_code)}><ScanLineIcon aria-hidden /> {starting === g.courier_code ? "Membuka…" : g.open_batch ? `Lanjutkan Pindai (${g.scanned})` : "Mulai Pindai"}</Button></div>
            </Panel>
          ))}
        </ul>
      )}
      {history && history.total > 0 ? (
        <SectionCard
          id="riwayat-manifest"
          icon={FileTextIcon}
          title={`Riwayat Surat Jalan (${history.total.toLocaleString("id-ID")})`}
          flush
        >
          <ul className="divide-y divide-slate-100">
            {history.batches.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm md:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <CourierLogo code={h.courier_code} name={courierLabel(h.courier_code)} decorative className="hidden size-8 shrink-0 p-0.5 sm:inline-flex" />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to="/kiriman/pickup/$batch" params={{ batch: h.id }} className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline md:min-h-0">
                        Surat Jalan {courierLabel(h.courier_code)}
                      </Link>
                      <StatusBadge tone={h.status === "open" ? "warn" : "safe"}>
                        {h.status === "open" ? "Sedang dipindai" : h.status === "dropped_at_branch" ? "Diantar ke agen" : "Diserahkan ke kurir"}
                      </StatusBadge>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {h.scanned_count} paket{undoneText(h.undone_count)}{h.driver_name ? ` · Kurir: ${h.driver_name}` : ""} · {pickupTime(h.handed_over_at ?? h.created_at)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <HandoverProof b={h} />
                  {h.status !== "open" ? (
                    <AnchorButton variant="outline" size="sm" href={`/api/app/pickup/${h.id}/surat-jalan.pdf`} target="_blank" rel="noopener noreferrer">
                      <FileTextIcon aria-hidden /> Surat Jalan PDF
                    </AnchorButton>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-100 px-4 py-3 md:px-5">
            {/* After a failed read `histPage` is already the page that was pressed: pressing it again reads it again. */}
            <PageNav page={history.page} totalPages={history.totalPages} total={history.total} pageSize={history.pageSize} onPageChange={(p) => (p === histPage ? load() : setHistPage(p))} itemLabel="surat jalan" />
          </div>
        </SectionCard>
      ) : null}
    </div>
  )
}

// One AudioContext for the page: browsers cap how many may exist, and the block alarm must keep working.
let audio: AudioContext | null = null
function beep(ok: boolean) {
  try {
    audio ??= new AudioContext()
    const ctx = audio
    if (ctx.state === "suspended") void ctx.resume()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = ok ? "sine" : "square"
    o.frequency.value = ok ? 880 : 220
    g.gain.value = 0.15
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.6))
  } catch {
    // audio unavailable: the banner still shows
  }
}

/** One mount per sheet: a scan still under way for one sheet never shows in another, nor takes its codes. */
export function ManifestPage() {
  const { batch } = useParams({ strict: false }) as { batch: string }
  return <Manifest key={batch} batch={batch} />
}

function Manifest({ batch }: { batch: string }) {
  const [b, setB] = useState<Batch | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [last, setLast] = useState<Scanned | null>(null)
  const [justAdded, setJustAdded] = useState<string | null>(null)
  // Refused scans of the running queue, each with its parcel: a later good scan never hides one before it was seen.
  const [refused, setRefused] = useState<string[]>([])
  const queue = useRef<string[]>([])
  const [scanning, setScanning] = useState(false)
  const [unscanning, setUnscanning] = useState<string | null>(null)
  const loadGen = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const load = useCallback(() => {
    const mine = ++loadGen.current
    api<{ batch: Batch }>(`/pickup/${batch}`)
      .then((d) => {
        if (mine !== loadGen.current) return
        setError(null)
        setB(d.batch)
      })
      .catch((e) => {
        if (mine === loadGen.current) setError(e instanceof ApiError ? e.body.message : "Surat Jalan tidak dapat dimuat.")
      })
  }, [batch])
  useEffect(() => {
    load()
    const g = loadGen
    return () => { g.current++ }
  }, [load])
  /** Closed by another device, or by our own handover whose answer was lost: show the sheet as it is now. */
  const reloadClosed = (err: unknown) => {
    if (err instanceof ApiError && err.body.code === "BATCH_CLOSED") load()
  }
  /**
   * The messages above the list are about the list before this change. Those of a running queue stay, and those that came
   * in after the button was pressed: nobody has seen them yet.
   */
  const clearScans = () => {
    if (queue.current.length) return
    setRefused((x) => (x === refused ? [] : x))
    setLast((x) => (x === last ? null : x))
    setJustAdded(null)
  }
  /** Every scan is taken at once and sent in order: a scanner does not wait for the answer to the parcel before. */
  async function scan(e: FormEvent) {
    e.preventDefault()
    // Read from the field itself: a scanner types and presses Enter faster than a render.
    const c = (input.current?.value ?? "").trim()
    setCode("")
    input.current?.focus()
    if (!c) return
    queue.current.push(c)
    if (queue.current.length > 1) return // the running loop takes it
    setScanning(true)
    setRefused([])
    setLast(null)
    for (let next = queue.current[0]; next !== undefined; next = queue.current[0]) {
      try {
        const r = await api<{ scan: ScanRes; batch: Batch }>(`/pickup/${batch}/scan`, { body: { code: next } })
        const { scan } = r
        setB(r.batch)
        if (scan.result === "blocked") setRefused((x) => [...x, `${scan.message} (${scan.slug ? `INV ${scan.slug.toUpperCase()}` : next})`])
        else {
          setLast(scan)
          if (scan.result === "added") setJustAdded(scan.slug)
        }
        beep(scan.result !== "blocked")
      } catch (err) {
        const why = err instanceof ApiError ? err.body.message : "Gagal memindai."
        setRefused((x) => [...x, `${why} (${next})`])
        beep(false)
        reloadClosed(err)
      }
      queue.current.shift()
    }
    setScanning(false)
  }
  async function unscan(slug: string) {
    if (unscanning) return
    setUnscanning(slug)
    try {
      const r = await api<{ batch: Batch }>(`/pickup/${batch}/unscan`, { body: { slug } })
      setB(r.batch)
      setJustAdded((cur) => (cur === slug ? null : cur))
      clearScans()
    } catch (err) {
      setRefused([err instanceof ApiError ? err.body.message : "Gagal mengeluarkan paket dari Surat Jalan."])
      reloadClosed(err)
    } finally {
      setUnscanning(null)
    }
  }
  // A failed re-read keeps the sheet: the handover form below may be half filled, with a signature.
  if (error && !b) return <div><PageTitle title="Surat Jalan" /><ErrorState message={error} onRetry={load} /></div>
  if (!b) return <div><PageTitle title="Surat Jalan" /><LoadingState label="Memuat Surat Jalan" /></div>
  const name = courierLabel(b.courier_code)
  const open = b.status === "open"
  return (
    <div className="min-w-0 pb-24 md:pb-0">
      <PageTitle
        title={`Surat Jalan ${name}`}
        description={open ? `${b.scanned_count} paket dipindai` : `${b.status === "dropped_at_branch" ? "Diantar ke agen" : "Diserahkan ke kurir"} · ${b.scanned_count} paket${undoneText(b.undone_count)}${b.driver_name ? ` · Kurir: ${b.driver_name}` : ""}${b.handed_over_at ? ` · ${pickupTime(b.handed_over_at)}` : ""}`}
      >
        {!open ? <HandoverProof b={b} /> : null}
        {!open ? <AnchorButton href={`/api/app/pickup/${b.id}/surat-jalan.pdf`} target="_blank" rel="noopener">Cetak Surat Jalan</AnchorButton> : null}
      </PageTitle>
      {error ? <div className="mb-4"><RefreshFailed at={null} retrying={false} onRetry={load} /></div> : null}
      {open ? (
        <Panel as="form" onSubmit={scan} className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end md:p-4">
          <Field className="min-w-0 flex-1">
            <FieldLabel htmlFor="scan">Pindai barcode resi atau QR INV</FieldLabel>
            <Input id="scan" ref={input} autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Arahkan pemindai ke barcode" />
          </Field>
          <Button type="submit" size="lg" disabled={!code.trim()}>{scanning ? "Memindai…" : "Tambah"}</Button>
        </Panel>
      ) : null}
      {refused.length ? (
        <div role="alert" className="mb-4 flex flex-col gap-1 rounded-lg bg-danger px-4 py-3 text-base font-bold break-words text-white md:text-sm">
          {refused.map((m, i) => <p key={i}>{m}</p>)}
        </div>
      ) : null}
      {last ? (
        last.warning ? (
          <FormAlert tone="warn" role="status" filled className="mb-4">INV {last.slug.toUpperCase()} masuk Surat Jalan. {last.warning}</FormAlert>
        ) : (
          <FormAlert tone="safe" filled className="mb-4">{last.result === "duplicate" ? "Sudah ada di Surat Jalan" : "Masuk Surat Jalan"}: {last.awb}</FormAlert>
        )
      ) : null}
      <div className="grid gap-4 md:gap-5 lg:grid-cols-2">
        <SectionCard id="dipindai" icon={PackageCheckIcon} title={<>Dipindai ({b.items.length})</>}>
          {b.items.length === 0 ? <EmptyState title="Belum ada paket." /> : (
            <ul className="divide-y">
              {b.items.map((i) => {
                const meta = [i.recipient, i.weight_gram ? kg(i.weight_gram) : null].filter(Boolean)
                const flags = [i.unpaid_warning ? "belum dibayar" : null, i.undone_at ? "dibatalkan dari serah terima" : null].filter(Boolean)
                return (
                  <li key={i.slug} className={`flex flex-wrap items-center justify-between gap-2 py-2 text-base md:text-sm ${justAdded === i.slug ? "gx-mark" : ""}`}>
                    <span className="flex min-w-0 flex-col gap-0.5 tabular-nums">
                      <span>
                        <span className="font-medium">{i.awb}</span>
                        {" · "}
                        <span className="whitespace-nowrap">INV {i.slug.toUpperCase()}</span>
                      </span>
                      {meta.length || flags.length ? (
                        <span className="flex flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground md:text-xs">
                          {meta.map((m, idx) => <span key={idx}>{idx > 0 ? "· " : ""}{m}</span>)}
                          {flags.map((f, idx) => <span key={idx} className="font-medium text-warn">{meta.length || idx > 0 ? "· " : ""}{f}</span>)}
                        </span>
                      ) : null}
                    </span>
                    {open ? <Button variant="ghost" disabled={unscanning === i.slug} onClick={() => unscan(i.slug)}>{unscanning === i.slug ? "Mengeluarkan…" : "Keluarkan"}</Button> : null}
                  </li>
                )
              })}
            </ul>
          )}
        </SectionCard>
        {open ? (
          <SectionCard id="belum" icon={ClockIcon} title={<>Belum dipindai ({b.missing.length})</>}>
            {b.missing.length === 0 ? <p className="text-base md:text-sm text-muted-foreground">Semua paket {name} sudah dipindai.</p> : (
              <ul className="divide-y">
                {b.missing.map((i) => <li key={i.slug} className="py-2 text-base md:text-sm tabular-nums">{i.awb} · INV {i.slug.toUpperCase()}{i.recipient ? <span className="text-muted-foreground"> · {i.recipient}</span> : null}</li>)}
              </ul>
            )}
          </SectionCard>
        ) : null}
      </div>
      {open && b.items.length ? <Handover batchId={b.id} courier={b.courier_code} slugs={b.items.map((i) => i.slug)} busy={scanning || unscanning !== null} onStale={load} onSaved={() => { clearScans(); load() }} /> : null}
    </div>
  )
}

/** `slugs`: the parcels on the sheet. What the courier signed covers only those, so a changed list asks for it again. */
function Handover({ batchId, courier, slugs, busy, onStale, onSaved }: { batchId: string; courier: string; slugs: string[]; busy: boolean; onStale: () => void; onSaved: () => void }) {
  const invs = slugs.join(",")
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [plate, setPlate] = useState("")
  const [fields, setFields] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState<"handed_over" | "dropped_at_branch" | null>(null)
  /** `Diantar Sendiri ke Agen` closes the whole batch, and only the owner can take it back, INV by INV: ask first. */
  const [asking, setAsking] = useState(false)
  const agent = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [signed, setSigned] = useState(false)
  // The photo keeps the list it was taken for: an upload that ends after a scan does not count either.
  const [taken, setPhoto] = useState<{ id: string; name: string; invs: string } | null>(null)
  const photo = taken?.invs === invs ? taken : null
  const [signedInvs, setSignedInvs] = useState(invs)
  const [unsigned, setUnsigned] = useState(false)
  if (signedInvs !== invs) {
    setSignedInvs(invs)
    setUnsigned(signed || unsigned)
    setSigned(false)
  }
  const askAgain = !signed && !photo && (unsigned || taken !== null)
  const [uploading, setUploading] = useState(false)
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ""
    if (!f) return
    setUploading(true)
    setFields((cur) => ({ ...cur, signature: "", photo: "" }))
    try {
      const ready = await prepareImage(f)
      const up = await fetch("/api/app/media?purpose=evidence", { method: "POST", credentials: "same-origin", headers: { "content-type": ready.type || "image/jpeg" }, body: ready })
      const j = (await up.json().catch(() => null)) as { ok: boolean; data?: { id: string }; error?: { message: string } } | null
      if (j?.ok) setPhoto({ id: j.data!.id, name: f.name, invs })
      else setFields((cur) => ({ ...cur, photo: j?.error?.message ?? "Foto gagal diunggah. Coba lagi." }))
    } catch {
      setFields((cur) => ({ ...cur, photo: "Koneksi terputus saat mengunggah foto." }))
    } finally {
      setUploading(false)
    }
  }
  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [((e.clientX - r.left) * e.currentTarget.width) / r.width, ((e.clientY - r.top) * e.currentTarget.height) / r.height] as const
  }
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drawing.current = true
    const c = e.currentTarget.getContext("2d")!
    c.lineWidth = 3
    c.lineCap = "round"
    c.beginPath()
    c.moveTo(...pos(e))
  }
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !e.buttons) return // a canvas replaced mid-stroke never gets its pointerup
    const c = e.currentTarget.getContext("2d")!
    c.lineTo(...pos(e))
    c.stroke()
    setSigned(true)
  }
  const clear = () => {
    const c = canvas.current
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height)
    setSigned(false)
  }
  async function submit(mode: "handed_over" | "dropped_at_branch") {
    if (pending || uploading) return
    setPending(mode)
    setFields({})
    setMsg(null)
    try {
      let signatureId: string | null = null
      if (mode === "handed_over" && signed && canvas.current) {
        const blob = await new Promise<Blob | null>((res) => canvas.current!.toBlob(res, "image/png"))
        if (blob) {
          const up = await fetch("/api/app/media?purpose=signature", { method: "POST", credentials: "same-origin", headers: { "content-type": "image/png" }, body: blob })
          const j = (await up.json().catch(() => null)) as { ok: boolean; data?: { id: string }; error?: { message: string } } | null
          if (!j?.ok) throw new ApiError(up.status, { code: "SIGNATURE_UPLOAD_FAILED", message: "Tanda tangan gagal diunggah. Periksa koneksi lalu coba lagi.", field_errors: {} })
          signatureId = j.data!.id
        }
      }
      await api(`/pickup/${batchId}/handover`, { body: { mode, slugs, driverName: name, driverPhone: phone, vehicleNo: plate, signatureId, photoId: mode === "handed_over" ? (photo?.id ?? null) : null } })
      onSaved()
    } catch (e) {
      if (e instanceof ApiError) {
        setFields(e.body.field_errors ?? {})
        setMsg(e.body.message)
        // Another device changed the batch: the signature and the photo stand for the old list only.
        if (e.body.code === "BATCH_CHANGED") {
          clear()
          setPhoto(null)
        }
        if (e.body.code === "BATCH_CHANGED" || e.body.code === "BATCH_CLOSED") onStale()
      } else setMsg("Gagal menyimpan serah terima.")
    } finally {
      setPending(null)
      setAsking(false)
    }
  }
  return (
    <SectionCard id="serah" className="mt-5" icon={TruckIcon} title="Serah terima ke kurir">
      <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-3">
        <Field data-invalid={fields.driverName ? true : undefined}><FieldLabel htmlFor="drv-name">Nama kurir</FieldLabel><Input id="drv-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />{fields.driverName ? <FieldError>{fields.driverName}</FieldError> : null}</Field>
        <Field data-invalid={fields.driverPhone ? true : undefined}><FieldLabel htmlFor="drv-phone">No HP kurir</FieldLabel><Input id="drv-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} value={phone} onChange={(e) => setPhone(sanitizePhone(e.target.value))} />{fields.driverPhone ? <FieldError>{fields.driverPhone}</FieldError> : null}</Field>
        <Field data-invalid={fields.vehicleNo ? true : undefined}><FieldLabel htmlFor="drv-plate">No. polisi</FieldLabel><Input id="drv-plate" maxLength={12} value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="D 1234 ABC" />{fields.vehicleNo ? <FieldError>{fields.vehicleNo}</FieldError> : null}</Field>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-base md:text-sm font-medium">Tanda tangan kurir</p>
        <canvas key={invs} ref={canvas} width={600} height={200} aria-label="Area tanda tangan kurir" className="h-40 w-full max-w-xl touch-none rounded-lg border border-input bg-white" onPointerDown={down} onPointerMove={move} onPointerUp={() => (drawing.current = false)} onPointerCancel={() => (drawing.current = false)} />
        {fields.signature ? <FieldError>{fields.signature}</FieldError> : null}
        <div><Button variant="ghost" onClick={clear}>Hapus tanda tangan</Button></div>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-base md:text-sm font-medium">Atau tanda tangan di kertas</p>
        <p className="text-base md:text-sm text-muted-foreground">Cetak Surat Jalan setelah semua paket dipindai, minta kurir tanda tangan, lalu foto lembarnya.</p>
        <div className="flex flex-wrap gap-2">
          <AnchorButton variant="outline" href={`/api/app/pickup/${batchId}/surat-jalan.pdf`} target="_blank" rel="noopener"><FileTextIcon aria-hidden /> Cetak untuk Ditandatangani</AnchorButton>
          <label className="inline-flex h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-4 text-base md:h-9 md:text-sm font-medium focus-within:ring-2 focus-within:ring-ring">
            <CameraIcon aria-hidden className="size-4 shrink-0" /> <span className="truncate">{uploading ? "Mengunggah foto…" : photo ? `Foto: ${photo.name}` : "Foto Surat Jalan"}</span>
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading || !!pending} onChange={pick} />
          </label>
          {photo ? <Button variant="ghost" disabled={uploading || !!pending} onClick={() => setPhoto(null)}>Hapus foto</Button> : null}
        </div>
        {fields.photo ? <FieldError>{fields.photo}</FieldError> : null}
      </div>
      {askAgain ? <FormAlert tone="warn">Isi Surat Jalan berubah. Minta tanda tangan atau foto ulang.</FormAlert> : null}
      {msg ? <FormAlert>{msg}</FormAlert> : null}
      {hasAgent(courier) ? <p className="text-base md:text-sm text-muted-foreground">Diantar sendiri? Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="lg" disabled={!!pending || uploading || busy || asking} onClick={() => submit("handed_over")}>{pending === "handed_over" ? "Menyimpan…" : "Serahkan ke Kurir"}</Button>
        {asking || !hasAgent(courier) ? null : <Button ref={agent} variant="outline" disabled={!!pending || uploading || busy} onClick={() => setAsking(true)}>Diantar Sendiri ke Agen</Button>}
      </div>
      {asking ? (
        <div role="group" aria-label="Diantar sendiri ke agen" className="flex flex-col gap-2 border-t pt-3">
          <p className="text-base font-medium md:text-sm">{slugs.length} paket dicatat sudah diantar ke agen?</p>
          <div className="flex flex-wrap gap-2">
            <Button autoFocus variant="outline" disabled={!!pending} onClick={() => { setAsking(false); requestAnimationFrame(() => agent.current?.focus()) }}>Batal</Button>
            <Button disabled={!!pending || busy} onClick={() => submit("dropped_at_branch")}>{pending ? "Menyimpan…" : "Ya, Sudah Diantar"}</Button>
          </div>
        </div>
      ) : null}
    </div>
    </SectionCard>
  )
}
