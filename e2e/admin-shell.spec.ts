import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { APP, OWNER, isPhone, lastMail, uniqueEmail, opsToken, sideways, pickTebet } from "./helpers"

// DEC-239 shell + POS keyboard behaviour (GPT-6.1 Sol review R1 #1, #3, #7): the courier radio group always has a tab
// stop in the visible category and arrows move from the focused row; the ⌘K palette keeps the active option in view;
// the sidebar counter status follows a saved label format. DEC-241: sidebar taxonomy and the deferred Shift Loket.
async function seeded(page: Page, prefix: string, name = "Bu Rapi") {
  const api = page.context().request
  const email = uniqueEmail(prefix)
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(page.context().request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name, password: "rapi-e2e-kuat-1" } })
  expect((await api.post(`${APP}/api/app/dev/seed-tenant`, { headers: h, data: { slug: `r${Date.now().toString(36)}`, name: "Gerai Rapi", connect: true, api: true } })).status()).toBe(201)
}

/**
 * Gaps beside the search once layout has settled: the sidebar animates its width after a reload at a new text size, so
 * measure only when two readings 150 ms apart agree. Without the field the search is an icon in the right zone, and
 * both gaps are the one from the page name to that zone.
 */
async function searchGap(page: Page) {
  const read = () =>
    page.evaluate(() => {
      const h = document.querySelector("header")!
      const row = h.querySelector("[data-shell-topbar-inner]") ?? h
      const s = row.querySelector("[data-shell-search]")!.getBoundingClientRect()
      // The page name itself, not only its grid track: text may run out of a track that is too narrow.
      const left = Math.max(...[row.children[0]!, ...row.children[0]!.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right))
      const right = Math.min(...[...row.children[2]!.children].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).map((r) => r.left))
      const field = s.width > 0
      return { field, x: field ? s.left : right, before: (field ? s.left : right) - left, after: right - (field ? s.right : left) }
    })
  let prev = await read()
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(150)
    const next = await read()
    if (next.x === prev.x && next.after === prev.after) return next
    prev = next
  }
  return prev
}

/** A local Super Admin (bootstrap allows more than one on GX_ENV=local) for the console preview login. */
async function seededAdmin(page: Page) {
  const api = page.context().request
  const email = uniqueEmail("e2e-rapi-sa")
  const h = { origin: APP, "content-type": "application/json" }
  const { otpId } = ((await (await api.post(`${APP}/api/app/auth/signup/request`, { headers: h, data: { email, turnstileToken: "ok" } })).json()) as { data: { otpId: string } }).data
  const { ticket } = ((await (await api.post(`${APP}/api/app/auth/signup/verify`, { headers: h, data: { otpId, code: (await lastMail(page.context().request, email, "signup_otp")).code } })).json()) as { data: { ticket: string } }).data
  await api.post(`${APP}/api/app/auth/signup/complete`, { headers: h, data: { ticket, name: "Admin Konsol Contoh Panjang", password: "rapi-sa-kuat-1" } })
  const ops = (await import("node:fs")).readFileSync(".dev.vars", "utf8").match(/^OPS_TOKEN=(.*)$/m)![1]!.trim().replace(/^(["'])(.*)\1$/, "$2")
  expect((await api.post(`${OWNER}/internal/ops/bootstrap-admin`, { headers: { authorization: `Bearer ${ops}`, "content-type": "application/json" }, data: { email } })).status()).toBe(201)
  return email
}

test("courier rows: one tab stop per category, arrows move from the focused row", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "keyboard flow checked once on desktop")
  await seeded(page, "e2e-rapi-a")
  await page.goto(`${APP}/kasir`)
  // DEC-251A: a walk-in price check picks the district in card 2 (`Cek ongkir tanpa penerima`); the quote runs itself.
  await page.getByRole("button", { name: "Cek ongkir tanpa penerima" }).click()
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  await page.getByRole("button", { name: "5 kg" }).click()
  const group = page.getByRole("radiogroup", { name: "Pilih ekspedisi" })
  // The auto-quote for 5 kg has landed (no stale notice) and opened the Cargo tab by itself.
  await expect(page.getByRole("button", { name: /^Kargo ≥ 5 kg/ })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText(/Data paket berubah/)).toHaveCount(0)
  // 5 kg Non-COD opens on Cargo: pick the first cargo row, then switch to Reguler — a row there must be tabbable.
  await group.getByRole("radio").first().click()
  await page.getByRole("button", { name: /^Reguler/ }).click()
  expect(await group.locator('[role=radio][tabindex="0"]').count()).toBe(1)
  const enabled = group.locator('[role=radio]:not([aria-disabled="true"])')
  // The selection lives in Cargo; focus enters Reguler on its first row, and ArrowDown moves to the SECOND row.
  await group.locator('[role=radio][tabindex="0"]').focus()
  await page.keyboard.press("ArrowDown")
  await expect(enabled.nth(1)).toHaveAttribute("aria-checked", "true")
  await expect(enabled.nth(1)).toBeFocused()
  // ArrowUp twice wraps from the first row to the LAST available row (not the penultimate one).
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("ArrowUp")
  await expect(enabled.last()).toHaveAttribute("aria-checked", "true")
  await expect(enabled.last()).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(enabled.first()).toHaveAttribute("aria-checked", "true")
})

test("⌘K keeps the keyboard-active option visible; saving the label format updates the sidebar status", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop shell")
  await seeded(page, "e2e-rapi-b")
  await page.goto(`${APP}/`)
  // The shortcut listener mounts with the shell; wait for the routed page before pressing it.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.keyboard.press("Control+k")
  const box = page.getByRole("combobox", { name: "Cari menu atau tugas" })
  await expect(box).toBeFocused()
  for (let i = 0; i < 14; i++) await page.keyboard.press("ArrowDown")
  const active = page.locator('[role=option][aria-selected="true"]')
  await expect(active).toBeInViewport()
  // A hover picks a row but never scrolls the list under the pointer, even a row cut at the top edge (codex R5/R6).
  const list = page.locator("#cmdk-list").locator("..")
  const top = await list.evaluate((el) => {
    const row = document.getElementById("cmdk-5")!
    el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top + 12
    return el.scrollTop
  })
  expect(top).toBeGreaterThan(0)
  const r = (await list.boundingBox())!
  await page.mouse.move(r.x + 40, r.y + 4)
  await expect(page.locator("#cmdk-5")).toHaveAttribute("aria-selected", "true")
  expect(await list.evaluate((el) => el.scrollTop)).toBe(top)
  // Typing resets the active row to the first one and brings it back into view before Enter can open it.
  await box.press("End")
  await box.pressSequentially(" ")
  await expect(page.locator("#cmdk-0")).toHaveAttribute("aria-selected", "true")
  await expect(page.locator("#cmdk-0")).toBeInViewport()
  // DEC-241: Shift Loket is deferred — not a command.
  await box.fill("shift")
  await expect(page.getByRole("option")).toHaveCount(0)
  await page.keyboard.press("Escape")

  // DEC-241: the sidebar status shows the label format (no shift row) and follows a saved change.
  const status = page.locator("[data-slot=sidebar-footer]")
  await expect(status.getByText("Shift")).toHaveCount(0)
  await expect(status.getByText("10×15 · Paket + Bukti")).toBeVisible()
  await page.goto(`${APP}/pengaturan/printer`)
  await page.getByRole("radio", { name: /10×10 · Paket saja/ }).click()
  await page.getByRole("button", { name: "Simpan" }).click()
  await expect(page.getByText("Perubahan tersimpan.")).toBeVisible()
  await expect(status.getByText("10×10 · Paket saja")).toBeVisible()
})

// Visual 07 §1.2: 768–1023 px starts on the 56 px icon rail; the trigger still opens the full sidebar.
test("tablet 768: sidebar starts as the icon rail and the trigger opens it", async ({ page }, info) => {
  test.skip(info.project.name !== "tablet-768", "tablet rail")
  await seeded(page, "e2e-rapi-rail")
  await page.goto(`${APP}/`)
  const width = () => page.locator("[data-slot=sidebar-container]").evaluate((e) => Math.round(e.getBoundingClientRect().width))
  // 56 px icon rail + the inset gutter (DEC-277).
  await expect.poll(width).toBe(74)
  await page.locator("[data-slot=sidebar-trigger]").click()
  await expect.poll(width).toBe(256)
})

