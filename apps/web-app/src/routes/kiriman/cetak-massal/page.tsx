import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { paramsOf, periodFromParams, resolvePreset, type Period } from "@gx/domain/period"
import { CheckCircle2Icon, PrinterIcon, SearchXIcon } from "lucide-react"
import { CourierFilter } from "../../../components/admin/courier-filter"
import { CourierLogo } from "../../../components/admin/courier-logo"
import { LinkButton } from "../../../components/admin/link-button"
import { PeriodFilter } from "../../../components/period-filter/period-filter"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { api, ApiError } from "../../../lib/api"
import { courierLabel } from "../../../lib/status"
import { rawParam } from "../../../lib/utils"
import { FORMAT_LABEL, fetchPrint, printPdf, PrintError, savedPdfFormat, type Format } from "../../../print/print"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { SkippedLabels } from "../massal/batch-actions"
import { QuickPeek } from "../quick-peek"
import { CheckboxField, SectionCard, StickyActionBar, TabStrip } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../../components/admin/pagination"
import { FormAlert } from "../../../components/auth/auth-card"

// `Cetak Resi Massal` (visual 07, DEC-225/229): filter by print status, courier and period, select up to 50 with a live
// counter, one merged exact-size PDF; reprints require a reason. `?pilih=<slug>,…` (the Kiriman bulk bar, DEC-276) opens
// on `Semua` with those INVs ticked, fetched by name; a slug without a resi or of another gerai is ignored. Filters, page
// and selection are mirrored to the URL, so Back from a detail finds the same list and the same ticks.
interface Row { slug: string; awb: string; courier: string; recipient: string; print_count: number; issued_at: number }
const MAX = 50
// `/print/list` returns at most this many rows per filter (printableList).
const LIST_MAX = 200
const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)

type Status = "belum" | "sudah" | "semua"

