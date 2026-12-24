import { useState } from "react"
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react"
import { WEIGHT_APPEAL_SOURCE, type WeightAppeal } from "@gx/domain/claims"
import { AnchorButton } from "../../../components/admin/link-button"
import { Button } from "../../../components/ui/button"
import { brandOrigin } from "../../../lib/brand-origin"
import { appealText } from "./packet"

const day = (key: string) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(Date.parse(key))

/** Deadline chip of a weight appeal. The deadline day still counts. */
export function appealDeadline(a: WeightAppeal): { label: string; tone: "danger" | "warn" | "safe" | "muted" } {
  if (a.state === "unknown") return { label: "Batas tidak diketahui", tone: "muted" }
  if (a.state === "waiting") return { label: `Batas dihitung setelah ${a.from}`, tone: "muted" }
  if (a.days_left < 0) return { label: `Batas banding ${day(a.deadline)} sudah lewat`, tone: "danger" }
  return { label: `Batas banding ${day(a.deadline)} · ${a.days_left === 0 ? "hari terakhir" : `sisa ${a.days_left} hari`}`, tone: a.days_left <= 1 ? "danger" : a.days_left <= 3 ? "warn" : "safe" }
}

/** `Ajukan Banding`, unfolded in the row: the message for Mengantar Live Chat. The app sends nothing itself. */
export function AppealPanel({ r, appeal }: { r: Parameters<typeof appealText>[0] & { slug: string }; appeal: WeightAppeal }) {
  const [copied, setCopied] = useState<"ya" | "gagal" | null>(null)
  const text = appealText(r)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied("ya")
    } catch {
      setCopied("gagal")
    }
  }
  return (
    <section aria-label={`Banding selisih berat INV ${r.slug.toUpperCase()}`} className="flex flex-col gap-3 rounded-lg border bg-slate-50 p-3 text-base md:text-sm">
      <p>Pemilik gerai mengirim pesan ini lewat Live Chat Mengantar, bersama foto paket di atas timbangan dan/atau foto label. Nomor resi dan angka berat harus terbaca.</p>
      <div className="select-text rounded-md border bg-white p-3">{text.split("\n").map((line) => <p key={line} className="break-words tabular-nums">{line}</p>)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={copy}>{copied === "ya" ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Pesan</>}</Button>
        <AnchorButton variant="ghost" href={`${brandOrigin()}/panduan#banding-berat`} target="_blank" rel="noopener noreferrer">Panduan Banding <ExternalLinkIcon aria-hidden /></AnchorButton>
        <span role="status" className="text-sm text-muted-foreground">{copied === "gagal" ? "Tidak bisa menyalin otomatis. Blok teks di atas lalu salin." : ""}</span>
      </div>
      {appeal.state === "dated" && appeal.days_left < 0 ? <p>Batasnya sudah lewat. Banding masih bisa dicoba lewat Live Chat, tetapi belum tentu diproses.</p> : null}
      {r.courier === "spx" && appeal.state === "waiting" ? <p>SPX: menurut Mengantar, paket yang dikembalikan ke pengirim tidak ditagih, jadi batas hanya dihitung dari status terkirim. Bila paket retur tetap ditagih, tanyakan lewat Live Chat.</p> : null}
      {r.courier === "pos" ? <p>Pos Indonesia: bila berat berubah tanpa konfirmasi ke Anda, segera laporkan ke Mengantar.</p> : appeal.state === "unknown" ? <p>Mengantar tidak menyebut batas untuk ekspedisi ini. Sebaiknya ajukan secepatnya.</p> : null}
      <p className="text-sm text-muted-foreground">
        Mengantar dan ekspedisi yang memutuskan; banding tidak otomatis disetujui. Hanya untuk selisih berat, bukan selisih tujuan. Batas dibaca dari Pusat Bantuan Mengantar pada {WEIGHT_APPEAL_SOURCE.readOn} dan bisa berubah:{" "}
        <a href={WEIGHT_APPEAL_SOURCE.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0">{WEIGHT_APPEAL_SOURCE.title}</a>
      </p>
    </section>
  )
}
