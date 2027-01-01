import { BookOpenIcon, ClockIcon, ExternalLinkIcon, LifeBuoyIcon, MessageCircleIcon, TicketIcon } from "lucide-react"
import { brandOrigin } from "../../lib/brand-origin"
import { supportLink, useSupport } from "../../lib/support"
import { PageTitle } from "../../shell/states"
import { useWorkspace } from "../../shell/workspace"
import { Panel } from "../../components/admin/page"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"

// `/bantuan` (DEC-402): who to ask. The guides live on `geraiexpress.com/panduan` only, so there is one text to keep right.
export function BantuanPage() {
  const w = useWorkspace()
  const support = useSupport()
  return (
    <div className="flex w-full max-w-4xl flex-col gap-4 md:gap-5">
      <PageTitle title="Bantuan" description="Huruf terasa kecil? Atur Ukuran Teks di menu profil." />
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600"><LifeBuoyIcon className="size-4" /></span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-sm font-semibold md:text-base">Butuh bantuan?</h2>
            <p className="text-sm text-muted-foreground">Masalah paket atau klaim: buat Tiket.</p>
            <p className="text-sm text-muted-foreground">Masalah aplikasi atau akun: hubungi GeraiExpress{support && !support.whatsapp ? <> di <span className="break-words">{support.email}</span></> : null}.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AnchorButton {...supportLink(support, w.tenant)}><MessageCircleIcon aria-hidden /> Hubungi Bantuan</AnchorButton>
          <LinkButton variant="outline" to="/tiket"><TicketIcon aria-hidden /> Buka Tiket</LinkButton>
          <AnchorButton variant="outline" href={`${brandOrigin()}/status`} target="_blank" rel="noopener noreferrer">Status Layanan <ExternalLinkIcon aria-hidden /></AnchorButton>
          <AnchorButton variant="outline" href={`${brandOrigin()}/pembaruan`} target="_blank" rel="noopener noreferrer">Pembaruan <ExternalLinkIcon aria-hidden /></AnchorButton>
        </div>
      </Panel>
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600"><BookOpenIcon className="size-4" /></span>
          <h2 className="min-w-0 text-sm font-semibold md:text-base">Panduan bergambar</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <AnchorButton variant="outline" href={`${brandOrigin()}/panduan`} target="_blank" rel="noopener noreferrer">Buka Panduan <ExternalLinkIcon aria-hidden /></AnchorButton>
          {/* The only door to the deferred shift page (DEC-241: no menu, no command). */}
          <LinkButton variant="outline" to="/kasir/shift"><ClockIcon aria-hidden /> Shift Loket</LinkButton>
        </div>
      </Panel>
    </div>
  )
}
