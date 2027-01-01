// Tells the server about what it cannot see itself (DEC-411): a screen that crashed, and an answer that was not ours. A
// refused or failed request is counted by the server. Sends the page pattern and the error text, never input; a visitor
// who is not signed in to a gerai is refused there.
import { isChunkLoadError } from "./chunk-recovery"

const MAX_PER_LOAD = 5
const sent = new Set<string>()
let page: () => string = () => "/"

function send(body: { kind: "halaman" | "jawaban"; at: string; error?: string }): void {
  const payload = JSON.stringify(body)
  if (sent.has(payload) || sent.size >= MAX_PER_LOAD) return
  sent.add(payload)
  void fetch("/api/app/monitoring/failure", { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: payload }).catch(() => undefined)
}

export const reportAnswer = (path: string) => send({ kind: "jawaban", at: path.split("?")[0]! })

/** Ours only: an `ApiError` was counted by the server, a replaced chunk reloads by itself, a browser extension is not our code. */
export function reportCrash(err: unknown): void {
  if (!(err instanceof Error) || "body" in err || err.name === "AbortError" || isChunkLoadError(err)) return
  if (/(chrome|moz|safari-web)-extension:/.test(err.stack ?? "") || /ResizeObserver loop|Failed to fetch|Load failed|NetworkError/.test(err.message)) return
  send({ kind: "halaman", at: page(), error: `${err.name}: ${err.message}`.slice(0, 300) })
}

export function installFailureReports(currentPage: () => string): void {
  page = currentPage
  if (typeof window === "undefined") return
  window.addEventListener("error", (e) => reportCrash(e.error))
  window.addEventListener("unhandledrejection", (e) => reportCrash(e.reason))
}
