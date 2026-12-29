import { mapMengantarCategory } from "@gx/domain/status"
import { AlertTriangleIcon, CheckCircle2Icon, CheckIcon, ClockIcon, ExternalLinkIcon, PackageIcon, RotateCcwIcon, TruckIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "../../../components/ui/button"
import { api, ApiError } from "../../../lib/api"
import { eventLabel } from "../../../lib/status"
import { bookedPickupText } from "../../../lib/utils"
import { Fact } from "./summary"
import { type Detail, type ShipmentEvent, fmtWib } from "./types"

export function ShipmentProgress({ dispatchState, status, events = [], createdAt, courier, returnElsewhere, pickup }: { returnElsewhere?: boolean; pickup?: Detail["pickup"]; dispatchState: string; status: string; events?: ShipmentEvent[]; createdAt?: number | null; courier?: string | null }) {
  const isCancelled = dispatchState === "cancelled" || status === "cancelled"
  const isRts = status.startsWith("rts_") || status === "provider_returned"
  const isHold = status === "undelivery_hold" || status === "lost"
  const booked = bookedPickupText(pickup)
  const steps = [
    { key: "created", label: "Dibuat & Resi", icon: PackageIcon, note: "INV dibuat di gerai dan resi diterbitkan lewat Mengantar." },
    { key: "pickup", label: "Pickup Kurir", icon: TruckIcon, note: booked ? `${booked.text}.` : `Paket menunggu dijemput atau diserahkan ke kurir${courier ? ` ${courier}` : ""}.`, doneNote: `Paket sudah diterima kurir${courier ? ` ${courier}` : ""}.` },
    { key: "transit", label: "Dalam Perjalanan", icon: ClockIcon, note: "Paket bergerak di jaringan kurir menuju alamat penerima.", doneNote: "Paket sudah melewati jaringan kurir." },
    {
      key: "final",
      label: isRts ? "Retur" : isHold ? "Kendala Antar" : "Terkirim",
      icon: isRts ? RotateCcwIcon : isHold ? AlertTriangleIcon : CheckCircle2Icon,
      note: isRts ? returnElsewhere ? "Retur paket ini dikirim ke alamat retur terpisah, bukan ke gerai." : "Paket dikembalikan; terima di Meja Retur lalu serahkan ke pengirim." : isHold ? "Kurir belum berhasil mengantar; pantau di Kendala & Klaim." : "Paket diterima di alamat penerima.",
    },
  ]
  // When each step was reached: the earliest history event of that step's statuses (events arrive newest first).
  const STEP_STATUS: string[][] = [[], ["ready_for_pickup", "handed_to_courier"], ["in_transit"], ["delivered", "undelivery_hold", "lost", "rts_in_transit", "provider_returned", "rts_at_gerai", "rts_returned_to_sender"]]
  const at = STEP_STATUS.map((keys, i) => {
    if (i === 0) return createdAt ?? null
    const hit = events.filter((e) => e.mapped_status && keys.includes(e.mapped_status)).at(-1)
    return hit ? Number(hit.event_at) : null
  })
  // The current step (0-based; 4 = all done). An issued resi finishes "Dibuat & Resi", so waiting for the courier is
  // the Pickup step; once the courier has the parcel it is on its way.
  const cur = dispatchState !== "issued" ? 0 : status === "delivered" ? 4 : isRts || isHold ? 3 : status === "handed_to_courier" || status === "in_transit" ? 2 : 1
  if (isCancelled) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-muted-foreground">
        Kiriman ini telah <strong className="text-slate-900">dibatalkan</strong> dan tidak diproses oleh ekspedisi.
      </div>
    )
  }
  const view = steps.map((st, idx) => {
    const danger = idx === 3 && (isRts || isHold)
    const active = idx === cur && !danger
    const done = idx < cur
    const tone: "danger" | "safe" | "primary" | "idle" = danger ? "danger" : done ? "safe" : active ? "primary" : "idle"
    const state = danger ? (isRts ? "Retur" : "Perlu ditangani") : done ? "Selesai" : active ? "Sedang berlangsung" : "Belum"
    const when = at[idx] && tone !== "idle" ? `${fmtWib(at[idx]!)} WIB` : null
    return { ...st, note: done && "doneNote" in st && st.doneNote ? st.doneNote : st.note, active, done, danger, tone, state, when }
  })
  const DISC = { danger: "bg-danger text-white", safe: "bg-safe text-white", primary: "bg-primary text-white shadow-[0_0_0_4px] shadow-primary/15", idle: "bg-slate-100 text-slate-400" }
  const STATE = { danger: "text-danger", safe: "text-safe", primary: "text-primary", idle: "text-muted-foreground" }
  const current = view.find((v) => v.active || v.danger) ?? view.findLast((v) => v.done)
  const Disc = ({ v, size }: { v: (typeof view)[number]; size: string }) => {
    const Icon = v.done ? CheckIcon : v.icon
    return (
      <span aria-hidden className={`relative z-10 grid shrink-0 place-items-center rounded-full ring-4 ring-card transition-colors ${size} ${DISC[v.tone]}`}>
        <Icon className="size-4" />
      </span>
    )
  }
  const label = (v: (typeof view)[number]) => `${v.label}: ${v.state}${v.when ? `, ${v.when}` : ""}`
  return (
    <>
    {/* Owner 2026-12-20 (screenshot, circled): desktop and tablet read the steps top to bottom, each with what it
        means, its state and when it was reached (from Mengantar history); a line joins the discs, coloured up to the
        current step. Phones: one row of discs on a progress line, the current step's note under it. */}
    <ol aria-label="Tahapan proses pengiriman" className="hidden flex-col rounded-lg border border-slate-200/80 bg-slate-50/50 p-4 md:flex">
      {view.map((v, idx) => (
        <li
          key={v.key}
          aria-current={v.active ? "step" : undefined}
          aria-label={label(v)}
          className={`relative flex gap-3 pb-5 last:pb-0 before:absolute before:top-8 before:bottom-0 before:left-[15.5px] before:w-0.5 last:before:hidden ${idx < cur ? "before:bg-safe" : "before:bg-slate-200"}`}
        >
          <Disc v={v} size="size-8" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className={`text-sm font-semibold ${v.danger ? "text-danger" : v.tone === "idle" ? "text-muted-foreground" : "text-slate-950"}`}>{v.label}</span>
              <span className={`text-xs font-medium tabular-nums ${STATE[v.tone]}`}>{v.state}{v.when ? ` · ${v.when}` : ""}</span>
            </div>
            <p className={`text-xs ${v.tone === "idle" ? "text-muted-foreground/80" : "text-muted-foreground"}`}>{v.note}</p>
          </div>
        </li>
      ))}
    </ol>
    <div className="flex flex-col gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/50 px-3 py-3 md:hidden">
      <ol aria-label="Tahapan proses pengiriman" className="grid grid-cols-4">
        {view.map((v, idx) => (
          <li
            key={v.key}
            aria-current={v.active ? "step" : undefined}
            aria-label={label(v)}
            className={`relative flex flex-col items-center gap-1.5 text-center before:absolute before:top-4 before:right-1/2 before:-left-1/2 before:h-0.5 first:before:hidden ${idx <= cur ? "before:bg-safe" : "before:bg-slate-200"}`}
          >
            <Disc v={v} size="size-8" />
            <span className={`text-xs leading-tight font-medium ${v.danger ? "text-danger" : v.tone === "idle" ? "text-muted-foreground" : "text-slate-900"}`}>{v.label}</span>
          </li>
        ))}
      </ol>
      {current ? (
        <p className="border-t border-slate-200/80 pt-2.5 text-xs text-muted-foreground">
          <span className={`font-semibold ${STATE[current.tone]}`}>{current.label}</span>
          {current.when ? <span className="tabular-nums"> · {current.when}</span> : null} — {current.note}
        </p>
      ) : null}
    </div>
    </>
  )
}