export function CetakMassalPage() {
  const search = useSearch({ strict: false }) as Record<string, unknown> & { periode?: string; dari?: string; sampai?: string }
  const navigate = useNavigate()
  const [mountedAt] = useState(() => Date.now())
  // The preselection applies to the next list only; later loads (after printing) clear as before.
  const [wanted, setWanted] = useState(() => (search.pilih === undefined || search.pilih === null ? [] : (rawParam("pilih") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean)))
  const pre = useRef(wanted.length > 0)
  const [status, setStatus] = useState<Status>(search.status === "belum" || search.status === "sudah" || search.status === "semua" ? search.status : wanted.length ? "semua" : "belum")
  const [courier, setCourier] = useState(typeof search.kurir === "string" ? search.kurir : "")
  const [period, setPeriod] = useState<Period | null>(() => (search.periode || (search.dari && search.sampai) ? periodFromParams(search, mountedAt) : null))
  const [page, setPage] = useState(() => Math.max(1, Math.trunc(Number(search.page)) || 1))
  const [data, setData] = useState<{ items: Row[]; total: number } | null>(null)
  const rows = data?.items ?? null
  const [errState, setErrState] = useState<{ qs: string; msg: string } | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  // The gerai's saved format until the operator picks one here; `Cetak` waits until one of the two is known.
  const [saved, setSaved] = useState<Format | null>(null)
  const [picked, setPicked] = useState<Format | null>(null)
  const format = picked ?? saved ?? "label_10x15_with_stub"
  useEffect(() => {
    void savedPdfFormat().then(setSaved)
  }, [])
  const [loadedQs, setLoadedQs] = useState<string | null>(null)
  const [reason, setReason] = useState("")
  const [skipped, setSkipped] = useState<Array<{ message: string; slugs: string[] }>>([])
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const qs = new URLSearchParams({ status, ...(courier ? { courier } : {}), ...(period ? paramsOf(period) : {}) }).toString()
  // Only the latest request may paint: the first (Belum Cetak) list must not overwrite Sudah Cetak when it resolves late.
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<{ items: Row[]; total: number }>(`/print/list?${qs}${pre.current ? `&pilih=${encodeURIComponent(wanted.slice(0, MAX).join(","))}` : ""}`)
      .then((d) => {
        if (mine !== gen.current) return
        setErrState(null)
        setData(d)
        if (pre.current) {
          pre.current = false
          const listed = new Set(d.items.map((r) => r.slug))
          setSel(new Set(wanted.filter((x) => listed.has(x)).slice(0, MAX)))
        } else setSel(new Set())
        setLoadedQs(qs)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ qs, msg: e instanceof ApiError ? e.body.message : "Daftar tidak dapat dimuat." })
        setLoadedQs(qs)
      })
  }, [qs, wanted])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  const error = errState?.qs === qs ? errState.msg : null
  const loading = loadedQs !== qs && !error
  // Mirror to the URL (replace) once the first list is painted; before that `?pilih` is still the request.
  const pilih = [...sel].join(",")
  const ready = data !== null
  useEffect(() => {
    // Not while the next page is loading: this effect must not pull the operator back here.
    if (!ready || window.location.pathname.replace(/\/$/, "") !== "/kiriman/cetak-massal") return
    const next = { ...(pilih ? { pilih } : {}), ...(status !== (pilih ? "semua" : "belum") ? { status } : {}), ...(courier ? { kurir: courier } : {}), ...(period ? paramsOf(period) : {}), ...(page > 1 ? { page } : {}) }
    void navigate({ to: "/kiriman/cetak-massal", search: next as never, replace: true, resetScroll: false })
  }, [ready, pilih, status, courier, period, page, navigate])
  const refilter = (f: () => void) => {
    f()
    setPage(1)
  }
  const toggle = (slug: string) => setSel((s) => {
    const n = new Set(s)
    if (n.has(slug)) n.delete(slug)
    else if (n.size < MAX) n.add(slug)
    return n
  })
  const selectableCount = Math.min(rows?.length ?? 0, MAX)
  const allSelected = selectableCount > 0 && sel.size === selectableCount
  function toggleAll() {
    if (!rows?.length) return
    setSel(allSelected ? new Set() : new Set(rows.slice(0, MAX).map((r) => r.slug)))
  }
  const anyReprint = rows?.some((r) => sel.has(r.slug) && r.print_count > 0) ?? false
  async function go() {
    if (pending) return
    setPending(true)
    setMsg(null)
    setSkipped([])
    try {
      const { blob, refused, reasons } = await fetchPrint({ slugs: [...sel], format, reason: anyReprint ? reason : undefined })
      printPdf(blob)
      setReason("")
      setSkipped(reasons)
      setMsg({ tone: "safe", text: `${sel.size - refused} label disiapkan${refused ? `, ${refused} dilewati` : ""}.` })
      load()
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof PrintError ? e.message : "Gagal mencetak." })
      if (e instanceof PrintError && e.code === "REPRINT_REASON_REQUIRED") {
        // Counted without this page knowing (the answer of an earlier press got lost): the same ticks again, now with
        // their print count, so the reason can be typed.
        pre.current = true
        setWanted([...sel])
        refilter(() => setStatus("semua"))
      }
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Cetak Resi Massal" description="Maksimal 50 kiriman dalam satu PDF." />
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <TabStrip
            ariaLabel="Status cetak"
            activeId={status}
            items={[
              { id: "belum", label: "Belum Cetak", onClick: () => refilter(() => setStatus("belum")) },
              { id: "sudah", label: "Sudah Cetak", onClick: () => refilter(() => setStatus("sudah")) },
              { id: "semua", label: "Semua", onClick: () => refilter(() => setStatus("semua")) },
            ]}
          />
          <ToggleGroup value={[format]} onValueChange={(v) => v[0] && setPicked(v[0] as Format)} variant="outline" aria-label="Format label" className="flex-wrap">
            {(["label_10x15_with_stub", "label_10x10", "label_10x15"] as Format[]).map((f) => <ToggleGroupItem key={f} value={f} className="text-xs sm:text-sm">{FORMAT_LABEL[f]}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CourierFilter value={courier} onChange={(c) => refilter(() => setCourier(c))} />
          <PeriodFilter value={period ?? resolvePreset("30d", mountedAt)} onChange={(p) => refilter(() => setPeriod(p))} allTime={{ active: period === null, onPick: () => refilter(() => setPeriod(null)) }} />
          {(courier || period) ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => refilter(() => { setCourier(""); setPeriod(null) })}>
              Hapus Filter
            </Button>
          ) : null}
        </div>
      </div>
      <SectionCard
        id="cetak-massal-daftar"
        icon={PrinterIcon}
        title="Daftar resi"
        inlineAction
        action={
          rows && rows.length > 0 ? (
            <Button type="button" variant="outline" size="sm" onClick={toggleAll}>
              {allSelected ? "Batal Pilih" : `Pilih Semua (${selectableCount})`}
            </Button>
          ) : null
        }
        flush
      >
        {error ? <div className="p-4 md:p-5"><ErrorState message={error} onRetry={load} /></div> : !rows || loading ? <div className="p-4 md:p-5"><LoadingState label="Memuat kiriman" /></div> : rows.length === 0 ? (
          courier || period ? (
            <EmptyState
              icon={SearchXIcon}
              title="Tidak ada yang cocok"
              body="Tidak ada resi dengan kurir, periode, dan status cetak ini."
              action={<Button type="button" variant="outline" onClick={() => refilter(() => { setCourier(""); setPeriod(null) })}>Hapus Filter</Button>}
            />
          ) : status === "belum" ? (
            <EmptyState
              icon={CheckCircle2Icon}
              tone="safe"
              title="Semua resi sudah dicetak"
              body="Tidak ada resi baru yang menunggu dicetak."
              action={<LinkButton variant="outline" to="/kiriman">Buka Daftar Kiriman</LinkButton>}
            />
          ) : (
            <EmptyState
              icon={PrinterIcon}
              title={status === "sudah" ? "Belum ada resi yang dicetak" : "Belum ada resi yang terbit"}
              body="Kiriman dengan resi terbit akan tampil di sini."
              action={<LinkButton to="/kasir">Buat Kiriman</LinkButton>}
            />
          )
        ) : (() => {
          const paged = paginate(rows, page, DEFAULT_PAGE_SIZE)
          return (
            <>
              {data!.total > LIST_MAX ? <p role="status" className="border-b px-4 py-3 text-base text-warn md:px-5 md:text-sm">Menampilkan {LIST_MAX} resi terbaru dari {data!.total.toLocaleString("id-ID")}. Pilih kurir atau periode untuk melihat yang lain.</p> : null}
              <ul className="divide-y divide-slate-100" aria-label="Kiriman siap cetak">
                {paged.items.map((r) => (
                  <li key={r.slug} className="flex items-center justify-between gap-2 pr-3 md:pr-5">
                    <CheckboxField className="min-w-0 flex-1 px-4 py-2.5 md:px-5" checked={sel.has(r.slug)} onCheckedChange={() => toggle(r.slug)} disabled={!sel.has(r.slug) && sel.size >= MAX}>
                      <span className="flex min-w-0 flex-1 items-center gap-2.5">
                        <CourierLogo code={r.courier} name={courierLabel(r.courier)} decorative className="hidden shrink-0 sm:inline-flex" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 tabular-nums">
                            <span className="font-medium whitespace-nowrap">INV {r.slug.toUpperCase()}</span>
                            <span className="text-xs whitespace-nowrap text-muted-foreground">{when(r.issued_at)}</span>
                          </span>
                          <span className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground sm:text-sm">
                            <span>{courierLabel(r.courier)}</span>
                            <span aria-hidden>·</span>
                            <span className="font-mono break-all tabular-nums">{r.awb}</span>
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums sm:text-sm">{r.recipient}{r.print_count ? ` · dicetak ${r.print_count}×` : ""}</span>
                        </span>
                      </span>
                    </CheckboxField>
                    <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex shrink-0 items-center text-xs font-medium text-primary underline-offset-4 hover:underline max-md:min-h-11 max-md:px-2 max-md:text-sm">
                      Detail
                    </Link>
                    <QuickPeek slug={r.slug} />
                  </li>
                ))}
              </ul>
              <div className="border-t border-slate-100 px-4 py-3 md:px-5">
                <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="kiriman" />
              </div>
            </>
          )
        })()}
      </SectionCard>
      {anyReprint ? (
        <Field className="mt-4">
          <FieldLabel htmlFor="alasan-massal">Alasan cetak ulang (dicatat)</FieldLabel>
          <Input id="alasan-massal" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Contoh: label sobek" />
          <FieldDescription>Minimal 3 karakter untuk mengaktifkan cetak ulang.</FieldDescription>
        </Field>
      ) : null}
      {msg ? <FormAlert tone={msg.tone} className="mt-4">{msg.text}</FormAlert> : null}
      <SkippedLabels items={skipped} />
      <StickyActionBar mode="responsive" className="justify-between gap-3 px-4 md:static md:mt-4 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
        <span className="text-base md:text-sm tabular-nums">{sel.size} / {MAX} dipilih</span>
        <Button size="lg" onClick={go} disabled={pending || (picked ?? saved) === null || sel.size === 0 || (anyReprint && reason.trim().length < 3)}>{pending ? "Menyiapkan…" : `Cetak (${sel.size})`}</Button>
      </StickyActionBar>
    </div>
  )
}
