import { useNavigate } from "@tanstack/react-router"
import { QrCodeIcon } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "../../components/ui/button"
import { Input } from "../../components/ui/input"
import { api, ApiError } from "../../lib/api"
import type { Claim } from "./types"

/** `Pindai QR / buka INV`: a scanner types the QR URL or INV; a mini-site pre-booking prefills this screen (TASK-501). */
export function ScanBox({ onClaim, initial = "", autoFocus = false }: { onClaim: (c: Claim) => void; initial?: string; autoFocus?: boolean }) {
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
      if (err instanceof ApiError && (err.body.code === "DRAFT_NOT_FOUND" || err.body.code === "DRAFT_ALREADY_USED")) {
        try {
          // Asked first: an unknown number is answered here, beside the field, not by an empty page.
          await api(`/shipments/${slug}`)
          await navigate({ to: "/kiriman/$slug", params: { slug }, replace: Boolean(initial) })
        } catch (e2) {
          setMsg(e2 instanceof ApiError && e2.status !== 404 ? e2.body.message : `INV ${slug.toUpperCase()} tidak ditemukan. Periksa nomornya.`)
        }
      } else setMsg(err instanceof ApiError ? err.body.message : "Kode tidak bisa dibuka.")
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
          <Input ref={inputRef} value={code} onChange={(e) => setCode(e.target.value)} placeholder="QR atau INV" autoComplete="off" className="pl-8" disabled={pending} />
        </label>
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Membuka…" : "Buka Draf"}</Button>
      </div>
      {msg ? <p role="alert" className="text-xs text-danger">{msg}</p> : null}
    </form>
  )
}
