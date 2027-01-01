import { useEffect, useState, type ReactNode } from "react"
import { Link, useLocation, useNavigate } from "@tanstack/react-router"
import { CircleCheckIcon, RefreshCwIcon, RotateCwIcon } from "lucide-react"
import { toast } from "@shared/components/ui/sonner"
import { Button } from "@shared/components/ui/button"
import { api, ApiError } from "../lib/api"
import { CAUSE_TILE, discountBadge, WORK_CAUSES, type CauseCounts, type DiscountCause, type DiscountState } from "../lib/discount"
import { SignInLink, StatusBadge, type StatusTone } from "@shared/components/admin/page"
import { SESSION_ENDED } from "@shared/lib/return-path"

/**
 * A section other pages link to with `#id`. It loads after the page, so it scrolls itself into view once it and
 * everything above it are on screen (`ready`).
 */
export function HashTarget({ id, ready, children }: { id: string; ready: boolean; children: ReactNode }) {
  const hash = useLocation({ select: (l) => l.hash })
  useEffect(() => {
    if (ready && hash === id) document.getElementById(id)?.scrollIntoView({ block: "start" })
  }, [ready, hash, id])
  return <div id={id} className="min-w-0 scroll-mt-20">{children}</div>
}

/** A gerai name that opens its Detail Gerai; 44 px high on a phone. */
export function GeraiLink({ slug, name }: { slug: string; name: string }) {
  return <Link to="/gerai/$slug" params={{ slug }} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-0">{name}</Link>
}

export const formatDate = (ms: number | null | undefined) =>
  ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) + " WIB" : "—"

