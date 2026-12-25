import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useParams } from "@tanstack/react-router"
import { mapMengantarCategory } from "@gx/domain/status"
import { AlertTriangleIcon, ArrowLeftIcon, BanknoteIcon, CheckCircle2Icon, CheckIcon, ClockIcon, CopyIcon, ExternalLinkIcon, HistoryIcon, MapPinIcon, MessageCircleIcon, PackageIcon, PackageOpenIcon, PrinterIcon, ReceiptIcon, ReceiptTextIcon, RefreshCwIcon, RotateCcwIcon, SendIcon, TruckIcon, UserIcon, UserPlusIcon } from "lucide-react"
import { EventIcon, TIMELINE_ROW } from "../../components/admin/event-icon"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../components/ui/alert-dialog"
import { ReasonForm } from "../../components/admin/reason-form"
import { Button } from "../../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { api, ApiError } from "../../lib/api"
import { billedGram } from "../../lib/billed-weight"
import { shareProofUrl } from "../../lib/share-proof"
import { useBackToList } from "../../lib/use-back-to-list"
import { STATUS_LABEL, courierCancelledText, courierLabel, eventLabel, isPickupFailed, shipmentColour, statusLabel } from "../../lib/status"
import { ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { cardWeightAdvisory, rp, type QuoteCard } from "../kasir/quote-panel"
import { PresetPicker, PRESET_LABEL, type MaskPreset } from "../../components/masking/preset-picker"
import { BalanceAdvice, type BalanceInfo } from "../../components/balance-advice"
import { PrintDrawer } from "../../print/drawer"
import { ProofButton } from "../../print/proof"
import { CheckboxField, Panel, SectionCard, StatusBadge, type StatusTone } from "../../components/admin/page"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"
import { ShipmentTicketsCard } from "../tiket/shipment-section"
import { COND_LABEL } from "./retur/condition"

// `/kiriman/:slug` checkout & INV detail (visual 07 §3.2, visual 05 stages 3–6, DEC-220): sender → recipient & contents
// → locked summary → payment → live Mengantar sync + checkpoint timeline + print + cancel.
type Method = "qris" | "tunai" | "transfer" | "later"
export interface Contact { id: string; true_name?: string; name?: string; true_phone?: string; phone?: string; wa_verified_at?: number | null; street_address?: string; true_street?: string | null; subdistrict_name?: string | null; true_area_label?: string | null; postal_code?: string | null; true_postal_code?: string | null; display_brand_name?: string | null; sender_kind?: string }
interface ShipmentEvent {
  source: string
  raw_category: string | null
  mapped_status: string | null
  status_text: string | null
  event_at: number
  event_at_text: string | null
}
interface Detail {
  shipment: Record<string, unknown> & { slug: string; status: string; dispatch_state: string; counter_payment_status: string; counter_payment_method?: string | null; counter_due_idr: number; awb_number: string | null; courier_code: string; cod_fee_mode: string; publish_shipping_idr: number; packing_addon_idr: number; counter_service_fee_idr?: number | null; promo_discount_idr?: number | null; cod_collection_total_idr: number; sender_cod_payable_idr: number; dispatch_error: string | null; estimated_profit_idr?: number; gerai_shipping_cost_idr?: number; content_declaration_text: string | null; prohibited_ack_at: number | null; mask_preset: MaskPreset; mask_snapshot_json: string | null; created_at?: number; issued_at?: number | null; last_polled_at?: number | null; provider_status_conflict_at?: number | null; provider_status?: string | null; custody_stage?: string; pickup_batch_id?: string | null; return_closed_elsewhere_at?: number | null }
  quote: (Record<string, unknown> & { service_code: string; billable_weight_gram: number; provider_weight_kg_text?: string; expires_at: number; cod_fee_idr: number }) | null
  sender: Contact | null
  recipient: Contact | null
  receipts: Array<{ id: string; event: string; amount_idr: number; method: string; created_at: number; shift_id?: string | null; voids_receipt_id?: string | null }>
  /** What Meja Retur recorded; null while the parcel was never received there. */
  return_intake?: { condition: string; note: string | null; intake_at: number; has_photo: boolean; handback_at: number | null; handback_method: string | null; handback_reason: string | null } | null
  events: ShipmentEvent[]
  /** Server clock: quote expiry is judged by it, not by a counter PC whose clock may be wrong. */
  serverNow: number
  skew?: number
  preflight?: BalanceInfo & { balance_sufficient: boolean | null; estimated_debit_idr?: number | null }
  /** Why there is no resi (spec 09 §3.2). */
  cause?: string | null
  cause_message?: string | null
  /** The courier cancelled it: our own cancel still has to finish it, or Mengantar refused to delete it. */
  courier_cancelled?: boolean
  cancel_refused?: boolean
  /** Its return goes to a separate address, not to the gerai. */
  return_elsewhere?: boolean
}

const STATE_LABEL: Record<string, string> = {
  draft: "Draf",
  issuing_in_flight: "Sedang diterbitkan",
  reconciliation_needed: "Status belum pasti — sedang diperiksa",
  provider_unpaid_hold: "Menunggu saldo Mengantar",
  issued: "Resi terbit",
  failed: "Gagal diterbitkan",
  cancel_in_flight: "Sedang dibatalkan",
  cancel_unknown: "Pembatalan belum pasti",
  cancelled: "Dibatalkan",
}
/** Not settled at Mengantar yet: nothing said about such an INV is shown as a success. */
const UNSETTLED = ["reconciliation_needed", "cancel_in_flight", "cancel_unknown"]
/** The courier refused the order at Mengantar: the INV cannot be issued or paid any more, only cancelled. */
const refusedByCourier = (s: Detail["shipment"]) => s.dispatch_state === "failed" && !!s.mengantar_order_code
const METHOD_NAME: Record<string, string> = { qris: "QRIS", tunai: "Tunai", transfer: "Transfer", deposit: "Deposit" }
const EVENT_SOURCE: Record<string, string> = { webhook: "Webhook Mengantar", poll: "Sinkron Mengantar", local: "Loket Gerai" }
const fmtWib = (ms: number) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)
// DEC-278: one shipment colour map for every page (`lib/status.ts`).
const statusTone = (dispatchState: string, status: string): StatusTone => shipmentColour(dispatchState, status)
const newKey = () => crypto.randomUUID().replace(/-/g, "")

export function KirimanDetailPage() {
  const { slug } = useParams({ strict: false }) as { slug: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const backToList = useBackToList()
  const [d, setD] = useState<Detail | null>(null)
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ slug: string; msg: string } | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Detail>(`/shipments/${slug}`)
      .then((x) => {
        if (mine !== gen.current) return
        setErrState(null)
        setD({ ...x, skew: x.serverNow - Date.now() })
        setLoadedSlug(slug)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ slug, msg: e instanceof ApiError ? e.body.message : "Kiriman tidak dapat dimuat." })
        setLoadedSlug(slug)
      })
  }, [slug])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  const error = errState?.slug === slug ? errState.msg : null
  if (error) return <div><PageTitle title={`INV ${slug.toUpperCase()}`} /><ErrorState message={error} onRetry={load} /></div>
  if (!d || loadedSlug !== slug) return <div><PageTitle title={`INV ${slug.toUpperCase()}`} /><LoadingState label="Memuat kiriman" rows={5} /></div>
  const s = d.shipment
  const done = ["issued", "provider_unpaid_hold", "cancelled", ...UNSETTLED].includes(s.dispatch_state) || refusedByCourier(s)
  const headlineStatus = s.dispatch_state === "issued" ? statusLabel(s.status) : (STATE_LABEL[s.dispatch_state] ?? statusLabel(s.status))
  return (
    <div className="pb-32 md:pb-0">
      <div className="mb-2 flex items-center">
        <Link to="/kiriman" onClick={backToList} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-slate-900 md:min-h-8">
          <ArrowLeftIcon aria-hidden className="size-4" /> Kembali ke Daftar Kiriman
        </Link>
      </div>
      <PageTitle
        title={`INV ${slug.toUpperCase()}`}
        description={s.created_at ? `Dibuat ${fmtWib(Number(s.created_at))} WIB` : undefined}
      >
        <StatusBadge tone={statusTone(s.dispatch_state, s.status)}>{headlineStatus}</StatusBadge>
      </PageTitle>
      {done ? <IssuedView key={s.slug} d={d} owner={owner} reload={load} /> : <CheckoutView key={s.slug} d={d} owner={owner} reload={load} />}
    </div>
  )
}

function Summary({ d, owner }: { d: Detail; owner: boolean }) {
  const s = d.shipment
  const cod = s.cod_fee_mode !== "none"
  return (
    <SectionCard id="ringkasan" icon={ReceiptTextIcon} title="Ringkasan (terkunci)">
      <dl className="flex flex-col gap-2 text-base md:text-sm tabular-nums">
        <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Ekspedisi</dt><dd>{courierLabel(s.courier_code)}{d.quote?.service_code && d.quote.service_code.toLowerCase() !== s.courier_code.toLowerCase() ? ` · ${d.quote.service_code}` : ""}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Berat ditagih</dt><dd>{((d.quote ? billedGram(d.quote) : 0) / 1000).toLocaleString("id-ID")} kg</dd></div>
        {Number(s.item_quantity ?? 1) > 1 ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Jumlah barang</dt><dd>{String(s.item_quantity)}</dd></div> : null}
        {d.quote && Number(d.quote.declared_value_idr ?? 0) > 0 ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Nilai barang</dt><dd>{rp(Number(d.quote.declared_value_idr))}</dd></div> : null}
        {d.quote && Number(d.quote.is_dangerous_goods ?? 0) === 1 ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Barang berbahaya</dt><dd>Ya (DG)</dd></div> : null}
        {s.delivery_instruction ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Instruksi kurir</dt><dd className="text-right">{String(s.delivery_instruction)}</dd></div> : null}
        <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Ongkir</dt><dd>{rp(s.publish_shipping_idr)}</dd></div>
        {s.packing_addon_idr ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Packing</dt><dd>{rp(s.packing_addon_idr)}</dd></div> : null}
        {s.counter_service_fee_idr ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Biaya layanan loket</dt><dd>{rp(s.counter_service_fee_idr)}</dd></div> : null}
        {s.promo_discount_idr ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Promo</dt><dd>−{rp(s.promo_discount_idr)}</dd></div> : null}
        {cod ? (
          <>
            <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Ditagih kurir ke penerima</dt><dd>{rp(s.cod_collection_total_idr)}</dd></div>
            {s.cod_fee_mode !== "dfod" ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Cair ke pengirim</dt><dd>{rp(s.sender_cod_payable_idr)}</dd></div> : null}
          </>
        ) : null}
        <div className="mt-1 flex items-baseline justify-between gap-3 rounded-lg bg-brand-tint px-3 py-2.5 text-primary">
          <dt className="text-sm font-semibold">Bayar di loket</dt>
          <dd className="text-lg font-bold tabular-nums md:text-xl">{rp(s.counter_due_idr)}</dd>
        </div>
        {owner && typeof s.estimated_profit_idr === "number" ? <div className="flex justify-between gap-3 text-muted-foreground"><dt>Estimasi laba</dt><dd>{rp(s.estimated_profit_idr)}</dd></div> : null}
      </dl>
    </SectionCard>
  )
}

