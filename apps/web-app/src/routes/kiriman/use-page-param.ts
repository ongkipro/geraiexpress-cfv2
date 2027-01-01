import { useNavigate, useSearch } from "@tanstack/react-router"

/**
 * The page of a list, kept in the URL so Back from a row, and a reload, show the same page. `replace`: a page is not a
 * step of its own. The history state stays, so a detail page opened from a list still goes back to it (`FROM_LIST`).
 */
export function usePageParam(key = "page"): [number, (next: number) => void] {
  const navigate = useNavigate()
  const raw = Number((useSearch({ strict: false }) as Record<string, unknown>)[key])
  const setPage = (next: number) =>
    void navigate({ to: ".", search: ((prev: Record<string, unknown>) => ({ ...prev, [key]: next > 1 ? next : undefined })) as never, state: true, replace: true, resetScroll: false })
  return [Number.isInteger(raw) && raw >= 1 ? raw : 1, setPage]
}
