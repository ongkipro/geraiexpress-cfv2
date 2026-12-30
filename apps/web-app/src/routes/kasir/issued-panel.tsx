import { CheckCircle2Icon, CheckIcon, CircleDashedIcon, ClockIcon, CopyIcon, MessageCircleIcon, RotateCcwIcon, UserPlusIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { CourierLogo } from "../../components/admin/courier-logo"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"
import { KeyValueList, KeyValueRow, Panel, StatusBadge, TILE } from "../../components/admin/page"
import { Button } from "../../components/ui/button"
import { shareProofUrl } from "../../lib/share-proof"
import { PrintDrawer } from "../../print/drawer"
import { bookedPickupText } from "../../lib/utils"
import { PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { rp } from "./quote-panel"
import type { Issued } from "./types"

export function SummaryCheck({ done, label, value }: { done: boolean; label: string; value: string }) {
  return (
    <li className="flex items-center gap-2">
      {done ? <CheckCircle2Icon aria-hidden className="size-3.5 shrink-0 text-safe" /> : <CircleDashedIcon aria-hidden className="size-3.5 shrink-0 text-slate-400" />}
      <span className="shrink-0 text-muted-foreground">{label}:</span>
      <span className={`min-w-0 flex-1 truncate text-right font-medium ${done ? "text-slate-900" : "text-muted-foreground"}`}>{value}</span>
    </li>
  )
}

/** What the counter still collects: a COD parcel with nothing due here was never unpaid. */
export function PaymentState({ paid, dueIdr }: Pick<Issued, "paid" | "dueIdr">) {
  if (paid) return <StatusBadge tone="safe">Lunas</StatusBadge>
  return dueIdr > 0 ? <StatusBadge tone="warn">Belum dibayar</StatusBadge> : <StatusBadge tone="muted">Tanpa tagihan</StatusBadge>
}

export function IssuedPanel({ issued, prints, onPrinted, onNew, actions }: { issued: Issued; prints: number; onPrinted: () => void; onNew: (senderId?: string) => void; actions?: ReactNode }) {
  const w = useWorkspace()
  const ok = issued.state === "issued"
  const pickup = bookedPickupText(issued.pickup)
  const [copied, setCopied] = useState(false)
  function copyAwb() {
    if (!issued.awb) return
    navigator.clipboard?.writeText(issued.awb)?.then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      },
      () => undefined,
    )
  }
  return (
    <div>
      <PageTitle title="Kiriman Satuan" description={`INV ${issued.slug.toUpperCase()}`}>{actions}</PageTitle>
      <Panel className="flex max-w-2xl flex-col gap-3">
        {/* Change is handed back whether the resi is out or still on hold. */}
        {issued.cash ? (
          <KeyValueList className="flex max-w-xs flex-col gap-1.5 text-base tabular-nums md:text-sm">
            <KeyValueRow label="Tagihan" className="gap-3 py-0" labelClassName="text-base md:text-sm" valueClassName="text-slate-800">{rp(issued.dueIdr)}</KeyValueRow>
            <KeyValueRow label="Dibayar tunai" className="gap-3 py-0" labelClassName="text-base md:text-sm" valueClassName="text-slate-800">{rp(issued.cash.receivedIdr)}</KeyValueRow>
            <div className="flex justify-between gap-3 font-semibold"><dt>Kembalian</dt><dd>{rp(issued.cash.changeIdr)}</dd></div>
          </KeyValueList>
        ) : null}
        {ok ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-safe md:text-base"><CheckCircle2Icon aria-hidden className="size-5" /> Resi terbit</p>
              <PaymentState paid={issued.paid} dueIdr={issued.dueIdr} />
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-sm tabular-nums">
              <CourierLogo code={issued.courierCode} name={issued.courier} decorative />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-950">{issued.courier}</p>
                <p className="text-xs text-muted-foreground">Resi <strong className="font-mono text-slate-900">{issued.awb}</strong></p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {issued.awb ? (
                  <Button type="button" variant="outline" size="sm" onClick={copyAwb}>
                    {copied ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Resi</>}
                  </Button>
                ) : null}
                {issued.awb ? (
                  <AnchorButton variant="outline" size="sm" href={shareProofUrl({ ...issued, awb: issued.awb, paymentStatus: issued.paid ? "paid" : "unpaid", miniSiteHost: w.tenant.miniSiteHost })} target="_blank" rel="noopener noreferrer">
                    <MessageCircleIcon aria-hidden /> Kirim Bukti via WA
                  </AnchorButton>
                ) : null}
              </div>
            </div>
            {/* The slot is chosen at the issue, so it can be later than the card said before the sale. */}
            {pickup ? (
              <p className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-base font-semibold text-slate-950 tabular-nums ${pickup.warn ? "bg-warn-bg" : "bg-brand-tint"}`}>
                <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-lg ${TILE[pickup.warn ? "warn" : "primary"]}`}><ClockIcon className="size-4" /></span> {pickup.text}
              </p>
            ) : null}
            {/* The pressed button says `& Cetak`: the print sheet is already open, with the change still in sight. */}
            <div><PrintDrawer slug={issued.slug} printCount={prints} firstPrintedAt={null} onPrinted={onPrinted} defaultOpen={prints === 0} notice={issued.cash && issued.cash.changeIdr > 0 ? `Kembalian ${rp(issued.cash.changeIdr)}` : undefined} /></div>
          </>
        ) : issued.cause === "not_issued" ? (
          // The read-back settled it: no order of this INV exists at the courier (deleted there, or never created).
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-warn md:text-base">Resi tidak terbit di ekspedisi</p>
              <StatusBadge tone="warn">Belum terbit</StatusBadge>
            </div>
            {issued.cause_message ? <p className="text-sm">{issued.cause_message}</p> : null}
            <p className="text-sm">Kiriman masih tersimpan. Buka INV ini untuk langkah berikutnya.{issued.paid ? " Pembayaran sudah tercatat, jangan ditagih lagi." : ""}</p>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-warn md:text-base">{issued.cause === "balance" ? "Menunggu saldo Mengantar" : issued.cause === "awb_pending" ? "Menunggu nomor resi" : "Status penerbitan sedang dipastikan"}</p>
              <StatusBadge tone="warn">Belum terbit</StatusBadge>
            </div>
            {/* Who tops up differs per role; the unknown outcome says itself that the sale is not made again. */}
            {issued.cause === "balance" ? <p className="text-base md:text-sm">{isOwner(w) ? "Isi saldo di aplikasi Mengantar, lalu buka INV ini dan terbitkan resinya." : "Beri tahu pemilik gerai untuk mengisi saldo Mengantar."}</p> : issued.cause_message ? <p className="text-base md:text-sm">{issued.cause_message}</p> : null}
            {issued.cause === "unknown" ? null : <p className="text-base font-medium md:text-sm">Kiriman sudah tercatat, jangan dibuat ulang.</p>}
          </>
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          {/* One filled primary at a time: `Cetak Label` until the first print. */}
          <Button variant={ok && prints === 0 ? "outline" : "default"} onClick={() => onNew()}><RotateCcwIcon aria-hidden /> Buat Kiriman</Button>
          {ok && issued.senderId ? <Button variant="outline" onClick={() => onNew(issued.senderId!)}><UserPlusIcon aria-hidden /> Tambah Paket Pengirim Ini</Button> : null}
          <LinkButton variant="outline" to={`/kiriman/${issued.slug}`}>Buka INV {issued.slug.toUpperCase()}</LinkButton>
        </div>
      </Panel>
    </div>
  )
}

