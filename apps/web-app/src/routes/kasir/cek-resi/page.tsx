import { courierLabel, eventLabel, statusLabel } from "../../../lib/status"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useRouterState } from "@tanstack/react-router"
import { mapMengantarCategory, parseJakartaMinute } from "@gx/domain/status"
import { CheckIcon, CopyIcon, ExternalLinkIcon, ScanLineIcon, SearchIcon, SearchXIcon } from "lucide-react"
import { EventIcon, TIMELINE_ROW } from "../../../components/admin/event-icon"
import { LinkButton } from "../../../components/admin/link-button"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { useIsMobile } from "../../../hooks/use-mobile"
import { api, ApiError } from "../../../lib/api"
import { EmptyState, LoadingState, PageTitle } from "../../../shell/states"
import { Panel, SectionCard, StatusBadge } from "../../../components/admin/page"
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
const when = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms)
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
  const [pending, setPending] = useState(false)
  const [loadedInitialQ, setLoadedInitialQ] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const gen = useRef(0)
  const phone = useIsMobile()

  if (prevInitialQ !== initialQ) {
    setPrevInitialQ(initialQ)
    setQ(initialQ)
  }

  const runSearch = useCallback(async (term: string, fromUrl = false) => {
    const clean = term.trim()
    if (clean.length < 4) return
    const mine = ++gen.current
    setPending(true)
    setMsg(null)
    setRes(null)
    try {
      const r = await api<Result>(`/track?q=${encodeURIComponent(clean)}`)
      if (mine !== gen.current) return
      setRes(r)
      if (fromUrl) setLoadedInitialQ(clean)
    } catch (err) {
      if (mine !== gen.current) return
      setRes(null)
      setMsg(err instanceof ApiError ? err.body.message : "Pencarian gagal. Coba lagi.")
      if (fromUrl) setLoadedInitialQ(clean)
    } finally {
      if (mine === gen.current) setPending(false)
    }
  }, [])

  useEffect(() => {
    if (initialQ.length < 4) return
    const mine = ++gen.current
    api<Result>(`/track?q=${encodeURIComponent(initialQ)}`)
      .then((r) => {
        if (mine !== gen.current) return
        setMsg(null)
        setRes(r)
        setLoadedInitialQ(initialQ)
      })
      .catch((err) => {
        if (mine !== gen.current) return
        setRes(null)
        setMsg(err instanceof ApiError ? err.body.message : "Pencarian gagal. Coba lagi.")
        setLoadedInitialQ(initialQ)
      })
    const g = gen
    return () => { g.current++ }
  }, [initialQ])

  const busy = pending || (initialQ.length >= 4 && loadedInitialQ !== initialQ)

  function copyAwb(awb: string) {
    navigator.clipboard?.writeText(awb)?.then(
      () => {
        setCopied(awb)
        setTimeout(() => setCopied((c) => (c === awb ? null : c)), 2000)
      },
      () => undefined,
    )
  }

  async function search(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    await runSearch(q)
  }
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Cek Resi" description="Lacak kiriman gerai ini lewat nomor INV, resi, atau HP penerima." />
      <Panel as="form" onSubmit={search} className="flex flex-col gap-2 sm:flex-row sm:items-end" role="search">
        <Field className="min-w-0 flex-1" data-invalid={msg ? true : undefined}>
          <FieldLabel htmlFor="cari-resi">Nomor INV, resi, atau HP penerima</FieldLabel>
          {/* A barcode scanner types straight away; on phones the keyboard would cover the page. */}
          <Input
            id="cari-resi"
            type="search"
            autoFocus={!phone && !initialQ}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="INV 8K4M2P7 / JP1234567890 / 0857…"
            aria-invalid={msg ? true : undefined}
          />
          {msg ? (
            <FieldError>{msg}</FieldError>
          ) : (
            <FieldDescription>Minimal 4 karakter. Scanner barcode bisa langsung memindai.</FieldDescription>
          )}
        </Field>
        <Button type="submit" size="lg" className="sm:self-center md:self-auto" disabled={busy || q.trim().length < 4}>
          <SearchIcon aria-hidden /> {busy ? "Mencari…" : "Cari"}
        </Button>
      </Panel>
      <div className="mt-5" aria-live="polite">
        {busy ? (
          <SectionCard id="melacak" title="Melacak kiriman">
            <LoadingState label="Sedang melacak kiriman" rows={2} />
          </SectionCard>
        ) : null}
        {!busy && !res && !msg ? (
          <Panel className="p-0 md:p-0">
            <EmptyState
              icon={ScanLineIcon}
              title="Siap melacak paket"
              body="Ketik atau pindai nomor INV, resi kurir, atau nomor HP penerima untuk melihat riwayat perjalanan."
            />
          </Panel>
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
                    setRes(null)
                    setMsg(null)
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
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center gap-3 rounded-lg border border-slate-200 bg-white pr-3 pl-1.5 text-base font-medium transition-colors outline-none hover:border-slate-300 hover:bg-slate-50 focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm">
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
            {res.items.map((it, i) => {
              const effective = it.dispatchState === "issued" ? it.status : it.dispatchState
              return (
                <li key={it.slug}>
                  <SectionCard
                    id={`hasil-${it.slug}`}
                    title={
                      <span className="flex flex-wrap items-center gap-2">
                        <span>
                          {res.items.length > 1 ? `Koli ${i + 1} · ` : ""}
                          <Link to="/kiriman/$slug" params={{ slug: it.slug }} className="text-primary underline-offset-4 hover:underline tabular-nums">
                            INV {it.slug.toUpperCase()}
                          </Link>
                        </span>
                        <StatusBadge tone={shipmentColour(it.dispatchState, it.status)}>{statusLabel(effective)}</StatusBadge>
                      </span>
                    }
                    description={`${it.recipient ?? "—"}${it.area ? ` · ${it.area}` : ""} · dibuat ${when(it.createdAt)}`}
                    action={
                      <LinkButton variant="outline" size="sm" to="/kiriman/$slug" params={{ slug: it.slug } as never}>
                        Detail
                      </LinkButton>
                    }
                    inlineAction
                  >
                    <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-lg bg-slate-50 px-3 py-2.5 text-sm">
                      <CourierLogo code={it.courier} name={courierLabel(it.courier)} decorative />
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-medium text-slate-900">{courierLabel(it.courier)}</span>
                        <span className="font-mono break-all text-muted-foreground tabular-nums">{it.awb ?? "Belum ada resi"}</span>
                      </div>
                      {it.awb ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => copyAwb(it.awb!)}>
                          {copied === it.awb ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin</>}
                        </Button>
                      ) : null}
                    </div>
                    <ol className="flex flex-col">
                      {(it.history ?? []).slice().reverse().map(historyLine).map((h, j) => (
                        <li key={`h${j}`} className={TIMELINE_ROW}><EventIcon category={h.raw} status={h.mapped} latest={j === 0} /><span className="min-w-0 pt-0.5 text-base md:text-sm"><span className="font-medium text-slate-900">{h.label}</span>{h.detail ? <span className="text-muted-foreground"> — {h.detail}</span> : null}<span className="block text-xs tabular-nums text-muted-foreground">{h.date}</span></span></li>
                      ))}
                      {!it.history?.length && it.events.length === 0 ? <li className="text-base md:text-sm text-muted-foreground">Belum ada riwayat perjalanan. Status akan terisi setelah kurir memindai paket.</li> : null}
                      {!it.history?.length ? it.events.map((e, j) => <li key={`e${j}`} className={TIMELINE_ROW}><EventIcon category={e.raw_category} status={e.mapped_status} latest={j === 0} /><span className="min-w-0 pt-0.5 text-base md:text-sm"><span className="font-medium text-slate-900">{eventLabel(e.raw_category, e.mapped_status) ?? e.status_text ?? statusLabel(e.mapped_status)}</span><span className="block text-xs tabular-nums text-muted-foreground">{when(e.event_at)}</span></span></li>) : null}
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
