// The single-use token of an emailed link: `/atur-sandi#<token>`, `/undangan#<token>`, or `/<page>/<token>` from an
// email sent before 2026-12-25. It is taken out of the address bar before the router starts, so it stays in no browser
// history, and lives in memory only: after a reload the link in the email has to be opened again.
import { useEffect, useState } from "react"

let current = { token: "", opened: 0 }

/** The page and token of such a link, or null for any other address. */
export function parseTokenLink(pathname: string, hash: string): { path: string; token: string } | null {
  const m = /^(\/(?:atur-sandi|undangan))(?:\/([^/]+))?\/?$/.exec(pathname)
  const token = m && (m[2] ?? hash.replace(/^#/, ""))
  return m && token ? { path: m[1]!, token } : null
}

/** Remembers the token of the current address and cleans the address. */
export function takeLinkToken(): void {
  const link = parseTokenLink(window.location.pathname, window.location.hash)
  if (!link) return
  current = { token: link.token, opened: current.opened + 1 }
  window.history.replaceState(null, "", link.path)
}

/** The token of the link that opened this page ("" after a reload). `opened` counts the links opened in this tab, the
 *  same one again too: use it as the page's `key`, so each starts afresh. */
export function useLinkToken(): { token: string; opened: number } {
  const [link, setLink] = useState(current)
  useEffect(() => {
    const onHash = () => {
      takeLinkToken()
      setLink(current)
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])
  return link
}
