import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { Panel, StatusBadge, type StatusTone } from "../../components/admin/page"
import { FormAlert } from "../../components/auth/auth-card"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../components/ui/alert-dialog"
import { Button } from "../../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../components/ui/dialog"
import { useIsMobile } from "../../hooks/use-mobile"
import { useVisualViewport } from "../../hooks/use-visual-viewport"
import { api, ApiError } from "../../lib/api"
import { sanitizePhone } from "../../lib/input"
import { useTabReturnReload } from "../../lib/use-fresh"
import { dashboardState, shownTime } from "../index/types"

export { focusFirstInvalid } from "../../lib/focus-invalid"

/** Splits a contact search query into initial `name` or `phone` so zero-match quick-create prefills automatically. */
export function prefillContactQuery(raw?: string | null): { name: string; phone: string } {
  const s = (raw ?? "").trim()
  if (!s) return { name: "", phone: "" }
  const digits = s.replace(/\D/g, "")
  if (digits.length >= 5 && /^[+\d\s\-().]+$/.test(s)) return { name: "", phone: sanitizePhone(s) }
  return { name: s.slice(0, 80), phone: "" }
}

/** A banner that appears after Simpan is scrolled into view: the footer stays put, the banner sits at the body's end. */
export function useRevealBanner(text: string | null) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (text) ref.current?.scrollIntoView({ block: "nearest" })
  }, [text])
  return ref
}

/**
 * Search, filter and page of a contact list live in the URL (replace), so Back from a contact shows the same list. `q` is
 * what the field shows; `urlQ` is the applied search, 250 ms behind the typing.
 */
export function useContactListUrl(to: "/kontak/pengirim" | "/kontak/penerima") {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const urlQ = search.q == null ? "" : String(search.q)
  const page = Math.max(1, Math.trunc(Number(search.page)) || 1)
  const [q, setQ] = useState(urlQ)
  // An address change this field did not write (Back, a link) replaces the text; its own never overwrites newer typing.
  const [sent, setSent] = useState(urlQ)
  const [seen, setSeen] = useState(urlQ)
  if (seen !== urlQ) {
    setSeen(urlQ)
    if (urlQ !== sent) {
      setSent(urlQ)
      setQ(urlQ)
    }
  }
  const set = useCallback((p: Record<string, unknown>) => void navigate({ to, search: ((prev: Record<string, unknown>) => ({ ...prev, ...p })) as never, replace: true, resetScroll: false }), [navigate, to])
  useEffect(() => {
    const next = q.trim()
    if (next === urlQ) return
    const t = setTimeout(() => {
      // Already on the way to a contact (its page is still loading): never pull the operator back to the list.
      if (window.location.pathname.replace(/\/$/, "") !== to) return
      setSent(next)
      set({ q: next || undefined, page: undefined })
    }, 250)
    return () => clearTimeout(t)
  }, [q, urlQ, set, to])
  return { search, q, setQ, urlQ, page, setPage: (n: number) => set({ page: n > 1 ? n : undefined }), set }
}

/**
 * One page of a contact list. The answer keeps the query it belongs to: a failed re-read of that query leaves its rows on
 * screen (`refreshFailed`), a failed search, filter or page shows the error, never the rows of another query under it.
 */
