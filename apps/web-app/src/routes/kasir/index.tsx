import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { toast } from "sonner"
import { CheckCircle2Icon, CheckIcon, CircleDashedIcon, CopyIcon, MapPinnedIcon, MessageCircleIcon, PrinterIcon, QrCodeIcon, RotateCcwIcon, UserPlusIcon } from "lucide-react"
import { Badge } from "../../components/ui/badge"
import { Button } from "../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Textarea } from "../../components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { api, ApiError } from "../../lib/api"
import { PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { CheckboxField, Panel, StatusBadge } from "../../components/admin/page"
import { CourierLogo } from "../../components/admin/courier-logo"
import { PresetPicker, type MaskPreset } from "../../components/masking/preset-picker"
import { BalanceAdvice } from "../../components/balance-advice"
import { PrintDrawer } from "../../print/drawer"
import { AnchorButton } from "../../components/admin/link-button"
import { PartyPicker, type Contact } from "../kiriman/detail"
import { RecipientForm } from "../kontak/penerima"
import { SenderForm } from "../kontak/pengirim"
import { ContactDialog, RiskChip, type RiskBadge } from "../kontak/shared"
import { CourierResults, PackageFields, StepTitle, rp, useQuoteForm, type Mode, type QuoteCard, type QuoteInitial, type QuoteRequest } from "./quote-panel"
import { AreaPicker, type Area } from "../../components/area-picker"
import { RecentInvNote } from "../kiriman/recent-inv"
import { PickupChip } from "./pickup-chip"
import { rawParam } from "../../lib/utils"
import { shareProofUrl } from "../../lib/share-proof"
import { usePosConfig } from "../../lib/pos-config"
import { useIsMobile, useIsTablet } from "../../hooks/use-mobile"
import { LinkButton } from "../../components/admin/link-button"
import { CustomerDisplayButton, useCustomerDisplay, type DisplayInput } from "./display-dialog"

// `Buat Kiriman › Kiriman Satuan` (DEC-251A, supersedes the DEC-237 layout; visual 05): the counter's mental order on
// one screen. Three top cards — `1. Pengirim`, `2. Penerima` (its Mengantar area IS the quote destination; or `Cek
// kecamatan saja dulu` for a walk-in price check), `3. Detail Paket` — then the full-width auto-quoted `4. Pilihan
// Ekspedisi`, then `5. Ringkasan, Pembayaran & Cetak`. One primary freezes the quote (INV), attaches the parties,
// records the payment, issues at Mengantar and opens printing — no page change (TASK-304 guards unchanged).
// `/kiriman/:slug` keeps serving drafts, QR pre-bookings and issued shipments.

interface Claim { slug: string; senderId: string; recipientId: string; destination: { id: string; label: string }; weightGram: number; cod: boolean; codGoodsIdr: number; content: string }
type Method = "qris" | "tunai" | "transfer" | "later"
type Recipient = Contact & { mengantar_area_id?: string | null }
interface Score { state: "ok" | "forbidden" | "limited" | "unavailable" | "invalid"; grade?: string | null; approximate?: boolean; total?: number; rts?: number }
/** Why an answer has no resi (spec 09 §3.2): the server names it, the screen only shows it. */
interface Cause { cause?: string | null; cause_message?: string | null }
interface Issued extends Cause { slug: string; state: string; awb: string | null; courier: string; courierCode: string; paid: boolean; dueIdr: number; senderId: string | null; cash: Cash | null; preset: MaskPreset; senderPhone: string | null }
/** A cash payment recorded on this screen: what the counter must hand back. */
interface Cash { receivedIdr: number; changeIdr: number }

const newKey = () => crypto.randomUUID().replace(/-/g, "")
/** Every customer-facing amount the operator confirms (counter due, recipient collection, sender COD payout). */
const amountsOf = (c: QuoteCard) => [c.counterDueIdr, c.codCollectionTotalIdr, c.senderCodPayableIdr].join("|")

/** `Pindai QR / buka INV`: a scanner types the QR URL or INV; a mini-site pre-booking prefills this screen (TASK-501). */
function ScanBox({ onClaim, initial = "", autoFocus = false }: { onClaim: (c: Claim) => void; initial?: string; autoFocus?: boolean }) {
  const navigate = useNavigate()
  const [code, setCode] = useState(initial)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  // `Proses di Loket` in Draf QR (`/kasir?qr=<slug>`) opens the pre-booking as a scan of its QR would.
  useEffect(() => {
    if (initial) formRef.current?.requestSubmit()
  }, [initial])
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])
  useEffect(() => {
    const onFocusScan = () => inputRef.current?.focus()
    window.addEventListener("gx:kasir-scan", onFocusScan)
    return () => window.removeEventListener("gx:kasir-scan", onFocusScan)
  }, [])
  async function go(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setMsg(null)
    const m = /([23456789abcdefghjkmnpqrstvwxyz]{7})\/?$/i.exec(code.trim().replace(/^inv\s*/i, ""))
    if (!m) return setMsg("Kode tidak dikenali. Pindai QR dari pelanggan atau ketik nomor INV.")
    const slug = m[1]!.toLowerCase()
    setPending(true)
    try {
      onClaim(await api<Claim>(`/minisite-drafts/${slug}/claim`, { body: {} }))
    } catch (err) {
      // Not a pre-booking: maybe an existing INV of this gerai.
      if (err instanceof ApiError && (err.body.code === "DRAFT_NOT_FOUND" || err.body.code === "DRAFT_ALREADY_USED")) await navigate({ to: "/kiriman/$slug", params: { slug }, replace: Boolean(initial) })
      else setMsg(err instanceof ApiError ? err.body.message : "Kode tidak bisa dibuka.")
    } finally {
      setPending(false)
    }
  }
  return (
    <form ref={formRef} onSubmit={go} className="flex min-w-[min(15rem,100%)] flex-1 flex-col gap-1 lg:flex-none" role="search">
      <div className="flex items-center gap-1.5">
        <label className="relative min-w-0 flex-1 lg:w-72">
          <span className="sr-only">Pindai QR pelanggan atau ketik INV</span>
          <QrCodeIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" />
          <Input ref={inputRef} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Pindai QR / ketik INV" autoComplete="off" className="pl-8" disabled={pending} />
        </label>
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Membuka…" : "Buka Draf"}</Button>
      </div>
      {msg ? <p role="alert" className="text-xs text-danger">{msg}</p> : null}
    </form>
  )
}

