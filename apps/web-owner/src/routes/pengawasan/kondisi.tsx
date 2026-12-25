import { useState } from "react"
import { ActivityIcon, RefreshCwIcon } from "lucide-react"
import { DataTableShell } from "@shared/components/admin/data-table"
import { EmptyState, ErrorState, LoadingState, SectionCard, StatusBadge } from "@shared/components/admin/page"
import { Button } from "@shared/components/ui/button"
import { formatDate, GeraiLink, HashTarget } from "../../components/page"
import { conditionChips, CONDITION_FILTERS, matchesCondition, type Condition, type ConditionFilter } from "../../lib/conditions"
import { useApi } from "../../lib/use-api"

/** `Kondisi per Gerai`: read only when asked, because it opens the data of every active gerai. */
export function GeraiConditions({ ready }: { ready: boolean }) {
  const [asked, setAsked] = useState(false)
  const { data, error, loading, refreshing, reload } = useApi<{ items: Condition[]; checkedAt: number }>(asked ? "/pengawasan/kondisi" : null)
  const [filter, setFilter] = useState<ConditionFilter>("cek")
  const busy = loading || refreshing
  // A gerai without an answer is in no other filter, so an empty one must say that it may be incomplete.
  const unread = data?.items.filter((c) => c.health === null).length ?? 0
  const chips = (c: Condition) => (
    <span className="flex flex-wrap gap-1.5">
      {data ? conditionChips(c, data.checkedAt).map((x) => <StatusBadge key={x.key} tone={x.warn ? "warn" : "muted"}>{x.text}</StatusBadge>) : null}
    </span>
  )
  return (
    <HashTarget id="kondisi" ready={ready}>
      <SectionCard
        id="kondisi-gerai"
        icon={ActivityIcon}
        title="Kondisi per Gerai"
        description={data ? `Diperiksa ${formatDate(data.checkedAt)} · ${data.items.length.toLocaleString("id-ID")} gerai aktif` : "Sinkron keuangan, webhook, tiket, dan klaim setiap gerai aktif (hanya baca)."}
        action={
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => (asked ? reload() : setAsked(true))}>
            <RefreshCwIcon aria-hidden className={busy ? "animate-spin" : undefined} /> {busy ? "Memeriksa…" : "Periksa Kondisi Gerai"}
          </Button>
        }
        flush
      >
        <div className="flex flex-col">
          {error ? <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div> : null}
          {loading ? (
            <div className="p-4 md:p-5"><LoadingState label="Memeriksa kondisi gerai" /></div>
          ) : data ? (
            <>
              <div role="group" aria-label="Saring kondisi" className="flex flex-wrap gap-2 border-b border-slate-100 px-4 py-3 md:px-5">
                {CONDITION_FILTERS.map((f) => {
                  const active = filter === f.value
                  return (
                    <Button
                      key={f.value}
                      type="button"
                      variant="outline"
                      aria-pressed={active}
                      onClick={() => setFilter(f.value)}
                      className={`h-11 md:h-9 ${active ? "border-primary bg-brand-tint font-medium text-primary hover:bg-brand-tint-strong/60" : ""}`}
                    >
                      {f.label} ({data.items.filter((c) => matchesCondition(c, f.value)).length.toLocaleString("id-ID")})
                    </Button>
                  )
                })}
              </div>
              <DataTableShell
                bare
                caption="Kondisi per gerai"
                rows={data.items.filter((c) => matchesCondition(c, filter))}
                rowKey={(c) => c.slug}
                empty={
                  filter === "cek" ? (
                    <EmptyState tone="safe" title="Tidak ada gerai yang perlu dicek." body="Semua gerai aktif sudah terbaca." />
                  ) : (
                    <EmptyState
                      title="Tidak ada gerai di saringan ini."
                      body={unread ? `${unread.toLocaleString("id-ID")} gerai belum terbaca, jadi belum tentu lengkap. Lihat Perlu dicek.` : "Semua gerai aktif sudah terbaca."}
                    />
                  )
                }
                columns={[
                  { key: "gerai", header: "Gerai", wrap: true, cell: (c) => <GeraiLink slug={c.slug} name={c.name} /> },
                  { key: "kondisi", header: "Kondisi", className: "whitespace-normal", cell: chips },
                ]}
                mobile={(c) => (
                  <div className="flex flex-col gap-1.5">
                    <GeraiLink slug={c.slug} name={c.name} />
                    {chips(c)}
                  </div>
                )}
              />
            </>
          ) : !error ? (
            <EmptyState
              icon={ActivityIcon}
              title="Belum diperiksa"
              body="Tekan Periksa Kondisi Gerai untuk membaca status sinkron keuangan, webhook, tiket, dan klaim setiap gerai aktif."
            />
          ) : null}
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-muted-foreground md:px-5">Balasan tiket dilakukan oleh gerai.</p>
        </div>
      </SectionCard>
    </HashTarget>
  )
}
