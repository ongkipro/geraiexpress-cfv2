import { describe, expect, it } from "vitest"
import { auditLines, type AuditDetail } from "./audit-detail"

const d = (o: Partial<AuditDetail>): AuditDetail => ({ changes: [], more: 0, fields: [], facts: [], ...o })

describe("Rincian log audit", () => {
  it("old and new value, with the service name", () => {
    expect(auditLines(d({ changes: [{ key: "assignedBps", name: "JNE Reguler", from: 2500, to: 2200, unit: "bps" }] }))).toEqual(["JNE Reguler: 25% menjadi 22%"])
  })
  it("nothing set before is not 0%; a row with only the new value says so", () => {
    expect(auditLines(d({ changes: [{ key: "assignedBps", name: "JNE Reguler", from: null, to: 2200, unit: "bps" }, { key: "maxBps", name: "JNE", to: 3000, unit: "bps" }] }))).toEqual(["JNE Reguler: belum ada menjadi 22%", "JNE, batas atas: menjadi 30%"])
  })
  it("a long bulk change, field names and facts", () => {
    expect(auditLines(d({ more: 4, fields: ["relay_url"], facts: [{ key: "outcome", value: "sent" }, { key: "quota", value: null }] }))).toEqual(["dan 4 lainnya", "Isian yang diubah: relay_url", "Hasil: terkirim", "Kuota harian: tanpa batas"])
  })
})
