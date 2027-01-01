import type { ConsoleMessage, Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { createHmac } from "node:crypto"
import { APP, lastMail, opsToken, OWNER, uniqueEmail } from "./helpers"

// DEC-250, layout per DEC-326: every auth route fills 100dvh — no <footer>, no page scroll, the
// form column fits without scrolling inside itself — at 1440×900, 1366×768 and 390×844. The brand mark never carries
// an arrow (it is itself the link to the brand site); the side panel shows from 960px and folds away below it; the
// register flow has a stepper `Langkah n / 3`; a `Lihat` / `Sembunyikan` password pill.
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]

// TASK-739: the account form (and its Turnstile) is Langkah 3 of `/daftar`; a stored browser draft opens the wizard on
// Titik jemput so a test reaches it in one step. Synthetic data; the area is the mock's Dago, Coblong.
const DRAFT = JSON.stringify({
  step: 2,
  businessName: "Gerai Uji",
  slug: "geraiuji",
  slugEdited: false,
  whatsapp: "081234560000",
  sellerEmail: "pemilik@contoh.test",
  picName: "Bu Rina",
  picPhone: "081234560000",
  picPhoneEdited: false,
  street: "Jl. Uji No. 1",
  area: { id: "5fc62f5df8f44b34aa4c0d8c", label: "Dago, Coblong, Kota Bandung, Jawa Barat", postalCode: "40135" },
  postalCode: "40135",
})
async function toAkun(page: Page, query = "") {
  await page.goto(`${APP}/masuk`)
  await page.evaluate((d) => sessionStorage.setItem("gx-daftar-draft", d), DRAFT)
  await page.goto(`${APP}/daftar${query}`)
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
  await expect(page.getByRole("heading", { name: "Akun pemilik" })).toBeVisible()
}

async function fits(page: Page, what: string) {
  await expect(page.locator("footer"), what).toHaveCount(0)
  const m = await page.evaluate(() => {
    const d = document.documentElement
    const main = document.querySelector<HTMLElement>("[data-auth-main]")!
    return { page: d.scrollHeight - innerHeight, wide: d.scrollWidth - d.clientWidth, inner: main.scrollHeight - main.clientHeight }
  })
  expect(m, what).toEqual({ page: 0, wide: 0, inner: 0 })
  await expect(page.locator("main[data-auth-main]"), what).toHaveCount(1)
}

// DEC-327: what each kind of page shows. From 960px `masuk` has its form on the right and the counter with the shutter on
// the left, `daftar` its form on the left and the gerai being built on the right; `owner` is a quiet card alone.
async function stage(page: Page, what: string, kind: "masuk" | "daftar" | "owner") {
  const wide = page.viewportSize()!.width >= 960
  const panel = page.locator("[data-auth-panel]")
  if (kind === "owner") await expect(panel, what).toHaveCount(0)
  else await expect(panel, what)[wide ? "toBeVisible" : "toBeHidden"]()
  await expect(page.locator("[data-auth-visual]"), what).toHaveCount(kind === "masuk" ? 1 : 0)
  await expect(page.locator("[data-auth-preview]"), what).toHaveCount(kind === "daftar" ? 1 : 0)
  if (kind !== "owner" && wide) {
    const [art, form] = await Promise.all([panel.boundingBox(), page.locator("[data-auth-card]").boundingBox()])
    expect(art!.x < form!.x, `${what}: picture left of the form`).toBe(kind === "masuk")
  }
  const mark = page.locator("[data-auth-bar] [data-auth-mark]")
  await expect(mark, what).toBeVisible()
  await expect(mark, what).toContainText("GeraiExpress")
  // The mark is the only way back to the brand site; there is no `Beranda` text link.
  await expect(page.locator("[data-auth-stage]").getByRole("link", { name: "Beranda" }), what).toHaveCount(0)
  if (kind === "owner") expect(await mark.evaluate((el) => el.tagName), what).toBe("DIV")
  else await expect(mark, what).toHaveAttribute("href", APP.replace("app.", ""))
}

/** DEC-326: the title keeps its place between pages, steps and error states. */
const titleTop = async (page: Page) => Math.round((await page.locator("[data-auth-card] h1").boundingBox())!.y)

