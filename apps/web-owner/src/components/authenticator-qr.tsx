import { useMemo, useState } from "react"
import { CheckIcon, CopyIcon } from "lucide-react"
import { Button } from "@shared/components/ui/button"
import { renderSVG } from "uqr"

/** Enrolment QR + the typed key fallback (first enrolment on `/totp`, DEC-246 rotation on `/totp` and `/akun`). */
export function AuthenticatorQr({ otpauthUri, secret, label = "Kode QR pendaftaran TOTP" }: { otpauthUri: string; secret: string; label?: string }) {
  const qr = useMemo(() => renderSVG(otpauthUri, { border: 2 }), [otpauthUri])
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState(false)
  // Same contract as RecoveryCodesBox: "Tersalin" only after the clipboard really accepted the key.
  async function copy() {
    setCopied(false)
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable")
      await navigator.clipboard.writeText(secret)
      setCopyError(false)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopyError(true)
    }
  }
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="size-48" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: qr }} />
      <p className="text-center text-base text-muted-foreground md:text-sm">Tidak bisa memindai? Masukkan kunci ini:</p>
      <span className="block w-full rounded-lg bg-slate-50 px-3 py-2 text-center font-mono text-sm break-all text-foreground">{secret}</span>
      <Button type="button" variant="outline" onClick={() => void copy()}>
        {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
        {copied ? "Tersalin" : "Salin"}
      </Button>
      {copyError ? <p role="alert" className="text-center text-sm font-medium text-warn">Gagal menyalin otomatis. Ketik kunci di atas secara manual.</p> : null}
    </div>
  )
}
