// Where a sign-in or a TOTP step-up (DEC-246 Sol R1 #3) goes back to, one rule for both consoles: only a same-origin
// in-app path survives, and never a page of the sign-in itself. To `/masuk` and `/totp` it travels in the history entry
// (`state.kembali`), not in the URL: the Worker's invocation logs keep URLs, and a path can carry search words. Control characters and
// whitespace are refused before parsing, because browsers strip tab/CR/LF when they resolve a URL (`/\t/evil.example`
// would become `//evil.example`); the parsed result must stay on this origin.
const unsafe = (raw: string) => [...raw].some((ch) => ch.charCodeAt(0) <= 0x20 || ch.charCodeAt(0) === 0x7f || ch === "\\" || /\s/.test(ch))
/** Going back here would loop, start a registration, a password reset or an invitation, or call the API (sign-out included). */
const CLOSED = /^\/(?:daftar|(?:masuk|totp|keluar|logout|lupa-sandi|atur-sandi|undangan|api)(?:\/|$))/i

/** The words of every `401 UNAUTHENTICATED` (worker `api/app.ts`, `api/owner.ts`; `test/auth/hardening.test.ts` compares them). */
export const SESSION_ENDED = "Sesi Anda berakhir. Silakan masuk lagi."

export function safeReturnPath(raw: unknown, origin: string): string | undefined {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return undefined
  if (!raw.startsWith("/") || raw.startsWith("//") || unsafe(raw)) return undefined
  let url: URL
  try {
    url = new URL(raw, origin)
  } catch {
    return undefined
  }
  if (url.origin !== new URL(origin).origin) return undefined
  // An encoded slash hides a path segment from the parser (`/x/..%2fmasuk`); no page of ours has one.
  if (/%2f/i.test(url.pathname)) return undefined
  // The parsed path, decoded: `/x/..//evil.example` resolves to `//evil.example`, and the router matches `/%6Dasuk` as `/masuk`.
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return undefined
  }
  if (path.includes("//") || unsafe(path) || CLOSED.test(path)) return undefined
  return `${url.pathname}${url.search}${url.hash}`
}