test("DEC-333, DEC-335: the form stands in the middle of the height that is left; on phones it starts at the top", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "the viewports are set inside this test")
  // Space above the form and below it, between the last visible header part (bar, awning, or strip) and the footer band.
  const gaps = () =>
    page.evaluate(() => {
      const card = document.querySelector("[data-auth-card]")!.getBoundingClientRect()
      const col = document.querySelector("[data-auth-col]")!
      const foot = document.querySelector("[data-auth-foot]")
      const floor = foot && foot.getBoundingClientRect().height > 0 ? foot.getBoundingClientRect().top : innerHeight
      const main = document.querySelector<HTMLElement>("[data-auth-main]")!
      let roof = main.getBoundingClientRect().top
      let sib = col.previousElementSibling
      while (sib) {
        const r = sib.getBoundingClientRect()
        if (r.height > 0) {
          roof = r.bottom
          break
        }
        sib = sib.previousElementSibling
      }
      return { above: Math.round(card.top - roof), below: Math.round(floor - card.bottom), scroll: main.scrollHeight - main.clientHeight }
    })
  const seen: string[] = []
  const sizes = [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 768, height: 1024 },
    { width: 430, height: 932 },
    { width: 390, height: 844 },
    { width: 360, height: 640 },
  ]
  for (const [path, title] of [["/masuk", "Masuk ke Beranda Gerai"], ["/daftar", "Identitas gerai"], [`${OWNER}/masuk`, "Masuk Super Admin"]] as const) {
    for (const size of sizes) {
      await page.setViewportSize(size)
      await page.goto(path.startsWith("http") ? path : `${APP}${path}`)
      await expect(page.locator("[data-auth-card] h1")).toContainText(title)
      const g = await gaps()
      seen.push(`${path} ${size.width}x${size.height} ${JSON.stringify(g)}`)
      // Never against the top while room is left below: the two gaps differ by at most an eighth of the height,
      // for Masuk, Daftar, and the console across all non-360 sizes.
      const phoneApp = size.width < 640 && !path.startsWith("http")
      if (phoneApp) {
        // DEC-335: on phones (< 640 px) the app forms start at the top of the white sheet, at most 40 px under the
        // canopy, so the fields stay above the keyboard and the title does not move between steps.
        expect.soft(g.above, seen.at(-1)).toBeLessThanOrEqual(40)
      } else if (g.below > 24 && size.height >= 720) {
        expect.soft(Math.abs(g.above - g.below), seen.at(-1)).toBeLessThanOrEqual(size.height / 8)
      }
      expect.soft(g.above, seen.at(-1)).toBeGreaterThanOrEqual(0)
      // Where the page fitted before (and now also 1280x720), it fits with zero scroll.
      if (size.height >= 720) expect.soft(g.scroll, seen.at(-1)).toBe(0)
    }
  }
  // DEC-339 ("Lembar Selesai"): at 390x844, /masuk and /masuk/kode close the white sheet within 40 px under the last
  // visible button and keep [data-auth-foot] anchored at the bottom of the viewport.
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [path, title] of [["/masuk", "Masuk ke Beranda Gerai"], ["/masuk/kode", "Masuk dengan Kode Email"]] as const) {
    await page.goto(`${APP}${path}`)
    await expect(page.locator("[data-auth-card] h1")).toContainText(title)
    const sheet = await page.evaluate(() => {
      const col = document.querySelector("[data-auth-col]")!.getBoundingClientRect()
      const foot = document.querySelector("[data-auth-foot]")!.getBoundingClientRect()
      const actions = [...document.querySelectorAll<HTMLElement>("[data-auth-card] button, [data-auth-card] a")].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
      const lastActionBottom = Math.max(...actions.map((el) => el.getBoundingClientRect().bottom))
      return {
        belowLastButton: Math.round(col.bottom - lastActionBottom),
        footBottomGap: Math.round(innerHeight - foot.bottom),
      }
    })
    expect.soft(sheet.belowLastButton, `${path} 390x844 sheet below last button`).toBeGreaterThanOrEqual(0)
    expect.soft(sheet.belowLastButton, `${path} 390x844 sheet below last button`).toBeLessThanOrEqual(40)
    expect.soft(sheet.footBottomGap, `${path} 390x844 foot bottom gap`).toBeLessThanOrEqual(1)
    // The open keyboard ends the frame; the field under the finger must not move with it.
    const field = () => page.getByLabel("Email").evaluate((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round) })
    const framed = await field()
    await page.evaluate(() => document.documentElement.setAttribute("data-keyboard", ""))
    expect.soft(await field(), `${path} 390x844 email field with the keyboard open`).toEqual(framed)
    await page.evaluate(() => document.documentElement.removeAttribute("data-keyboard"))
  }
  // Daftar step 1 title stays steady when toggling `Ubah` or triggering a field error.
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(`${APP}/masuk`)
  await page.evaluate(() => sessionStorage.clear())
  await page.goto(`${APP}/daftar`)
  await expect(page.getByRole("heading", { name: "Identitas gerai" })).toBeVisible()
  const s1Top = await titleTop(page)
  await page.getByRole("button", { name: "Ubah" }).click()
  await expect(page.getByLabel("Alamat situs gerai")).toBeVisible()
  expect(await titleTop(page), "daftar step 1 h1 after opening Ubah").toBe(s1Top)
  await page.getByRole("button", { name: "Ubah" }).click()
  await page.getByLabel("Nama gerai").fill("Gerai Berkah")
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  await page.getByRole("button", { name: "Lanjut ke Titik Jemput" }).click()
  await expect(page.getByText("Masukkan alamat email yang valid.")).toBeVisible()
  expect(await titleTop(page), "daftar step 1 h1 after field error").toBe(s1Top)
  await fits(page, "Identitas gerai error 1280x720")

  // All remaining Daftar steps fit across key sizes including 1280x720 (and Titik jemput with one field error).
  for (const size of [{ width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 768, height: 1024 }, { width: 430, height: 932 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size)
    await page.goto(`${APP}/masuk`)
    await page.evaluate((d) => sessionStorage.setItem("gx-daftar-draft", d), DRAFT)
    await page.goto(`${APP}/daftar`)
    await expect(page.getByRole("heading", { name: "Titik jemput" })).toBeVisible()
    await fits(page, `Titik jemput ${size.width}x${size.height}`)
    if (size.height === 720 || size.height === 844) {
      await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
      await expect(page.getByText("Centang persetujuan ini untuk melanjutkan.")).toBeVisible()
      await fits(page, `Titik jemput with error ${size.width}x${size.height}`)
    }
    await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
    await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
    await expect(page.getByRole("heading", { name: "Akun pemilik" })).toBeVisible()
    await fits(page, `Akun pemilik ${size.width}x${size.height}`)
    await page.evaluate(() => sessionStorage.clear())
  }
})

