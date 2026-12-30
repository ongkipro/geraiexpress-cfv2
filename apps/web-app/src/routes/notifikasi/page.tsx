import { useCallback, useEffect, useState } from "react"
import { BellIcon, ChevronRightIcon } from "lucide-react"
import { Link, useRouter } from "@tanstack/react-router"
import { Button } from "../../components/ui/button"
import { FormAlert } from "../../components/auth/auth-card"
import { linkTo } from "../../components/admin/shell"
import { api, ApiError } from "../../lib/api"
import { EmptyState, ErrorState, LoadingState, PageTitle } from "../../shell/states"
import { SectionCard } from "../../components/admin/page"
import { Card } from "../../components/ui/card"
import { DEFAULT_PAGE_SIZE, PageNav, paginate } from "../../components/admin/pagination"

// `/notifikasi` (visual 07 §3.2): grouped by WIB day, each item deep-links; `Tandai Semua Dibaca`.
interface Item { id: string; kind: string; title: string; body: string | null; link: string | null; createdAt: number; readAt: number | null }

const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(ms)
const dayLabel = (ms: number) => {
  const today = dayKey(Date.now())
  const yesterday = dayKey(Date.now() - 86_400_000)
  const k = dayKey(ms)
  if (k === today) return "Hari ini"
  if (k === yesterday) return "Kemarin"
  return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Jakarta" }).format(ms)
}
const time = (ms: number) => `${new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(ms)} WIB`

export function NotifikasiPage() {
  const router = useRouter()
  const [data, setData] = useState<{ items: Item[]; unread: number } | null>(null)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const load = useCallback(() => {
    api<{ items: Item[]; unread: number }>("/notifications")
      .then((d) => {
        setError(null)
        setData(d)
      })
      .catch((e) => setError(e instanceof ApiError ? e.body.message : "Notifikasi tidak dapat dimuat."))
  }, [])
  useEffect(load, [load])

  async function markAll() {
    if (pending) return
    setPending(true)
    setActionError(null)
    try {
      await api("/notifications/read", { body: { all: true } })
      load()
      void router.invalidate()
    } catch (e) {
      setActionError(e instanceof ApiError ? e.body.message : "Gagal menandai notifikasi. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  async function open(item: Item, reloadAfter = false) {
    if (item.readAt) return
    if (openingId === item.id) return
    setOpeningId(item.id)
    setActionError(null)
    try {
      await api("/notifications/read", { body: { ids: [item.id] } })
      if (reloadAfter) load()
      void router.invalidate()
    } catch (e) {
      if (reloadAfter) setActionError(e instanceof ApiError ? e.body.message : "Gagal menandai notifikasi. Coba lagi.")
    } finally {
      setOpeningId((cur) => (cur === item.id ? null : cur))
    }
  }

  const paged = paginate(data?.items ?? [], page, DEFAULT_PAGE_SIZE)
  const groups = new Map<string, Item[]>()
  for (const i of paged.items) groups.set(dayKey(i.createdAt), [...(groups.get(dayKey(i.createdAt)) ?? []), i])

  return (
    <div className="flex flex-col gap-4 md:gap-5">
      <PageTitle title="Notifikasi">
        {/* Secondary, and only when something is unread (no disabled filled button on an empty inbox). */}
        {data?.unread ? <Button variant="outline" onClick={markAll} disabled={pending}>
          {pending ? "Memproses…" : "Tandai Semua Dibaca"}
        </Button> : null}
      </PageTitle>
      {actionError ? <div><FormAlert>{actionError}</FormAlert></div> : null}
      {error ? <ErrorState message={error} onRetry={load} /> : !data ? <LoadingState label="Memuat notifikasi" /> : data.items.length === 0 ? (
        <SectionCard icon={BellIcon} title="Notifikasi" flush><EmptyState icon={BellIcon} title="Belum ada notifikasi" body="Kabar penting soal kiriman, penjemputan dan akun Mengantar akan tampil di sini." /></SectionCard>
      ) : (
        <div className="flex flex-col gap-4 md:gap-5">
          <Card className="gap-0 divide-y divide-slate-100 py-0">
            {[...groups.entries()].map(([k, items]) => (
              <section key={k} aria-labelledby={`hari-${k}`}>
                <h2 id={`hari-${k}`} className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 md:px-5">{dayLabel(items[0]!.createdAt)}</h2>
                <ul className="divide-y divide-slate-100">
                  {items.map((i) => {
                    const inner = (
                      <span className="flex items-start gap-3">
                        <span className={`mt-2 size-2 shrink-0 rounded-full ${i.readAt ? "bg-transparent" : "bg-primary"}`} aria-hidden />
                        {/* Phones: the time stands under the text, which then has the full width. */}
                        <span className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-start md:justify-between md:gap-3">
                          <span className="flex min-w-0 flex-col gap-1">
                            <span className={`text-base md:text-sm ${i.readAt ? "" : "font-semibold"}`}>{i.title}</span>
                            {i.body ? <span className="text-base md:text-sm text-muted-foreground">{i.body}</span> : null}
                          </span>
                          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{time(i.createdAt)}</span>
                        </span>
                        <span className="sr-only">{i.readAt ? "sudah dibaca" : "belum dibaca"}</span>
                        {i.link ? <ChevronRightIcon aria-hidden className="mt-1 size-4 shrink-0 text-slate-400" /> : null}
                      </span>
                    )
                    const rowCls = "block min-h-11 w-full px-4 py-3 text-left transition-colors hover:bg-row-hover focus-visible:bg-row-hover focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none md:px-5"
                    return (
                      <li key={i.id}>
                        {i.link ? (
                          <Link {...(linkTo(i.link) as { to: string })} onClick={() => void open(i)} className={rowCls}>{inner}</Link>
                        ) : (
                          <button type="button" disabled={openingId === i.id} onClick={() => void open(i, true)} className={`${rowCls} disabled:opacity-60`}>{inner}</button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </Card>
          <PageNav page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={setPage} itemLabel="notifikasi" />
        </div>
      )}
    </div>
  )
}
