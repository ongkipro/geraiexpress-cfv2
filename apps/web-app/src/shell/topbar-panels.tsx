import { useEffect, useRef, useState } from "react"
import { Link, useRouter } from "@tanstack/react-router"
import { BellIcon, ChevronRightIcon } from "lucide-react"
import { linkTo } from "../components/admin/shell"
import { Button } from "../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../components/ui/dialog"
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "../components/ui/popover"
import { Skeleton } from "../components/ui/skeleton"
import { api, ApiError } from "../lib/api"

// DEC-276 (visual 11 §2): the topbar bell opens a one-layer pop-over of the latest notifications, and `?` outside a
// field opens the keyboard cheat sheet. Both read nothing until opened (no polling).

/** Same shape as `/notifikasi` reads from `GET /notifications` (newest first). */
interface NotificationItem { id: string; kind: string; title: string; body: string | null; link: string | null; createdAt: number; readAt: number | null }

const LATEST = 8
const WIB = "Asia/Jakarta"
const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: WIB }).format(ms)

/** `5 mnt` within the hour, `14.05` today, `Kemarin`, then `12 Des`. */
export function whenLabel(ms: number, now: number): string {
  const min = Math.floor((now - ms) / 60_000)
  if (min < 1) return "Baru saja"
  if (min < 60) return `${min} mnt`
  if (dayKey(ms) === dayKey(now)) return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: WIB }).format(ms)
  if (dayKey(ms) === dayKey(now - 86_400_000)) return "Kemarin"
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: WIB }).format(ms)
}

/** 150 ms opacity/translate (visual 11 §5); none under `prefers-reduced-motion`. */
const MOTION = "duration-150 motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"

