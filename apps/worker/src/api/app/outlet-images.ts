// The outlet's QRIS picture and logo.
import { AppError, ok } from "../../http/envelope"
import { signMediaUrl } from "../../media"
import { defaultLogoUri } from "../../media/logo"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type AppCtx, type Route, now, body, vaultErr } from "./context"

export function mountOutletImages(r: Route): void {
  // Outlet static QRIS (spec 03 §5.4): every member reads it (read-only card for the Kasir); only the owner sets it.
  const qrisView = async (c: AppCtx, set?: { mediaId: string | null; actorId: string }) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).outletQris(m.tenantId, set)
    if (!r.ok) return vaultErr(r)
    return { hasQris: !!r.value, url: r.value ? await signMediaUrl(c.env.KEK_SECRET, m.tenantId, r.value, now()) : null }
  }
  r("GET", "/settings/qris", "app_member", "role", async (c) => ok(await qrisView(c)))
  r("POST", "/settings/qris", "app_owner", "role", async (c) => {
    const b = await body(c)
    if (b.mediaId !== null && (typeof b.mediaId !== "string" || !/^[0-9a-f-]{36}$/.test(b.mediaId))) throw new AppError(422, "QRIS_NOT_FOUND", "Gambar QRIS tidak ditemukan. Unggah ulang gambarnya.")
    return ok(await qrisView(c, { mediaId: b.mediaId as string | null, actorId: c.get("session").user.id }))
  })
  // Outlet 1:1 square icon/logo (Profil Gerai): drives mini-site logo + favicon, workspace brand, customer display & thermal label.
  const logoView = async (c: AppCtx, set?: { mediaId: string | null; actorId: string }) => {
    const m = c.get("membership")!
    const r = await vaultFor(c.env, m.tenantId).outletLogo(m.tenantId, set)
    if (!r.ok) return vaultErr(r)
    return { hasLogo: !!r.value, url: r.value ? await signMediaUrl(c.env.KEK_SECRET, m.tenantId, r.value, now()) : await defaultLogoUri(c.env, m.tenantId) }
  }
  r("GET", "/settings/logo", "app_member", "role", async (c) => ok(await logoView(c)))
  r("POST", "/settings/logo", "app_owner", "role", async (c) => {
    const b = await body(c)
    if (b.mediaId !== null && (typeof b.mediaId !== "string" || !/^[0-9a-f-]{36}$/.test(b.mediaId))) throw new AppError(422, "LOGO_NOT_FOUND", "Logo gerai tidak ditemukan. Unggah ulang gambarnya.")
    return ok(await logoView(c, { mediaId: b.mediaId as string | null, actorId: c.get("session").user.id }))
  })
}
