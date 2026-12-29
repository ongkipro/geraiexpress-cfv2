import { paramsOf, periodFromParams, rangeLabel, resolvePreset, wibStartMs, type Period } from "@gx/domain/period"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { BanknoteIcon, RefreshCwIcon, ShieldCheckIcon, StoreIcon, TrendingUpIcon, WalletIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { LinkButton } from "../../components/admin/link-button"
import { CalloutAlert, MetricCard, MetricGrid, SectionCard, TabStrip } from "../../components/admin/page"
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
import { type Finance, TABS, JENIS, PERIOD_TABS, type Tab, when, ago, type Search, usePeriodData, Figure } from "./types"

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
  const version = `${today}-${syncs}`
  const { data: d, stale, error, load } = usePeriodData<Finance>(`/finance?${periodQs}`, "Keuangan tidak dapat dimuat.", version)
  const [msg, setMsg] = useState<{ tone: "safe" | "danger"; text: string } | null>(null)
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
      const r = await api<{ rows: number; newRows: number; error: string | null }>("/finance/sync", { body: {} })
      setMsg(r.error ? { tone: "danger", text: "Mengantar belum bisa dihubungi. Coba lagi sebentar lagi." } : { tone: "safe", text: `Sinkron selesai: ${r.newRows} mutasi baru.` })
      setSyncs((n) => n + 1)
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof ApiError ? e.body.message : "Sinkronisasi gagal." })
    } finally {
      setSyncing(false)
    }
  }
  // `error` stays until a finance sync succeeds; the hourly status poll overwrites `status`.
  const syncFailed = !!d && (!!d.summary.lastSync.error || d.summary.lastSync.status === "error")
  const header = (
    <PageTitle title="Keuangan" description={d ? `Sinkron terakhir: ${ago(d.summary.lastSync.at)}${syncFailed ? " (percobaan terakhir gagal)" : ""}` : undefined}>
      <Button onClick={sync} disabled={syncing}><RefreshCwIcon aria-hidden className={syncing ? "animate-spin" : ""} /> {syncing ? "Menyinkronkan…" : "Sinkronkan Sekarang"}</Button>
    </PageTitle>
  )
  if (error) return <div>{header}<ErrorState message={error} onRetry={load} /></div>
  if (!d) return <div>{header}<LoadingState label="Memuat keuangan" rows={4} /></div>
  const s = d.summary
  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-5">
      {header}
      {msg ? <p role={msg.tone === "danger" ? "alert" : "status"} className={`-mt-2 text-base md:text-sm font-medium ${msg.tone === "danger" ? "text-danger" : "text-safe"}`}>{msg.text}</p> : null}
      {syncFailed ? (
        <CalloutAlert title="Sinkron terakhir gagal">
          {s.lastSync.at ? `Saldo dan mutasi di halaman ini per ${when(s.lastSync.at)} WIB.` : "Saldo dan mutasi belum pernah tersinkron."} Tekan Sinkronkan Sekarang untuk mencoba lagi.
        </CalloutAlert>
      ) : null}
      {/* Phone: the cards and the waiting-balance notice show on Ringkasan only, so a tab opens on its own content. */}
      <div className={`flex min-w-0 flex-col gap-4 md:gap-5 ${tab === "ringkasan" ? "" : "max-md:hidden"}`}>
        <MetricGrid>
          <MetricCard icon={WalletIcon} label="Saldo Mengantar" value={s.balance === null ? "Belum sinkron" : rp(s.balance)} footer="Top-up dilakukan di aplikasi Mengantar" />
          <MetricCard icon={ShieldCheckIcon} label="Saldo aman tersedia" value={s.safeBalance === null ? "—" : rp(s.safeBalance)} footer={`Cadangan retur ${rp(s.reserve)}`} />
          <MetricCard icon={BanknoteIcon} label="COD menunggu cair" value={rp(s.codWaiting.amount)} footer={`Perkiraan dari ${s.codWaiting.count} INV · termasuk hak pengirim`} />
          <MetricCard icon={StoreIcon} label="Kas loket hari ini" value={rp(s.counterToday.tunai + s.counterToday.qris + s.counterToday.transfer)} footer={`Tunai ${rp(s.counterToday.tunai)} · QRIS ${rp(s.counterToday.qris)} · Transfer ${rp(s.counterToday.transfer)}`} />
        </MetricGrid>
        {/* Below the cards: a card footer holds two lines, which the three payment methods already fill on a phone. */}
        {d.codPaidOutToday ? <p className="text-base font-medium tabular-nums md:text-sm">COD dibayar ke pengirim hari ini: <span className="whitespace-nowrap">Tunai {rp(d.codPaidOutToday.tunai)}</span> · <span className="whitespace-nowrap">Transfer {rp(d.codPaidOutToday.transfer)}</span></p> : null}
        <p className="text-xs text-muted-foreground">Angka di atas adalah posisi saat ini dan tidak mengikuti periode yang dipilih.</p>
        {s.unpaidHold.count ? (
          <CalloutAlert
            title={`${s.unpaidHold.count} kiriman${s.unpaidHold.amount === null ? "" : ` (${rp(s.unpaidHold.amount)})`} menunggu saldo Mengantar`}
            action={<LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "menunggu-saldo" } as never}>Lihat kiriman</LinkButton>}
          >
            Isi saldo di aplikasi Mengantar, lalu tekan Sinkronkan Sekarang — resinya diterbitkan otomatis.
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
        <SectionCard id="laba" icon={TrendingUpIcon} title="Ringkasan laba" description={`${rangeLabel(period, true)} · dua angka laba tidak pernah dijumlahkan`}>
          <div className="grid gap-5 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <Figure label="Estimasi Laba" value={stale ? "…" : s.estimated_margin_idr === null ? "—" : rp(s.estimated_margin_idr)} note="Dari selisih tarif saat resi terbit" />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Laba Kas" value={stale ? "…" : s.cash_profit_idr === null ? "Menunggu" : rp(s.cash_profit_idr)} note={!stale && d.cashProfitPending ? `Hanya yang lunas dan cocok. ${d.cashProfitPending.toLocaleString("id-ID")} INV belum direkonsiliasi` : "Sudah lunas dan cocok dengan Mengantar, setelah ongkir retur dan penyesuaian"} />
            <Separator orientation="vertical" className="hidden sm:block" />
            <Figure label="Utang COD ke pengirim (saat ini)" value={rp(s.payableToSenders)} note="Belum dibayarkan ke pengirim, semua periode">
              <LinkButton variant="outline" size="sm" className="mt-2 w-fit" aria-expanded={owedOpen} replace to="/keuangan" search={{ ...search, daftar: owedOpen ? undefined : "utang", page: undefined } as never}>{owedOpen ? "Tutup daftar" : "Lihat daftar"}</LinkButton>
            </Figure>
          </div>
        </SectionCard>
      ) : null}
      {tab === "ringkasan" && owedOpen ? <OwedList key={syncs} page={page} onPage={list.onPage} /> : null}
      {tab === "mutasi" ? <Mutations key={version} {...list} jenis={jenis} /> : null}
      {tab === "laba" ? <Profits key={version} {...list} /> : null}
      {tab === "aktivitas" ? <ActivityView key={today} {...list} /> : null}
      {tab === "cadangan" ? <ReserveList rows={d.reserve} /> : null}
      {tab === "selisih" ? <Discrepancies rows={d.discrepancies} onResolved={load} /> : null}
    </div>
  )
}