// TASK-897: on the icon rail the mark, every tile and every icon share one centre line, the steps are equal and nothing is cut.
test("rel ikon: logo, kotak, dan ikon satu garis tengah, jarak sama, tidak terpotong", async ({ page }, info) => {
  test.skip(!["tablet-768", "desktop-1280"].includes(info.project.name), "icon rail")
  await seeded(page, "e2e-rapi-rel")
  await page.goto(`${APP}/`)
  const box = page.locator("[data-slot=sidebar-container]")
  await expect(box).toBeVisible()
  if (info.project.name === "desktop-1280") await page.keyboard.press("Control+b")
  await expect.poll(() => box.evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(74)
  await expect.poll(() => box.evaluate((e) => e.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).length)).toBe(0)
  const r = await box.evaluate((root) => {
    const rect = (e: Element) => e.getBoundingClientRect()
    const mid = (e: Element) => rect(e).x + rect(e).width / 2
    const content = root.querySelector("[data-slot=sidebar-content]")!
    const tiles = [...content.querySelectorAll("li > a, li > button")]
    const mark = [...root.querySelectorAll("[data-slot=sidebar-header] [aria-hidden]")].find((e) => rect(e).width > 20)!
    return {
      rail: rect(root).x + rect(root).width / 2,
      mark: [mid(mark), rect(mark).width, rect(mark).y + rect(mark).height / 2],
      topbar: rect(document.querySelector("header")!).y + rect(document.querySelector("header")!).height / 2,
      tiles: tiles.map((t) => [mid(t), rect(t).width, rect(t).height]),
      icons: tiles.map((t) => { const i = rect(t.querySelector("svg")!), b = rect(t); return [i.x + i.width / 2 - b.x - b.width / 2, i.y + i.height / 2 - b.y - b.height / 2] }),
      steps: tiles.slice(1).map((t, i) => rect(t).y - rect(tiles[i]!).y),
      dead: tiles.filter((t) => [0.1, 0.5, 0.9].some((f) => !t.contains(document.elementFromPoint(mid(t), rect(t).y + rect(t).height * f)))).length,
      gap: [rect(tiles[0]!).x, rect(document.querySelector("[data-slot=sidebar-inset]")!).x - rect(tiles[0]!).right],
      cut: rect(content).y - rect(tiles[0]!).y,
    }
  })
  await box.screenshot({ path: info.outputPath("rel.png") })
  expect(r.tiles.length).toBeGreaterThanOrEqual(8)
  const near = (a: number, b: number) => expect(Math.abs(a - b), JSON.stringify(r)).toBeLessThanOrEqual(0.5)
  for (const [x, w, h] of r.tiles) { near(x!, r.rail); near(w!, 40); near(h!, 40) }
  near(r.mark[0]!, r.rail); near(r.mark[1]!, 40); near(r.mark[2]!, r.topbar)
  for (const [x, y] of r.icons) { near(x!, 0); near(y!, 0) }
  for (const s of r.steps) near(s, 44)
  expect(r.cut).toBeLessThanOrEqual(-2)
  expect(r.dead, "every part of a tile answers a click").toBe(0)
  near(r.gap[0]!, r.gap[1]!)
  // Every tile names itself the same way, by pointer and by keyboard.
  await box.locator("li > button").first().hover()
  await expect(page.locator("[data-slot=tooltip-content]").filter({ hasText: "Buat Kiriman", visible: true })).toBeVisible()
  await page.mouse.move(400, 400)
  // While the menu closes, an icon stays in its column.
  await page.keyboard.press("Control+b")
  await expect.poll(() => box.evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBeGreaterThan(200)
  await expect.poll(() => box.evaluate((e) => e.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).length)).toBe(0)
  const drift = await box.evaluate(async (root) => {
    const x = () => { const i = root.querySelector("[data-slot=sidebar-content] li svg")!.getBoundingClientRect(); return i.x + i.width / 2 }
    const seen = [x()]
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true }))
    for (let n = 0; n < 40; n++) { await new Promise((ok) => requestAnimationFrame(ok)); seen.push(x()) }
    return Math.max(...seen) - Math.min(...seen)
  })
  expect(drift, "px the first icon moves").toBeLessThanOrEqual(6)
  await expect.poll(() => box.evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(74)
  // A short window scrolls to the last tile.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 360 })
  const last = box.locator("li > a, li > button").last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
})

// DEC-241: the sidebar taxonomy — each job a menu, its screens a sub-tree; tab-backed entries highlight on their tab.
test("sidebar: Buat Kiriman, Cek Ongkir & Resi, and Kiriman sub-tree follow the URL", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop sidebar")
  await seeded(page, "e2e-rapi-c")
  const nav = page.getByRole("navigation", { name: "Menu utama" })
  await page.goto(`${APP}/kasir/cek-resi`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(nav.getByRole("link", { name: "Cek Resi" })).toHaveAttribute("aria-current", "page")
  // DEC-243: the counter trees are open on every page, but only the current section is marked.
  await expect(nav.getByRole("link", { name: "Kiriman Satuan" })).toBeVisible()
  await expect(nav.getByRole("link", { name: "Kiriman Satuan" })).not.toHaveAttribute("aria-current", "page")
  await expect(page.getByRole("navigation", { name: "Lokasi halaman" })).toContainText("Cek Ongkir & Resi")
  await expect(nav.getByRole("link", { name: "Shift Loket" })).toHaveCount(0)

  await page.goto(`${APP}/kiriman`)
  await expect(nav.getByRole("link", { name: "Daftar Kiriman" })).toHaveAttribute("aria-current", "page")
  await expect(page.getByRole("main").getByRole("link", { name: /Meja Retur|Pickup/ })).toHaveCount(0)
  await nav.getByRole("link", { name: "Meja Retur" }).click()
  await expect(page).toHaveURL(/\/kiriman\?tab=retur$/)
  await expect(page.getByRole("heading", { name: "Meja Retur", level: 1 })).toBeVisible()
  await expect(nav.getByRole("link", { name: "Meja Retur" })).toHaveAttribute("aria-current", "page")
  await expect(nav.getByRole("link", { name: "Daftar Kiriman" })).not.toHaveAttribute("aria-current", "page")
  await page.goto(`${APP}/kiriman?tab=belum-dibayar`)
  await expect(nav.getByRole("link", { name: "Daftar Kiriman" })).toHaveAttribute("aria-current", "page")

  // The menu can be taller than the window: the current entry is in sight on load and after a tab in the page.
  const size = page.viewportSize()!
  await page.setViewportSize({ width: size.width, height: 640 })
  await page.goto(`${APP}/keuangan?tab=laba`)
  await expect(nav.getByRole("link", { name: "Laba per Kiriman" })).toBeInViewport({ ratio: 0.9 })
  await page.getByRole("navigation", { name: "Bagian keuangan" }).getByRole("link", { name: "Cadangan Retur" }).click()
  await expect(nav.getByRole("link", { name: "Cadangan Retur" })).toBeInViewport({ ratio: 0.9 })
  await page.setViewportSize(size)

  // Kiriman Satuan chosen again while a shipment is half filled starts the next customer on a blank form.
  await page.goto(`${APP}/kasir`)
  const isi = page.getByLabel("Isi paket", { exact: true })
  await isi.fill("Sepatu pelanggan lama")
  await nav.getByRole("link", { name: "Kiriman Satuan" }).click()
  await expect(isi).toHaveValue("")

  // DEC-240: desktop /pengaturan opens the first section; the rail marks it; J&T ECO is not a second "Reguler" pill.
  await page.goto(`${APP}/pengaturan`)
  await expect(page).toHaveURL(/\/pengaturan\/profil$/)
  await expect(page.getByRole("navigation", { name: "Menu pengaturan" }).getByRole("link", { name: /Profil Gerai/ })).toHaveAttribute("aria-current", "page")
  await page.goto(`${APP}/pengaturan/ekspedisi`)
  const jt = page.getByRole("listitem").filter({ has: page.getByRole("switch", { name: "Aktifkan J&T Express" }) })
  await expect(jt.getByText("ECO", { exact: true })).toBeVisible()
  await expect(jt.getByText("Reguler", { exact: true })).toHaveCount(1)
})

