// FACTS-11: control migration 0030 adds nullable `advisory_max_weight_gram` to `courier_service_catalog`, populated
// strictly with limits quoted from Mengantar help articles 5387484 and 5502313 (read 2026-12-25) while leaving hard
// API limits (`max_weight_gram`) unchanged.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import m0007 from "../../../../packages/db/migrations/control/0007_courier_catalog.sql"
import m0018 from "../../../../packages/db/migrations/control/0018_courier_v2_limits.sql"
import m0021 from "../../../../packages/db/migrations/control/0021_courier_rounding_live.sql"
import m0030 from "../../../../packages/db/migrations/control/0030_advisory_weight_limits.sql"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { vaultFor } from "../../src/do/gerai-vault/stub"

const EXPECTED_ADVISORY: Record<string, number | null> = {
  // Article 5387484 (read 2026-12-25): regular maximums.
  JNE: 50_000,
  SiCepat: 50_000,
  Sap: 50_000,
  iDexpress: 50_000,
  JT: 50_000,
  pos: 50_000,
  spx: 50_000,
  lion: 100_000,
  anteraja: 30_000,
  // Article 5502313 (read 2026-12-25): cargo maximums.
  JNECargo: 30_000,
  SiCepatCargo: 50_000,
  iDexpressCargo: 70_000,
  // No published maximum in articles 5387484 or 5502313 -> must stay NULL.
  SapCargo: null,
  JTEco: null,
  SAPLite: null,
  ninja: null,
}

const EXPECTED_HARD_MAX: Record<string, number | null> = {
  JNE: null,
  JNECargo: null,
  SiCepat: null,
  SiCepatCargo: null,
  Sap: null,
  SapCargo: null,
  SAPLite: 500,
  iDexpress: null,
  iDexpressCargo: null,
  JT: 50_000,
  JTEco: 50_000,
  lion: null,
  anteraja: 50_000,
  pos: 50_000,
  spx: 50_000,
  ninja: null,
}

describe("control 0030 advisory weight limits (FACTS-11)", () => {
  it("D1 courier_service_catalog has nullable advisory_max_weight_gram with exact published values and unchanged hard limits", async () => {
    const cols = (await env.DB.prepare("PRAGMA table_info(courier_service_catalog)").all<{ name: string; notnull: number; dflt_value: string | null }>()).results
    const col = cols.find((c) => c.name === "advisory_max_weight_gram")
    expect(col).toEqual(expect.objectContaining({ name: "advisory_max_weight_gram", notnull: 0, dflt_value: null }))

    const rows = (
      await env.DB.prepare("SELECT service_code, max_weight_gram, advisory_max_weight_gram FROM courier_service_catalog").all<{
        service_code: string
        max_weight_gram: number | null
        advisory_max_weight_gram: number | null
      }>()
    ).results

    const advisoryByCode = Object.fromEntries(rows.map((r) => [r.service_code, r.advisory_max_weight_gram]))
    const hardByCode = Object.fromEntries(rows.map((r) => [r.service_code, r.max_weight_gram]))
    expect(advisoryByCode).toEqual(EXPECTED_ADVISORY)
    expect(hardByCode).toEqual(EXPECTED_HARD_MAX)
  })

  it("upgrades a pre-0030 catalog cleanly and rejects zero or negative advisory limits via CHECK", async () => {
    const res = await runInDurableObject(vaultFor(env, "mig-0030-advisory"), (_i: GeraiVaultDO, s) => {
      s.storage.sql.exec(m0007)
      s.storage.sql.exec(m0018)
      s.storage.sql.exec(m0021)
      const beforeCols = s.storage.sql.exec<{ name: string }>("PRAGMA table_info(courier_service_catalog)").toArray().map((c) => c.name)
      s.storage.transactionSync(() => s.storage.sql.exec(m0030))
      const rows = s.storage.sql
        .exec<{ service_code: string; max_weight_gram: number | null; advisory_max_weight_gram: number | null }>(
          "SELECT service_code, max_weight_gram, advisory_max_weight_gram FROM courier_service_catalog",
        )
        .toArray()
      let zeroRejected = false
      try {
        s.storage.sql.exec("UPDATE courier_service_catalog SET advisory_max_weight_gram = 0 WHERE service_code = 'JNE'")
      } catch {
        zeroRejected = true
      }
      let negRejected = false
      try {
        s.storage.sql.exec("UPDATE courier_service_catalog SET advisory_max_weight_gram = -1 WHERE service_code = 'JNE'")
      } catch {
        negRejected = true
      }
      return {
        beforeHasCol: beforeCols.includes("advisory_max_weight_gram"),
        advisoryByCode: Object.fromEntries(rows.map((r) => [r.service_code, r.advisory_max_weight_gram])),
        hardByCode: Object.fromEntries(rows.map((r) => [r.service_code, r.max_weight_gram])),
        zeroRejected,
        negRejected,
      }
    })
    expect(res.beforeHasCol).toBe(false)
    expect(res.advisoryByCode).toEqual(EXPECTED_ADVISORY)
    expect(res.hardByCode).toEqual(EXPECTED_HARD_MAX)
    expect(res.zeroRejected).toBe(true)
    expect(res.negRejected).toBe(true)
  })
})
