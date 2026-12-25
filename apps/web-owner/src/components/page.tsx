import { useEffect, useState, type ReactNode } from "react"
import { Link, useLocation } from "@tanstack/react-router"
import { RefreshCwIcon, RotateCwIcon } from "lucide-react"
import { toast } from "@shared/components/ui/sonner"
import { Button } from "@shared/components/ui/button"
import { api, ApiError } from "../lib/api"
import { CAUSE_TILE, discountBadge, WORK_CAUSES, type CauseCounts, type DiscountCause, type DiscountState } from "../lib/discount"
import { EmptyState, ErrorState, LoadingState, PageHeader, SectionCard, StatusBadge, type StatusTone } from "@shared/components/admin/page"

// Super Admin page helpers are the shared admin kit (DEC-236): same PageHeader, SectionCard, states and StatusBadge as
// Gerai Admin. These aliases keep existing call sites stable.
export const PageHead = PageHeader
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <SectionCard title={title} action={aside}>
      {children}
    </SectionCard>
  )
}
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
export const LoadingBlock = LoadingState
export const ErrorBlock = ErrorState
export function EmptyBlock({ title, body }: { title: string; body: string }) {
  return <EmptyState title={title} body={body} />
}
export const StatusChip = StatusBadge
export type Tone = StatusTone

export const formatDate = (ms: number | null | undefined) =>
  ms ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(ms) + " WIB" : "—"

/** Beside the `Demo` badge (Direktori, Detail Gerai). */
export const DEMO_NOTE = "Data contoh, tidak dihitung di Ringkasan."

/** `returns` of `GET /gerai` and `GET /gerai/:slug`: finished shipments of the last `days` days. */
export interface ReturnRate { days: number; delivered: number; returned: number; rts_bps: number | null }
/** `12,5% (3 dari 24 selesai)`; a dash when nothing finished, so an idle gerai never reads as 0%. */
export const returnRateText = (r: ReturnRate) =>
  r.rts_bps === null ? "—" : `${(r.rts_bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 1 })}% (${r.returned.toLocaleString("id-ID")} dari ${(r.delivered + r.returned).toLocaleString("id-ID")} selesai)`

/** `Tarik dari Mengantar` on both screens that offer it: it can adopt values outside the policy band. */
export const TARIK_HINT =
  "Membaca diskon aktual per ekspedisi (reguler & cargo) dari akun Mengantar gerai ini lalu menyamakan aturan tarif ke angka tersebut, termasuk nilai di luar batas standar kebijakan. Estimasi margin platform bisa menjadi 0% atau negatif. Layanan tanpa estimasi aktif dilewati."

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

export function DiscountBadge({ rule }: { rule: DiscountState }) {
  const b = discountBadge(rule)
  return <StatusBadge tone={b.tone}>{b.label}</StatusBadge>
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
      toast.error(e instanceof ApiError ? e.body.message : "Pemeriksaan ulang gagal. Coba lagi.")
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
export function ReloadButton({ onClick, size = "default" }: { onClick: () => void; size?: "default" | "sm" }) {
  return (
    <Button type="button" variant="outline" size={size} onClick={onClick}>
      <RotateCwIcon aria-hidden /> Muat Ulang
    </Button>
  )
}

/**
 * Phones only: the KPI tiles as one condensed row, so four cards do not push the list a screen down. Desktop keeps the
 * `MetricCard` grid (render that inside `hidden md:block`).
 */
export function MetricStrip({ items }: { items: Array<{ label: string; value: ReactNode; tone?: "warn" }> }) {
  return (
    <dl className="grid auto-cols-fr grid-flow-col divide-x divide-slate-100 rounded-xl border border-slate-200 bg-white md:hidden">
      {items.map((m) => (
        <div key={m.label} className="flex min-w-0 flex-col-reverse justify-end gap-0.5 px-1.5 py-2 text-center">
          <dt className="text-xs leading-tight text-muted-foreground">{m.label}</dt>
          <dd className={`text-lg leading-tight font-bold tabular-nums ${m.tone === "warn" ? "text-warn" : "text-slate-950"}`}>{m.value}</dd>
        </div>
      ))}
    </dl>
  )
}