// Optional per-tab cache of how many rows a contact list (kind + its row limit) had; storage may be blocked or full, then it is one row.
const rememberRows = (list: string, n: number) => {
  try {
    sessionStorage.setItem(`gx:rows:${list}`, String(n))
  } catch {
    /* no cache */
  }
}
const rememberedRows = (list: string) => {
  try {
    return Math.max(1, Number(sessionStorage.getItem(`gx:rows:${list}`)) || 1)
  } catch {
    return 1
  }
}

/** `limit`: how many recent/matching contacts to list (the POS cards show 4, DEC-251A). */
export function PartyPicker({
  kind,
  value,
  onPick,
  onCreateNew,
  disabled = false,
  limit = 6,
  autoFocus = false,
}: {
  kind: "senders" | "recipients"
  value: Contact | null
  onPick: (c: Contact) => void
  /** Opens the quick-create popup prefilled with the current search query when no contact matches. */
  onCreateNew?: (query: string) => void
  disabled?: boolean
  limit?: number
  autoFocus?: boolean
}) {
  const [q, setQ] = useState("")
  const key = `${kind}:${limit}:${q}`
  const [res, setRes] = useState<{ key: string; items: Contact[]; err: string | null }>({ key: "", items: [], err: null })
  const items = res.items
  const loading = res.key !== key
  const err = res.key === key ? res.err : null
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      api<{ items: Contact[] }>(`/contacts/${kind}?q=${encodeURIComponent(q)}`)
        .then((r) => {
          if (!alive) return
          setRes({ key, items: r.items.slice(0, limit), err: null })
          // Remembered per tab so the next load of this page reserves the same rows (no jump when they arrive).
          if (!q) rememberRows(`${kind}:${limit}`, Math.min(r.items.length, limit))
        })
        .catch((e) => {
          if (!alive) return
          setRes({ key, items: [], err: e instanceof ApiError ? e.body.message : "Daftar kontak gagal dimuat." })
        })
    }, 200)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q, kind, limit, key])
  const label = kind === "senders" ? "Pengirim" : "Penerima"
  const trimmedQ = q.trim()
  const shortQ = trimmedQ.length > 26 ? `${trimmedQ.slice(0, 26)}…` : trimmedQ
  return (
    <div className="flex flex-col gap-2">
      <Input aria-label={`Cari ${label.toLowerCase()}`} placeholder={`Cari nama atau nomor HP`} value={q} onChange={(e) => setQ(e.target.value)} type="search" autoFocus={autoFocus} />
      {/* TASK-729: the list is suggestions, not a choice already made — say which list it is. */}
      {/* Titled by the query the shown rows answer (not the one being typed); the list is by last update, so "terbaru". */}
      {/* Present while loading too: a title that appears with the rows pushed the cards below it mid-click (TASK-730). */}
      {items.length || (loading && !err) ? <p className="-mb-1 text-xs font-medium text-muted-foreground">{res.key.slice(`${kind}:${limit}:`.length).trim() ? "Hasil pencarian" : "Kontak terbaru"} · pilih satu</p> : null}
      <ul className="flex flex-col divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label={`Pilihan ${label.toLowerCase()}`}>
        {items.map((c) => (
          <li key={c.id}>
            <button type="button" aria-pressed={value?.id === c.id} onClick={() => onPick(c)} className={`flex min-h-11 w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-base transition-colors md:text-sm ${value?.id === c.id ? "bg-brand-tint font-medium text-primary" : "hover:bg-slate-50"}`}>
              <span className="w-full truncate font-medium text-slate-900">{c.display_brand_name ?? c.true_name ?? c.name}</span>
              {/* One line (the loading row reserves its height): only the area name gives way, never the postcode or the WA status. */}
              <span className="flex w-full min-w-0 text-xs whitespace-pre text-muted-foreground tabular-nums">
                <span className="truncate">{c.true_phone ?? c.phone}{c.subdistrict_name ? ` · ${c.subdistrict_name}` : ""}</span>
                <span className="shrink-0">{c.subdistrict_name && c.postal_code ? ` ${c.postal_code}` : ""}{kind === "senders" ? (c.wa_verified_at ? " · WA terverifikasi" : " · WA belum dicek") : ""}</span>
              </span>
            </button>
          </li>
        ))}
        {err ? (
          <li className="px-3 py-2.5 text-base md:text-sm text-danger">{err}</li>
        ) : loading ? (
          // As tall as the rows about to replace it (a contact row is name + phone line; the count is the one this tab
          // saw last, 1 on a first visit), so they arrive without moving the page under the operator's finger.
          // lazy: a list that changed size since, or turned empty, still moves once; upgrade = cache the rows themselves.
          // Only while no row is shown: a search keeps the previous rows up, so nothing is reserved under them.
          <li style={{ ["--rows" as string]: items.length ? 1 : rememberedRows(`${kind}:${limit}`) }} className="flex min-h-[calc(var(--rows)*3.625rem+(var(--rows)-1)*1px)] items-start px-3 py-4 text-base text-muted-foreground md:min-h-[calc(var(--rows)*3.375rem+(var(--rows)-1)*1px)] md:text-sm">Memuat {label.toLowerCase()}…</li>
        ) : items.length === 0 ? (
          <li className="flex flex-col gap-2 bg-slate-50/75 px-3.5 py-3">
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium text-slate-800">
                {trimmedQ
                  ? `Data ${label.toLowerCase()} “${shortQ}” belum tercatat di gerai.`
                  : `Belum ada data ${label.toLowerCase()} tersimpan.`}
              </p>
              <p className="text-xs text-muted-foreground">
                {onCreateNew
                  ? "Klik tombol di bawah untuk langsung menambahkan data baru."
                  : "Tambahkan dulu di menu Kontak."}
              </p>
            </div>
            {onCreateNew ? (
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                onClick={() => onCreateNew(trimmedQ)}
                className="w-full justify-center"
              >
                <UserPlusIcon aria-hidden />
                {trimmedQ ? `Daftarkan “${shortQ}” Sekarang` : `Daftarkan ${label} Pertama`}
              </Button>
            ) : null}
          </li>
        ) : null}
      </ul>
    </div>
  )
}