/** Refusals of the courier's pickup, not of the parcel: pressing again changes nothing, another courier does. */
const NO_BOOKING = ["PICKUP_UNAVAILABLE", "NO_PICKUP_SLOT", "PICKUP_PINPOINT_REQUIRED"]

/** Local COD history (this gerai) and, for a COD shipment only, the Mengantar receiver score (all sellers, A..E-). */
function RecipientRisk({ phone, cod }: { phone: string; cod: boolean }) {
  const [local, setLocal] = useState<{ badge: RiskBadge; delivered: number; rts: number; rtsBps: number | null } | null>(null)
  const [score, setScore] = useState<Score | null>(null)
  useEffect(() => {
    let alive = true
    api<{ badge: { badge: RiskBadge; delivered: number; rts: number; rtsBps: number | null } }>(`/contacts/risk-badge?phone=${encodeURIComponent(phone)}`).then((r) => alive && setLocal(r.badge)).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [phone])
  // Mengantar's daily limit is spent only where the score says something: on a COD.
  useEffect(() => {
    if (!cod) return
    let alive = true
    api<Score>(`/contacts/receiver-score?phone=${encodeURIComponent(phone)}`).then((r) => alive && setScore(r)).catch(() => alive && setScore({ state: "unavailable" }))
    return () => {
      alive = false
      setScore(null)
    }
  }, [phone, cod])
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {local ? <RiskChip badge={local.badge} delivered={local.delivered} rts={local.rts} rtsBps={local.rtsBps} /> : null}
      {score?.state === "ok" ? (
        <Badge variant="outline" className="h-auto max-w-full flex-wrap justify-start gap-x-1.5 rounded-md border-slate-200 bg-white text-left whitespace-normal text-slate-700">
          Skor Mengantar <strong className="text-slate-900 tabular-nums">{score.grade ? `${score.approximate ? "≈" : ""}${score.grade}` : "belum ada"}</strong>
          {score.grade ? <span className="text-muted-foreground tabular-nums">· {score.total} COD, {score.rts} retur</span> : null}
        </Badge>
      ) : score?.state === "forbidden" ? (
        <span className="text-xs text-muted-foreground">Skor Mengantar belum aktif untuk akun ini.</span>
      ) : score?.state === "limited" ? (
        <span className="text-xs text-muted-foreground">Batas cek skor Mengantar hari ini habis.</span>
      ) : null}
    </div>
  )
}

/** `Sudah ada INV …` for this sender and recipient. It never holds the counter: one read, and silence when it fails. */
function RecentInv({ senderId, recipientId, own }: { senderId: string; recipientId: string; own: string | undefined }) {
  const [slugs, setSlugs] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    api<{ slugs: string[] }>(`/contacts/recent-inv?pengirim=${encodeURIComponent(senderId)}&penerima=${encodeURIComponent(recipientId)}`).then((r) => alive && setSlugs(r.slugs)).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [senderId, recipientId])
  const slug = slugs.find((s) => s !== own)
  return slug ? <div role="status"><RecentInvNote slug={slug} /></div> : null
}

/** The chosen contact as a provenance card (name, phone, WA / area check), with `Ganti`. */
function ChosenParty({ c, kind, destinationId, onClear, onChange, locked = false, cod }: { c: Contact; cod: boolean; kind: "senders" | "recipients"; destinationId: string | null; onClear: () => void; onChange: (c: Contact) => void; locked?: boolean }) {
  const r = c as Recipient
  const areaMismatch = kind === "recipients" && destinationId && r.mengantar_area_id && r.mengantar_area_id !== destinationId
  const phone = c.true_phone ?? c.phone ?? ""
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold text-slate-900">{c.display_brand_name ? `${c.display_brand_name} · ${c.true_name}` : (c.true_name ?? c.name)}</span>
          <span className="text-xs break-words text-muted-foreground tabular-nums">{phone}{c.subdistrict_name ? ` · ${c.subdistrict_name}${c.postal_code ? ` ${c.postal_code}` : ""}` : ""}</span>
          {kind === "recipients" && c.street_address ? <span className="line-clamp-2 text-xs text-muted-foreground">{c.street_address}</span> : null}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={locked}>Ganti</Button>
      </div>
      {kind === "senders" ? (c.wa_verified_at ? <span className="flex items-center gap-1.5 text-xs font-medium text-safe"><CheckCircle2Icon aria-hidden className="size-3.5" />WhatsApp terverifikasi di loket</span> : <VerifySender c={c} onVerified={onChange} />) : null}
      {areaMismatch ? <p role="alert" className="text-xs font-medium text-danger">Kecamatan penerima berbeda dengan tujuan ongkir. Cek ongkir ulang ke kecamatan penerima.</p> : null}
      {kind === "recipients" && phone ? <RecipientRisk phone={phone} cod={cod} /> : null}
    </div>
  )
}