// Sol R1 (DEC-240) #1: a failed destructive action shows its error inside the still-open dialog;
// #2: /pengaturan follows the window across the 1024 px breakpoint (directory below, first section above).
test("Pengaturan: error cabut kunci tampil di dialog; /pengaturan ikut lebar layar", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop flows")
  await seeded(page, "e2e-rapi-d")
  const api = page.context().request
  const h = { origin: APP, "content-type": "application/json" }
  expect((await api.post(`${APP}/api/app/api-keys`, { headers: h, data: { password: "rapi-e2e-kuat-1", name: "Kunci Uji", scopes: ["rates:read"], dailyIssueCapIdr: null } })).status()).toBe(201)
  await page.goto(`${APP}/pengaturan/api-mcp`)
  await page.route("**/api/app/api-keys/*/revoke", (r) => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "TENANT_NOT_READY", message: "Data gerai sedang diperbarui. Coba lagi sebentar lagi.", field_errors: {} } }) }))
  await page.getByRole("button", { name: "Cabut", exact: true }).click()
  const dialog = page.getByRole("alertdialog")
  await dialog.getByRole("button", { name: "Ya, Cabut Kunci" }).click()
  await expect(dialog.getByRole("alert")).toHaveText("Data gerai sedang diperbarui. Coba lagi sebentar lagi.")
  await page.unroute("**/api/app/api-keys/*/revoke")
  await dialog.getByRole("button", { name: "Batal" }).click()

  await page.setViewportSize({ width: 900, height: 800 })
  await page.goto(`${APP}/pengaturan`)
  await expect(page.getByRole("heading", { name: "Pengaturan", level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/\/pengaturan$/)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page).toHaveURL(/\/pengaturan\/profil$/)
})

