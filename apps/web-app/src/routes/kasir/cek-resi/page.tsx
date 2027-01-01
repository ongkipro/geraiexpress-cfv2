import { courierLabel, eventLabel, statusLabel } from "../../../lib/status"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { mapMengantarCategory, parseJakartaMinute } from "@gx/domain/status"
import { ArrowUpRightIcon, CheckIcon, CopyIcon, ExternalLinkIcon, LoaderCircleIcon, PackageIcon, SearchIcon, SearchXIcon } from "lucide-react"
import { EventIcon, TIMELINE_ROW } from "../../../components/admin/event-icon"
import { LinkButton } from "../../../components/admin/link-button"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { useIsMobile } from "../../../hooks/use-mobile"
import { api, ApiError } from "../../../lib/api"
import { EmptyState, LoadingState, PageTitle } from "../../../shell/states"
import { Panel, SectionCard, StatusBadge, type Tone } from "../../../components/admin/page"
import { CourierLogo, type CourierKey } from "../../../components/admin/courier-logo"
import { shipmentColour } from "../../../lib/status"

// `/kasir/cek-resi` (spec 03 §1.4, DEC-229): one search (INV / AWB / HP penerima) → timeline per koli. An AWB not
// created by this gerai gets the courier's public tracking page instead (Mengantar only returns the seller's orders).
interface Item { slug: string; awb: string | null; courier: string; service: string; status: string; dispatchState: string; recipient: string | null; area: string | null; createdAt: number; history: Array<{ date: string; status: string | null; category: string | null }> | null; events: Array<{ source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number }> }
type Result = { kind: "found"; items: Item[] } | { kind: "foreign"; awb: string } | { kind: "none" }
// The nine active Mengantar couriers' own public tracking pages (DEC-247), checked on the couriers' official sites on
// 2026-11-18. None is prefilled with the AWB: JNE and J&T gate the lookup behind a captcha and no other site documents
// a query parameter, so the operator pastes the resi there. SiCepat's tracking box is on its home page (its old
// `/checkAwb` redirects there); `sap-express.id` redirects to `sapx.id`.
const COURIER_TRACK: Array<{ key: CourierKey; name: string; url: string }> = [
  { key: "jne", name: "JNE", url: "https://www.jne.co.id/tracking-package" },
  { key: "jt", name: "J&T Express", url: "https://jet.co.id/track" },
  { key: "sicepat", name: "SiCepat", url: "https://www.sicepat.com/" },
  { key: "sap", name: "SAP Express", url: "https://www.sapx.id/id/cek-awb" },
  { key: "lion", name: "Lion Parcel", url: "https://lionparcel.com/track/stt" },
  { key: "anteraja", name: "Anteraja", url: "https://anteraja.id/id/tracking" },
  { key: "idexpress", name: "iDexpress", url: "https://idexpress.com/lacak-paket" },
  { key: "pos", name: "Pos Indonesia", url: "https://www.posindonesia.co.id/id/tracking" },
  { key: "spx", name: "SPX Express", url: "https://spx.co.id/track" },
]
const when = (ms: number) => `${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms)} WIB`
/**
 * Courier history row: the page's date format, the event's own Indonesian name (never the shipment's summary status)
 * and the courier's detail text beside it. An unknown category shows the courier's text alone.
 */
function historyLine(h: { date: string; status: string | null; category: string | null }) {
  const raw = h.category ?? h.status
  const label = eventLabel(raw, mapMengantarCategory(raw))
  const detail = h.status && h.status.trim().toUpperCase() !== (h.category ?? "").trim().toUpperCase() ? h.status : null
  const at = parseJakartaMinute(h.date)
  return { date: at === null ? h.date : when(at), label: label ?? h.status ?? h.category ?? "Status lain", detail: label ? detail : null, raw, mapped: mapMengantarCategory(raw) }
}

