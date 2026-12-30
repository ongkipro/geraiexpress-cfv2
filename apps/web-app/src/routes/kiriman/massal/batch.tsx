import { useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { BalanceAdvice } from "../../../components/balance-advice"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../components/ui/tabs"
import { api, ApiError } from "../../../lib/api"
import { usePosConfig } from "../../../lib/pos-config"
import { useLoadedAt } from "../../../lib/use-fresh"
import { ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { RefreshFailed } from "../../index/work-cards"
import { Totals, CreateBar, AfterCreate } from "./batch-actions"
import { isMarked, ReadyList, FixList, CreatedList, LeftOutList } from "./batch-rows"
import { BATCH_STATE, MASKED_SENDER, type BulkView } from "./shared"

export function BatchPage() {
  const { batch } = useParams({ strict: false }) as { batch: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  // Read beside the batch, so the note about the counter fee does not come and go under the totals.
  const { pos } = usePosConfig()
  const { loadedAt, mark } = useLoadedAt()
  const [v, setV] = useState<BulkView | null>(null)
  const [loadedBatch, setLoadedBatch] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ batch: string; msg: string } | null>(null)
  const [tabChoice, setTabChoice] = useState<"ready" | "fix" | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  // Reads are numbered. An answer counts unless a later one, or a change made here, is on screen already: a connection
  // slower than the poll still moves the progress, and an old answer never overwrites a new row.
  const asked = useRef(0)
  const shown = useRef(0)
  const load = useCallback(() => {
    const mine = ++asked.current
    const show = (apply: () => void) => {
      if (mine <= shown.current) return
      shown.current = mine
      apply()
    }
    api<BulkView>(`/bulk/${batch}`)
      .then((d) => show(() => {
        setErrState(null)
        setV(d)
        mark()
        setLoadedBatch(batch)
      }))
      .catch((e) => show(() => setErrState({ batch, msg: e instanceof ApiError ? e.body.message : "Paket Massal tidak dapat dimuat." })))
  }, [batch, mark])
  const updateView = useCallback((next: BulkView) => {
    shown.current = asked.current
    setErrState(null)
    setV(next)
    mark()
    setLoadedBatch(batch)
  }, [batch, mark])
  useEffect(() => {
    load()
    const [a, s] = [asked, shown]
    return () => { s.current = a.current }
  }, [load])
  // Checking and dispatch run in the background queue: refresh while they are in progress.
  const busy = v && loadedBatch === batch && (v.batch.state === "checking" || v.batch.state === "dispatching")
  useEffect(() => {
    if (!busy) return
    const t = setInterval(load, 2500)
    return () => clearInterval(t)
  }, [busy, load])
  const error = errState?.batch === batch ? errState.msg : null
  const loaded = v !== null && loadedBatch === batch
  // A failed refresh keeps the page: the rows and the cash being typed live in it.
  if (error && !loaded) return <div><PageTitle title="Paket Massal" /><ErrorState message={error} onRetry={load} /></div>
  if (!loaded) return <div><PageTitle title="Paket Massal" /><LoadingState label="Memuat Paket Massal" /></div>
  const ready = v.rows.filter((r) => r.state === "ready")
  const fix = v.rows.filter((r) => r.state === "needs_fix" || r.state === "pending")
  const leftOut = v.rows.filter((r) => r.state === "needs_fix")
  const created = v.rows.filter((r) => r.state === "created")
  const editable = ["draft", "checking", "ready"].includes(v.batch.state)
  const activeTab = tabChoice ?? (fix.length && !ready.length ? "fix" : "ready")
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Paket Massal" description={`${v.sender ? (v.sender.brand ?? v.sender.name ?? MASKED_SENDER) : "Pengirim"}${v.service_name ? ` · ${v.service_name}` : ""} · ${v.batch.file_name ?? "isian manual"} · ${BATCH_STATE[v.batch.state] ?? v.batch.state}`} />
      {error ? <div className="mb-4"><RefreshFailed at={loadedAt} retrying={Boolean(busy)} onRetry={load} /></div> : null}
      <Totals v={v} owner={owner} pos={pos} />
      {/* Above the list: with up to 200 rows they would sit out of reach below it. */}
      {editable ? <CreateBar batch={batch} n={ready.length} service={v.service_name} marked={ready.filter(isMarked).length} leftOut={leftOut.length} editing={ready.some((r) => r.row_no === editing) ? editing : null} onFail={load} pendingRows={v.rows.some((r) => r.state === "pending")} onDone={updateView} advice={<BalanceAdvice owner={owner} sufficient={v.balance?.balance_sufficient} balance={v.balance} debitIdr={v.balance?.estimated_debit_idr} />} /> : null}
      {!editable && v.batch.state !== "cancelled" ? <AfterCreate v={v} reload={load} /> : null}
      {editable ? (
        <Tabs value={activeTab} onValueChange={(t) => setTabChoice(t as "ready" | "fix")} className="mt-5">
          <TabsList aria-label="Status baris">
            <TabsTrigger value="ready">Siap ({ready.length})</TabsTrigger>
            <TabsTrigger value="fix">Perlu Diperbaiki ({fix.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="ready" className={tabChoice !== null ? "gx-swap" : undefined}><ReadyList batch={batch} rows={ready} owner={owner} editing={editing} onEdit={setEditing} onChange={updateView} /></TabsContent>
          <TabsContent value="fix" className={tabChoice !== null ? "gx-swap" : undefined}><FixList batch={batch} rows={fix} onChange={updateView} /></TabsContent>
        </Tabs>
      ) : (
        <>
          <CreatedList rows={created} running={v.batch.state === "dispatching"} />
          {created.length && leftOut.length ? <LeftOutList rows={leftOut} /> : null}
        </>
      )}
    </div>
  )
}
