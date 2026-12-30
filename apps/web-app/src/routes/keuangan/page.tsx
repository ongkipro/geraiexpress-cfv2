import { paramsOf, periodFromParams, rangeLabel, resolvePreset, wibStartMs, type Period } from "@gx/domain/period"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { BanknoteIcon, RefreshCwIcon, ShieldCheckIcon, StoreIcon, TrendingUpIcon, WalletIcon } from "lucide-react"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { LinkButton } from "../../components/admin/link-button"
import { CalloutAlert, MetricCard, MetricGrid, PartDot, SectionCard, SplitBar, TabStrip } from "../../components/admin/page"
import { FormAlert } from "../../components/auth/auth-card"
import { PeriodFilter } from "../../components/period-filter/period-filter"
import { Button } from "../../components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select"
import { Separator } from "../../components/ui/separator"
import { useWibDay } from "../../hooks/use-wib-day"
import { api, ApiError } from "../../lib/api"
import { ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { ActivityView } from "./activity"
import { Discrepancies, ReserveList } from "./discrepancies"
import { Mutations } from "./mutations"
import { OwedList } from "./owed-list"
import { Profits } from "./profits"
import { heldAdvice, type SyncAnswer, syncedLabel, syncMessage } from "./model"
import { type Finance, TABS, JENIS, PERIOD_TABS, type Tab, when, type Search, usePeriodData, Figure } from "./types"

export function KeuanganPage() {
  const search = useSearch({ strict: false }) as Search
  const navigate = useNavigate()
  const tab: Tab = search.tab && TABS.some((t) => t.id === search.tab) ? search.tab : "ringkasan"
  // The server resolves a preset with its own clock: past midnight WIB the dates move here and everything is read again.
  const today = useWibDay()
  const asked = !!(search.periode || (search.dari && search.sampai))
  const period = useMemo(() => (asked ? periodFromParams(search, wibStartMs(today)) : resolvePreset("30d", wibStartMs(today))), [asked, search, today])
  const periodQs = new URLSearchParams(paramsOf(period)).toString()
  const page = Math.max(1, Math.floor(Number(search.page)) || 1)
  // A finished sync may have added rows: the figures and the open list are read again.
  const [syncs, setSyncs] = useState(0)
  const syncPendingMark = useRef(false)
  const prevBal = useRef<{ b: number | null; s: number | null } | null>(null)
  const [balMark, setBalMark] = useState(0)
  const [safeMark, setSafeMark] = useState(0)
  const [prevTab, setPrevTab] = useState(tab)
  const [tabChanged, setTabChanged] = useState(false)
  if (tab !== prevTab) {
    setPrevTab(tab)
    setTabChanged(true)
  }
  const version = `${today}-${syncs}`
  const { data: d, loadedAt, stale, error, notice, load, retry, retrying } = usePeriodData<Finance>(`/finance?${periodQs}`, "Keuangan tidak dapat dimuat.", version)
  useEffect(() => {
    if (!d) return
    const next = { b: d.summary.balance, s: d.summary.safeBalance }
    if (syncPendingMark.current && prevBal.current) {
      if (next.b !== prevBal.current.b) setBalMark((n) => n + 1)
      if (next.s !== prevBal.current.s) setSafeMark((n) => n + 1)
      syncPendingMark.current = false
    }
    prevBal.current = next
  }, [d])
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string; key?: boolean } | null>(null)
  const [syncing, setSyncing] = useState(false)
  const owedOpen = search.daftar === "utang"
  const jenis = JENIS.some((j) => j.value === search.jenis) ? search.jenis! : "semua"
  const go = (p: Partial<Search>) => void navigate({ to: "/keuangan", search: { ...search, page: undefined, ...p } as never })
  const list = { qs: periodQs, page, onPage: (n: number) => go({ page: n === 1 ? undefined : n }), periodLabel: rangeLabel(period, true) }
  const tabHref = (id: Tab) => {
    const sp = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...search, tab: id === "ringkasan" ? undefined : id, daftar: undefined, page: undefined })) {
      if (v !== undefined && v !== "") sp.set(k, String(v))
    }
    const q = sp.toString()
    return q ? `/keuangan?${q}` : "/keuangan"
  }
  async function sync() {
    if (syncing) return
    setSyncing(true)
    setMsg(null)
    try {
      setMsg(syncMessage(await api<SyncAnswer>("/finance/sync", { body: {} })))
      syncPendingMark.current = true
      setSyncs((n) => n + 1)
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof ApiError ? e.body.message : "Sinkronisasi gagal.", key: e instanceof ApiError && e.body.code === "KEY_REJECTED" })
    } finally {
      setSyncing(false)
    }
  }
  // `error` stays until a finance sync succeeds; the hourly status poll overwrites `status`.
  const syncFailed = !!d && (!!d.summary.lastSync.error || d.summary.lastSync.status === "error")
  const header = (
    <PageTitle title="Keuangan" description={d ? syncedLabel(d.summary.lastSync.at, loadedAt ?? wibStartMs(today)) : undefined}>
      <Button onClick={sync} disabled={syncing}><RefreshCwIcon aria-hidden className={syncing ? "animate-spin" : ""} /> {syncing ? "Menyinkronkan…" : "Sinkronkan Sekarang"}</Button>
    </PageTitle>
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={retry} pending={retrying} /></div>
  if (!d) return <div>{header}<LoadingState label="Memuat keuangan" rows={4} /></div>
  const s = d.summary
  const cash = ([["Tunai", s.counterToday.tunai], ["QRIS", s.counterToday.qris], ["Transfer", s.counterToday.transfer]] as const).filter(([, idr]) => idr)
  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-5">
      {header}
      {msg ? <FormAlert tone={msg.tone} className="-mt-2">{msg.text}</FormAlert> : null}
      {/* Phone: a tab with its own list says so itself, and the cards this is about are hidden there. */}
      {notice ? <div className={PERIOD_TABS.has(tab) && tab !== "ringkasan" ? "max-md:hidden" : ""}>{notice}</div> : null}
      {syncFailed ? (
        <CalloutAlert title="Sinkron terakhir gagal">
          {s.lastSync.at ? `Saldo dan mutasi di halaman ini per ${when(s.lastSync.at)} WIB.` : "Saldo dan mutasi belum pernah tersinkron."}{msg?.key ? null : " Tekan Sinkronkan Sekarang untuk mencoba lagi."}
        </CalloutAlert>
      ) : null}
      {/* Phone: the cards and the waiting-balance notice show on Ringkasan only, so a tab opens on its own content. */}
      <div className={`flex min-w-0 flex-col gap-4 md:gap-5 ${tab === "ringkasan" ? "" : "max-md:hidden"}`}>
        <MetricGrid>
          <MetricCard key={`bal-${balMark}`} className={balMark > 0 ? "gx-mark" : undefined} icon={WalletIcon} label="Saldo Mengantar" value={s.balance === null ? "Belum sinkron" : rp(s.balance)} footer="Top-up dilakukan di aplikasi Mengantar" />
          <MetricCard key={`safe-${safeMark}`} className={safeMark > 0 ? "gx-mark" : undefined} icon={ShieldCheckIcon} tone="safe" label="Saldo aman" value={s.safeBalance === null ? "—" : <span className="inline-block gx-stabilo">{rp(s.safeBalance)}</span>} footer={<>
            {s.balance !== null && s.balance > 0 ? <SplitBar className="mt-0.5 mb-2" total={s.balance} parts={[{ value: s.safeBalance ?? 0, tone: "safe" }, { value: s.reserve, tone: "warn" }]} /> : null}
            <PartDot tone="warn" />Cadangan retur <span className="whitespace-nowrap">{rp(s.reserve)}</span>
          </>} />
          <MetricCard icon={BanknoteIcon} tone="violet" label="COD menunggu cair" value={rp(s.codWaiting.amount)} footer={`Perkiraan dari ${s.codWaiting.count} INV · termasuk hak pengirim`} />
          <MetricCard icon={StoreIcon} tone="safe" label="Kas loket hari ini" value={rp(s.counterToday.tunai + s.counterToday.qris + s.counterToday.transfer)} fullFooter footer={cash.length ? cash.map(([label, idr], i) => <Fragment key={label}>{i ? " · " : ""}<span className="whitespace-nowrap">{label} {rp(idr)}</span></Fragment>) : undefined} />
        </MetricGrid>
        {/* Below the cards: the three payment methods already fill the card footer on a phone. */}
        {d.codPaidOutToday ? <p className="text-base font-medium tabular-nums md:text-sm">COD dibayar ke pengirim hari ini: <span className="whitespace-nowrap">Tunai {rp(d.codPaidOutToday.tunai)}</span> · <span className="whitespace-nowrap">Transfer {rp(d.codPaidOutToday.transfer)}</span></p> : null}
        {s.unpaidHold.count ? (
          <CalloutAlert
            title={`${s.unpaidHold.count} kiriman${s.unpaidHold.amount === null ? "" : ` (${rp(s.unpaidHold.amount)})`} menunggu saldo Mengantar`}
            action={<LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "menunggu-saldo" } as never}>Lihat kiriman</LinkButton>}
          >
            {heldAdvice(s.balance, s.unpaidHold.amount)}
          </CalloutAlert>
        ) : null}
      </div>
      <TabStrip
        ariaLabel="Bagian keuangan"
        activeId={tab}
        items={TABS.map((t) => ({
          id: t.id,
          label: t.label,
          to: tabHref(t.id),
          badge: t.id === "selisih" && d.discrepancyCount ? { count: d.discrepancyCount.toLocaleString("id-ID"), tone: "danger" as const } : null,
        }))}
      />
      {/* One instance on every period tab, so switching tabs never tears down an open period list. */}
      {PERIOD_TABS.has(tab) ? <div className="flex min-w-0 flex-wrap items-center gap-2"><PeriodFilter value={period} onChange={(p: Period) => go({ periode: undefined, dari: undefined, sampai: undefined, ...paramsOf(p) })} />
        {tab === "mutasi" ? (
          <Select items={JENIS} value={jenis} onValueChange={(v) => go({ jenis: v && v !== "semua" ? v : undefined })}>
            <SelectTrigger aria-label="Jenis mutasi" className="w-full sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>{JENIS.map((j) => <SelectItem key={j.value} value={j.value}>{j.label}</SelectItem>)}</SelectGroup>
            </SelectContent>
          </Select>
        ) : null}
      </div> : null}
      {tab === "ringkasan" ? (
        <SectionCard id="laba" icon={TrendingUpIcon} tone="safe" title="Ringkasan laba" className={tabChanged ? "gx-swap" : undefined}>
          <div className="grid gap-5 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <Figure label="Estimasi Laba" value={stale ? "…" : s.estimated_margin_idr === null ? "—" : rp(s.estimated_margin_idr)} note="Dari selisih tarif saat resi terbit" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Laba Kas" value={stale ? "…" : s.cash_profit_idr === null ? "Menunggu" : rp(s.cash_profit_idr)} note={!stale && d.cashProfitPending ? `Hanya yang lunas dan cocok. ${d.cashProfitPending.toLocaleString("id-ID")} INV belum direkonsiliasi` : "Sudah lunas dan cocok, setelah ongkir retur dan penyesuaian"} />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Utang COD ke pengirim (saat ini)" value={rp(s.payableToSenders)}>
              <LinkButton variant="outline" size="sm" className="mt-2 w-fit" aria-expanded={owedOpen} replace to="/keuangan" search={{ ...search, daftar: owedOpen ? undefined : "utang", page: undefined } as never}>{owedOpen ? "Tutup daftar" : "Lihat daftar"}</LinkButton>
            </Figure>
          </div>
        </SectionCard>
      ) : null}
      {tab === "ringkasan" && owedOpen ? <OwedList key={syncs} page={page} onPage={list.onPage} /> : null}
      {tab === "mutasi" ? <div className={tabChanged ? "gx-swap" : undefined}><Mutations key={version} {...list} jenis={jenis} /></div> : null}
      {tab === "laba" ? <div className={tabChanged ? "gx-swap" : undefined}><Profits key={version} {...list} /></div> : null}
      {tab === "aktivitas" ? <div className={tabChanged ? "gx-swap" : undefined}><ActivityView key={today} {...list} /></div> : null}
      {tab === "cadangan" ? <div className={tabChanged ? "gx-swap" : undefined}><ReserveList rows={d.reserve} /></div> : null}
      {tab === "selisih" ? <div className={tabChanged ? "gx-swap" : undefined}><Discrepancies rows={d.discrepancies} onResolved={load} /></div> : null}
    </div>
  )
}
