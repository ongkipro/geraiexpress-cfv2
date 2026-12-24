import { useEffect, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { SearchIcon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
import { ChoiceGroup, type Choice } from "../../components/admin/page"
import { Button } from "../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "../../components/ui/sheet"
import { Textarea } from "../../components/ui/textarea"
import { api, ApiError } from "../../lib/api"
import { courierLabel } from "../../lib/status"
import { useWorkspace } from "../../shell/workspace"
import { ATTACH_HINT, AttachButton, AttachmentList, useAttachments } from "./attachments"
import { CATEGORIES, CREATE_MIN, draftKey, initialType, isClaim, joinDraft, MESSAGE_MAX, messageError, PRIORITIES, TYPE_LABEL, typeBlock, type CanCreate, type Category, type Priority, type TicketRow, type TicketType } from "./model"
import { errorMessage, invalidateLists, lateClaims, readDraft, useShipmentTickets, writeDraft } from "./queries"

export interface TicketShipment {
  slug: string
  courier: string | null
  trackingId: string | null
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
  canCreate,
  suggested,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shipment?: TicketShipment | null
  canCreate?: CanCreate | null
  suggested?: { type: TicketType; category?: Category }
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 data-[side=right]:w-full sm:max-w-[480px] data-[side=right]:sm:max-w-[480px]">
        <SheetHeader className="border-b border-slate-100 pr-14">
          <SheetTitle>Buat Tiket</SheetTitle>
          <SheetDescription>Pertanyaan atau klaim dikirim ke Mengantar dan kurir; jawabannya muncul di menu Tiket.</SheetDescription>
        </SheetHeader>
        {open ? <CreateForm key={shipment?.slug ?? "baru"} initial={shipment ?? null} canCreate={canCreate ?? null} suggested={suggested} onDone={() => onOpenChange(false)} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function CreateForm({ initial, canCreate, suggested, onDone }: { initial: TicketShipment | null; canCreate: CanCreate | null; suggested?: { type: TicketType; category?: Category }; onDone: () => void }) {
  const w = useWorkspace()
  const owner = w.role === "gerai_admin"
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [ship, setShip] = useState<TicketShipment | null>(initial)
  // The INV's eligibility: given by the caller when it already has it (Detail Kiriman), else read once.
  const elig = useShipmentTickets(ship && !canCreate ? ship.slug : null)
  const can = canCreate ?? elig.data?.canCreate ?? null
  const opts = { hasAwb: Boolean(ship?.trackingId), owner }
  const [type, setType] = useState<TicketType | null>(null)
  const effectiveType = type !== null && typeBlock(type, can, opts) === null ? type : initialType(suggested?.type, can, opts)
  const [category, setCategory] = useState<Category | "">(suggested?.category ?? "")
  const [priority, setPriority] = useState<Priority>("Medium")
  const [received, setReceived] = useState<"received" | "not_received" | null>(null)
  const [message, setMessage] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const a = useAttachments()
  // A return claim needs `received` (Mengantar refuses `not_received` for `rts`: that parcel is a damaged/lost claim).
  const pkg = effectiveType === "rts" ? "received" : received

  const typeChoices: Array<Choice<TicketType>> = (["order", "rts", "damaged"] as const)
    .filter((t) => owner || !isClaim(t))
    .map((t) => {
      const block = typeBlock(t, can, opts)
      return { value: t, label: TYPE_LABEL[t], disabled: block !== null, description: block ?? undefined }
    })

  async function submit() {
    if (inFlight.current) return
    const e: Record<string, string> = {}
    if (!ship) e.slug = "Pilih INV yang bermasalah."
    if (!effectiveType) e.type = "Belum ada jenis tiket yang bisa dibuat untuk INV ini."
    if (effectiveType === "order" && !category) e.category = "Pilih kategori kendala."
    if (effectiveType && isClaim(effectiveType) && !pkg) e.packageReceived = "Pilih apakah paket sudah diterima."
    const m = messageError(message, CREATE_MIN)
    if (m) e.message = m
    if (a.uploading) e.attachments = "Tunggu lampiran selesai diunggah."
    else if (a.failed) e.attachments = "Hapus lampiran yang gagal diunggah dulu."
    setErrors(e)
    setFormError(null)
    if (Object.keys(e).length || !ship || !effectiveType) return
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
      if (r.warning) lateClaims.add(r.ticket.ticketId)
      // The ticket already existed and Mengantar added nothing to it: keep the message as that ticket's reply draft.
      if (r.messageSent === false) {
        const key = draftKey(w.tenant.id, w.user.id, r.ticket.ticketId)
        // A locked ticket has no reply field, so there is nowhere to keep the message.
        const locked = r.ticket.isForceClosed
        if (!locked) writeDraft(key, joinDraft(readDraft(key), body.message))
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
      if (b?.field_errors && Object.keys(b.field_errors).length) setErrors(b.field_errors)
      setFormError(errorMessage(err, "Tiket belum terkirim. Periksa koneksi lalu coba lagi."))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const count = message.trim().length
  return (
    <form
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
            <ShipmentPicker value={ship} onChange={(s) => { setShip(s); setType(null); setErrors({}) }} />
          )}
          {errors.slug ? <FieldError>{errors.slug}</FieldError> : null}
          {ship && !canCreate && elig.isError ? <FieldError>{errorMessage(elig.error, "Kelayakan tiket INV ini belum terbaca.")}</FieldError> : null}
        </Field>

        {/* The rest of the form appears once the INV is known (its eligibility decides the types). */}
        {ship ? (
          <>
            <Field data-invalid={Boolean(errors.type) || undefined}>
              <FieldLabel>Jenis *</FieldLabel>
              <ChoiceGroup label="Jenis tiket" layout="column" value={effectiveType} onValueChange={(v) => setType(v)} choices={typeChoices} />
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
                rows={5}
                aria-describedby="tiket-pesan-hitung"
                aria-invalid={Boolean(errors.message) || undefined}
                placeholder="Jelaskan kendalanya: sejak kapan, apa yang sudah dicek, apa yang diminta."
                onChange={(ev) => setMessage(ev.target.value)}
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
                  <AttachButton a={a} id="tiket-lampiran" disabled={pending} />
                </div>
                <AttachmentList a={a} />
                <FieldDescription>{ATTACH_HINT}</FieldDescription>
              </div>
              {errors.attachments ? <FieldError>{errors.attachments}</FieldError> : null}
            </Field>
          </>
        ) : null}
        {formError ? <p role="alert" className="border-l-4 border-danger py-1 pl-3 text-sm font-medium text-danger">{formError}</p> : null}
      </div>
      <SheetFooter className="flex-row justify-end border-t border-slate-100">
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>Batal</Button>
        <Button type="submit" disabled={pending || a.uploading}>{pending ? "Mengirim…" : "Kirim ke Mengantar"}</Button>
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
      <div className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-primary bg-accent px-3 text-base tabular-nums md:min-h-9 md:text-sm">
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
                  className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-slate-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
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
