import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { Button } from "../ui/button"

/**
 * Two presses in place for an action worth a second thought (DEC-260: no platform `confirm`, no second layer over a
 * sheet). The first press arms the button and shows `confirmLabel`; the second runs `onConfirm`. It disarms when
 * focus leaves or after six seconds. A press within half a second of arming is ignored, so a double-click (or a
 * double tap) cannot run the action unread.
 */
export function ConfirmButton({ confirmLabel, onConfirm, children, ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & { confirmLabel: ReactNode; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  const armedAt = useRef(0)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 6000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <>
      <Button
        type="button"
        {...props}
        variant={armed ? "destructive" : props.variant}
        onBlur={() => setArmed(false)}
        // Holding Enter or Space repeats the key: a repeat never presses the button (Tab and arrows still move on).
        onKeyDown={(e) => {
          if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault()
        }}
        onClick={(e) => {
          if (!armed) {
            armedAt.current = e.timeStamp
            return setArmed(true)
          }
          if (e.timeStamp - armedAt.current < 500) return
          setArmed(false)
          onConfirm()
        }}
      >
        {armed ? confirmLabel : children}
      </Button>
      {/* Mounted from the start, so screen readers announce the second press being asked for. */}
      <span role="status" className="sr-only">
        {armed ? "Tekan sekali lagi untuk memastikan." : ""}
      </span>
    </>
  )
}
