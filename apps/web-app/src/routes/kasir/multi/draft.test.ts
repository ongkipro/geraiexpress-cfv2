import { beforeEach, expect, it, vi } from "vitest"
import { bulkKey, readBulkDraft, writeBulkDraft, type BulkDraft } from "./draft"

const row = { id: "r1", name: "", phone: "", street: "", area: null, weightGram: "1000", codIdr: "", declaredIdr: "", content: "" }
const draft = (over: Partial<BulkDraft> = {}): BulkDraft => ({ sender: null, preset: "standar_gerai", service: "JT", tab: "regular", mode: "none", rows: [row], ...over })
const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
})

it("keeps typed rows per gerai and member, and nothing of an untouched page", () => {
  const key = bulkKey("t1", "u1")
  writeBulkDraft(key, draft())
  expect(readBulkDraft(key)).toBeNull()
  writeBulkDraft(key, draft({ rows: [{ ...row, name: "Budi Contoh" }] }))
  expect(readBulkDraft(key)?.rows[0]?.name).toBe("Budi Contoh")
  expect(readBulkDraft(bulkKey("t1", "u2"))).toBeNull()
  writeBulkDraft(key, null)
  expect(readBulkDraft(key)).toBeNull()
})
it("ignores what it cannot read", () => {
  store.set("massal-draft:t1:u1", "{oops")
  expect(readBulkDraft(bulkKey("t1", "u1"))).toBeNull()
})
