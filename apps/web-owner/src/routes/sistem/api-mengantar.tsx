import { DataTableShell } from "@shared/components/admin/data-table"
import { SectionCard } from "@shared/components/admin/page"
import { ErrorBlock, GeraiLink, HashTarget, LoadingBlock } from "../../components/page"
import { answeredText, API_GROUP_LABEL, failedCalls, type ApiCounts, type ApiHealth } from "../../lib/api-health"
import type { useApi } from "../../lib/use-api"

const nf = new Intl.NumberFormat("id-ID")
/** `ip` only when it happened: with a fixed set of Mengantar addresses it is normally never seen. */
const OUTCOMES: Array<{ key: keyof ApiCounts; label: string }> = [
  { key: "timeout", label: "Tidak dijawab" },
  { key: "error", label: "Gangguan Mengantar (5xx)" },
  { key: "refused", label: "Kunci ditolak" },
  { key: "ip", label: "IP ditolak" },
  { key: "limited", label: "Terlalu sering" },
  { key: "rejected", label: "Isian ditolak" },
]
const headline = (c: ApiCounts) => {
  const share = answeredText(c)
  return share ? `Dijawab ${share} dari ${nf.format(c.total)} panggilan` : `Belum cukup data (${nf.format(c.total)} panggilan)`
}

/** Whether Mengantar answers, from this system's own calls: a refused key or input is an answer, a timeout is not. */
export function ApiMengantar({ calls, ready }: { calls: ReturnType<typeof useApi<ApiHealth>>; ready: boolean }) {
  const { data, error, loading, reload } = calls
  return (
    <HashTarget id="api-mengantar" ready={ready}>
      <SectionCard id="api-mengantar-1j" title="API Publik Mengantar, 1 jam terakhir" description="Dihitung dari panggilan sistem ini, bukan status resmi Mengantar.">
        {loading ? <LoadingBlock /> : error || !data ? <ErrorBlock message={error ?? "Gagal memuat."} onRetry={reload} /> : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-base font-semibold text-slate-950 tabular-nums">{headline(data.hour)}</p>
              <p className="text-sm text-muted-foreground tabular-nums">24 jam: {headline(data.day)}</p>
            </div>
            <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              {OUTCOMES.filter((o) => o.key !== "ip" || data.hour.ip > 0 || data.day.ip > 0).map((o) => (
                <div key={o.key} className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">{o.label}</dt>
                  <dd className="tabular-nums">{nf.format(data.hour[o.key])} <span className="text-muted-foreground">· 24 jam {nf.format(data.day[o.key])}</span></dd>
                </div>
              ))}
            </dl>
            <DataTableShell
              caption="Panggilan per kelompok"
              rows={data.groups}
              rowKey={(g) => g.group}
              columns={[
                { key: "kelompok", header: "Kelompok", cell: (g) => API_GROUP_LABEL[g.group] ?? "Lainnya" },
                { key: "jam", header: "1 jam", align: "right", cell: (g) => nf.format(g.hour.total) },
                { key: "gagal", header: "Tidak dijawab atau 5xx", align: "right", cell: (g) => nf.format(failedCalls(g.hour)) },
                { key: "hari", header: "24 jam", align: "right", cell: (g) => nf.format(g.day.total) },
                { key: "gagal24", header: "Tidak dijawab atau 5xx, 24 jam", align: "right", wide: true, cell: (g) => nf.format(failedCalls(g.day)) },
              ]}
            />
            {data.refused.length ? (
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold text-slate-950">Kunci ditolak per gerai, 24 jam</h3>
                <ul className="flex flex-col divide-y divide-slate-100">
                  {data.refused.map((g) => (
                    <li key={g.slug} className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm md:py-2"><GeraiLink slug={g.slug} name={g.name} /><span className="tabular-nums">{nf.format(g.day)} kali</span></li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </SectionCard>
    </HashTarget>
  )
}
