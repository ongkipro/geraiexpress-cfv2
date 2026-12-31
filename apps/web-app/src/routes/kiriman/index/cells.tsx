import { PAYMENT_LABEL, PAYMENT_METHOD_LABEL as METHOD } from "@gx/domain/status"
import { InfoIcon } from "lucide-react"
import type { RefObject } from "react"
import { LinkButton } from "../../../components/admin/link-button"
import { StatusBadge } from "../../../components/admin/page"
import { Button } from "../../../components/ui/button"
import { Checkbox } from "../../../components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../../components/ui/dialog"
import { shipmentColour, statusLabel } from "../../../lib/status"
import { pickupTime } from "../../../lib/utils"
import { type Row, time, ARTI_STATUS } from "./types"

/** The list's status pill (also the side panel header): issued INVs show their delivery status, others their dispatch state. */
export function ListStatus({ dispatchState, status }: { dispatchState: string; status: string }) {
  return <StatusBadge tone={shipmentColour(dispatchState, status)} className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal md:whitespace-nowrap">{statusLabel(dispatchState === "issued" ? status : dispatchState)}</StatusBadge>
}

/** An unknown weight is not 0 kg. */
export const kg = (r: Pick<Row, "booking_weight_gram">) => (r.booking_weight_gram == null ? "—" : `${(r.booking_weight_gram / 1000).toLocaleString("id-ID")} kg`)
export const BookingParties = ({ r }: { r: Row }) => <>{r.sender_brand ?? r.sender ?? "—"} → {r.recipient ?? "—"}{r.recipient_area ? ` (${r.recipient_area.split(",")[0]})` : ""}</>
export const BookingStatus = ({ r }: { r: Row }) =>
  r.booking_claimed_at ? (
    <StatusBadge tone="muted" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">Sudah dibuka di loket</StatusBadge>
  ) : (
    <StatusBadge tone="warn" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">Berlaku sampai {time(r.booking_expires_at!)}</StatusBadge>
  )
/** Opens the pre-booking in Kiriman Satuan, as scanning its QR does. */
export const ProcessBooking = ({ r, size }: { r: Row; size?: "sm" }) => (
  <LinkButton variant="outline" size={size} className="w-fit" to="/kasir" search={{ qr: r.slug } as never} aria-label={`Proses di Loket INV ${r.slug.toUpperCase()}`}>Proses di Loket</LinkButton>
)

/** Flags a pre-booking as spam (owner & Kasir): deletes the code and blocks online booking for 90 days. */
export const SpamBooking = ({ r, size, onClick }: { r: Row; size?: "sm"; onClick: (r: Row) => void }) => (
  <Button type="button" variant="outline" size={size} className="w-fit text-danger hover:border-danger/40 hover:bg-danger-bg hover:text-danger" aria-label={`Tandai Spam INV ${r.slug.toUpperCase()}`} onClick={() => onClick(r)}>
    Tandai Spam
  </Button>
)

export const PickupFailedChip = ({ at }: { at: number | null | undefined }) => (at ? <StatusBadge tone="warn" className="h-auto max-w-full py-0.5 text-left leading-snug whitespace-normal">Penjemputan gagal · {pickupTime(at)}</StatusBadge> : null)

/** One row's print checkbox; Shift held on the press selects the range from the last toggled row (desktop). */
export function RowCheck({ r, checked, onChange, shiftRef }: { r: Row; checked: boolean; onChange: (slug: string, v: boolean) => void; shiftRef: RefObject<boolean> }) {
  return (
    <Checkbox
      className="z-10"
      aria-label={`Pilih INV ${r.slug.toUpperCase()} untuk cetak`}
      checked={checked}
      onPointerDown={(e) => { shiftRef.current = e.shiftKey }}
      onKeyDown={(e) => { shiftRef.current = e.shiftKey }}
      onCheckedChange={(v) => onChange(r.slug, v)}
    />
  )
}

/** `Arti status`: the `ⓘ` in the table's Status header, or a text link in the card header while the rows are a list, opens the explainer. */
export function ArtiStatus({ trigger }: { trigger: "icon" | "link" }) {
  return (
    <Dialog>
      {trigger === "icon" ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Arti status" className="text-muted-foreground" />}>
          <InfoIcon aria-hidden />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<button type="button" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline" />}>
          <InfoIcon aria-hidden className="size-4" /> Arti status
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Arti status</DialogTitle>
          <DialogDescription>Status yang bisa muncul di daftar kiriman ini.</DialogDescription>
        </DialogHeader>
        <dl className="-mx-1 flex max-h-[60vh] flex-col divide-y overflow-y-auto px-1 text-sm">
          {ARTI_STATUS.map(([key, text]) => (
            <div key={key} className="flex flex-col gap-0.5 py-2">
              <dt className="font-medium">{statusLabel(key)}</dt>
              <dd className="text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}

export function Payment({ r }: { r: Pick<Row, "counter_payment_status" | "counter_payment_method"> }) {
  if (r.counter_payment_status === "paid") {
    const m = r.counter_payment_method ? METHOD[r.counter_payment_method] ?? r.counter_payment_method : null
    return <StatusBadge tone="safe">{m ? `Lunas · ${m}` : "Lunas"}</StatusBadge>
  }
  if (r.counter_payment_status === "unpaid") return <StatusBadge tone="warn">{PAYMENT_LABEL.unpaid}</StatusBadge>
  return <StatusBadge tone="muted">{PAYMENT_LABEL[r.counter_payment_status] ?? PAYMENT_LABEL.not_required}</StatusBadge>
}
