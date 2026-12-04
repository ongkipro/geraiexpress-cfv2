import { useEffect, useState } from "react"

export type ViewportBox = {
  /** Visible area's offset from the top of the layout viewport (iOS pans it when the keyboard opens). */
  top: number
  /** Visible height (shrinks by the on-screen keyboard). */
  height: number
  /** Layout viewport covered by the keyboard below the visible area. */
  keyboard: number
  /** Pinch zoom; callers ignore the box when zoomed. */
  scale: number
}

/**
 * The part of the page the operator can actually see. On iOS a `fixed` + `100dvh` sheet keeps the layout-viewport
 * size while the keyboard is open, so its footer and the page behind it slide under the keyboard; sizing the sheet
 * from this box keeps it exactly above the keyboard (TASK-720). Null while inactive or without `visualViewport`.
 */
export function useVisualViewport(active: boolean): ViewportBox | null {
  const [box, setBox] = useState<ViewportBox | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return
    const sync = () => {
      const top = Math.max(0, Math.round(vv.offsetTop))
      const height = Math.round(vv.height)
      const keyboard = Math.max(0, document.documentElement.clientHeight - top - height)
      setBox({ top, height, keyboard, scale: vv.scale })
    }
    sync()
    vv.addEventListener("resize", sync)
    vv.addEventListener("scroll", sync)
    return () => {
      vv.removeEventListener("resize", sync)
      vv.removeEventListener("scroll", sync)
    }
  }, [active])
  return active ? box : null
}
