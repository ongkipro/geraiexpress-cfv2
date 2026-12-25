import { useState } from "react"
import { ArchiveRestoreIcon } from "lucide-react"
import { Panel } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"

/** `Pulihkan`: undoes `Arsipkan`, owner only. It loses nothing, so it asks no confirmation; a refusal says why right here. */
export function UnarchivePanel({ kind, id, onDone }: { kind: "senders" | "recipients"; id: string; onDone: () => void }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function unarchive() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api(`/contacts/${kind}/${id}/unarchive`, { body: {} })
      onDone()
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : "Kontak belum dipulihkan. Periksa koneksi, lalu coba lagi.")
    } finally {
      setPending(false)
    }
  }
  return (
    <Panel className="flex flex-col gap-3 border-warn/35 bg-warn-bg/40 md:flex-row md:items-center md:justify-between">
      <div className="flex items-start gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-warn-bg text-warn">
          <ArchiveRestoreIcon className="size-4" />
        </span>
        <div className="flex flex-col gap-1 text-sm">
          <p className="font-semibold text-slate-950">Kontak ini diarsipkan</p>
          <p className="text-muted-foreground">Pulihkan agar kontak ini muncul lagi di daftar {kind === "senders" ? "pengirim" : "penerima"}.</p>
          {error ? <div className="mt-1"><FormAlert>{error}</FormAlert></div> : null}
        </div>
      </div>
      <Button variant="outline" className="w-full shrink-0 bg-white md:w-auto" disabled={pending} onClick={() => void unarchive()}>{pending ? "Memulihkan…" : "Pulihkan"}</Button>
    </Panel>
  )
}
