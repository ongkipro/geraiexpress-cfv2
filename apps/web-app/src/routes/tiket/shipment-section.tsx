import { lazy, Suspense, useState } from "react"
import { Link } from "@tanstack/react-router"
import { PlusIcon, TicketIcon } from "lucide-react"
import { SectionCard, StatusBadge } from "../../components/admin/page"
import { Button } from "../../components/ui/button"
import { claimLabel, isClaim, listTime, statusLabel, statusTone, subjectOf, type CanCreate, type Category, type TicketType } from "./model"
import { errorMessage, useNow, useShipmentTickets } from "./queries"
import type { TicketShipment } from "./create-sheet"

// The create sheet is its own chunk: Detail Kiriman and Kendala & Klaim load it only when `Buat Tiket` is pressed.
const LazyCreateSheet = lazy(() => import("./create-sheet").then((m) => ({ default: m.CreateTicketSheet })))

/** Mounts the create sheet on first open (no chunk download before that). */
export function CreateTicketLauncher({ shipment, canCreate, suggested, open, onOpenChange }: { shipment: TicketShipment; canCreate?: CanCreate | null; suggested?: { type: TicketType; category?: Category }; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  if (!mounted) return null
  return (
    <Suspense fallback={null}>
      <LazyCreateSheet open={open} onOpenChange={onOpenChange} shipment={shipment} canCreate={canCreate} suggested={suggested} />
    </Suspense>
  )
}

/** Detail Kiriman › Tiket (visual 06 §5.4 entry point): this INV's tickets from the mirror, and `Buat Tiket`. */
export function ShipmentTicketsCard({ slug, courier, trackingId }: { slug: string; courier: string | null; trackingId: string | null }) {
  const q = useShipmentTickets(slug)
  const now = useNow(60_000)
  const [open, setOpen] = useState(false)
  const can = q.data?.canCreate
  const anyAllowed = Boolean(trackingId) && (!can || Object.values(can).some((v) => v === true))
  return (
    <SectionCard
      id="tiket-kiriman"
      icon={TicketIcon} title="Tiket"
      description="Pertanyaan dan klaim ke Mengantar untuk kiriman ini"
      action={
        <Button variant="outline" size="sm" disabled={!anyAllowed || q.isPending} onClick={() => setOpen(true)}>
          <PlusIcon aria-hidden /> Buat Tiket
        </Button>
      }
    >
      {q.isPending ? (
        <p className="text-sm text-muted-foreground">Memuat tiket…</p>
      ) : q.isError ? (
        <p className="text-sm text-muted-foreground">{errorMessage(q.error, "Tiket kiriman ini belum dapat dimuat.")}</p>
      ) : q.data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{trackingId ? "Belum ada tiket untuk kiriman ini. Buat tiket bila paket bermasalah." : "Tiket bisa dibuat setelah resi terbit."}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-100">
          {q.data.items.map((t) => (
            <li key={t.ticketId}>
              <Link to="/tiket/$ticketId" params={{ ticketId: t.ticketId }} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm hover:text-primary">
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium tabular-nums">{t.ticketId} · {subjectOf(t)}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {listTime(t.lastReplyAt ?? t.updatedAt ?? t.createdAt, now)}
                    {isClaim(t.type) && t.claimResult ? ` · ${claimLabel(t.claimResult)}` : ""}
                  </span>
                </span>
                <StatusBadge tone={statusTone(t.status)}>{statusLabel(t.status)}</StatusBadge>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <CreateTicketLauncher open={open} onOpenChange={setOpen} shipment={{ slug, courier, trackingId }} canCreate={can ?? null} />
    </SectionCard>
  )
}