export function NotificationsBell({ unread }: { unread: number }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  // `at`: when the list was read, the clock for its relative times.
  const [data, setData] = useState<{ items: NotificationItem[]; unread: number; at: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const gen = useRef(0)
  const load = () => {
    const mine = ++gen.current
    setError(null)
    api<{ items: NotificationItem[]; unread: number }>("/notifications")
      .then((d) => { if (mine === gen.current) setData({ ...d, at: Date.now() }) })
      .catch((e) => { if (mine === gen.current) setError(e instanceof ApiError ? e.body.message : "Notifikasi tidak dapat dimuat.") })
  }
  const onOpenChange = (o: boolean) => {
    setOpen(o)
    // Read on open only (DEC-276 §5: no polling).
    if (o) load()
  }
  async function markAll() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api("/notifications/read", { body: { all: true } })
      load()
      void router.invalidate()
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : "Gagal menandai notifikasi. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  /** As on `/notifikasi`: opening an unread item marks it read; an item without a link stays here and reloads. */
  async function read(item: NotificationItem, reloadAfter: boolean) {
    if (item.readAt) return
    try {
      await api("/notifications/read", { body: { ids: [item.id] } })
      if (reloadAfter) load()
      void router.invalidate()
    } catch (e) {
      if (reloadAfter) setError(e instanceof ApiError ? e.body.message : "Gagal menandai notifikasi. Coba lagi.")
    }
  }
  const items = data?.items.slice(0, LATEST) ?? []
  const label = unread ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon" aria-label={label} className="relative hidden rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70 data-popup-open:bg-slate-100 md:inline-flex" />}
      >
        <BellIcon aria-hidden />
        {unread ? (
          <span className="absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-xs leading-none font-semibold text-white tabular-nums ring-2 ring-white" aria-hidden>
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className={`w-96 max-w-[calc(100vw-1rem)] gap-0 p-0 ${MOTION}`}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 px-3 py-2">
          <PopoverTitle className="text-sm font-semibold text-slate-900">Notifikasi</PopoverTitle>
          <Button variant="ghost" size="sm" onClick={() => void markAll()} disabled={pending || !data?.unread}>
            {pending ? "Memproses…" : "Tandai dibaca"}
          </Button>
        </div>
        {error ? <p role="alert" className="border-b border-slate-200/80 px-3 py-2 text-sm text-danger">{error}</p> : null}
        {!data && !error ? (
          <div role="status" aria-busy="true" aria-label="Memuat notifikasi" className="flex flex-col divide-y divide-slate-100">
            {[0, 1, 2].map((n) => (
              <div key={n} className="flex items-start gap-2.5 px-3 py-2.5">
                <Skeleton className="mt-1.5 size-2 shrink-0 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-full" />
                </div>
                <Skeleton className="h-3 w-10 shrink-0" />
              </div>
            ))}
          </div>
        ) : data && items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-7 text-center">
            <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-brand-tint text-primary">
              <BellIcon className="size-4" />
            </span>
            <p className="text-sm text-muted-foreground">Belum ada notifikasi.</p>
          </div>
        ) : items.length ? (
          <ul className="max-h-[min(60vh,26rem)] divide-y divide-slate-100 overflow-y-auto overscroll-contain">
            {items.map((i) => {
              const inner = (
                <span className="flex items-start gap-2.5">
                  <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${i.readAt ? "bg-transparent" : "bg-primary"}`} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={`text-sm break-words text-slate-900 ${i.readAt ? "" : "font-semibold"}`}>{i.title}</span>
                    {i.body ? <span className="line-clamp-2 text-xs text-muted-foreground">{i.body}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{whenLabel(i.createdAt, data!.at)}</span>
                  <span className="sr-only">{i.readAt ? "sudah dibaca" : "belum dibaca"}</span>
                </span>
              )
              const row = "block min-h-11 w-full px-3 py-2.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none md:min-h-9"
              return (
                <li key={i.id}>
                  {i.link ? (
                    <Link {...(linkTo(i.link) as { to: string })} onClick={() => { setOpen(false); void read(i, false) }} className={row}>{inner}</Link>
                  ) : (
                    <button type="button" onClick={() => void read(i, true)} className={row}>{inner}</button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : null}
        <Link to="/notifikasi" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-end gap-1 border-t border-slate-200/80 px-3 text-sm font-medium text-primary hover:bg-muted focus-visible:bg-muted focus-visible:outline-none md:min-h-9">
          Lihat semua notifikasi <ChevronRightIcon aria-hidden className="size-4" />
        </Link>
      </PopoverContent>
    </Popover>
  )
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["⌘K", "Ctrl K"], label: "Cari menu, INV, resi, atau HP" },
  { keys: ["Esc"], label: "Tutup jendela atau pencarian" },
  { keys: ["Enter"], label: "Buka pilihan" },
  { keys: ["↑", "↓"], label: "Pilih baris berikutnya" },
  { keys: ["?"], label: "Tampilkan pintasan ini" },
]

/** `?` typed into a field is text, never a shortcut. */
function typing(t: EventTarget | null) {
  const el = t instanceof HTMLElement ? t : null
  return Boolean(el && (el.isContentEditable || el.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])")))
}

/** `Pintasan keyboard` (visual 11 §2): opened by `?` outside a field; no single-letter shortcuts exist. */
export function KeyboardShortcuts() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(e.target)) return
      // Another dialog owns the screen and the focus (the same rule as ⌘K).
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return
      e.preventDefault()
      setOpen(true)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Pintasan keyboard</DialogTitle>
          <DialogDescription>Berlaku di semua halaman gerai.</DialogDescription>
        </DialogHeader>
        <dl className="flex flex-col divide-y divide-slate-100">
          {SHORTCUTS.map((s) => (
            <div key={s.label} className="flex items-center justify-between gap-3 py-2">
              <dt className="text-sm text-slate-700">{s.label}</dt>
              <dd className="flex shrink-0 items-center gap-1">
                {s.keys.map((k) => (
                  <kbd key={k} className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-xs font-medium text-slate-600">{k}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
