import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import { CameraIcon, CheckIcon, CopyIcon, SendHorizontalIcon, XIcon } from "lucide-react"
import { Button } from "../../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../../components/ui/field"
import { Textarea } from "../../../components/ui/textarea"
import { ErrorState, LoadingState } from "../../../shell/states"
import { api, ApiError } from "../../../lib/api"
import { prepareImage } from "../../../lib/prepare-image"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import type { TicketPrefill } from "../../tiket/create-sheet"
import { useShipmentTickets } from "../../tiket/queries"
import { CreateTicketLauncher } from "../../tiket/shipment-section"
import { canPrepare, claimText, isLateClaim, receivedFor, type ClaimPacket } from "./packet"

const MAX_PHOTOS = 5

/** `Ajukan Klaim`, unfolded in the row: a note and evidence photos, then the local draft (spec 04 §3.2). */
export function ClaimForm({ slug, kind, busy, onSubmit, onCancel }: { slug: string; kind: string; busy: boolean; onSubmit: (b: { note: string | undefined; evidenceIds: string[] }) => void; onCancel: () => void }) {
  const [note, setNote] = useState("")
  const [photos, setPhotos] = useState<Array<{ id: string; name: string }>>([])
  const [uploading, setUploading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])].slice(0, MAX_PHOTOS - photos.length)
    e.target.value = ""
    if (!files.length) return
    setUploading(true)
    setErr(null)
    try {
      for (const picked of files) {
        const f = await prepareImage(picked)
        const up = await fetch("/api/app/media?purpose=claim", { method: "POST", credentials: "same-origin", headers: { "content-type": f.type || "image/jpeg" }, body: f })
        const j = (await up.json().catch(() => null)) as { ok: boolean; data?: { id: string }; error?: { message: string } } | null
        if (!j?.ok) {
          setErr(j?.error?.message ?? "Foto gagal diunggah. Coba lagi.")
          break
        }
        setPhotos((cur) => [...cur, { id: j.data!.id, name: f.name }])
      }
    } catch {
      setErr("Koneksi terputus saat mengunggah foto.")
    } finally {
      setUploading(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!busy && !uploading) onSubmit({ note: note.trim() || undefined, evidenceIds: photos.map((p) => p.id) })
  }
  return (
    <form onSubmit={submit} aria-label={`Klaim INV ${slug.toUpperCase()}`} className="flex flex-col gap-3 rounded-lg border p-3" noValidate>
      {kind === "rusak" ? <p className="text-base md:text-sm">Laporkan paling lambat 3 hari setelah paket diterima. Siapkan video unboxing (MP4/MOV, maks. 10 MB) untuk dilampirkan di Buat Tiket.</p> : null}
      <Field>
        <FieldLabel htmlFor={`klaim-${slug}`}>Keterangan (opsional)</FieldLabel>
        <Textarea id={`klaim-${slug}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Contoh: dus penyok, isi pecah saat dibuka" />
      </Field>
      {photos.length ? (
        <ul aria-label="Foto bukti" className="flex flex-col gap-1 text-base md:text-sm">
          {photos.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">{p.name}</span>
              <Button type="button" variant="ghost" size="icon" className="size-11 md:size-9" aria-label={`Hapus foto ${p.name}`} onClick={() => setPhotos((cur) => cur.filter((x) => x.id !== p.id))}><XIcon aria-hidden /></Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-1">
        {photos.length < MAX_PHOTOS ? (
          <label className="inline-flex h-11 w-fit cursor-pointer items-center gap-2 rounded-lg border px-4 text-base font-medium focus-within:ring-2 focus-within:ring-ring md:h-9 md:text-sm">
            <CameraIcon aria-hidden className="size-4" /> {uploading ? "Mengunggah foto…" : "Tambah foto bukti"}
            <input type="file" accept="image/*" multiple className="sr-only" disabled={uploading} onChange={pick} />
          </label>
        ) : null}
        {err ? <FieldError>{err}</FieldError> : <p className="text-sm text-muted-foreground">Maksimal {MAX_PHOTOS} foto. Foto dari Meja Retur ikut otomatis.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || uploading}>{busy ? "Menyimpan…" : "Buat Draf Klaim"}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>Batal</Button>
      </div>
    </form>
  )
}

/**
 * `Paket klaim`: the claim as text with its photos, read again on every open. The owner turns it into a filled-in claim
 * ticket; copying it stays the way for a claim filed elsewhere.
 */
export function PacketPanel({ claimId, slug }: { claimId: string; slug: string }) {
  const [p, setP] = useState<ClaimPacket | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [copied, setCopied] = useState<"ya" | "gagal" | null>(null)
  const owner = isOwner(useWorkspace())
  const tickets = useShipmentTickets(p && canPrepare(p, owner, []) ? slug : null)
  const canSend = p !== null && !tickets.isPending && canPrepare(p, owner, tickets.data?.items.map((t) => t.type) ?? [])
  const [prefill, setPrefill] = useState<TicketPrefill | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState<string | null>(null)
  async function prepare() {
    if (preparing) return
    setPreparing(true)
    setPrepareError(null)
    try {
      // Read again: the signed photo links last 10 minutes, and somebody may have sent this claim meanwhile.
      const read = () => api<ClaimPacket>(`/claims/${claimId}/packet`)
      const x = await read()
      setP(x)
      if (!canPrepare(x, owner, [])) return setPrepareError("Status klaim ini sudah berubah. Muat ulang halaman untuk melihat yang terbaru.")
      setPrefill({ type: "damaged", packageReceived: receivedFor(x.kind), message: claimText(x), evidence: x.evidence, reread: async () => (await read()).evidence, late: isLateClaim(x) })
      setSheetOpen(true)
    } catch (e) {
      setPrepareError(e instanceof ApiError ? e.body.message : "Klaim belum bisa disiapkan. Coba lagi.")
    } finally {
      setPreparing(false)
    }
  }
  useEffect(() => {
    let live = true
    api<ClaimPacket>(`/claims/${claimId}/packet`)
      .then((x) => {
        if (!live) return
        setError(null)
        setP(x)
      })
      .catch((e) => live && setError(e instanceof ApiError ? e.body.message : "Paket klaim tidak dapat dimuat."))
    return () => { live = false }
  }, [claimId, attempt])
  const text = p ? claimText(p) : ""
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied("ya")
    } catch {
      setCopied("gagal")
    }
  }
  return (
    <section aria-label={`Paket klaim INV ${slug.toUpperCase()}`} className="flex flex-col gap-3 rounded-lg border bg-slate-50 p-3 text-base md:text-sm">
      {error ? <ErrorState message={error} onRetry={() => setAttempt((n) => n + 1)} /> : !p ? <LoadingState label="Memuat paket klaim" rows={3} /> : (
        <>
          <div className="select-text">{text.split("\n").map((line, i) => <p key={i} className={`break-words ${i === 0 ? "font-medium" : "tabular-nums"}`}>{line}</p>)}</div>
          {p.evidence.length ? (
            <p className="flex flex-wrap items-center gap-x-4">
              {p.evidence.map((href, i) => <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline md:min-h-8">Lampiran {i + 1}</a>)}
            </p>
          ) : null}
          {prepareError ? <FieldError>{prepareError}</FieldError> : null}
          <div className="flex flex-wrap items-center gap-2">
            {canSend ? <Button type="button" className="h-auto min-h-11 max-w-full py-2 whitespace-normal md:min-h-9" disabled={preparing} onClick={() => void prepare()}><SendHorizontalIcon aria-hidden /> {preparing ? "Menyiapkan bukti…" : "Siapkan Klaim ke Mengantar"}</Button> : null}
            <Button type="button" variant="outline" onClick={copy}>{copied === "ya" ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Paket Klaim</>}</Button>
            <span role="status" className="text-sm text-muted-foreground">{copied === "gagal" ? "Tidak bisa menyalin otomatis. Blok teks di atas lalu salin." : !owner ? "Klaim dikirim pemilik gerai." : p.evidence.length ? "Tempel di Pesan pada Buat Tiket (khusus pemilik gerai) dan lampirkan fotonya. Tautan lampiran berlaku 10 menit." : "Tempel di Pesan pada Buat Tiket (khusus pemilik gerai)."}</span>
          </div>
          {prefill ? <CreateTicketLauncher open={sheetOpen} onOpenChange={setSheetOpen} shipment={{ slug: p.slug, courier: p.courier_code, trackingId: p.awb_number }} prefill={prefill} /> : null}
        </>
      )}
    </section>
  )
}
