// Receive a returned parcel, record its condition and hand it back to the sender.
import { ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import type { GeraiVaultDO } from "../../do/gerai-vault"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, body, withoutStorageKeys, slugParam, vaultErr, pageParam, evidence } from "./context"

export function mountReturns(r: Route): void {
  // Meja Retur (TASK-404, spec 04 §2, ADR-0005): Kasir and owner; ID override is owner-only (checked in the object).
  const returns = async (c: AppCtx, op: Parameters<GeraiVaultDO["returnsOp"]>[2]) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).returnsOp(m.tenantId, { userId: c.get("session").user.id, role: m.role }, op)
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, withoutStorageKeys(r.value)))
  }
  r("GET", "/returns", "app_member", "role", (c) => returns(c, { op: "desk", page: pageParam(c) }))
  // Read on its own, so a slow Mengantar never holds the desk list back.
  r("GET", "/returns/elsewhere", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const x = await vaultFor(c.env, m.tenantId).returnsNotice(m.tenantId, now())
    if (!x.ok) return vaultErr(x)
    return ok({ elsewhere: x.value })
  })
  r("POST", "/returns/intake", "app_member", "role", async (c) => {
    const b = await body(c)
    return returns(c, { op: "intake", code: String(b.code ?? "").slice(0, 60), condition: b.condition, photoId: typeof b.photoId === "string" ? b.photoId : null, note: b.note })
  })
  r("POST", "/returns/:slug/condition", "app_member", "role", async (c) => {
    const b = await body(c)
    return returns(c, { op: "condition", slug: slugParam(c), condition: b.condition, photoId: typeof b.photoId === "string" ? b.photoId : null, note: b.note })
  })
  // The photo taken at intake, reached by INV from the `Retur` block of the detail (spec 04 §2).
  r("GET", "/returns/:slug/foto", "app_member", "none", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).returnPhotoKey(m.tenantId, slugParam(c))
    if (!r.ok) return vaultErr(r)
    return evidence(c, r.value, "Foto paket retur tidak ditemukan.")
  })
  r("POST", "/returns/:slug/code", "app_member", "role", (c) => returns(c, { op: "code", slug: slugParam(c) }))
  r("POST", "/returns/:slug/handback", "app_member", "role", async (c) => {
    const b = await body(c)
    return returns(c, { op: "handback", slug: slugParam(c), code: b.code, override: b.override && typeof b.override === "object" ? { reason: (b.override as { reason?: unknown }).reason } : undefined })
  })
  r("POST", "/returns/:slug/elsewhere", "app_owner", "role", async (c) => returns(c, { op: "elsewhere", slug: slugParam(c), reason: (await body(c)).reason }))
}
