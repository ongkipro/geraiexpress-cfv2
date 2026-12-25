// Active couriers, the pickup hour and the area search.
import { AppError, ok } from "../../http/envelope"
import { searchAreas } from "../../couriers/areas"
import { listCouriers, updateCourier } from "../../couriers/catalog"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type Route, body, demoSearchLimit, vaultErr } from "./context"

export function mountCouriers(r: Route): void {
  // Pengaturan › Ekspedisi Aktif (TASK-206, DEC-223): instant-save toggles and pickup mode.
  r("GET", "/settings/couriers", "app_owner", "role", async (c) => {
    const tenantId = c.get("membership")!.tenantId
    const [items, hour] = await Promise.all([listCouriers(c.env, tenantId), vaultFor(c.env, tenantId).pickupHour(tenantId)])
    if (!hour.ok) return vaultErr(hour)
    return ok({ items, pickupHour: hour.value })
  })
  r("POST", "/settings/pickup-hour", "app_owner", "role", async (c) => {
    const { hour } = await body(c)
    if (hour !== null && !(Number.isInteger(hour) && (hour as number) >= 10 && (hour as number) <= 18)) throw new AppError(400, "VALIDATION", "Pilih Secepatnya atau jam 10.00 sampai 18.00.")
    const m = c.get("membership")!
    const x = await vaultFor(c.env, m.tenantId).setPickupHour(m.tenantId, c.get("session").user.id, hour as number | null)
    if (!x.ok) return vaultErr(x)
    return ok({ pickupHour: x.value })
  })
  r("POST", "/settings/couriers/:code", "app_owner", "role", async (c) => {
    const b = await body(c)
    return ok(await updateCourier(c.env, c.get("membership")!.tenantId, c.get("session").user.id, c.req.param("code") ?? "", { enabled: b.enabled, pickupMode: b.pickupMode }))
  })
  r("GET", "/areas", "app_member", "none", async (c) => {
    await demoSearchLimit(c, c.req.query("q") ?? "")
    return ok({ items: (await searchAreas(c.env, c.req.query("q") ?? "")).items })
  })
}