test("DEC-250: split-studio masuk (app + owner), daftar Langkah 1 / 3 — tanpa panah di logo, tanpa footer, tanpa scroll di 1440, 1366 dan 390", async ({ page, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "the three viewports are set inside this test")
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  // `/daftar` asks `/auth/me` once (Sol R1 session guard); only Chromium's exact `Failed to load resource … status of 401` line for an anonymous visitor is expected (Sol R2–R4).
  // The only other expected resource errors are this test's own stubs: the `503` of the `Coba lagi` case and the
  // aborted application request that captures the submitted kode pos.
  const expectedResourceError = (m: ConsoleMessage) =>
    (m.location().url.endsWith("/api/app/auth/me") && /^Failed to load resource: the server responded with a status of 401(?: \(|$)/.test(m.text())) ||
    (/\/api\/app\/onboarding\/areas\?q=dago$/.test(m.location().url) && /^Failed to load resource: the server responded with a status of 503(?: \(|$)/.test(m.text())) ||
    (m.location().url.endsWith("/api/app/onboarding/application") && m.text() === "Failed to load resource: net::ERR_FAILED") ||
    // Home asks `/workspace` for an applicant without a gerai and is answered 403 `NO_MEMBERSHIP` on its way to Status
    // Pendaftaran, as after any sign-in of such an account; the signed-in visit to /masuk below takes that way.
    (m.location().url.endsWith("/api/app/workspace") && /^Failed to load resource: the server responded with a status of 403(?: \(|$)/.test(m.text()))
  page.on("console", (m) => m.type() === "error" && !expectedResourceError(m) && errors.push(`${m.text()} @ ${m.location().url}`))

  for (const size of SIZES) {
    await page.setViewportSize(size)
    const at = `${size.width}x${size.height}`
    await page.goto(`${APP}/masuk`)
    await expect(page.getByRole("heading", { name: "Masuk ke Beranda Gerai" })).toBeVisible()
    await fits(page, `app /masuk ${at}`)
    await stage(page, `app /masuk ${at}`, "masuk")
    // DEC-282: no tab switcher; the page links sit under the form.
    await expect(page.locator("[data-auth-switch]")).toHaveCount(0)
    await expect(page.locator("[data-auth-help]").getByRole("link", { name: "Daftar Sekarang" })).toHaveAttribute("href", "/daftar")
    await expect(page.locator("[data-auth-stage]")).toHaveAttribute("data-auth-mode", "masuk")
    const top = await titleTop(page)
    // An error may push the fields, never the title; the other sign-in pages share its place.
    await page.getByRole("button", { name: "Masuk", exact: true }).click()
    await expect(page.getByText("Kata sandi wajib diisi.")).toBeVisible()
    expect(await titleTop(page), at).toBe(top)
    await fits(page, `app /masuk with errors ${at}`)
    // `Lupa kata sandi?` sits on the label row: clear of the label and of the input.
    const [forgot, label, field] = await Promise.all([page.getByRole("link", { name: "Lupa kata sandi?" }).boundingBox(), page.getByText("Kata sandi", { exact: true }).boundingBox(), page.getByLabel("Kata sandi").boundingBox()])
    expect(forgot!.x, at).toBeGreaterThan(label!.x + 80)
    expect(forgot!.y + forgot!.height, at).toBeLessThanOrEqual(field!.y + 1)
    for (const path of ["/masuk/kode", "/lupa-sandi"]) {
      await page.goto(`${APP}${path}`)
      await expect(page.locator("[data-auth-card] h1")).toBeVisible()
      expect(await titleTop(page), `${path} ${at}`).toBe(top)
      await fits(page, `${path} ${at}`)
      await stage(page, `${path} ${at}`, "masuk")
    }
    await page.goto(`${OWNER}/masuk`)
    await expect(page.getByRole("heading", { name: "Masuk Super Admin" })).toBeVisible()
    await fits(page, `owner /masuk ${at}`)
    await stage(page, `owner /masuk ${at}`, "owner")
    await expect(page.locator("[data-auth-stage]")).toHaveAttribute("data-auth-mode", "masuk")
    await expect(page.locator("[data-auth-reassurance]")).toContainText("Konsol internal GeraiExpress")
    await page.goto(`${APP}/daftar`)
    await expect(page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')).toHaveText("1 · Gerai")
    await expect(page.locator("[data-wizard]")).toContainText("Langkah 1 / 3")
    await expect(page.locator("[data-auth-switch]")).toHaveCount(0)
    await expect(page.locator("[data-auth-help]").getByRole("link", { name: "Masuk", exact: true })).toHaveAttribute("href", "/masuk")
    await fits(page, `/daftar ${at}`)
    await stage(page, `/daftar ${at}`, "daftar")
    if (size.width >= 960) await expect(page.locator("[data-auth-slug]")).toHaveText("namagerai.geraimitra.com")
  }

  // Password toggle: a real button, pressed state, the value never changes.
  await page.goto(`${APP}/masuk`)
  const pw = page.getByLabel("Kata sandi")
  await pw.fill("rahasia-123")
  const toggle = page.getByRole("button", { name: "Lihat" })
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await toggle.click()
  await expect(pw).toHaveAttribute("type", "text")
  await expect(page.getByRole("button", { name: "Sembunyikan" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Sembunyikan" }).click()
  await expect(pw).toHaveAttribute("type", "password")
  await expect(pw).toHaveValue("rahasia-123")

  // TASK-739: signed out, the wizard starts with the gerai; the account (email + OTP) is the last step.
  await page.setViewportSize(SIZES[1]!)
  await page.goto(`${APP}/daftar`)
  await expect(page.getByRole("heading", { name: "Identitas gerai" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Kembali" })).toHaveCount(0)
  // Live domain pill: the address follows the name, the studio panel mirrors it, `Ubah` opens the editor.
  const pill = page.locator("[data-domain-pill]")
  await expect(pill).toContainText("namagerai.geraimitra.com")
  await expect(page.getByLabel("Alamat situs gerai")).toHaveCount(0)
  await page.getByLabel("Nama gerai").fill("Gerai Berkah Jaya")
  await expect(pill).toContainText("geraiberkahjaya.geraimitra.com")
  await expect(pill).toContainText("Otomatis")
  await expect(page.locator("[data-auth-slug]")).toHaveText("geraiberkahjaya.geraimitra.com")
  await expect(page.locator("[data-auth-preview]")).toContainText("Gerai Berkah Jaya")
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await fits(page, `langkah 1 ${size.width}x${size.height}`)
  }
  await pill.getByRole("button", { name: "Ubah" }).click()
  await expect(pill.getByRole("button", { name: "Ubah" })).toHaveAttribute("aria-expanded", "true")
  await page.getByLabel("Alamat situs gerai").fill("berkah-jaya-1")
  await expect(pill).toContainText("berkah-jaya-1.geraimitra.com")
  await expect(pill).toContainText("Diubah manual")
  await fits(page, "langkah 1 with the slug editor 390x844")
  await page.setViewportSize(SIZES[1]!)
  await expect(page.locator("[data-auth-slug]")).toHaveText("berkah-jaya-1.geraimitra.com")
  await page.getByLabel("Nama gerai").fill("Toko Uji Satu")
  await expect(pill).toContainText("berkah-jaya-1.geraimitra.com")
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  const seller1 = `seller-${Date.now().toString(36)}@contoh.test`
  await page.getByLabel("Email untuk akun Mengantar").fill(seller1)
  await page.getByRole("button", { name: "Lanjut ke Titik Jemput" }).click()
  await expect(page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')).toHaveText("2 · Titik Jemput")
  await expect(page.locator("[data-wizard]")).toContainText("Langkah 2 / 3")
  await expect(page.getByLabel("HP kontak jemput")).toHaveValue("081234560000")
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await fits(page, `langkah 2 ${size.width}x${size.height}`)
  }
  // TASK-741: the pickup address is two fields — Kecamatan, then Kelurahan / desa, which opens by itself on the
  // kelurahan of that kecamatan with their kode pos. The kelurahan is always picked; results never grow the desktop page.
  const area = page.getByRole("combobox", { name: "Kecamatan" })
  const kel = page.getByRole("combobox", { name: "Kelurahan / desa" })
  const list = page.getByRole("listbox", { name: "Hasil pencarian kecamatan" })
  const subList = page.getByRole("listbox", { name: /^Kelurahan di Kec\./ })
  const postalText = (code: string) => page.getByText(new RegExp(`Kode pos ${code}`))
  const postal = page.getByLabel(/^Kode pos$/)
  const next = page.getByRole("button", { name: "Lanjut ke Akun" })
  // DEC-326: the action stays pressable and names what is missing; nothing moves on without area and consent.
  await next.click()
  await expect(page.getByText("Pilih kecamatan, lalu kelurahan titik jemput.")).toBeVisible()
  await expect(page.getByText("Centang persetujuan ini untuk melanjutkan.")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Titik jemput kurir" })).toBeVisible()
  await expect(postal).toHaveCount(0)
  await expect(kel).toHaveCount(0)
  await area.fill("coblong")
  await expect(list.getByRole("option").first()).toBeVisible()
  // DEC-260 (TASK-724): on phones the results sit in the page flow right under the field, no layer.
  if (page.viewportSize()!.width < 768) {
    await expect(page.locator("[data-slot=combobox-content]")).toHaveCount(0)
    expect((await list.boundingBox())!.y).toBeGreaterThanOrEqual((await area.boundingBox())!.y + (await area.boundingBox())!.height)
  }
  // In-flow results may lengthen the phone page (the page scrolls, nothing is clipped); no sideways overflow.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  // Keyboard: Escape closes, ↓ reopens with the first kecamatan highlighted, Enter picks it.
  await area.press("Escape")
  await expect(list).toBeHidden()
  await area.press("ArrowDown")
  await expect(list).toBeVisible()
  await expect(list.getByRole("option").first()).toHaveAttribute("data-highlighted", "")
  await area.press("Enter")
  await expect(area).toHaveValue(/Kec\. Coblong/)
  await expect(kel).toBeFocused()
  await expect(subList).toBeVisible()
  await expect(postalText("40135")).toHaveCount(0)
  // A kecamatan alone is not an area: with consent given, the next step stays locked until a kelurahan is picked.
  await kel.press("Escape")
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await expect(page.getByText("Centang persetujuan ini untuk melanjutkan.")).toHaveCount(0)
  await next.click()
  await expect(page.getByText("Pilih kecamatan, lalu kelurahan titik jemput.")).toBeVisible()
  await kel.focus()
  await kel.press("ArrowDown")
  await subList.getByRole("option", { name: /Dago/i }).click()
  await expect(subList).toBeHidden()
  await expect(kel).toHaveValue(/Dago/i)
  await expect(postalText("40135")).toBeVisible()
  await expect(page.getByText("Pilih kecamatan, lalu kelurahan titik jemput.")).toHaveCount(0)
  // A new kecamatan drops the kelurahan and its kode pos; each kelurahan is listed with its own kode pos.
  await area.fill("sukodono")
  await expect(kel).toHaveCount(0)
  await expect(postalText("40135")).toHaveCount(0)
  await list.getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
  await expect(subList.getByRole("option", { name: /Panjunan.*61216/ })).toBeVisible()
  await subList.getByRole("option", { name: /Panjunan/i }).click()
  await expect(postalText("61216")).toBeVisible()
  // Typing in the kelurahan field narrows the list and replaces the choice.
  await kel.fill("bangsri")
  await subList.getByRole("option", { name: /Bangsri/i }).click()
  await expect(kel).toHaveValue(/Bangsri/i)
  await expect(postalText("61258")).toBeVisible()
  // Focus leaving the kecamatan field without a choice closes its list.
  await area.fill("coblong")
  await expect(list).toBeVisible()
  await page.keyboard.press("Tab")
  await expect(list).toBeHidden()
  await area.fill("coblon")
  await area.press("g")
  await list.getByRole("option").first().click()
  await subList.getByRole("option", { name: /Dago/i }).click()
  await expect(postalText("40135")).toBeVisible()
  // Sol R1: the consent names the exact Mengantar email, and changing that email clears the consent.
  await expect(page.locator("[data-seller-email]")).toHaveText(seller1)
  // Partner docs ("What Mengantar expects from you"): the gerai agrees to Mengantar's own terms, so both are linked.
  await expect(page.getByRole("link", { name: "Syarat & Ketentuan" })).toHaveAttribute("href", "https://www.mengantar.com/terms/")
  await expect(page.getByRole("link", { name: "Kebijakan Privasi Mengantar" })).toHaveAttribute("href", "https://www.mengantar.com/privacy-policy/")
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await page.getByRole("button", { name: "Kembali" }).click()
  await expect(page.getByLabel("Nama gerai")).toHaveValue("Toko Uji Satu")
  const seller2 = `seller2-${Date.now().toString(36)}@contoh.test`
  await page.getByLabel("Email untuk akun Mengantar").fill(seller2)
  // Sol R1: HP kontak jemput follows a corrected WhatsApp gerai while untouched …
  await page.getByLabel("WhatsApp gerai").fill("081234569999")
  await page.getByRole("button", { name: "Lanjut ke Titik Jemput" }).click()
  await expect(page.locator("[data-seller-email]")).toHaveText(seller2)
  await expect(page.getByRole("checkbox", { name: /akun seller Mengantar/ })).not.toBeChecked()
  await expect(page.getByLabel("HP kontak jemput")).toHaveValue("081234569999")
  // … and keeps the applicant's own number once edited.
  await page.getByLabel("HP kontak jemput").fill("081200000001")
  await page.getByRole("button", { name: "Kembali" }).click()
  await page.getByLabel("WhatsApp gerai").fill("081234567777")
  await page.getByRole("button", { name: "Lanjut ke Titik Jemput" }).click()
  await expect(page.getByLabel("HP kontak jemput")).toHaveValue("081200000001")
  // Below 3 characters the old results are dropped: an arrow key opens nothing.
  await area.fill("coblong")
  await expect(list).toBeVisible()
  await area.fill("co")
  await area.press("ArrowDown")
  await expect(list).toBeHidden()
  // A failed search offers `Coba lagi` for the same text (the old form's retry), and the retry shows the results.
  let fails = 1
  await page.route("**/api/app/onboarding/areas?q=dago*", (route) =>
    fails-- > 0
      ? route.fulfill({ status: 503, json: { ok: false, error: { code: "AREA_SEARCH_FAILED", message: "Pencarian wilayah sedang bermasalah. Coba lagi sebentar lagi." } } })
      : route.continue(),
  )
  await area.fill("dago")
  // The error and its `Coba lagi` are the field's own help line (no layer covers it, DEC-260).
  await expect(page.getByText("Pencarian wilayah sedang bermasalah. Coba lagi sebentar lagi.")).toBeVisible()
  await expect(area).toHaveAttribute("aria-invalid", "true")
  await page.getByRole("button", { name: "Coba lagi" }).click()
  // TASK-741: the kecamatan field lists kecamatan only (Dago is a kelurahan of Coblong).
  await expect(list.getByRole("option", { name: /Kec\. Coblong/ }).first()).toBeVisible()
  await expect(area).toHaveValue("dago")
  await page.unroute("**/api/app/onboarding/areas?q=dago*")
  await area.press("Escape")
  // Results belong to the exact query: while `tebet` is still pending the `coblong` options are gone and ArrowDown +
  // Enter picks nothing; the `tebet` results show once the request completes.
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/onboarding/areas?q=tebet*", async (route) => {
    await gate
    await route.continue()
  })
  await area.fill("coblong")
  await expect(list).toBeVisible()
  await area.fill("tebet")
  await expect(list).toBeHidden()
  await area.press("ArrowDown")
  await area.press("Enter")
  await expect(postal).toHaveCount(0)
  release()
  await expect(list.getByRole("option", { name: /Tebet/ }).first()).toBeVisible()
  await page.unroute("**/api/app/onboarding/areas?q=tebet*")
  await area.press("ArrowDown")
  await area.press("Enter")
  await expect(postal).toHaveCount(0)
  await page.getByRole("listbox", { name: /^Kelurahan di Kec\./ }).getByRole("option").first().click()
  await expect(page.getByText(/Kode pos \d{5}/)).toBeVisible()
  await page.getByRole("button", { name: "Ubah kode pos" }).click()
  await expect(postal).toHaveValue(/^\d{5}$/)
  const areaCode = await postal.inputValue()
  // A typed kode pos that is not 5 digits is refused before the account step.
  await postal.fill("128")
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
  await expect(page.getByText("Kode pos harus 5 angka.")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Titik jemput kurir" })).toBeVisible()
  await postal.fill("")
  await page.getByLabel("Alamat lengkap titik jemput").fill("Jl. Uji No. 1")
  await page.getByLabel("Nama kontak jemput").fill("Bu Rina")
  await page.getByRole("button", { name: "Lanjut ke Akun" }).click()
  // Langkah 3 / 3: email defaults to the Mengantar email, name to the pickup contact.
  await expect(page.getByRole("list", { name: "Tahap pendaftaran" }).locator('[aria-current="step"]')).toHaveText("3 · Akun")
  await expect(page.locator("[data-wizard]")).toContainText("Langkah 3 / 3")
  // The step 1 email is not asked again: a filled row with `Ganti` opens the field.
  await expect(page.locator("[data-email-row]")).toContainText(seller2)
  await expect(page.getByLabel("Email")).toHaveCount(0)
  await expect(page.getByLabel("Nama lengkap")).toHaveValue("Bu Rina")
  const email = uniqueEmail("e2e-248")
  await page.locator("[data-email-row]").getByRole("button", { name: "Ganti" }).click()
  await expect(page.getByLabel("Email")).toHaveValue(seller2)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Kata sandi").fill("pemilik-e2e-kuat-1")
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await fits(page, `langkah 3 ${size.width}x${size.height}`)
  }
  await page.setViewportSize(SIZES[1]!)
  // OTP sub-state: quiet `Ganti email` / `Kirim ulang`, no green alert box.
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await expect(page.getByText(`Kode dikirim ke ${email}. Berlaku 10 menit.`)).toBeVisible()
  await expect(page.getByRole("button", { name: "Ganti email" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Kirim ulang" })).toBeVisible()
  await expect(page.getByRole("status")).toHaveCount(0)
  await fits(page, "otp 1366x768")
  // `Kembali` beside the action returns from the OTP to the account form (nothing lost); a fresh code continues.
  await page.getByRole("button", { name: "Kembali" }).click()
  await expect(page.getByLabel("Email")).toHaveValue(email)
  await expect(page.getByLabel("Kata sandi")).toHaveValue("pemilik-e2e-kuat-1")
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await expect(page.getByText(`Kode dikirim ke ${email}. Berlaku 10 menit.`)).toBeVisible()
  await page.getByLabel("Kode verifikasi").fill((await lastMail(request, email, "signup_otp")).code!)
  // An emptied kode pos sends the area's own code (empty is only for areas Mengantar has no code for).
  // The body is read inside the handler, so the request is aborted before the route is removed (no race).
  const sent = new Promise<{ sellerEmail: string; outlet: { postalCode: string | null } }>((resolve) =>
    void page.route("**/api/app/onboarding/application", async (route) => {
      const body = route.request().postDataJSON() as { sellerEmail: string; outlet: { postalCode: string | null } }
      await route.abort()
      resolve(body)
    }),
  )
  await page.getByRole("button", { name: "Verifikasi & Daftarkan" }).click()
  // The login email was changed in step 3: the seller account is not made on the step 1 address unasked.
  const choice = page.locator("[data-email-choice]")
  await expect(choice.getByRole("button", { name: `Tetap ${seller2}` })).toBeVisible()
  await fits(page, "pilih email 1366x768")
  await choice.getByRole("button", { name: `Pakai ${email}` }).click()
  await expect(choice).toHaveCount(0)
  await expect(page.locator("[data-seller-email]")).toHaveText(email)
  await expect(page.getByRole("checkbox", { name: /akun seller Mengantar/ })).not.toBeChecked()
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  await page.getByRole("button", { name: "Daftarkan Gerai" }).click()
  const body = await sent
  expect(body.sellerEmail).toBe(email)
  expect(body.outlet.postalCode).toBe(areaCode)
  await page.unroute("**/api/app/onboarding/application")
  // The account exists although the application did not arrive: back on Titik jemput, signed in, two steps left.
  await expect(page.getByRole("heading", { name: "Titik jemput kurir" })).toBeVisible()
  await expect(page.locator("[data-wizard]")).toContainText("Langkah 2 / 2")
  await expect(page.getByRole("button", { name: "Daftarkan Gerai" })).toBeVisible()
  // Sol R1 (P1): from /masuk the applicant gets back to /daftar with the draft, and a typed /daftar-akun does the same.
  // A signed-in applicant sees no `Sudah punya akun? Masuk` (DEC-282).
  await expect(page.locator("[data-auth-help]")).toHaveCount(0)
  // Signed in, /masuk no longer shows the form: it goes home, which is Status Pendaftaran for an applicant, and
  // `Daftarkan gerai` there leads back to the draft.
  await page.goto(`${APP}/masuk`)
  await expect(page.getByRole("heading", { name: "Status Pendaftaran" })).toBeVisible()
  await page.getByRole("link", { name: "Daftarkan gerai" }).click()
  await expect(page).toHaveURL(/\/daftar$/)
  await expect(page.getByRole("heading", { name: "Titik jemput kurir" })).toBeVisible()
  await page.goto(`${APP}/daftar-akun`)
  await expect(page).toHaveURL(/\/daftar$/)
  await expect(page.getByLabel("Alamat lengkap titik jemput")).toHaveValue("Jl. Uji No. 1")
  // Sol R1 (supervisor pre-review): on a short viewport (`1280×560`), the form scrolls inside the centre column only;
  // Kecamatan, Alamat lengkap, and `Daftarkan Gerai` stay reachable, and the page itself never scrolls.
  await page.setViewportSize({ width: 1280, height: 560 })
  for (const target of [area, page.getByLabel("Alamat lengkap titik jemput"), page.getByRole("button", { name: "Daftarkan Gerai" })]) {
    await target.scrollIntoViewIfNeeded()
    await expect(target).toBeInViewport()
  }
  const short = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("[data-auth-main]")!
    return { page: document.documentElement.scrollHeight - innerHeight, inner: main.scrollHeight - main.clientHeight, top: main.scrollTop }
  })
  expect(short.page).toBe(0)
  expect(short.inner).toBeGreaterThan(0)
  expect(short.top).toBeGreaterThan(0)
  await expect(page.locator("footer")).toHaveCount(0)
  expect(errors).toEqual([])
})

// TASK-717: a rejected application prefills Titik Jemput as one area + kode pos pair, and a prefill that arrives after the
// applicant already picked an area never overwrites it (codex R2).
test("TASK-717: rejected application prefill fills the area once and never overwrites a newer choice", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "one viewport is enough for the data flow")
  const email = uniqueEmail("e2e-717-prefill")
  const api = context.request
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Bu Ulang", password: "ulang-e2e-kuat-717" } })
  const rejected = {
    ok: true,
    data: {
      application: {
        state: "rejected",
        business_name: "Gerai Ulang",
        slug: "gerai-ulang",
        decision_reason: "Alamat titik jemput kurang jelas.",
        contact_whatsapp: "081234560000",
        seller_email: "ulang@contoh.test",
        outlet: { picName: "Bu Ulang", picPhone: "081234560000", areaId: "5fc62f5df8f44b34aa4c0d8c", areaLabel: "Dago, Coblong, Kota Bandung, Jawa Barat", streetAddress: "Jl. Contoh 1", postalCode: "40135" },
      },
    },
  }
  const kel = page.getByRole("combobox", { name: "Kelurahan / desa" })
  const postal = page.getByLabel(/^Kode pos$/)
  const toStep3 = () => page.getByRole("button", { name: "Lanjut ke Titik Jemput" }).click()

  await page.route("**/api/app/onboarding/status", (route) => route.fulfill({ json: rejected }))
  await page.goto(`${APP}/daftar`)
  await expect(page.getByText(/Alamat titik jemput kurang jelas\./)).toBeVisible()
  await expect(page.getByLabel("Nama gerai")).toHaveValue("Gerai Ulang")
  await toStep3()
  await expect(kel).toHaveValue(/Dago/i)
  await expect(page.getByText(/Kode pos 40135/)).toBeVisible()
  // The stored code may be an old override: emptied, it is not resent as the area's code (codex R3).
  await page.getByRole("button", { name: "Ubah kode pos" }).click()
  await expect(postal).toHaveValue("40135")
  await postal.fill("")
  await page.getByRole("checkbox", { name: /akun seller Mengantar/ }).check()
  const sent = page.waitForRequest("**/api/app/onboarding/application")
  await page.route("**/api/app/onboarding/application", (route) => route.abort())
  await page.getByRole("button", { name: "Daftarkan Gerai" }).click()
  expect((await sent).postDataJSON().outlet.postalCode).toBeNull()
  await page.unroute("**/api/app/onboarding/application")
  await page.unroute("**/api/app/onboarding/status")

  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  await page.route("**/api/app/onboarding/status", async (route) => {
    await gate
    await route.fulfill({ json: rejected })
  })
  // A new visit starts clean (the browser draft lives in this tab's session storage).
  await page.evaluate(() => sessionStorage.clear())
  await page.goto(`${APP}/daftar`)
  await page.getByLabel("Nama gerai").fill("Gerai Baru")
  await page.getByLabel("WhatsApp gerai").fill("081234561111")
  await page.getByLabel("Email untuk akun Mengantar").fill("baru@contoh.test")
  await toStep3()
  await page.getByRole("combobox", { name: "Kecamatan" }).fill("sukodono")
  await page.getByRole("listbox", { name: "Hasil pencarian kecamatan" }).getByRole("option", { name: /Kec\. Sukodono.*Sidoarjo/i }).click()
  await page.getByRole("listbox", { name: /^Kelurahan di Kec\. Sukodono/ }).getByRole("option", { name: /Panjunan/i }).click()
  await expect(page.getByText(/Kode pos 61216/)).toBeVisible()
  release()
  await expect(page.getByText(/Alamat titik jemput kurang jelas\./)).toBeVisible()
  await expect(kel).toHaveValue(/Panjunan/i)
  await expect(page.getByText(/Kode pos 61216/)).toBeVisible()
  await page.unroute("**/api/app/onboarding/status")
})

// DEC-250 (AUTH-MINIMALIST-STEP-UX-SPEC §1.3): with a real challenge configured the widget renders with
// `appearance: "interaction-only"`, `size: "flexible"`, `theme: "light"` — no reserved 65px box; a one-line security status
// goes from pending to verified, and only a visitor Cloudflare must challenge sees a full-width widget. Config and widget
// are stubbed (no third-party call).
test("DEC-250: Turnstile interaction-only tanpa kotak kosong, status keamanan, tantangan melebar penuh, retry", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "the three viewports are set inside this test")
  await page.route("**/api/app/auth/config", (r) => r.fulfill({ json: { ok: true, data: { turnstileSiteKey: "0x4AAAAAAA-e2e-stub" } } }))
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      // interaction-only: a passing visitor gets an invisible 0px widget; `?challenge=1` asks for interaction at once
      // (a focusable button), `?challenge=late` passes first and asks on the next reset.
      body:
        'window.__tsResets=0;window.__tsRenders=0;var q=location.search;function paint(el,o,ask){el.innerHTML="";var d=document.createElement("div");d.setAttribute("data-size",o.size);d.style.width="100%";d.style.height=ask?"65px":"0px";if(ask){var b=document.createElement("button");b.type="button";b.textContent="Verifikasi manusia";d.appendChild(b)}el.appendChild(d)}window.turnstile={render:function(el,o){window.__tsRenders++;window.__tsOpts=o;window.__tsEl=el;var ask=q.indexOf("challenge=1")>=0;setTimeout(function(){paint(el,o,ask);if(!ask)o.callback("stub-token")},1200);return "w1"},reset:function(){window.__tsResets++;var late=q.indexOf("challenge=late")>=0;setTimeout(function(){paint(window.__tsEl,window.__tsOpts,late);if(!late)window.__tsOpts.callback("stub-token-2")},late?0:1200)},remove:function(){}}',
    }),
  )
  for (const path of ["/masuk", "/daftar"]) {
    for (const size of SIZES) {
      await page.setViewportSize(size)
      if (path === "/masuk") await page.goto(`${APP}${path}`)
      else await toAkun(page)
      const at = `${path} ${size.width}x${size.height}`
      const status = page.locator("[data-security-status]")
      const submit = page.getByRole("button", { name: path === "/masuk" ? "Masuk" : "Kirim Kode", exact: true })
      await expect(status, at).toHaveAttribute("data-state", "pending")
      await expect(status, at).toContainText("Memverifikasi koneksi aman…")
      await expect(submit, at).toBeDisabled()
      // Measure after the 220ms entrance (a transform) has settled, while the widget is still loading.
      await page.locator("[data-auth-col]").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      await expect(status, at).toHaveAttribute("data-state", "pending")
      const before = (await submit.boundingBox())!.y
      await expect(status, at).toHaveAttribute("data-state", "ok")
      await expect(status, at).toContainText("Koneksi aman terverifikasi")
      await expect(submit, at).toBeEnabled()
      const opts = await page.evaluate(() => (window as unknown as { __tsOpts: Record<string, unknown> }).__tsOpts)
      expect({ appearance: opts.appearance, size: opts.size, theme: opts.theme }, at).toEqual({ appearance: "interaction-only", size: "flexible", theme: "light" })
      // No empty box and no extra gap for a passing visitor: the silent widget moves the action 0px (Sol R1).
      await expect(page.locator("[data-turnstile-slot] [data-size]"), at).toHaveCount(1)
      expect(Math.round((await page.locator("[data-turnstile-slot]").boundingBox())?.height ?? 0), at).toBe(0)
      expect((await submit.boundingBox())!.y, at).toBe(before)
      const silent = (await page.locator("[data-turnstile-slot]").boundingBox())!
      expect(Math.round((await submit.boundingBox())!.y - (silent.y + silent.height)), `${at} silent gap`).toBe(0)
      await fits(page, `${at} with widget`)
    }
  }
  // A challenged visitor: the widget takes the full card width; the page still never scrolls.
  await page.setViewportSize(SIZES[2]!)
  await page.goto(`${APP}/masuk?challenge=1`)
  const slot = page.locator("[data-turnstile-slot]")
  await expect(slot.locator("[data-size]")).toHaveAttribute("data-size", "flexible")
  const [s, f] = [(await slot.boundingBox())!, (await page.getByLabel("Email").boundingBox())!]
  expect(Math.round(s.height)).toBe(65)
  expect(Math.round(s.width)).toBe(Math.round(f.width))
  const masukBtn = (await page.getByRole("button", { name: "Masuk", exact: true }).boundingBox())!
  expect(Math.round(masukBtn.y - (s.y + s.height))).toBe(16)
  await expect(page.locator("[data-security-status]")).toHaveAttribute("data-state", "pending")
  await expect(page.locator("[data-security-status]")).toContainText("Centang kotak di atas untuk melanjutkan.")
  await fits(page, "/masuk challenged 390x844")
  // Langkah 3 challenged: the full-width check sits 16px above `Kirim Kode`, the status below it, and Tab reaches the
  // challenge right after the last field (DOM order = screen order, Sol R1).
  await toAkun(page, "?challenge=1")
  await expect(page.getByRole("button", { name: "Verifikasi manusia" })).toBeVisible()
  const slotBox = (await page.locator("[data-turnstile-slot]").boundingBox())!
  const kirim = (await page.getByRole("button", { name: "Kirim Kode" }).boundingBox())!
  expect(Math.round(slotBox.height)).toBe(65)
  expect(Math.round(kirim.y - (slotBox.y + slotBox.height))).toBe(16)
  expect((await page.locator("[data-security-status]").boundingBox())!.y).toBeGreaterThan(kirim.y)
  await fits(page, "/daftar langkah 3 challenged 390x844")
  await page.getByRole("button", { name: "Lihat" }).focus()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "Verifikasi manusia" })).toBeFocused()
  // Email → OTP keeps the one widget (never re-rendered); when the next reset asks for interaction, the challenge sits
  // between the code and `Verifikasi`, in Tab order too.
  await page.route("**/api/app/auth/signup/request", (r) => r.fulfill({ json: { ok: true, data: { otpId: "otp-e2e-stub" } } }))
  await toAkun(page, "?challenge=late")
  await page.locator("[data-email-row]").getByRole("button", { name: "Ganti" }).click()
  await page.getByLabel("Email").fill(uniqueEmail("e2e-250-otp"))
  await page.getByLabel("Kata sandi").fill("pemilik-e2e-kuat-1")
  await expect(page.getByRole("button", { name: "Kirim Kode" })).toBeEnabled()
  await page.getByRole("button", { name: "Kirim Kode" }).click()
  await page.getByLabel("Kode verifikasi").fill("123456")
  await expect(page.getByRole("button", { name: "Verifikasi manusia" })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __tsRenders: number }).__tsRenders)).toBe(1)
  const otpSlot = (await page.locator("[data-turnstile-slot]").boundingBox())!
  const verif = (await page.getByRole("button", { name: "Verifikasi & Daftarkan", exact: true }).boundingBox())!
  expect(Math.round(verif.y - (otpSlot.y + otpSlot.height))).toBe(16)
  await page.getByLabel("Kode verifikasi").focus()
  for (const next of ["Verifikasi manusia", "Kembali", "Verifikasi & Daftarkan", "Ganti email"]) {
    await page.keyboard.press("Tab")
    await expect(page.getByRole("button", { name: next, exact: true })).toBeFocused()
  }
  await expect(page.getByRole("button", { name: "Kirim ulang" })).toBeDisabled()
  // A widget error in the code step explains why resending waits, never asks for a reload (it would lose the code).
  await page.evaluate(() => (window as unknown as { __tsOpts: Record<string, () => void> }).__tsOpts["error-callback"]!())
  await expect(page.getByText(/kode belum bisa dikirim ulang/)).toBeVisible()
  await expect(page.getByText(/Muat ulang halaman/)).toHaveCount(0)
  await page.unroute("**/api/app/auth/signup/request")
  // Widget-enabled retry: a failed sign-in resets the widget; `Masuk` waits for the fresh token.
  await page.setViewportSize(SIZES[0]!)
  await page.goto(`${APP}/masuk`)
  const masuk = page.getByRole("button", { name: "Masuk", exact: true })
  await expect(masuk).toBeEnabled()
  await page.getByLabel("Email").fill(uniqueEmail("e2e-250-retry"))
  await page.getByLabel("Kata sandi").fill("salah-sekali-9")
  await masuk.click()
  await expect(page.getByRole("alert")).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __tsResets: number }).__tsResets)).toBe(1)
  await expect(masuk).toBeDisabled()
  await expect(page.locator("[data-security-status]")).toHaveAttribute("data-state", "pending")
  await expect(masuk).toBeEnabled()
  await expect(page.locator("[data-security-status]")).toHaveAttribute("data-state", "ok")
  await fits(page, "/masuk after a failed attempt with widget")
})

