import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { SearchIcon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
import { CalloutAlert, ChoiceGroup, type Choice } from "../../components/admin/page"
import { FormAlert } from "../../components/auth/auth-card"
import { Button } from "../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "../../components/ui/sheet"
import { Textarea } from "../../components/ui/textarea"
import { api, ApiError } from "../../lib/api"
import { useFocusInvalid } from "../../lib/focus-invalid"
import { courierLabel } from "../../lib/status"
import { useWorkspace } from "../../shell/workspace"
import { withPhotos } from "../kiriman/kendala/packet"
import { ATTACH_HINT, AttachButton, AttachmentList, useAttachments } from "./attachments"
import { CATEGORIES, CATEGORY_HINT, CREATE_MIN, draftKey, initialType, isClaim, LATE_CLAIM, MAX_ATTACHMENTS, MESSAGE_MAX, messageError, PRIORITIES, takenTickets, TYPE_LABEL, typeBlock, type Category, type Priority, type TicketRow, type TicketType } from "./model"
import { readEvidence } from "./evidence"
import { appendDraft, errorMessage, invalidateLists, lateClaims, readDraft, useShipmentTickets, writeDraft } from "./queries"

export interface TicketShipment {
  slug: string
  courier: string | null
  trackingId: string | null
}

/** A claim prepared in Kendala & Klaim (spec 04 §3.2): the form opens filled in; nothing is sent before `Kirim ke Mengantar`. */
export interface TicketPrefill {
  type: "damaged"
  packageReceived: "received" | "not_received"
  message: string
  /** Signed links of the evidence photos, valid for 10 minutes; `reread` returns fresh ones in the same order. */
  evidence: string[]
  reread: () => Promise<string[]>
  late: boolean
}

/**
 * `Buat Tiket` (visual 06 §5.4): right sheet 480 px on desktop, full height on phones. Opened from the Tiket page
 * (pick an INV), Detail Kiriman and Kendala & Klaim (INV prefilled, type suggested). Courier and resi come from the
 * INV on the server, never from this form (spec 04 §4.4).
 */
export function CreateTicketSheet({
  open,
  onOpenChange,
  shipment,
  suggested,
  prefill,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shipment?: TicketShipment | null
  suggested?: { type: TicketType; category?: Category }
  prefill?: TicketPrefill
}) {
  return (
    // Like ContactDialog: a tap on the page behind never throws away the message and its attachments.
    <Sheet
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (!next && (details.reason === "outside-press" || details.reason === "focus-out")) details.cancel()
        else onOpenChange(next)
      }}
    >
      <SheetContent side="right" className="w-full gap-0 data-[side=right]:w-full sm:max-w-[480px] data-[side=right]:sm:max-w-[480px]">
        <SheetHeader className="border-b border-slate-100 pr-14">
          <SheetTitle>Buat Tiket</SheetTitle>
          <SheetDescription>Pertanyaan atau klaim dikirim ke Mengantar dan kurir; jawabannya muncul di menu Tiket.</SheetDescription>
        </SheetHeader>
        {open ? <CreateForm key={shipment?.slug ?? "baru"} initial={shipment ?? null} suggested={suggested} prefill={prefill} onDone={() => onOpenChange(false)} /> : null}
      </SheetContent>
    </Sheet>
  )
}

/** Brings the claim's evidence photos into the attachment queue; what cannot be read can be tried again. */
function useEvidence(prefill: TicketPrefill | undefined, add: (files: File[]) => void) {
  const [loading, setLoading] = useState(Boolean(prefill?.evidence.length))
  /** Positions (from 1) not read yet. */
  const [missing, setMissing] = useState<number[]>([])
  const [unusable, setUnusable] = useState(0)
  const open = useRef<AbortController | null>(null)
  const take = useCallback(
    (r: Awaited<ReturnType<typeof readEvidence>>, signal: AbortSignal) => {
      if (signal.aborted) return
      if (r.ready.length) add(r.ready)
      setMissing(r.missing)
      setUnusable((x) => x + r.unusable)
      setLoading(false)
    },
    [add],
  )
  useEffect(() => {
    if (!prefill?.evidence.length) return
    const ctrl = new AbortController()
    open.current = ctrl
    void readEvidence(prefill.evidence, prefill.evidence.slice(0, MAX_ATTACHMENTS).map((_, i) => i + 1), ctrl.signal).then((r) => take(r, ctrl.signal))
    return () => ctrl.abort()
  }, [prefill, take])
  async function retry() {
    const signal = open.current?.signal
    if (!prefill || !signal || loading) return
    setLoading(true)
    try {
      take(await readEvidence(await prefill.reread(), missing, signal), signal)
    } catch {
      setLoading(false)
    }
  }
  return { loading, missing: missing.length, unusable, retry }
}

