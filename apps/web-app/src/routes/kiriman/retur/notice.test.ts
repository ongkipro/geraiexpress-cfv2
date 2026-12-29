import { wibDay } from "@gx/domain/period"
import { describe, expect, it } from "vitest"
import { isPastStorage, pickupMessage, when } from "./notice"

const DEADLINE = Date.UTC(2027, 0, 3, 3) // 3 Jan 2027 10.00 WIB
const r = { slug: "aaaaaa2", awb_number: "JX0000000001", courier_code: "JT", condition: "penyok_rusak", storage_deadline_at: DEADLINE }

describe("the storage date of a return at the gerai", () => {
  it("is over at midnight WIB, not at the hour the parcel arrived", () => {
    const on = (iso: string) => isPastStorage(DEADLINE, wibDay(Date.parse(iso)))
    expect([on("2027-01-03T02:00:00Z"), on("2027-01-03T16:59:00Z"), on("2027-01-03T17:00:00Z")]).toEqual([false, false, true])
  })

  it("the message names the last day, and no day once it has passed", () => {
    expect(pickupMessage(r, "Ibu Siti", "4821", "2027-01-03")).toBe("Halo Ibu Siti, paket retur J&T Express resi JX0000000001 (INV AAAAAA2) sudah tiba di gerai dalam kondisi penyok / rusak. Ambil paling lambat 3 Jan 2027 dengan menyebutkan Kode Ambil: 4821. Jangan bagikan kode ini ke orang lain.")
    const late = pickupMessage(r, "Ibu Siti", "4821", "2027-01-04")
    expect(late).toContain("Segera ambil dengan menyebutkan Kode Ambil: 4821.")
    expect(late).not.toMatch(/paling lambat|2027/)
  })
})

it("a time ends in WIB once", () => expect(when(DEADLINE)).toMatch(/^3 Jan,? 10\.00 WIB$/))
