import { useCallback, useEffect, useRef, useState, type ChangeEvent, type Dispatch, type FormEvent, type SetStateAction } from "react"
import { QuickPeek } from "../quick-peek"
import { FreshLine } from "../../../components/admin/fresh-line"
import { useLoadedAt, useTabReturnReload } from "../../../lib/use-fresh"
import { Link } from "@tanstack/react-router"
import { CameraIcon, CheckCircle2Icon, CheckIcon, CopyIcon, MessageCircleIcon, PackageCheckIcon, TruckIcon } from "lucide-react"
import { CourierLogo } from "../../../components/admin/courier-logo"
import { ReasonForm } from "../../../components/admin/reason-form"
import { AnchorButton, LinkButton } from "../../../components/admin/link-button"
import { Button } from "../../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { useIsMobile } from "../../../hooks/use-mobile"
import { useWibDay } from "../../../hooks/use-wib-day"
import { toast } from "sonner"
import { api, ApiError } from "../../../lib/api"
import { prepareImage } from "../../../lib/prepare-image"
import { courierLabel } from "../../../lib/status"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { ErrorState, LoadingState } from "../../../shell/states"
import { FormAlert } from "../../../components/auth/auth-card"
import { ChoiceGroup, EmptyState, SectionCard, StatusBadge } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../../components/admin/pagination"
import { RefreshFailed } from "../../index/work-cards"
import { shownStatus, type TicketType } from "../../tiket/model"
import { CreateTicketLauncher } from "../../tiket/shipment-section"
import { usePageParam } from "../use-page-param"
import { COND_LABEL, CONDITION, CONDITION_NOTICE } from "./condition"
import { day, isPastStorage, pickupMessage, when } from "./notice"

// `Meja Retur` (spec 04 §2, ADR-0005, visual 07 `/kiriman/retur/:awb`): scan arriving return → condition + photo →
// true sender revealed (audited) → `Kirim Kode Ambil` via WhatsApp → handback by code (or owner ID check).
// Masking-safe names from the server: a masked parcel carries only its printed sender.
interface Parties { sender: string | null; sender_brand: string | null; recipient: string | null }
interface Row extends Parties { slug: string; awb_number: string | null; courier_code: string; condition: string; note: string | null; has_photo: boolean; intake_at: number; storage_deadline_at: number; code_issued_at: number | null; handback_at: number | null; handback_method: string | null; claim_offered: number; conflict: number; cod: number; tickets: Array<{ ticketId: string; type: TicketType; status: string; handled?: boolean }> }
interface Desk { open: Row[]; returned: Row[]; incoming: Array<Parties & { slug: string; awb_number: string | null; courier_code: string; status: string; finished: boolean }>; incomingPage: { page: number; pageSize: number; total: number; totalPages: number } }
type Intake = { slug: string; conflict: boolean; sender: { name: string; phone: string; brand: string | null } | null; awb: string | null }
const parties = (r: Parties) => `${r.sender_brand ?? r.sender ?? "—"} → ${r.recipient ?? "—"}`
const wa = (phone: string) => {
  const digits = phone.replace(/\D/g, "")
  return digits ? `62${digits.replace(/^(62|0)/, "")}` : ""
}

/**
 * Returns that may not come here. Read apart from the desk, so the list never waits for Mengantar; a failed read says
 * nothing.
 */
function ElsewhereBanner({ owner }: { owner: boolean }) {
  const [elsewhere, setElsewhere] = useState(false)
  useEffect(() => {
    let live = true
    api<{ elsewhere: boolean }>("/returns/elsewhere").then((r) => live && setElsewhere(r.elsewhere), () => undefined)
    return () => {
      live = false
    }
  }, [])
  if (!elsewhere) return null
  return (
    <FormAlert tone="warn" role="status" filled className="font-normal">
      Sebagian retur JNE, SiCepat, SAP, dan SPX mungkin dikirim ke alamat retur lain yang diatur di Mengantar, bukan ke gerai.{" "}
      {owner ? <>Periksa di <Link to="/pengaturan/mengantar" className="font-medium underline underline-offset-4">Pengaturan › Mengantar</Link>.</> : "Tanyakan pemilik sebelum menjanjikan retur."}
    </FormAlert>
  )
}