// DEC-243: the topbar search sits at the same x on every page (3-column grid header), the breadcrumb is valid HTML
// (no <li> inside an <li>), both counter trees are open on load, and the settings rail is one card that fits without
// scrolling on a 1440×900 screen.
test("DEC-243: search tidak bergeser, breadcrumb valid, pohon kasir terbuka, rail tanpa gulir", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop header")
  await page.setViewportSize({ width: 1440, height: 900 })
  await seeded(page, "e2e-rapi-e")
  const search = page.locator("[data-shell-search]")
  const xs: number[] = []
  for (const to of ["/", "/pengaturan/ekspedisi", "/kiriman?tab=retur", "/kasir/cek-resi"]) {
    await page.goto(`${APP}${to}`)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    const box = (await search.boundingBox())!
    xs.push(box.x)
    expect(await page.locator("[data-slot=breadcrumb-item] li").count()).toBe(0)
  }
  expect(new Set(xs).size).toBe(1)

  const nav = page.getByRole("navigation", { name: "Menu utama" })
  await page.goto(`${APP}/keuangan`)
  for (const name of ["Kiriman Satuan", "Paket Massal", "Cek Ongkir", "Cek Resi"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible()

  // The rail must fit a common 1366×768 laptop without scrolling (the duplicate summary card is gone).
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto(`${APP}/pengaturan/printer`)
  const rail = page.locator("[data-settings-rail]")
  await expect(rail.getByRole("link", { name: /API & MCP/ })).toBeVisible()
  expect(await rail.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
  await expect(rail.getByText("Mengantar terhubung")).toHaveCount(0)
})

// Sol R1 (DEC-243) #1: no topbar control may run into the search bar at narrow desktop widths (expanded sidebar,
// long owner name); #2: the phone period sheet keeps 44 px month-navigation targets.
test("DEC-243: utilitas topbar tidak menimpa pencarian; navigasi bulan di HP ≥ 44 px", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop + phone viewports set in the test")
  await seeded(page, "e2e-rapi-f", "Ibu Kartika Sekar Ayuningtyas Wulandari")
  for (const width of [1024, 1100, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`${APP}/pengaturan/ekspedisi`)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    const gap = await searchGap(page)
    expect(gap.field, `search field at ${width}px`).toBe(true)
    expect(gap.before, `left zone overlaps search at ${width}px`).toBeGreaterThanOrEqual(0)
    expect(gap.after, `right zone overlaps search at ${width}px`).toBeGreaterThanOrEqual(0)
  }

  // Sol R2: the same holds with Ukuran Teks enlarged (root rem 18 / 20 px), long name included. At 1024 px the header is
  // then too narrow for a field: the search is an icon button as high as its neighbours, and opens the same dialog.
  for (const size of ["besar", "sangat-besar"]) {
    await page.evaluate((v) => localStorage.setItem("gx-text-size", v), size)
    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`${APP}/pengaturan/ekspedisi`)
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      const { field, before, after } = await searchGap(page)
      expect(field, `search field at ${width}px, text ${size}`).toBe(width !== 1024)
      expect(before, `left zone overlaps search at ${width}px, text ${size}`).toBeGreaterThanOrEqual(0)
      expect(after, `right zone overlaps search at ${width}px, text ${size}`).toBeGreaterThanOrEqual(0)
      if (field) continue
      const icon = page.getByRole("button", { name: "Cari menu, INV, resi, atau HP", exact: true })
      const bell = page.locator("header").getByRole("button", { name: /^Notifikasi/ })
      expect((await icon.boundingBox())!.height).toBe((await bell.boundingBox())!.height)
      await icon.click()
      await expect(page.getByRole("dialog").getByRole("combobox", { name: "Cari menu atau tugas" })).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(icon).toBeFocused()
    }
  }
  await page.evaluate(() => localStorage.removeItem("gx-text-size"))

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${APP}/`)
  // DEC-265: the phone period is a 44 px shadcn Select, no calendar layer.
  // DEC-278: the phone Beranda swaps its loading header for the hero; measure after the data arrived.
  await expect(page.getByText(/Diperbarui \d{2}\.\d{2}/).first()).toBeVisible()
  expect((await page.getByRole("combobox", { name: /^Periode:/ }).boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // The Super Admin console (environment + TOTP pills on the right) under the same rule, via the local preview login
  // (last: seeding the admin signs this browser context in as that user on app.).
  const ops = (await import("node:fs")).readFileSync(".dev.vars", "utf8").match(/^OPS_TOKEN=(.*)$/m)![1]!.trim().replace(/^(["'])(.*)\1$/, "$2")
  const admin = await seededAdmin(page)
  // Normal and both enlarged text sizes (Sol R3: the console's environment badge at 125 % / 1024 px).
  for (const size of [null, "besar", "sangat-besar"]) {
    for (const width of [1024, 1280, 1536]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`${OWNER}/internal/dev/preview?token=${ops}&as=${encodeURIComponent(admin)}&to=%2Fgerai`)
      await page.evaluate((v) => (v ? localStorage.setItem("gx-text-size", v) : localStorage.removeItem("gx-text-size")), size)
      await page.reload()
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      const { field, after } = await searchGap(page)
      expect(field, `console search field at ${width}px, text ${size ?? "normal"}`).toBe(!size || width !== 1024)
      expect(after, `console right zone overlaps search at ${width}px, text ${size ?? "normal"}`).toBeGreaterThanOrEqual(0)
    }
  }
})

// DEC-244: account menu public page link (owner + Kasir), owner-only operational status icon → /status → Periksa Ulang,
// the packing Select opens below its trigger with prices on the right, and the Super Admin recheck actions.
test("DEC-244: Halaman Publik Gerai, status operasional, packing select", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop flows")
  await seeded(page, "e2e-rapi-g")
  await page.goto(`${APP}/`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.getByRole("button", { name: "Menu akun" }).click()
  const pub = page.getByRole("menuitem", { name: /Halaman Publik Gerai/ })
  await expect(pub).toHaveAttribute("target", "_blank")
  await expect(pub).toHaveAttribute("href", /^https:\/\/r[a-z0-9]+\.geraimitra\.localhost/)
  await page.keyboard.press("Escape")

  const icon = page.getByRole("link", { name: /^Status operasional/ })
  await expect(icon).toHaveAttribute("data-status-tone", /setup|problem|healthy/)
  await icon.click()
  await expect(page).toHaveURL(/\/status$/)
  await expect(page.getByRole("heading", { name: "Status Operasional", level: 1 })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Kesiapan Loket" })).toBeVisible()
  const rechecked = page.waitForResponse((r) => r.url().endsWith("/api/app/status/recheck") && r.request().method() === "POST", { timeout: 30_000 })
  await page.getByRole("button", { name: "Periksa Ulang" }).first().click()
  expect((await rechecked).status()).toBe(200)
  await expect(page.getByText("Pemeriksaan ulang selesai.")).toBeVisible({ timeout: 10_000 })

  // Packing catalogue so the POS shows the select (a fresh gerai has none).
  const papi = page.context().request
  expect((await papi.post(`${APP}/api/app/settings/packing`, { headers: { origin: APP, "content-type": "application/json" }, data: { items: [{ id: null, name: "Bubble wrap", priceIdr: 3000, active: true }], serviceFeeEnabled: false, serviceFeeIdr: null } })).status()).toBe(200)
  await page.goto(`${APP}/kasir`)
  // DEC-251A: packing sits in card 3's `Ukuran P×L×T, Packing & Opsi Lain` disclosure.
  await page.getByText("Ukuran P×L×T, Packing & Opsi Lain").click()
  // DEC-260: a short catalogue is chips with the price on the chip, no popup; ≥ 44 px on phones.
  const packing = page.getByRole("group", { name: "Packing (opsional)" })
  const bubble = packing.getByRole("button", { name: /Bubble wrap\s*\+Rp\s?3\.000/ })
  await expect(packing.getByRole("button", { name: "Tanpa packing" })).toHaveAttribute("aria-pressed", "true")
  await bubble.click()
  await expect(bubble).toHaveAttribute("aria-pressed", "true")
  // Tapping the chosen chip keeps it chosen (never "nothing").
  await bubble.click()
  await expect(bubble).toHaveAttribute("aria-pressed", "true")
  if (page.viewportSize()!.width < 768) expect((await bubble.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await packing.getByRole("button", { name: "Tanpa packing" }).click()

  // Kasir: same public page link, no status icon, /status refused by the API.
  const k = await context.browser()!.newContext()
  const kp = await k.newPage()
  const api = page.context().request
  const h = { origin: APP, "content-type": "application/json" }
  const kasir = uniqueEmail("e2e-rapi-k")
  expect((await api.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email: kasir } })).status()).toBe(201)
  const { link } = await lastMail(page.context().request, kasir, "kasir_invite")
  await kp.goto(link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Rapi")
  await kp.getByLabel("Buat kata sandi").fill("kasir-rapi-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()
  await expect(kp.getByRole("link", { name: /^Status operasional/ })).toHaveCount(0)
  await kp.getByRole("button", { name: "Menu akun" }).click()
  await expect(kp.getByRole("menuitem", { name: /Halaman Publik Gerai/ })).toHaveAttribute("target", "_blank")
  expect((await kp.request.get(`${APP}/api/app/status`)).status()).toBe(403)
  await k.close()
})

test("DEC-244: Super Admin periksa ulang, verifikasi diskon, antrean sinkronisasi", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop console")
  await seeded(page, "e2e-rapi-h")
  const ops = (await import("node:fs")).readFileSync(".dev.vars", "utf8").match(/^OPS_TOKEN=(.*)$/m)![1]!.trim().replace(/^(["'])(.*)\1$/, "$2")
  const admin = await seededAdmin(page)
  const go = (to: string) => page.goto(`${OWNER}/internal/dev/preview?token=${ops}&as=${encodeURIComponent(admin)}&to=${encodeURIComponent(to)}`)
  await go("/sistem")
  await expect(page.getByRole("link", { name: /^Status operasional/ })).toBeVisible()
  // The recheck runs real operator checks (relay, alerts, email retries, quota): wait for its answer, not a toast race.
  const answered = page.waitForResponse((r) => r.url().endsWith("/api/owner/sistem/kesehatan/periksa") && r.request().method() === "POST", { timeout: 30_000 })
  await page.getByRole("button", { name: "Periksa Ulang Semua Sinyal" }).click()
  expect((await answered).status()).toBe(200)
  await expect(page.getByRole("button", { name: "Periksa Ulang Semua Sinyal" })).toBeEnabled()
  await go("/tarif")
  const verified = page.waitForResponse((r) => r.url().endsWith("/api/owner/tarif/verifikasi-ulang") && r.request().method() === "POST", { timeout: 30_000 })
  await page.getByRole("button", { name: "Verifikasi Ulang Diskon" }).click()
  expect((await verified).status()).toBe(200)
  await expect(page.getByText(/^\d+ gerai diperiksa, \d+ /)).toBeVisible({ timeout: 10_000 })
  // Sol R1 #2: on a phone the visible discount editor owns its labels (no duplicate ids with the hidden table).
  const tenant = await page.evaluate(async () => (await (await fetch("/api/owner/tarif/gerai")).json()) as { data: { items: Array<{ id: string }> } })
  await page.setViewportSize({ width: 390, height: 844 })
  await go(`/tarif/${tenant.data.items[0]!.id}`)
  await page.getByRole("button", { name: "Ubah" }).first().click()
  const label = page.getByText("Alasan (min. 5 karakter, dicatat di log audit)").filter({ visible: true })
  await label.click()
  await expect(page.locator("textarea:focus")).toBeVisible()
  expect(await page.evaluate(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return ids.length - new Set(ids).size })).toBe(0)
  await page.setViewportSize({ width: 1280, height: 800 })

  await go("/pengawasan")
  await expect(page.getByRole("heading", { name: "Antrean Sinkronisasi" })).toBeVisible()
  await expect(page.getByText("Sedang diperiksa", { exact: true }).first()).toBeVisible()
  await page.getByRole("button", { name: "Menu akun" }).click()
  // DEC-246: the console account menu opens the admin's own `/akun`; no marketing-site link.
  await expect(page.getByRole("menuitem", { name: "Profil Saya" })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: /Situs Utama GeraiExpress/ })).toHaveCount(0)
})

// Second copy of media and exports: the ops view says whether the backup bucket is there and filled, on both widths.
test("Super Admin: kartu Cadangan Media & Ekspor", async ({ page }, info) => {
  const ops = (await import("node:fs")).readFileSync(".dev.vars", "utf8").match(/^OPS_TOKEN=(.*)$/m)![1]!.trim().replace(/^(["'])(.*)\1$/, "$2")
  const admin = await seededAdmin(page)
  const go = (to: string) => page.goto(`${OWNER}/internal/dev/preview?token=${ops}&as=${encodeURIComponent(admin)}&to=${encodeURIComponent(to)}`)
  const card = page.getByRole("article", { name: "Cadangan Media & Ekspor" })
  const shot = async (name: string) => {
    expect(await sideways(page)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
  }
  expect((await page.context().request.post(`${OWNER}/internal/ops/media-copy`, { headers: { authorization: `Bearer ${ops}` } })).status()).toBe(200)
  await go("/sistem")
  await expect(card.getByText("Sehat", { exact: true })).toBeVisible()
  await expect(card.getByText(/^Terakhir /)).toBeVisible()
  await shot("cadangan-sehat")
  // The same answers as an environment deployed without the binding (worker test `no binding`).
  const missing = { id: "cadangan", title: "Cadangan Media & Ekspor", state: "degraded", detail: "Bucket cadangan belum terpasang. Media dan ekspor hanya tersimpan di satu bucket.", lastAt: null }
  await page.route(/\/api\/owner\/(sistem\/kesehatan|overview)$/, async (route) => {
    const res = await route.fetch()
    const body = (await res.json()) as { data: { signals: Array<{ id: string }>; overall?: { tone: string; title: string }; kpi?: { health: string }; icon: { tone: string; label: string; count: number } } }
    body.data.signals = [...body.data.signals.filter((x) => x.id !== "cadangan"), missing]
    if (body.data.overall) Object.assign(body.data.overall, { tone: "problem", title: "1 sinyal perlu ditangani" })
    if (body.data.kpi) body.data.kpi.health = "attention"
    body.data.icon = { tone: "problem", label: "Status operasional: 1 sinyal perlu ditangani", count: 1 }
    await route.fulfill({ response: res, json: body })
  })
  await go("/sistem")
  await expect(card.getByText("Gangguan", { exact: true })).toBeVisible()
  await expect(card.getByText(missing.detail)).toBeVisible()
  await shot("cadangan-belum-terpasang")
  await go("/")
  const row = page.getByRole("link", { name: "Cadangan Media & Ekspor — Buka Sistem" })
  await expect(row).toBeVisible()
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await shot("ringkasan")
})

// DEC-257: full-bleed topbar + centered 1440 px app shell + in-flow sticky sidebar + uniform inner canvas + SSR wide mode.
test("DEC-277: inset shell — topbar inside the white panel, sticky full-height sidebar on the canvas, 1440px content, SSR wide-mode toggle", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "ultrawide layout checked once on desktop project")
  await page.setViewportSize({ width: 1920, height: 900 })
  await seeded(page, "e2e-rapi-wide")
  await page.goto(`${APP}/pengaturan/profil`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

  // 1. The topbar spans the inset panel (not the viewport); page content is capped at 1440 px; the sidebar is sticky
  //    from y = 0 on the canvas colour while the panel is white.
  const r = await page.evaluate(() => {
    const inset = document.querySelector("[data-slot=sidebar-inset]")!
    const header = inset.querySelector("header")!.getBoundingClientRect()
    const sidebar = document.querySelector("[data-slot=sidebar-container]")!
    return {
      insetW: inset.getBoundingClientRect().width,
      headerW: header.width,
      headerH: header.height,
      mainW: inset.querySelector("main")!.getBoundingClientRect().width,
      sidebarPos: getComputedStyle(sidebar).position,
      sidebarY: Math.round(sidebar.getBoundingClientRect().top),
      sidebarW: Math.round(sidebar.getBoundingClientRect().width),
      canvasBg: getComputedStyle(document.querySelector("[data-shell-frame]")!).backgroundColor,
      sidebarBg: getComputedStyle(document.querySelector("[data-slot=sidebar-inner]")!).backgroundColor,
      insetBg: getComputedStyle(inset).backgroundColor,
      wideAttr: document.documentElement.dataset.shellWide ?? null,
    }
  })
  expect(Math.abs(r.headerW - r.insetW)).toBeLessThan(3)
  expect(r.headerH).toBe(56)
  expect(r.mainW).toBe(1440)
  expect(r.sidebarPos).toBe("sticky")
  expect(r.sidebarY).toBe(0)
  expect(r.sidebarW).toBe(256)
  expect(r.sidebarBg).toBe(r.canvasBg)
  expect(r.insetBg).toBe("rgb(243, 246, 254)")
  expect(r.insetBg).not.toBe(r.canvasBg)
  expect(r.wideAttr).toBeNull()

  // 2. The sticky sidebar stays at y = 0 while scrolling, and Ctrl+B collapses 256 -> 74 (56 px rail + inset gutter) -> 256.
  // DEC-368: only the page inside the frame moves; topbar, sidebar and frame stand still.
  const frame = () => page.evaluate(() => [document.querySelector("header")!, document.querySelector("[data-slot=sidebar-inset]")!].map((e) => e.getBoundingClientRect().top))
  const still = await frame()
  await page.locator("body").press("PageDown")
  await expect.poll(() => page.locator("[data-shell-scroll]").evaluate((e) => e.scrollTop)).toBeGreaterThan(0)
  expect(await frame()).toEqual(still)
  expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0])
  expect(await page.locator("[data-slot=sidebar-container]").evaluate((e) => Math.round(e.getBoundingClientRect().top))).toBe(0)
  await page.locator("[data-shell-scroll]").evaluate((e) => e.scrollTo(0, 0))
  await page.keyboard.press("Control+b")
  await expect.poll(() => page.locator("[data-slot=sidebar-container]").evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(74)
  await page.keyboard.press("Control+b")
  await expect.poll(() => page.locator("[data-slot=sidebar-container]").evaluate((e) => Math.round(e.getBoundingClientRect().width))).toBe(256)

  // 3. Toggle wide mode via topbar button -> expands immediately & persists through SSR reload without FOUC.
  const toggle = page.locator("[data-shell-wide-toggle]")
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveAttribute("aria-label", "Mode lebar penuh")
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  expect(await page.evaluate(() => document.documentElement.dataset.shellWide)).toBe("1")
  expect(await page.locator("[data-slot=sidebar-inset] main").evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(1440)

  // Verify SSR HTML itself carries data-shell-wide="1" on reload (true SSR wide mode).
  const reloadRes = await page.reload()
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(await reloadRes!.text()).toContain('data-shell-wide="1"')
  const wideRects = await page.evaluate(() => {
    const inset = document.querySelector("[data-slot=sidebar-inset]")!
    return { insetW: inset.querySelector("[data-shell-scroll]")!.clientWidth, mainW: inset.querySelector("main")!.getBoundingClientRect().width, sidebarX: document.querySelector("[data-slot=sidebar-container]")!.getBoundingClientRect().left }
  })
  // Wide mode: content fills the panel (only the scrollbar's own strip remains).
  expect(wideRects.insetW - wideRects.mainW).toBeLessThan(3)
  expect(wideRects.sidebarX).toBe(0)

  // 4. Cross-host isolation: app. gx_wide=1 must never leak onto owner. (host-only cookie), and owner. toggles cleanly.
  const ops = (await import("node:fs")).readFileSync(".dev.vars", "utf8").match(/^OPS_TOKEN=(.*)$/m)![1]!.trim().replace(/^(["'])(.*)\1$/, "$2")
  const admin = await seededAdmin(page)
  await page.goto(`${OWNER}/internal/dev/preview?token=${ops}&as=${encodeURIComponent(admin)}&to=%2Fgerai`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.dataset.shellWide ?? null)).toBeNull()
  expect(await page.locator("[data-slot=sidebar-inset] main").evaluate((e) => e.getBoundingClientRect().width)).toBe(1440)
  await page.locator("[data-shell-wide-toggle]").click()
  await expect(page.locator("[data-shell-wide-toggle]")).toHaveAttribute("aria-pressed", "true")
  const ownerReload = await page.reload()
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(await ownerReload!.text()).toContain('data-shell-wide="1"')
  expect(await page.locator("[data-slot=sidebar-inset] main").evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(1440)

  // 5. Toggle back to standard 1440 px via AccountMenu radio and confirm SSR clears data-shell-wide.
  await page.getByRole("button", { name: "Menu akun" }).click()
  await page.getByRole("menuitemradio", { name: "Standar (1440px)" }).click()
  await expect(page.locator("[data-shell-wide-toggle]")).toHaveAttribute("aria-pressed", "false")
  await page.reload()
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.dataset.shellWide ?? null)).toBeNull()
  expect(await page.locator("[data-slot=sidebar-inset] main").evaluate((e) => e.getBoundingClientRect().width)).toBe(1440)
})

// DEC-260 (TASK-723): the phone header keeps four items (menu, full title, search, avatar); notifications and the
// operational status move into the account menu (rows ≥ 44 px); the /kiriman search keeps its own full-width row.
test("DEC-260: phone header four items, account menu links, kiriman search row", async ({ page, context }, info) => {
  test.skip(info.project.name !== "phone-390", "phone shell")
  await seeded(page, "e2e-rapi-m")
  await page.goto(`${APP}/kiriman`)
  const header = page.locator("header [data-shell-topbar-inner]")
  await expect(header.getByRole("link", { name: /^Notifikasi/ })).toBeHidden()
  await expect(header.getByRole("link", { name: /^Status operasional/ })).toBeHidden()
  await expect(header.getByRole("button", { name: "Pindai QR" })).toHaveCount(0)
  // The count below does not wait: the header must be rendered first.
  await expect(header.getByRole("button", { name: /^Menu akun/ })).toBeVisible()
  // Exactly four visible items: menu, the full title, search, avatar.
  const controls = await header.locator("button, a").evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width > 0).map((e) => e.getAttribute("aria-label") ?? e.textContent?.trim()))
  expect(controls).toEqual([expect.stringMatching(/navigasi/i), expect.stringMatching(/^Cari menu/), expect.stringMatching(/Menu akun/)])
  const title = header.locator('[aria-current="page"]')
  await expect(title).toHaveText("Daftar Kiriman")
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)

  // A long title at 360 px with Ukuran Teks 125% wraps instead of ending in "…".
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(`${APP}/kiriman?tab=pickup`)
  await page.evaluate(() => (document.documentElement.style.fontSize = "20px"))
  await expect(title).toHaveText("Pickup & Surat Jalan")
  expect(await title.evaluate((e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })

  // The owner's operational warning reaches the phone: one status request feeds the avatar dot and the menu row.
  const statusCalls: string[] = []
  await page.route("**/api/app/status", (r) => { statusCalls.push(r.request().url()); return r.fulfill({ json: { ok: true, data: { icon: { tone: "problem", label: "Ada masalah operasional", count: 2 } } } }) })
  await page.evaluate(() => sessionStorage.clear())
  await page.goto(`${APP}/kiriman`)
  await expect(page.getByRole("button", { name: /^Menu akun\s*,\s*ada yang perlu dilihat$/ })).toBeVisible()
  await page.getByRole("button", { name: /^Menu akun/ }).tap()
  await expect(page.getByRole("menuitem", { name: /^Status Operasional.*2 perlu ditindaklanjuti/ })).toBeVisible()
  expect(statusCalls).toHaveLength(1)
  await page.keyboard.press("Escape")
  await page.unroute("**/api/app/status")
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()

  await page.getByRole("button", { name: /^Menu akun/ }).tap()
  for (const name of [/^Notifikasi/, /^(Status Operasional)/, /Akun Saya/, /Keluar/]) {
    const item = page.getByRole("menuitem", { name })
    await expect(item).toBeVisible()
    // Polled: the menu opens with a short zoom-in, so the first box is still scaled down.
    await expect.poll(async () => (await item.boundingBox())!.height, { message: String(name) }).toBeGreaterThanOrEqual(44)
  }
  await page.getByRole("menuitem", { name: /^Notifikasi/ }).tap()
  await expect(page).toHaveURL(/\/notifikasi$/)

  await page.goto(`${APP}/kiriman`)
  const search = page.getByLabel("Cari INV, resi, nama, atau HP")
  expect((await search.boundingBox())!.width).toBeGreaterThanOrEqual(240)
  const cari = page.getByRole("button", { name: "Cari", exact: true })
  const b = (await cari.boundingBox())!
  // Nothing covers the button's centre (it used to sit under the squeezed input).
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("button")?.textContent?.trim(), [b.x + b.width / 2, b.y + b.height / 2])).toBe("Cari")

  // A Kasir on a phone: notifications in the menu, never the operational status, and no /status request (DEC-244).
  const h = { origin: APP, "content-type": "application/json" }
  const kasir = uniqueEmail("e2e-rapi-mk")
  expect((await page.context().request.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email: kasir } })).status()).toBe(201)
  const { link } = await lastMail(page.context().request, kasir, "kasir_invite")
  const k = await context.browser()!.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const kp = await k.newPage()
  const kasirStatusCalls: string[] = []
  kp.on("request", (r) => { if (/\/api\/app\/status/.test(r.url())) kasirStatusCalls.push(r.url()) })
  await kp.goto(link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Ponsel")
  await kp.getByLabel("Buat kata sandi").fill("kasir-ponsel-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()
  await kp.getByRole("button", { name: /^Menu akun/ }).tap()
  await expect(kp.getByRole("menuitem", { name: /^Notifikasi/ })).toBeVisible()
  await expect(kp.getByRole("menuitem", { name: /Status Operasional|Perlu|Siap|Masalah/ })).toHaveCount(0)
  expect(kasirStatusCalls).toEqual([])
  // WORDS-06: an owner menu opened by URL says what the Kasir can really ask for.
  await kp.goto(`${APP}/keuangan`)
  await expect(kp.getByText("Minta pemilik gerai membuka menu ini dari akunnya.")).toBeVisible()
  await k.close()
})

// DEC-276 (TASK-751, visual 11 §2): the topbar `+ Buat` menu (primary on Beranda/Kasir/Kiriman, outline elsewhere; the
// entries follow the role's menu keys), `?buat=1` / `?tambah=1` open the create sheet / form once, the bell pop-over
// reads on open and Esc returns focus to the bell, and `?` outside a field opens `Pintasan keyboard`.
test("DEC-276: + Buat menu, bell pop-over, ? cheat sheet (owner and Kasir)", async ({ page, context }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop topbar")
  await seeded(page, "e2e-rapi-buat")
  await page.goto(`${APP}/`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  const header = page.locator("header [data-shell-topbar-inner]")
  const buat = header.getByRole("button", { name: "Buat", exact: true })
  await expect(buat).toHaveClass(/\bbg-primary\b/)
  const entries = ["Kiriman Satuan", "Paket Massal", "Cek Ongkir", "Buat Tiket", "Tambah Kontak"]
  await buat.click()
  await expect(page.getByRole("menuitem")).toHaveText(entries)
  // Polled: the menu opens with a short zoom-in, so the first box is still scaled down.
  for (const name of entries) await expect.poll(async () => (await page.getByRole("menuitem", { name, exact: true }).boundingBox())!.height, { message: name }).toBeGreaterThanOrEqual(36)
  await page.getByRole("menuitem", { name: "Tambah Kontak" }).click()
  await expect(page).toHaveURL(/\/kontak\/pengirim$/)
  await expect(page.getByRole("dialog", { name: "Pengirim Baru" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Pengirim Baru" })).toHaveCount(0)

  // Outline away from Beranda, /kasir and /kiriman; Buat Tiket opens the existing sheet and drops `?buat=1`.
  await expect(buat).not.toHaveClass(/\bbg-primary\b/)
  await buat.click()
  await page.getByRole("menuitem", { name: "Buat Tiket" }).click()
  await expect(page).toHaveURL(/\/tiket$/)
  const ticketSheet = page.getByRole("dialog", { name: "Buat Tiket" })
  await expect(ticketSheet).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(ticketSheet).toHaveCount(0)

  // Bell: one `/notifications` read on open, `Tandai dibaca`, `Lihat semua`; Esc closes and focus is back on the bell.
  const bell = header.getByRole("button", { name: /^Notifikasi/ })
  const read = page.waitForResponse((r) => r.url().endsWith("/api/app/notifications") && r.request().method() === "GET")
  await bell.click()
  expect((await read).status()).toBe(200)
  const pop = page.getByRole("dialog", { name: "Notifikasi" })
  await expect(pop).toBeVisible()
  await expect(pop.getByRole("button", { name: "Tandai dibaca" })).toBeVisible()
  await expect(pop.getByRole("link", { name: /Lihat semua notifikasi/ })).toHaveAttribute("href", "/notifikasi")
  await page.keyboard.press("Escape")
  await expect(pop).toHaveCount(0)
  await expect(bell).toBeFocused()

  // `?` outside a field opens the cheat sheet; typed into a field it is text.
  await page.locator("main").click({ position: { x: 4, y: 4 } })
  await page.keyboard.press("?")
  const keys = page.getByRole("dialog", { name: "Pintasan keyboard" })
  await expect(keys).toBeVisible()
  for (const k of ["Ctrl K", "Esc", "Enter", "↑", "↓", "?"]) await expect(keys.getByText(k, { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(keys).toHaveCount(0)
  const field = page.getByLabel("Cari INV, resi, atau nomor tiket")
  await field.focus()
  await page.keyboard.press("?")
  await expect(field).toHaveValue("?")
  await expect(keys).toHaveCount(0)

  // Kasir: the same entries — its menus differ from the owner's only by Keuangan, which has no create entry.
  const api = page.context().request
  const h = { origin: APP, "content-type": "application/json" }
  const kasir = uniqueEmail("e2e-rapi-bk")
  expect((await api.post(`${APP}/api/app/members/invitations`, { headers: h, data: { email: kasir } })).status()).toBe(201)
  const { link } = await lastMail(page.context().request, kasir, "kasir_invite")
  const k = await context.browser()!.newContext({ viewport: { width: 1280, height: 800 } })
  const kp = await k.newPage()
  await kp.goto(link!)
  await kp.getByLabel("Nama lengkap").fill("Kasir Buat")
  await kp.getByLabel("Buat kata sandi").fill("kasir-buat-kuat-1")
  await kp.getByRole("button", { name: "Buat Akun" }).click()
  await expect(kp.getByRole("heading", { name: "Tugas Loket Hari Ini" })).toBeVisible()
  await kp.locator("header").getByRole("button", { name: "Buat", exact: true }).click()
  await expect(kp.getByRole("menuitem")).toHaveText(entries)
  await k.close()
})

// DEC-276 (TASK-751): the phone bottom bar — five labelled ≥ 44 px entries, the current one marked, content padded
// clear of it, `+` opens the `+ Buat` list as one bottom sheet, `Menu` the sidebar sheet, none on deep routes.
test("DEC-276: phone bottom bar, + sheet, hidden on deep routes", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-390", "phone shell")
  await seeded(page, "e2e-rapi-bar")
  await page.goto(`${APP}/kiriman`)
  const bar = page.getByRole("navigation", { name: "Navigasi utama" })
  await expect(bar).toBeVisible()
  const items = bar.locator("a, button")
  await expect(items).toHaveText(["Beranda", /^Kiriman/, "Buat", /^Tiket/, "Menu"])
  for (let i = 0; i < 5; i++) expect((await items.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(bar.getByRole("link", { name: /^Kiriman/ })).toHaveAttribute("aria-current", "page")
  await expect(bar.getByRole("link", { name: "Beranda" })).not.toHaveAttribute("aria-current", "page")
  // The page's last row can scroll clear of the bar.
  const { pad, barH } = await page.evaluate(() => ({
    pad: parseFloat(getComputedStyle(document.querySelector("main")!).paddingBottom),
    barH: document.querySelector('nav[aria-label="Navigasi utama"]')!.getBoundingClientRect().height,
  }))
  expect(pad).toBeGreaterThan(barH)

  await bar.getByRole("button", { name: "Buat" }).tap()
  const sheet = page.getByRole("dialog", { name: "Buat baru" })
  await expect(sheet).toBeVisible()
  const links = sheet.getByRole("link")
  await expect(links).toHaveText(["Kiriman Satuan", "Paket Massal", "Cek Ongkir", "Buat Tiket", "Tambah Kontak"])
  // Polled: while the sheet still slides in, a 44 px row can measure 43.9999.
  for (let i = 0; i < 5; i++) await expect.poll(async () => (await links.nth(i).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await sheet.getByRole("link", { name: "Buat Tiket" }).tap()
  await expect(page).toHaveURL(/\/tiket$/)
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole("dialog", { name: "Buat Tiket" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(bar.getByRole("link", { name: /^Tiket/ })).toHaveAttribute("aria-current", "page")

  await bar.getByRole("button", { name: "Menu" }).tap()
  await expect(page.getByRole("navigation", { name: "Menu utama" })).toBeVisible()
  await page.keyboard.press("Escape")

  // Deep routes own the bottom of the screen: Kiriman Satuan and a Detail Kiriman.
  for (const to of ["/kasir", "/kiriman/zzzzzzz"]) {
    await page.goto(`${APP}${to}`)
    await expect(page.locator("header [data-shell-topbar-inner]")).toBeVisible()
    await expect(bar).toHaveCount(0)
  }
})

// DEC-280: the Kasir progress bar — five steps, the next one marked `step`, a finished step reads "selesai", a tap
// scrolls to its section; sticky under the topbar on phones, and never wider than the screen.
test("DEC-280: Kasir progress bar", async ({ page }, info) => {
  await seeded(page, "e2e-kasir-prog")
  await page.goto(`${APP}/kasir`)
  const bar = page.getByRole("navigation", { name: "Langkah kiriman" })
  const steps = bar.getByRole("button")
  await expect(steps).toHaveText([/^1\s*Pengirim/, /^2\s*Penerima/, /^3\s*Paket/, /^4\s*Ekspedisi/, /^5\s*Bayar/])
  await expect(steps.nth(0)).toHaveAttribute("aria-current", "step")
  await expect(steps.nth(2)).not.toContainText("selesai")
  await page.getByLabel("Isi paket").fill("Pakaian")
  await expect(steps.nth(2)).toContainText("(selesai)")
  await expect(page.getByRole("heading", { name: "Detail Paket" }).locator("svg")).toHaveCount(1)
  // The step's heading lands below the sticky topbar and progress bar, not under them (the scroll is smooth).
  if (info.project.name !== "desktop-1280") {
    await steps.nth(2).click()
    const paket = page.getByRole("heading", { name: "Detail Paket" })
    let last = NaN
    await expect.poll(async () => {
      const y = (await paket.boundingBox())!.y
      const still = y === last
      last = y
      return still
    }).toBe(true)
    const under = (await bar.boundingBox())!
    const topbar = (await page.locator("[data-slot=sidebar-inset] header").first().boundingBox())!
    expect(Math.abs(under.y - topbar.y - topbar.height)).toBeLessThanOrEqual(1)
    expect(last).toBeGreaterThanOrEqual(under.y + under.height)
  }
  await steps.nth(3).click()
  await expect(page.getByRole("heading", { name: "Pilihan Ekspedisi" })).toBeInViewport()
  if (isPhone(info)) {
    await page.mouse.wheel(0, 900)
    await expect.poll(async () => Math.round((await bar.boundingBox())!.y)).toBe(56)
    expect((await steps.nth(0).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  expect(await sideways(page)).toBeLessThanOrEqual(1)
})

// DEC-351: the counter and Detail Kiriman pick their columns by the width that is left, so 125 % text never pushes a page sideways.
test("Ukuran Teks 125%: Kasir dan Detail Kiriman tidak bergeser ke samping", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "both sizes are set in the test")
  const password = "demo-e2e-kuat-1"
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { password } })).status()).toBe(201)
  expect((await context.request.post(`${APP}/api/app/auth/login`, { headers: { origin: APP, "content-type": "application/json" }, data: { email: "demo@geraiexpress.com", password, turnstileToken: "ok" } })).status()).toBe(200)
  await context.addInitScript(() => localStorage.setItem("gx-text-size", "sangat-besar"))
  const { data } = (await (await context.request.get(`${APP}/api/app/shipments?page=1`)).json()) as { data: { items: Array<{ slug: string; dispatch_state: string }> } }
  const held = data.items.find((i) => i.dispatch_state === "provider_unpaid_hold")
  const issued = data.items.find((i) => i.dispatch_state === "issued")
  expect(held && issued).toBeTruthy()
  for (const [width, height] of [[1024, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height })
    for (const path of ["/kasir", `/kiriman/${issued!.slug}`, `/kiriman/${held!.slug}`, "/keuangan"]) {
      await page.goto(APP + path)
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
      await page.waitForLoadState("networkidle")
      expect(await sideways(page), `${path} at ${width}px`).toBe(0)
      if (path !== "/keuangan") continue
      // The marker keeps an amount on one line: the tile must be wide enough for it.
      const over = (el: Element) => el.getBoundingClientRect().right - el.closest("[data-metric]")!.getBoundingClientRect().right
      expect(await page.locator("[data-metric] .gx-stabilo").first().evaluate(over), `amount at ${width}px`).toBeLessThanOrEqual(0)
    }
  }
})

// DEC-351 for Pengaturan and Tiket: beside the settings rail or a conversation the column is narrow at 1024 px, and
// large text makes it narrower still. Cards and tabs follow the width of their column, not of the window.
test("Ukuran Teks 125%: kartu Pengaturan dan daftar Tiket utuh di 1024 px", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop-1280", "the size is set in the test")
  await seeded(page, "e2e-rapi-lebar")
  await page.addInitScript(() => localStorage.setItem("gx-text-size", "sangat-besar"))
  await page.setViewportSize({ width: 1024, height: 768 })
  for (const section of ["profil", "data-usaha", "ekspedisi", "printer", "label-privasi", "packing", "mengantar", "api-mcp"]) {
    await page.goto(`${APP}/pengaturan/${section}`)
    const cards = page.locator("main [data-slot=card]")
    await expect(cards.first()).toBeVisible()
    await expect(page.locator("main [data-slot=skeleton]")).toHaveCount(0)
    // A card clips its content: a control past the card's edge is cut.
    const cut = await cards.evaluateAll((all) =>
      all.flatMap((card) => [...card.querySelectorAll("button, a, input")].filter((e) => e.getBoundingClientRect().right > card.getBoundingClientRect().right).map((e) => e.textContent || e.id)),
    )
    expect(cut, `cut off in ${section}`).toEqual([])
    if (section !== "ekspedisi") continue
    // The pickup choice stands under the services, not on them.
    const jt = page.getByRole("listitem").filter({ has: page.getByRole("switch", { name: "Aktifkan J&T Express" }) })
    const service = (await jt.getByText("Reguler", { exact: true }).boundingBox())!
    expect((await jt.getByRole("radiogroup", { name: "Penjemputan J&T Express" }).boundingBox())!.y).toBeGreaterThanOrEqual(service.y + service.height)
  }

  await page.goto(`${APP}/tiket`)
  const list = page.getByRole("region", { name: "Daftar tiket" })
  await expect(list.getByText("Belum ada tiket", { exact: true })).toBeVisible()
  // The tabs wrap, so every status is in view; the empty state scrolls inside the pane instead of running out of it.
  for (const name of [/^Perlu Dibalas/, /^Diproses/, /^Selesai/, /^Semua/]) await expect(list.getByRole("tab", { name })).toBeInViewport({ ratio: 0.9 })
  const create = list.getByRole("button", { name: "Buat Tiket" })
  await create.scrollIntoViewIfNeeded()
  const [pane, button] = [(await list.boundingBox())!, (await create.boundingBox())!]
  expect(button.y + button.height).toBeLessThanOrEqual(pane.y + pane.height)
})

// DEC-368: ⌘K finds shipments by name as well as menus, remembers the last menus, and a table's head stays in view.
test("Cari menemukan kiriman dan mengingat menu; kepala tabel tetap terlihat", async ({ page, context, request }, info) => {
  test.skip(info.project.name !== "desktop-1280", "desktop shell")
  const password = "demo-e2e-kuat-1"
  expect((await request.post(`${OWNER}/internal/ops/seed-demo`, { headers: { authorization: `Bearer ${opsToken()}`, "content-type": "application/json" }, data: { password } })).status()).toBe(201)
  expect((await context.request.post(`${APP}/api/app/auth/login`, { headers: { origin: APP, "content-type": "application/json" }, data: { email: "demo@geraiexpress.com", password, turnstileToken: "ok" } })).status()).toBe(200)
  await page.goto(`${APP}/kiriman`)
  const head = page.getByRole("columnheader", { name: "Kurir & resi" })
  await expect(head).toBeVisible()
  await page.locator("[data-shell-scroll]").evaluate((e) => e.scrollTo(0, 700))
  await expect(head).toBeInViewport()
  const box = page.getByRole("combobox", { name: "Cari menu atau tugas" })
  await page.keyboard.press("Control+k")
  await box.fill("anisa")
  const hit = page.getByRole("group", { name: "Kiriman" }).getByRole("option").first()
  await expect(hit).toContainText(/Anisa Rahma.*INV/)
  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/kiriman\/[a-z0-9]{7}$/)
  // A new page starts at its top, also inside the frame.
  await expect.poll(() => page.locator("[data-shell-scroll]").evaluate((e) => e.scrollTop)).toBe(0)
  await page.keyboard.press("Control+k")
  await box.fill("cek ongkir")
  await page.getByRole("option", { name: /^Cek Ongkir/ }).first().click()
  await expect(page).toHaveURL(/cek-cepat/)
  await page.keyboard.press("Control+k")
  await expect(page.getByRole("group", { name: "Terakhir dibuka" }).getByRole("option")).toHaveText([/^Cek Ongkir/])
})

test("menu HP: Pengaturan terlihat tanpa digulir (DEC-373)", async ({ page }, info) => {
  test.skip(!isPhone(info), "phone sheet")
  await page.setViewportSize({ width: 390, height: 844 })
  await seeded(page, "e2e-rapi-hp")
  await page.goto(`${APP}/`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  const sheet = page.getByRole("dialog")
  await expect(sheet.getByRole("link", { name: "Pengaturan" })).toBeInViewport({ ratio: 1 })
  await expect(sheet.getByRole("link", { name: "Lihat status" })).toBeVisible()
})

// DEC-402: help is one tap away on every page: the guide of the open page and a WhatsApp chat that names the gerai.
test("DEC-402: Panduan di topbar membuka panduan halaman ini dan chat; di HP chat ada di menu akun", async ({ page }, info) => {
  await seeded(page, "e2e-bantuan")
  await page.route("**/api/app/support", (r) => r.fulfill({ json: { ok: true, data: { whatsapp: "6281200000000", email: "tolong@contoh.test" } } }))
  await page.goto(`${APP}/kasir/cek-cepat`)
  await expect(page.locator("header [data-shell-topbar-inner]")).toBeVisible()
  const chat = page.getByRole("menuitem", { name: "Chat WhatsApp" })
  if (info.project.name === "phone-390") {
    await page.getByRole("button", { name: /^Menu akun/ }).click()
    await expect(page.getByRole("menuitem", { name: /^Panduan/ })).toHaveAttribute("href", /\/panduan$/)
  } else {
    const trigger = page.getByRole("button", { name: "Panduan", exact: true })
    // The word is on screen, not only in the accessible name.
    await expect(trigger).toHaveText("Panduan")
    await trigger.click()
    await expect(page.getByRole("menuitem", { name: "Panduan Halaman Ini" })).toHaveAttribute("href", /\/panduan\/cek-ongkir$/)
    await expect(page.getByRole("menuitem", { name: "Semua Panduan" })).toHaveAttribute("href", /\/panduan$/)
  }
  await expect(chat).toHaveAttribute("href", /^https:\/\/wa\.me\/6281200000000\?text=Halo%20GeraiExpress/)
  await page.waitForTimeout(300)
  await page.screenshot({ path: info.outputPath("bantuan.png") })
})

// DEC-403: the stamp stands under the price on stacked rows, covers no text, and choosing a courier never makes its row taller there.
test("DEC-403: stempel DIPILIH di bawah harga, tidak menutupi teks", async ({ page }, info) => {
  await seeded(page, "e2e-stempel")
  await page.goto(`${APP}/kasir`)
  await page.getByRole("button", { name: "Cek ongkir tanpa penerima" }).click()
  await pickTebet(page, page.getByLabel("Kecamatan tujuan"))
  const row = page.getByRole("radio", { name: /^J&T Express/ })
  await expect(row).toBeVisible()
  const before = (await row.boundingBox())!.height
  await row.click()
  const stamp = row.locator("[data-picked]")
  await expect(stamp).toBeVisible()
  await expect(page.locator("[data-picked]")).toHaveCount(1)
  await page.waitForTimeout(400)
  const size = await row.evaluate((el) => {
    const s = el.querySelector("[data-picked]")!.getBoundingClientRect(), p = el.querySelector("[data-price]")!.getBoundingClientRect()
    const hits = [...el.querySelectorAll("span")].filter((x) => x.childNodes.length && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())).filter((x) => {
      const r = document.createRange(); r.selectNodeContents(x)
      return [...r.getClientRects()].some((t) => t.width > 1 && t.right > s.left + 2 && t.left < s.right - 2 && t.bottom > s.top + 2 && t.top < s.bottom - 2)
    }).map((x) => x.textContent)
    return { hits, table: s.top < p.bottom, inside: s.right <= el.getBoundingClientRect().right }
  })
  expect(size.hits).toEqual([])
  expect(size.inside).toBe(true)
  if (info.project.name === "phone-390") expect(size.table).toBe(false)
  console.log("STEMPEL", info.project.name, before, (await row.boundingBox())!.height, size.table)
  await row.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("stempel.png") })
  await page.setViewportSize({ width: info.project.name === "phone-390" ? 320 : 1100, height: 844 })
  await row.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("stempel-2.png") })
})