// Sol R1: owner `/totp` (after the password step, aal1) gets the same studio check at the three viewports.
function totpCode(secretB32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  let bits = ""
  for (const ch of secretB32.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0")
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const mac = createHmac("sha1", key).update(msg).digest()
  const off = mac[mac.length - 1]! & 0xf
  return String((mac.readUInt32BE(off) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

test("DEC-327: pintu loket naik mengikuti isian dan turun saat ditolak; gerai Daftar terbangun per jawaban", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "the picture beside the form shows from 960px")
  const door = async () => Number(await page.locator("[data-auth-visual] [data-shutter]").getAttribute("data-shutter"))
  await page.goto(`${APP}/masuk`)
  await expect(page.getByLabel("Email")).toBeVisible()
  const seen = [await door()]
  await page.getByLabel("Email").fill(uniqueEmail("e2e-327"))
  seen.push(await door())
  await page.getByLabel("Kata sandi").fill("salah-sekali-9")
  seen.push(await door())
  expect(seen[0]! < seen[1]! && seen[1]! < seen[2]!, seen.join(" ")).toBe(true)
  // DEC-342: the shopkeeper behind the shutter is really served by the app host (an SVG `image` fails silently).
  const who = await page.locator("[data-auth-visual] image").first().getAttribute("href")
  expect((await page.request.get(new URL(who!, APP).href)).headers()["content-type"]).toContain("image/svg+xml")
  await expect(page.locator("[data-plate]:visible")).toHaveText("TUTUP")
  await page.getByRole("button", { name: "Masuk", exact: true }).click()
  await expect(page.getByRole("alert")).toBeVisible()
  expect(await door()).toBeLessThan(seen[1]!)
  // Reduced motion: the picture changes, nothing travels (DEC-364: only colour and opacity may still ease).
  await page.emulateMedia({ reducedMotion: "reduce" })
  expect(await page.locator("[data-auth-visual] [data-shutter]").evaluate((el) => getComputedStyle(el).transitionProperty)).not.toMatch(/all|transform|translate|scale|height/)

  await page.goto(`${APP}/daftar`)
  const part = (name: string) => page.locator(`[data-auth-preview] [data-part="${name}"]`)
  for (const name of ["papan", "atap", "gerai", "titik-jemput", "kurir"]) await expect(part(name), name).toHaveAttribute("data-on", "false")
  await page.getByLabel("Nama gerai").fill("Gerai Berkah Jaya")
  await expect(part("papan")).toHaveAttribute("data-on", "true")
  await expect(part("atap")).toHaveAttribute("data-on", "false")
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  await expect(part("atap")).toHaveAttribute("data-on", "true")
  await expect(part("kurir")).toHaveAttribute("data-on", "false")
  await page.evaluate((d) => sessionStorage.setItem("gx-daftar-draft", d), DRAFT)
  await page.reload()
  await expect(page.getByRole("heading", { name: "Titik jemput kurir" })).toBeVisible()
  await expect(part("titik-jemput")).toContainText("Dago")
  await expect(part("kurir")).toHaveAttribute("data-on", "true")
})

test("DEC-250: owner /totp split-studio tanpa scroll di 1440, 1366 dan 390", async ({ page, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "the three viewports are set inside this test")
  const email = uniqueEmail("e2e-250-totp")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await request.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await request.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await request.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Admin TOTP", password: "admin-e2e-kuat-250" } })
  expect((await request.post(`${OWNER}/internal/ops/bootstrap-admin`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { email } })).status()).toBe(201)
  await page.goto(`${OWNER}/masuk`)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Kata sandi").fill("admin-e2e-kuat-250")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByRole("heading", { name: "Aktifkan TOTP" })).toBeVisible()
  // Sol R2: measure the fully rendered enrolment screen (QR + fallback key arrive asynchronously).
  await expect(page.getByRole("img", { name: "Kode QR pendaftaran TOTP" })).toBeVisible()
  await expect(page.locator("span.font-mono")).toBeVisible()
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await fits(page, `owner /totp enrol ${size.width}x${size.height}`)
    await stage(page, `owner /totp enrol ${size.width}x${size.height}`, "owner")
  }
  // The code step after enrolment (recovery codes) keeps the studio too.
  const secret = (await page.locator("span.font-mono").textContent())!.trim()
  await page.getByLabel("Kode TOTP").fill(totpCode(secret))
  await page.getByRole("button", { name: "Verifikasi" }).click()
  await expect(page.getByRole("button", { name: "Saya Sudah Menyimpan, Lanjut ke Konsol" })).toBeVisible()
  await stage(page, "owner /totp recovery codes 390x844", "owner")
})

