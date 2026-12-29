import { useParams } from "@tanstack/react-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { BalanceAdvice } from "../../../components/balance-advice"
import { Button } from "../../../components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../../components/ui/tabs"
import { api, ApiError } from "../../../lib/api"
import { ErrorState, LoadingState, PageTitle } from "../../../shell/states"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { Totals, CreateBar, AfterCreate } from "./batch-actions"
import { isMarked, ReadyList, FixList, CreatedList, LeftOutList } from "./batch-rows"
import { BATCH_STATE, MASKED_SENDER, type BulkView } from "./shared"

export function BatchPage() {
  const { batch } = useParams({ strict: false }) as { batch: string }
  const w = useWorkspace()
  const owner = isOwner(w)
  const [v, setV] = useState<BulkView | null>(null)
  const [loadedBatch, setLoadedBatch] = useState<string | null>(null)
  const [errState, setErrState] = useState<{ batch: string; msg: string; offline: boolean } | null>(null)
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
        setErrState({ batch, msg: e instanceof ApiError ? e.body.message : "Paket Massal tidak dapat dimuat.", offline: e instanceof ApiError && e.body.code === "NETWORK" })
      })
  }, [batch])
  const updateView = useCallback((next: BulkView) => {
    // Invalidate any in-flight poll so stale rows never overwrite a freshly applied local mutation.
    gen.current++
    setErrState(null)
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
      {error ? (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 text-base font-medium text-warn md:text-sm">
          <span>{busy && errState?.offline ? "Koneksi terputus, mencoba lagi…" : error}</span>
          {busy ? null : <Button type="button" variant="outline" size="sm" onClick={load}>Coba Lagi</Button>}
        </div>
      ) : null}
      <Totals v={v} owner={owner} />
      {/* Above the list: with up to 200 rows they would sit out of reach below it. */}
      {editable ? <CreateBar batch={batch} n={ready.length} service={v.service_name} marked={ready.filter(isMarked).length} leftOut={leftOut.length} editing={ready.some((r) => r.row_no === editing) ? editing : null} onFail={load} pendingRows={v.rows.some((r) => r.state === "pending")} onDone={setV} advice={<BalanceAdvice owner={owner} sufficient={v.balance?.balance_sufficient} balance={v.balance} debitIdr={v.balance?.estimated_debit_idr} />} /> : null}
      {!editable && v.batch.state !== "cancelled" ? <AfterCreate v={v} reload={load} /> : null}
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
    </div>
  )
}
