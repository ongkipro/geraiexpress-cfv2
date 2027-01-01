import { Link, useParams } from "@tanstack/react-router"
import { ArrowLeftIcon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { StatusBadge } from "../../components/admin/page"
import { api, ApiError } from "../../lib/api"
import { statusLabel } from "../../lib/status"
import { useLoadedAt } from "../../lib/use-fresh"
import { useBackToList } from "../../lib/use-back-to-list"
import { ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { RefreshFailed } from "../index/work-cards"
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
  const [retrying, setRetrying] = useState(false)
  /** The INV just issued here with a button that says `& Cetak`: its print sheet opens at once, as at the counter. */
  const [justIssued, setJustIssued] = useState<string | null>(null)
  const { loadedAt, mark } = useLoadedAt()
  const gen = useRef(0)
  /** Answers with what it read, or null when it could not. */
  const load = useCallback((): Promise<Detail | null> => {
    const mine = ++gen.current
    return api<Detail>(`/shipments/${slug}`)
      .then((x) => {
        if (mine !== gen.current) return null
        setErrState(null)
        setRetrying(false)
        setD({ ...x, skew: x.serverNow - Date.now() })
        setLoadedSlug(slug)
        mark()
        return x
      })
      .catch((e) => {
        if (mine !== gen.current) return null
        setErrState({ slug, msg: e instanceof ApiError ? e.body.message : "Kiriman tidak dapat dimuat." })
        setRetrying(false)
        return null
      })
  }, [slug, mark])
  const retry = () => {
    setRetrying(true)
    void load()
  }
  useEffect(() => {
    void load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  const error = errState?.slug === slug ? errState.msg : null
  const loaded = d !== null && loadedSlug === slug
  // A failed refresh keeps the page (DEC-362): the answer to the action before it stands there.
  if (error && !loaded) return <div><PageTitle title={`INV ${slug.toUpperCase()}`} /><ErrorState message={error} onRetry={retry} pending={retrying} /></div>
  if (!loaded) return <div><PageTitle title={`INV ${slug.toUpperCase()}`} /><LoadingState label="Memuat kiriman" rows={5} /></div>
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
      {error ? <div className="mb-4"><RefreshFailed at={loadedAt} retrying={retrying} onRetry={retry} /></div> : null}
      {/* Two columns by the width that is left, not by the screen: both grow with Ukuran Teks. */}
      <div className="lg:@container">{done ? <IssuedView key={s.slug} d={d} owner={owner} reload={load} openPrint={justIssued === s.slug} /> : <CheckoutView key={s.slug} d={d} owner={owner} reload={load} onIssue={() => setJustIssued(s.slug)} />}</div>
    </div>
  )
}
