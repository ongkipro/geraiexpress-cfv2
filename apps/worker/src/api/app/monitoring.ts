// What the browser of a signed-in gerai reports about a screen that broke (TASK-906). Nothing is answered back.
import { hit } from "../../auth/throttle"
import { ok } from "../../http/envelope"
import { recordFailure, reported } from "../../monitoring/action-failures"
import { type Route, body, now } from "./context"

export function mountMonitoring(r: Route): void {
  r("POST", "/monitoring/failure", "app_member", "none", async (c) => {
    const tenantId = c.get("membership")!.tenantId
    const f = reported(await body(c))
    if (f && (await hit(c.env.DB, `client-failure:${tenantId}`, 60, 3600_000, now())).allowed) await recordFailure(c.env.DB, tenantId, f, now())
    return ok({})
  })
}
