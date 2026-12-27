// Open and close the cash drawer, and pay a sender their COD money.
import { ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import type { GeraiVaultDO } from "../../do/gerai-vault"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, body, slugParam, vaultErr, idemKey, actorOf } from "./context"

export function mountShift(r: Route): void {
  // Shift drawer and sender COD payout (TASK-307, spec 03 §1.2, §4). Never via API key or MCP (session routes only).
  const shift = async (c: AppCtx, op: Parameters<GeraiVaultDO["shiftOp"]>[2]) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).shiftOp(m.tenantId, actorOf(c), op)
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, r.value))
  }
  r("GET", "/shift", "app_member", "role", (c) => shift(c, { op: "current" }))
  r("GET", "/shifts", "app_member", "role", (c) => shift(c, { op: "list" }))
  r("POST", "/shift/open", "app_member", "role", async (c) => shift(c, { op: "open", floatIdr: (await body(c)).openingFloatIdr, idempotencyKey: idemKey(c) }))
  r("POST", "/shift/close", "app_member", "role", async (c) => {
    const b = await body(c)
    return shift(c, { op: "close", countedCashIdr: b.countedCashIdr, reasonCode: b.reasonCode, note: b.note, idempotencyKey: idemKey(c) })
  })
  r("POST", "/shipments/:slug/cod-payout", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const slug = slugParam(c)
    const op = b.op === "void" ? { op: "void" as const, slug, receiptId: String(b.receiptId ?? ""), reason: b.reason, idempotencyKey: idemKey(c) } : { op: "payout" as const, slug, amountIdr: b.amountIdr, method: b.method, override: b.override, idempotencyKey: idemKey(c) }
    const r = await vaultFor(c.env, m.tenantId).payoutOp(m.tenantId, actorOf(c), op)
    if (!r.ok) return vaultErr(r)
    return ok(r.value)
  })
}