export function MejaRetur() {
  const w = useWorkspace()
  const [d, setD] = useState<Desk | null>(null)
  const [openPage, setOpenPage] = usePageParam()
  const [incomingPage, setIncomingPage] = usePageParam("jalan")
  const [returnedPage, setReturnedPage] = usePageParam("selesai")
  const [error, setError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [last, setLast] = useState<Intake | null>(null)
  const { loadedAt, mark } = useLoadedAt()
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Desk>(`/returns?page=${incomingPage}`)
      .then((x) => {
        if (mine !== gen.current) return
        setError(null)
        setRetrying(false)
        setD(x)
        mark()
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setError(e instanceof ApiError ? e.body.message : "Meja Retur tidak dapat dimuat.")
        setRetrying(false)
      })
  }, [mark, incomingPage])
  useEffect(load, [load])
  useTabReturnReload(load, loadedAt)
  const retry = () => {
    setRetrying(true)
    load()
  }
  // A toast: the row that answered is gone and can stand several screens below the top. What was received before is old news, unless it still asks for attention.
  const done = (text: string) => {
    toast.success(text, { position: "top-center" })
    setLast((cur) => (cur?.conflict ? cur : null))
    load()
  }
  // A failed refresh keeps the desk: the operator may be halfway through a parcel, with its photo taken.
  if (!d) return error ? <ErrorState message={error} onRetry={retry} pending={retrying} /> : <LoadingState label="Memuat Meja Retur" />
  const openPaged = paginate(d.open, openPage, DEFAULT_PAGE_SIZE)
  const returnedPaged = paginate(d.returned, returnedPage, DEFAULT_PAGE_SIZE)
  return (
    <div className="mb-6 flex flex-col gap-6">
      {error ? <RefreshFailed at={loadedAt} retrying={retrying} onRetry={retry} /> : <FreshLine at={loadedAt} onRefresh={load} />}
      {d.incomingPage.total > 0 ? <ElsewhereBanner owner={isOwner(w)} /> : null}
      <IntakeForm onDone={(r) => { setLast(r); load() }} />
      {last ? <LastIntake r={last} /> : null}
      <SectionCard id="di-gerai" icon={PackageCheckIcon} title={`Di gerai, menunggu diambil (${d.open.length})`} flush>
        {d.open.length === 0 ? <EmptyState icon={PackageCheckIcon} title="Tidak ada paket retur yang menunggu." /> : (
          <>
            <ul className="divide-y divide-slate-100">
              {openPaged.items.map((r) => <OpenRow key={r.slug} r={r} owner={isOwner(w)} onChange={done} />)}
            </ul>
            {openPaged.totalPages > 1 ? (
              <div className="border-t border-slate-100 px-4 py-3 md:px-5">
                <PageNav page={openPaged.page} totalPages={openPaged.totalPages} total={openPaged.total} pageSize={openPaged.pageSize} onPageChange={setOpenPage} itemLabel="paket retur" />
              </div>
            ) : null}
          </>
        )}
      </SectionCard>
      {d.incomingPage.total ? (
        <SectionCard id="dalam-jalan" icon={TruckIcon} title={`Retur dalam perjalanan (${d.incomingPage.total.toLocaleString("id-ID")})`} flush>
          <ul className="divide-y divide-slate-100">
            {d.incoming.map((i) => (
              <IncomingRow
                key={i.slug}
                i={i}
                owner={isOwner(w)}
                // When the last row of a page leaves, the server answers with the page before it.
                onClosed={() => done(`INV ${i.slug.toUpperCase()} dicatat diterima di alamat retur lain.`)}
              />
            ))}
          </ul>
          <div className="border-t border-slate-100 px-4 py-3 md:px-5">
            {/* A page that could not be read is still the asked one: the same button asks for it again. */}
            <PageNav {...d.incomingPage} onPageChange={(p) => (p === incomingPage ? load() : setIncomingPage(p))} itemLabel="retur berjalan" />
          </div>
        </SectionCard>
      ) : null}
      {d.returned.length ? (
        <SectionCard id="selesai" icon={CheckCircle2Icon} title="Sudah diserahkan (7 hari)" flush>
          <ul className="divide-y divide-slate-100">
            {returnedPaged.items.map((r) => (
              <li key={r.slug} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-base md:px-5 md:text-sm tabular-nums">
                <span>
                  <span className="inline-flex items-center gap-1"><Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0">INV {r.slug.toUpperCase()}</Link><QuickPeek slug={r.slug} /></span>
                  {r.handback_at ? ` · ${when(r.handback_at)}` : ""} · {r.handback_method === "code" ? "dengan Kode Ambil" : "cek identitas oleh pemilik"}
                  <span className="block text-sm text-muted-foreground">{parties(r)}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-100 px-4 py-3 md:px-5">
            <PageNav page={returnedPaged.page} totalPages={returnedPaged.totalPages} total={returnedPaged.total} pageSize={returnedPaged.pageSize} onPageChange={setReturnedPage} itemLabel="retur selesai" />
          </div>
        </SectionCard>
      ) : null}
    </div>
  )
}

/** One return on its way. A finished one can be closed by the owner when it went to another address (spec 04 §2). */
function IncomingRow({ i, owner, onClosed }: { i: Desk["incoming"][number]; owner: boolean; onClosed: () => void }) {
  const [closing, setClosing] = useState(false)
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-base md:px-5 md:text-sm tabular-nums">
      <span>
        <span className="inline-flex items-center gap-1"><Link to="/kiriman/$slug" params={{ slug: i.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0">INV {i.slug.toUpperCase()}</Link><QuickPeek slug={i.slug} /></span>
        {" · "}{courierLabel(i.courier_code)}{i.awb_number ? ` · ${i.awb_number}` : ""}
        <span className="block text-sm text-muted-foreground">{parties(i)}</span>
        {i.finished ? <StatusBadge tone="warn" className="mt-1">Kurir: sudah diantar kembali</StatusBadge> : null}
      </span>
      {owner && i.finished && !closing ? <Button variant="outline" size="sm" onClick={() => setClosing(true)}>Diterima di Alamat Retur Lain</Button> : null}
      {closing ? (
        <div className="basis-full pt-2">
          <ReasonForm
            title={`Tutup retur INV ${i.slug.toUpperCase()}`}
            label="Alasan menutup retur ini (dicatat)"
            hint="Paket keluar dari daftar ini saja. Status dan klaim tidak berubah, dan paket tetap bisa dipindai di Meja Retur bila akhirnya tiba."
            submitLabel="Ya, Tutup Retur"
            onSubmit={(reason) => api(`/returns/${i.slug}/elsewhere`, { body: { reason } }).then(onClosed)}
            onCancel={() => setClosing(false)}
          />
        </div>
      ) : null}
    </li>
  )
}

interface Draft { condition: string | null; photo: { id: string; name: string } | null; note: string }
type Errors = Record<string, string>

/** Condition, photo and note of a returned parcel: the same fields at intake and in `Ubah Kondisi`. */
function ConditionFields({ id, draft, setDraft, errors, setErrors, uploading, setUploading, hasPhoto = false }: {
  id: string
  draft: Draft
  setDraft: Dispatch<SetStateAction<Draft>>
  errors: Errors
  setErrors: Dispatch<SetStateAction<Errors>>
  uploading: boolean
  setUploading: (v: boolean) => void
  /** The intake already holds a photo, which stays unless a new one is taken. */
  hasPhoto?: boolean
}) {
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ""
    if (!f) return
    setUploading(true)
    setErrors((cur) => ({ ...cur, photo: "" }))
    try {
      const ready = await prepareImage(f)
      const up = await fetch("/api/app/media?purpose=return_photo", { method: "POST", credentials: "same-origin", headers: { "content-type": ready.type || "image/jpeg" }, body: ready })
      const j = (await up.json().catch(() => null)) as { ok: boolean; data?: { id: string }; error?: { message: string } } | null
      if (j?.ok) setDraft((cur) => ({ ...cur, photo: { id: j.data!.id, name: f.name } }))
      else setErrors((cur) => ({ ...cur, photo: j?.error?.message ?? "Foto gagal diunggah. Coba lagi." }))
    } catch {
      setErrors((cur) => ({ ...cur, photo: "Koneksi terputus saat mengunggah foto." }))
    } finally {
      setUploading(false)
    }
  }
  const notice = draft.condition ? CONDITION_NOTICE[draft.condition] : undefined
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-base md:text-sm font-medium">Kondisi paket</legend>
        <ChoiceGroup label="Kondisi paket" value={draft.condition} onValueChange={(condition) => setDraft((cur) => ({ ...cur, condition }))} choices={CONDITION.map(([value, label]) => ({ value, label }))} />
        {errors.condition ? <FieldError>{errors.condition}</FieldError> : null}
        {notice ? <FormAlert tone="warn" role="status" filled>{notice}</FormAlert> : null}
      </fieldset>
      <div className="flex flex-col gap-1">
        <label className="inline-flex h-11 w-fit max-w-full cursor-pointer items-center gap-2 rounded-lg border px-4 text-base md:text-sm font-medium focus-within:ring-2 focus-within:ring-ring">
          <CameraIcon aria-hidden className="size-4 shrink-0" /> <span className="truncate">{uploading ? "Mengunggah foto…" : draft.photo ? `Foto: ${draft.photo.name}` : hasPhoto ? "Ganti foto paket" : "Ambil foto paket"}</span>
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={uploading} onChange={pick} />
        </label>
        {errors.photo ? <FieldError>{errors.photo}</FieldError> : <p className="text-base md:text-sm text-muted-foreground">{hasPhoto ? "Foto yang sudah ada tetap dipakai bila tidak diganti." : "Wajib untuk paket penyok, rusak, atau terbuka."}</p>}
      </div>
      <Field><FieldLabel htmlFor={id}>Catatan (opsional)</FieldLabel><Input id={id} value={draft.note} onChange={(e) => setDraft((cur) => ({ ...cur, note: e.target.value }))} maxLength={200} /></Field>
    </>
  )
}

const BLANK: Draft = { condition: null, photo: null, note: "" }

function IntakeForm({ onDone }: { onDone: (r: Intake) => void }) {
  // The scanner types into the field: ready on open and after each parcel. Phones keep the keyboard closed.
  const phone = useIsMobile()
  const input = useRef<HTMLInputElement>(null)
  const conditionBox = useRef<HTMLDivElement>(null)
  const [code, setCode] = useState("")
  const [draft, setDraft] = useState<Draft>(BLANK)
  const [uploading, setUploading] = useState(false)
  const [fields, setFields] = useState<Errors>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || uploading || !draft.condition) return
    setPending(true)
    setFields({})
    setMsg(null)
    try {
      const r = await api<Intake>("/returns/intake", { body: { code, condition: draft.condition, photoId: draft.photo?.id, note: draft.note } })
      setCode("")
      setDraft(BLANK)
      if (!phone) input.current?.focus()
      onDone(r)
    } catch (err) {
      if (err instanceof ApiError) {
        setFields(err.body.field_errors ?? {})
        setMsg(err.body.message)
      } else setMsg("Gagal menerima paket retur.")
    } finally {
      setPending(false)
    }
  }
  return (
    <SectionCard id="terima-retur" icon={PackageCheckIcon} title="Terima paket retur">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field data-invalid={fields.code ? true : undefined}>
        <FieldLabel htmlFor="retur-code">Pindai resi atau INV</FieldLabel>
        <Input
          id="retur-code"
          ref={input}
          autoFocus={!phone}
          placeholder="Arahkan pemindai ke barcode"
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            // Scanners end with Enter: the parcel is never saved before someone looked at it and chose its condition.
            e.preventDefault()
            if (code.trim()) conditionBox.current?.querySelector<HTMLElement>("[role=radio]")?.focus()
          }}
        />
        {fields.code ? <FieldError>{fields.code}</FieldError> : null}
      </Field>
      <div ref={conditionBox} className="contents">
        <ConditionFields id="retur-note" draft={draft} setDraft={setDraft} errors={fields} setErrors={setFields} uploading={uploading} setUploading={setUploading} />
      </div>
      {msg ? <FormAlert>{msg}</FormAlert> : null}
      <div><Button type="submit" size="lg" disabled={pending || uploading || !code.trim() || !draft.condition}>{pending ? "Menyimpan…" : uploading ? "Mengunggah foto…" : "Terima Paket Retur"}</Button></div>
      </form>
    </SectionCard>
  )
}

