// The owner's settings forms, and the counter defaults read from them.
import { AppError, ok } from "../../http/envelope"
import { signMediaUrl } from "../../media"
import { syncDirectory } from "../../directory"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, body, vaultErr } from "./context"

/** The save stands when the public copy cannot be written twice; the owner hears it, since name and address may still be public. */
const copyToDirectory = (c: AppCtx, tenantId: string) =>
  syncDirectory(c.env, tenantId)
    .catch(() => syncDirectory(c.env, tenantId))
    .catch(() => {
      console.error("DIRECTORY_SYNC_FAILED")
      throw new AppError(503, "DIRECTORY_SYNC_FAILED", "Perubahan tersimpan, tetapi halaman Gerai Terdekat belum ikut berubah. Simpan sekali lagi.")
    })

export function mountSettings(r: Route): void {
  // Situs Gerai (TASK-876, DEC-387): the owner's content of the public site, its photos and the numbers blocked for spam.
  const situs = async (c: AppCtx, op: { set?: Record<string, unknown>; unblock?: string } = {}) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).situsSettings(m.tenantId, c.get("session").user.id, op)
    if (!r.ok) return vaultErr(r)
    if (op.set) await copyToDirectory(c, m.tenantId)
    const { photoIds, ...view } = r.value
    return ok({ ...view, photos: await Promise.all(photoIds.map(async (id) => ({ id, url: await signMediaUrl(c.env.KEK_SECRET, m.tenantId, id, now()) }))) })
  }
  r("GET", "/settings/situs", "app_owner", "role", (c) => situs(c))
  r("POST", "/settings/situs", "app_owner", "role", async (c) => situs(c, { set: await body(c) }))
  r("POST", "/settings/situs/unblock", "app_owner", "role", async (c) => {
    const { id } = await body(c)
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) throw new AppError(422, "NOT_FOUND", "Nomor tidak ditemukan.")
    return situs(c, { unblock: id })
  })
  // Pengaturan (TASK-310, visual 08 §2.3, DEC-223): owner forms; Kasir reaches only the printer page, which reads
  // `/print/settings` and keeps the device part locally.
  const settings = async (c: AppCtx) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).settingsView(m.tenantId)
    if (!r.ok) return vaultErr(r)
    return r.value
  }
  r("GET", "/settings", "app_owner", "role", async (c) => ok(await settings(c)))
  // POS defaults for the quote panel (owner and Kasir): active packing items, the counter service fee, whether the
  // owner chose to show the margin on quick checks, and the outlet's pickup point for the `Titik Jemput` chip (DEC-251).
  // No cost or margin values here (spec 03 §1, DEC-225).
  r("GET", "/pos-config", "app_member", "role", async (c) => {
    const v = await settings(c)
    return ok({
      packingItems: v.packing.items.filter((i) => i.active).map((i) => ({ name: i.name, priceIdr: i.priceIdr })),
      serviceFeeIdr: v.packing.serviceFeeEnabled ? v.packing.serviceFeeIdr : null,
      showCommission: v.receipt.showCommission,
      outlet: v.profile ? { name: v.profile.name, streetAddress: v.profile.street, areaLabel: v.profile.areaLabel, hasCoordinates: v.profile.latitude != null && v.profile.longitude != null } : null,
    })
  })
  for (const form of ["profile", "business", "receipt", "packing", "cashier_payout"] as const) {
    r("POST", `/settings/${form.replace("_", "-")}`, "app_owner", "role", async (c) => {
      const m = c.get("membership")!
      const r = await vaultFor(c.env, m.tenantId).settingsWrite(m.tenantId, c.get("session").user.id, form, await body(c))
      if (!r.ok) return vaultErr(r)
      let v = await settings(c)
      // The workspace header and Super Admin read the gerai name from D1: keep it in step with Profil Gerai. Two saves
      // at once can reach D1 in the other order than they reached the gerai's storage, so the copy is read back against
      // the storage and written again until both hold one name: whichever save writes D1 last reads the storage after it.
      // lazy: five turns; a sixth save inside the same moment would leave the older name in D1 until the next save.
      for (let turn = 0; form === "profile" && v.profile?.name && turn < 5; turn++) {
        const name = v.profile.name
        await c.env.DB.batch([
          // Mengantar refused the old name: a new one makes the registration eligible for the cron again.
          c.env.DB.prepare("UPDATE tenant_onboarding SET last_error_code = NULL WHERE tenant_id = ?1 AND onboarding_state = 'registration_pending' AND last_error_code = 'INVALID_NAME' AND EXISTS (SELECT 1 FROM tenants WHERE id = ?1 AND name <> ?2)").bind(m.tenantId, name),
          c.env.DB.prepare("UPDATE tenants SET name = ?, updated_at = ? WHERE id = ?").bind(name, now(), m.tenantId),
        ])
        v = await settings(c)
        if (v.profile?.name === name) break
      }
      if (form === "profile") await copyToDirectory(c, m.tenantId)
      return ok(v)
    })
  }
}
