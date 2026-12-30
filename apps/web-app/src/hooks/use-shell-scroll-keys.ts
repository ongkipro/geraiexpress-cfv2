import { useEffect, type RefObject } from "react"

/**
 * The page scrolls inside the shell (DEC-368), so the browser no longer moves it for a key pressed while nothing has
 * focus. This gives those keys back; with focus anywhere else the browser's own handling stands.
 */
export function useShellScrollKeys(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current
      if (!el || e.target !== document.body || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || getComputedStyle(el).overflowY !== "auto") return
      const page = el.clientHeight * 0.875
      const by = { PageDown: page, PageUp: -page, " ": e.shiftKey ? -page : page, ArrowDown: 40, ArrowUp: -40, Home: -el.scrollHeight, End: el.scrollHeight }[e.key]
      if (by === undefined) return
      e.preventDefault()
      el.scrollBy({ top: by })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [ref])
}