/** Corrects condition, photo or note while the parcel is still at the gerai (spec 04 §2). */
function EditCondition({ r, onClose, onSaved }: { r: Row; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<Draft>({ condition: r.condition, photo: null, note: r.note ?? "" })
  const [uploading, setUploading] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || uploading) return
    setPending(true)
    setErrors({})
    setMsg(null)
    try {
      await api(`/returns/${r.slug}/condition`, { body: { condition: draft.condition, photoId: draft.photo?.id, note: draft.note } })
      onSaved()
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors ?? {})
        setMsg(err.body.message)
      } else setMsg("Kondisi paket gagal disimpan. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  return (
    <form onSubmit={submit} aria-label={`Ubah kondisi INV ${r.slug.toUpperCase()}`} className="flex flex-col gap-4 border-t pt-3" noValidate>
      <ConditionFields id={`catatan-${r.slug}`} draft={draft} setDraft={setDraft} errors={errors} setErrors={setErrors} uploading={uploading} setUploading={setUploading} hasPhoto={r.has_photo} />
      {msg ? <FormAlert>{msg}</FormAlert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || uploading}>{pending ? "Menyimpan…" : "Simpan Kondisi"}</Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>Batal</Button>
      </div>
    </form>
  )
}

function LastIntake({ r }: { r: Intake }) {
  return (
    <FormAlert tone="safe" filled>
      INV {r.slug.toUpperCase()} diterima di gerai.
      {r.sender ? <span className="block font-normal">Pengirim asli: <span className="font-medium">{r.sender.brand ? `${r.sender.brand} (${r.sender.name})` : r.sender.name}</span> · <span className="tabular-nums">{r.sender.phone}</span></span> : null}
      {r.conflict ? <span className="mt-1 block text-danger">Status Mengantar bertentangan dengan paket yang ada di gerai. Pemilik akan melihatnya di Kendala & Klaim.</span> : null}
    </FormAlert>
  )
}

