import type { MouseEvent } from "react"
import { useLocation, useRouter } from "@tanstack/react-router"

/** Router history state a list puts on its links to a detail page (`state={FROM_LIST}`). */
export const FROM_LIST = { fromList: true } as Record<string, unknown> as never

/**
 * Click handler for a detail page's back link: opened from the list it goes Back (same filters, page and scroll); any
 * other visit, and a click that opens a new tab, follows the plain link.
 */
export function useBackToList() {
  const router = useRouter()
  const fromList = useLocation({ select: (l) => (l.state as { fromList?: boolean }).fromList === true })
  return (e: MouseEvent) => {
    if (!fromList || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    router.history.back()
  }
}
