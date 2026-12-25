// Hide or reveal the sender on a label, and the owner's settings for it.
import { ok } from "../../http/envelope"
import { projectFor } from "../../dto/projection"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type Route, body, slugParam, vaultErr, platformMasking } from "./context"

export function mountMasking(r: Route): void {
  // Masking (TASK-305, ADR-0005, DEC-231): counter state, owner settings, audited reveal.
  r("GET", "/masking", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).maskingState(m.tenantId, await platformMasking(c))
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, r.value))
  })
  r("GET", "/settings/masking", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const platform = await platformMasking(c)
    const r = await vaultFor(c.env, m.tenantId).maskingSettings(m.tenantId, platform)
    if (!r.ok) return vaultErr(r)
    return ok({ ...r.value, dailyQuota: platform.dailyQuota })
  })
  r("POST", "/settings/masking", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const r = await vaultFor(c.env, m.tenantId).saveMaskingSettings(m.tenantId, { offered: b.offered, presetsEnabled: b.presetsEnabled, defaultPreset: b.defaultPreset, maskRecipientOnCod: b.maskRecipientOnCod, dropshipperSync: b.dropshipperSync, dropshipperRetry: b.dropshipperRetry }, c.get("session").user.id)
    if (!r.ok) return vaultErr(r)
    const platform = await platformMasking(c)
    const s = await vaultFor(c.env, m.tenantId).maskingSettings(m.tenantId, platform)
    return ok(s.ok ? { ...s.value, dailyQuota: platform.dailyQuota } : null)
  })
  r("POST", "/shipments/:slug/reveal-sender", "app_member", "role", async (c) => {
    const m = c.get("membership")!
    const b = await body(c)
    const r = await vaultFor(c.env, m.tenantId).revealTrueSender(m.tenantId, slugParam(c), c.get("session").user.id, typeof b.reason === "string" ? b.reason : "")
    if (!r.ok) return vaultErr(r)
    return ok(projectFor(m.role, r.value))
  })
}
