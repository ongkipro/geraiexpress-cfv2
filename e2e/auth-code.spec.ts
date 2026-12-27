import type { APIRequestContext, Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, isPhone, lastMail, uniqueEmail } from "./helpers"

// Sign-in by email code and the whole forgot-password path (spec 05 §2). Synthetic accounts without a gerai: a
// successful sign-in lands on `Status Pendaftaran`, exactly where the password sign-in lands.
const h = { origin: APP, "content-type": "application/json" }
const PASSWORD = "sandi-e2e-kuat-1"

async function account(api: APIRequestContext, request: APIRequestContext, tag: string): Promise<string> {
  const email = uniqueEmail(tag)
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  expect((await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Ani Lestari", password: PASSWORD } })).status()).toBe(201)
  return email
}
const signedIn = async (page: Page) => (await page.context().request.get(`${APP}/api/app/auth/me`)).status()

/** One card without any scroll, comfortable targets and no zoom on a phone. */
async function comfortable(page: Page, what: string, phone: boolean) {
  await expect(page.locator("[data-auth-card] h1"), what).toBeVisible()
  const m = await page.evaluate(() => {
    const d = document.documentElement
    const main = document.querySelector<HTMLElement>("[data-auth-main]")!
    const card = document.querySelector("[data-auth-card]")!
    const help = document.querySelector("[data-auth-foot] [data-auth-help]")
    const shown = (el: Element) => el.getClientRects().length > 0
    return {
      scroll: [d.scrollHeight - innerHeight, d.scrollWidth - d.clientWidth, main.scrollHeight - main.clientHeight],
      small: [...card.querySelectorAll("a, button, input"), ...(help ? help.querySelectorAll("a, button") : [])].filter((el) => shown(el) && el.getBoundingClientRect().height < 43.5).map((el) => el.textContent || (el as HTMLInputElement).name),
      font: [...card.querySelectorAll("input")].filter(shown).map((el) => parseFloat(getComputedStyle(el).fontSize)),
    }
  })
  expect(m.scroll, what).toEqual([0, 0, 0])
  if (!phone) return
  expect(m.small, what).toEqual([])
  for (const f of m.font) expect(f, what).toBeGreaterThanOrEqual(16)
}

test("masuk dengan kode email: dari /masuk, kode salah, kirim ulang, lalu masuk", async ({ page, request, context }, info) => {
  const email = await account(context.request, request, "kode")
  await context.clearCookies()
  await page.clock.install()
  await page.goto(`${APP}/masuk`)
  await expect(page.getByRole("link", { name: "Masuk dengan Kode Email" })).toBeVisible()
  await comfortable(page, "/masuk", isPhone(info))
  await expect(page.getByRole("link", { name: "Masuk dengan Kode Email" })).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)")
  await page.screenshot({ path: info.outputPath("masuk.png") })
  await page.getByLabel("Email").fill(email)
  await page.getByRole("link", { name: "Masuk dengan Kode Email" }).click()
  await expect(page.getByRole("heading", { name: "Masuk dengan Kode Email" })).toBeVisible()
  // The typed email comes along and never shows in the address bar.
  await expect(page.getByLabel("Email")).toHaveValue(email)
  expect(page.url()).toBe(`${APP}/masuk/kode`)
  await comfortable(page, "/masuk/kode email", isPhone(info))

  await page.getByLabel("Email").fill("")
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await expect(page.getByText("Email wajib diisi.")).toBeVisible()
  await page.getByLabel("Email").fill(email)
  await expect(page.getByText("Email wajib diisi.")).toHaveCount(0)
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await expect(page.getByText("Jika email ini terdaftar, kode masuk sudah kami kirim. Periksa kotak masuk dan folder spam.")).toBeVisible()
  await comfortable(page, "/masuk/kode kode", isPhone(info))
  await page.screenshot({ path: info.outputPath("kode.png") })
  const field = page.getByLabel("Kode masuk")
  await expect(field).toBeFocused()
  await expect(page.getByText("0/8", { exact: true })).toBeVisible()
  await expect(field).toHaveAttribute("autocomplete", "one-time-code")
  await expect(field).toHaveAttribute("inputmode", "numeric")
  const submit = page.getByRole("button", { name: "Masuk", exact: true })
  await expect(submit).toBeDisabled()

  const first = (await lastMail(request, email, "login_code")).code!
  await field.fill(first === "00000000" ? "11111111" : "00000000")
  await submit.click()
  await expect(page.getByRole("alert").filter({ hasText: "Kode salah atau sudah kedaluwarsa." })).toBeVisible()
  await expect(page.getByText("Kode tidak cocok.")).toBeVisible()
  await field.fill("12")
  await expect(page.getByText("Kode tidak cocok.")).toHaveCount(0)

  // `Kirim ulang` opens after 30 s; the code before it stops working.
  await expect(page.getByRole("button", { name: /^Kirim ulang \(0:\d\d\)$/ })).toBeDisabled()
  for (let i = 0; i < 31; i++) await page.clock.runFor(1000)
  await page.getByRole("button", { name: "Kirim ulang", exact: true }).click()
  await expect(page.getByText("kode baru sudah kami kirim")).toBeVisible()
  await expect(field).toBeFocused()
  // A phone that drops the tab while the mail app is open: the code that just arrived still works.
  await page.reload()
  await expect(page.getByText(`Masukkan kode untuk ${email}.`)).toBeVisible()
  await expect(page.getByRole("button", { name: /^Kirim ulang \(0:\d\d\)$/ })).toBeDisabled()
  let code = first
  await expect.poll(async () => (code = (await lastMail(request, email, "login_code")).code!)).not.toBe(first)
  await field.fill(first)
  await submit.click()
  await expect(page.getByText("Kode tidak cocok.")).toBeVisible()
  expect(await signedIn(page)).toBe(401)
  // Pasted the way the email shows it.
  await field.fill(`${code.slice(0, 4)} ${code.slice(4)}`)
  await expect(field).toHaveValue(code)
  await submit.click()
  await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
  expect(await signedIn(page)).toBe(200)
  expect(await page.evaluate(() => sessionStorage.getItem("gx-masuk-kode"))).toBeNull()
})

test("kode email: alamat tanpa akun dijawab sama, lima kode salah menutup dan menyebut jalan lain", async ({ page }, info) => {
  await page.goto(`${APP}/masuk/kode`)
  await page.getByLabel("Email").fill(uniqueEmail("tanpa-akun"))
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await expect(page.getByText("Jika email ini terdaftar, kode masuk sudah kami kirim.")).toBeVisible()
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Kode masuk").fill(`0000000${i}`)
    await page.getByRole("button", { name: "Masuk", exact: true }).click()
    await expect(page.getByLabel("Kode masuk")).toBeEnabled()
    if (i < 4) await expect(page.getByText("Kode tidak cocok.")).toBeVisible()
  }
  await expect(page.getByText(/^Terlalu banyak percobaan\. Masuk dengan kata sandi, atau coba lagi dalam 1[45] menit\.$/)).toBeVisible()
  await comfortable(page, "/masuk/kode terkunci", isPhone(info))
  await page.getByRole("button", { name: "Ganti email" }).click()
  await expect(page.getByLabel("Email")).toBeFocused()
  await page.reload()
  await expect(page.getByLabel("Email")).toBeVisible()
  await page.getByRole("link", { name: "Masuk dengan kata sandi" }).click()
  await expect(page).toHaveURL(`${APP}/masuk`)
})