test("auth navigation: Masuk links to Daftar and help; step 1 checks the address live and blocks a taken one", async ({ page }, info) => {
  test.skip(info.project.name === "iphone-webkit", "layout covered by phone-390")
  await page.goto(`${APP}/masuk`)
  const help = page.locator("[data-auth-help]")
  await expect(help.getByRole("link", { name: "Daftar Sekarang" })).toHaveAttribute("href", "/daftar")
  await expect(help.getByRole("link", { name: "Hubungi kami" })).toHaveAttribute("href", `${APP.replace("app.", "")}/hubungi-kami`)
  await expect(page.getByText("Kasir: pakai email yang diundang Pemilik gerai.")).toBeVisible()
  // A field's error goes once that field is edited; the other field keeps its own.
  await page.getByRole("button", { name: "Masuk", exact: true }).click()
  await expect(page.getByText("Kata sandi wajib diisi.")).toBeVisible()
  await page.getByLabel("Kata sandi").fill("abc12345")
  await expect(page.getByText("Kata sandi wajib diisi.")).toHaveCount(0)
  await expect(page.getByText("Email wajib diisi.")).toBeVisible()
  await help.getByRole("link", { name: "Daftar Sekarang" }).click()
  await expect(page.getByRole("heading", { name: "Identitas gerai" })).toBeVisible()
  // DEC-282: the way back to Masuk sits under the form.
  await expect(page.locator("[data-auth-help]").getByRole("link", { name: "Masuk", exact: true })).toHaveAttribute("href", "/masuk")
  const pill = page.locator("[data-domain-pill]")
  // A free address (real check against the local control plane).
  await page.getByLabel("Nama gerai").fill(`Gerai Bebas ${Date.now().toString(36)}`)
  await expect(pill.locator('[data-slug-state="free"]')).toContainText("Tersedia · Otomatis")
  // A taken one: the pill says so before any account exists, and `Lanjut` opens the editor instead of moving on.
  await page.route("**/api/app/onboarding/slug?*", (r) => r.fulfill({ json: { ok: true, data: { available: false, message: "Alamat situs gerai sudah dipakai. Pilih nama lain." } } }))
  await page.getByLabel("Nama gerai").fill("Gerai Sudah Ada")
  await expect(pill.locator('[data-slug-state="taken"]')).toHaveText("Alamat situs gerai sudah dipakai. Pilih nama lain.")
  await page.getByLabel("WhatsApp gerai").fill("081234560000")
  await page.getByLabel("Email untuk akun Mengantar").fill("gerai.ada@contoh.test")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByRole("heading", { name: "Identitas gerai" })).toBeVisible()
  await expect(page.getByLabel("Alamat situs gerai")).toBeVisible()
  await page.unroute("**/api/app/onboarding/slug?*")
  // Review P2: with the editor opened by the error and `Ubah` pressed, typing keeps the field on screen.
  await pill.getByRole("button", { name: "Ubah" }).click()
  await page.getByLabel("Alamat situs gerai").pressSequentially("x")
  await expect(page.getByLabel("Alamat situs gerai")).toBeVisible()
  await page.getByLabel("Alamat situs gerai").fill(`ada${Date.now().toString(36)}`)
  await expect(pill.locator('[data-slug-state="free"]')).toContainText("Tersedia · Diubah manual")
  await page.getByRole("button", { name: "Lanjut" }).click()
  await expect(page.getByRole("heading", { name: "Titik jemput kurir" })).toBeVisible()
  // The stepper names every step on screen; the first is done, the second is current.
  await expect(page.locator("[data-wizard] li")).toHaveText(["1 · Gerai", "2 · Titik Jemput", "3 · Akun"])
  await expect(page.locator("[data-wizard] li").nth(1)).toHaveAttribute("aria-current", "step")
})

