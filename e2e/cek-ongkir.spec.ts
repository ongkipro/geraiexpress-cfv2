import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP } from "./helpers"

const apex = APP.replace("app.", "")

// TASK-904 (DEC-409): prices between two kecamatan on the brand site, for anyone.
const shot = async (page: Page, name: string, project: string) => {
  if (process.env.GX_SHOTS) await page.screenshot({ path: `${process.env.GX_SHOTS}/ck-${name}-${project}.png`, fullPage: true })
}

test("kecamatan from the list, weight, prices cheapest first; the result opens again from its address", async ({ page }, info) => {
  const errors: string[] = []
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.goto(`${apex}/cek-ongkir`)
  await shot(page, "awal", info.project.name)

  // Nothing typed yet: the message is ours, not the browser's English bubble.
  const dari = page.getByRole("combobox", { name: "Kecamatan pengirim" })
  const ke = page.getByRole("combobox", { name: "Kecamatan penerima" })
  await page.getByRole("button", { name: "Cek Ongkir" }).click()
  expect(await dari.evaluate((x: HTMLInputElement) => x.validationMessage)).toBe("Isi kecamatan pengirim.")

  // By keyboard.
  await dari.pressSequentially("cob")
  await expect(page.getByRole("option").first()).toContainText("Coblong")
  await shot(page, "pilihan", info.project.name)
  await dari.press("ArrowDown")
  await dari.press("Enter")
  await expect(dari).toHaveValue("Coblong, Kota Bandung, Jawa Barat")
  await expect(page.getByRole("listbox")).toBeHidden()
  // By tapping.
  await ke.pressSequentially("coblong")
  await page.getByRole("option", { name: /Coblong/ }).click()
  await page.getByRole("button", { name: "2 kg", exact: true }).click()
  await expect(page.getByLabel("Berat paket (kg)")).toHaveValue("2")
  await page.evaluate(() => { (window as unknown as { same: number }).same = 1 })
  await page.getByRole("button", { name: "Cek Ongkir" }).click()

  const out = page.locator("#hasil")
  await expect(out.getByRole("heading", { name: "Coblong ke Coblong" })).toBeInViewport()
  await expect(out.getByText("2 kg, Reguler")).toBeVisible()
  await expect(out.getByRole("listitem").first()).toContainText("Termurah")
  const marker = out.locator(".mk").first()
  await expect.poll(() => marker.evaluate((x) => x.getAnimations({ subtree: true }).every((a) => a.playState === "finished"))).toBe(true)
  expect(await marker.evaluate((x) => getComputedStyle(x, "::before").backgroundColor)).toBe("rgb(255, 230, 107)")
  await shot(page, "hasil", info.project.name)
  const count = await out.getByRole("listitem").count()
  expect(count).toBeGreaterThan(5)
  // Only the prices changed, not the page (DEC-412).
  expect(await page.evaluate(() => (window as unknown as { same?: number }).same)).toBe(1)
  await page.reload()
  await expect(out.getByRole("listitem")).toHaveCount(count)
  await expect(dari).toHaveValue("Coblong, Kota Bandung, Jawa Barat")

  // Kargo, same route.
  await page.getByRole("radio", { name: "Kargo, mulai 5 kg" }).check()
  await page.getByRole("button", { name: "10 kg", exact: true }).click()
  await page.getByRole("button", { name: "Cek Ongkir" }).click()
  await expect(out.getByText("10 kg, Kargo")).toBeVisible()
  await expect(out.getByRole("listitem").first()).toContainText("Cargo")

  const small = await page.locator("main").evaluate((m) =>
    [...m.querySelectorAll("#ck button, #ck input:not([type=radio]), #ck label span, #hasil a")].filter((x) => x.getBoundingClientRect().height > 0 && x.getBoundingClientRect().height < 44).map((x) => x.textContent || x.id))
  expect(small).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  expect(errors).toEqual([])
})

test("a place that is not found says so beside its field and keeps what was typed", async ({ page }, info) => {
  await page.goto(`${apex}/cek-ongkir?dari=Zzzqqq&ke=Coblong&berat=0,5`)
  await expect(page.getByText("Kecamatan tidak ditemukan. Periksa ejaannya.")).toBeVisible()
  await expect(page.getByRole("combobox", { name: "Kecamatan pengirim" })).toHaveValue("Zzzqqq")
  await expect(page.getByLabel("Berat paket (kg)")).toHaveValue("0,5")
  await shot(page, "salah", info.project.name)
})
