import { useCallback, useEffect, useRef, useState } from "react"

/** The first match that is on screen: a page may keep a phone and a desktop copy of a row, one of them `display: none`. */
const firstShown = (root: ParentNode | null, selector: string) => [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].find((el) => el.getClientRects().length > 0)

/**
 * After a rejected save, bring the first error into view (TASK-721): on a phone the sheet is scrolled past the top
 * fields, so the error under them was out of sight. The first error message is centred (an area error sits under
 * Kelurahan while both area fields are marked). The first invalid field takes focus only when it is a plain input, so
 * focus never lands on a field further down that the scroll did not show; an area search never takes it (focusing it
 * would open the full-screen search).
 */
export function focusFirstInvalid(root: ParentNode | null) {
  const first = firstShown(root, "[aria-invalid=true]")
  ;(firstShown(root, "[data-slot=field-error]") ?? first)?.scrollIntoView({ block: "center" })
  if (first && first.getAttribute("role") !== "combobox") first.focus({ preventScroll: true })
}

/**
 * For forms that clear a field's error while it is edited: call the returned function next to `setFieldErrors` in the
 * submit. It runs once those errors are rendered, and never when an edit changes them.
 */
export function useFocusInvalid() {
  const ref = useRef<HTMLFormElement>(null)
  const [rejected, setRejected] = useState(0)
  useEffect(() => {
    if (rejected) focusFirstInvalid(ref.current)
  }, [rejected])
  const focusInvalid = useCallback(() => setRejected((n) => n + 1), [])
  return [ref, focusInvalid] as const
}
