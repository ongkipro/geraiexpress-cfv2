import { useEffect } from "react"

// Unsaved edits of a settings form (visual 08 §2.4 rule 3): kept in memory, apart from the server cache, so opening
// another page and coming back shows them again with the save bar. Keyed by gerai and form; a reload clears them.
const drafts = new Map<string, unknown>()

export const readDraft = <T>(key: string): T | null => (drafts.get(key) as T | undefined) ?? null
export const clearDraft = (key: string): void => void drafts.delete(key)

/** Keeps `form` while it differs from `saved`; a form that is back to its saved state has no draft. */
export function syncDraft<T>(key: string, saved: T | null, form: T | null): void {
  if (form !== null && JSON.stringify(form) !== JSON.stringify(saved)) drafts.set(key, form)
  else drafts.delete(key)
}

/** `a` and `b` hold the same values. */
export const sameForm = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** After a save: the sent edits are stored, newer ones (typed while it ran, or on a later visit) stay a draft. */
export const clearSentDraft = (key: string, sent: unknown): void => {
  if (sameForm(readDraft(key), sent)) clearDraft(key)
}

/** `strip` blanks values that must not outlive the page (NPWP); it is a stable module-level function. */
export function useDraft<T>(key: string, saved: T | null, form: T | null, strip?: (f: T) => T) {
  useEffect(() => {
    syncDraft(key, saved, form && strip ? strip(form) : form)
  }, [key, saved, form, strip])
}

/** Data Usaha: a typed NPWP is never kept (DEC-218: it is only ever stored encrypted). */
export const stripNpwp = <T extends { npwp: string }>(f: T): T => ({ ...f, npwp: "" })