test("IAM-02, IAM-09: undangan untuk anggota gerai lain dan email yang ditolak dijelaskan di layar", async ({ page }, info) => {
  test.skip(info.project.name === "iphone-webkit", "layout covered by phone-390")
  const other = "Akun ini masih anggota gerai lain. Minta gerai lama mencabut akses Anda, atau minta undangan ke email lain."
  await page.route("**/api/app/auth/invitations/**", (r) =>
    r.request().url().endsWith("/inspect")
      ? r.fulfill({ json: { ok: true, data: { outletName: "Gerai Contoh", inviterName: "Ani", email: "kasir@contoh.test", role: "cashier", accountExists: true } } })
      : r.fulfill({ status: 409, json: { ok: false, error: { code: "OTHER_GERAI", message: other, field_errors: {} } } }),
  )
  await page.goto(`${APP}/undangan#${"a".repeat(43)}`)
  await page.getByLabel("Kata sandi akun Anda").fill("kasir-kuat-123")
  expect(page.url()).toBe(`${APP}/undangan`)
  await page.getByRole("button", { name: "Gabung", exact: true }).click()
  await expect(page.getByText(other)).toBeVisible()
  await expect(page.getByRole("button", { name: "Gabung", exact: true })).toBeEnabled()
  await fits(page, "undangan 409")
  await page.screenshot({ path: info.outputPath("undangan.png") })

  const blocked = "Email tidak dapat menerima pesan. Periksa alamat email."
  await page.route("**/api/app/auth/password/forgot", (r) => r.fulfill({ status: 422, json: { ok: false, error: { code: "EMAIL_SUPPRESSED", message: blocked, field_errors: { email: blocked } } } }))
  await page.goto(`${APP}/lupa-sandi`)
  await expect(page.getByRole("link", { name: "Hubungi kami" })).toHaveCount(0)
  await page.getByLabel("Email").fill("pemilik@contoh.test")
  await page.getByRole("button", { name: "Kirim Tautan" }).click()
  await expect(page.getByText(blocked)).toBeVisible()
  const contact = page.getByRole("link", { name: "Hubungi kami" })
  await expect(contact).toHaveAttribute("href", `${APP.replace("app.", "")}/hubungi-kami`)
  if (info.project.name === "phone-390") expect((await contact.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await fits(page, "lupa-sandi 422")
  await page.screenshot({ path: info.outputPath("lupa-sandi.png") })
})

test("DEC-400: the search title of Masuk does not stay on the tab once the visitor goes on", async ({ page }) => {
  // The Worker writes this title in production only, so the answer is rewritten here.
  await page.route(`${APP}/masuk`, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()).replace(/<title>[^<]*/, "<title>Masuk ke Dashboard Gerai dan Kasir Kiriman - GeraiExpress") })
  })
  await page.goto(`${APP}/masuk`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page).toHaveTitle("Masuk ke Dashboard Gerai dan Kasir Kiriman - GeraiExpress")
  await page.getByRole("link", { name: "Lupa kata sandi?" }).click()
  await expect(page).toHaveURL(/\/lupa-sandi$/)
  await expect(page).toHaveTitle("GeraiExpress")
})
