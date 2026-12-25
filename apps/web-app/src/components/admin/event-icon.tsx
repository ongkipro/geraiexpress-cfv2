import { BikeIcon, CircleDotIcon, CircleXIcon, ClockIcon, PackageCheckIcon, PackageIcon, ReceiptTextIcon, ShieldAlertIcon, StoreIcon, TriangleAlertIcon, TruckIcon, Undo2Icon, WarehouseIcon, type LucideIcon } from "lucide-react"
import { cn } from "cn"
import { statusColour, type StatusColour } from "../../lib/status"

// DEC-281: each history event leads with an SVG icon of what happened, in its status colour (visual 11 §7). The raw
// Mengantar category names the event (PICKUP FAILED is a failed pickup, not "ready for pickup"); the mapped status is
// the fallback. Open-ended: an unknown category gets a neutral dot, never an alarm.
type Kind = [LucideIcon, StatusColour]
const BY_CATEGORY: [RegExp, Kind][] = [
  [/PICKUP[ _]FAILED|RETURN FAILED/, [TriangleAlertIcon, "warn"]],
  [/RTS|RETURN|RETURNED/, [Undo2Icon, "violet"]],
  [/^DELIVERED$/, [PackageCheckIcon, "safe"]],
  [/PROBLEM|ISSUE|BREACH|IRREGULAR|DAMAGE|MISSING|UNDELIVER|FAILED/, [TriangleAlertIcon, "danger"]],
  [/CLAIM/, [ShieldAlertIcon, "warn"]],
  [/CANCEL/, [CircleXIcon, "muted"]],
  [/ON DELIVERY|DELIVERY COURIER|REDELIVERY/, [BikeIcon, "primary"]],
  [/PENDING PICKUP|ON HOLD|WAITING/, [ClockIcon, "warn"]],
  [/PICKED|HANDOVER/, [PackageIcon, "primary"]],
  [/WAREHOUSE|INBOUND|INCOMING/, [WarehouseIcon, "primary"]],
  [/TRANSIT|OUTGOING|GATEWAY|PROCESS/, [TruckIcon, "primary"]],
]
const BY_STATUS: Record<string, LucideIcon> = {
  delivered: PackageCheckIcon,
  received_at_gerai: StoreIcon,
  issued: ReceiptTextIcon,
  ready_for_pickup: ClockIcon,
  handed_to_courier: PackageIcon,
  in_transit: TruckIcon,
  undelivery_hold: TriangleAlertIcon,
  lost: TriangleAlertIcon,
  failed: TriangleAlertIcon,
  cancelled: CircleXIcon,
  cancelled_local: CircleXIcon,
  rts_in_transit: Undo2Icon,
  provider_returned: Undo2Icon,
  rts_at_gerai: Undo2Icon,
  rts_returned_to_sender: Undo2Icon,
}
export function eventKind(category: string | null | undefined, status: string | null | undefined): Kind {
  const c = (category ?? "").trim().toUpperCase()
  const hit = c ? BY_CATEGORY.find(([re]) => re.test(c)) : undefined
  if (hit) return hit[1]
  if (status && BY_STATUS[status]) return [BY_STATUS[status], statusColour(status)]
  return [CircleDotIcon, "muted"]
}

const SOLID: Record<StatusColour, string> = {
  safe: "bg-safe text-white", primary: "bg-primary text-white", warn: "bg-warn text-white",
  danger: "bg-danger text-white", violet: "bg-violet text-white", muted: "bg-slate-500 text-white",
}
const TINT: Record<StatusColour, string> = {
  safe: "bg-safe-bg text-safe", primary: "bg-brand-tint text-primary", warn: "bg-warn-bg text-warn",
  danger: "bg-danger-bg text-danger", violet: "bg-violet-bg text-violet", muted: "bg-slate-100 text-slate-500",
}

/** The 28 px icon disc of one timeline row; the latest event is solid, older ones tinted. */
export function EventIcon({ category, status, latest }: { category?: string | null; status?: string | null; latest?: boolean }) {
  const [Icon, tone] = eventKind(category, status)
  return (
    <span aria-hidden className={cn("relative z-10 grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-card", latest ? SOLID[tone] : TINT[tone])}>
      <Icon className="size-3.5" />
    </span>
  )
}

/** `<li>` classes of a timeline row: icon, then text; a thin line joins the discs (none after the last row). */
export const TIMELINE_ROW =
  "relative flex gap-3 pb-4 last:pb-0 before:absolute before:top-7 before:bottom-0 before:left-[13.5px] before:w-px before:bg-slate-200 last:before:hidden"
