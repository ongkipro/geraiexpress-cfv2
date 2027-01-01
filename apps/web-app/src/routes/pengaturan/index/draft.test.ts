import { describe, expect, it } from "vitest"
import { clearDraft, clearSentDraft, readDraft, stripNpwp, syncDraft } from "./draft"

describe("settings drafts", () => {
  it("keeps a changed form per gerai and form, and drops it once it matches the saved copy", () => {
    syncDraft("settings:a:profile", { name: "Lama" }, { name: "Baru" })
    expect(readDraft("settings:a:profile")).toEqual({ name: "Baru" })
    expect(readDraft("settings:b:profile")).toBeNull()
    expect(readDraft("settings:a:business")).toBeNull()
    syncDraft("settings:a:profile", { name: "Baru" }, { name: "Baru" })
    expect(readDraft("settings:a:profile")).toBeNull()
  })

  it("clears on save", () => {
    syncDraft("k", { a: 1 }, { a: 2 })
    clearDraft("k")
    expect(readDraft("k")).toBeNull()
  })

  it("keeps what was typed while the save ran", () => {
    syncDraft("s", { a: 1 }, { a: 3 })
    clearSentDraft("s", { a: 2 })
    expect(readDraft("s")).toEqual({ a: 3 })
    clearSentDraft("s", { a: 3 })
    expect(readDraft("s")).toBeNull()
  })

  it("never keeps a typed NPWP: other edits stay, an NPWP-only edit leaves no draft", () => {
    const saved = { legalName: "", npwp: "" }
    syncDraft("n", saved, stripNpwp({ legalName: "UD Jaya", npwp: "012345678901234" }))
    expect(readDraft("n")).toEqual({ legalName: "UD Jaya", npwp: "" })
    syncDraft("n", saved, stripNpwp({ legalName: "", npwp: "012345678901234" }))
    expect(readDraft("n")).toBeNull()
  })
})