/** A damaged return: the way to its claim. Only the owner files, and a return claim pays back COD orders outside SPX only. */
function DamagedClaim({ r, owner }: { r: Row; owner: boolean }) {
  const [ticketOpen, setTicketOpen] = useState(false)
  const damaged = r.tickets.find((t) => t.type === "damaged")
  const rts = r.tickets.find((t) => t.type === "rts")
  return (
    <>
      {damaged ? (
        <LinkButton to="/tiket/$ticketId" params={{ ticketId: damaged.ticketId } as never} variant="outline">Lihat Tiket · {shownStatus(damaged).label}</LinkButton>
      ) : (
        <LinkButton to="/kiriman" search={{ tab: "kendala", bucket: "bisa_klaim" } as never} variant="outline">Buka Bisa Klaim</LinkButton>
      )}
      {rts ? (
        <LinkButton to="/tiket/$ticketId" params={{ ticketId: rts.ticketId } as never} variant="outline">Lihat Tiket{damaged ? " Retur" : ""} · {shownStatus(rts).label}</LinkButton>
      ) : null}
      {owner && r.awb_number && r.cod && r.courier_code !== "spx" && !rts ? (
        <>
          <Button variant="outline" onClick={() => setTicketOpen(true)}>Buat Tiket</Button>
          <CreateTicketLauncher open={ticketOpen} onOpenChange={setTicketOpen} shipment={{ slug: r.slug, courier: r.courier_code, trackingId: r.awb_number }} suggested={{ type: "rts" }} />
        </>
      ) : null}
    </>
  )
}

