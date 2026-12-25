import { useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { BalanceAdvice } from "../../../components/balance-advice"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../components/ui/tabs"
import { api, ApiError } from "../../../lib/api"
import { ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { Totals, CreateBar, AfterCreate } from "./batch-actions"
import { isMarked, ReadyList, FixList, CreatedList, LeftOutList } from "./batch-rows"
import { BATCH_STATE, type BulkView } from "./shared"

export function BatchPage() {
  const { batch } = useParams({ strict: false }) as { batch: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const [v, setV] = useState<BulkView | null>(null)
  const [loadedBatch, setLoadedBatch] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ batch: string; msg: string } | null>(null)
  const [tabChoice, setTabChoice] = useState<"ready" | "fix" | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    api<BulkView>(`/bulk/${batch}`)
      .then((d) => {
        if (mine !== gen.current) return
        setErrState(null)
        setV(d)
        setLoadedBatch(batch)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        setErrState({ batch, msg: e instanceof ApiError ? e.body.message : "Paket Massal tidak dapat dimuat." })
        setLoadedBatch(batch)
      })
  }, [batch])
  const updateView = useCallback((next: BulkView) => {
    // Invalidate any in-flight poll so stale rows never overwrite a freshly applied local mutation.
    gen.current++
    setV(next)
    setLoadedBatch(batch)
  }, [batch])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])
  // Checking and dispatch run in the background queue: refresh while they are in progress.
  const busy = v && loadedBatch === batch && (v.batch.state === "checking" || v.batch.state === "dispatching")
  useEffect(() => {
    if (!busy) return
    const t = setInterval(load, 2500)
    return () => clearInterval(t)
  }, [busy, load])
  const error = errState?.batch === batch ? errState.msg : null
  if (error) return <div><PageTitle title="Paket Massal" /><ErrorState message={error} onRetry={load} /></div>
  if (!v || loadedBatch !== batch) return <div><PageTitle title="Paket Massal" /><LoadingState label="Memuat Paket Massal" /></div>
  const ready = v.rows.filter((r) => r.state === "ready")
  const fix = v.rows.filter((r) => r.state === "needs_fix" || r.state === "pending")
  const leftOut = v.rows.filter((r) => r.state === "needs_fix")
  const created = v.rows.filter((r) => r.state === "created")
  const editable = ["draft", "checking", "ready"].includes(v.batch.state)
  const activeTab = tabChoice ?? (fix.length && !ready.length ? "fix" : "ready")
  return (
    <div className="pb-24 md:pb-0">
      <PageTitle title="Paket Massal" description={`${v.sender ? (v.sender.brand ?? v.sender.name) : "Pengirim"} · ${v.batch.file_name ?? "isian manual"} · ${BATCH_STATE[v.batch.state] ?? v.batch.state}`} />
      <Totals v={v} owner={owner} />
      {editable ? (
        <Tabs value={activeTab} onValueChange={(t) => setTabChoice(t as "ready" | "fix")} className="mt-5">
          <TabsList aria-label="Status baris">
            <TabsTrigger value="ready">Siap ({ready.length})</TabsTrigger>
            <TabsTrigger value="fix">Perlu Diperbaiki ({fix.length})</TabsTrigger>
          </TabsList>
          <TabsContent value="ready"><ReadyList batch={batch} rows={ready} owner={owner} editing={editing} onEdit={setEditing} onChange={updateView} /></TabsContent>
          <TabsContent value="fix"><FixList batch={batch} rows={fix} onChange={updateView} /></TabsContent>
        </Tabs>
      ) : (
        <>
          <CreatedList rows={created} running={v.batch.state === "dispatching"} />
          {created.length && leftOut.length ? <LeftOutList rows={leftOut} /> : null}
        </>
      )}
      {editable ? <CreateBar batch={batch} n={ready.length} marked={ready.filter(isMarked).length} leftOut={leftOut.length} editing={ready.some((r) => r.row_no === editing) ? editing : null} onFail={load} pendingRows={v.rows.some((r) => r.state === "pending")} onDone={setV} advice={<BalanceAdvice owner={owner} sufficient={v.balance?.balance_sufficient} balance={v.balance} debitIdr={v.balance?.estimated_debit_idr} />} /> : null}
      {!editable && v.batch.state !== "cancelled" ? <AfterCreate v={v} reload={load} /> : null}
    </div>
  )
}
