import { useState } from "react"
import { CopyIcon, MessageCircleIcon, UserIcon } from "lucide-react"
import { FormAlert } from "@shared/components/auth/auth-card"
import { AnchorButton } from "@shared/components/admin/link-button"
import { SectionCard } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { toast } from "@shared/components/ui/sonner"
import { api, ApiError } from "../../lib/api"
import { totpRedirect } from "../../lib/step-up"

interface Owner { name: string; email: string; whatsapp: string | null }

/** `Pemilik gerai`: nothing is sent to the page before `Tampilkan Kontak`, and every opening is in the audit log. */
export function OwnerContact({ slug }: { slug: string }) {
  const [owner, setOwner] = useState<Owner | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  async function show() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      setOwner((await api<{ owner: Owner | null }>(`/gerai/${encodeURIComponent(slug)}/kontak`)).owner)
    } catch (e) {
      if (e instanceof ApiError && e.body.code === "TOTP_RECENT_REQUIRED") return totpRedirect(window.location.pathname)
      setError(e instanceof ApiError ? e.body.message : "Kontak gagal dibuka. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  const copy = (label: string, text: string) =>
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text))
      .then(() => toast.success(`${label} disalin.`), () => toast.warning("Tidak bisa menyalin otomatis. Blok teks lalu salin."))
  // Digits only, `0812…` or `62812…`: the number is typed by hand at registration.
  const digits = (owner?.whatsapp ?? "").replace(/\D/g, "").replace(/^(62|0)/, "")
  return (
    <SectionCard icon={UserIcon} title="Pemilik gerai">
      {owner ? (
        <div className="flex flex-col gap-4 text-sm">
          <p className="font-medium">{owner.name}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-all">{owner.email}</span>
            <Button type="button" variant="outline" className="h-11 md:h-9" aria-label="Salin email" onClick={() => copy("Email", owner.email)}><CopyIcon aria-hidden /> Salin</Button>
          </div>
          {owner.whatsapp ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="tabular-nums">{owner.whatsapp}</span>
                <span className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="h-11 md:h-9" aria-label="Salin nomor" onClick={() => copy("Nomor", owner.whatsapp!)}><CopyIcon aria-hidden /> Salin</Button>
                  {digits ? <AnchorButton variant="outline" className="h-11 md:h-9" href={`https://wa.me/62${digits}`} target="_blank" rel="noopener noreferrer"><MessageCircleIcon aria-hidden /> Buka WhatsApp</AnchorButton> : null}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">Nomor saat mendaftar; bisa sudah berubah.</p>
            </div>
          ) : null}
        </div>
      ) : owner === null ? (
        <p className="text-sm text-muted-foreground">Kontak pemilik tidak tersedia.</p>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">Nama, email, dan nomor pemilik. Setiap kali dibuka, dicatat di log audit.</p>
          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => void show()} disabled={pending}>{pending ? "Membuka…" : "Tampilkan Kontak"}</Button>
          {error ? <FormAlert>{error}</FormAlert> : null}
        </div>
      )}
    </SectionCard>
  )
}
