import { useSyncExternalStore } from "react"
import { wibDay } from "@gx/domain/period"

const never = () => () => {}
const today = () => wibDay(Date.now())

/** Today's WIB day, read again on every render: a page left open past midnight moves to the new day the next time it
 *  renders. Nothing re-renders at midnight itself, so figures already on screen keep the date they were read under. */
export const useWibDay = () => useSyncExternalStore(never, today, today)
