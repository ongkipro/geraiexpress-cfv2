import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import { ArrowUpRightIcon } from "lucide-react"
import { CourierLogo } from "../../components/admin/courier-logo"
import { KeyValueList, KeyValueRow } from "../../components/admin/page"
import { EventIcon, TIMELINE_ROW } from "../../components/admin/event-icon"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../../components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../components/ui/tabs"
import { ErrorState, LoadingState } from "../../shell/states"
import { api, ApiError } from "../../lib/api"
import { billedGram } from "../../lib/billed-weight"
import type { FROM_LIST } from "../../lib/use-back-to-list"
import { courierLabel, eventLabel, STATUS_LABEL } from "../../lib/status"
import { rp } from "../kasir/quote-panel"
import { ListStatus, Payment } from "./index/page"

// DEC-276 side panel (visual 11 §4, TASK-752): a look at one INV without leaving the list, ≥ 1024 px only. It reads the
// same `GET /shipments/:slug` as Detail Kiriman (already role-projected by the server) and shows only fields that read
// returns. It carries no payment, cancel, re-issue or print action: those stay on the full page.
interface PeekEvent { source: string; raw_category: string | null; mapped_status: string | null; status_text: string | null; event_at: number }
interface PeekDetail {
  shipment: {
    slug: string
    status: string
    dispatch_state: string
    courier_code: string
    awb_number: string | null
    cod_fee_mode: string
    counter_payment_status: string
    counter_payment_method?: string | null
    counter_due_idr: number
    publish_shipping_idr: number
    packing_addon_idr: number
    counter_service_fee_idr?: number | null
    promo_discount_idr?: number | null
    cod_collection_total_idr: number
    created_at?: number
  }
  quote: { service_code: string; billable_weight_gram: number; provider_weight_kg_text?: string } | null
  recipient: { name?: string; phone?: string; street_address?: string; subdistrict_name?: string | null; postal_code?: string | null } | null
  events: PeekEvent[]
}

const EVENT_SOURCE: Record<string, string> = { webhook: "Webhook Mengantar", poll: "Sinkron Mengantar", local: "Loket Gerai" }
const fmtWib = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)