export function useContactList<T>(path: string, failText: string) {
  const [answer, setAnswer] = useState<{ path: string; data: T; at: number } | null>(null)
  const [failed, setFailed] = useState<{ qs: string; msg: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const gen = useRef(0)
  const load = useCallback(() => {
    const mine = ++gen.current
    setLoading(true)
    api<T>(path)
      .then((data) => {
        if (mine !== gen.current) return
        setFailed(null)
        setAnswer({ path, data, at: Date.now() })
      })
      .catch((e) => mine === gen.current && setFailed({ qs: path, msg: e instanceof ApiError ? e.body.message : failText }))
      .finally(() => {
        if (mine === gen.current) setLoading(false)
      })
  }, [path, failText])
  const at = answer?.at ?? null
  useTabReturnReload(load, at)
  useEffect(() => {
    const t = setTimeout(load, 0)
    return () => clearTimeout(t)
  }, [load])
  const state = dashboardState(path, answer?.path ?? null, failed)
  return { data: answer?.data ?? null, load, loading, error: state.error, refreshFailed: state.refreshFailed, loadedAt: shownTime(state, at) }
}

export type RiskBadge = "baru" | "hijau" | "kuning" | "merah"
export const RISK: Record<RiskBadge, { tone: StatusTone; label: string }> = {
  baru: { tone: "muted", label: "Riwayat baru" },
  hijau: { tone: "safe", label: "Aman" },
  kuning: { tone: "warn", label: "Waspada" },
  merah: { tone: "danger", label: "Risiko tinggi" },
}

/** Status = dot + text, never colour alone. */
export function RiskChip({
  badge,
  delivered,
  rts,
  rtsBps,
  stackOnTablet = false,
}: {
  badge: RiskBadge
  delivered: number
  rts: number
  rtsBps: number | null
  /** In a table cell: the figures stand under the label in a card narrower than 56rem. */
  stackOnTablet?: boolean
}) {
  const stats = badge === "baru" ? null : `${delivered} sukses / ${rts} retur (${Math.round((rtsBps ?? 0) / 100)}%)`
  // The table column is already headed `Riwayat COD`; everywhere else the figures say that they count COD only.
  if (stats && stackOnTablet) {
    return (
      <div className="flex flex-col items-start gap-0.5">
        <StatusBadge tone={RISK[badge].tone} className="tabular-nums">
          <span>{RISK[badge].label}<span className="hidden @[56rem]:inline"> · {stats}</span></span>
        </StatusBadge>
        <span className="text-xs text-muted-foreground tabular-nums @[56rem]:hidden">{stats}</span>
      </div>
    )
  }
  return (
    <StatusBadge tone={RISK[badge].tone} className="h-auto max-w-full whitespace-normal tabular-nums">
      {RISK[badge].label}
      {stats ? ` · COD ${stats}` : ""}
    </StatusBadge>
  )
}

/**
 * Centered contact form popup that never auto-closes on outside clicks so counter operators do not lose half-typed
 * addresses by tapping the page behind it. Closes only via explicit `Batal`, the top-right `X`, `Escape`, or save.
 */
export function ContactDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: ReactNode
}) {
  // Phones: the sheet covers exactly the visible area, so with the iOS keyboard open Batal | Simpan sit right above it
  // and the page behind never shows or scrolls under the sheet (TASK-720).
  const phone = useIsMobile()
  const vv = useVisualViewport(open && phone)
  const fit = vv && vv.scale < 1.01 ? { top: vv.top, height: vv.height, maxHeight: vv.height } : undefined
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (!next && (details?.reason === "outside-press" || details?.reason === "focus-out")) {
          details.cancel()
          return
        }
        onOpenChange(next)
      }}
    >
      {/* Phones (TASK-719): a full-screen sheet — no centring transform, so the full-screen area search inside can pin
          itself to the viewport, and the keyboard never squeezes the form into a small card. */}
      <DialogContent style={fit} className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 pb-0 max-md:inset-x-0 max-md:top-0 max-md:h-dvh max-md:max-h-dvh max-md:max-w-none max-md:translate-none max-md:rounded-none max-md:ring-0 sm:max-w-none sm:pb-0 md:max-h-[90dvh] md:max-w-xl">
        <DialogHeader className="shrink-0 touch-none gap-1 border-b border-slate-200/80 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 pr-14 max-md:min-h-17 max-md:justify-center sm:gap-2 sm:px-6 sm:py-4 sm:pr-12">
          <DialogTitle>{title}</DialogTitle>
          {/* Phones keep the room for the form: the description stays for screen readers only. */}
          {description ? <DialogDescription className="max-md:sr-only">{description}</DialogDescription> : null}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * `Hapus Data Pribadi` (IAM-11) on an archived contact, owner only. The server refuses while a shipment, return, claim or
 * COD payout still needs the contact; its reason stays in the dialog. An erased contact (empty phone) only gets the note.
 */
export function ErasePanel({ kind, id, erased, onErased }: { kind: "senders" | "recipients"; id: string; erased: boolean; onErased: () => void }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function erase() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api(`/contacts/${kind}/${id}/erase`, { body: {} })
      setOpen(false)
      onErased()
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : "Data belum terhapus. Periksa koneksi, lalu coba lagi.")
    } finally {
      setPending(false)
    }
  }
  if (erased) {
    return (
      <Panel>
        <p role="status" className="text-sm text-muted-foreground">Data pribadi di kontak ini sudah dihapus permanen. Data pada kiriman lama tetap tersimpan.</p>
      </Panel>
    )
  }
  return (
    <Panel className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-col gap-1 text-sm">
        <p className="font-semibold text-slate-950">Hapus data pribadi</p>
        <p className="text-muted-foreground">Untuk pelanggan yang meminta datanya dihapus. Data pada kiriman lama tetap tersimpan.</p>
      </div>
      <Button variant="destructive" className="shrink-0" onClick={() => { setError(null); setOpen(true) }}>Hapus Data Pribadi</Button>
      <AlertDialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus data pribadi kontak ini?</AlertDialogTitle>
            <AlertDialogDescription>Nama, nomor, dan alamat di kontak ini akan dihapus permanen. Data pada kiriman lama tetap tersimpan.</AlertDialogDescription>
          </AlertDialogHeader>
          {error ? <FormAlert>{error}</FormAlert> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Batal</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={() => void erase()}>{pending ? "Menghapus…" : "Ya, Hapus Permanen"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  )
}