/**
 * DEC-280 counter progress: the five steps as one bar (ClickUp/monday progress), finished steps green, the next one
 * blue; a tap scrolls to that step. Sticky under the topbar on phones and tablets, inline on desktop.
 */
export function KasirProgress({ steps }: { steps: Array<{ label: string; target: string; done: boolean }> }) {
  const next = steps.findIndex((s) => !s.done)
  const doneCount = steps.filter((s) => s.done).length
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })
  const ref = useRef<HTMLElement>(null)
  // While the bar is sticky (phones, tablets), content in `main` keeps the topbar + bar height as scroll margin, so
  // focus and scrollIntoView never land a control under them (WCAG 2.4.11). A margin on `main *`, not the root's
  // scroll padding: that would also push focus returning to the sticky topbar, scrolling the page to the top.
  useEffect(() => {
    const nav = ref.current
    if (!nav) return
    const root = document.documentElement
    const sync = () => {
      const h = nav.getBoundingClientRect().height
      if (getComputedStyle(nav).position === "sticky" && h > 0) root.style.setProperty("--sticky-offset", `calc(${Math.ceil(h)}px + var(--shell-top) + 0.5rem)`)
      else root.style.removeProperty("--sticky-offset")
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(nav)
    window.addEventListener("resize", sync)
    return () => {
      ro.disconnect()
      window.removeEventListener("resize", sync)
      root.style.removeProperty("--sticky-offset")
    }
  }, [])
  return (
    <nav ref={ref} aria-label="Langkah kiriman" className="sticky top-[calc(var(--shell-top)+var(--vv-top,0px))] z-20 -mx-4 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur md:-mx-6 md:px-6 lg:static lg:mx-0 lg:rounded-xl lg:border lg:px-3">
      <div className="mb-1.5 flex items-center justify-between text-xs lg:hidden">
        <span className="font-medium text-slate-700">{doneCount === steps.length ? "Siap dicetak" : `Langkah ${next + 1} dari ${steps.length}: ${steps[next]!.label}`}</span>
        <span className="text-muted-foreground tabular-nums">{doneCount}/{steps.length} selesai</span>
      </div>
      <div aria-hidden className="mb-2 h-1 overflow-hidden rounded-full bg-slate-100 lg:hidden">
        <div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      {/* `relative`: the sr-only state text is absolutely positioned and must stay inside this scroller (no page overflow). */}
      <ol className="relative flex gap-1.5 overflow-x-auto scroll-fade-x lg:gap-2">
        {steps.map((s, i) => {
          const current = i === next
          return (
            <li key={s.target} className="flex shrink-0 items-center gap-1.5 lg:flex-1 lg:gap-2">
              <button
                type="button"
                onClick={() => go(s.target)}
                aria-current={current ? "step" : undefined}
                className={`flex h-11 items-center gap-2 rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-9 lg:w-full lg:justify-center ${s.done ? "bg-safe-bg text-safe" : current ? "bg-primary text-white" : "bg-slate-100 text-slate-600 hover:bg-brand-tint hover:text-primary"}`}
              >
                <span aria-hidden className={`grid size-5 place-items-center rounded-full text-xs font-semibold ${s.done ? "bg-safe text-white" : current ? "bg-white text-primary" : "bg-white text-slate-500"}`}>{s.done ? <CheckIcon className="size-3" strokeWidth={3} /> : i + 1}</span>
                {s.label}
                <span className="sr-only">{s.done ? " (selesai)" : current ? " (langkah berikutnya)" : ""}</span>
              </button>
              {i < steps.length - 1 ? <span aria-hidden className={`hidden h-px w-4 shrink-0 lg:block ${s.done ? "bg-safe" : "bg-slate-200"}`} /> : null}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
