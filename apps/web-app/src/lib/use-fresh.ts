import { useCallback, useEffect, useState } from "react"

/** DEC-276 freshness (visual 11 §5): when the list last loaded; call `mark()` when a load succeeds. */
export function useLoadedAt() {
  const [loadedAt, setLoadedAt] = useState<number | null>(null)
  const mark = useCallback(() => setLoadedAt(Date.now()), [])
  return { loadedAt, mark }
}

/** Re-read the list when the operator comes back to the tab after `maxAgeMs` (no polling). */
export function useTabReturnReload(load: () => void, loadedAt: number | null, maxAgeMs = 5 * 60_000) {
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && loadedAt !== null && Date.now() - loadedAt > maxAgeMs) load()
    }
    document.addEventListener("visibilitychange", onShow)
    return () => document.removeEventListener("visibilitychange", onShow)
  }, [load, loadedAt, maxAgeMs])
}