/** `linkState`: router state for `Buka halaman penuh` (the Kiriman list passes `FROM_LIST`, so its back link returns there). */
export function KirimanPeek({ slug, onClose, returnFocus, linkState }: { slug: string | null; onClose: () => void; returnFocus: () => HTMLElement | null; linkState?: typeof FROM_LIST }) {
  // The last slug stays rendered while the panel slides out after `?lihat` is gone.
  const [shown, setShown] = useState(slug)
  if (slug && slug !== shown) setShown(slug)
  const [d, setD] = useState<PeekDetail | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const [err, setErr] = useState<{ slug: string; msg: string } | null>(null)
  const [tab, setTab] = useState<"ringkasan" | "riwayat">("ringkasan")
  const [tabFor, setTabFor] = useState(slug)
  if (slug && slug !== tabFor) {
    setTabFor(slug)
    setTab("ringkasan")
  }
  const gen = useRef(0)
  const load = useCallback(() => {
    if (!slug) return
    const mine = ++gen.current
    api<PeekDetail>(`/shipments/${slug}`)
      .then((x) => {
        if (mine !== gen.current) return
        setErr(null)
        setD(x)
        setLoaded(slug)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErr({ slug, msg: e instanceof ApiError ? e.body.message : "Kiriman tidak dapat dimuat." })
        setLoaded(slug)
      })
  }, [slug])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  const error = err?.slug === shown ? err.msg : null
  const ready = d && loaded === shown && d.shipment.slug === shown ? d : null
  const s = ready?.shipment
  return (
    <Sheet open={slug !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent
        side="right"
        data-kiriman-peek
        finalFocus={() => returnFocus() ?? true}
        className="gap-0 overflow-y-auto data-[side=right]:w-[480px] data-[side=right]:sm:max-w-[480px]"
      >
        <SheetHeader className="gap-2 border-b pr-12">
          <SheetTitle className="text-lg font-semibold tabular-nums md:text-base">INV {shown?.toUpperCase()}</SheetTitle>
          <SheetDescription className="sr-only">Ringkasan dan riwayat kiriman. Pembayaran, pembatalan, dan cetak ada di halaman penuh.</SheetDescription>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {s ? <ListStatus dispatchState={s.dispatch_state} status={s.status} /> : <span />}
            {shown ? (
              <Link to="/kiriman/$slug" params={{ slug: shown }} state={linkState} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
                Buka halaman penuh <ArrowUpRightIcon aria-hidden className="size-4" />
              </Link>
            ) : null}
          </div>
        </SheetHeader>
        <div className="p-4">
          {error ? <ErrorState message={error} onRetry={load} /> : !ready || !s ? <LoadingState label="Memuat kiriman" rows={4} /> : (
            <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
              <TabsList className="w-full">
                <TabsTrigger value="ringkasan">Ringkasan</TabsTrigger>
                <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
              </TabsList>
              <TabsContent value="ringkasan" className="flex flex-col gap-3 pt-3">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CourierLogo code={s.courier_code} name={courierLabel(s.courier_code)} decorative className="size-9 shrink-0 p-1" />
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{courierLabel(s.courier_code)}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground tabular-nums">{s.awb_number ?? "Resi belum terbit"}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span className="block text-xs text-muted-foreground">Bayar di loket</span>
                    <strong className="block text-base font-bold text-slate-950 tabular-nums">{rp(s.counter_due_idr)}</strong>
                  </div>
                </div>
                <KeyValueList className="flex flex-col divide-y text-sm">
                  <KeyValueRow label="Penerima">
                    {ready.recipient ? (
                      <>
                        <span className="font-medium">{ready.recipient.name ?? "—"}</span>
                        {ready.recipient.phone ? <span className="block text-muted-foreground tabular-nums">{ready.recipient.phone}</span> : null}
                        {ready.recipient.street_address ? <span className="block text-xs text-muted-foreground">{ready.recipient.street_address}{ready.recipient.subdistrict_name ? `, ${ready.recipient.subdistrict_name}` : ""}{ready.recipient.postal_code ? ` ${ready.recipient.postal_code}` : ""}</span> : null}
                      </>
                    ) : "Belum tercatat"}
                  </KeyValueRow>
                  <KeyValueRow label="Kurir & resi">
                    <span className="inline-flex items-center justify-end gap-2">
                      <CourierLogo code={s.courier_code} name={courierLabel(s.courier_code)} decorative className="size-7 shrink-0 p-0.5" />
                      <span>
                        {courierLabel(s.courier_code)}{ready.quote?.service_code && ready.quote.service_code.toLowerCase() !== s.courier_code.toLowerCase() ? ` · ${ready.quote.service_code}` : ""}
                        <span className="block font-mono text-muted-foreground tabular-nums">{s.awb_number ?? "Resi belum terbit"}</span>
                      </span>
                    </span>
                  </KeyValueRow>
                  {ready.quote ? <KeyValueRow label="Berat ditagih"><span className="tabular-nums">{(billedGram(ready.quote) / 1000).toLocaleString("id-ID")} kg</span></KeyValueRow> : null}
                  <KeyValueRow label="Pembayaran loket"><Payment r={{ counter_payment_status: s.counter_payment_status, counter_payment_method: s.counter_payment_method ?? null }} /></KeyValueRow>
                  <KeyValueRow label="Ongkir"><span className="tabular-nums">{rp(s.publish_shipping_idr)}</span></KeyValueRow>
                  {s.packing_addon_idr ? <KeyValueRow label="Packing"><span className="tabular-nums">{rp(s.packing_addon_idr)}</span></KeyValueRow> : null}
                  {s.counter_service_fee_idr ? <KeyValueRow label="Biaya layanan loket"><span className="tabular-nums">{rp(s.counter_service_fee_idr)}</span></KeyValueRow> : null}
                  {s.promo_discount_idr ? <KeyValueRow label="Promo"><span className="tabular-nums">−{rp(s.promo_discount_idr)}</span></KeyValueRow> : null}
                  {s.cod_fee_mode !== "none" ? <KeyValueRow label="Ditagih kurir ke penerima"><span className="tabular-nums">{rp(s.cod_collection_total_idr)}</span></KeyValueRow> : null}
                  <KeyValueRow label="Bayar di loket"><strong className="tabular-nums">{rp(s.counter_due_idr)}</strong></KeyValueRow>
                  {s.created_at ? <KeyValueRow label="Dibuat"><span className="tabular-nums">{fmtWib(Number(s.created_at))} WIB</span></KeyValueRow> : null}
                </KeyValueList>
              </TabsContent>
              <TabsContent value="riwayat" className="pt-3">
                {ready.events.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Belum ada kabar dari ekspedisi.</p>
                ) : (
                  <ol aria-label="Riwayat proses" className="flex flex-col">
                    {ready.events.map((ev, idx) => {
                      // As Detail Kiriman: local custody events store their status key as the text; show its label.
                      const known = (t: string | null) => (t ? STATUS_LABEL[t] ?? t : null)
                      const title = known(ev.status_text) || eventLabel(ev.raw_category, ev.mapped_status) || known(ev.raw_category) || "Pembaruan status"
                      return (
                        <li key={`${ev.event_at}-${idx}`} className={TIMELINE_ROW}>
                          <EventIcon category={ev.raw_category} status={ev.mapped_status ?? ev.status_text} latest={idx === 0} />
                          <span className="flex min-w-0 flex-col gap-0.5 pt-0.5 text-sm">
                            <span className="font-medium text-slate-900">{title}</span>
                            <span className="text-xs text-muted-foreground tabular-nums">{fmtWib(ev.event_at)} WIB · {EVENT_SOURCE[ev.source] ?? ev.source}</span>
                          </span>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </TabsContent>
            </Tabs>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
