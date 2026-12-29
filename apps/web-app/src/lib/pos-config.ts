// POS defaults shared by the quote form, the pickup chip and Paket Massal (DEC-225, DEC-251): one `/pos-config`
// request per page load, shared by every consumer on the screen.
import { useEffect, useState } from "react"
import { api } from "./api"

export interface PosOutlet { name: string; streetAddress: string | null; areaLabel: string | null }
export interface PosConfig { packingItems: Array<{ name: string; priceIdr: number }>; serviceFeeIdr: number | null; showCommission: boolean; outlet: PosOutlet | null }

let inflight: Promise<PosConfig> | null = null

/**
 * Fetch once while the request is in flight; a later mount (a new screen) asks again so settings edits show up.
 * Rejects when the read fails: an unknown counter fee is never the same as "no fee".
 */
export function loadPosConfig(): Promise<PosConfig> {
  inflight ??= api<PosConfig>("/pos-config")
    .finally(() => setTimeout(() => (inflight = null), 0))
  return inflight
}

/** `pos` is `null` while loading and after a failed read (`failed`); `retry` reads again. */
export function usePosConfig(): { pos: PosConfig | null; failed: boolean; retry: () => void } {
  const [state, setState] = useState<{ pos: PosConfig | null; failed: boolean }>({ pos: null, failed: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    loadPosConfig().then(
      (pos) => alive && setState({ pos, failed: false }),
      () => alive && setState({ pos: null, failed: true }),
    )
    return () => {
      alive = false
    }
  }, [attempt])
  return {
    ...state,
    retry: () => {
      setState({ pos: null, failed: false })
      setAttempt((n) => n + 1)
    },
  }
}
