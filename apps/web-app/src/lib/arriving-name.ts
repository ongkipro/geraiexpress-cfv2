// The gerai name typed on the sign at geraiexpress.com arrives as `/daftar?nama=…` (DEC-328). It is taken out of the
// address before the router starts, so it stays in no history entry and a reload cannot bring it back over an edit,
// and it lives in memory until the registration page has read it once (DEC-329).

let arriving = ""

/**
 * A name as it may be shown in the form: characters nobody can see or delete in an input (control, zero-width and
 * bidi marks, variation selectors, fillers) are dropped, a letter and its separate accent become the one letter the
 * rule knows, whitespace becomes single spaces, at most 80 characters. Visible characters the server refuses stay, so
 * the form can say which ones are allowed instead of changing what the visitor typed.
 */
export function cleanName(raw: string): string {
  return (
    raw
      // Whitespace first, so a line break stays a word break; then what nobody can see; only then are a letter and
      // its accent put together, or an unseen character between the two would keep them apart. A byte-order mark is
      // whitespace to JavaScript and shows nothing, so it goes before the rest is read as a space.
      .replace(/\ufeff/g, "")
      .replace(/\s+/g, " ")
      .replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Cs}]/gu, "")
      .normalize("NFC")
      .replace(/ {2,}/g, " ")
      .trim()
      .slice(0, 80)
      // The limit counts UTF-16 units as the server does, so the cut can leave half of a character: that half goes too.
      .replace(/\p{Cs}/gu, "")
      .trim()
  )
}

/** The address without `nama`, and the name it carried; null for every address but `/daftar?nama=…`. */
export function parseArrivingName(pathname: string, search: string, hash: string): { name: string; url: string } | null {
  if (!/^\/daftar\/?$/.test(pathname)) return null
  const q = new URLSearchParams(search)
  if (!q.has("nama")) return null
  const name = cleanName(q.get("nama") ?? "")
  q.delete("nama")
  const rest = q.toString()
  return { name, url: pathname + (rest ? `?${rest}` : "") + hash }
}

/** Remembers the name of the current address and cleans the address. */
export function takeArrivingName(): void {
  const link = parseArrivingName(window.location.pathname, window.location.search, window.location.hash)
  if (!link) return
  arriving = link.name
  window.history.replaceState(null, "", link.url)
}

/**
 * Whether the arriving name may replace the name of the registration in this tab. It was typed last, so it does while
 * the registration is still on step 1 with a suggested address. It never moves one that went further: a draft on step
 * 2, an address typed by hand, or a signed-in applicant (who is finishing or correcting a stored application) keeps
 * everything, whatever link opened the page.
 */
export function takesArrivingName(draft: { step?: 1 | 2; slugEdited?: boolean }, signedIn: boolean): boolean {
  return !signedIn && draft.step !== 2 && !draft.slugEdited
}

/** The name this page load arrived with ("" for none, and after the registration page has used it). */
export const arrivingName = (): string => arriving

/** Called once the registration page is on screen: a later visit to it in this tab starts from the draft alone. */
export function forgetArrivingName(): void {
  arriving = ""
}