/** `resolved` of `GET /overview` and `GET /sistem/kesehatan`: signals that recovered in the last 7 days, newest first. */
export interface ResolvedSignal { id: string; title: string; since: number; resolvedAt: number }
export function ResolvedRows({ items, className = "" }: { items: ResolvedSignal[]; className?: string }) {
  return (
    <ul aria-label="Sudah beres" className={`flex flex-col divide-y divide-slate-100 ${className}`}>
      {items.map((x) => (
        <li key={x.id} className="flex items-start gap-2 px-4 py-2.5 text-sm md:px-5">
          <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-safe" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="break-words text-slate-700">{x.title} sudah beres</span>
            <span className="text-xs text-muted-foreground tabular-nums">{formatDate(x.resolvedAt)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Beside the `Demo` badge (Direktori, Detail Gerai). */
export const DEMO_NOTE = "Data contoh, tidak dihitung di Ringkasan."

/** `returns` of `GET /gerai` and `GET /gerai/:slug`: finished shipments of the last `days` days. */
export interface ReturnRate { days: number; delivered: number; returned: number; rts_bps: number | null }
/** `12,5% (3 dari 24 selesai)`; a dash when nothing finished, so an idle gerai never reads as 0%. */
export const returnRateText = (r: ReturnRate) =>
  r.rts_bps === null ? "—" : `${(r.rts_bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}% (${r.returned.toLocaleString("id-ID")} dari ${(r.delivered + r.returned).toLocaleString("id-ID")} selesai)`

/** `Tarik dari Mengantar` on both screens that offer it: it can adopt values outside the policy band. */
export const TARIK_HINT =
  "Membaca diskon aktual per ekspedisi (reguler & cargo) dari akun Mengantar gerai ini lalu menyamakan aturan tarif ke angka tersebut, termasuk nilai di luar batas Aturan Diskon. Estimasi margin platform bisa menjadi 0% atau negatif. Layanan tanpa estimasi aktif dilewati."

export const ONBOARDING_LABEL: Record<string, { label: string; tone: StatusTone }> = {
  not_connected: { label: "Belum terhubung", tone: "muted" },
  consent_recorded: { label: "Persetujuan tercatat", tone: "muted" },
  registration_pending: { label: "Pendaftaran tertunda", tone: "warn" },
  registration_unknown: { label: "Status pendaftaran belum pasti", tone: "warn" },
  existing_account_required: { label: "Pakai akun Mengantar sendiri", tone: "warn" },
  connected: { label: "Terhubung", tone: "safe" },
  byok_connected: { label: "Terhubung (akun sendiri)", tone: "safe" },
  provider_restricted: { label: "Dibatasi Mengantar", tone: "danger" },
}

export function DiscountBadge({ rule, className }: { rule: DiscountState; className?: string }) {
  const b = discountBadge(rule)
  return <StatusBadge tone={b.tone} className={className}>{b.label}</StatusBadge>
}

/** `12 sesuai · 2 lebih rendah · …`: the discounts of one gerai by cause. */
export function CauseBadges({ sesuai, causes }: { sesuai: number; causes: CauseCounts | null }) {
  return (
    <>
      <StatusBadge tone="safe">{sesuai} sesuai</StatusBadge>
      {causes ? (Object.keys(CAUSE_TILE) as DiscountCause[]).filter((c) => causes[c] > 0).map((c) => <StatusBadge key={c} tone={WORK_CAUSES.includes(c) ? "warn" : "muted"}>{causes[c]} {CAUSE_TILE[c].toLowerCase()}</StatusBadge>) : null}
    </>
  )
}

/**
 * Console sync / recheck action (DEC-244): POST, spinner while running, toast with the server's own words, then hand
 * the answer to `onDone`. A `TOTP_RECENT_REQUIRED` answer sends the operator to re-confirm TOTP and come back here.
 */
export function RecheckButton({ label, busyLabel = "Memeriksa…", path, body, onDone, variant = "outline", size = "default", done }: { label: string; busyLabel?: string; path: string; body?: Record<string, unknown>; onDone?: (data: unknown) => void; variant?: "default" | "outline" | "ghost"; size?: "default" | "sm"; done?: (data: unknown) => string | { text: string; warn: boolean } }) {
  const [pending, setPending] = useState(false)
  const navigate = useNavigate()
  const kembali = useLocation({ select: (l) => l.href })
  async function run() {
    if (pending) return
    setPending(true)
    try {
      const data = await api(path, { body: body ?? {} })
      const said = done ? done(data) : "Pemeriksaan ulang selesai."
      const { text, warn } = typeof said === "string" ? { text: said, warn: false } : said
      if (warn) toast.warning(text)
      else toast.success(text)
      onDone?.(data)
    } catch (e) {
      if (e instanceof ApiError && e.body.code === "TOTP_RECENT_REQUIRED") return window.location.assign(`/totp?mode=required&kembali=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      const ended = e instanceof ApiError && e.body.code === "UNAUTHENTICATED"
      toast.error(e instanceof ApiError ? e.body.message : "Pemeriksaan ulang gagal. Coba lagi.", ended ? { action: { label: "Masuk", onClick: () => void navigate({ to: "/masuk", state: { kembali } }) } } : undefined)
    } finally {
      setPending(false)
    }
  }
  return (
    <Button type="button" variant={variant} size={size} onClick={run} disabled={pending}>
      <RefreshCwIcon aria-hidden className={pending ? "animate-spin" : undefined} /> {pending ? busyLabel : label}
    </Button>
  )
}

/** `Muat Ulang`: re-read the current view (no server-side work). */
export function ReloadButton({ onClick, size = "default", loading = false }: { onClick: () => void; size?: "default" | "sm"; loading?: boolean }) {
  return (
    <Button type="button" variant="outline" size={size} onClick={onClick} disabled={loading}>
      <RotateCwIcon aria-hidden className={loading ? "animate-spin" : undefined} /> Muat Ulang
    </Button>
  )
}

/**
 * A failed reload keeps the page on the data it already has; this line says so. It often stands beside the success toast
 * of the action that asked for the reload, so it speaks of loading, not of updating. That action can be far down the
 * page: the line stays in view under the topbar.
 */
export function ReloadFailed({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return error ? (
    <div role="alert" data-reload-failed className="sticky top-[calc(var(--shell-top)+0.5rem)] z-20 flex items-center justify-between gap-3 rounded-xl border border-warn/25 bg-warn-bg px-3.5 py-2.5 text-sm text-slate-800">
      <span className="min-w-0">Gagal memuat data terbaru. {error}</span>
      {error === SESSION_ENDED ? <SignInLink size="sm" /> : <Button type="button" variant="outline" size="sm" onClick={onRetry}>Coba lagi</Button>}
    </div>
  ) : null
}