function CreateForm({ initial, suggested, prefill, onDone }: { initial: TicketShipment | null; suggested?: { type: TicketType; category?: Category }; prefill?: TicketPrefill; onDone: () => void }) {
  const w = useWorkspace()
  const owner = w.role === "gerai_admin"
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [ship, setShip] = useState<TicketShipment | null>(initial)
  // The INV's eligibility, hints and existing tickets (Detail Kiriman already has this answer in the cache).
  const elig = useShipmentTickets(ship?.slug ?? null)
  const can = elig.data?.canCreate ?? null
  const opts = { hasAwb: Boolean(ship?.trackingId), owner }
  const [type, setType] = useState<TicketType | null>(null)
  // A prepared claim never falls back to another type: its text belongs to a claim.
  const startType = prefill ? (typeBlock(prefill.type, can, opts) === null ? prefill.type : null) : initialType(suggested?.type, can, opts)
  const effectiveType = type !== null && typeBlock(type, can, opts) === null ? type : startType
  const [category, setCategory] = useState<Category | "">(suggested?.category ?? "")
  const [priority, setPriority] = useState<Priority>("Medium")
  const [received, setReceived] = useState<"received" | "not_received" | null>(prefill?.packageReceived ?? null)
  /** What the operator wrote; null while the prepared text is untouched. */
  // An unsent message is kept per INV in this tab, as a reply is. Not that of a prepared claim: its text is made anew.
  const unsent = (slug: string) => draftKey(w.tenant.id, w.user.id, `baru:${slug}`)
  const [written, setWritten] = useState<string | null>(() => (initial && !prefill && readDraft(unsent(initial.slug))) || null)
  const write = (text: string) => {
    setWritten(text)
    if (ship && !prefill) writeDraft(unsent(ship.slug), text)
  }
  const [errors, setErrors] = useState<Record<string, string>>({})
  // The button stands outside the scroll area: without this an error above the message stays out of sight.
  const [formRef, focusInvalid] = useFocusInvalid()
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const a = useAttachments()
  const evidence = useEvidence(prefill, a.add)
  // The prepared text names the photos that are really attached, until the operator edits it.
  const message = written ?? (prefill ? withPhotos(prefill.message, a.items.filter((x) => !x.error).length) : "")
  // A return claim needs `received` (Mengantar refuses `not_received` for `rts`: that parcel is a damaged/lost claim).
  const pkg = effectiveType === "rts" ? "received" : received

  const typeChoices: Array<Choice<TicketType>> = (["order", "rts", "damaged"] as const)
    .filter((t) => owner || !isClaim(t))
    .map((t) => {
      const block = typeBlock(t, can, opts)
      return { value: t, label: TYPE_LABEL[t], disabled: block !== null, description: block ?? undefined }
    })

  // One ticket per type: a type that is taken leads to its ticket.
  const taken = takenTickets(typeChoices.map((c) => c.value), elig.data?.items ?? [])
  const hint = effectiveType === "order" || effectiveType === "damaged" ? elig.data?.hints[effectiveType] : undefined

  async function submit() {
    if (inFlight.current) return
    const e: Record<string, string> = {}
    if (!ship) e.slug = "Pilih INV yang bermasalah."
    if (!effectiveType) e.type = "Belum ada jenis tiket yang bisa dibuat untuk INV ini."
    if (effectiveType === "order" && !category) e.category = "Pilih kategori kendala."
    if (effectiveType && isClaim(effectiveType) && !pkg) e.packageReceived = "Pilih apakah paket sudah diterima."
    const m = messageError(message, CREATE_MIN)
    if (m) e.message = m
    if (evidence.loading) e.attachments = "Tunggu foto bukti selesai disiapkan."
    else if (a.uploading) e.attachments = "Tunggu lampiran selesai diunggah."
    else if (a.failed) e.attachments = "Coba lagi atau hapus lampiran yang gagal diunggah dulu."
    setErrors(e)
    setFormError(null)
    if (Object.keys(e).length || !ship || !effectiveType) {
      focusInvalid()
      return
    }
    inFlight.current = true
    setPending(true)
    try {
      const body = {
        slug: ship.slug,
        type: effectiveType,
        ...(effectiveType === "order" ? { category, priority } : { packageReceived: pkg }),
        message: message.trim(),
        ...(a.urls.length ? { attachments: a.urls } : {}),
      }
      const r = await api<{ ticket: TicketRow; warning: string | null; messageSent?: boolean }>("/tickets", { body })
      writeDraft(unsent(ship.slug), "")
      if (r.warning) lateClaims.add(r.ticket.ticketId)
      // The ticket already existed and Mengantar added nothing to it: keep the message as that ticket's reply draft.
      if (r.messageSent === false) {
        const key = draftKey(w.tenant.id, w.user.id, r.ticket.ticketId)
        // A locked ticket has no reply field, so there is nowhere to keep the message.
        const locked = r.ticket.isForceClosed
        if (!locked) appendDraft(key, body.message)
        toast.warning("Tiket jenis ini sudah ada. Pesan Anda belum terkirim.", {
          description: locked ? "Tiket itu ditutup karena klaim disetujui penuh, jadi tidak bisa dibalas." : `Pesan disimpan di kolom balasan. Periksa lalu kirim sebagai balasan.${a.urls.length ? " Lampiran perlu ditambahkan lagi." : ""}`,
          duration: 12_000,
        })
      }
      invalidateLists(qc)
      a.clear()
      onDone()
      void navigate({ to: "/tiket/$ticketId", params: { ticketId: r.ticket.ticketId } })
    } catch (err) {
      const b = err instanceof ApiError ? (err.body as ApiError["body"] & { ticketId?: string }) : null
      // One ticket per resi and type: Mengantar already has it, so open that one (spec 04 §4.5).
      if (b?.code === "TICKET_ALREADY_EXISTS" && b.ticketId) {
        invalidateLists(qc)
        onDone()
        void navigate({ to: "/tiket/$ticketId", params: { ticketId: b.ticketId } })
        return
      }
      if (b?.field_errors && Object.keys(b.field_errors).length) {
        setErrors(b.field_errors)
        focusInvalid()
      }
      setFormError(errorMessage(err, "Tiket belum terkirim. Periksa koneksi lalu coba lagi."))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const count = message.trim().length
  return (
    <form
      ref={formRef}
      className="flex min-h-0 flex-1 flex-col"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault()
        void submit()
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        <Field data-invalid={Boolean(errors.slug) || undefined}>
          <FieldLabel htmlFor="tiket-inv">INV *</FieldLabel>
          {initial ? (
            <p id="tiket-inv" className="flex min-h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-base text-slate-900 tabular-nums md:min-h-9 md:text-sm">
              {initial.slug.toUpperCase()} · {courierLabel(initial.courier)} · {initial.trackingId ?? "Belum ada resi"}
            </p>
          ) : (
            <ShipmentPicker value={ship} onChange={(s) => { setShip(s); setType(null); setErrors({}); if (s && !written) setWritten(readDraft(unsent(s.slug)) || null) }} />
          )}
          {errors.slug ? <FieldError>{errors.slug}</FieldError> : null}
          {ship && elig.isError ? <p role="alert" className="text-sm text-danger">{errorMessage(elig.error, "Kelayakan tiket INV ini belum terbaca.")}</p> : null}
        </Field>

        {/* The rest of the form appears once the INV is known (its eligibility decides the types). */}
        {ship ? (
          <>
            {prefill?.late && effectiveType === prefill.type ? <CalloutAlert title={LATE_CLAIM} /> : null}
            <Field data-invalid={Boolean(errors.type) || undefined}>
              <FieldLabel>Jenis *</FieldLabel>
              <ChoiceGroup label="Jenis tiket" layout="column" value={effectiveType} onValueChange={(v) => setType(v)} choices={typeChoices} />
              {taken.map((t) => (
                <p key={t.ticketId} className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                  <span className="tabular-nums">{TYPE_LABEL[t.type]} · {t.ticketId}</span>
                  <Link to="/tiket/$ticketId" params={{ ticketId: t.ticketId }} onClick={onDone} aria-label={`Buka tiket ${t.ticketId}`} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-8">Buka tiket</Link>
                </p>
              ))}
              {hint ? <FormAlert tone="warn" role="status">{hint}</FormAlert> : null}
              {errors.type ? <FieldError>{errors.type}</FieldError> : null}
            </Field>

            {effectiveType === "order" ? (
              <>
                <Field data-invalid={Boolean(errors.category) || undefined}>
                  <FieldLabel htmlFor="tiket-kategori">Kategori *</FieldLabel>
                  <Select items={CATEGORIES.map((c) => ({ value: c.value, label: c.label }))} value={category || null} onValueChange={(v) => setCategory((v as Category | null) ?? "")}>
                    <SelectTrigger id="tiket-kategori" aria-label="Kategori" className="w-full" aria-invalid={Boolean(errors.category) || undefined}>
                      <SelectValue placeholder="Pilih kategori" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {CATEGORIES.map((c) => (
                          <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  {category ? <FieldDescription>{CATEGORY_HINT[category]}</FieldDescription> : null}
                  {errors.category ? <FieldError>{errors.category}</FieldError> : null}
                </Field>
                <Field>
                  <FieldLabel>Prioritas</FieldLabel>
                  <ChoiceGroup label="Prioritas" layout="segmented" value={priority} onValueChange={setPriority} choices={PRIORITIES.map((p) => ({ value: p.value, label: p.label }))} />
                </Field>
              </>
            ) : effectiveType ? (
              <Field data-invalid={Boolean(errors.packageReceived) || undefined}>
                <FieldLabel>Paket diterima? *</FieldLabel>
                <ChoiceGroup
                  label="Paket diterima"
                  layout="row"
                  value={pkg}
                  onValueChange={setReceived}
                  choices={[
                    { value: "not_received", label: "Belum diterima", disabled: effectiveType === "rts" },
                    { value: "received", label: "Sudah diterima" },
                  ]}
                />
                {effectiveType === "rts" ? <FieldDescription>Paket retur yang tidak kembali diajukan sebagai Klaim Rusak/Hilang.</FieldDescription> : null}
                {errors.packageReceived ? <FieldError>{errors.packageReceived}</FieldError> : null}
              </Field>
            ) : null}

            <Field data-invalid={Boolean(errors.message) || undefined}>
              <FieldLabel htmlFor="tiket-pesan">Pesan *</FieldLabel>
              <Textarea
                id="tiket-pesan"
                value={message}
                maxLength={MESSAGE_MAX}
                rows={prefill ? 10 : 5}
                readOnly={evidence.loading}
                aria-describedby="tiket-pesan-hitung"
                aria-invalid={Boolean(errors.message) || undefined}
                placeholder="Jelaskan kendalanya: sejak kapan, apa yang sudah dicek, apa yang diminta."
                onChange={(ev) => write(ev.target.value)}
              />
              <p id="tiket-pesan-hitung" className={cn("text-xs tabular-nums", count > 0 && count < CREATE_MIN ? "text-warn" : "text-muted-foreground")}>
                {count.toLocaleString("id-ID")}/{MESSAGE_MAX.toLocaleString("id-ID")} · min. {CREATE_MIN} karakter
              </p>
              {errors.message ? <FieldError>{errors.message}</FieldError> : null}
            </Field>

            <Field data-invalid={Boolean(errors.attachments) || undefined}>
              <FieldLabel htmlFor="tiket-lampiran">Lampiran</FieldLabel>
              <div className="flex flex-col gap-2">
                <div>
                  <AttachButton a={a} id="tiket-lampiran" disabled={pending || evidence.loading} />
                </div>
                <AttachmentList a={a} />
                {evidence.loading ? <p role="status" className="text-sm text-muted-foreground">Menyiapkan bukti…</p> : null}
                {evidence.missing && !evidence.loading ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p role="alert" className="text-sm text-danger">{evidence.missing} foto bukti belum bisa dibaca.</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => void evidence.retry()}>Coba lagi</Button>
                  </div>
                ) : null}
                {evidence.unusable ? <p role="status" className="text-sm text-warn">{evidence.unusable} berkas tidak bisa disertakan. Lampirkan sendiri.</p> : null}
                {prefill ? <FieldDescription>Foto bukti diunggah ke server Mengantar.</FieldDescription> : null}
                <FieldDescription>{ATTACH_HINT}</FieldDescription>
              </div>
              {errors.attachments ? <FieldError>{errors.attachments}</FieldError> : null}
            </Field>
          </>
        ) : null}
        {formError ? <FormAlert>{formError}</FormAlert> : null}
      </div>
      <SheetFooter className="flex-row justify-end border-t border-slate-100 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>Batal</Button>
        <Button type="submit" disabled={pending || a.uploading || evidence.loading}>{pending ? "Mengirim…" : "Kirim ke Mengantar"}</Button>
      </SheetFooter>
    </form>
  )
}

interface ShipmentHit { slug: string; courier_code: string; awb_number: string | null; recipient: string | null }

/** INV picker for `Buat Tiket` from the Tiket page: search the last 90 days by INV or resi, choose inline (DEC-260). */
function ShipmentPicker({ value, onChange }: { value: TicketShipment | null; onChange: (s: TicketShipment | null) => void }) {
  const [text, setText] = useState("")
  const [q, setQ] = useState("")
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350)
    return () => clearTimeout(t)
  }, [text])
  const hits = useQuery({
    queryKey: ["tiket", "inv-search", q],
    enabled: q.length >= 3,
    staleTime: 60_000,
    queryFn: () => api<{ items: ShipmentHit[] }>(`/shipments?${new URLSearchParams({ tab: "semua", periode: "90d", q, page: "1", limit: "8" })}`),
  })
  if (value) {
    return (
      <div className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-primary bg-brand-tint px-3 text-base text-slate-950 tabular-nums md:min-h-9 md:text-sm">
        <span id="tiket-inv">{value.slug.toUpperCase()} · {courierLabel(value.courier)} · {value.trackingId}</span>
        <Button type="button" variant="link" size="sm" onClick={() => onChange(null)}>Ganti</Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="tiket-inv" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ketik INV atau nomor resi" className="pl-9" autoComplete="off" />
      </div>
      {q.length >= 3 ? (
        hits.isPending ? (
          <p className="text-sm text-muted-foreground">Mencari…</p>
        ) : hits.isError ? (
          <p role="alert" className="text-sm text-danger">{errorMessage(hits.error, "Pencarian gagal.")}</p>
        ) : hits.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Tidak ada kiriman yang cocok dalam 90 hari terakhir.</p>
        ) : (
          <ul aria-label="Hasil pencarian INV" className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200">
            {hits.data.items.map((h) => (
              <li key={h.slug}>
                <button
                  type="button"
                  disabled={!h.awb_number}
                  onClick={() => onChange({ slug: h.slug, courier: h.courier_code, trackingId: h.awb_number })}
                  className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-row-hover focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="font-medium tabular-nums">INV {h.slug.toUpperCase()} · {courierLabel(h.courier_code)}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{h.awb_number ?? "Belum ada resi"}{h.recipient ? ` · ${h.recipient}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <p className="text-xs text-muted-foreground">Minimal 3 karakter. Hanya kiriman yang sudah punya resi bisa dibuatkan tiket.</p>
      )}
    </div>
  )
}
