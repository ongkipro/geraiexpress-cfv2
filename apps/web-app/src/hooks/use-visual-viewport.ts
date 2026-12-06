import { useEffect, useState } from "react"

export type ViewportBox = {
  /** Visible area's offset from the top of the layout viewport (iOS pans it when the keyboard opens). */
  top: number
  /** Visible height (shrinks by the on-screen keyboard). */
  height: number
  /** How much shorter than the layout viewport the visible area is (the keyboard, whatever the pan). */
  keyboard: number
  /** Layout viewport below the visible area (what a layer reaching the layout bottom has under the keyboard). */
  below: number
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
      const layout = document.documentElement.clientHeight
      setBox({ top, height, keyboard: Math.max(0, layout - height), below: Math.max(0, layout - top - height), scale: vv.scale })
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

/**
 * DEC-260 §1.4 (TASK-725): `html[data-keyboard]` while an on-screen keyboard takes the bottom of the screen, read from
 * the visible area (not focus: a keyboard closed without a blur, or a date/select field, must not hide anything). Pinch
 * zoom is ignored. Without `visualViewport` the flag never sets and the page's bottom bar simply stays.
 */
export function useKeyboardFlag(active: boolean) {
  useEffect(() => {
    const vv = window.visualViewport
    const root = document.documentElement
    if (!active || !vv) return
    const sync = () => root.toggleAttribute("data-keyboard", vv.scale <= 1.01 && root.clientHeight - vv.height > 150)
    sync()
    vv.addEventListener("resize", sync)
    return () => {
      vv.removeEventListener("resize", sync)
      root.removeAttribute("data-keyboard")
    }
  }, [active])
}