function CheckoutView({ d, owner, reload }: { d: Detail; owner: boolean; reload: () => void }) {
  const s = d.shipment
  const [sender, setSender] = useState<Contact | null>(d.sender)
  const [recipient, setRecipient] = useState<Contact | null>(d.recipient)
  const [content, setContent] = useState(s.content_declaration_text ?? "")
  const [ack, setAck] = useState(!!s.prohibited_ack_at)
  const [preset, setPreset] = useState<MaskPreset>(s.mask_preset ?? "standar_gerai")
  const w = useWorkspace()
  const [method, setMethod] = useState<Method>(s.counter_payment_status === "not_required" ? "later" : "qris")
  const [cash, setCash] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(s.dispatch_error)
  const [okMsg, setOkMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // One key per payment: kept while an answer is unknown, replaced once a payment is recorded or voided.
  const [payKey, setPayKey] = useState(newKey)
  // The quote can run out while the page is open: money is not taken, and the resi not issued, on an expired one.
  const expiresAt = d.quote?.expires_at ?? null
  const skew = d.skew ?? 0
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    if (expiresAt === null) return
    const t = setTimeout(() => setClock(Date.now()), Math.max(0, expiresAt - skew - Date.now()) + 50)
    return () => clearTimeout(t)
  }, [expiresAt, skew])
  const expired = expiresAt !== null && expiresAt < clock + skew
  const due = s.counter_due_idr
  const alreadyPaid = s.counter_payment_status === "paid"
  const needPay = s.counter_payment_status === "unpaid" && method !== "later"
  const cashNum = Number(cash.replace(/\D/g, ""))

  async function submit() {
    if (pending) return
    setPending(true)
    setErrors({})
    setMsg(null)
    setOkMsg(null)
    try {
      await api(`/shipments/${s.slug}/parties`, { body: { senderId: sender?.id, recipientId: recipient?.id, content, prohibitedAck: ack, maskPreset: preset } })
      if (needPay) {
        const res = await fetch(`/api/app/shipments/${s.slug}/payment`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": payKey }, body: JSON.stringify({ method, expectedDueIdr: due, cashReceivedIdr: method === "tunai" ? cashNum : undefined }) })
        const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string; field_errors: Record<string, string> } } | null
        if (!j?.ok) throw new ApiError(res.status, { code: "PAYMENT", message: j?.error?.message ?? "Pembayaran gagal dicatat.", field_errors: j?.error?.field_errors ?? {} })
        setPayKey(newKey())
      }
      await api(`/shipments/${s.slug}/dispatch`, { body: {} })
      reload()
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setMsg(err.body.message)
      } else setMsg("Gagal memproses. Coba lagi.")
      reload()
    } finally {
      setPending(false)
    }
  }

  const act: Act = async (fn, okText) => {
    if (pending) return false
    setPending(true)
    setErrors({})
    setMsg(null)
    setOkMsg(null)
    try {
      await fn()
      setPayKey(newKey())
      setOkMsg(okText ?? null)
      reload()
      return true
    } catch (err) {
      setMsg(err instanceof ApiError ? err.body.message : "Gagal. Coba lagi.")
      reload()
      return false
    } finally {
      setPending(false)
    }
  }

  const primary = alreadyPaid ? "Terbitkan Resi & Cetak" : needPay ? `Tandai Lunas & Cetak · ${rp(due)}` : s.counter_payment_status === "unpaid" ? "Simpan & Cetak (belum dibayar)" : "Simpan & Cetak"
  const busy = s.dispatch_state === "issuing_in_flight" || s.dispatch_state === "reconciliation_needed"
  const cashShort = needPay && method === "tunai" && cashNum < due
  return (
    <div className="grid gap-4 md:gap-5 lg:grid-cols-[3fr_2fr]">
      <div className="flex flex-col gap-4 md:gap-5">
        <SectionCard id="pengirim" icon={SendIcon} title="Pengirim">
          <div className="flex flex-col gap-3">
          <PartyPicker kind="senders" value={sender} onPick={setSender} />
          {errors.senderId ? <p role="alert" className="text-base md:text-sm text-danger">{errors.senderId}</p> : null}
          <PresetPicker value={preset} onChange={setPreset} cod={s.cod_fee_mode !== "none"} reseller={sender?.sender_kind === "reseller_dropship"} preview={{ sender: sender?.true_name ?? "Pengirim", brand: sender?.display_brand_name ?? null, outlet: w.tenant.name, recipientPhone: recipient?.phone ?? null }} />
          {errors.maskPreset ? <p role="alert" className="text-base md:text-sm text-danger">{errors.maskPreset}</p> : null}
        </div>
        </SectionCard>
        <SectionCard id="penerima" icon={PackageOpenIcon} title="Penerima & isi paket">
          <div className="flex flex-col gap-3">
          <PartyPicker kind="recipients" value={recipient} onPick={setRecipient} />
          {errors.recipientId ? <p role="alert" className="text-base md:text-sm text-danger">{errors.recipientId}</p> : null}
          <Field data-invalid={errors.content ? true : undefined}>
            <FieldLabel htmlFor="isi">Isi paket</FieldLabel>
            <Input id="isi" value={content} onChange={(e) => setContent(e.target.value)} maxLength={100} placeholder="Contoh: Pakaian" />
            {errors.content ? <FieldError>{errors.content}</FieldError> : null}
          </Field>
          <CheckboxField checked={ack} onCheckedChange={setAck}>
            Isi paket bukan barang terlarang atau berbahaya
          </CheckboxField>
          {errors.prohibitedAck ? <p role="alert" className="text-base md:text-sm text-danger">{errors.prohibitedAck}</p> : null}
        </div>
        </SectionCard>
      </div>
      <div className="flex flex-col gap-4 md:gap-5">
        <Summary d={d} owner={owner} />
        {busy ? null : <RequoteCard s={s} owner={owner} expired={expired} pending={pending} act={act} />}
        <SectionCard id="bayar" icon={BanknoteIcon} title="Pembayaran loket">
          <div className="flex flex-col gap-3">
          {alreadyPaid ? (
            <p role="status" className="rounded-lg border border-safe/30 bg-safe-bg px-3 py-2 text-sm font-medium text-safe">Pembayaran {rp(due)} sudah tercatat lunas. {expired ? "Tidak perlu ditagih lagi: hitung ulang ongkir dulu, lalu terbitkan resi." : "Tekan tombol di bawah untuk menerbitkan resi."}</p>
          ) : s.counter_payment_status === "not_required" ? (
            <p className="text-base md:text-sm text-muted-foreground">Tidak ada yang dibayar di loket.</p>
          ) : (
            <>
              <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as Method)} variant="outline" aria-label="Cara bayar" className="w-full flex-wrap">
                <ToggleGroupItem value="qris">QRIS gerai</ToggleGroupItem>
                <ToggleGroupItem value="tunai">Tunai</ToggleGroupItem>
                <ToggleGroupItem value="transfer">Transfer</ToggleGroupItem>
                <ToggleGroupItem value="later">Bayar nanti</ToggleGroupItem>
              </ToggleGroup>
              {method === "tunai" ? (
                <Field data-invalid={errors.cashReceivedIdr ? true : undefined}>
                  <FieldLabel htmlFor="uang">Uang diterima</FieldLabel>
                  <Input id="uang" inputMode="numeric" value={cash} onChange={(e) => setCash(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} className="tabular-nums" />
                  {cashNum >= due ? <p className="text-base md:text-sm font-medium text-safe tabular-nums">Kembalian {rp(cashNum - due)}</p> : <FieldDescription>Masukkan uang diterima minimal {rp(due)}.</FieldDescription>}
                </Field>
              ) : null}
              {method === "qris" || method === "transfer" ? <p className="text-base md:text-sm text-muted-foreground">Pastikan dana sudah masuk ke rekening/QRIS gerai sebelum menandai lunas.</p> : null}
            </>
          )}
          <BalanceAdvice owner={owner} sufficient={d.preflight?.balance_sufficient} balance={d.preflight} debitIdr={d.preflight?.estimated_debit_idr} />
          {msg ? <p role="alert" className="border-l-4 border-danger py-1 pl-3 text-base md:text-sm font-medium text-danger">{msg}</p> : null}
          {okMsg ? <p role="status" className="border-l-4 border-safe py-1 pl-3 text-base md:text-sm font-medium text-safe">{okMsg}</p> : null}
          {busy ? <p role="status" className="text-base md:text-sm text-warn">Status penerbitan sedang dipastikan ke Mengantar. Jangan buat ulang kiriman ini.</p> : null}
          <Button className="hidden md:inline-flex" size="lg" onClick={submit} disabled={pending || busy || cashShort || expired}>
            <PrinterIcon aria-hidden /> {pending ? "Memproses…" : primary}
          </Button>
          {busy ? null : <CancelSection s={s} owner={owner} receipts={d.receipts} pending={pending} act={act} />}
        </div>
        </SectionCard>
      </div>
      <div data-commit-bar className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t bg-card p-3 md:hidden">
        <span className="flex flex-col text-base md:text-sm tabular-nums"><span className="text-muted-foreground">Total</span><strong>{rp(due)}</strong></span>
        <Button className="flex-1" size="lg" onClick={submit} disabled={pending || busy || cashShort || expired}>
          {pending ? "Memproses…" : alreadyPaid ? "Terbitkan & Cetak" : needPay ? "Tandai Lunas & Cetak" : "Simpan & Cetak"}
        </Button>
      </div>
    </div>
  )
}

interface Requote { cards: QuoteCard[]; serviceCode: string; paidIdr: number | null }

/**
 * Re-quote an INV that is not issued yet: its quote expired, Mengantar refused it, or the customer wants another courier.
 * A recorded payment is never changed: with one, only a service with the same counter amount can be used directly; any
 * other shows the difference. For a higher one the owner may let the gerai bear it (inline, exact amount, never by
 * itself); otherwise the old payment is voided first.
 */