/** Sandbox only (DEC-238): Mengantar `POST /order/simulation` moves this order without a real courier update. */
export function SimulateStatus({ slug, reload }: { slug: string; reload: () => void }) {
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const go = async (status: "ON DELIVERY" | "DELIVERED" | "RTS") => {
    setPending(true)
    setMsg(null)
    try {
      await api("/dev/simulate-status", { body: { slug, status } })
    } catch (err) {
      setMsg(err instanceof ApiError ? err.body.message : "Simulasi gagal.")
    } finally {
      setPending(false)
      reload()
    }
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
      <p className="text-base md:text-sm font-medium">Simulasi status (sandbox)</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => go("ON DELIVERY")}>Sedang diantar</Button>
        <Button variant="outline" disabled={pending} onClick={() => go("DELIVERED")}>Terkirim</Button>
        <Button variant="outline" disabled={pending} onClick={() => go("RTS")}>Retur</Button>
      </div>
      {msg ? <p role="alert" className="text-base md:text-sm text-danger">{msg}</p> : null}
    </div>
  )
}

type Proof = { kind: "photo" | "video"; url: string; status: string | null; date: number | null }
/**
 * The courier's proof links, read from Mengantar only when asked and kept nowhere (spec 05 §3). Each one names the event
 * it belongs to: Mengantar can also send the photo of a failed delivery, which proves no receipt.
 */
export function DeliveryProofs({ slug }: { slug: string }) {
  const [state, setState] = useState<"idle" | "loading" | { error: string } | Proof[]>("idle")
  const load = async () => {
    setState("loading")
    try {
      setState((await api<{ proofs: Proof[] }>(`/shipments/${slug}/proof`, { body: {} })).proofs)
    } catch (e) {
      setState({ error: e instanceof ApiError ? e.body.message : "Bukti belum bisa dimuat." })
    }
  }
  const proofs = Array.isArray(state) ? state : null
  const error = typeof state === "object" && "error" in state ? state.error : null
  return (
    <Fact
      caption="Bukti terima"
      action={proofs ? null : <Button type="button" variant="outline" size="sm" disabled={state === "loading"} onClick={load}>{error ? "Coba Lagi" : "Lihat Bukti Terima"}</Button>}
    >
      <div role="status">
        {state === "idle" ? "Dari ekspedisi" : state === "loading" ? "Memuat bukti…" : error ? <span className="text-danger">{error}</span> : null}
        {proofs && !proofs.length ? "Bukti belum tersedia dari ekspedisi." : null}
        {proofs?.length ? (
          <ul>
            {proofs.map((p, i) => {
              const n = proofs.slice(0, i + 1).filter((x) => x.kind === p.kind).length
              const about = [eventLabel(p.status, mapMengantarCategory(p.status)), p.date ? `${fmtWib(p.date)} WIB` : null].filter(Boolean).join(" · ")
              return (
                <li key={p.url} className="flex flex-wrap items-center gap-x-2">
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-primary underline-offset-4 hover:underline md:min-h-9">
                    {p.kind === "photo" ? "Foto" : "Video"} {n} <ExternalLinkIcon aria-hidden className="size-3.5" />
                  </a>
                  {about ? <span className="text-sm font-normal text-muted-foreground tabular-nums md:text-xs">{about}</span> : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </Fact>
  )
}
