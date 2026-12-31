import { useNavigate, useSearch } from "@tanstack/react-router"
import { MapPinnedIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Panel, StickyActionBar } from "../../components/admin/page"
import { FormAlert } from "../../components/auth/auth-card"
import { AreaPicker } from "../../components/area-picker"
import { PresetPicker, type MaskPreset } from "../../components/masking/preset-picker"
import { Button } from "../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Textarea } from "../../components/ui/textarea"
import { useIsMobile, useIsTablet } from "../../hooks/use-mobile"
import { api, ApiError } from "../../lib/api"
import { rawParam } from "../../lib/utils"
import { PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import type { Contact } from "../kiriman/detail"
import { CustomerDisplayButton, useCustomerDisplay, type DisplayInput } from "./display-dialog"
import { IssuedPanel, KasirProgress } from "./issued-panel"
import { PartyStep, RecentInv } from "./party-step"
import { PickupChip } from "./pickup-chip"
import { CourierResults, PackageFields, StepTitle, rp, useQuoteForm, type Mode, type QuoteCard, type QuoteInitial, type QuoteRequest } from "./quote-panel"
import { ScanBox } from "./scan-box"
import { SummaryPanel } from "./summary-panel"
import { type Claim, type Method, type Recipient, type Cause, type Issued, type Cash, newKey, amountsOf, cashOf, contentReady, paymentUnknown, issueUnknown, mayBeIssued, NO_BOOKING } from "./types"

export function KasirPage() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const navigate = useNavigate()
  // The claim and the round live outside the screen: `Buat Kiriman` / a scanned QR remount a fresh screen while the
  // customer display (TASK-701) keeps its pairing and channel here.
  const [claim, setClaim] = useState<Claim | null>(null)
  const [round, setRound] = useState(0)
  // What a new round starts from. The address is cleared too, but the router commits that after the fresh screen has
  // mounted, so the screen must not read the previous `Cek Ongkir Cepat` parameters from it.
  const [prefill, setPrefill] = useState<Record<string, unknown> | null>(null)
  // Set by the screen while a payment, an issue or a first print is unfinished: the sidebar's `Kiriman Satuan` then
  // keeps the screen (a blank form would hide a paid INV and invite a second payment and a second order).
  const busyRef = useRef(false)
  const [displayInput, setDisplayInput] = useState<DisplayInput>({ kind: "idle" })
  const display = useCustomerDisplay(w.tenant.slug, displayInput)
  const displayButton = <CustomerDisplayButton display={display} owner={owner} />
  /** `senderId`: `Tambah Paket Pengirim Ini` starts the next round with the same sender (the `?pengirim=` prefill). */
  const reset = useCallback((senderId?: string) => {
    const next = senderId ? { pengirim: senderId } : {}
    void navigate({ to: "/kasir", search: next as never, replace: true })
    setPrefill(next)
    setClaim(null)
    setRound((n) => n + 1)
  }, [navigate])
  useEffect(() => {
    const onKasirReset = () => {
      if (busyRef.current) {
        toast.error("Selesaikan kiriman ini dulu: tunggu resi terbit lalu cetak label.")
        return
      }
      reset()
    }
    window.addEventListener("gx:kasir-reset", onKasirReset)
    return () => window.removeEventListener("gx:kasir-reset", onKasirReset)
  }, [reset])
  return (
    <KasirScreen
      key={`${claim?.slug ?? "baru"}-${round}`}
      claim={claim}
      prefill={prefill}
      displayButton={displayButton}
      onDisplay={setDisplayInput}
      onClaim={(c) => {
        // `?qr=` follows the pre-booking on screen: a refresh must never bring back the one opened before it.
        if (![null, c.slug].includes(rawParam("qr"))) void navigate({ to: "/kasir", search: { qr: c.slug } as never, replace: true })
        setClaim(c)
        setRound((n) => n + 1)
      }}
      onReset={reset}
      busyRef={busyRef}
    />
  )
}

