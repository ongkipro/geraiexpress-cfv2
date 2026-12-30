import { Link, useParams } from "@tanstack/react-router"
import { ArrowLeftIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { StatusBadge } from "../../components/admin/page"
import { api, ApiError } from "../../lib/api"
import { statusLabel } from "../../lib/status"
import { useBackToList } from "../../lib/use-back-to-list"
import { ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { CheckoutView } from "./detail/checkout"
import { IssuedView } from "./detail/issued"
import { type Detail, STATE_LABEL, UNSETTLED, refusedByCourier, fmtWib, statusTone } from "./detail/types"

export { PartyPicker } from "./detail/party-picker"
export type { Contact } from "./detail/types"

// `/kiriman/:slug` checkout & INV detail (visual 07 §3.2, visual 05 stages 3–6, DEC-220): sender → recipient & contents
// → locked summary → payment → live Mengantar sync + checkpoint timeline + print + cancel.
export function KirimanDetailPage() {
  const { slug } = useParams({ strict: false }) as { slug: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const backToList = useBackToList()
  const [d, setD] = useState<Detail | null>(null)
  const [loadedSlug, setLoadedSlug] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ slug: string; msg: string } | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<Detail>(`/shipments/${slug}`)
      .then((x) => {
        if (mine !== gen.current) return
        setErrState(null)
        setD({ ...x, skew: x.serverNow - Date.now() })
        setLoadedSlug(slug)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ slug, msg: e instanceof ApiError ? e.body.message : "Kiriman tidak dapat dimuat." })
        setLoadedSlug(slug)
      })
  }, [slug])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  const error = errState?.slug === slug ? errState.msg : null
  if (error) return <div><PageTitle title={`INV ${slug.toUpperCase()}`} /><ErrorState message={error} onRetry={load} /></div>
  if (!d || loadedSlug !== slug) return <div><PageTitle title={`INV ${slug.toUpperCase()}`} /><LoadingState label="Memuat kiriman" rows={5} /></div>
  const s = d.shipment
  const done = ["issued", "provider_unpaid_hold", "cancelled", ...UNSETTLED].includes(s.dispatch_state) || refusedByCourier(s)
  const headlineStatus = s.dispatch_state === "issued" ? statusLabel(s.status) : (STATE_LABEL[s.dispatch_state] ?? statusLabel(s.status))
  return (
    <div className="pb-32 md:pb-0">
      <div className="mb-2 flex items-center">
        <Link to="/kiriman" onClick={backToList} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-slate-900 md:min-h-8">
          <ArrowLeftIcon aria-hidden className="size-4" /> Kembali ke Daftar Kiriman
        </Link>
      </div>
      <PageTitle
        title={`INV ${slug.toUpperCase()}`}
        description={s.created_at ? `Dibuat ${fmtWib(Number(s.created_at))} WIB` : undefined}
      >
        <StatusBadge tone={statusTone(s.dispatch_state, s.status)}>{headlineStatus}</StatusBadge>
      </PageTitle>
      {/* Two columns by the width that is left, not by the screen: both grow with Ukuran Teks. */}
      <div className="lg:@container">{done ? <IssuedView key={s.slug} d={d} owner={owner} reload={load} /> : <CheckoutView key={s.slug} d={d} owner={owner} reload={load} />}</div>
    </div>
  )
}