/** Counter WhatsApp check (spec 03 Path B step 2) without leaving the POS: test message → sender confirms. */
function VerifySender({ c, onVerified }: { c: Contact; onVerified: (c: Contact) => void }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const digits = (c.true_phone ?? "").replace(/\D/g, "")
  const phone = digits ? `62${digits.replace(/^(62|0)/, "")}` : ""
  async function verify() {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      onVerified((await api<{ item: Contact }>(`/contacts/senders/${c.id}/verify-wa`, { body: {} })).item)
    } catch (err) {
      setMsg(err instanceof ApiError ? err.body.message : "Verifikasi gagal. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t border-slate-200 pt-2">
      <p className="text-xs text-muted-foreground">WhatsApp belum diverifikasi (wajib untuk COD dan label masking). Kirim pesan uji, lalu tanyakan ke pengirim.</p>
      <div className="flex flex-wrap gap-1.5">
        {phone ? (
          <AnchorButton variant="outline" size="sm" href={`https://wa.me/${phone}?text=${encodeURIComponent("Halo, ini pesan uji dari gerai untuk memastikan nomor WhatsApp Anda aktif.")}`} target="_blank" rel="noreferrer">
            <MessageCircleIcon aria-hidden /> Kirim pesan uji
          </AnchorButton>
        ) : null}
        <Button type="button" variant="outline" size="sm" onClick={verify} disabled={pending}>{pending ? "Memverifikasi…" : "Pengirim sudah menerima"}</Button>
      </div>
      {msg ? <p role="alert" className="text-xs text-danger">{msg}</p> : null}
    </div>
  )
}

function PartyStep({ kind, value, onPick, onUpdate, error, destination, n, initialArea, autoFocus = false, locked = false, cod = false, onAdding, children }: { cod?: boolean; kind: "senders" | "recipients"; value: Contact | null; onPick: (c: Contact | null) => void; onUpdate?: (c: Contact) => void; error?: string; destination: QuoteRequest | null; n: number; initialArea?: Area | null; autoFocus?: boolean; locked?: boolean; onAdding?: (adding: boolean) => void; children?: ReactNode }) {
  const w = useWorkspace()
  const [adding, setAdding] = useState(false)
  const label = kind === "senders" ? "Pengirim" : "Penerima"
  // DEC-260 (TASK-725): on phones a new contact unfolds inside this card — no sheet, nothing stacked on the page. The
  // container is chosen when the form opens and kept for that session, so a rotation across 768 px never remounts the
  // form (typed data, errors and the single-save guard stay with it; codex R1).
  const phone = useIsMobile()
  const [inline, setInline] = useState(false)
  const inlineRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Set by the inline form's `Batal` only (not by a save, codex R2): that fold removes the focused button.
  const refocus = useRef(false)
  const hooks = useRef(onAdding)
  useLayoutEffect(() => {
    hooks.current = onAdding
  })
  useEffect(() => {
    hooks.current?.(adding)
    if (adding && inline) {
      inlineRef.current?.scrollIntoView({ block: "start" })
      inlineRef.current?.querySelector<HTMLInputElement>("input:not([type=hidden]):not([disabled])")?.focus({ preventScroll: true })
    }
    // `Batal` folded the form away with the focused button: focus goes back to `X Baru`, brought into view (codex R1/R2).
    if (!adding && refocus.current) {
      refocus.current = false
      triggerRef.current?.focus({ preventScroll: true })
      triggerRef.current?.scrollIntoView({ block: "nearest" })
    }
  }, [adding, inline])
  const lockedRef = useRef(locked)
  useLayoutEffect(() => {
    lockedRef.current = locked
  })
  // Sol R3: the form's POST already returns the full contact — picked at once, no second GET (so no window in which the
  // sheet is closed but a pick is still coming). Never picked while a press is pending.
  function saved(item?: Contact) {
    setAdding(false)
    if (item && !lockedRef.current) onPick(item)
  }
  // Supervisor pre-review: each opening or closing of the sheet is a new generation; a save from a sheet that was
  // closed (Escape / X) and maybe reopened answers to an old generation and neither closes the new sheet nor picks.
  const sheetGen = useRef(0)
  const [sheetId, setSheetId] = useState(0)
  const [prefillQuery, setPrefillQuery] = useState("")
  function setSheet(open: boolean, initialQ = "") {
    // A second `X Baru` press while the form is open (inline, the button stays on screen) neither remounts it nor
    // starts a new generation: typed data and a save in flight stay (codex R3).
    if (open && adding) return
    if (open) setInline(phone)
    sheetGen.current++
    setSheetId(sheetGen.current)
    setPrefillQuery(open ? initialQ : "")
    setAdding(open)
  }
  function savedIf(id: number, item?: Contact) {
    if (id !== sheetGen.current) return
    saved(item)
  }
  return (
    <Panel className="flex min-w-0 flex-col gap-3" aria-labelledby={`pihak-${kind}`}>
      <StepTitle
        n={n}
        done={!!value}
        id={`pihak-${kind}`}
        title={label}
        action={
          // A secondary action (TASK-729): one filled primary per screen, the commit button.
          <Button ref={triggerRef} type="button" variant="ghost" size="sm" disabled={locked} onClick={() => setSheet(true, "")} aria-label={`${label} baru`} className="font-semibold text-primary hover:text-primary">
            <UserPlusIcon aria-hidden /> {label} Baru
          </Button>
        }
      />
      {adding && inline ? (
        <div ref={inlineRef} data-inline-contact className="scroll-mt-20 flex flex-col gap-3 border-t border-slate-200 pt-3">
          <p className="text-sm font-semibold text-foreground">{label} baru</p>
          {kind === "senders" ? (
            <SenderForm key={sheetId} inline sender={null} owner={isOwner(w)} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => { refocus.current = true; setSheet(false) }} />
          ) : (
            <RecipientForm key={sheetId} inline recipient={null} canArchive={false} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => { refocus.current = true; setSheet(false) }} initialArea={initialArea ?? null} />
          )}
        </div>
      ) : null}
      {/* Hidden, not unmounted, behind the inline form: `Batal` brings the search back as typed (codex R4). */}
      {value ? (
        <div hidden={adding && inline}>
          <ChosenParty c={value} kind={kind} destinationId={destination?.destinationAreaId ?? null} onClear={() => onPick(null)} onChange={onUpdate ?? onPick} locked={locked} cod={cod} />
        </div>
      ) : (
        <fieldset hidden={adding && inline} disabled={locked} className="m-0 min-w-0 border-0 p-0">
          <PartyPicker kind={kind} value={value} onPick={onPick} onCreateNew={(q) => setSheet(true, q)} disabled={locked} limit={4} autoFocus={autoFocus} />
        </fieldset>
      )}
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      {children}
      <ContactDialog
        open={adding && !inline}
        onOpenChange={(open) => setSheet(open)}
        title={`${label} Baru`}
        description={
          kind === "recipients"
            ? "Kode pos terisi otomatis dari kelurahan. Langsung dipakai untuk kiriman ini."
            : "Tersimpan ke buku kontak dan langsung dipakai untuk kiriman ini."
        }
      >
        {adding && !inline ? (
          kind === "senders" ? (
            <SenderForm key={sheetId} sender={null} owner={isOwner(w)} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => setSheet(false)} />
          ) : (
            <RecipientForm key={sheetId} recipient={null} canArchive={false} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => setSheet(false)} initialArea={initialArea ?? null} />
          )
        ) : null}
      </ContactDialog>
    </Panel>
  )
}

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
  const pos = usePosConfig()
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
  const [ack, setAck] = useState(false)
  const [preset, setPreset] = useState<MaskPreset>("standar_gerai")
  const [method, setMethod] = useState<Method>("qris")
  const [cash, setCash] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // The INV this screen froze (kept across a failed attempt so a retry never allocates twice).
  // `card` is the server's frozen card: once an INV exists it is the only source of the amounts on screen and paid.
  const [frozen, setFrozen] = useState<{ slug: string; sig: string; paid: boolean; payKey: string; card: QuoteCard; cash: Cash | null } | null>(null)
  const [issued, setIssued] = useState<Issued | null>(null)
  const [prints, setPrints] = useState(0)
  const unfinished = pending || (!!frozen?.paid && !issued) || (!!issued && prints === 0)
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
      if (!content.trim()) gaps.push({ at: "paket-judul", name: "isi paket", message: "Isi deskripsi paket dulu.", field: "content", error: "Isi deskripsi paket terlebih dahulu." })
      if (!ack) gaps.push({ at: "ringkasan-judul", name: "pernyataan barang terlarang", message: "Centang pernyataan isi paket dulu.", field: "prohibitedAck", error: "Centang pernyataan isi paket bukan barang terlarang." })
      if (gaps.length) {
        document.getElementById(gaps[0]!.at)?.scrollIntoView({ behavior: "smooth", block: "start" })
        throw new ApiError(422, { code: "NOT_READY", message: gaps.length === 1 ? gaps[0]!.message : `Lengkapi dulu: ${gaps.map((g) => g.name).join(", ")}.`, field_errors: Object.fromEntries(gaps.map((g) => [g.field, g.error])) })
      }
      if (!inv || inv.sig !== sig) {
        if (inv && (inv.paid || claim)) throw new ApiError(409, { code: "LOCKED", message: `Pembayaran atau kode QR sudah tercatat di INV ${inv.slug.toUpperCase()}. Lanjutkan di halaman kiriman.`, field_errors: {} })
        const r = await api<{ slug: string; card: QuoteCard }>("/quotes/freeze", { body: { ...sel.req, serviceCode: sel.card.serviceCode, ...(claim ? { slug: claim.slug } : {}) } })
        if (superseded()) return
        const nextSig = JSON.stringify([sel.req, r.card.serviceCode])
        inv = { slug: r.slug, sig: nextSig, paid: false, payKey: newKey(), card: r.card, cash: null }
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
        const cur = await api<{ shipment: { dispatch_state: string; awb_number: string | null; counter_payment_status: string; mask_preset: MaskPreset }; sender: Contact | null }>(`/shipments/${inv.slug}`)
        if (superseded()) return
        if (["issued", "provider_unpaid_hold", "issuing_in_flight", "reconciliation_needed"].includes(cur.shipment.dispatch_state)) {
          const d = await api<{ state: string; awb: string | null } & Cause>(`/shipments/${inv.slug}/dispatch`, { body: {} })
          setIssued({ ...d, slug: inv.slug, courier: sel.card.name, courierCode: sel.card.courierCode ?? sel.card.serviceCode, paid: cur.shipment.counter_payment_status === "paid", dueIdr: inv.card.counterDueIdr, senderId: sender?.id ?? null, cash: inv.cash, preset: cur.shipment.mask_preset, senderPhone: cur.sender?.true_phone ?? null })
          return
        }
        if (cur.shipment.counter_payment_status === "paid") inv = { ...inv, paid: true }
      }
      await api(`/shipments/${inv.slug}/parties`, { body: { senderId: sender?.id, recipientId: recipient?.id, content, prohibitedAck: ack, maskPreset: preset, quantity: Number(qty) || 1, deliveryInstruction: note } })
      if (superseded()) return
      if (payNow && !inv.paid) {
        const res = await fetch(`/api/app/shipments/${inv.slug}/payment`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": inv.payKey }, body: JSON.stringify({ method, expectedDueIdr: inv.card.counterDueIdr, cashReceivedIdr: method === "tunai" ? cashNum : undefined }) })
        const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { code: string; message: string; field_errors: Record<string, string> } } | null
        if (!j) throw new ApiError(res.status, { code: "BAD_RESPONSE", message: "Respons server tidak valid saat mencatat pembayaran. Coba lagi.", field_errors: {} })
        if (!j.ok) throw new ApiError(res.status, { code: j.error?.code ?? "PAYMENT_FAILED", message: j.error?.message ?? "Pembayaran gagal dicatat.", field_errors: j.error?.field_errors ?? {} })
        inv = { ...inv, paid: true, cash: method === "tunai" ? { receivedIdr: cashNum, changeIdr: cashNum - inv.card.counterDueIdr } : null }
        setFrozen(inv)
      }
      const d = await api<{ state: string; awb: string | null } & Cause>(`/shipments/${inv.slug}/dispatch`, { body: {} })
      setIssued({ ...d, slug: inv.slug, courier: sel.card.name, courierCode: sel.card.courierCode ?? sel.card.serviceCode, paid: inv.paid, dueIdr: inv.card.counterDueIdr, senderId: sender?.id ?? null, cash: inv.cash, preset, senderPhone: sender?.true_phone ?? null })
    } catch (err) {
      if (err instanceof ApiError) {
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
  const message = msg ? <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{msg}</p> : null

  // The quoted card, not the frozen one: only a quote answers whether the balance covers it.
  const offer = card ? f.data?.cards.find((c) => c.serviceCode === card.serviceCode) : undefined
  const alreadyPaid = !!(frozen?.paid && frozen.sig === sig)
  const needPay = payNow && !alreadyPaid
  const primary = alreadyPaid ? "Terbitkan Resi & Cetak" : needPay ? `Tandai Lunas & Cetak · ${rp(due)}` : due > 0 ? "Simpan & Cetak (belum dibayar)" : "Simpan & Cetak"
  const cashShort = needPay && method === "tunai" && cashNum < due
  const disabled = pending || !sel || locked || cashShort || addingParty.size > 0
  const pickedArea = recipient && recipientArea ? null : areaOnly || (recipient && !recipientArea)

  return (
    <div className={`flex flex-col gap-4 lg:pb-24 ${msg ? "pb-52" : "pb-28"}`}>
      {/* TASK-729: one line of context (the pickup point) and one row of tools — the steps start right under them. */}
      {/* Stacked header (TASK-730): beside the title the tools dropped a line once the pickup address loaded. */}
      <PageTitle className="flex-col items-stretch" title="Kiriman Satuan" description={<PickupChip outlet={pos?.outlet} owner={owner} loaded={pos !== null} />}>
        <div className="flex w-full flex-wrap items-start gap-2 lg:flex-nowrap">
          <ScanBox onClaim={onClaim} initial={claim || prefill ? undefined : (rawParam("qr") ?? undefined)} autoFocus={q("scan") === "1"} />
          {displayButton}
        </div>
      </PageTitle>
      {claim ? (
        <p role="status" className="rounded-lg border border-primary/20 bg-brand-tint px-3 py-2 text-sm text-slate-800">Kiriman dari rumah <span className="font-semibold tabular-nums">INV {claim.slug.toUpperCase()}</span>: tujuan, berat, pengirim dan penerima sudah terisi. Timbang ulang paket, lalu pilih ekspedisi.</p>
      ) : null}
      {claimLoadError ? <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{claimLoadError}</p> : null}
      <KasirProgress
        steps={[
          { label: "Pengirim", target: "pihak-senders", done: !!sender },
          { label: "Penerima", target: "pihak-recipients", done: !!recipient },
          { label: "Paket", target: "paket-judul", done: !!content.trim() },
          { label: "Ekspedisi", target: "pilih-ekspedisi", done: !!card },
          { label: "Bayar", target: "ringkasan-judul", done: !!card && ack },
        ]}
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24.5rem]">
        {/* Left column: sequential counter input flow (1. Pengirim & 2. Penerima → 3. Detail Paket → 4. Pilihan Ekspedisi) */}
        <div className="@container flex min-w-0 flex-col gap-4">
          {/* Side by side only from 768 px AND when this column is ≥ 32 rem (TASK-730): at 768 px beside the sidebar
              the cards stack, and below 768 px the in-card contact form always has the full width. */}
          <div className="grid items-start gap-4 md:@lg:grid-cols-2">
            <PartyStep n={1} kind="senders" onAdding={(a) => markAdding("senders", a)} value={sender} onPick={pickSender} onUpdate={(v) => setSender((cur) => (cur?.id === v.id ? v : cur))} error={errors.senderId} destination={sel?.req ?? null} locked={pending} autoFocus={!bar && !claim && !fromQuick && !q("pengirim") && !q("penerima") && q("scan") !== "1"}>
              {/* The label preset belongs to the sender (masking needs a verified WhatsApp): shown once one is chosen. */}
              {sender ? <PresetPicker key={sender.id} value={preset} onChange={setPreset} prefer={claim && sender.id === claim.senderId && sender.display_brand_name ? "dropship_toko" : undefined} cod={cod} reseller={sender?.sender_kind === "reseller_dropship"} preview={{ sender: sender?.true_name ?? "Pengirim", brand: sender?.display_brand_name ?? null, outlet: w.tenant.name, recipientPhone: recipient?.phone ?? null }} /> : null}
              {errors.maskPreset ? <p role="alert" className="text-xs text-danger">{errors.maskPreset}</p> : null}
            </PartyStep>
            <PartyStep n={2} kind="recipients" cod={f.mode !== "none"} onAdding={(a) => markAdding("recipients", a)} value={recipient} onPick={pickRecipient} error={errors.recipientId} destination={sel?.req ?? null} initialArea={recipient ? null : f.area} locked={pending}>
              {/* Not under an open `Penerima Baru` form: there it would read as a note about the new recipient. */}
              {sender && recipient && !addingParty.has("recipients") ? <RecentInv key={`${sender.id}-${recipient.id}`} senderId={sender.id} recipientId={recipient.id} own={frozen?.slug ?? claim?.slug} /> : null}
              {pickedArea ? (
                <div data-area-only className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  {recipient && !recipientArea ? <p className="text-xs text-warn">Penerima ini belum punya kecamatan Mengantar. Pilih kecamatan tujuan.</p> : null}
                  <AreaPicker label="Kecamatan tujuan" value={f.area} onChange={f.setArea} error={f.errors.destinationAreaId} />
                  {!recipient ? <p className="text-xs text-muted-foreground">Tarif muncul di bagian 4. Setelah pelanggan setuju, pilih atau tambah penerima di kecamatan ini.</p> : null}
                </div>
              ) : !recipient ? (
                <Button type="button" variant="ghost" size="sm" className="self-start px-1.5 text-primary hover:text-primary" onClick={() => setAreaOnly(true)}>
                  <MapPinnedIcon aria-hidden /> Cek ongkir tanpa penerima
                </Button>
              ) : null}
            </PartyStep>
          </div>

          <Panel className="flex min-w-0 flex-col gap-3" aria-labelledby="paket-judul">
            <StepTitle n={3} id="paket-judul" title="Detail Paket" done={!!content.trim()} />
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
            empty="Ongkir semua ekspedisi muncul otomatis di sini setelah tujuan dan berat terisi."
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
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20">
          <Panel className="flex flex-col gap-4 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto" aria-labelledby="ringkasan-judul">
            <StepTitle n={5} id="ringkasan-judul" title="Ringkasan & Pembayaran" done={!!card && ack} action={frozen ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">INV {frozen.slug.toUpperCase()}</span> : null} />

            {/* Compact live checklist so operator immediately sees what is filled */}
            {/* Desk only: on phones steps 1–3 sit right above, so the checklist would repeat them. */}
            <ul className="hidden flex-col gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs lg:flex">
              <SummaryCheck
                done={!!sender}
                label="Pengirim"
                value={sender ? (sender.display_brand_name ?? sender.true_name ?? "Terpilih") : "Belum dipilih"}
              />
              <SummaryCheck
                done={!!recipient}
                label="Penerima"
                value={recipient ? `${recipient.name ?? "Terpilih"}${recipient.subdistrict_name ? ` · ${recipient.subdistrict_name}` : ""}` : form.areaLabel ? `Cek tarif · ${form.areaLabel}` : "Belum dipilih"}
              />
              <SummaryCheck
                done={!!content.trim()}
                label="Paket"
                value={`${(f.gram / 1000).toLocaleString("id-ID")} kg${content.trim() ? ` · ${content.trim()}` : " · isi belum diisi"}`}
              />
            </ul>

            {card && sel ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-start gap-3 rounded-lg border border-slate-200/80 bg-white p-2.5">
                  <CourierLogo code={card.courierCode ?? card.serviceCode} name={card.courierName || card.name} decorative />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="block truncate text-sm font-semibold text-slate-900">{card.name}</span>
                    {form.areaLabel ? (
                      <span className="block truncate text-xs text-muted-foreground">ke {form.areaLabel}</span>
                    ) : null}
                    <span className="block text-xs font-medium text-slate-700 tabular-nums">
                      Berat tagih {(card.billedWeightGram / 1000).toLocaleString("id-ID")} kg{card.eta ? ` · ${card.eta}` : ""}
                    </span>
                  </span>
                </div>

                <dl className="flex flex-col gap-1.5 text-sm tabular-nums">
                  <Row label="Ongkir publish" value={rp(card.publishShippingIdr)} />
                  {sel.req.packingIdr ? <Row label="Packing" value={rp(sel.req.packingIdr)} /> : null}
                  {sel.req.serviceFeeIdr ? <Row label="Biaya layanan loket" value={rp(sel.req.serviceFeeIdr)} /> : null}
                  {cod ? (
                    <>
                      <Row label="Ditagih kurir ke penerima" value={rp(card.codCollectionTotalIdr)} />
                      {sel.req.mode !== "dfod" ? <Row label="Estimasi cair ke pengirim" value={rp(card.senderCodPayableIdr)} /> : null}
                    </>
                  ) : null}
                  {/* DEC-280: the amount to collect is the one brand-blue figure on the counter. */}
                  <div className="mt-1.5 flex items-baseline justify-between gap-3 rounded-lg bg-brand-tint px-3 py-2.5">
                    <dt className="text-sm font-semibold text-primary">Bayar di loket</dt>
                    <dd className="text-2xl font-bold text-primary">{rp(due)}</dd>
                  </div>
                </dl>

                {owner && card.providerNetShippingIdr !== undefined ? (
                  <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs tabular-nums">
                    <div><dt className="text-muted-foreground">Modal Mengantar</dt><dd className="text-sm font-medium text-slate-800">{rp(card.providerNetShippingIdr)}</dd></div>
                    <div><dt className="text-muted-foreground">Estimasi laba</dt><dd className="text-sm font-semibold text-safe">{rp(card.estimatedProfitIdr ?? 0)}</dd></div>
                  </dl>
                ) : null}

                {cod || sel.req.declaredValueIdr ? null : <p data-goods-value-note className="rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn">Nilai barang belum diisi. Penggantian bila hilang bisa ditolak atau tidak sesuai.</p>}

                {cod ? null : <BalanceAdvice key={`${sig}:${offer?.serviceCode ?? ""}`} owner={owner} sufficient={offer?.balanceSufficient} balance={f.data?.balance} debitIdr={offer?.providerNetShippingIdr} />}

                <fieldset disabled={pending} className="m-0 flex min-w-0 flex-col gap-3.5 border-t border-slate-100 p-0 pt-3.5">
                  {alreadyPaid ? (
                    <p role="status" className="rounded-lg border border-safe/30 bg-safe-bg px-3 py-2 text-sm font-medium text-safe">Pembayaran sudah tercatat lunas di INV {frozen!.slug.toUpperCase()}. Tekan tombol di bawah untuk menerbitkan resi.</p>
                  ) : due > 0 ? (
                    <div className="flex flex-col gap-2.5">
                      <span className="text-xs font-medium text-slate-700">Cara bayar</span>
                      <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as Method)} variant="outline" aria-label="Cara bayar" className="grid w-full grid-cols-2 gap-1.5">
                        <ToggleGroupItem value="qris" className="w-full">QRIS gerai</ToggleGroupItem>
                        <ToggleGroupItem value="tunai" className="w-full">Tunai</ToggleGroupItem>
                        <ToggleGroupItem value="transfer" className="w-full">Transfer</ToggleGroupItem>
                        <ToggleGroupItem value="later" className="w-full">Bayar nanti</ToggleGroupItem>
                      </ToggleGroup>
                      {method === "tunai" ? (
                        <Field data-invalid={errors.cashReceivedIdr ? true : undefined}>
                          <FieldLabel htmlFor="uang">Uang diterima</FieldLabel>
                          <Input id="uang" inputMode="numeric" value={cash} onChange={(e) => setCash(e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")).toLocaleString("id-ID") : "")} className="tabular-nums" />
                          <div className="flex flex-wrap gap-1.5">
                            {[due, Math.ceil(due / 10000) * 10000, Math.ceil(due / 50000) * 50000, 100000].filter((v, i, a) => v >= due && a.indexOf(v) === i).slice(0, 3).map((v) => (
                              <button key={v} type="button" onClick={() => setCash(v.toLocaleString("id-ID"))} className="h-11 rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-600 tabular-nums hover:bg-slate-50 md:h-9 md:text-xs">
                                {v === due ? "Uang pas" : rp(v)}
                              </button>
                            ))}
                          </div>
                          {cashNum >= due ? <p className="text-sm font-medium text-safe tabular-nums">Kembalian {rp(cashNum - due)}</p> : <p className="text-xs text-muted-foreground">Masukkan uang diterima atau tekan Uang pas untuk melanjutkan.</p>}
                          {errors.cashReceivedIdr ? <FieldError>{errors.cashReceivedIdr}</FieldError> : null}
                        </Field>
                      ) : null}
                      {method === "qris" || method === "transfer" ? <p className="text-xs text-muted-foreground">Pastikan dana sudah masuk ke rekening/QRIS gerai sebelum menandai lunas.</p> : null}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Tidak ada yang dibayar di loket.</p>
                  )}
                  <CheckboxField checked={ack} onCheckedChange={setAck}>
                    Isi paket bukan barang terlarang atau berbahaya
                  </CheckboxField>
                  {errors.prohibitedAck ? <p role="alert" className="text-xs text-danger">{errors.prohibitedAck}</p> : null}
                  {frozen ? <p className="text-xs text-muted-foreground tabular-nums">INV {frozen.slug.toUpperCase()}{frozen.paid ? " · pembayaran tercatat" : " · draf"} · <Link to="/kiriman/$slug" params={{ slug: frozen.slug }} className="font-medium text-primary underline-offset-4 hover:underline">Buka halaman kiriman</Link></p> : null}
                  {locked ? <p role="alert" className="rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn">Ongkir berubah setelah INV {frozen!.slug.toUpperCase()} dibayar atau dipakai kode QR. Lanjutkan di halaman kiriman.</p> : null}
                  {bar ? null : message}
                  <Button className="hidden w-full lg:inline-flex" size="lg" onClick={submit} disabled={disabled}>
                    <PrinterIcon aria-hidden /> {pending ? "Memproses…" : primary}
                  </Button>
                </fieldset>
              </div>
            ) : (
              <>
                {message}
                <p className="text-sm text-muted-foreground">Cek ongkir lalu pilih ekspedisi. Rincian biaya muncul di sini.</p>
              </>
            )}
          </Panel>
        </aside>
      </div>
      {card ? (
        <div data-commit-bar className="fixed inset-x-0 bottom-0 z-30 flex flex-wrap items-center gap-3 border-t border-slate-200/80 bg-white/95 p-3 backdrop-blur lg:hidden">
          {bar && message ? <div className="w-full">{message}</div> : null}
          <span className="flex flex-col text-sm tabular-nums"><span className="text-xs text-muted-foreground">Bayar di loket</span><strong className="text-lg text-primary">{rp(due)}</strong></span>
          <Button className="flex-1" size="lg" onClick={submit} disabled={disabled}>
            {pending ? "Memproses…" : alreadyPaid ? "Terbitkan & Cetak" : needPay ? "Tandai Lunas & Cetak" : "Simpan & Cetak"}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function SummaryCheck({ done, label, value }: { done: boolean; label: string; value: string }) {
  return (
    <li className="flex items-center gap-2">
      {done ? <CheckCircle2Icon aria-hidden className="size-3.5 shrink-0 text-safe" /> : <CircleDashedIcon aria-hidden className="size-3.5 shrink-0 text-slate-400" />}
      <span className="shrink-0 text-muted-foreground">{label}:</span>
      <span className={`min-w-0 flex-1 truncate text-right font-medium ${done ? "text-slate-900" : "text-muted-foreground"}`}>{value}</span>
    </li>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right text-slate-800">{value}</dd>
    </div>
  )
}

function IssuedPanel({ issued, prints, onPrinted, onNew, actions }: { issued: Issued; prints: number; onPrinted: () => void; onNew: (senderId?: string) => void; actions?: ReactNode }) {
  const w = useWorkspace()
  const ok = issued.state === "issued"
  const [copied, setCopied] = useState(false)
  function copyAwb() {
    if (!issued.awb) return
    navigator.clipboard?.writeText(issued.awb)?.then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      },
      () => undefined,
    )
  }
  return (
    <div>
      <PageTitle title="Kiriman Satuan" description={`INV ${issued.slug.toUpperCase()}`}>{actions}</PageTitle>
      <Panel className="flex max-w-2xl flex-col gap-3">
        {/* Change is handed back whether the resi is out or still on hold. */}
        {issued.cash ? (
          <dl className="flex max-w-xs flex-col gap-1.5 text-base tabular-nums md:text-sm">
            <Row label="Tagihan" value={rp(issued.dueIdr)} />
            <Row label="Dibayar tunai" value={rp(issued.cash.receivedIdr)} />
            <div className="flex justify-between gap-3 font-semibold"><dt>Kembalian</dt><dd>{rp(issued.cash.changeIdr)}</dd></div>
          </dl>
        ) : null}
        {ok ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-safe md:text-base"><CheckCircle2Icon aria-hidden className="size-5" /> Resi terbit</p>
              {issued.paid ? <StatusBadge tone="safe">Lunas</StatusBadge> : <StatusBadge tone="warn">Belum dibayar</StatusBadge>}
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-sm tabular-nums">
              <CourierLogo code={issued.courierCode} name={issued.courier} decorative />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-950">{issued.courier}</p>
                <p className="text-xs text-muted-foreground">Resi <strong className="font-mono text-slate-900">{issued.awb}</strong></p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {issued.awb ? (
                  <Button type="button" variant="outline" size="sm" onClick={copyAwb}>
                    {copied ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Resi</>}
                  </Button>
                ) : null}
                {issued.awb ? (
                  <AnchorButton variant="outline" size="sm" href={shareProofUrl({ ...issued, awb: issued.awb, paymentStatus: issued.paid ? "paid" : "unpaid", miniSiteHost: w.tenant.miniSiteHost })} target="_blank" rel="noopener noreferrer">
                    <MessageCircleIcon aria-hidden /> Kirim Bukti via WA
                  </AnchorButton>
                ) : null}
              </div>
            </div>
            {/* The pressed button says `& Cetak`: the print sheet is already open, with the change still in sight. */}
            <div><PrintDrawer slug={issued.slug} printCount={prints} firstPrintedAt={null} onPrinted={onPrinted} defaultOpen={prints === 0} notice={issued.cash && issued.cash.changeIdr > 0 ? `Kembalian ${rp(issued.cash.changeIdr)}` : undefined} /></div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-warn md:text-base">{issued.cause === "balance" ? "Menunggu saldo Mengantar" : issued.cause === "awb_pending" ? "Menunggu nomor resi" : "Status penerbitan sedang dipastikan"}</p>
              <StatusBadge tone="warn">Belum terbit</StatusBadge>
            </div>
            {issued.cause_message ? <p className="text-sm">{issued.cause === "balance" && !isOwner(w) ? "Beri tahu pemilik gerai. " : ""}{issued.cause_message}</p> : null}
            <p className="text-sm">Kiriman sudah tercatat. Lanjutkan di halaman kiriman; jangan buat ulang kiriman ini.</p>
          </>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          {/* One filled primary at a time: `Cetak Label` until the first print. */}
          <Button variant={ok && prints === 0 ? "outline" : "default"} onClick={() => onNew()}><RotateCcwIcon aria-hidden /> Buat Kiriman</Button>
          {ok && issued.senderId ? <Button variant="outline" onClick={() => onNew(issued.senderId!)}><UserPlusIcon aria-hidden /> Tambah Paket Pengirim Ini</Button> : null}
          <LinkButton variant="outline" to={`/kiriman/${issued.slug}`}>Buka INV {issued.slug.toUpperCase()}</LinkButton>
        </div>
      </Panel>
    </div>
  )
}

/**
 * DEC-280 counter progress: the five steps as one bar (ClickUp/monday progress), finished steps green, the next one
 * blue; a tap scrolls to that step. Sticky under the topbar on phones and tablets, inline on desktop.
 */
function KasirProgress({ steps }: { steps: Array<{ label: string; target: string; done: boolean }> }) {
  const next = steps.findIndex((s) => !s.done)
  const doneCount = steps.filter((s) => s.done).length
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })
  const ref = useRef<HTMLElement>(null)
  // While the bar is sticky (phones, tablets), content in `main` keeps the topbar + bar height as scroll margin, so
  // focus and scrollIntoView never land a control under them (WCAG 2.4.11). A margin on `main *`, not the root's
  // scroll padding: that would also push focus returning to the sticky topbar, scrolling the page to the top.
  useEffect(() => {
    const nav = ref.current
    if (!nav) return
    const root = document.documentElement
    const sync = () => {
      const h = nav.getBoundingClientRect().height
      if (getComputedStyle(nav).position === "sticky" && h > 0) root.style.setProperty("--sticky-offset", `${Math.ceil(h) + 64}px`)
      else root.style.removeProperty("--sticky-offset")
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(nav)
    window.addEventListener("resize", sync)
    return () => {
      ro.disconnect()
      window.removeEventListener("resize", sync)
      root.style.removeProperty("--sticky-offset")
    }
  }, [])
  return (
    <nav ref={ref} aria-label="Langkah kiriman" className="sticky top-[calc(3.5rem+var(--vv-top,0px))] z-20 -mx-4 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur md:-mx-6 md:px-6 lg:static lg:mx-0 lg:rounded-xl lg:border lg:px-3">
      <div className="mb-1.5 flex items-center justify-between text-xs lg:hidden">
        <span className="font-medium text-slate-700">{doneCount === steps.length ? "Siap dicetak" : `Langkah ${next + 1} dari ${steps.length}`}</span>
        <span className="text-muted-foreground tabular-nums">{doneCount}/{steps.length} selesai</span>
      </div>
      <div aria-hidden className="mb-2 h-1 overflow-hidden rounded-full bg-slate-100 lg:hidden">
        <div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      {/* `relative`: the sr-only state text is absolutely positioned and must stay inside this scroller (no page overflow). */}
      <ol className="relative flex gap-1.5 overflow-x-auto lg:gap-2">
        {steps.map((s, i) => {
          const current = i === next
          return (
            <li key={s.target} className="flex shrink-0 items-center gap-1.5 lg:flex-1 lg:gap-2">
              <button
                type="button"
                onClick={() => go(s.target)}
                aria-current={current ? "step" : undefined}
                className={`flex h-11 items-center gap-2 rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-9 lg:w-full lg:justify-center ${s.done ? "bg-safe-bg text-safe" : current ? "bg-primary text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
              >
                <span aria-hidden className={`grid size-5 place-items-center rounded-full text-xs font-semibold ${s.done ? "bg-safe text-white" : current ? "bg-white text-primary" : "bg-white text-slate-500"}`}>{s.done ? <CheckIcon className="size-3" strokeWidth={3} /> : i + 1}</span>
                {s.label}
                <span className="sr-only">{s.done ? " (selesai)" : current ? " (langkah berikutnya)" : ""}</span>
              </button>
              {i < steps.length - 1 ? <span aria-hidden className={`hidden h-px w-4 shrink-0 lg:block ${s.done ? "bg-safe" : "bg-slate-200"}`} /> : null}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