function KasirScreen({ claim, prefill, displayButton, onDisplay, onClaim, onReset, busyRef }: { claim: Claim | null; prefill: Record<string, unknown> | null; displayButton: ReactNode; onDisplay: (d: DisplayInput) => void; onClaim: (c: Claim) => void; onReset: (senderId?: string) => void; busyRef: { current: boolean } }) {
  // Contact forms open right now (TASK-725): checkout waits until each is saved or cancelled.
  const [addingParty, setAddingParty] = useState<ReadonlySet<string>>(new Set())
  const markAdding = useCallback((kind: string, on: boolean) => {
    setAddingParty((cur) => {
      if (cur.has(kind) === on) return cur
      const next = new Set(cur)
      if (on) next.add(kind)
      else next.delete(kind)
      return next
    })
  }, [])
  const phone = useIsMobile()
  const tablet = useIsTablet()
  const bar = phone || tablet
  const w = useWorkspace()
  const owner = isOwner(w)
  const address = useSearch({ strict: false }) as Record<string, unknown>
  const search = prefill ?? address
  // `Buat Kiriman dari Tarif Ini` (Cek Ongkir Cepat) prefills the form and preselects the service (once).
  const q = (k: string) => (search[k] === undefined ? undefined : String(search[k]))
  const fromQuick: QuoteInitial | undefined = q("tujuan")
    ? {
        area: { id: q("tujuan")!, label: q("wilayah") ?? "", postalCode: null },
        gram: Number(q("berat")) || 1000,
        codGoodsIdr: Number(q("cod")) || 0,
        mode: (q("mode") as Mode | undefined) ?? "none",
        declaredValueIdr: Number(q("nilai")) || 0,
        dangerousGoods: q("dg") === "1",
        // A malformed link (`?dim=10x20`) carries no dimensions rather than NaN ones.
        dims: ((d) => (d.length === 3 && d.every((n) => Number.isFinite(n) && n > 0) ? { l: d[0]!, w: d[1]!, h: d[2]! } : null))((q("dim") ?? "").split("x").map(Number)),
        packingName: q("packing") ?? "",
        serviceFee: q("biaya") !== "0",
      }
    : undefined
  const preselect = useRef<string | undefined>(!claim ? q("layanan") : undefined)
  const [sel, setSel] = useState<{ req: QuoteRequest; card: QuoteCard } | null>(null)
  const [sender, setSender] = useState<Contact | null>(null)
  const [recipient, setRecipient] = useState<Contact | null>(null)
  const [claimLoadError, setClaimLoadError] = useState<string | null>(null)
  const [content, setContent] = useState(claim?.content ?? "")
  const [qty, setQty] = useState("1")
  const [note, setNote] = useState("")
  const [preset, setPreset] = useState<MaskPreset>("standar_gerai")
  const [method, setMethod] = useState<Method>("qris")
  const [cash, setCash] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // The INV this screen froze (kept across a failed attempt so a retry never allocates twice).
  // `card` is the server's frozen card: once an INV exists it is the only source of the amounts on screen and paid.
  // `sent`: a payment or an issue request went out and no answer says yet what became of it.
  const [frozen, setFrozen] = useState<{ slug: string; sig: string; paid: boolean; sent: boolean; payKey: string; card: QuoteCard; cash: Cash | null } | null>(null)
  const [issued, setIssued] = useState<Issued | null>(null)
  const [prints, setPrints] = useState(0)
  const unfinished = pending || (!!(frozen?.paid || frozen?.sent) && !issued) || (!!issued && prints === 0)
  useEffect(() => {
    busyRef.current = unfinished
    return () => void (busyRef.current = false)
  }, [busyRef, unfinished])
  // Labels the customer display shows (TASK-701): destination area and packing name from the quote form.
  const [form, setForm] = useState<{ areaLabel: string | null; packingName: string }>({ areaLabel: null, packingName: "" })
  // Sol R1-1: every invalidation (an edit that stales the quote, another recipient, `Ganti`) bumps this; a freeze
  // answer that arrives after it never republishes the checkout (no `setFrozen` / `setSel` from a superseded press).
  const checkoutGen = useRef(0)
  const invalidate = () => {
    checkoutGen.current++
    setSel(null)
  }
  const initial = claim ? { area: { id: claim.destination.id, label: claim.destination.label, postalCode: null }, gram: claim.weightGram, codGoodsIdr: claim.codGoodsIdr } : fromQuick
  const f = useQuoteForm(initial, {
    auto: true,
    onStale: invalidate,
    onForm: setForm,
    onQuoted: (req, cards) => {
      const want = preselect.current
      preselect.current = undefined
      const keep = want ? cards.find((c) => c.available && c.serviceCode === want) : undefined
      setSel(keep ? { req, card: frozen && frozen.sig === JSON.stringify([req, keep.serviceCode]) ? frozen.card : keep } : null)
    },
  })
  // The statement is wider for a parcel not declared as dangerous goods, so a tick counts only for the text it was given on.
  const [ackFor, setAckFor] = useState<boolean | null>(null)
  const ack = ackFor === f.dg
  // `Cek kecamatan saja dulu`: a walk-in price check before any recipient (pre-opened from Cek Ongkir Cepat).
  const [areaOnly, setAreaOnly] = useState(!!fromQuick && !claim)

  // A QR pre-booking brings its parties (the content is set where the claim is taken).
  useEffect(() => {
    if (!claim) return
    let alive = true
    Promise.all([
      api<{ item: Contact }>(`/contacts/senders/${claim.senderId}`),
      api<{ item: Contact }>(`/contacts/recipients/${claim.recipientId}`),
    ])
      .then(([s, r]) => {
        if (!alive) return
        setClaimLoadError(null)
        setSender(s.item)
        setRecipient(r.item)
      })
      .catch(() => {
        if (alive) setClaimLoadError("Data pengirim/penerima dari draf QR gagal dimuat. Pilih ulang pengirim dan penerima.")
      })
    return () => {
      alive = false
    }
  }, [claim])
  // One-click prefill from Contact Detail (`/kontak/pengirim/$id` or `/kontak/penerima/$id` → `/kasir?pengirim=...&penerima=...`).
  const prefillSenderId = !claim ? q("pengirim") : undefined
  const prefillRecipientId = !claim ? q("penerima") : undefined
  useEffect(() => {
    if (!prefillSenderId && !prefillRecipientId) return
    let alive = true
    if (prefillSenderId) {
      api<{ item: Contact }>(`/contacts/senders/${encodeURIComponent(prefillSenderId)}`)
        .then((s) => {
          // An erased contact (empty phone) is refused by the server at `/parties`; it is not offered here either.
          if (alive && s.item.true_phone) setSender((cur) => cur ?? s.item)
        })
        .catch(() => undefined)
    }
    if (prefillRecipientId) {
      api<{ item: Contact }>(`/contacts/recipients/${encodeURIComponent(prefillRecipientId)}`)
        .then((r) => {
          if (alive && r.item.phone) {
            setAreaOnly(false)
            setRecipient((cur) => cur ?? r.item)
          }
        })
        .catch(() => undefined)
    }
    return () => {
      alive = false
    }
  }, [prefillSenderId, prefillRecipientId])
  // The chosen recipient's Mengantar area is the quote destination: no second district entry, no area mismatch.
  const recipientArea = (recipient as Recipient | null)?.mengantar_area_id ?? null
  // Choosing another recipient (or `Ganti`) never keeps the previous recipient's district and rates: a recipient without
  // a Mengantar area, or none at all outside the walk-in district mode, empties sections 4 and 5.
  // Sol R2-2: a sender change (picked, added, `Ganti`) also supersedes a press in flight.
  function pickSender(c: Contact | null) {
    checkoutGen.current++
    setPreset("standar_gerai")
    setSender(c)
  }
  function pickRecipient(c: Contact | null) {
    checkoutGen.current++
    if (c) setAreaOnly(false)
    if ((c && !(c as Recipient).mengantar_area_id) || (!c && !areaOnly)) f.clearQuoteDestination()
    setRecipient(c)
  }
  /** Desktop: a pick from a contact list removes the focused row, so focus goes on to the next empty field. */
  function focusNext(picked: "senders" | "recipients") {
    if (bar) return
    const next = picked === "senders" && !recipient ? 'input[aria-label="Cari penerima"]' : picked === "recipients" && !sender ? 'input[aria-label="Cari pengirim"]' : contentReady(content) ? null : "#isi"
    if (next) document.querySelector<HTMLInputElement>(next)?.focus()
  }
  const setArea = f.setArea
  useEffect(() => {
    if (recipient && recipientArea) setArea({ id: recipientArea, label: recipient.subdistrict_name ?? "", postalCode: (recipient as Recipient & { postal_code?: string | null }).postal_code ?? null })
  }, [recipient, recipientArea, setArea])

  const card = sel?.card ?? null
  const due = card?.counterDueIdr ?? 0
  const cod = sel ? sel.req.mode !== "none" : false
  const payNow = due > 0 && method !== "later"
  const cashNum = Number(cash.replace(/\D/g, ""))
  const sig = sel ? JSON.stringify([sel.req, sel.card.serviceCode]) : ""
  const locked = !!frozen && (frozen.paid || !!claim) && frozen.sig !== sig

  // Layar Pelanggan (spec 03 §5.5): only ids and amounts; the server rebuilds the state (and `paid` from the INV).
  const displayInput: DisplayInput = issued
    ? { kind: "paid", slug: issued.slug }
    : card && sel
      ? {
          // Ids, not display text (Sol R1 F1): the server names the service and the area.
          kind: "checkout",
          serviceCode: card.serviceCode,
          eta: card.eta,
          billableWeightGram: card.billedWeightGram,
          destinationAreaId: sel.req.destinationAreaId,
          destinationLabel: form.areaLabel,
          method: due > 0 ? method : null,
          lines: [
            ...(cod ? [] : [{ kind: "ongkir", amountIdr: card.publishShippingIdr }]),
            ...(sel.req.packingIdr ? [{ kind: "packing", amountIdr: sel.req.packingIdr, name: form.packingName }] : []),
            ...(sel.req.serviceFeeIdr ? [{ kind: "layanan", amountIdr: sel.req.serviceFeeIdr }] : []),
          ],
          totalIdr: due,
          codCollectionIdr: cod ? card.codCollectionTotalIdr : null,
          senderPayoutIdr: cod && sel.req.mode !== "dfod" ? card.senderCodPayableIdr : null,
        }
      : { kind: "idle" }
  const displayKey = JSON.stringify(displayInput)
  useEffect(() => {
    onDisplay(JSON.parse(displayKey) as DisplayInput)
  }, [displayKey, onDisplay])

  const priceChanged = (c: QuoteCard) =>
    new ApiError(409, {
      code: "PRICE_CHANGED",
      message: `Ongkir yang terkunci berbeda: bayar di loket ${rp(c.counterDueIdr)}${c.codCollectionTotalIdr ? `, ditagih ke penerima ${rp(c.codCollectionTotalIdr)}, cair ke pengirim ${rp(c.senderCodPayableIdr)}` : ""}. Periksa ringkasan lalu tekan lagi.`,
      field_errors: {},
    })

  async function submit() {
    // A contact form still open (inline on phones) means the card's contact is being replaced: never issue for the old one.
    if (pending || !sel || addingParty.size > 0) return
    setPending(true)
    setErrors({})
    setMsg(null)
    let inv = frozen
    let paying = false
    let issuing = false
    const readInv = (slug: string) => api<{ shipment: { dispatch_state: string; awb_number: string | null; counter_payment_status: string; mask_preset: MaskPreset }; sender: Contact | null; receipts: Parameters<typeof cashOf>[0] }>(`/shipments/${slug}`)
    const gen = checkoutGen.current
    // A press superseded while it waited (the quote went stale, the recipient changed) stops without touching state.
    const superseded = () => {
      if (gen === checkoutGen.current) return false
      setMsg("Data kiriman berubah saat diproses. Periksa ringkasan lalu tekan lagi.")
      return true
    }
    try {
      // Sol R1-1: both parties, and a recipient in the quoted district, before any INV, payment or dispatch. Everything
      // missing is named in one press, and the first gap is brought on screen (the phone's button sits in a fixed bar).
      const gaps: Array<{ at: string; name: string; message: string; field: string; error: string }> = []
      if (!sender) gaps.push({ at: "pihak-senders", name: "pengirim", message: "Pilih pengirim dulu.", field: "senderId", error: "Pilih pengirim." })
      // COD and label masking need a counter-verified WhatsApp: say so before any money is recorded.
      else if (!sender.wa_verified_at && (cod || preset !== "standar_gerai")) {
        gaps.push({ at: "pihak-senders", name: "verifikasi WhatsApp pengirim", message: "Verifikasi WhatsApp pengirim dulu (tombol di kartu pengirim).", field: "senderId", error: "Kiriman COD atau label masking butuh WhatsApp pengirim yang sudah diverifikasi." })
      }
      const toArea = (recipient as Recipient | null)?.mengantar_area_id
      if (!recipient) gaps.push({ at: "pihak-recipients", name: "penerima", message: "Pilih penerima dulu.", field: "recipientId", error: "Pilih penerima." })
      // Sol R2-1: strict — a recipient without a Mengantar district is completed first, never paid for.
      else if (!toArea) gaps.push({ at: "pihak-recipients", name: "kecamatan penerima", message: "Lengkapi kecamatan penerima di Kontak dulu.", field: "recipientId", error: "Penerima ini belum punya kecamatan Mengantar." })
      else if (toArea !== sel.req.destinationAreaId) gaps.push({ at: "pihak-recipients", name: "kecamatan penerima", message: "Kecamatan penerima berbeda dengan tujuan ongkir. Cek ongkir ulang ke kecamatan penerima.", field: "recipientId", error: "Kecamatan penerima berbeda dengan tujuan ongkir." })
      if (!contentReady(content)) gaps.push({ at: "paket-judul", name: "isi paket", message: "Isi paket minimal 3 huruf.", field: "content", error: "Isi paket minimal 3 huruf. Contoh: HP bekas." })
      if (!ack) gaps.push({ at: "ringkasan-judul", name: "pernyataan barang terlarang", message: "Centang pernyataan isi paket dulu.", field: "prohibitedAck", error: "Centang pernyataan isi paket bukan barang terlarang." })
      if (gaps.length) {
        document.getElementById(gaps[0]!.at)?.scrollIntoView({ behavior: "smooth", block: "start" })
        throw new ApiError(422, { code: "NOT_READY", message: gaps.length === 1 ? gaps[0]!.message : `Lengkapi dulu: ${gaps.map((g) => g.name).join(", ")}.`, field_errors: Object.fromEntries(gaps.map((g) => [g.field, g.error])) })
      }
      if (inv?.sent && inv.sig !== sig) {
        // Another courier after a lost answer: never freeze a second INV before this one is known to be unpaid and no order.
        const cur = await readInv(inv.slug)
        const paid = cur.shipment.counter_payment_status === "paid"
        const sent = mayBeIssued(cur.shipment.dispatch_state)
        inv = { ...inv, sent, paid, cash: paid ? cashOf(cur.receipts) : null }
        setFrozen(inv)
        if (superseded()) return
        if (sent && !paid) throw new ApiError(409, { code: "LOCKED", message: `Penerbitan resi sudah berjalan di INV ${inv.slug.toUpperCase()}. Lanjutkan di halaman kiriman.`, field_errors: {} })
      }
      if (!inv || inv.sig !== sig) {
        if (inv && (inv.paid || claim)) throw new ApiError(409, { code: "LOCKED", message: `Pembayaran atau kode QR sudah tercatat di INV ${inv.slug.toUpperCase()}. Lanjutkan di halaman kiriman.`, field_errors: {} })
        const r = await api<{ slug: string; card: QuoteCard }>("/quotes/freeze", { body: { ...sel.req, serviceCode: sel.card.serviceCode, ...(claim ? { slug: claim.slug } : {}) } })
        if (superseded()) return
        const nextSig = JSON.stringify([sel.req, r.card.serviceCode])
        inv = { slug: r.slug, sig: nextSig, paid: false, sent: false, payKey: newKey(), card: r.card, cash: null }
        setFrozen(inv)
        setSel({ req: sel.req, card: r.card })
        // The server re-priced at freeze: the frozen card is the truth. If any confirmed amount changed, show the new
        // amounts and stop — the next press pays exactly what is on screen.
        if (amountsOf(r.card) !== amountsOf(sel.card)) throw priceChanged(r.card)
      } else {
        // Same request and service as the frozen INV: what is on screen must be the frozen card (a re-selected or
        // re-quoted card from before the freeze may differ) — otherwise restore it and ask again.
        if (amountsOf(sel.card) !== amountsOf(inv.card)) {
          setSel({ req: sel.req, card: inv.card })
          throw priceChanged(inv.card)
        }
        // A retry after a lost response: the INV may already be issued or held — show it, never re-send parties.
        const cur = await readInv(inv.slug)
        const paid = cur.shipment.counter_payment_status === "paid"
        // Kept on screen at once: whatever stops the resi below, this INV stays locked as paid, and as sent once it may be
        // an order.
        inv = { ...inv, sent: mayBeIssued(cur.shipment.dispatch_state), ...(paid ? { paid, cash: cashOf(cur.receipts) } : {}) }
        setFrozen(inv)
        if (superseded()) return
        if (["issued", "provider_unpaid_hold", "issuing_in_flight", "reconciliation_needed"].includes(cur.shipment.dispatch_state)) {
          const d = await api<Pick<Issued, "state" | "awb" | "pickup"> & Cause>(`/shipments/${inv.slug}/dispatch`, { body: {} })
          setIssued({ ...d, slug: inv.slug, courier: sel.card.name, courierCode: sel.card.courierCode ?? sel.card.serviceCode, paid, dueIdr: inv.card.counterDueIdr, senderId: sender?.id ?? null, cash: inv.cash, preset: cur.shipment.mask_preset, senderPhone: cur.sender?.true_phone ?? null })
          return
        }
      }
      await api(`/shipments/${inv.slug}/parties`, { body: { senderId: sender?.id, recipientId: recipient?.id, content, prohibitedAck: ack, maskPreset: preset, quantity: Number(qty) || 1, deliveryInstruction: note } })
      if (superseded()) return
      if (payNow && !inv.paid) {
        inv = { ...inv, sent: true }
        setFrozen(inv)
        paying = true
        await api(`/shipments/${inv.slug}/payment`, { idempotencyKey: inv.payKey, body: { method, expectedDueIdr: inv.card.counterDueIdr, cashReceivedIdr: method === "tunai" ? cashNum : undefined } })
        paying = false
        inv = { ...inv, paid: true, sent: false, cash: method === "tunai" ? { receivedIdr: cashNum, changeIdr: cashNum - inv.card.counterDueIdr } : null }
      }
      inv = { ...inv, sent: true }
      setFrozen(inv)
      issuing = true
      const d = await api<Pick<Issued, "state" | "awb" | "pickup"> & Cause>(`/shipments/${inv.slug}/dispatch`, { body: {} })
      setIssued({ ...d, slug: inv.slug, courier: sel.card.name, courierCode: sel.card.courierCode ?? sel.card.serviceCode, paid: inv.paid, dueIdr: inv.card.counterDueIdr, senderId: sender?.id ?? null, cash: inv.cash, preset, senderPhone: sender?.true_phone ?? null })
    } catch (err) {
      if (err instanceof ApiError) {
        if (inv && paying) {
          // Read once whether the money was recorded. Still unknown: `sent` stays, and the next press reads it again.
          const cur = paymentUnknown(err) ? await readInv(inv.slug).catch(() => null) : null
          if (cur?.shipment.counter_payment_status === "paid") inv = { ...inv, paid: true, sent: false, cash: cashOf(cur.receipts) }
          else if (!paymentUnknown(err)) inv = { ...inv, sent: false }
          setFrozen(inv)
        } else if (inv && issuing && !issueUnknown(err)) {
          inv = { ...inv, sent: false }
          setFrozen(inv)
        }
        setErrors(err.body.field_errors)
        if (inv?.paid && ["QUOTE_EXPIRED", "POS_COD_NOT_ELIGIBLE", ...NO_BOOKING].includes(err.body.code)) {
          setMsg(`${err.body.message} Pembayaran sudah tercatat, jangan ditagih lagi. Buka halaman kiriman untuk hitung ulang ongkir atau memilih ekspedisi lain.`)
        } else if (inv?.paid && err.body.code !== "LOCKED") {
          // Whatever stopped the resi, the sender is at the desk and has paid: every message says so (`LOCKED` already does).
          // The message already says what to do; only the next step depends on what was refused. Without that answer the
          // money warning still stands alone.
          const why = err.body.code === "PROVIDER_REJECTED" ? await api<Cause>(`/shipments/${inv.slug}`).then((x) => x.cause ?? null, () => null) : null
          const next = why === "courier" ? " Batalkan pembayaran lalu INV ini di halaman kiriman." : why && ["route", "limit", "cod_rule"].includes(why) ? " Buka halaman kiriman untuk hitung ulang ongkir atau memilih ekspedisi lain." : ""
          setMsg(`${err.body.message} Pembayaran sudah tercatat, jangan ditagih lagi.${next}`)
        } else if (inv && err.body.code === "QUOTE_EXPIRED") {
          // Nothing was collected: drop the expired price, quote again and keep the same courier when it is still offered.
          setFrozen(null)
          preselect.current = sel.card.serviceCode
          setMsg("Ongkir tadi sudah kedaluwarsa dan dihitung ulang; pembayaran belum dicatat. Periksa ringkasan lalu tekan lagi.")
          void f.submit()
        } else if (inv && NO_BOOKING.includes(err.body.code)) {
          // Nothing was collected and this courier cannot be booked: quote again, so its row says why.
          setFrozen(null)
          setMsg(/pilih ekspedisi lain/i.test(err.body.message) ? err.body.message : `${err.body.message} Pilih ekspedisi lain.`)
          void f.submit()
        } else setMsg(err.body.message)
      } else setMsg("Gagal memproses. Coba lagi.")
    } finally {
      setPending(false)
    }
  }

  if (issued) return <IssuedPanel issued={issued} prints={prints} onPrinted={() => setPrints((n) => n + 1)} onNew={onReset} actions={displayButton} />

  // One message, where the pressed button is: in the fixed bar below 1024 px, in the summary column above it.
  const message = msg ? <FormAlert filled>{msg}</FormAlert> : null

  // The quoted card, not the frozen one: only a quote answers whether the balance covers it.
  const offer = card ? f.data?.cards.find((c) => c.serviceCode === card.serviceCode) : undefined
  const alreadyPaid = !!(frozen?.paid && frozen.sig === sig)
  const needPay = payNow && !alreadyPaid
  const primary = alreadyPaid ? "Terbitkan Resi & Cetak" : needPay ? `Tandai Lunas & Cetak · ${rp(due)}` : due > 0 ? "Simpan & Cetak (belum dibayar)" : "Simpan & Cetak"
  const cashShort = needPay && method === "tunai" && cashNum < due
  const disabled = pending || !sel || locked || cashShort || addingParty.size > 0
  const pickedArea = recipient && recipientArea ? null : areaOnly || (recipient && !recipientArea)

  return (
    <div className={`flex flex-col gap-4 lg:pb-24 ${msg ? "pb-52" : addingParty.size > 0 ? "pb-36" : "pb-28"}`}>
      {/* TASK-729: one line of context (the pickup point) and one row of tools — the steps start right under them. */}
      {/* Stacked header (TASK-730): beside the title the tools dropped a line once the pickup address loaded. */}
      <PageTitle className="flex-col items-stretch" title="Kiriman Satuan" description={<span className="flex min-w-0 max-md:mt-1.5"><PickupChip outlet={f.pos?.outlet} owner={owner} loaded={f.pos !== null} failed={f.posFailed} /></span>}>
        <div className="flex w-full flex-wrap items-start gap-2">
          <ScanBox onClaim={onClaim} initial={claim || prefill ? undefined : (rawParam("qr") ?? undefined)} autoFocus={q("scan") === "1"} />
          {displayButton}
        </div>
      </PageTitle>
      {claim ? (
        <FormAlert tone="info" filled>Kiriman dari rumah <span className="font-semibold tabular-nums">INV {claim.slug.toUpperCase()}</span>: tujuan, berat, pengirim dan penerima sudah terisi. Timbang ulang paket, lalu pilih ekspedisi.</FormAlert>
      ) : null}
      {claimLoadError ? <FormAlert filled>{claimLoadError}</FormAlert> : null}
      <KasirProgress
        steps={[
          { label: "Pengirim", target: "pihak-senders", done: !!sender },
          { label: "Penerima", target: "pihak-recipients", done: !!recipient },
          { label: "Paket", target: "paket-judul", done: contentReady(content) },
          { label: "Ekspedisi", target: "pilih-ekspedisi", done: !!card },
          { label: "Bayar", target: "ringkasan-judul", done: !!card && ack },
        ]}
      />

      {/* Two columns from 1024 px when both fit: the sidebar and the summary grow with Ukuran Teks, a px breakpoint does not. */}
      <div className="@container">
      <div className="grid items-start gap-4 lg:@min-[43rem]:grid-cols-[minmax(0,1fr)_22rem] lg:@min-[56rem]:grid-cols-[minmax(0,1fr)_24.5rem]">
        {/* Left column: sequential counter input flow (1. Pengirim & 2. Penerima → 3. Detail Paket → 4. Pilihan Ekspedisi) */}
        <div className="@container flex min-w-0 flex-col gap-4">
          {/* Side by side only from 768 px AND when this column is ≥ 32 rem (TASK-730): at 768 px beside the sidebar
              the cards stack, and below 768 px the in-card contact form always has the full width. */}
          <div className="grid items-start gap-4 md:@lg:grid-cols-2">
            <PartyStep n={1} kind="senders" onAdding={(a) => markAdding("senders", a)} value={sender} onPick={pickSender} onChosen={() => focusNext("senders")} onUpdate={(v) => setSender((cur) => (cur?.id === v.id ? v : cur))} error={errors.senderId} destination={sel?.req ?? null} locked={pending} autoFocus={!bar && !claim && !fromQuick && !q("pengirim") && !q("penerima") && q("scan") !== "1"}>
              {/* The label preset belongs to the sender (masking needs a verified WhatsApp): shown once one is chosen. */}
              {sender ? <PresetPicker key={sender.id} value={preset} onChange={setPreset} prefer={claim && sender.id === claim.senderId && sender.display_brand_name ? "dropship_toko" : undefined} cod={cod} reseller={sender?.sender_kind === "reseller_dropship"} preview={{ sender: sender?.true_name ?? "Pengirim", brand: sender?.display_brand_name ?? null, outlet: w.tenant.name, recipientPhone: recipient?.phone ?? null }} /> : null}
              {errors.maskPreset ? <p role="alert" className="text-xs text-danger">{errors.maskPreset}</p> : null}
            </PartyStep>
            <PartyStep n={2} kind="recipients" cod={f.mode !== "none"} onAdding={(a) => markAdding("recipients", a)} value={recipient} onPick={pickRecipient} onChosen={() => focusNext("recipients")} error={errors.recipientId} destination={sel?.req ?? null} initialArea={recipient ? null : f.area} locked={pending}>
              {/* Not under an open `Penerima Baru` form: there it would read as a note about the new recipient. */}
              {sender && recipient && !addingParty.has("recipients") ? <RecentInv key={`${sender.id}-${recipient.id}`} senderId={sender.id} recipientId={recipient.id} own={frozen?.slug ?? claim?.slug} /> : null}
              {pickedArea ? (
                <div data-area-only className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  {recipient && !recipientArea ? <p className="text-xs text-warn">Penerima ini belum punya kecamatan Mengantar. Pilih kecamatan tujuan.</p> : null}
                  <AreaPicker label="Kecamatan tujuan" value={f.area} onChange={f.setArea} error={f.errors.destinationAreaId} />
                  {!recipient ? <p className="text-xs text-muted-foreground">Pelanggan setuju? Pilih atau tambah penerima.</p> : null}
                </div>
              ) : !recipient ? (
                <Button type="button" variant="ghost" size="sm" className="self-start px-1.5 text-primary hover:text-primary" onClick={() => setAreaOnly(true)}>
                  <MapPinnedIcon aria-hidden /> Cek ongkir tanpa penerima
                </Button>
              ) : null}
            </PartyStep>
          </div>

          <Panel className="flex min-w-0 flex-col gap-3 transition-colors focus-within:border-primary/50" aria-labelledby="paket-judul">
            <StepTitle n={3} id="paket-judul" title="Detail Paket" done={contentReady(content)} />
            <PackageFields
              f={f}
              extraFilled={!!note}
              extra={
                <Field data-invalid={errors.deliveryInstruction ? true : undefined}>
                  <FieldLabel htmlFor="instruksi">Instruksi kurir / patokan (opsional)</FieldLabel>
                  <Textarea id="instruksi" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Contoh: Titip ke satpam, rumah pagar hijau" />
                  {errors.deliveryInstruction ? <FieldError>{errors.deliveryInstruction}</FieldError> : null}
                </Field>
              }
            >
              <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3 md:grid-cols-[minmax(0,1fr)_6.5rem]">
                <Field data-invalid={errors.content ? true : undefined}>
                  <FieldLabel htmlFor="isi">Isi paket</FieldLabel>
                  <Input id="isi" value={content} onChange={(e) => setContent(e.target.value)} maxLength={100} placeholder="Contoh: Pakaian" />
                  {errors.content ? <FieldError>{errors.content}</FieldError> : null}
                </Field>
                <Field data-invalid={errors.quantity ? true : undefined}>
                  <FieldLabel htmlFor="jumlah" className="whitespace-nowrap">Jumlah barang</FieldLabel>
                  <Input id="jumlah" inputMode="numeric" maxLength={3} value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 3))} className="tabular-nums" />
                  {errors.quantity ? <FieldError>{errors.quantity}</FieldError> : null}
                </Field>
              </div>
            </PackageFields>
          </Panel>

          <CourierResults
            f={f}
            n={4}
            select={{
              selected: card?.serviceCode ?? null,
              onSelect: (req, c) => {
                if (pending) return
                setSel({ req, card: frozen && frozen.sig === JSON.stringify([req, c.serviceCode]) ? frozen.card : c })
              },
            }}
          />
        </div>

        {/* Right column: sticky live summary, payment & checkout */}
        <SummaryPanel
          card={card}
          sel={sel}
          frozen={frozen}
          sender={sender}
          recipient={recipient}
          areaLabel={form.areaLabel}
          content={content}
          gram={f.gram}
          ack={ack}
          setAck={(v) => setAckFor(v ? f.dg : null)}
          cod={cod}
          due={due}
          owner={owner}
          showMargin={owner && f.showMargin}
          sig={sig}
          offer={offer}
          balance={f.data?.balance}
          pending={pending}
          alreadyPaid={alreadyPaid}
          method={method}
          setMethod={setMethod}
          cash={cash}
          setCash={setCash}
          cashNum={cashNum}
          errors={errors}
          locked={locked}
          bar={bar}
          message={message}
          disabled={disabled}
          primary={primary}
          submit={submit}
        />
      </div>
      </div>
      {card ? (
        <StickyActionBar mode="compact" className="flex-wrap">
          {bar && message ? <div className="w-full">{message}</div> : null}
          {/* On phones the open form can be screens above this bar: say why the button is grey. */}
          {addingParty.size > 0 ? <p className="w-full text-sm text-muted-foreground">Simpan atau batalkan dulu formulir kontak baru.</p> : null}
          <span className="flex flex-col text-sm tabular-nums"><span className="text-xs text-muted-foreground">{due > 0 && method === "later" && !alreadyPaid ? "Belum dibayar" : "Bayar di loket"}</span><strong className={`w-fit text-lg text-slate-950 ${due > 0 && !alreadyPaid ? "mx-1.5 gx-stabilo" : ""}`}>{rp(due)}</strong></span>
          <Button className="flex-1" size="lg" onClick={submit} disabled={disabled}>
            {pending ? "Memproses…" : alreadyPaid ? "Terbitkan & Cetak" : needPay ? "Tandai Lunas & Cetak" : "Simpan & Cetak"}
          </Button>
        </StickyActionBar>
      ) : null}
    </div>
  )
}