function OpenRow({ r, owner, onChange }: { r: Row; owner: boolean; onChange: (done: string) => void }) {
  const today = useWibDay()
  const [code, setCode] = useState("")
  const [reason, setReason] = useState("")
  const [override, setOverride] = useState(false)
  const [share, setShare] = useState<{ phone: string; name: string; pickupCode: string } | null>(null)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [fieldErr, setFieldErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function sendCode() {
    // One request at a time: a double tap would issue a second code and void the one already sent.
    if (busy) return
    setBusy(true)
    setFieldErr(null)
    try {
      const x = await api<{ code: string }>(`/returns/${r.slug}/code`, { body: {} })
      const sender = await api<{ name: string; phone: string; brand: string | null }>(`/shipments/${r.slug}/reveal-sender`, { body: { reason: "Kirim Kode Ambil retur" } })
      setShare({ phone: wa(sender.phone), name: sender.brand ?? sender.name, pickupCode: x.code })
      setCopied(false)
    } catch (e) {
      setFieldErr(e instanceof ApiError ? e.body.message : "Gagal membuat Kode Ambil.")
    } finally {
      setBusy(false)
    }
  }
  // Built while showing, so it always names the condition as it is now.
  const shareUrl = share?.phone ? `https://wa.me/${share.phone}?text=${encodeURIComponent(pickupMessage(r, share.name, share.pickupCode, today))}` : null
  async function handback(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setFieldErr(null)
    try {
      await api(`/returns/${r.slug}/handback`, { body: override ? { override: { reason } } : { code } })
      onChange(`INV ${r.slug.toUpperCase()} sudah diserahkan ke pengirim.`)
    } catch (err) {
      setFieldErr(err instanceof ApiError ? err.body.message : "Gagal menyerahkan paket.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="flex flex-col gap-3 px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5">
          <CourierLogo code={r.courier_code} name={courierLabel(r.courier_code)} decorative className="size-7 shrink-0 p-0.5" />
          <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline tabular-nums md:min-h-6">INV {r.slug.toUpperCase()}</Link>
          <QuickPeek slug={r.slug} />
        </span>
        <span className="text-base md:text-sm text-muted-foreground tabular-nums">{courierLabel(r.courier_code)} · {r.awb_number} · diterima {when(r.intake_at)}</span>
      </div>
      <p className="text-base md:text-sm font-medium break-words">{parties(r)}</p>
      <div className="flex flex-wrap items-center gap-2 text-base md:text-sm">
        <StatusBadge tone={r.condition === "baik" ? "safe" : "warn"}>Kondisi: {COND_LABEL[r.condition] ?? r.condition}</StatusBadge>
        {isPastStorage(r.storage_deadline_at, today) ? <StatusBadge tone="warn" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">Lewat batas simpan {day(r.storage_deadline_at)}</StatusBadge> : <span className="text-muted-foreground tabular-nums">Simpan sampai {day(r.storage_deadline_at)}</span>}
        {r.conflict ? <StatusBadge tone="danger">Status bertentangan</StatusBadge> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 max-md:[&>*]:grow max-md:[&>*]:px-1.5">
        {r.claim_offered ? <DamagedClaim r={r} owner={owner} /> : null}
        <Button variant="outline" disabled={busy} onClick={sendCode}><MessageCircleIcon aria-hidden /> {r.code_issued_at || share ? "Kirim Ulang Kode Ambil" : "Kirim Kode Ambil"}</Button>
        <Button variant="outline" disabled={busy} aria-expanded={editing} onClick={() => setEditing((x) => !x)}>Ubah Kondisi</Button>
        {shareUrl ? <AnchorButton href={shareUrl} target="_blank" rel="noopener noreferrer">Buka WhatsApp</AnchorButton> : null}
        {share ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              navigator.clipboard?.writeText(share.pickupCode)?.then(
                () => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 2000)
                },
                () => undefined,
              )
            }}
          >
            {copied ? <><CheckIcon aria-hidden /> Kode {share.pickupCode} tersalin</> : <><CopyIcon aria-hidden /> Salin Kode: {share.pickupCode}</>}
          </Button>
        ) : null}
      </div>
      {editing ? <EditCondition r={r} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChange("Kondisi paket diperbarui.") }} /> : null}
      <form onSubmit={handback} className="flex flex-wrap items-end gap-2" noValidate>
        {override ? (
          <Field className="min-w-0 flex-1 max-md:basis-full"><FieldLabel htmlFor={`alasan-${r.slug}`}>Identitas yang dicek dan alasan (min. 5 karakter)</FieldLabel><Input id={`alasan-${r.slug}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></Field>
        ) : (
          <Field className="w-28 md:w-40"><FieldLabel htmlFor={`kode-${r.slug}`}>Kode Ambil</FieldLabel><Input id={`kode-${r.slug}`} inputMode="numeric" maxLength={4} className="tabular-nums" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
        )}
        <Button type="submit" className="max-md:grow" disabled={busy || (override ? reason.trim().length < 5 : code.length !== 4)}>{busy ? "Memproses…" : "Serahkan ke Pengirim"}</Button>
        {owner ? <Button type="button" variant="outline" className="max-md:grow" disabled={busy} onClick={() => setOverride((x) => !x)}>{override ? "Pakai Kode Ambil" : "Tanpa kode (cek KTP)"}</Button> : null}
      </form>
      {fieldErr ? <FormAlert>{fieldErr}</FormAlert> : null}
    </li>
  )
}