test("lupa kata sandi: minta, email, tautan, sandi baru, sesi lama berakhir, tautan mati; atau masuk dengan kode", async ({ page, request, context }, info) => {
  const email = await account(context.request, request, "lupa")
  await context.clearCookies()
  await page.goto(`${APP}/masuk`)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Kata sandi").fill(PASSWORD)
  await page.getByRole("button", { name: "Masuk", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
  expect(await signedIn(page)).toBe(200)

  await page.goto(`${APP}/lupa-sandi`)
  await comfortable(page, "/lupa-sandi", isPhone(info))
  await page.getByLabel("Email").fill("salah-ketik@contoh.test")
  await page.getByRole("button", { name: "Kirim Tautan" }).click()
  await expect(page.getByText("Jika email terdaftar, tautan atur ulang sudah dikirim ke salah-ketik@contoh.test.")).toBeVisible()
  // A typing mistake is corrected without a reload.
  await page.getByRole("button", { name: "Kirim Ulang atau Ganti Email" }).click()
  await page.getByLabel("Email").fill(email)
  await page.getByRole("button", { name: "Kirim Tautan" }).click()
  await expect(page.getByText(`sudah dikirim ke ${email}`)).toBeVisible()
  const { link } = await lastMail(request, email, "password_reset")

  // The token leaves the address bar and is in no request address; a `Referer` is the bare origin at most (SEC-A02).
  const token = link!.split("/atur-sandi#")[1]!
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  const leaks: string[] = []
  page.on("request", (q) => {
    const referer = q.headers().referer ?? ""
    if (q.url().split("#")[0]!.includes(token) || !["", `${APP}/`].includes(referer)) leaks.push(`${q.url()} from ${referer}`)
  })
  await page.goto(link!)
  await comfortable(page, "/atur-sandi", isPhone(info))
  expect(page.url()).toBe(`${APP}/atur-sandi`)
  // Nothing is stored: after a reload the link in the email is opened again.
  await page.reload()
  await expect(page.getByRole("alert")).toContainText("Buka lagi tautan dari email Anda.")
  await comfortable(page, "/atur-sandi muat ulang", isPhone(info))
  await page.screenshot({ path: info.outputPath("atur-sandi-muat-ulang.png") })
  // In the same tab the browser changes only the fragment.
  await page.goto(link!)
  await expect(page.getByLabel("Kata sandi baru", { exact: true })).toBeVisible()
  expect(page.url()).toBe(`${APP}/atur-sandi`)
  // Neither the history nor the browser's storage keeps the token once the router has settled.
  await page.waitForTimeout(500)
  const kept = await page.evaluate(() => JSON.stringify([location.href, history.state, { ...sessionStorage }, { ...localStorage }]))
  expect(kept).not.toContain(token)
  // A link sent before the change has the token in the path.
  await page.goto(`${APP}/atur-sandi/${token}`)
  await expect(page.getByLabel("Kata sandi baru", { exact: true })).toBeVisible()
  expect(page.url()).toBe(`${APP}/atur-sandi`)
  leaks.length = 0
  await page.goto(`${APP}/masuk`)
  await page.goto(link!)
  const next = page.getByLabel("Kata sandi baru", { exact: true })
  const again = page.getByLabel("Ulangi kata sandi baru")
  const save = page.getByRole("button", { name: "Simpan" })
  await next.fill("pendek")
  await save.click()
  await expect(page.locator("[data-slot=field-error]")).toHaveText("Kata sandi minimal 8 karakter.")
  await next.fill("sandi-baru-e2e-2")
  await expect(page.locator("[data-slot=field-error]")).toHaveCount(0)
  await again.fill("sandi-lain-e2e-2")
  await save.click()
  await expect(page.locator("[data-slot=field-error]")).toHaveText("Kedua kata sandi tidak sama.")
  await again.fill("sandi-baru-e2e-2")
  await save.click()
  await expect(page.getByText("Kata sandi sudah diganti. Semua perangkat sudah dikeluarkan dari akun.")).toBeVisible()
  expect(leaks).toEqual([])
  expect(await signedIn(page)).toBe(401) // this browser as well
  await page.getByRole("link", { name: "Masuk", exact: true }).click()
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Kata sandi").fill("sandi-baru-e2e-2")
  await page.getByRole("button", { name: "Masuk", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()

  // A used link, and one the server does not know (an expired one gets the same answer), offer only a new link.
  for (const dead of [link!, `${APP}/atur-sandi#${"x".repeat(43)}`]) {
    await page.goto(dead)
    await next.fill("sandi-baru-e2e-3")
    await again.fill("sandi-baru-e2e-3")
    await save.click()
    await expect(page.getByRole("alert")).toContainText("tidak berlaku atau sudah dipakai")
    await expect(next).toHaveCount(0)
  }
  await page.getByRole("link", { name: "Minta Tautan Baru" }).click()

  // The way in without changing the password. Signed out first: a signed-in operator is sent home from /masuk/kode.
  await context.clearCookies()
  await page.getByLabel("Email").fill(email)
  await page.getByRole("link", { name: "Masuk dengan Kode Email" }).click()
  await expect(page.getByLabel("Email")).toHaveValue(email)
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await expect(page.getByText("Jika email ini terdaftar")).toBeVisible()
  await context.clearCookies()
  await page.getByLabel("Kode masuk").fill((await lastMail(request, email, "login_code")).code!)
  await page.getByRole("button", { name: "Masuk", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
})
