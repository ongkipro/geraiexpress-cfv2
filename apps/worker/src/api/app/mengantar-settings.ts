// The Mengantar connection: webhook, key, status check, return address, corrected seller data.
import { AppError, ok } from "../../http/envelope"
import { correctRegistration } from "../../onboarding/service"
import { checkAccount } from "../../onboarding/seller-status"
import { mengantarSettings, pollOwnStatus, saveWebhookSecret, syncOwnSellerKey } from "../../webhooks/settings"
import { hit } from "../../auth/throttle"
import { confirmPassword } from "../../auth/account"
import { vaultFor } from "../../do/gerai-vault/stub"
import { type Route, now, body, vaultErr } from "./context"

export function mountMengantarSettings(r: Route): void {
  // Pengaturan › Mengantar (PR-02b): webhook URL, secret, status chip, polling floor, Partner key sync.
  r("GET", "/settings/mengantar", "app_owner", "role", async (c) => ok(await mengantarSettings(c.env, c.get("membership")!.tenantId, c.req.url, now())))
  // Seller data Mengantar refused: the owner confirms with their password, corrects it, and the registration runs again.
  r("POST", "/settings/mengantar/registration", "app_owner", "role", async (c) => {
    const b = await body(c)
    const m = c.get("membership")!
    const userId = c.get("session").user.id
    const t = now()
    const result = await correctRegistration(c.env, { tenantId: m.tenantId, actorId: userId, sellerEmail: b.sellerEmail, picPhone: b.picPhone, consentMengantar: b.consentMengantar, now: t, confirm: () => confirmPassword(c.env, userId, b.password, t) })
    return ok({ state: result.state, settings: await mengantarSettings(c.env, m.tenantId, c.req.url, now()) })
    })
  // Read live when the owner opens the page. A separate return address is set in Seller Web and only switched off here.
  // DEC-383: `Periksa Akun` on `Aktifkan akun Mengantar`.
  r("POST", "/settings/mengantar/account-check", "app_owner", "role", async (c) => ok(await checkAccount(c.env, c.get("membership")!.tenantId, now())))
  r("GET", "/settings/mengantar/return-address", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const x = await vaultFor(c.env, m.tenantId).returnsElsewhere(m.tenantId)
    if (!x.ok) return vaultErr(x)
    return ok({ different: x.value })
  })
  r("POST", "/settings/mengantar/return-address/off", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const lim = await hit(c.env.DB, `app-return-address-off:${m.tenantId}`, 3, 60_000, now())
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Tunggu sebentar sebelum mengubah alamat retur lagi.")
    const x = await vaultFor(c.env, m.tenantId).returnAddressOff(m.tenantId, c.get("session").user.id)
    if (!x.ok) return vaultErr(x)
    return ok({ different: false })
  })
  r("POST", "/settings/mengantar/receiver-score/retry", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const lim = await hit(c.env.DB, `app-receiver-score-retry:${m.tenantId}`, 3, 60_000, now())
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Tunggu sebentar sebelum mencoba lagi.")
    const x = await vaultFor(c.env, m.tenantId).receiverScoreRetry(m.tenantId)
    if (!x.ok) return vaultErr(x)
    return ok({ receiverScore: "unknown" })
  })
  r("POST", "/settings/mengantar/webhook-secret", "app_owner", "role", async (c) => {
    const b = await body(c)
    return ok(await saveWebhookSecret(c.env, c.get("membership")!.tenantId, c.get("session").user.id, b.secret, c.req.url, now()))
  })
  r("POST", "/settings/mengantar/sync-key", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const t = now()
    const lim = await hit(c.env.DB, `app-sync-key:${m.tenantId}`, 3, 60_000, t)
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Tunggu sebentar sebelum menyinkronkan API key ulang.")
    return ok(await syncOwnSellerKey(c.env, m.tenantId, c.get("session").user.id, c.req.url, t))
  })
  r("POST", "/settings/mengantar/poll", "app_owner", "role", async (c) => {
    const m = c.get("membership")!
    const t = now()
    const lim = await hit(c.env.DB, `app-poll-status:${m.tenantId}`, 3, 60_000, t)
    if (!lim.allowed) throw new AppError(429, "RATE_LIMITED", "Tunggu sebentar sebelum memeriksa status kiriman lagi.")
    return ok(await pollOwnStatus(c.env, m.tenantId, c.req.url, t))
  })
}
