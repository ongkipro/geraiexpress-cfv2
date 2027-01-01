// TOTP step-up (visual 07 §2): a stale TOTP sends the admin to `/totp` and back, which reloads the page. What was typed
// is kept in this tab for that one round trip, then taken once; nothing is ever submitted by itself. Callers never put
// a secret or a phone number in `values` (those forms pass no draft: the page only says nothing was saved).
const KEY = "gx:step-up:owner:v1"
const TTL_MS = 15 * 60_000
/** Draft key of a form that keeps no values. */
export const NOT_SAVED = "not-saved"

export type Values = Record<string, string>

export function saveDraft(key: string, values: Values = {}, now = Date.now()): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ key, values, at: now }))
  } catch {
    // storage unavailable: the admin types it again
  }
}

/** The draft saved for exactly this key, once; another form's draft stays, an expired or broken one is dropped. */
export function takeDraft(key: string, now = Date.now()): Values | null {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as { key?: unknown; values?: unknown; at?: unknown }
    const live = typeof d.at === "number" && now - d.at <= TTL_MS && typeof d.values === "object" && d.values !== null
    if (live && d.key !== key) return null
    window.sessionStorage.removeItem(KEY)
    return live ? (d.values as Values) : null
  } catch {
    return null
  }
}

/** Leaves for the TOTP page and comes back to `back`, keeping `draft` (default: only the "not saved" notice). */
export function stepUp(back: string, draft: { key: string; values?: Values } = { key: NOT_SAVED }): void {
  saveDraft(draft.key, draft.values)
  totpRedirect(back)
}

/**
 * For a read that needs a fresh TOTP: nothing was typed, so there is no draft and no "not saved" notice. `back` goes in
 * the history entry, never in the URL. The router is read when it is needed, because it imports this module.
 */
export const totpRedirect = (back: string): void =>
  void import("../router").then(({ router }) => router.navigate({ to: "/totp", search: { mode: "required" }, state: { kembali: back, stepUp: true } }))
