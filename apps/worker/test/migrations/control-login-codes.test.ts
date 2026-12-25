// Control 0031: sign-in codes. The rebuilt `email_outbox` keeps every row, column and index and only widens the
// template check; `login_codes` accepts an address without an account.
import { env } from "cloudflare:workers"
import { runInDurableObject } from "cloudflare:test"
import { describe, expect, it } from "vitest"
import m0025 from "../../../../packages/db/migrations/control/0025_mengantar_key_change_code.sql"
import m0002 from "../../../../packages/db/migrations/control/0002_email_outbox.sql"
import m0031 from "../../../../packages/db/migrations/control/0031_login_codes.sql"
import type { GeraiVaultDO } from "../../src/do/gerai-vault"
import { vaultFor } from "../../src/do/gerai-vault/stub"

describe("control 0031 sign-in codes", () => {
  it("upgrades an outbox with mail in it: rows, columns and indexes stay, only `login_code` is new", async () => {
    const r = await runInDurableObject(vaultFor(env, "mig-0031-login-codes"), (_i: GeraiVaultDO, s) => {
      const sql = s.storage.sql
      const shape = () => ({
        cols: sql.exec("PRAGMA table_info(email_outbox)").toArray(),
        indexes: sql.exec<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'email_outbox' AND sql IS NOT NULL ORDER BY name").toArray(),
        rows: sql.exec("SELECT * FROM email_outbox ORDER BY id").toArray(),
      })
      const accepts = (template: string) => {
        try {
          sql.exec("INSERT INTO email_outbox (id, template_id, to_email_hash, expires_at, next_attempt_at, created_at) VALUES ('t-' || ?1, ?1, 'h', 1, 1, 1)", template)
          sql.exec("DELETE FROM email_outbox WHERE id = 't-' || ?", template)
          return true
        } catch {
          return false
        }
      }
      sql.exec(m0002)
      sql.exec(m0025)
      sql.exec(`INSERT INTO email_outbox VALUES
        ('a', 'mengantar_key_otp', 'h1', 'enc-to', 'enc-body', 10, 'sending', 2, 11, 12, 13, NULL, NULL, 'E_X'),
        ('b', 'password_reset', 'h2', NULL, NULL, 20, 'sent', 1, 21, NULL, 23, 24, 'msg-1', NULL)`)
      const before = { ...shape(), login: accepts("login_code") }
      s.storage.transactionSync(() => sql.exec(m0031))
      const after = shape()
      sql.exec("INSERT INTO login_codes (id, email_hash, code_hash, ip_hash, expires_at, created_at) VALUES ('c', 'h', 'x', 'i', 2, 1)")
      return { before, after, login: accepts("login_code"), key: accepts("mengantar_key_otp"), other: accepts("promo"), code: sql.exec("SELECT user_id, attempts, consumed_at, revoked_at FROM login_codes").one() }
    })
    expect(r.before.login).toBe(false)
    expect(r.before.rows).toHaveLength(2)
    expect(r.after).toEqual({ cols: r.before.cols, indexes: r.before.indexes, rows: r.before.rows })
    expect([r.login, r.key, r.other]).toEqual([true, true, false])
    expect(r.code).toEqual({ user_id: null, attempts: 0, consumed_at: null, revoked_at: null })
  })
})
