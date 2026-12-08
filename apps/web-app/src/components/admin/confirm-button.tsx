import { useEffect, useState, type ComponentProps, type ReactNode } from "react"
import { Button } from "../ui/button"

/**
 * Two presses in place for an action worth a second thought (DEC-260: no platform `confirm`, no second layer over a
 * sheet). The first press arms the button and shows `confirmLabel`; the second runs `onConfirm`. It disarms when
 * focus leaves or after six seconds.
 */
export function ConfirmButton({ confirmLabel, onConfirm, children, ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & { confirmLabel: ReactNode; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 6000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <Button
      type="button"
      {...props}
      variant={armed ? "destructive" : props.variant}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (!armed) return setArmed(true)
        setArmed(false)
        onConfirm()
      }}
    >
      {armed ? confirmLabel : children}
    </Button>
  )
}
