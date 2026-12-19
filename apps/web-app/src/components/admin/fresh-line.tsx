import { RefreshCwIcon } from "lucide-react"
import { wibClock } from "../../lib/utils"
import { Button } from "../ui/button"

/** `Diperbarui HH.mm WIB · Perbarui` — the list's freshness and a manual re-read (research 04/05, visual 11 §5). */
export function FreshLine({ at, onRefresh }: { at: number | null; onRefresh: () => void }) {
  if (at === null) return null
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
      Diperbarui {wibClock(at)} WIB
      <Button type="button" variant="ghost" size="sm" className="-my-1 h-11 px-2 text-xs text-primary hover:text-primary md:h-7" onClick={onRefresh}>
        <RefreshCwIcon aria-hidden className="size-3.5" /> Perbarui
      </Button>
    </p>
  )
}
