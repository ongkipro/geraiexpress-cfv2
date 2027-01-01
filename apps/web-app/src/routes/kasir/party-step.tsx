import { cn } from "cn"
import { CheckCircle2Icon, MessageCircleIcon, UserPlusIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { AnchorButton } from "../../components/admin/link-button"
import { Panel } from "../../components/admin/page"
import type { Area } from "../../components/area-picker"
import { Badge } from "../../components/ui/badge"
import { Button } from "../../components/ui/button"
import { useIsMobile } from "../../hooks/use-mobile"
import { recipientTooLong } from "../../lib/label-room"
import { api, ApiError } from "../../lib/api"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { PartyPicker, type Contact } from "../kiriman/detail"
import { RecentInvNote } from "../kiriman/recent-inv"
import { RecipientForm, type Recipient as SavedRecipient } from "../kontak/penerima"
import { SenderForm } from "../kontak/pengirim"
import { ContactDialog, RiskChip, type RiskBadge } from "../kontak/shared"
import { StepTitle, type QuoteRequest } from "./quote-panel"
import type { Recipient, Score } from "./types"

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
export function RecentInv({ senderId, recipientId, own }: { senderId: string; recipientId: string; own: string | undefined }) {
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
function ChosenParty({ c, kind, destinationId, onClear, onChange, onShorten, locked = false, cod }: { onShorten: () => void; c: Contact; cod: boolean; kind: "senders" | "recipients"; destinationId: string | null; onClear: () => void; onChange: (c: Contact) => void; locked?: boolean }) {
  const r = c as Recipient
  const areaMismatch = kind === "recipients" && destinationId && r.mengantar_area_id && r.mengantar_area_id !== destinationId
  const phone = c.true_phone ?? c.phone ?? ""
  // Saved before the limit, by the API or from a QR: shortened here, before the parcel is made.
  const long = kind === "recipients" ? recipientTooLong(c) : []
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-slate-100/70 p-3">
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
      {long.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="alert" className="text-xs font-medium text-danger">{long.map((x) => <p key={x}>{x}</p>)}</div>
          <Button type="button" variant="outline" size="sm" onClick={onShorten} disabled={locked}>Singkatkan</Button>
        </div>
      ) : null}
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
    <div className="flex flex-col gap-2 border-t border-slate-200/70 pt-2">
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

export function PartyStep({ kind, value, onPick, onChosen, onUpdate, error, destination, n, initialArea, autoFocus = false, locked = false, cod = false, onAdding, children }: { cod?: boolean; kind: "senders" | "recipients"; value: Contact | null; onPick: (c: Contact | null) => void; /** After a pick from the list (not after a saved form, which returns focus itself). */ onChosen?: () => void; onUpdate?: (c: Contact) => void; error?: string; destination: QuoteRequest | null; n: number; initialArea?: Area | null; autoFocus?: boolean; locked?: boolean; onAdding?: (adding: boolean) => void; children?: ReactNode }) {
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
  // The chosen recipient whose name or address is being shortened; null = the form makes a new contact.
  const [edited, setEdited] = useState<SavedRecipient | null>(null)
  const formTitle = edited ? "Ubah penerima" : `${label} baru`
  function setSheet(open: boolean, initialQ = "", edit: SavedRecipient | null = null) {
    // A second `X Baru` press while the form is open (inline, the button stays on screen) neither remounts it nor
    // starts a new generation: typed data and a save in flight stay (codex R3).
    if (open && adding) return
    if (open) setInline(phone)
    sheetGen.current++
    setSheetId(sheetGen.current)
    setPrefillQuery(open ? initialQ : "")
    // Kept while the sheet closes, so its title does not change on the way out.
    if (open) setEdited(edit)
    setAdding(open)
  }
  function savedIf(id: number, item?: Contact) {
    if (id !== sheetGen.current) return
    saved(item)
  }
  return (
    <Panel className="flex min-w-0 flex-col gap-3 transition-colors focus-within:border-primary/50 md:p-4" aria-labelledby={`pihak-${kind}`}>
      <StepTitle
        n={n}
        done={!!value}
        id={`pihak-${kind}`}
        title={label}
        action={
          // A secondary action (TASK-729): one filled primary per screen, the commit button.
          <Button ref={triggerRef} type="button" variant="ghost" size="sm" disabled={locked} onClick={() => setSheet(true, "")} aria-label={`${label} baru`} className="-mr-1.5 px-1.5 font-semibold whitespace-nowrap text-primary hover:bg-transparent hover:text-primary active:bg-transparent">
            <span className={cn("inline-flex items-center gap-1", !value && !adding && "gx-stabilo gx-stabilo-thin")}><UserPlusIcon aria-hidden /> {label} Baru</span>
          </Button>
        }
      />
      {adding && inline ? (
        <div ref={inlineRef} data-inline-contact className="scroll-mt-20 flex flex-col gap-3 border-t border-slate-200 pt-3">
          <p className="text-sm font-semibold text-foreground">{formTitle}</p>
          {kind === "senders" ? (
            <SenderForm key={sheetId} inline sender={null} owner={isOwner(w)} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => { refocus.current = true; setSheet(false) }} />
          ) : (
            <RecipientForm key={sheetId} inline recipient={edited} canArchive={false} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => { refocus.current = true; setSheet(false) }} initialArea={initialArea ?? null} />
          )}
        </div>
      ) : null}
      {/* Hidden, not unmounted, behind the inline form: `Batal` brings the search back as typed (codex R4). */}
      {value ? (
        <div hidden={adding && inline}>
          <ChosenParty c={value} kind={kind} destinationId={destination?.destinationAreaId ?? null} onClear={() => onPick(null)} onChange={onUpdate ?? onPick} onShorten={() => setSheet(true, "", value as unknown as SavedRecipient)} locked={locked} cod={cod} />
        </div>
      ) : (
        <fieldset hidden={adding && inline} disabled={locked} className="m-0 min-w-0 border-0 p-0">
          <PartyPicker kind={kind} value={value} onPick={(c) => { onPick(c); onChosen?.() }} onCreateNew={(q) => setSheet(true, q)} disabled={locked} limit={4} autoFocus={autoFocus} />
        </fieldset>
      )}
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      {children}
      <ContactDialog
        open={adding && !inline}
        onOpenChange={(open) => setSheet(open)}
        title={edited ? "Ubah Penerima" : `${label} Baru`}
        description={
          edited
            ? "Perubahan tersimpan di Kontak dan dipakai untuk kiriman ini."
            : kind === "recipients"
            ? "Kode pos terisi otomatis dari kelurahan. Langsung dipakai untuk kiriman ini."
            : "Tersimpan ke buku kontak dan langsung dipakai untuk kiriman ini."
        }
      >
        {adding && !inline ? (
          kind === "senders" ? (
            <SenderForm key={sheetId} sender={null} owner={isOwner(w)} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => setSheet(false)} />
          ) : (
            <RecipientForm key={sheetId} recipient={edited} canArchive={false} initialQuery={prefillQuery} onSaved={(item) => savedIf(sheetId, item)} onCancel={() => setSheet(false)} initialArea={initialArea ?? null} />
          )
        ) : null}
      </ContactDialog>
    </Panel>
  )
}