export function CekResiPage() {
  const qs = useRouterState({ select: (s) => { const v = (s.location.search as { q?: unknown }).q; return typeof v === "string" ? v : "" } })
  const initialQ = qs.trim()
  const [prevInitialQ, setPrevInitialQ] = useState(initialQ)
  const [q, setQ] = useState(initialQ)
  const [res, setRes] = useState<Result | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [loadedQ, setLoadedQ] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const navigate = useNavigate()
  const [copied, setCopied] = useState<string | null>(null)
  const gen = useRef(0)
  const phone = useIsMobile()

  // The address owns the search: reload and Back bring the result back, the menu row opens an empty form.
  if (prevInitialQ !== initialQ) {
    setPrevInitialQ(initialQ)
    setQ(initialQ)
    setRes(null)
    setLive(false)
    setMsg(null)
    setLoadedQ(null)
  }

  // Our own record first, it is there at once; then the newest status of that one parcel from Mengantar.
  const load = useCallback((term: string) => {
    const mine = ++gen.current
    const ask = (quick: string) => api<Result>(`/track?q=${encodeURIComponent(term)}${quick}`)
    ask("&cepat=1")
      .then((r) => {
        if (mine !== gen.current) return
        setMsg(null)
        setRes(r)
        setLoadedQ(term)
        const one = r.kind === "found" && r.items.length === 1 && !!r.items[0]!.awb
        setLive(one)
        if (!one) return
        ask("")
          .then((fresh) => { if (mine === gen.current && fresh.kind === "found") setRes(fresh) })
          .catch(() => undefined)
          .finally(() => { if (mine === gen.current) setLive(false) })
      })
      .catch((err) => {
        if (mine !== gen.current) return
        setRes(null)
        setLive(false)
        setMsg(err instanceof ApiError ? err.body.message : "Pencarian gagal. Coba lagi.")
        setLoadedQ(term)
      })
  }, [])

  useEffect(() => {
    if (initialQ.length >= 4) load(initialQ)
    const g = gen
    return () => { g.current++ }
  }, [initialQ, load])

  const busy = initialQ.length >= 4 && loadedQ !== initialQ

  function copyAwb(awb: string) {
    navigator.clipboard?.writeText(awb)?.then(
      () => {
        setCopied(awb)
        setTimeout(() => setCopied((c) => (c === awb ? null : c)), 2000)
      },
      () => undefined,
    )
  }

  function search(e: FormEvent) {
    e.preventDefault()
    const term = q.trim()
    if (busy || term.length < 4) return
    if (term !== initialQ) return void navigate({ to: "/kasir/cek-resi", search: { q: term } as never })
    setRes(null)
    setLive(false)
    setMsg(null)
    setLoadedQ(null)
    load(term)
  }
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Cek Resi" />
      <Panel as="form" onSubmit={search} role="search">
        <Field data-invalid={msg ? true : undefined}>
          <FieldLabel htmlFor="cari-resi">Nomor INV, resi, atau HP penerima</FieldLabel>
          {/* A barcode scanner types straight away; on phones the keyboard would cover the page. */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="cari-resi"
              type="search"
              autoFocus={!phone && !initialQ}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="INV 8K4M2P7 / JP1234567890 / 0857…"
              aria-invalid={msg ? true : undefined}
              className="min-w-0 sm:flex-1"
            />
            <Button type="submit" disabled={busy || q.trim().length < 4}>
              <SearchIcon aria-hidden /> {busy ? "Mencari…" : "Cari"}
            </Button>
          </div>
          {msg ? (
            <FieldError>{msg}</FieldError>
          ) : (
            <FieldDescription>Minimal 4 karakter.</FieldDescription>
          )}
        </Field>
      </Panel>
      <div className="mt-5" aria-live="polite">
        {busy ? (
          <SectionCard id="melacak" title="Melacak kiriman">
            <LoadingState label="Sedang melacak kiriman" rows={2} />
          </SectionCard>
        ) : null}
        {!busy && res?.kind === "none" ? (
          <Panel className="p-0 md:p-0">
            <EmptyState
              icon={SearchXIcon}
              title="Tidak ada kiriman yang cocok"
              body="Periksa kembali nomor INV, resi, atau HP penerima, lalu coba lagi."
              action={
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setQ("")
                    void navigate({ to: "/kasir/cek-resi", search: {} as never })
                    document.getElementById("cari-resi")?.focus()
                  }}
                >
                  Cari Ulang
                </Button>
              }
            />
          </Panel>
        ) : null}
        {!busy && res?.kind === "foreign" ? (
          <SectionCard
            id="resi-eksternal"
            icon={ExternalLinkIcon}
            title="Resi ini bukan kiriman gerai Anda"
            description={
              <>
                Salin resi <span className="font-mono font-medium break-all text-foreground">{res.awb}</span> lalu tempel di situs ekspedisinya.
              </>
            }
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => copyAwb(res.awb)}>
                {copied === res.awb ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Resi</>}
              </Button>
            }
          >
            <ul className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 lg:grid-cols-3">
              {COURIER_TRACK.map((c) => (
                <li key={c.key}>
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center gap-3 rounded-lg border border-slate-200 bg-white pr-3 pl-1.5 text-base font-medium transition-colors outline-none hover:border-primary/40 hover:bg-brand-tint/60 focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm">
                    <CourierLogo code={c.key} name={c.name} decorative className="border-0" />
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <ExternalLinkIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </a>
                </li>
              ))}
            </ul>
          </SectionCard>
        ) : null}
        {!busy && res?.kind === "found" ? (
          <ol className="flex flex-col gap-4">
            {res.items.map((it) => {
              const effective = it.dispatchState === "issued" ? it.status : it.dispatchState
              const rawTone = shipmentColour(it.dispatchState, it.status)
              const cardTone: Tone = rawTone === "muted" ? "primary" : rawTone
              const serviceNote = it.service && it.service.toLowerCase() !== it.courier.toLowerCase() ? it.service : null
              return (
                <li key={it.slug}>
                  <SectionCard
                    id={`hasil-${it.slug}`}
                    icon={PackageIcon}
                    tone={cardTone}
                    title={
                        <Link to="/kiriman/$slug" params={{ slug: it.slug }} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline tabular-nums md:min-h-0">
                          INV {it.slug.toUpperCase()}
                        </Link>
                    }
                    description={
                      <span className="flex flex-col items-start gap-1.5">
                        <StatusBadge tone={rawTone} className="bg-white">{statusLabel(effective)}</StatusBadge>
                        <span>{`${it.recipient ?? "—"}${it.area ? ` · ${it.area}` : ""} · dibuat ${when(it.createdAt)}`}</span>
                      </span>
                    }
                    action={
                      <LinkButton variant="outline" size="sm" to="/kiriman/$slug" params={{ slug: it.slug } as never}>
                        Detail <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
                      </LinkButton>
                    }
                    inlineAction
                  >
                    <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
                      <CourierLogo code={it.courier} name={courierLabel(it.courier)} decorative />
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-slate-900">
                          {courierLabel(it.courier)}{serviceNote ? ` · ${serviceNote}` : ""}
                        </span>
                        <span className={it.awb ? "font-mono text-sm font-medium break-all text-slate-900 tabular-nums" : "text-sm text-muted-foreground"}>
                          {it.awb ?? "Belum ada resi"}
                        </span>
                      </div>
                      {it.awb ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => copyAwb(it.awb!)}>
                          {copied === it.awb ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin</>}
                        </Button>
                      ) : null}
                    </div>
                    <div className="mb-3 flex min-h-6 items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Riwayat</h3>
                      <span aria-live="polite" className={`inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-opacity ${live ? "opacity-100" : "pointer-events-none opacity-0"}`}>
                        <LoaderCircleIcon aria-hidden className={live ? "size-3.5 shrink-0 animate-spin motion-reduce:animate-none" : "size-3.5 shrink-0"} />
                        <span className="truncate">{live ? "Memeriksa status terbaru…" : ""}</span>
                      </span>
                    </div>
                    <ol className="flex flex-col">
                      {(it.history ?? []).slice().reverse().map(historyLine).map((h, j) => (
                        <li key={`h${j}`} className={TIMELINE_ROW}>
                          <EventIcon category={h.raw} status={h.mapped} latest={j === 0} />
                          <span className="min-w-0 pt-0.5 text-base md:text-sm">
                            <span className={j === 0 ? "font-semibold text-slate-950" : "font-medium text-slate-700"}>{h.label}</span>
                            {h.detail ? <span className="mt-0.5 block text-sm text-slate-600 md:text-xs">{h.detail}</span> : null}
                            <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{h.date}</span>
                          </span>
                        </li>
                      ))}
                      {!it.history?.length && it.events.length === 0 ? (
                        <li className={TIMELINE_ROW}>
                          <EventIcon status={effective} latest />
                          <span className="min-w-0 pt-1 text-base text-muted-foreground md:text-sm">Belum ada riwayat perjalanan. Status akan terisi setelah kurir memindai paket.</span>
                        </li>
                      ) : null}
                      {!it.history?.length ? it.events.map((e, j) => (
                        <li key={`e${j}`} className={TIMELINE_ROW}>
                          <EventIcon category={e.raw_category} status={e.mapped_status} latest={j === 0} />
                          <span className="min-w-0 pt-0.5 text-base md:text-sm">
                            <span className={j === 0 ? "font-semibold text-slate-950" : "font-medium text-slate-700"}>{eventLabel(e.raw_category, e.mapped_status) ?? e.status_text ?? statusLabel(e.mapped_status)}</span>
                            <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{when(e.event_at)}</span>
                          </span>
                        </li>
                      )) : null}
                    </ol>
                  </SectionCard>
                </li>
              )
            })}
          </ol>
        ) : null}
      </div>
    </div>
  )
}
