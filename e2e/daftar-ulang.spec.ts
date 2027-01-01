import { execFileSync } from "node:child_process"
import { createHmac } from "node:crypto"
import type { APIRequestContext, Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, OWNER, lastMail, opsToken, uniqueEmail } from "./helpers"

// A rejected applicant has a real gerai row, a real `tenant_members` row and a session bound to it: `/daftar` must open
// for the correction, while a gerai under review or suspended lands on its status page. Nothing here is mocked.
test.skip(({ viewport }) => viewport?.width === 768, "the phone and the desktop cover the flow")

const H = { origin: APP, "content-type": "application/json" }
const PASSWORD = "ulang-e2e-kuat-1225"

function totp(secretB32: string, at = Date.now()): string {
  const bits = [...secretB32].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("")
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const step = Buffer.alloc(8)
  step.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac("sha1", key).update(step).digest()
  return String((mac.readUInt32BE(mac[mac.length - 1]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

async function call<T>(api: APIRequestContext, url: string, data?: unknown): Promise<T> {
  const headers = { ...H, origin: new URL(url).origin }
  const r = data === undefined ? await api.get(url, { headers }) : await api.post(url, { headers, data })
  expect(r.ok(), `${url} ${r.status()}`).toBe(true)
  return ((await r.json()) as { data: T }).data
}

async function signUp(api: APIRequestContext, email: string, name: string) {
  const { otpId } = await call<{ otpId: string }>(api, `${APP}/api/app/auth/signup/request`, { email, turnstileToken: "ok" })
  const { ticket } = await call<{ ticket: string }>(api, `${APP}/api/app/auth/signup/verify`, { otpId, code: (await lastMail(api, email, "signup_otp")).code })
  await call(api, `${APP}/api/app/auth/signup/complete`, { ticket, name, password: PASSWORD })
}

/** A Super Admin session (aal2, recent TOTP) in `api`. */
async function superAdmin(api: APIRequestContext) {
  const email = uniqueEmail("e2e-ulang-sa")
  await signUp(api, email, "Admin Ulang")
  const boot = await api.post(`${OWNER}/internal/ops/bootstrap-admin`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { email } })
  expect(boot.status()).toBe(201)
  await call(api, `${OWNER}/api/owner/auth/login`, { email, password: PASSWORD, turnstileToken: "ok" })
  const { secret } = await call<{ secret: string }>(api, `${OWNER}/api/owner/auth/totp/enrol`, {})
  await call(api, `${OWNER}/api/owner/auth/totp/verify`, { code: totp(secret) })
}

/** Opens `from` and expects to rest on `to`; counts the hops, so a redirect loop fails with its path. */
async function lands(page: Page, from: string, to: string) {
  const seen: string[] = []
  const log = (f: { url(): string; parentFrame(): unknown }) => void (f.parentFrame() ? 0 : seen.push(new URL(f.url()).pathname))
  page.on("framenavigated", log)
  await page.goto(`${APP}${from}`)
  await expect(page).toHaveURL(`${APP}${to}`)
  await page.waitForLoadState("networkidle")
  await expect(page).toHaveURL(`${APP}${to}`)
  page.off("framenavigated", log)
  expect(seen.length, seen.join(" -> ")).toBeLessThanOrEqual(4)
}

test("a rejected applicant opens /daftar, corrects and sends again; review and suspension land on the status page", async ({ page, context, request }) => {
  test.setTimeout(120_000)
  await superAdmin(request)
  const api = context.request
  const email = uniqueEmail("e2e-ulang")
  const slug = `ulang${Date.now().toString(36)}`
  await signUp(api, email, "Bu Ulang")
  await call(api, `${APP}/api/app/onboarding/application`, {
    slug, businessName: "Gerai Ulang", contactWhatsapp: "081234560000", sellerEmail: email, consentMengantar: true,
    outlet: { name: "Gerai Ulang", picName: "Bu Ulang", picPhone: "081234560000", areaId: "5fc62f5df8f44b34aa4c0d8c", areaLabel: "Dago, Coblong, Kota Bandung, Jawa Barat", areaQuery: "dago", streetAddress: "Jl. Contoh 1", postalCode: null, latitude: null, longitude: null },
  })
  // DEC-264 activates at once; the queue holds an application only when that activation failed first. Put this one there.
  execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "DB", "--local", "--env=", "--persist-to", `.wrangler/state-e2e-${process.env.GX_E2E_RUN}`, "--command",
    `UPDATE tenant_applications SET state = 'submitted', decided_at = NULL, decided_by = NULL, decision_reason = NULL WHERE tenant_id = (SELECT id FROM tenants WHERE slug = '${slug}'); UPDATE tenants SET status = 'pending_review' WHERE slug = '${slug}'`], { stdio: "pipe" })
  const status = page.getByRole("heading", { name: "Status Pendaftaran" })

  // Under review: nothing to fill in.
  await lands(page, "/daftar", "/daftar/status")
  await expect(page.getByText("Pengajuan ini perlu diperiksa tim GeraiExpress.", { exact: false })).toBeVisible()
  await lands(page, "/", "/daftar/status")

  type App = { id: string; slug: string; submitted_at: number }
  const queued = async () => (await call<{ items: App[] }>(request, `${OWNER}/api/owner/gerai/applications`)).items.find((a) => a.slug === slug)!
  const first = await queued()
  await call(request, `${OWNER}/api/owner/gerai/applications/${first.id}/reject`, { submittedAt: first.submitted_at, reason: "Alamat titik jemput kurang jelas." })
  const me = await call<{ membership: { role: string; active: boolean } | null }>(api, `${APP}/api/app/auth/me`)
  expect(me.membership).toMatchObject({ role: "gerai_admin", active: false })

  // Rejected: the workspace sends them to the status page, and its button (as the email link) opens the prefilled form.
  await lands(page, "/", "/daftar/status")
  await expect(status).toBeVisible()
  await page.getByRole("link", { name: "Perbaiki pengajuan" }).click()
  await expect(page).toHaveURL(`${APP}/daftar`)
  await lands(page, "/daftar", "/daftar")
  await expect(page.getByText(/Alamat titik jemput kurang jelas\./)).toBeVisible()
  await expect(page.getByLabel("Nama gerai")).toHaveValue("Gerai Ulang")
  // Reloaded from the saved draft, the applicant's own address is still theirs, never "taken".
  await page.reload()
  await expect(page.getByText(/Alamat titik jemput kurang jelas\./)).toBeVisible()
  await page.waitForLoadState("networkidle")
  await page.waitForTimeout(700) // past the 400 ms debounce of the live address check
  await expect(page.getByText(/sudah dipakai/)).toHaveCount(0)
  await page.getByRole("button", { name: "Lanjut ke Titik Jemput" }).click()
  await page.getByLabel("Alamat lengkap titik jemput").fill("Jl. Contoh 1, sebelah masjid, pagar hijau")
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await page.getByRole("button", { name: "Daftarkan Gerai" }).click()
  await expect(page).toHaveURL(`${APP}/daftar/status`)
  await expect(page.getByText("Pengajuan ini perlu diperiksa tim GeraiExpress.", { exact: false })).toBeVisible()
  const second = await queued()
  expect(second.id).toBe(first.id)
  expect(second.submitted_at).toBeGreaterThan(first.submitted_at)
  await lands(page, "/daftar", "/daftar/status")

  // Approved: the workspace again, from both addresses.
  await call(request, `${OWNER}/api/owner/gerai/applications/${second.id}/approve`, { submittedAt: second.submitted_at, reason: "Alamat sudah jelas." })
  await lands(page, "/daftar", "/")

  // Suspended: owner and Kasir read why, instead of being invited to register a new gerai.
  await call(api, `${APP}/api/app/members/invitations`, { email: `kasir-${email}` })
  const token = (await lastMail(request, `kasir-${email}`, "kasir_invite")).link!.split("/undangan#")[1]!
  const suspend = () => call(request, `${OWNER}/api/owner/gerai/${slug}/status`, { status: "suspended", reason: "uji pembekuan gerai" })
  await call(request, `${APP}/api/app/auth/invitations/accept`, { token, name: "Kasir Ulang", password: PASSWORD })
  await suspend()
  await lands(page, "/daftar", "/daftar/status")
  await expect(page.getByText("Gerai ini sedang dibekukan oleh GeraiExpress.", { exact: false })).toBeVisible()
  await context.clearCookies()
  await call(api, `${APP}/api/app/auth/login`, { email: `kasir-${email}`, password: PASSWORD, turnstileToken: "ok" })
  await lands(page, "/daftar", "/daftar/status")
  await expect(page.getByText("Gerai ini sedang dibekukan oleh GeraiExpress.", { exact: false })).toBeVisible()
})