function RequoteCard({ s, owner, expired, pending, act }: { s: Detail["shipment"]; owner: boolean; expired: boolean; pending: boolean; act: Act }) {
  const [list, setList] = useState<Requote | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const paid = s.counter_payment_status === "paid" ? s.counter_due_idr : null
  const cod = s.cod_fee_mode !== "none"
  const price = (c: QuoteCard) => (cod ? c.codCollectionTotalIdr : c.counterDueIdr)
  const cards = (list?.cards ?? []).filter((c) => c.available).sort((a, b) => price(a) - price(b))
  // The courier this INV uses now is never just missing from the list: it says why.
  const gone = list?.cards.find((c) => c.serviceCode === list.serviceCode && !c.available)
  async function load() {
    setAsking(null)
    try {
      setList(await api<Requote>(`/shipments/${s.slug}/requote`, { body: {} }))
    } catch (err) {
      setList(null)
      throw err
    }
  }
  const use = async (c: QuoteCard, absorbIdr?: number) => {
    const body = { serviceCode: c.serviceCode, counterDueIdr: c.counterDueIdr, codCollectionTotalIdr: c.codCollectionTotalIdr, senderCodPayableIdr: c.senderCodPayableIdr, absorbIdr }
    // Used or refused (the price moved), the list on screen is spent.
    await act(
      () => api(`/shipments/${s.slug}/requote`, { body }),
      absorbIdr ? `Ongkir diperbarui: ${c.name}. Selisih ${rp(absorbIdr)} ditanggung gerai, pelanggan tidak ditagih lagi.` : `Ongkir diperbarui: ${c.name}, bayar di loket ${rp(c.counterDueIdr)}.`,
    )
    setList(null)
  }
  return (
    <SectionCard id="hitung-ulang" icon={RefreshCwIcon} title="Hitung ulang ongkir">
      <div className="flex flex-col gap-3">
        <p role={expired ? "alert" : undefined} className={`text-base md:text-sm ${expired ? "border-l-4 border-warn py-1 pl-3 font-medium" : "text-muted-foreground"}`}>
          {expired
            ? `Ongkir INV ini sudah kedaluwarsa. Hitung ulang dulu sebelum ${paid === null ? "menerima pembayaran" : "menerbitkan resi"}.`
            : s.dispatch_state === "failed"
              ? "Bila kurir ini tetap ditolak, pilih ekspedisi lain untuk INV yang sama."
              : "Ganti ekspedisi atau perbarui ongkir untuk INV yang sama."}
        </p>
        <div>
          <Button type="button" variant={expired ? "default" : "outline"} disabled={pending} onClick={() => void act(load)}>
            <RefreshCwIcon aria-hidden /> {pending ? "Memproses…" : "Hitung Ulang Ongkir"}
          </Button>
        </div>
        {list && paid !== null ? (
          <p className="text-base md:text-sm text-muted-foreground">
            Sudah dibayar <strong className="text-foreground tabular-nums">{rp(paid)}</strong>. Ekspedisi dengan tagihan yang sama bisa langsung dipakai tanpa menagih lagi. {cards.some((c) => c.counterDueIdr > paid) ? (owner ? "Bila tagihannya lebih besar, gerai bisa menanggung selisihnya. " : "Bila tagihannya lebih besar, minta pemilik gerai menanggung selisihnya dari halaman ini. ") : ""}Cara lain untuk tagihan yang berbeda: {owner ? "batalkan pembayaran lama dulu (di bagian Pembayaran loket)" : "minta pemilik gerai membatalkan pembayaran lama"}, pakai ekspedisinya, lalu catat pembayaran baru.
          </p>
        ) : null}
        {list && cards.length === 0 ? <p className="text-base md:text-sm text-muted-foreground">Tidak ada ekspedisi yang tersedia untuk kiriman ini. {paid === null ? "Batalkan kiriman ini" : owner ? "Batalkan pembayaran dan kiriman ini" : "Minta pemilik gerai membatalkan pembayaran lama, batalkan kiriman ini"}, lalu buat kiriman baru.</p> : null}
        {gone ? (
          <div className="rounded-lg border bg-slate-50/60 px-3 py-2 text-base md:text-sm">
            <p className="font-medium text-muted-foreground">{gone.name}<span className="font-normal"> · dipakai sekarang</span></p>
            <p className="text-muted-foreground">{gone.unavailableReason}</p>
          </div>
        ) : null}
        {cards.length ? (
          <ul aria-label="Ekspedisi yang tersedia" className="divide-y rounded-lg border">
            {cards.map((c) => {
              const diff = paid === null ? 0 : c.counterDueIdr - paid
              const absorb = owner && diff > 0
              const profit = c.estimatedProfitIdr
              return (
                <li key={c.serviceCode} className="px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 text-base md:text-sm">
                      <p className="font-medium">{c.name}{c.serviceCode === list?.serviceCode ? <span className="font-normal text-muted-foreground"> · dipakai sekarang</span> : null}</p>
                      <p className="text-muted-foreground tabular-nums">Bayar di loket {rp(c.counterDueIdr)}{cod ? ` · ditagih ke penerima ${rp(c.codCollectionTotalIdr)}` : ""}{cod && s.cod_fee_mode !== "dfod" ? ` · cair ke pengirim ${rp(c.senderCodPayableIdr)}` : ""}{c.eta ? ` · ${c.eta}` : ""}</p>
                      {c.minipack ? <p className="text-sm text-warn md:text-xs">Minipack: maks. 0,3 kg, lebih berat dibatalkan Lion</p> : null}
                      {cardWeightAdvisory(c) ? <p data-weight-advisory className="text-sm text-warn md:text-xs">{cardWeightAdvisory(c)}</p> : null}
                      {diff ? <p className="font-medium text-warn tabular-nums">{diff > 0 ? `Kurang ${rp(diff)}` : `Lebih ${rp(-diff)}`} dari yang sudah dibayar</p> : null}
                    </div>
                    {absorb ? (
                      <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={`Tanggung selisih ${c.name}`} aria-expanded={asking === c.serviceCode} disabled={pending} onClick={() => setAsking(asking === c.serviceCode ? null : c.serviceCode)}>Tanggung selisih</Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={`Pakai ${c.name}`} disabled={pending || diff !== 0} onClick={() => void use(c)}>Pakai</Button>
                    )}
                  </div>
                  {absorb && asking === c.serviceCode ? (
                    <div role="group" aria-label={`Gerai tanggung selisih ${c.name}`} className="mt-2 flex flex-col gap-2 border-t pt-3 pb-1 text-base md:text-sm">
                      <p>
                        Pelanggan tidak ditagih lagi dan bukti bayarnya tetap {rp(paid ?? 0)}. Selisih <strong className="whitespace-nowrap tabular-nums">{rp(diff)}</strong> dicatat sebagai promo dari gerai.
                      </p>
                      {profit === undefined ? null : (
                        <p className={`tabular-nums ${profit - diff < 0 ? "font-medium text-danger" : "text-muted-foreground"}`}>
                          Estimasi laba INV ini: <span className="whitespace-nowrap">{rp(profit)}</span> − <span className="whitespace-nowrap">{rp(diff)}</span> = <span className="whitespace-nowrap">{rp(profit - diff)}</span>{profit - diff < 0 ? ". Gerai rugi di INV ini." : "."}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" className="tabular-nums" disabled={pending} onClick={() => void use(c, diff)}>Gerai tanggung selisih {rp(diff)}</Button>
                        <Button type="button" variant="ghost" disabled={pending} onClick={(e) => { e.currentTarget.closest("li")?.querySelector<HTMLElement>("[aria-expanded]")?.focus(); setAsking(null) }}>Tidak jadi</Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </SectionCard>
  )
}

function ShipmentProgress({ dispatchState, status, events = [], createdAt, courier, returnElsewhere }: { returnElsewhere?: boolean; dispatchState: string; status: string; events?: ShipmentEvent[]; createdAt?: number | null; courier?: string | null }) {
  const isCancelled = dispatchState === "cancelled" || status === "cancelled"
  const isRts = status.startsWith("rts_") || status === "provider_returned"
  const isHold = status === "undelivery_hold" || status === "lost"
  const steps = [
    { key: "created", label: "Dibuat & Resi", icon: PackageIcon, note: "INV dibuat di gerai dan resi diterbitkan lewat Mengantar." },
    { key: "pickup", label: "Pickup Kurir", icon: TruckIcon, note: `Paket menunggu dijemput atau diserahkan ke kurir${courier ? ` ${courier}` : ""}.`, doneNote: `Paket sudah diterima kurir${courier ? ` ${courier}` : ""}.` },
    { key: "transit", label: "Dalam Perjalanan", icon: ClockIcon, note: "Paket bergerak di jaringan kurir menuju alamat penerima.", doneNote: "Paket sudah melewati jaringan kurir." },
    {
      key: "final",
      label: isRts ? "Retur" : isHold ? "Kendala Antar" : "Terkirim",
      icon: isRts ? RotateCcwIcon : isHold ? AlertTriangleIcon : CheckCircle2Icon,
      note: isRts ? returnElsewhere ? "Retur paket ini dikirim ke alamat retur terpisah, bukan ke gerai." : "Paket dikembalikan; terima di Meja Retur lalu serahkan ke pengirim." : isHold ? "Kurir belum berhasil mengantar; pantau di Kendala & Klaim." : "Paket diterima di alamat penerima.",
    },
  ]
  // When each step was reached: the earliest history event of that step's statuses (events arrive newest first).
  const STEP_STATUS: string[][] = [[], ["ready_for_pickup", "handed_to_courier"], ["in_transit"], ["delivered", "undelivery_hold", "lost", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender"]]
  const at = STEP_STATUS.map((keys, i) => {
    if (i === 0) return createdAt ?? null
    const hit = events.filter((e) => e.mapped_status && keys.includes(e.mapped_status)).at(-1)
    return hit ? Number(hit.event_at) : null
  })
  // The current step (0-based; 4 = all done). An issued resi finishes "Dibuat & Resi", so waiting for the courier is
  // the Pickup step; once the courier has the parcel it is on its way.
  const cur = dispatchState !== "issued" ? 0 : status === "delivered" ? 4 : isRts || isHold ? 3 : status === "handed_to_courier" || status === "in_transit" ? 2 : 1
  if (isCancelled) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-muted-foreground">
        Kiriman ini telah <strong className="text-slate-900">dibatalkan</strong> dan tidak diproses oleh ekspedisi.
      </div>
    )
  }
  const view = steps.map((st, idx) => {
    const danger = idx === 3 && (isRts || isHold)
    const active = idx === cur && !danger
    const done = idx < cur
    const tone: "danger" | "safe" | "primary" | "idle" = danger ? "danger" : done ? "safe" : active ? "primary" : "idle"
    const state = danger ? (isRts ? "Retur" : "Perlu ditangani") : done ? "Selesai" : active ? "Sedang berlangsung" : "Belum"
    const when = at[idx] && tone !== "idle" ? `${fmtWib(at[idx]!)} WIB` : null
    return { ...st, note: done && "doneNote" in st && st.doneNote ? st.doneNote : st.note, active, done, danger, tone, state, when }
  })
  const DISC = { danger: "bg-danger text-white", safe: "bg-safe text-white", primary: "bg-primary text-white shadow-[0_0_0_4px] shadow-primary/15", idle: "bg-slate-100 text-slate-400" }
  const STATE = { danger: "text-danger", safe: "text-safe", primary: "text-primary", idle: "text-muted-foreground" }
  const current = view.find((v) => v.active || v.danger) ?? view.findLast((v) => v.done)
  const Disc = ({ v, size }: { v: (typeof view)[number]; size: string }) => {
    const Icon = v.done ? CheckIcon : v.icon
    return (
      <span aria-hidden className={`relative z-10 grid shrink-0 place-items-center rounded-full ring-4 ring-card transition-colors ${size} ${DISC[v.tone]}`}>
        <Icon className="size-4" />
      </span>
    )
  }
  const label = (v: (typeof view)[number]) => `${v.label}: ${v.state}${v.when ? `, ${v.when}` : ""}`
  return (
    <>
    {/* Owner 2026-12-20 (screenshot, circled): desktop and tablet read the steps top to bottom, each with what it
        means, its state and when it was reached (from Mengantar history); a line joins the discs, coloured up to the
        current step. Phones: one row of discs on a progress line, the current step's note under it. */}
    <ol aria-label="Tahapan proses pengiriman" className="hidden flex-col rounded-lg border border-slate-200/80 bg-slate-50/50 p-4 md:flex">
      {view.map((v, idx) => (
        <li
          key={v.key}
          aria-current={v.active ? "step" : undefined}
          aria-label={label(v)}
          className={`relative flex gap-3 pb-5 last:pb-0 before:absolute before:top-8 before:bottom-0 before:left-[15.5px] before:w-0.5 last:before:hidden ${idx < cur ? "before:bg-safe" : "before:bg-slate-200"}`}
        >
          <Disc v={v} size="size-8" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className={`text-sm font-semibold ${v.danger ? "text-danger" : v.tone === "idle" ? "text-muted-foreground" : "text-slate-950"}`}>{v.label}</span>
              <span className={`text-xs font-medium tabular-nums ${STATE[v.tone]}`}>{v.state}{v.when ? ` · ${v.when}` : ""}</span>
            </div>
            <p className={`text-xs ${v.tone === "idle" ? "text-muted-foreground/80" : "text-muted-foreground"}`}>{v.note}</p>
          </div>
        </li>
      ))}
    </ol>
    <div className="flex flex-col gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/50 px-3 py-3 md:hidden">
      <ol aria-label="Tahapan proses pengiriman" className="grid grid-cols-4">
        {view.map((v, idx) => (
          <li
            key={v.key}
            aria-current={v.active ? "step" : undefined}
            aria-label={label(v)}
            className={`relative flex flex-col items-center gap-1.5 text-center before:absolute before:top-4 before:right-1/2 before:-left-1/2 before:h-0.5 first:before:hidden ${idx <= cur ? "before:bg-safe" : "before:bg-slate-200"}`}
          >
            <Disc v={v} size="size-8" />
            <span className={`text-xs leading-tight font-medium ${v.danger ? "text-danger" : v.tone === "idle" ? "text-muted-foreground" : "text-slate-900"}`}>{v.label}</span>
          </li>
        ))}
      </ol>
      {current ? (
        <p className="border-t border-slate-200/80 pt-2.5 text-xs text-muted-foreground">
          <span className={`font-semibold ${STATE[current.tone]}`}>{current.label}</span>
          {current.when ? <span className="tabular-nums"> · {current.when}</span> : null} — {current.note}
        </p>
      ) : null}
    </div>
    </>
  )
}

/** Runs one action and re-reads the shipment after it, whatever the outcome: a failed action may still have moved it. */
type Act = (fn: () => Promise<unknown>, okText?: string) => Promise<boolean>

/**
 * Folded `Batalkan…` link, then a reason and the two actions: void the counter payment, cancel the INV. While a
 * cancellation is unresolved it stays open: cancelling again reads the order back at Mengantar and finishes it.
 * The server lets a Kasir void only within their own shift: a payment taken without one is the owner's to void, and the
 * Kasir reads that instead of buttons that are always refused. `leftDesk`: the courier cancelled a parcel that was
 * already handed over, which is never cancelled here.
 */
function CancelSection({ s, owner, receipts, pending, act, leftDesk = false }: { s: Detail["shipment"]; owner: boolean; receipts: Detail["receipts"]; pending: boolean; act: Act; leftDesk?: boolean }) {
  const paid = s.counter_payment_status === "paid"
  const payment = paid ? receipts.findLast((r) => r.event === "mark_paid" && !receipts.some((x) => x.voids_receipt_id === r.id)) : undefined
  const ownerVoids = !owner && !!payment && !payment.shift_id
  const unissued = s.dispatch_state === "draft" || s.dispatch_state === "failed"
  const [reason, setReason] = useState("")
  const [confirmKind, setConfirmKind] = useState<"void" | "cancel" | null>(null)
  const unknown = s.dispatch_state === "cancel_unknown"
  const [asked, setCancelOpen] = useState(false)
  const cancelOpen = asked || unknown
  const canVoid = paid && !ownerVoids
  // An unknown cancel is only read back, paid or not: a Kasir may always finish that.
  const canCancel = !leftDesk && (!ownerVoids || unknown)
  // `Tutup` removes the focused button: focus goes back to the folded link (codex R1).
  const refocusCancel = useRef(false)
  const cancelLinkRef = useCallback((el: HTMLButtonElement | null) => {
    if (el && refocusCancel.current) {
      refocusCancel.current = false
      el.focus()
    }
  }, [])
  const run: Act = async (fn, okText) => {
    const ok = await act(fn, okText)
    if (ok) setReason("")
    return ok
  }
  if (leftDesk && !paid) return null
  return (
    <>
      {!cancelOpen ? (
        // DEC-260 §1.7: the risky action stays folded behind a text link until asked for.
        <div className="border-t pt-3">
          <button ref={cancelLinkRef} type="button" onClick={() => setCancelOpen(true)} className="min-h-11 text-sm font-medium text-danger underline underline-offset-2 md:min-h-0">
            {!paid ? "Batalkan kiriman…" : leftDesk ? "Batalkan pembayaran…" : "Batalkan kiriman atau pembayaran…"}
          </button>
        </div>
      ) : null}
      {cancelOpen ? (
        <div className="flex flex-col gap-2 border-t pt-4">
          {ownerVoids ? <p className="text-base md:text-sm">Hanya pemilik gerai yang bisa membatalkan pembayaran ini. Minta pemilik membuka INV ini lalu menekan Batalkan Pembayaran.</p> : null}
          {canVoid || canCancel ? (
            <Field>
              <FieldLabel htmlFor="alasan-batal">Alasan pembatalan</FieldLabel>
              <Input id="alasan-batal" autoFocus={asked} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Contoh: pengirim batal kirim" />
              <FieldDescription>Minimal 3 karakter untuk mengaktifkan tombol pembatalan.</FieldDescription>
            </Field>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {canVoid ? (
              <Button variant="outline" disabled={pending || reason.trim().length < 3} onClick={() => setConfirmKind("void")}>
                Batalkan Pembayaran
              </Button>
            ) : null}
            {canCancel ? <Button variant="destructive" disabled={pending || reason.trim().length < 3} onClick={() => setConfirmKind("cancel")}>{unknown ? "Periksa & Lanjutkan Pembatalan" : "Batalkan Kiriman"}</Button> : null}
            {unknown ? null : <Button variant="ghost" autoFocus={!canVoid && !canCancel} disabled={pending} onClick={() => { setCancelOpen(false); setReason(""); refocusCancel.current = true }}>Tutup</Button>}
          </div>
        </div>
      ) : null}
      <AlertDialog open={confirmKind !== null} onOpenChange={(o) => !o && !pending && setConfirmKind(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmKind === "void" ? "Batalkan pembayaran loket?" : unknown ? `Lanjutkan pembatalan INV ${s.slug.toUpperCase()}?` : `Batalkan kiriman INV ${s.slug.toUpperCase()}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmKind === "void"
                ? `Pembayaran INV ${s.slug.toUpperCase()} akan dibatalkan dengan alasan “${reason.trim()}”. Uang ${rp(s.counter_due_idr)} yang sudah diterima gerai dikembalikan ke pengirim atau diperhitungkan di pembayaran barunya; jangan ditagih dua kali.`
                : unknown
                  ? `Hasil pembatalan INV ${s.slug.toUpperCase()} diperiksa lagi di Mengantar. Bila perlu, permintaan batal dikirim ulang. Alasan: “${reason.trim()}”.`
                  : unissued
                  ? `Kiriman INV ${s.slug.toUpperCase()} belum terbit dan akan ditutup. Alasan: “${reason.trim()}”.`
                  : `Kiriman INV ${s.slug.toUpperCase()} akan dibatalkan di Mengantar dan tidak dapat diterbitkan ulang dengan resi yang sama. Alasan: “${reason.trim()}”.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Kembali</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={() => {
                const kind = confirmKind
                setConfirmKind(null)
                if (kind === "void") {
                  void run(async () => {
                    const res = await fetch(`/api/app/shipments/${s.slug}/payment`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": newKey() }, body: JSON.stringify({ op: "void_payment", reason }) })
                    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: { code: string; message: string; field_errors: Record<string, string> } } | null
                    if (!j?.ok) throw new ApiError(res.status, j?.error ?? { code: "UNKNOWN", message: "Pembatalan pembayaran gagal.", field_errors: {} })
                  }, "Pembayaran berhasil dibatalkan.")
                } else if (kind === "cancel") {
                  void run(() => api(`/shipments/${s.slug}/cancel`, { body: { reason } }), "Kiriman berhasil dibatalkan.")
                }
              }}
            >
              {confirmKind === "void" ? "Ya, Batalkan Pembayaran" : unknown ? "Ya, Lanjutkan" : "Ya, Batalkan Kiriman"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function IssuedView({ d, owner, reload }: { d: Detail; owner: boolean; reload: () => void }) {
  const s = d.shipment
  const w = useWorkspace()
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [payMethod, setPayMethod] = useState<"qris" | "tunai" | "transfer">("qris")
  const [payCash, setPayCash] = useState("")
  const [payErr, setPayErr] = useState<string | null>(null)
  const [payKey, setPayKey] = useState(newKey)
  const payCashNum = Number(payCash.replace(/\D/g, ""))
  // The payment was recorded or voided, whether its answer arrived or not: that attempt is over. Its dialog must not come
  // back after a void, and its key must never be sent again, also when the dialog was closed before the re-read came.
  const [seenPay, setSeenPay] = useState(s.counter_payment_status)
  if (seenPay !== s.counter_payment_status) {
    setSeenPay(s.counter_payment_status)
    setPayOpen(false)
    setPayErr(null)
    setPayKey(newKey())
  }

  const act: Act = async (fn, okText) => {
    if (pending) return false
    setPending(true)
    setMsg(null)
    try {
      await fn()
      if (okText) setMsg({ tone: "safe", text: okText })
      return true
    } catch (err) {
      setMsg({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal. Coba lagi." })
      return false
    } finally {
      setPending(false)
      reload()
    }
  }
  /** Reads the issue back. Only a resi is good news; any other state is explained by the panel the re-read brings. */
  const reconcile = () =>
    act(async () => {
      const r = await api<{ state: string }>(`/shipments/${s.slug}/reconcile`, { body: {} })
      if (r.state === "issued") setMsg({ tone: "safe", text: "Pemeriksaan selesai: resi sudah terbit." })
    })
  async function syncNow() {
    if (syncing) return
    setSyncing(true)
    setMsg(null)
    try {
      const r = await api<{ synced: boolean; changed: boolean; status: string; eventsAdded: number; note?: string }>(`/shipments/${s.slug}/sync`, { body: {} })
      if (!r.synced) setMsg({ tone: "danger", text: r.note ?? "Sinkronisasi status ke Mengantar belum berhasil." })
      else if (r.changed || r.eventsAdded > 0) setMsg({ tone: "safe", text: `Status disinkronkan dari Mengantar: ${statusLabel(r.status)} (${r.eventsAdded} kabar baru).` })
      else setMsg({ tone: "safe", text: r.note ?? `Status terbaru di Mengantar: ${statusLabel(r.status)}.` })
    } catch (err) {
      setMsg({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal menyinkronkan status dari Mengantar." })
    } finally {
      setSyncing(false)
      reload()
    }
  }
  async function confirmPay() {
    if (pending) return
    setPending(true)
    setPayErr(null)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/shipments/${s.slug}/payment`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "idempotency-key": payKey },
        body: JSON.stringify({ method: payMethod, cashReceivedIdr: payMethod === "tunai" ? payCashNum : undefined }),
      })
      const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
      if (!j?.ok) {
        setPayErr(j?.error?.message ?? "Pembayaran gagal dicatat.")
        return
      }
      setPayOpen(false)
      setPayCash("")
      setPayKey(newKey())
      setMsg({ tone: "safe", text: `INV ${s.slug.toUpperCase()} ditandai lunas (${METHOD_NAME[payMethod] ?? payMethod}).` })
    } catch {
      setPayErr("Koneksi terputus saat mencatat pembayaran.")
    } finally {
      setPending(false)
      reload()
    }
  }
  function copyAwb() {
    if (!s.awb_number) return
    navigator.clipboard?.writeText(s.awb_number)?.then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      },
      () => undefined,
    )
  }

  let printedSenderName: string | null = null
  let printedSenderPhone: string | null = null
  if (s.mask_snapshot_json) {
    try {
      const snap = JSON.parse(s.mask_snapshot_json) as { sender?: { name?: string; phone?: string } }
      printedSenderName = snap.sender?.name ?? null
      printedSenderPhone = snap.sender?.phone ?? null
    } catch {
      // ignore invalid JSON
    }
  }
  const isRts = s.status.startsWith("rts_") || s.status === "provider_returned"
  const isIssue = s.status === "undelivery_hold" || s.status === "lost" || !!s.provider_status_conflict_at
  const events = d.events ?? []
  // The courier cancelled an INV we issued: no label (the server's own rule, which reads the courier's status: after
  // Meja Retur the shown one is the return's), and a next step per state. Once the parcel left the desk, also when it
  // came back, the server never cancels it.
  const courierCancelled = s.dispatch_state === "issued" && s.provider_status === "cancelled"
  const leftDesk = courierCancelled && (s.custody_stage ?? "none") !== "none"
  const cancelNotice = d.cancel_refused
    ? "Mengantar tidak bisa menghapus kiriman ini. Buat Tiket untuk menanyakannya."
    : leftDesk
    ? s.custody_stage !== "handed_to_courier"
      ? null
      : "Ekspedisi membatalkan kiriman ini setelah paket diserahkan. Minta paket kembali ke kurir dan tanyakan ongkirnya ke Mengantar lewat Buat Tiket. Saat paket tiba, pindai di Meja Retur."
    : courierCancelled && s.counter_payment_status === "paid"
      ? owner
        ? "Ekspedisi membatalkan kiriman ini. Batalkan pembayaran dan kembalikan uang pelanggan, lalu tekan Batalkan Kiriman."
        : "Ekspedisi membatalkan kiriman ini. Minta pemilik gerai membatalkan pembayaran lebih dulu."
      : d.courier_cancelled
        ? courierCancelledText(owner && s.cod_fee_mode === "none")
        : null
  const ret = d.return_intake ?? null

  return (
    <div className="grid gap-4 md:gap-5 lg:grid-cols-[3fr_2fr]">
      <div className="flex flex-col gap-4 md:gap-5">
        <Panel className="flex flex-col gap-4">
          {s.dispatch_state === "issued" ? (
            <>
              <div className="flex items-center justify-between gap-2">
                {statusTone(s.dispatch_state, s.status) === "danger" ? (
                  <p className="flex items-center gap-2 text-sm font-semibold md:text-base text-danger">
                    <AlertTriangleIcon aria-hidden className="size-5" /> {statusLabel(s.status)}
                  </p>
                ) : statusTone(s.dispatch_state, s.status) === "muted" ? (
                  // Issued, then cancelled at the courier: neutral, and no "Resi terbit" beside "Dibatalkan".
                  <p className="flex items-center gap-2 text-sm font-semibold md:text-base text-muted-foreground">
                    <PackageIcon aria-hidden className="size-5" /> {statusLabel(s.status)}
                  </p>
                ) : (
                  <p className="flex items-center gap-2 text-sm font-semibold md:text-base text-safe">
                    <CheckCircle2Icon aria-hidden className="size-5" /> Resi terbit · {statusLabel(s.status)}
                  </p>
                )}
                <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={syncing ? "Menyinkronkan…" : "Sinkronkan Status"} onClick={syncNow} disabled={syncing}>
                  <RefreshCwIcon aria-hidden className={syncing ? "animate-spin" : ""} /> {syncing ? "Menyinkronkan…" : <>Sinkronkan<span className="max-md:hidden"> Status</span></>}
                </Button>
              </div>
              {cancelNotice ? (
                <p role="status" className="rounded-lg border-l-4 border-warn bg-warn-bg px-4 py-3 text-base md:text-sm font-medium">{cancelNotice}</p>
              ) : (
                <ShipmentProgress returnElsewhere={d.return_elsewhere || (s.status === "provider_returned" && !!s.return_closed_elsewhere_at)} dispatchState={s.dispatch_state} status={s.status} events={events} createdAt={s.created_at ? Number(s.created_at) : null} courier={courierLabel(s.courier_code)} />
              )}
              {/* Owner 2026-12-09 (iPhone): the facts are one list of rows — caption and value at the left edge, the
                  row's one action at the right edge, hairlines between — instead of loose wrapped lines. */}
              <div className="divide-y rounded-lg border px-3">
                <Fact
                  caption={`Resi · ${courierLabel(s.courier_code)}`}
                  action={s.awb_number ? (
                    <Button type="button" variant="outline" size="sm" onClick={copyAwb}>
                      {copied ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Resi</>}
                    </Button>
                  ) : null}
                >
                  <strong className="font-mono break-all tabular-nums">{s.awb_number}</strong>
                  {s.sorting_code ? <span className="block text-sm font-normal text-muted-foreground md:text-xs">Kode sortir {String(s.sorting_code)}</span> : null}
                </Fact>
                <Fact
                  caption="Pembayaran loket"
                  action={s.counter_payment_status === "unpaid" ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => { setPayErr(null); setPayCash(""); setPayOpen(true) }}>
                      Tandai Lunas
                    </Button>
                  ) : s.counter_payment_status === "paid" && (courierCancelled || Number(s.print_count ?? 0) > 0) ? <ProofButton slug={s.slug} /> : null}
                >
                  <StatusBadge tone={s.counter_payment_status === "paid" ? "safe" : s.counter_payment_status === "unpaid" ? "warn" : "muted"}>
                    {s.counter_payment_status === "paid"
                      ? `Lunas${s.counter_payment_method ? ` · ${METHOD_NAME[String(s.counter_payment_method)] ?? String(s.counter_payment_method)}` : ""}`
                      : s.counter_payment_status === "unpaid"
                        ? "Belum dibayar"
                        : "Tanpa tagihan loket"}
                  </StatusBadge>
                </Fact>
                {s.pickup_batch_id ? (
                  <SuratJalan
                    slug={s.slug}
                    batch={s.pickup_batch_id}
                    canUndo={owner && s.custody_stage === "handed_to_courier" && s.provider_status === "ready_for_pickup"}
                    onUndone={() => {
                      setMsg({ tone: "safe", text: "Serah terima paket ini dibatalkan. Paket bisa dipindai lagi ke Surat Jalan baru." })
                      reload()
                    }}
                  />
                ) : null}
                {s.provider_status === "delivered" ? <DeliveryProofs slug={s.slug} /> : null}
                {s.awb_number && s.status !== "cancelled" ? (
                  <Fact
                    caption="Bukti untuk pengirim"
                    action={
                      <AnchorButton variant="outline" size="sm" href={shareProofUrl({ slug: s.slug, courierCode: s.courier_code, awb: s.awb_number, dueIdr: s.counter_due_idr, paymentStatus: s.counter_payment_status, preset: s.mask_preset, senderPhone: d.sender?.true_phone ?? null, miniSiteHost: w.tenant.miniSiteHost })} target="_blank" rel="noopener noreferrer">
                        <MessageCircleIcon aria-hidden /> Kirim Bukti via WA
                      </AnchorButton>
                    }
                  >
                    {d.sender?.true_phone ? "Ke nomor pengirim" : "Pilih chat"}
                  </Fact>
                ) : null}
                {s.mask_preset && s.mask_preset !== "standar_gerai" ? <Reveal slug={s.slug} preset={s.mask_preset} /> : null}
              </div>
              {isRts || isIssue ? (
                <div className="flex flex-wrap items-center gap-2">
                  {isRts ? (
                    <LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "retur" } as never}>
                      <RotateCcwIcon aria-hidden data-icon="inline-start" /> Buka Meja Retur
                    </LinkButton>
                  ) : null}
                  {isIssue ? (
                    <LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "kendala" } as never}>
                      <AlertTriangleIcon aria-hidden data-icon="inline-start" /> Buka Kendala &amp; Klaim
                    </LinkButton>
                  ) : null}
                </div>
              ) : null}
              {["buyer_bears_fee", "sender_bears_fee", "cod_all_in"].includes(s.cod_fee_mode) ? <CodPayout d={d} owner={owner} reload={reload} /> : null}
              {/* DEC-260 (TASK-725): on phones `Cetak Label` is the page's one commit bar at the bottom (over the bottom
                  navigation, like the /kasir bar); on desktop it stays in place. */}
              {courierCancelled ? null : (
                <div data-commit-bar className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-slate-200/80 max-md:bg-white/95 max-md:px-3 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:backdrop-blur">
                  <PrintDrawer slug={s.slug} printCount={Number(s.print_count ?? 0)} firstPrintedAt={(s.first_printed_at as number | null) ?? null} onPrinted={reload} />
                </div>
              )}
              {owner && w.hints.sandboxTools ? <SimulateStatus slug={s.slug} reload={reload} /> : null}
            </>
          ) : s.dispatch_state === "provider_unpaid_hold" ? (
            <div className="flex flex-col gap-3 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><AlertTriangleIcon aria-hidden className="size-4 shrink-0" /> {d.cause === "balance" ? STATE_LABEL.provider_unpaid_hold : d.cause === "awb_pending" ? "Menunggu nomor resi" : STATE_LABEL.reconciliation_needed}</p>
              <p className="text-base md:text-sm">{d.cause === "balance" && !owner ? "Beri tahu pemilik gerai. " : ""}{d.cause_message} Label belum bisa dicetak.</p>
              {d.cause === "balance" ? <BalanceAdvice held owner={owner} sufficient={d.preflight?.balance_sufficient} balance={d.preflight} debitIdr={d.preflight?.estimated_debit_idr} /> : null}
              {/* A COD order has nothing to pay: the next automatic check moves it on. */}
              {s.cod_fee_mode !== "none" ? <div><Button variant="outline" onClick={reload} disabled={pending}><RefreshCwIcon aria-hidden /> Muat Ulang Status</Button></div> : <div><Button onClick={() => act(() => api(`/shipments/${s.slug}/pay-unpaid`, { body: {} }), "Pembayaran ke Mengantar berhasil dan resi diterbitkan.")} disabled={pending}>{pending ? "Memproses…" : d.cause === "balance" ? "Bayar ke Mengantar & Terbitkan Resi" : "Periksa Lagi ke Mengantar"}</Button></div>}
            </div>
          ) : s.dispatch_state === "cancel_in_flight" ? (
            <div className="flex flex-col gap-3 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><ClockIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.cancel_in_flight}</p>
              <p className="text-base md:text-sm">Pembatalan sedang diproses di Mengantar. <strong>Jangan serahkan paket ini ke kurir dulu.</strong> Tunggu sebentar, lalu muat ulang.</p>
              <div>
                <Button variant="outline" onClick={reload} disabled={pending}><RefreshCwIcon aria-hidden /> Muat Ulang Status</Button>
              </div>
            </div>
          ) : s.dispatch_state === "cancel_unknown" ? (
            // No separate check here: Mengantar's answer is read only by the cancellation itself (`CancelSection` below).
            <div className="flex flex-col gap-2 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><AlertTriangleIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.cancel_unknown}</p>
              <p className="text-base md:text-sm">Mengantar belum memastikan apakah kiriman ini sudah batal. <strong>Jangan serahkan paket ini ke kurir dulu.</strong></p>
            </div>
          ) : s.dispatch_state === "reconciliation_needed" ? (
            <div className="flex flex-col gap-3 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><ClockIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.reconciliation_needed}</p>
              <p className="text-base md:text-sm text-muted-foreground">Status kiriman di Mengantar perlu dipastikan ulang agar tidak terjadi pengiriman ganda.</p>
              <div>
                <Button onClick={reconcile} disabled={pending}>
                  <RefreshCwIcon aria-hidden className={pending ? "animate-spin" : ""} /> {pending ? "Memeriksa…" : "Periksa Status ke Mengantar"}
                </Button>
              </div>
            </div>
          ) : refusedByCourier(s) ? (
            <div className="flex flex-col gap-2 rounded-lg border border-danger/35 bg-danger-bg/50 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-danger md:text-base"><AlertTriangleIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.failed}</p>
              <p className="text-base md:text-sm">{s.dispatch_error ?? "Kurir menolak kiriman ini. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain."}</p>
            </div>
          ) : (
            <ShipmentProgress dispatchState={s.dispatch_state} status={s.status} events={events} createdAt={s.created_at ? Number(s.created_at) : null} courier={courierLabel(s.courier_code)} />
          )}
          {msg ? (
            <p role={msg.tone === "danger" ? "alert" : "status"} className={`border-l-4 py-1 pl-3 text-base md:text-sm font-medium ${msg.tone === "danger" ? "border-danger text-danger" : UNSETTLED.includes(s.dispatch_state) ? "border-border" : "border-safe text-safe"}`}>
              {msg.text}
            </p>
          ) : null}
          {s.dispatch_state !== "cancelled" && s.dispatch_state !== "cancel_in_flight" ? <CancelSection s={s} owner={owner} receipts={d.receipts} pending={pending} act={act} leftDesk={leftDesk} /> : null}
        </Panel>

        <div className="grid gap-4 sm:grid-cols-2">
          <SectionCard
            id="info-pengirim"
            icon={SendIcon} title="Pengirim"
            action={
              d.sender ? (
                <Link to="/kontak/pengirim/$id" params={{ id: d.sender.id }} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline max-md:min-h-11 max-md:text-sm">
                  Riwayat <ExternalLinkIcon aria-hidden className="size-3" />
                </Link>
              ) : null
            }
          >
            {d.sender ? (
              <div className="flex flex-col gap-1 text-sm">
                <p className="flex items-center gap-1.5 font-semibold text-slate-950">
                  <UserIcon aria-hidden className="size-4 text-muted-foreground" />
                  {d.sender.display_brand_name ?? d.sender.true_name}
                </p>
                {d.sender.display_brand_name ? <p className="text-xs text-muted-foreground">Pengirim asli: {d.sender.true_name}</p> : null}
                <p className="text-muted-foreground tabular-nums">{d.sender.true_phone}</p>
                {d.sender.true_area_label ? <p className="text-xs text-muted-foreground">{d.sender.true_area_label}</p> : null}
              </div>
            ) : (
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-semibold text-slate-950">{printedSenderName ?? "Pengirim disamarkan"}</p>
                {printedSenderPhone ? <p className="text-muted-foreground tabular-nums">{printedSenderPhone}</p> : null}
                <p className="text-xs text-muted-foreground">Preset label: {PRESET_LABEL[s.mask_preset] ?? s.mask_preset}. Gunakan “Lihat Pengirim Asli” di atas jika perlu verifikasi.</p>
              </div>
            )}
          </SectionCard>

          <SectionCard
            id="info-penerima"
            icon={MapPinIcon} title="Penerima"
            action={
              d.recipient ? (
                <Link to="/kontak/penerima/$id" params={{ id: d.recipient.id }} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline max-md:min-h-11 max-md:text-sm">
                  Riwayat <ExternalLinkIcon aria-hidden className="size-3" />
                </Link>
              ) : null
            }
          >
            {d.recipient ? (
              <div className="flex flex-col gap-1 text-sm">
                <p className="flex items-center gap-1.5 font-semibold text-slate-950">
                  <UserIcon aria-hidden className="size-4 text-muted-foreground" />
                  {d.recipient.name}
                </p>
                <p className="text-muted-foreground tabular-nums">{d.recipient.phone}</p>
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <MapPinIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {d.recipient.street_address}
                    {d.recipient.subdistrict_name ? `, ${d.recipient.subdistrict_name}` : ""}
                    {d.recipient.postal_code ? ` ${d.recipient.postal_code}` : ""}
                  </span>
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Data penerima belum tercatat.</p>
            )}
          </SectionCard>
        </div>

        {ret ? (
          <SectionCard id="retur" icon={RotateCcwIcon} title="Retur">
            <div className="flex flex-col gap-1 text-base md:text-sm tabular-nums">
              <p>Diterima {fmtWib(ret.intake_at)} WIB · Kondisi {COND_LABEL[ret.condition] ?? ret.condition}</p>
              {ret.note ? <p className="break-words text-muted-foreground">Catatan: {ret.note}</p> : null}
              {ret.has_photo ? <a href={`/api/app/returns/${s.slug}/foto`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-fit items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-6">Lihat foto paket</a> : null}
              {ret.handback_at ? <p className="break-words">Diserahkan {fmtWib(ret.handback_at)} WIB · {ret.handback_method === "code" ? "dengan Kode Ambil" : `tanpa kode, alasan: ${ret.handback_reason ?? "—"}`}</p> : null}
            </div>
          </SectionCard>
        ) : s.status === "provider_returned" && s.return_closed_elsewhere_at ? (
          <SectionCard id="retur" icon={RotateCcwIcon} title="Retur">
            <p className="text-base md:text-sm tabular-nums">Ditutup {fmtWib(Number(s.return_closed_elsewhere_at))} WIB: diterima di alamat retur lain. Jika paketnya tetap tiba di gerai, pindai di Meja Retur.</p>
          </SectionCard>
        ) : null}

        <SectionCard
          id="checkpoint-pengiriman"
          icon={HistoryIcon} title="Riwayat Proses"
          description={s.last_polled_at ? `Sinkron terakhir ${fmtWib(Number(s.last_polled_at))} WIB` : "Riwayat pergerakan paket dari pickup sampai terkirim atau retur"}
        >
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada kabar dari ekspedisi. Klik <strong>Sinkronkan Status</strong> untuk menarik status terbaru dari Mengantar.
            </p>
          ) : (
            <ol className="flex flex-col">
              {events.map((ev, idx) => {
                // Local custody events store their status key as the text: show its label, never the key (AGENTS.md §2).
                const known = (t: string | null) => (t ? STATUS_LABEL[t] ?? t : null)
                // The badge names this event (PICKUP FAILED is "Penjemputan gagal", not the summary "Siap dijemput").
                const event = eventLabel(ev.raw_category, ev.mapped_status)
                const title = known(ev.status_text) || event || known(ev.raw_category) || "Pembaruan status"
                return (
                <li key={`${ev.event_at}-${idx}`} className={TIMELINE_ROW}>
                  <EventIcon category={ev.raw_category} status={ev.mapped_status ?? ev.status_text} latest={idx === 0} />
                  <div className="flex min-w-0 flex-col gap-0.5 pt-0.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {title}
                    </span>
                    {/* History-only categories (no mapped status) still get their Indonesian name, in a neutral tone. */}
                    {event && event !== title ? (
                      <StatusBadge tone={isPickupFailed(ev.raw_category) ? "warn" : ev.mapped_status ? statusTone("issued", ev.mapped_status) : "muted"}>{event}</StatusBadge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {fmtWib(ev.event_at)} WIB · {EVENT_SOURCE[ev.source] ?? ev.source}
                    {!event && ev.raw_category && ev.status_text && ev.raw_category !== ev.status_text ? ` (${known(ev.raw_category)})` : ""}
                  </p>
                  </div>
                </li>
                )
              })}
            </ol>
          )}
        </SectionCard>
      </div>

      <div className="flex flex-col gap-4 md:gap-5">
        <Summary d={d} owner={owner} />
        {/* DEC-275: Mengantar tickets need a resi (courier and resi come from this INV on the server). */}
        {s.dispatch_state === "issued" && s.awb_number ? <ShipmentTicketsCard slug={s.slug} courier={s.courier_code} trackingId={s.awb_number} /> : null}
        {d.receipts.length > 0 ? (
          <SectionCard id="riwayat-bayar" icon={ReceiptIcon} title="Riwayat Pembayaran Loket">
            <ul className="divide-y divide-slate-100 text-sm">
              {d.receipts.map((rc) => {
                const isVoid = rc.event === "void_payment" || rc.event === "void"
                const isPayout = rc.event === "sender_cod_payout"
                const isVoidPayout = rc.event === "void_sender_payout"
                const methodLabel = METHOD_NAME[rc.method] ?? rc.method
                const title = isVoid
                  ? "Pembayaran dibatalkan"
                  : isPayout
                    ? `Pencairan COD · ${methodLabel}`
                    : isVoidPayout
                      ? "Batal Pencairan COD"
                      : `Lunas · ${methodLabel}`
                const tone = isVoid || isVoidPayout ? "text-danger" : isPayout ? "text-primary" : "text-safe"
                const prefix = isVoid || isPayout ? "-" : ""
                return (
                  <li key={rc.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 tabular-nums">
                    <div>
                      <span className="font-medium">{title}</span>
                      <span className="block text-xs text-muted-foreground">{fmtWib(rc.created_at)} WIB</span>
                    </div>
                    <span className={`font-semibold ${tone}`}>
                      {prefix}{rp(rc.amount_idr)}
                    </span>
                    {owner && isPayout && !d.receipts.some((x) => x.voids_receipt_id === rc.id) ? <VoidPayout slug={s.slug} receiptId={rc.id} reload={reload} /> : null}
                  </li>
                )
              })}
            </ul>
          </SectionCard>
        ) : null}
      </div>

      <Dialog open={payOpen && s.counter_payment_status === "unpaid"} onOpenChange={(o) => !o && !pending && setPayOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai Lunas INV {s.slug.toUpperCase()}</DialogTitle>
            <DialogDescription>Pilih metode pembayaran loket sebesar <strong className="tabular-nums">{rp(s.counter_due_idr)}</strong>.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <ToggleGroup value={[payMethod]} onValueChange={(v) => v[0] && setPayMethod(v[0] as typeof payMethod)} variant="outline" aria-label="Metode pembayaran" className="grid w-full grid-cols-3 gap-1.5">
              <ToggleGroupItem value="qris" className="w-full">QRIS</ToggleGroupItem>
              <ToggleGroupItem value="tunai" className="w-full">Tunai</ToggleGroupItem>
              <ToggleGroupItem value="transfer" className="w-full">Transfer</ToggleGroupItem>
            </ToggleGroup>
            {payMethod === "tunai" ? (
              <Field>
                <FieldLabel htmlFor="detail-pay-cash">Uang diterima</FieldLabel>
                <Input id="detail-pay-cash" inputMode="numeric" className="tabular-nums" value={payCash} onChange={(e) => setPayCash(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} />
                {payCashNum >= s.counter_due_idr ? <p className="text-sm font-medium text-safe tabular-nums">Kembalian {rp(payCashNum - s.counter_due_idr)}</p> : <FieldDescription>Minimal {rp(s.counter_due_idr)}.</FieldDescription>}
              </Field>
            ) : null}
            {payErr ? <p role="alert" className="text-sm font-medium text-danger">{payErr}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setPayOpen(false)}>Batal</Button>
            <Button disabled={pending || (payMethod === "tunai" && payCashNum < s.counter_due_idr)} onClick={confirmPay}>{pending ? "Menyimpan…" : "Simpan Lunas"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Sandbox only (DEC-238): Mengantar `POST /order/simulation` moves this order without a real courier update. */
function SimulateStatus({ slug, reload }: { slug: string; reload: () => void }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const go = async (status: "ON DELIVERY" | "DELIVERED" | "RTS") => {
    setPending(true)
    setMsg(null)
    try {
      await api("/dev/simulate-status", { body: { slug, status } })
    } catch (err) {
      setMsg(err instanceof ApiError ? err.body.message : "Simulasi gagal.")
    } finally {
      setPending(false)
      reload()
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
      <p className="text-base md:text-sm font-medium">Simulasi status (sandbox)</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => go("ON DELIVERY")}>Sedang diantar</Button>
        <Button variant="outline" disabled={pending} onClick={() => go("DELIVERED")}>Terkirim</Button>
        <Button variant="outline" disabled={pending} onClick={() => go("RTS")}>Retur</Button>
      </div>
      {msg ? <p role="alert" className="text-base md:text-sm text-danger">{msg}</p> : null}
    </div>
  )
}

/** One row of the issued-shipment facts: caption over value at the left, the row's action at the right. */
function Fact({ caption, action, children }: { caption: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{caption}</p>
        <div className="text-base font-medium md:text-sm">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

type Proof = { kind: "photo" | "video"; url: string; status: string | null; date: number | null }
/**
 * The courier's proof links, read from Mengantar only when asked and kept nowhere (spec 05 §3). Each one names the event
 * it belongs to: Mengantar can also send the photo of a failed delivery, which proves no receipt.
 */
function DeliveryProofs({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "loading" | { error: string } | Proof[]>("idle")
  const load = async () => {
    setState("loading")
    try {
      setState((await api<{ proofs: Proof[] }>(`/shipments/${slug}/proof`, { body: {} })).proofs)
    } catch (e) {
      setState({ error: e instanceof ApiError ? e.body.message : "Bukti belum bisa dimuat." })
    }
  }
  const proofs = Array.isArray(state) ? state : null
  const error = typeof state === "object" && "error" in state ? state.error : null
  return (
    <Fact
      caption="Bukti terima"
      action={proofs ? null : <Button type="button" variant="outline" size="sm" disabled={state === "loading"} onClick={load}>{error ? "Coba Lagi" : "Lihat Bukti Terima"}</Button>}
    >
      <div role="status">
        {state === "idle" ? "Dari ekspedisi" : state === "loading" ? "Memuat bukti…" : error ? <span className="text-danger">{error}</span> : null}
        {proofs && !proofs.length ? "Bukti belum tersedia dari ekspedisi." : null}
        {proofs?.length ? (
          <ul>
            {proofs.map((p, i) => {
              const n = proofs.slice(0, i + 1).filter((x) => x.kind === p.kind).length
              const about = [eventLabel(p.status, mapMengantarCategory(p.status)), p.date ? `${fmtWib(p.date)} WIB` : null].filter(Boolean).join(" · ")
              return (
                <li key={p.url} className="flex flex-wrap items-center gap-x-2">
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-primary underline-offset-4 hover:underline md:min-h-9">
                    {p.kind === "photo" ? "Foto" : "Video"} {n} <ExternalLinkIcon aria-hidden className="size-3.5" />
                  </a>
                  {about ? <span className="text-sm font-normal text-muted-foreground tabular-nums md:text-xs">{about}</span> : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </Fact>
  )
}

function Reveal({ slug, preset }: { slug: string; preset: MaskPreset }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [who, setWho] = useState<{ name: string; phone: string; brand: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  if (who) return <Fact caption="Pengirim asli"><strong>{who.name}</strong> · {who.phone}{who.brand ? ` (toko ${who.brand})` : ""}</Fact>
  if (!open) return <Fact caption="Label" action={<Button variant="outline" size="sm" onClick={() => setOpen(true)}>Lihat Pengirim Asli</Button>}>{PRESET_LABEL[preset]}</Fact>
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending) return
        setPending(true)
        setError(null)
        try {
          setWho(await api(`/shipments/${slug}/reveal-sender`, { body: { reason } }))
        } catch (err) {
          setError(err instanceof ApiError ? err.body.message : "Gagal.")
        } finally {
          setPending(false)
        }
      }}
      className="flex flex-col gap-2 py-3"
      noValidate
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="alasan-buka">Alasan membuka data pengirim asli (dicatat)</FieldLabel>
        <Input id="alasan-buka" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        {error ? <FieldError>{error}</FieldError> : <FieldDescription>Minimal 5 karakter.</FieldDescription>}
      </Field>
      <div className="flex gap-2"><Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Membuka…" : "Buka"}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>Batal</Button></div>
    </form>
  )
}

/** The handover of this INV. `Paket Masih di Gerai` (owner, spec 04 §1.8): signed for, but the courier left it here. */
function SuratJalan({ slug, batch, canUndo, onUndone }: { slug: string; batch: string; canUndo: boolean; onUndone: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Fact caption="Surat Jalan" action={canUndo && !open ? <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Paket Masih di Gerai</Button> : null}>
        <Link to="/kiriman/pickup/$batch" params={{ batch }} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline md:min-h-6">Lihat bukti serah terima</Link>
      </Fact>
      {canUndo && open ? (
        <ReasonForm
          title="Paket masih di gerai"
          label="Alasan paket masih di gerai (dicatat)"
          hint="Hanya serah terima paket ini yang dibatalkan; paketnya kembali ke antrean Pickup. Status dan jadwal jemput di Mengantar tidak berubah."
          submitLabel="Ya, Batalkan Serah Terima"
          onSubmit={(reason) => api(`/shipments/${slug}/still-here`, { body: { reason } }).then(onUndone)}
          onCancel={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

/** Owner-only reversal of one recorded sender payout (spec 03 §1.2, `void_sender_payout`); corrects the record only. */
function VoidPayout({ slug, receiptId, reload }: { slug: string; receiptId: string; reload: () => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [key] = useState(newKey)
  if (!open) return <div className="w-full"><Button variant="outline" size="sm" className="max-md:h-11" onClick={() => setOpen(true)}>Batalkan pencairan</Button></div>
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending || reason.trim().length < 5) return
        setPending(true)
        setError(null)
        try {
          const res = await fetch(`/api/app/shipments/${slug}/cod-payout`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ op: "void", receiptId, reason: reason.trim() }) })
          const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
          if (!j?.ok) setError(j?.error?.message ?? "Pembatalan pencairan gagal dicatat.")
        } catch {
          setError("Koneksi terputus saat membatalkan pencairan. Coba lagi.")
        } finally {
          setPending(false)
          reload()
        }
      }}
      className="flex w-full flex-col gap-2"
      noValidate
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={`batal-cair-${receiptId}`}>Alasan membatalkan pencairan (dicatat)</FieldLabel>
        <Input id={`batal-cair-${receiptId}`} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        {error ? <FieldError>{error}</FieldError> : <FieldDescription>Minimal 5 karakter. Hanya catatan gerai yang dikoreksi; uang yang sudah diserahkan tidak ikut kembali.</FieldDescription>}
      </Field>
      <div className="flex gap-2"><Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : "Ya, Batalkan Pencairan"}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>Kembali</Button></div>
    </form>
  )
}

function CodPayout({ d, owner, reload }: { d: Detail; owner: boolean; reload: () => void }) {
  const s = d.shipment
  const payable = Number(s.sender_cod_payable_idr ?? 0)
  const paid = Number((s as Record<string, unknown>).sender_cod_paid_idr ?? 0)
  const settled = (s as Record<string, unknown>).cod_credit_settled === true
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState<"tunai" | "transfer">("tunai")
  const [override, setOverride] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [key, setKey] = useState(newKey)
  const remaining = payable - paid
  const canPay = settled || owner
  async function pay() {
    if (pending || !canPay) return
    setPending(true)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/shipments/${s.slug}/cod-payout`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ amountIdr: Number(amount.replace(/\D/g, "")), method, override: settled ? undefined : override }) })
      const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
      if (!j?.ok) setMsg(j?.error?.message ?? "Pencairan COD gagal dicatat.")
      else {
        // A partial payout is done: the next one is a new money event with its own key.
        setKey(newKey())
        setAmount("")
        setOverride("")
      }
    } catch {
      setMsg("Koneksi terputus saat mencatat pencairan COD. Coba lagi.")
    } finally {
      setPending(false)
      reload()
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <p className="text-base md:text-sm font-medium tabular-nums">Hak COD pengirim {rp(payable)} · sudah dibayar {rp(paid)} · sisa {rp(remaining)}</p>
      {remaining > 0 ? (
        <>
          {!settled ? <p className="text-base md:text-sm text-muted-foreground">Dana COD belum masuk ke saldo Mengantar.{owner ? " Pemilik bisa bayar lebih dulu dengan alasan." : " Hanya pemilik gerai yang dapat mencairkan sebelum dana masuk."}</p> : null}
          {canPay ? (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <Field><FieldLabel htmlFor="cair">Nominal pencairan</FieldLabel><Input id="cair" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} className="w-40 tabular-nums" /></Field>
                <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as "tunai" | "transfer")} variant="outline" aria-label="Cara pencairan">
                  <ToggleGroupItem value="tunai">Tunai</ToggleGroupItem>
                  <ToggleGroupItem value="transfer">Transfer</ToggleGroupItem>
                </ToggleGroup>
              </div>
              {!settled && owner ? <Field><FieldLabel htmlFor="lebih-dulu">Alasan bayar sebelum cair</FieldLabel><Input id="lebih-dulu" value={override} onChange={(e) => setOverride(e.target.value)} maxLength={200} /></Field> : null}
              <div><Button variant="outline" onClick={pay} disabled={pending || !amount || (!settled && override.trim().length < 5)}>{pending ? "Memproses…" : "Cairkan ke Pengirim"}</Button></div>
            </>
          ) : null}
        </>
      ) : null}
      {msg ? <p role="alert" className="text-base md:text-sm text-danger">{msg}</p> : null}
    </div>
  )
}
