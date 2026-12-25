import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { BellRingIcon } from "lucide-react"
import { EmptyState, ErrorState, LoadingState, SectionCard, StatusBadge, type StatusTone } from "@shared/components/admin/page"
import { formatDate, GeraiLink, HashTarget } from "../../components/page"
import { ReasonAction } from "../../components/reason-dialog"
import { alertCount, alertTarget, alertText, type AlertGroup } from "../../lib/alerts"
import type { useApi } from "../../lib/use-api"

type TestResult = { outcome: "sent" | "failed" | "suppressed" | "not_configured"; waitMinutes: number }
const OUTCOME: Record<TestResult["outcome"], { tone: StatusTone; text: (wait: number) => string }> = {
  sent: { tone: "safe", text: () => "Terkirim" },
  failed: { tone: "danger", text: () => "Gagal dikirim" },
  suppressed: { tone: "warn", text: (wait) => `Uji terakhir belum ${wait} menit` },
  not_configured: { tone: "warn", text: () => "Webhook belum dipasang" },
}
const SHOWN_SCOPES = 5

function Scopes({ group }: { group: AlertGroup }) {
  if (!group.scopes.length) return null
  // Several unknown ids say the same thing once.
  const known = group.scopes.filter((s) => s.slug || s.host)
  const gone = known.length < group.scopes.length
  return (
    <span className="flex flex-wrap items-center gap-x-3 text-sm">
      {known.slice(0, SHOWN_SCOPES).map((s) => (
        <span key={s.host ?? s.slug} className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
          {s.host ? <span className="break-all">{s.host}</span> : null}
          {s.slug ? <GeraiLink slug={s.slug} name={s.name ?? s.slug} /> : null}
        </span>
      ))}
      {known.length > SHOWN_SCOPES ? <span className="text-muted-foreground">dan {known.length - SHOWN_SCOPES} lainnya</span> : null}
      {gone ? <span className="text-muted-foreground">Gerai sudah tidak ada</span> : null}
    </span>
  )
}

/** `Peringatan 7 hari`: every alert of the week, the ones still being sent first, each with its next step. */
export function AlertWeek({ alerts, ready }: { alerts: ReturnType<typeof useApi<{ items: AlertGroup[] }>>; ready: boolean }) {
  const [test, setTest] = useState<TestResult | null>(null)
  const { data, error, loading, reload } = alerts
  const items = data?.items ?? []
  return (
    <HashTarget id="peringatan" ready={ready}>
      <SectionCard
        id="peringatan-7h"
        icon={BellRingIcon}
        title="Peringatan 7 hari"
        description="Peringatan yang dikirim sistem, yang masih terjadi lebih dulu."
        action={
          <span className="flex flex-wrap items-center gap-2">
            {test ? <span role="status"><StatusBadge tone={OUTCOME[test.outcome].tone}>{OUTCOME[test.outcome].text(test.waitMinutes)}</StatusBadge></span> : null}
            <ReasonAction
              label="Kirim Uji Peringatan"
              confirmLabel="Kirim uji"
              variant="outline"
              path="/sistem/peringatan/uji"
              hint="Mengirim satu pesan uji ke kanal peringatan yang sama dengan kejadian nyata, paling sering sekali tiap 30 menit."
              silent
              onDone={(d) => {
                setTest(d as TestResult)
                reload()
              }}
            />
          </span>
        }
        flush
      >
        {loading ? (
          <div className="p-4 md:p-5"><LoadingState label="Memuat peringatan 7 hari" /></div>
        ) : error && !data ? (
          <div className="p-4 md:p-5"><ErrorState message={error} onRetry={reload} /></div>
        ) : !items.length ? (
          <EmptyState tone="safe" title="Tidak ada peringatan dalam 7 hari terakhir." body="Peringatan baru tampil di sini begitu dikirim." />
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100" aria-label="Peringatan 7 hari">
            {items.map((a) => {
              const target = alertTarget(a)
              return (
                <li
                  key={`${a.drill}:${a.base}`}
                  className={`flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 md:px-5 ${a.firing ? "bg-warn-bg/35" : "text-muted-foreground"}`}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-medium ${a.firing ? "text-slate-950" : "text-slate-700"}`}>{alertText(a)}</span>
                      {a.firing ? (
                        <StatusBadge tone="warn">Masih terjadi</StatusBadge>
                      ) : (
                        <StatusBadge tone="muted">{a.drill ? "Uji" : "Selesai"}</StatusBadge>
                      )}
                    </span>
                    <span className="text-xs tabular-nums">Terakhir {formatDate(a.lastAt)} · {alertCount(a.count)}</span>
                    <Scopes group={a} />
                  </div>
                  <Link
                    to={target.to}
                    search={(target.search ?? {}) as never}
                    hash={target.hash}
                    aria-label={`${target.action}: ${alertText(a)}`}
                    className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-0"
                  >
                    {target.action}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </SectionCard>
    </HashTarget>
  )
}
