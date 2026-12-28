// TASK-502 brand site (DEC-202, DEC-218, visual 03 §2): every page renders, no cookies on the apex (even with an app
// cookie present), API families 404, titles `X - GeraiExpress`, meta descriptions 120–155 chars, valid sitemap and
// robots, legal footer renders only filled fields (NULL vs filled).
import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { LAST4_NOTE } from "../../src/brand/panduan"
import { EMAIL_OUTBOX_KEEP_MS, PRUNE_GRACE_MS, YEAR_MS } from "../../src/cron/prune"
import { BACKUP_KEEP_DAYS } from "../../src/do/gerai-vault/backup"
import { DRAFT_TTL_MS } from "../../src/do/gerai-vault/minisite"

const APEX = "http://geraiexpress.localhost:8787"
const get = (path: string, headers: Record<string, string> = {}) => exports.default.fetch(`${APEX}${path}`, { headers })
const PAGES = [
  "/",
  "/fitur",
  "/ekspedisi",
  "/cara-kerja",
  "/biaya-dan-paket",
  "/simulasi-kasir",
  "/jenis-usaha",
  "/panduan",
  "/tanya-jawab",
  "/tentang-kami",
  "/hubungi-kami",
  "/ketentuan",
  "/privasi",
]

describe("brand site", () => {
  it("pages: 200, title pattern, description 120–155, canonical, single h1, no Set-Cookie even with an app cookie", async () => {
    for (const p of PAGES) {
      const r = await get(p, { cookie: "dev_ge_app=whatever" })
      expect(r.status, p).toBe(200)
      expect(r.headers.get("set-cookie"), p).toBeNull()
      const h = await r.text()
      const t = /<title>([^<]+) - GeraiExpress<\/title>/.exec(h)
      expect(t, p).not.toBeNull()
      const fullTitle = `${t![1]} - GeraiExpress`
      expect(fullTitle.length, `${p} title: ${fullTitle.length}`).toBeGreaterThanOrEqual(55)
      expect(fullTitle.length, `${p} title: ${fullTitle.length}`).toBeLessThanOrEqual(70)
      const d = /<meta name="description" content="([^"]+)">/.exec(h)![1]!
      expect(d.length, `${p}: ${d.length}`).toBeGreaterThanOrEqual(120)
      expect(d.length, `${p}: ${d.length}`).toBeLessThanOrEqual(155)
      expect(h).toContain(`<link rel="canonical" href="https://geraiexpress.localhost${p}">`)
      expect(h.match(/<h1[\s>]/g)?.length, p).toBe(1)
    }
    for (const p of ["/api/app/workspace", "/api/owner/overview", "/mcp", "/webhooks/mengantar/x", "/internal/ops/do-migrate"]) expect((await get(p)).status, p).toBe(404)
    expect((await get("/tidak-ada")).status).toBe(404)
  })

  it("only production may be indexed; staging and local copies say noindex in every page, in a header and on the sitemap", async () => {
    const { handleBrand } = await import("../../src/brand")
    const host = "geraiexpress.localhost"
    const at = (gxEnv: string, path: string) => handleBrand(new Request(`http://${host}${path}`), { ...env, GX_ENV: gxEnv } as unknown as Env, host)
    for (const p of PAGES) {
      const live = await at("production", p)
      const liveHtml = await live.text()
      expect(live.headers.get("x-robots-tag"), p).toBeNull()
      expect(liveHtml, p).toContain('<meta name="robots" content="max-image-preview:large">')
      expect(liveHtml, p).not.toContain("noindex")
      for (const gxEnv of ["staging", "local"]) {
        const copy = await at(gxEnv, p)
        expect(copy.headers.get("x-robots-tag"), `${gxEnv} ${p}`).toBe("noindex")
        expect(await copy.text(), `${gxEnv} ${p}`).toContain('<meta name="robots" content="noindex">')
      }
    }
    expect([(await at("production", "/sitemap.xml")).headers.get("x-robots-tag"), (await at("staging", "/sitemap.xml")).headers.get("x-robots-tag")]).toEqual([null, "noindex"])
    // The Worker's own entry runs as `local` in this suite.
    expect((await get("/fitur")).headers.get("x-robots-tag")).toBe("noindex")
  })

  it("sitemap lists all thirteen pages, with a day only where the content change was recorded; robots points to it", async () => {
    const sm = await (await get("/sitemap.xml")).text()
    expect(sm.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual(PAGES.map((p) => `https://geraiexpress.localhost${p}`))
    expect(sm).toContain("<loc>https://geraiexpress.localhost/</loc><lastmod>2026-12-25</lastmod>")
    expect(sm).toContain("<loc>https://geraiexpress.localhost/privasi</loc></url>")
    expect(await (await get("/robots.txt")).text()).toBe("User-agent: *\nAllow: /\nSitemap: https://geraiexpress.localhost/sitemap.xml\n")
  })

  it("legal footer: NULL fields render nothing; filled fields render (DEC-218)", async () => {
    await env.DB.prepare("UPDATE platform_legal_profile SET legal_name = NULL, nib = NULL, registered_address = NULL, pse_registration_number = NULL WHERE id = 1").run()
    const empty = await (await get("/")).text()
    expect(empty).not.toMatch(/NIB |Terdaftar PSE|PT /)
    expect(empty).toContain("© ")
    await env.DB.prepare("UPDATE platform_legal_profile SET legal_name = 'PT Contoh Kirim Nusantara', nib = '1234567890123', registered_address = 'Jl. Contoh Raya No. 1, Bandung' WHERE id = 1").run()
    const filled = await (await get("/")).text()
    expect(filled).toContain("PT Contoh Kirim Nusantara · NIB 1234567890123 · Jl. Contoh Raya No. 1, Bandung")
    expect(filled).not.toContain("Terdaftar PSE")
    expect(await (await get("/ketentuan")).text()).toContain("dioperasikan oleh PT Contoh Kirim Nusantara")
    await env.DB.prepare("UPDATE platform_legal_profile SET legal_name = NULL, nib = NULL, registered_address = NULL WHERE id = 1").run()
  })

  it("simulasi kasir works without login and calls no API", async () => {
    const h = await (await get("/simulasi-kasir")).text()
    expect(h).toContain('id="rates"')
    expect(h).not.toMatch(/fetch\(|\/api\//)
  })

  it("DEC-245 assets: only the BRAND_ASSETS allow-list is served on the apex (GET/HEAD), with type, cache and no cookie", async () => {
    const allowed: Array<[string, string]> = [
      ["/couriers/jne.svg", "image/svg+xml"],
      ["/couriers/spx.svg", "image/svg+xml"],
      ["/og-geraiexpress.png", "image/png"],
      ["/logo-192.png", "image/png"],
      ["/pemilik-gerai.webp", "image/webp"],
      ["/pelanggan-gerai.webp", "image/webp"],
      ["/kurir-gerai.webp", "image/webp"],
    ]
    for (const [p, type] of allowed) {
      for (const method of ["GET", "HEAD"]) {
        const r = await exports.default.fetch(`${APEX}${p}`, { method, headers: { cookie: "dev_ge_app=whatever" } })
        expect(r.status, `${method} ${p}`).toBe(200)
        expect(r.headers.get("content-type"), p).toContain(type)
        expect(r.headers.get("cache-control"), p).toBe("public, max-age=86400")
        expect(r.headers.get("x-content-type-options"), p).toBe("nosniff")
        expect(r.headers.get("set-cookie"), p).toBeNull()
        await r.body?.cancel()
      }
    }
    // Anything else in the app bundle (SPA shell, hashed JS, maps, the /app prefix itself, Ninja) stays 404.
    for (const p of ["/couriers/ninja.svg", "/app/logo.svg", "/index.html", "/assets/", "/manifest.webmanifest", "/logo.svg.map", "/three.min.js", "/hero-studio-3d.min.js", "/loket-mitra-3d.webp", "//couriers/jne.svg", "/couriers%2Fjne.svg", "/couriers/../index.html"]) {
      const r = await get(p)
      expect(r.status, p).toBe(404)
      expect(r.headers.get("set-cookie"), p).toBeNull()
      await r.body?.cancel()
    }
    expect((await get("/couriers/jne.svg/")).status).toBe(200)
    expect((await exports.default.fetch(`${APEX}/couriers/jne.svg`, { method: "POST" })).status).toBe(404)
  })

  it("DEC-328: no page loads a script file or a 3D engine; the demos call no API; the home stays under 40 KB compressed", async () => {
    for (const p of PAGES) {
      const h = await (await get(p)).text()
      expect(h, p).not.toMatch(/<script[^>]*\ssrc=|<canvas|three\.min/)
    }
    for (const p of ["/", "/simulasi-kasir"]) expect(await (await get(p)).text(), p).not.toMatch(/fetch\(|XMLHttpRequest|\/api\//)
    const home = await (await get("/")).text()
    const gz = await new Response(new Blob([home]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
    expect(gz.byteLength).toBeLessThan(40_000)
  })

  it("DEC-245 / DEC-256 copy stays truthful: nine couriers, up-to-25% discount never tied to a courier name, no KYC, catalog services, real volumetric rule", async () => {
    const pages = await Promise.all(PAGES.map(async (p) => [p, await (await get(p)).text()] as const))
    const all = pages.map(([, h]) => h).join("\n")
    for (const banned of ["Ninja", "10+ ekspedisi", "10+ kurir", "KYC", "SAMEDAY", "Next Day", "BIGPACK", "J&amp;T Cargo", "JTR", "GOKIL", "iDtruck", "SAP Lite", "Pos Kargo", "08.30", "20%–30%"]) {
      expect(all, banned).not.toContain(banned)
    }
    // DEC-256 public landing promo: "sampai 25%" appears on `/` and `/biaya-dan-paket`, never quotes 30% in visible copy,
    // and NEVER names a courier in any sentence/clause that mentions a discount percentage.
    const home = pages.find(([p]) => p === "/")![1]
    const biaya = pages.find(([p]) => p === "/biaya-dan-paket")![1]
    expect(home.toLowerCase()).toContain("sampai 25%")
    expect(biaya.toLowerCase()).toContain("sampai 25%")
    expect(biaya).toContain('data-profit')
    const courierRe = /\b(jne|j&t|j&amp;t|sicepat|sap express|sap cargo|lion parcel|anteraja|idexpress|pos indonesia|spx)\b/i
    for (const [p, html] of pages) {
      const textOnly = html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ")
      expect(textOnly, `${p}: must not quote 30% master rate publicly`).not.toContain("30%")
      for (const sentence of textOnly.split(/[.!?\n]+/)) {
        if (/diskon|25\s*%/i.test(sentence)) {
          expect(sentence, `${p}: courier name tied to discount copy -> ${sentence.trim()}`).not.toMatch(courierRe)
        }
      }
    }
    const eks = await (await get("/ekspedisi")).text()
    expect(eks).toContain("<code>4.000</code> untuk JNE Reguler dan iDexpress Cargo, <code>6.000</code> untuk layanan lain")
    expect([...eks.matchAll(/<img src="\/couriers\/(\w+)\.svg"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i)).toHaveLength(9)
    for (const cargo of ["JNE Cargo", "SiCepat Cargo", "SAP Cargo", "iDexpress Cargo"]) expect(eks).toContain(`${cargo} (≥ 5 kg, Non-COD)`)
    const standard = biaya.slice(biaya.indexOf('<div class="readout" data-plan="standar"'), biaya.indexOf('<div class="readout" data-plan="pro"'))
    expect(standard).toContain("Kunci API toko &amp; konektor MCP")
    expect(standard).toContain("Diskon ongkir mitra sampai 25%")
    expect(biaya).toContain("pelanggan tetap membayar tarif publik")
  })
})

// What the public pages say about data, returns, masking and claims is what the code and DEC-231 allow.
describe("brand site states facts (SITE-06, SITE-07, SITE-09, WORDS-05, FACTS-10)", () => {
  const text = async (p: string) => (await (await get(p)).text()).replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&")

  it("/privasi: every kind of data that is stored, who receives it, the rights, and the periods the jobs apply", async () => {
    const h = await text("/privasi")
    expect(h).toContain("NPWP gerai bila diisi, nama, nomor telepon, dan alamat lengkap penerima, nama dan nomor telepon pengirim serta alamatnya bila diisi, isi dan nilai barang, nilai COD")
    expect(h).toContain("data serta tanda terima kurir (nama, nomor HP, nomor kendaraan, tanda tangan, dan foto) pada Surat Jalan, foto paket untuk retur atau klaim")
    expect(h).not.toContain("alamat kecamatan tujuan")
    expect(h).toContain("Data yang diperlukan untuk pengiriman diteruskan ke Mengantar dan perusahaan ekspedisi yang dipilih agar paket dapat diantar.")
    expect(h).toContain("Anda dapat meminta akses, perbaikan, penghentian pemrosesan, penghapusan, atau menarik persetujuan. Permintaan dipenuhi sepanjang tidak bertentangan dengan kewajiban hukum dan penyelesaian kiriman.")
    const day = 86_400_000
    expect(YEAR_MS).toBe(365 * day)
    expect(h).toContain(`dihapus ${PRUNE_GRACE_MS / day} hari setelah kedaluwarsa, kecuali sesi terakhir tiap akun.`)
    expect(h).toContain(`Catatan email yang kami kirim: ${EMAIL_OUTBOX_KEEP_MS / day} hari.`)
    expect(h).toContain("Undangan kasir: 12 bulan setelah kedaluwarsa.")
    expect(h).toContain("Perangkat dikenal: 12 bulan setelah terakhir dipakai.")
    expect(h).toContain(`Cadangan harian data gerai: ${BACKUP_KEEP_DAYS} hari.`)
    expect(h).toContain(`berlaku ${DRAFT_TTL_MS / 3_600_000} jam, lalu dihapus saat sistem memeriksa status kiriman gerai berikutnya.`)
    expect(h).toContain("disimpan selama gerai memakai layanan; belum ada penghapusan otomatis.")
  })

  it("the 4-digit check: one sentence on every page that mentions it", async () => {
    expect(LAST4_NOTE).toBe("Setelah paket terkirim, nama penerima dapat dibuka dengan 4 angka terakhir nomor HP penerima. Nomor HP, alamat, dan nilai COD tidak pernah ditampilkan.")
    for (const p of ["/tanya-jawab", "/privasi", "/hubungi-kami", "/panduan"]) expect(await text(p), p).toContain(LAST4_NOTE)
    for (const p of PAGES) expect(await text(p), p).not.toMatch(/Rincian lengkap|[Rr]incian penerima/)
  })

  it("no page promises an hourly status: with a healthy webhook the check behind it runs once a day", async () => {
    for (const p of PAGES) expect(await text(p), p).not.toMatch(/setiap jam/i)
    expect(await text("/cara-kerja")).toContain("Status paket diperbarui otomatis dari Mengantar")
  })

  it("no page promises a rack, calls Kode Ambil a PIN, or offers insurance", async () => {
    for (const p of PAGES) {
      const h = await text(p)
      expect(h, p).not.toMatch(/\brak(nya)?\b/i)
      expect(h, p).not.toMatch(/\bPIN\b/)
      expect(h, p).not.toMatch(/asuransi/i)
    }
    expect(await text("/fitur")).toContain("Paket gagal kirim yang kembali dipindai ke Meja Retur dan dicatat kondisinya.")
    expect(await text("/tanya-jawab")).toContain("Sistem mencatat kondisi paket dan membuat Kode Ambil unik")
  })

  it("/simulasi-kasir: cargo is listed only for the couriers that have it on /ekspedisi", async () => {
    const h = await (await get("/simulasi-kasir")).text()
    for (const cargo of ["JNE Cargo", "SiCepat Cargo", "SAP Cargo", "iDexpress Cargo"]) expect(h).toContain(`"name":"${cargo}"`)
    expect(h).not.toContain("cargoBase")
    expect(h).toContain("Belum termasuk biaya COD (contoh)")
  })

  it("SITE-06: no public marketing page advertises sender or label masking; freed slots show proven features; /panduan notes opt-in", async () => {
    const MARKETING_PAGES = PAGES.filter((p) => p !== "/panduan" && p !== "/privasi")
    const bannedPatterns = [
      /penyamaran/i,
      /\bmasking\b/i,
      /atas nama toko/i,
      /nama toko(?:nya)?\s+di label/i,
      /Dropship Toko/i,
      /Label paket dropship/i,
      /Mode dropshipper/i,
      /Tiga lapis privasi/i,
      /kiriman dropship/i,
      /Operasional Harian, Dropship/i,
    ]
    for (const p of MARKETING_PAGES) {
      const raw = (await (await get(p)).text()).replace(/<style>[\s\S]*?<\/style>/g, " ")
      for (const re of bannedPatterns) expect(raw, `${p} must not match ${re}`).not.toMatch(re)
    }

    const home = await (await get("/")).text()
    const bento = home.slice(home.indexOf('<div class="bento" data-bento'), home.indexOf('</div>\n<p class="note">Ilustrasi fitur', home.indexOf("data-bento")))
    expect(bento).toContain('<span class="idx">03</span><h3>Paket massal Excel &amp; CSV</h3>')
    expect(bento).toContain("200 baris")
    expect(bento).toContain("Hingga 50 label")

    const fitur = await (await get("/fitur")).text()
    expect(fitur).toContain('<span class="idx">02</span><h3>Pemisahan tampilan pelanggan, lacak publik, dan kasir</h3>')
    expect(fitur).toContain("<div><dt>Halaman lacak publik</dt><dd>Tanpa nomor HP, alamat, &amp; COD</dd></div>")
    expect(fitur).toContain("<dt>Riwayat COD penerima</dt><dd>Saat memilih penerima di Kiriman Satuan")

    const faq = await (await get("/tanya-jawab")).text()
    expect(faq).toContain('<h2 id="operasional-retur-title">Operasional Harian &amp; Retur</h2>')
    expect(faq).toContain("<summary>Bisakah pelanggan toko online mengirim banyak paket sekaligus?</summary>")
    expect(faq).toContain("berkas Excel atau CSV hingga 200 baris di menu Paket Massal")
    expect(faq).toContain("hingga 50 paket per berkas di Cetak Resi Massal")
    expect(faq).toContain('kirim massal Excel/CSV, dan akses kasir.')
    expect(home).toContain("<summary>Bisakah pelanggan toko online mengirim banyak paket sekaligus?</summary>")

    const panduan = await text("/panduan")
    expect(panduan).toContain("Dropship")
    expect(panduan).toContain("nama toko hanya tercetak di label bila fitur ini sudah aktif untuk gerai Anda dan dinyalakan di Pengaturan › Label & Privasi")
  })

  it("/panduan: connection states, who voids, the drop-off agent, goods value and damage claims with their sources", async () => {
    const h = await text("/panduan")
    expect(h).toContain("Tulisan Status otomatis aktif, Webhook aktif, atau Sinkron otomatis aktif berarti gerai sudah terhubung; status kiriman diperbarui otomatis.")
    expect(h).toContain("Membatalkan pembayaran, atau kiriman yang sudah dibayar, dilakukan pemilik gerai.")
    expect(h).toContain("pakai Diantar Sendiri ke Agen. Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.")
    expect(h).not.toContain("Mandiri ke Cabang")
    expect(h).toContain("Nilai ini menjadi dasar penggantian Mengantar bila paket hilang atau rusak, tanpa biaya tambahan.")
    expect(h).toContain("Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir.")
    expect(h).toContain("Klaim paket rusak perlu video unboxing dan harus dilaporkan paling lambat 3 hari setelah paket diterima. Jika hitungan mundur di Bisa Klaim lebih singkat, ikuti hitungan mundur itu.")
    const html = await (await get("/panduan")).text()
    for (const id of ["6046101", "14715380"]) expect(html).toContain(`href="https://help.mengantar.com/id/articles/${id}-`)
    // Both roles keep the article: a Kasir still settles `Bayar nanti` and cancels an unpaid parcel.
    expect(html).toMatch(/<section class="guide" id="bayar-batal"[^>]*data-who="pemilik kasir"/)
  })
})

// DEC-247 Borderless White-Gallery: one header with the phone [Masuk] [menu] dropdown on all pages, the dark
// closing band retired, no slop eyebrows or orphan links, porcelain closing + footer, the asymmetric radio pricing,
// the product screenshot served from the allow-list, and the Indonesian validation net on every page.
describe("brand site DEC-247", () => {
  const html = (p: string) => get(p).then((r) => r.text())

  it("one header on every page: desktop nav + Masuk + Daftar Gerai, phone [Masuk] [menu] with an inert dropdown", async () => {
    for (const p of PAGES) {
      const h = await html(p)
      expect(h.match(/<header class="hdr">/g)?.length, p).toBe(1)
      const nav = /<nav class="dnav" aria-label="Menu utama">(.*?)<\/nav>/.exec(h)![1]!
      expect([...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]), p).toEqual(["/fitur", "/ekspedisi", "/cara-kerja", "/biaya-dan-paket", "/simulasi-kasir", "/jenis-usaha", "/panduan", "/tanya-jawab", "/tentang-kami", "/hubungi-kami"])
      if (!["/", "/ketentuan", "/privasi"].includes(p)) expect(nav, p).toContain(`<a href="${p}" aria-current="page">`)
      else expect(nav, p).not.toContain("aria-current")
      expect(h, p).toContain('<a class="login-lk" href="http://app.geraiexpress.localhost:8787/masuk">Masuk</a>')
      expect(h, p).toContain('<a class="hround acct" href="http://app.geraiexpress.localhost:8787/masuk" aria-label="Masuk"')
      expect(h, p).toContain('<button type="button" id="mnav-btn" class="hround burger" aria-label="Buka menu navigasi" aria-expanded="false" aria-controls="mnav">')
      expect(h, p).toContain('<nav id="mnav" class="mnav" aria-label="Menu navigasi" inert>')
      const menu = h.slice(h.indexOf('<nav id="mnav"'), h.indexOf("</nav>", h.indexOf('<nav id="mnav"')))
      expect([...menu.matchAll(/<span class="r-h">([^<]+)<\/span>/g)].length, p).toBe(5)
      expect(menu.match(/<a href="\/[a-z-]+"/g)?.length, p).toBe(10)
      expect(menu, p).toMatch(/<a class="cta" href="[^"]+\/daftar">Daftar Gerai<\/a><a class="mnav-sec" href="[^"]+\/masuk">Masuk<\/a>/)
      // DEC-328: the drawn wordmark, once as a symbol, used in the header and the footer.
      expect(h.match(/<symbol id="gx-wm"/g)?.length, p).toBe(1)
      expect(h.match(/<use href="#gx-wm"/g)?.length, p).toBe(2)
      // Legal links share the last line with the copyright, outside the link columns.
      const foot = h.slice(h.indexOf('<div class="flegal">'), h.indexOf("</footer>"))
      expect(foot, p).toMatch(/<p>© \d{4} GeraiExpress<\/p>\n<nav aria-label="Legal"><a href="\/ketentuan">Ketentuan Layanan<\/a><a href="\/privasi">Kebijakan Privasi<\/a><a href="\/hubungi-kami#pengaduan">Pengaduan Konsumen<\/a><\/nav>/)
      expect(h, p).not.toContain('<details class="mnav"')
      // Without JS the menu button is replaced by a link to the footer site map.
      expect(h, p).toContain('<a class="hround nojs-menu" href="#peta-situs"')
      expect(h, p).toContain('id="peta-situs"')
    }
  })

  it("white gallery: no dark #061B52 band, no eyebrow pills, no orphan trailing links, porcelain closing on all pages", async () => {
    for (const p of PAGES) {
      const h = await html(p)
      expect(h.toUpperCase(), p).not.toContain("#061B52")
      expect(h, p).not.toContain('class="deep"')
      expect(h, p).not.toContain("pill-eyebrow")
      expect(h, p).not.toContain("next-links")
      expect(h, p).not.toMatch(/Pelajari [^<]*→/)
      expect(h, p).not.toContain('class="ic"')
      expect(h, p).toContain('<section class="closing" aria-labelledby="tutup-title">')
      expect(h, p).toContain('<footer class="ftr">')
    }
    const css = /<style>([\s\S]*?)<\/style>/.exec(await html("/"))![1]!
    expect(css).toContain("--tile:#F4F6FA")
    expect(css).toContain("--hairline:1px solid rgba(15,23,42,.07)")
    expect(css).toContain("footer.ftr{background:#0a1a52;color:#c9d4f5")
    expect(css).toMatch(/\.faq details\{border-bottom:var\(--hairline\)\}/)
  })

  it("home: Tinjau Tarif Loket card on a porcelain stage, nine courier tiles, 12-col bento 01-06, product screenshot", async () => {
    const h = await html("/")
    expect(h).toContain('<div class="stage"><aside class="float" aria-labelledby="demo-title">')
    expect(h).toContain('<h3 id="demo-title" class="demo-title">Tinjau Tarif Loket</h3>')
    expect(h).not.toMatch(/Pratinjau/)
    // Addendum 2026-12-26: nine couriers sit in one static balanced band (no duplicate marquee track).
    expect(h.match(/<div class="pband">\n<ul class="mq-list" aria-label="Sembilan ekspedisi mitra Mengantar">(<li class="pbadge"><img src="\/couriers\/\w+\.svg" alt="[^"]+"[^>]*><\/li>){9}<\/ul>\n<\/div>/)).not.toBeNull()
    expect(h).not.toContain('mq-list" aria-hidden="true"')
    expect(h).not.toContain("mq-pause")
    const eksp = await html("/ekspedisi")
    expect(eksp.match(/<div class="pband pgrid-gap"><ul class="pgrid" aria-label="Sembilan ekspedisi mitra Mengantar">(<li class="pbadge"><img src="\/couriers\/\w+\.svg" alt="[^"]+"[^>]*><\/li>){9}<\/ul><\/div>/)).not.toBeNull()
    const bento = h.slice(h.indexOf("<div class=\"bento\" data-bento"), h.indexOf("</div>\n<p class=\"note\">Ilustrasi fitur", h.indexOf("data-bento")))
    expect([...bento.matchAll(/<article class="tile ([^"]+)">/g)].map((m) => m[1])).toEqual(["s6", "s6", "s4", "s4", "s4 b5", "s12"])
    expect([...bento.matchAll(/<span class="idx">(\d\d)<\/span>/g)].map((m) => m[1])).toEqual(["01", "02", "03", "04", "05", "06"])
    expect(bento).not.toMatch(/<a /)
    const img = /<img src="\/produk-kasir-loket\.webp"[^>]*>/.exec(h)![0]
    // DEC-250 (supervisor): eager, so a fast scroll never shows an empty white pedestal.
    expect(img).toContain('width="1440" height="900" decoding="async"')
    expect(img).not.toContain("loading=")
    const alt = /alt="([^"]*)"/.exec(img)![1]!
    expect(alt.length).toBeGreaterThanOrEqual(10)
    expect(alt.length).toBeLessThanOrEqual(125)
  })

  it("/biaya-dan-paket: native radio tiers + readouts (:has, JS data-active, forced-colors) and an open comparison without brands", async () => {
    const h = await html("/biaya-dan-paket")
    expect([...h.matchAll(/<input type="radio" name="paket" value="(\w+)"( checked)?>/g)].map((m) => `${m[1]}${m[2] ?? ""}`)).toEqual(["standar checked", "pro"])
    expect(h).toContain("Mitra Gerai Standar")
    expect(h).toContain("Mitra Gerai + Domain Sendiri (Pro)")
    expect(h).toContain('<div class="readout" data-plan="standar" data-active>')
    expect(h).toContain('<div class="readout" data-plan="pro">')
    // No invented Pro price: the Pro tier asks the visitor to contact the partnership team.
    const pro = h.slice(h.indexOf('<div class="readout" data-plan="pro">'), h.indexOf("</ul>", h.indexOf('<div class="readout" data-plan="pro">')))
    expect(pro).toContain("Hubungi kami")
    expect(pro).not.toMatch(/Rp\s?\d/)
    expect(pro).toContain('href="/hubungi-kami"')
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!
    expect(css).toContain(".pricing:has(input[value=standar]:checked) .readout[data-plan=standar]")
    expect(css).toContain("@supports not selector(:has(*)){.readout[data-active]{display:grid}")
    expect(css).toContain("@media(forced-colors:active)")
    expect(h).toContain('r.addEventListener("change",sync)')
    // DEC-247A home parity: the pricing block lives on / and /biaya-dan-paket only (one per page).
    for (const p of PAGES.filter((x) => x !== "/biaya-dan-paket" && x !== "/")) expect(await html(p), p).not.toContain("data-pricing")
    for (const p of ["/", "/biaya-dan-paket"]) expect((await html(p)).match(/<div class="pricing" data-pricing>/g), p).toHaveLength(1)
    const cmp = h.slice(h.indexOf('<table class="cmp">'), h.indexOf("</table>", h.indexOf('<table class="cmp">')))
    expect([...cmp.matchAll(/<th scope="col"[^>]*>(?:<span[^>]*><\/span>)?([^<]+)<\/th>/g)].map((m) => m[1])).toEqual(["Kebutuhan loket", "Manual ekspedisi satu-satu", "Sistem keagenan kunci perangkat", "GeraiExpress"])
    expect(cmp.match(/<td class="ours"/g)?.length).toBe(7)
    for (const brand of ["Pos Aja", "Mitra Bukalapak", "Shopee", "Tokopedia", "Lazada", "Kioser", "Agen46"]) expect(cmp, brand).not.toContain(brand)
  })

  it("/tanya-jawab: open hairline <details> rows, no boxed cards", async () => {
    const h = await html("/tanya-jawab")
    expect(h.slice(h.indexOf("<main"), h.indexOf("</main>")).match(/<details[ >]/g)?.length).toBe(16)
    // DEC-247B: four 4fr/8fr groups, each reachable from a pill in the page head.
    const ids = [...h.matchAll(/<section class="fgroup" id="([a-z-]+)"/g)].map((m) => m[1])
    expect(ids).toEqual(["pendaftaran-lokasi", "perangkat-cetak", "saldo-cod-keuangan", "operasional-retur"])
    const head = h.slice(h.indexOf('<section class="phead"'), h.indexOf("</section>", h.indexOf('<section class="phead"')))
    expect([...head.matchAll(/<a href="#([a-z-]+)">/g)].map((m) => m[1])).toEqual(ids)
    expect(h).not.toContain('class="card"')
  })

  it("DEC-328 home: the named gerai, its four parts of the day, seven blocks, courier marquee and the street of shops", async () => {
    const h = await html("/")
    // First screen: what it is, one field that submits to the registration form of the app, and a complete picture.
    const hero = h.slice(h.indexOf('<section class="hero"'), h.indexOf("</section>", h.indexOf('<section class="hero"')))
    expect(hero).toContain('<h1 id="h-title">Buka agen kirim paket di toko Anda</h1>')
    expect(hero).toMatch(/<form class="h-form" action="[^"]+\/daftar" method="get">\n<label for="h-name">/)
    expect(hero).toContain('<input id="h-name" name="nama" type="text" maxlength="80"')
    expect([...hero.matchAll(/data-d="(\w+)" aria-pressed="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["pagi true", "siang false", "sore false", "malam false"])
    expect(hero.match(/<button type="button" data-preset="[^"]+">/g)).toHaveLength(3)
    expect(hero.match(/data-d="\w+"[^>]*><svg /g)).toHaveLength(4)
    // The two people who are not on stage in the morning are fetched later, not with the page.
    expect(hero).toContain('<image class="owner" href="/pemilik-gerai.webp"')
    expect([...hero.matchAll(/data-href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/pelanggan-gerai.webp", "/kurir-gerai.webp"])
    expect((await get("/")).headers.get("content-security-policy")).toContain("form-action 'self' http://app.geraiexpress.localhost:8787")
    // Seven blocks after the hero: intro, partners, shops, bento, screenshot, pricing, FAQ (+ the shared closing).
    const main = h.slice(h.indexOf("</section>", h.indexOf('<section class="hero"')))
    expect([...main.matchAll(/<section class="([^"]+)"(?: id="[^"]+")?(?: aria-labelledby="([^"]+)")?/g)].map((m) => m[2] ?? m[1])).toEqual([
      "coba-title", "mitra-title", "toko-title", "enam-title", "layar-title", "paket-title", "faq-title", "tutup-title",
    ])
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!
    // Addendum 2026-12-26: static balanced courier band (5+4 wrap below 1024px, 1 row of 9 at >= 1024px, uniform height).
    expect(css).toContain(".mq-list,.pgrid{list-style:none;margin:0 auto;padding:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;--logo-h:15px;gap:14px 12px;max-width:380px}")
    expect(css).toContain("@media(min-width:640px){.mq-list,.pgrid{--logo-h:25px;gap:18px 26px;max-width:580px}}")
    // The logos stand on the page itself: no panel behind them.
    expect(css).toContain(".pband{padding:6px 0}")
    expect(css).toContain("@media(min-width:1024px){.mq-list,.pgrid{--logo-h:22px;gap:16px 22px;max-width:none;flex-wrap:nowrap}}")
    expect(css).toContain(".pbadge img{display:block;height:var(--logo-h);width:auto;max-width:100%;max-height:none}")
    expect(css).toContain("html:not(.js) .h-presets{display:none}")
    expect(css).not.toContain("@keyframes gx-mq")
    expect(css).not.toContain(".mq-pause")
    const street = h.slice(h.indexOf('<ul class="street">'), h.indexOf("</ul>", h.indexOf('<ul class="street">')))
    const page = await html("/jenis-usaha")
    const ids = [...street.matchAll(/<a href="\/jenis-usaha#([a-z-]+)">/g)].map((m) => m[1])
    expect(ids).toEqual(["konter-pulsa", "fotokopi", "warung", "laundry", "koperasi", "toko-online"])
    for (const id of ids) expect(page, id).toContain(`id="${id}" aria-labelledby="${id}-title"`)
    expect(css).toContain("[data-home] main .readout .incl{margin-top:14px;gap:6px;font-size:.9rem}")
  })

  it("homepage interactive parcel flow and selectable estimate: controls, SSR fallback rows, live regions, no-JS rules", async () => {
    const h = await html("/")
    for (const id of ['id="h-open-btn"', 'data-h-k="lion"', 'data-h-k="jne"', 'data-h-k="sicepat"', 'id="h-scan-ok"', 'id="h-scan-bad"', 'id="h-match-ok"', 'id="h-match-miss"', 'id="h-live"', 'id="e-host"', 'id="h-wt"', 'id="h-qmeta"', 'id="h-picked"', 'id="e-live"']) {
      expect(h, id).toContain(id)
    }
    expect(h).toContain('data-open="1"')
    expect(h).not.toContain('<ul class="rates rates-logo" id="h-list" aria-live="polite">')
    const estList = h.slice(h.indexOf('<ul class="rates rates-logo" id="h-list">'), h.indexOf("</ul>", h.indexOf('id="h-list"')))
    expect(estList.match(/<li>/g)).toHaveLength(4)
    for (const name of ["Lion Parcel · REGPACK", "J&amp;T Express · EZ", "SiCepat · REG", "JNE · REG"]) expect(estList, name).toContain(name)
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!
    for (const rule of ["html:not(.js) .hd-act{display:none}", "html:not(.js) .h-wt{display:none}", "html:not(.js) .e-pick{display:none}"]) {
      expect(css, rule).toContain(rule)
    }
  })

  it("DEC-328 /tentang-kami, complaints and structured data: who holds the money, the ministry line, a zero-price offer", async () => {
    const t = await html("/tentang-kami")
    expect(t).toContain("Tidak menyimpan uang pelanggan maupun saldo gerai; hanya mencatat dan mencocokkan")
    expect(t).toContain('"@type":"AboutPage"')
    const c = await html("/hubungi-kami")
    expect(c).toContain('id="pengaduan"')
    expect(c).toContain("pengaduan.konsumen@kemendag.go.id")
    expect(c).toContain('"@type":"ContactPage"')
    for (const p of PAGES) {
      const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(await html(p))![1]!) as { "@graph": Array<Record<string, unknown>> }
      const types = ld["@graph"].map((n) => n["@type"])
      expect(types[0], p).toBe("Organization")
      if (p !== "/") expect(types.at(-1), p).toBe("BreadcrumbList")
      // Never a rating or review: there is none to show.
      expect(JSON.stringify(ld), p).not.toMatch(/aggregateRating|"review"/i)
    }
    const app = (JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(await html("/"))![1]!) as { "@graph": Array<Record<string, unknown>> })["@graph"].find((n) => n["@type"] === "SoftwareApplication")!
    expect(app.offers).toMatchObject({ price: "0", priceCurrency: "IDR" })
  })

  it("DEC-247B inner pages: centered PageHead with eyebrow pill and dot grid on all twelve inner pages", async () => {
    const eyebrows: Record<string, string> = {
      "/fitur": "Fitur loket", "/ekspedisi": "Jaringan kurir", "/cara-kerja": "Alur kemitraan", "/biaya-dan-paket": "Skema kemitraan",
      "/simulasi-kasir": "Simulasi meja kasir", "/panduan": "Panduan pengguna", "/tanya-jawab": "Pusat jawaban", "/hubungi-kami": "Hubungi kami",
      "/ketentuan": "Ketentuan layanan", "/privasi": "Kebijakan privasi", "/jenis-usaha": "Jenis usaha", "/tentang-kami": "Tentang kami",
    }
    for (const [p, eyebrow] of Object.entries(eyebrows)) {
      const h = await html(p)
      expect(h, p).toMatch(new RegExp(`<section class="phead" aria-labelledby="page-title"><div class="dots" aria-hidden="true"></div><div class="wrap head">\n<p class="eyebrow"><span class="esq" aria-hidden="true"></span>${eyebrow}</p>\n<h1 id="page-title">`))
      expect(h.match(/<h1[ >]/g)?.length, p).toBe(1)
    }
    const css = await (await get("/")).text()
    expect(css).toContain("radial-gradient(rgb(15 23 42 / .09) 1px,transparent 1.4px);background-size:22px 22px")
    expect(css).toContain(".phead .head{position:relative;display:grid;gap:16px;justify-items:center;text-align:center}")
  })

  it("DEC-247B /fitur: six alternating pillar rows (screen, artifacts, specs) and the everyday capability list", async () => {
    const h = await html("/fitur")
    const rows = [...h.matchAll(/<article class="prow( flip)?" id="([a-z-]+)"/g)]
    expect(rows.map((m) => m[2])).toEqual(["kasir", "kirim-dari-rumah", "paket-massal", "pickup", "retur", "keuangan"])
    expect(rows.map((m) => Boolean(m[1]))).toEqual([false, true, false, true, false, true])
    // Each point is one grid item (a bare <code> would otherwise become its own column).
    expect(h.match(/<ul class="sqlist">(?:<li><span>[^]*?<\/span><\/li>){3}<\/ul>/g)?.length).toBe(6)
    expect(h).toContain('<figure class="shot pshot"><div class="shot-stage"><img src="/produk-kasir-loket.webp"')
    expect(h.match(/<dl class="spec"/g)?.length).toBe(2)
    expect(h).toContain("<dt>200 baris</dt>")
    const caps = h.slice(h.indexOf('<dl class="caps">'), h.indexOf("</dl>", h.indexOf('<dl class="caps">')))
    expect(caps.match(/<div><dt>/g)?.length).toBe(6)
    expect(h).toContain('<h2 id="harian-title">Dan yang Anda perlukan setiap hari</h2>')
    expect(h).not.toContain('class="grid3"')
  })

  it("DEC-247B /cara-kerja: jump strip, five step rows with roles, and the motion-guarded pipeline", async () => {
    const h = await html("/cara-kerja")
    expect([...h.matchAll(/<li><a href="#(langkah-\d)">/g)].map((m) => m[1])).toEqual(["langkah-1", "langkah-2", "langkah-3", "langkah-4", "langkah-5"])
    expect(h.match(/<article class="prow( flip)?" id="langkah-\d"/g)?.length).toBe(5)
    expect(h.match(/<dl class="who"><div><dt>[^<]+<\/dt><dd>[^<]+<\/dd><\/div><div><dt>Sistem GeraiExpress &amp; Mengantar<\/dt>/g)?.length).toBe(5)
    expect(h).toContain('<section class="sec tight pipeline" aria-labelledby="alur-title" data-pipeline>')
    expect(h.match(/<li class="stop" style="--n:\d">/g)?.length).toBe(5)
    expect(h).toContain('<li class="pulse" aria-hidden="true"></li>')
    expect(h).toContain('IntersectionObserver" in window)||matchMedia("(prefers-reduced-motion: reduce)").matches)return')
    expect(h).toContain("@media(prefers-reduced-motion:reduce){.pipeline .node,.pipeline .pulse{animation:none!important")
    expect(h).not.toContain('<ol class="steps">')
    // Sol R1 P1: the two payment paths are told apart (spec 02 §3.3) — Non-COD pays at the counter and is debited at
    // issue; COD is paid by the recipient to the courier and netted from the COD credit when it settles.
    const pipe = h.slice(h.indexOf('<ol class="pipe">'), h.indexOf("</ol>", h.indexOf('<ol class="pipe">')))
    // Sol R2: COD Barang vs COD Ongkir (DFOD): the service fee is Non-COD/DFOD only (spec 02 §3.3 `S`), and COD credits
    // net proceeds (Mengantar deducts its charges) rather than debiting the seller balance.
    expect(pipe).toContain("COD Barang dan COD Ongkir: penerima membayar tagihan kurir saat paket tiba. Biaya jasa loket hanya untuk Non-COD dan COD Ongkir.")
    expect(pipe).toContain("(hanya Non-COD yang memotong saldo saat itu)")
    expect(pipe).toContain("Untuk COD, Mengantar memotong ongkir dan biaya COD dari dana tagihan, lalu mengkreditkan sisanya ke saldo.")
    expect(h).toContain("COD Barang: hanya packing bila dipilih. COD Ongkir: packing dan biaya jasa loket bila ada.")
    expect(h).toContain("COD tidak memotong saldo: Mengantar memotong ongkir dan biaya COD dari dana tagihan, lalu mengkreditkan sisanya ke saldo.")
    expect(h).toContain("apakah saldo dipotong saat resi terbit (Non-COD) atau menerima dana COD bersih")
    for (const wrong of ["Pelanggan membayar tarif publik di loket dan kasnya tercatat", "dilewati setiap kiriman, dicatat otomatis", "biaya packing dan layanan untuk COD", "packing atau biaya layanan bila ada", "kapan saldo terpotong"])
      expect(h, wrong).not.toContain(wrong)
  })

  it("DEC-247B /hubungi-kami: two borderless porcelain panels, partners vs senders and recipients", async () => {
    const h = await html("/hubungi-kami")
    expect([...h.matchAll(/<section class="cpanel" aria-labelledby="([a-z-]+)">\n<h2 id="\1">([^<]+)<\/h2>/g)].map((m) => m[2])).toEqual([
      "Calon Mitra &amp; Pemilik Gerai",
      "Pengirim / Penerima Paket di Salah Satu Gerai",
    ])
    expect(h).toMatch(/<a href="[^"]+\/masuk">Masuk ke Beranda Gerai<\/a>/)
    expect(h).toContain("UU PDP")
    expect(h).not.toContain('class="tile"')
  })

  it("DEC-247B /simulasi-kasir: zero native <select>, four custom listboxes feeding hidden inputs", async () => {
    const h = await html("/simulasi-kasir")
    expect(h).not.toMatch(/<select[ >]/)
    const ids = [...h.matchAll(/<div class="sel" data-sel><input type="hidden" id="(\w+)" value="[^"]*">\n<button type="button" id="\1-btn" class="sel-btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="\1-list" aria-labelledby="\1-lbl \1-val">/g)].map((m) => m[1])
    expect(ids).toEqual(["kota", "cod", "pack", "bayar"])
    expect(h.match(/role="listbox" tabindex="-1"/g)?.length).toBe(4)
    expect(h.match(/<svg class="opt-check"/g)?.length).toBe(4 + 2 + 3 + 3)
    expect(h).toContain('<form class="sim-stage" id="sim"')
    expect(h).not.toMatch(/<form[^>]*style=|<div class="grid2" style=|<h2 style=/)
    expect(h).toContain("list.forEach(function(o){if(o!==me)o.close(false)})")
    // Sol R1 P2: 16px option text on phones.
    expect(h).toContain("@media(max-width:640px){.sim .opt-main{font-size:1rem}}")
  })

  it("footer: 44 px links in two columns on phones, denser from 820 px", async () => {
    const css = await (await get("/")).text()
    expect(css).toContain(".ftr nav a{color:#c9d4f5;text-decoration:none;display:inline-flex;align-items:center;min-height:44px")
    expect(css).toContain("@media(min-width:820px){.ftr .fcol a{min-height:36px}}")
    expect(css).toContain(".fgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 24px}.fbrand{grid-column:1/-1}")
  })

  it("DEC-247 asset: the product screenshot is served as WebP from the allow-list", async () => {
    const r = await exports.default.fetch(`${APEX}/produk-kasir-loket.webp`, { headers: { cookie: "dev_ge_app=whatever" } })
    expect(r.status).toBe(200)
    expect(r.headers.get("content-type")).toContain("image/webp")
    expect(r.headers.get("set-cookie")).toBeNull()
    const bytes = new Uint8Array(await r.arrayBuffer())
    expect(bytes.length).toBeLessThan(150_000)
    expect(new TextDecoder().decode(bytes.slice(8, 12))).toBe("WEBP")
    expect((await get("/produk-kasir-loket.webp.map")).status).toBe(404)
  })

  it("every page ships the Indonesian validation net and the menu script once; every <img> has an alt", async () => {
    for (const p of PAGES) {
      const h = await html(p)
      expect(h.match(/el\.setCustomValidity\(s\)/g)?.length, p).toBe(1)
      expect(h, p).toContain('"Kolom"+x+" wajib diisi."')
      // The label is read with real regex escapes (a template-literal `\\s` that collapsed to `s` once shipped `/s+/`).
      expect(h, p).toContain(String.raw`.replace(/\s+/g," ").replace(/[*:]+\s*$/,"")`)
      expect(h, p).toContain('Format email belum benar (contoh: nama@domain.com).')
      expect(h.match(/getElementById\("mnav-btn"\)/g)?.length, p).toBe(1)
      for (const m of h.matchAll(/<img\b[^>]*>/g)) expect(m[0], p).toMatch(/\salt="/)
      expect(h, p).not.toMatch(/Please (fill|include|enter)/)
    }
  })

  it("home + /fitur (DEC-247A, slimmed by DEC-249): showcase and proof band on /fitur, pricing + link, five FAQ, quiet closing", async () => {
    const home = await html("/")
    const h = await html("/fitur")
    // DEC-249: the layered showcase and the proof band moved from the home page to the top of /fitur.
    for (const moved of ['<figure class="layers">', '<div class="proof">', '<table class="cmp">', 'aria-labelledby="layanan-title"', 'aria-labelledby="alat-title"']) expect(home, moved).not.toContain(moved)
    expect(h.indexOf('aria-labelledby="satu-layar-title"')).toBeGreaterThan(h.indexOf('<section class="phead"'))
    expect(h.indexOf('aria-labelledby="bukti-title"')).toBeLessThan(h.indexOf('<section class="sec tight" aria-label="Enam modul GeraiExpress">'))
    // Sol R1 (R1-5): honest finance wording — a computed Saldo Aman from the last sync, differences visible per resi.
    expect(h).toContain("Anda melihat perhitungan Saldo Aman dari sinkronisasi terakhir setelah cadangan ongkir retur, serta paket yang menunggu dijemput kurir.")
    expect(h).toContain('<h2 id="bukti-title">Setelah sinkronisasi, tinjau selisih kas loket dan mutasi Mengantar, termasuk per resi jika sudah tercocokkan</h2>')
    expect(h).not.toMatch(/tahu persis berapa Saldo Aman|tidak lagi selisih/)
    // 1. Layered product UI: faded KPI layer behind a floating table card, synthetic data labelled as such.
    expect(h).toContain('<figure class="layers">')
    expect(h).toMatch(/<div class="layer-back" aria-hidden="true">[\s\S]*Saldo Aman[\s\S]*<div class="spark">/)
    expect(h).toMatch(/<div class="layer-front float">[\s\S]*Ringkasan Ekspedisi Loket[\s\S]*Cocok 1:1/)
    expect(h).toContain("Data contoh untuk ilustrasi, bukan angka gerai sungguhan.")
    // Sol R1 (non-blocking P2): every synthetic visual says it is an illustration.
    expect(home).toMatch(/<div class="bento" data-bento[^>]*>[\s\S]*?<\/div>\n<p class="note">Ilustrasi fitur dengan data contoh, bukan transaksi gerai sungguhan\.<\/p>\n<\/div><\/section>/)
    expect(h).toMatch(/<div class="float rb"[\s\S]*?<p class="rb-note">Ilustrasi alur, bukan angka pengukuran\.<\/p>\n<\/div>/)
    // 2. Two porcelain proof surfaces 01 and 02.
    expect(h).toMatch(/<div class="proof">[\s\S]*<span class="idx">01<\/span><h3>Dari catatan campur ke rekonsiliasi 1:1 per resi[\s\S]*<span class="idx">02<\/span><h3>Pemisahan tampilan pelanggan, lacak publik, dan kasir/)
    // 3. The same pricing radios as /biaya-dan-paket on the home page; the comparison stays on /biaya-dan-paket (linked).
    const biaya = await html("/biaya-dan-paket")
    const block = (x: string, open: string, close: string) => x.slice(x.indexOf(open), x.indexOf(close, x.indexOf(open)) + close.length)
    expect(block(home, '<div class="pricing" data-pricing>', "</fieldset>")).toBe(block(biaya, '<div class="pricing" data-pricing>', "</fieldset>"))
    expect(biaya).toContain('<table class="cmp">')
    expect(home).toContain('<p class="more"><a href="/biaya-dan-paket">Lihat tabel perbandingan &amp; skema diskon →</a></p>')
    expect(home).not.toContain("Biaya kemitraan")
    // 4. Five FAQ rows, worded exactly as on /tanya-jawab, plus the link to all questions.
    const faq = block(home, '<section class="sec tight" aria-labelledby="faq-title">', "</section>")
    expect(faq.match(/<details/g)).toHaveLength(5)
    const all = await html("/tanya-jawab")
    for (const q of faq.matchAll(/<summary>([^<]+)<\/summary>/g)) expect(all).toContain(`<summary>${q[1]}</summary>`)
    expect(faq).toContain('<a href="/tanya-jawab">Semua pertanyaan →</a>')
    // 5. DEC-248 (owner 2026-11-19): the closing is quiet — title, one sentence, two actions; no three-step pills.
    for (const p of PAGES) {
      const c = block(await html(p), '<section class="closing"', "</section>")
      expect(c, p).toMatch(/^<section class="closing" aria-labelledby="tutup-title"><div class="wrap"><div class="callout">\n<h2 id="tutup-title">Siap membuka loket kirim paket di toko Anda\?<\/h2>\n<p>[^<]+<\/p>\n<div class="row"><a class="cta" href="[^"]+\/daftar">Daftar Gerai<\/a><a class="cta ghost" href="\/[a-z-]+">[^<]+<\/a><\/div>/)
      expect(c, p).not.toMatch(/cl-steps|cl-n|<ol/)
    }
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!
    expect(css).toContain('.faq summary::after{content:"+"')
    expect(css).toContain(".faq details[open] summary::after{transform:rotate(45deg)")
    expect(css).not.toContain(".cl-steps")
  })

  it("DEC-250 mobile: stacked .tbl cards with data-col labels, one closing CTA on /simulasi-kasir", async () => {
    const eks = await html("/ekspedisi")
    expect(eks).toContain('<table class="tbl stack" role="table">')
    const row = eks.match(/<tr role="row"><td role="cell"><span class="tcour">[\s\S]*?<\/tr>/)![0]
    expect([...row.matchAll(/data-col="([^"]+)"/g)].map((m) => m[1])).toEqual(["Reguler &amp; Ekonomi", "Kargo", "Pembayaran &amp; catatan"])
    const cara = await html("/cara-kerja")
    expect(cara).toContain('<table class="tbl stack" role="table">')
    expect(cara.match(/<td role="cell" data-col="Spesifikasi minimum">/g)?.length).toBe(4)
    expect(cara.match(/<td role="cell" data-col="Rekomendasi harian">/g)?.length).toBe(4)
    // Sol R1: explicit table roles survive the mobile grid/block restyle; the header row is only visually hidden.
    for (const h of [eks, cara]) {
      expect(h).toContain('<table class="tbl stack" role="table">\n<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">')
      expect(h).toContain('<tbody role="rowgroup">')
    }
    expect(eks).toContain(".tbl.stack thead{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}")
    expect(eks).not.toContain(".tbl.stack thead{display:none}")
    const css = eks
    expect(css).toContain(".tbl.stack td[data-col]::before{content:attr(data-col)")
    const sim = await html("/simulasi-kasir")
    expect(sim.match(/>Daftar Gerai Sekarang</g)).toBeNull()
    expect(sim.match(/href="\/fitur">Lihat Semua Fitur</g)?.length).toBe(1)
    // Supervisor pre-review: the bento is a focusable horizontal scroll-snap track below 760px.
    const home = await html("/")
    expect(home).toContain('<div class="bento" data-bento tabindex="0" aria-label="Enam masalah meja loket; di ponsel geser ke samping untuk kartu berikutnya">')
    expect(home).toContain("@media(max-width:759px){.bento,[data-home] main .bento{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:86%;")
    expect(home).toContain("code{font-family:var(--mono);font-size:.92em;overflow-wrap:break-word}")
    // check-page needs a visible breadcrumb next to BreadcrumbList; it stays, quieter on phones.
    expect(eks).toContain('<nav class="wrap crumbs" aria-label="Breadcrumb">')
  })
})

// `/panduan` (visual 09 §7): the illustrated user guide. Step numbers run through each guide so they match the
// numbered markers drawn into its screenshots; every image is on the allow-list, sized, lazy and described.
describe("brand /panduan user guide", () => {
  const html = (p: string) => get(p).then((r) => r.text())

  it("eighteen guides, each reachable from the table of contents and from a `Kembali ke daftar isi` link", async () => {
    const h = await html("/panduan")
    const ids = [...h.matchAll(/<section class="guide" id="([a-z-]+)" aria-labelledby="\1-title"/g)].map((m) => m[1])
    expect(ids).toEqual(["daftar", "persiapan", "mengenal", "cek-ongkir", "kirim", "cetak", "cod", "cod-fiktif", "pengirim-baru", "massal", "bayar-batal", "pickup", "lacak", "retur", "kendala", "tiket", "banding-berat", "situs-gerai"])
    const toc = h.slice(h.indexOf('<nav class="gtoc" id="daftar-isi"'), h.indexOf("</nav>", h.indexOf('<nav class="gtoc"')))
    // The page follows the table of contents: same topics, same order.
    expect([...toc.matchAll(/<a href="#([a-z-]+)">/g)].map((m) => m[1])).toEqual(ids)
    expect(toc.match(/<div class="gtoc-g"><p>/g)?.length).toBe(4)
    expect(h.match(/<p class="gtop"><a href="#daftar-isi">Kembali ke daftar isi<\/a><\/p>/g)?.length).toBe(18)
    expect(h.match(/<p class="gnext"><a href="#[a-z-]+">Berikutnya:/g)?.length).toBe(17)
  })

  it("what the guide tells the operator to press stands on the screens themselves", async () => {
    const h = await html("/panduan")
    const guide = (id: string) => h.slice(h.indexOf(`<section class="guide" id="${id}"`)).split("</section>")[0]!
    const screens = import.meta.glob("../../../web-app/src/routes/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true })
    const uses: Array<[id: string, screen: string, labels: string[]]> = [
      ["persiapan", "pengaturan/ekspedisi/page", ["Jam jemput utama", "Secepatnya"]],
      ["persiapan", "pengaturan/api-mcp/page", ["Kata sandi GeraiExpress Anda", "Buat Kunci"]],
      ["mengenal", "masuk/kode/page", ["Masuk dengan Kode Email", "Kirim Kode", "8 angka"]],
      ["kirim", "kiriman/index/page", ["Draf QR", "Proses di Loket"]],
      ["cod", "keuangan/page", ["Lihat daftar", "Utang COD ke pengirim", "Belum dibayarkan ke pengirim", "Retur atau hilang, periksa dulu"]],
      ["pickup", "kiriman/detail", ["Paket Masih di Gerai", "Surat Jalan", "Ya, Batalkan Serah Terima"]],
      ["retur", "kiriman/retur/page", ["Diterima di Alamat Retur Lain", "Ya, Tutup Retur"]],
      ["kendala", "kiriman/kendala/page", ["Tandai Sudah Dibayar", "Tutup, Tidak Diklaim"]],
      ["tiket", "tiket/conversation", ["Tidak Perlu Dibalas"]],
      ["situs-gerai", "pengaturan/mini-site/page", ["TXT", "Periksa Lagi"]],
    ]
    for (const [id, screen, labels] of uses) {
      // A screen is its file and the section files in its folder.
      const folder = `/routes/${screen.replace(/\/page$/, "")}/`
      const source = Object.entries(screens).flatMap(([p, text]) => (p.endsWith(`/routes/${screen}.tsx`) || p.includes(folder) ? [text] : [])).join("\n")
      for (const l of labels) {
        expect(guide(id), `${id}: ${l}`).toContain(l)
        expect(source, `${screen}: ${l}`).toContain(l)
      }
    }
  })

  it("guides that repeat a Mengantar rule link its article with the day it was read; claims stay owner-only", async () => {
    const h = await html("/panduan")
    const guide = (id: string) => h.slice(h.indexOf(`<section class="guide" id="${id}"`)).split("</section>")[0]!
    for (const [id, article] of [["banding-berat", "14715375"], ["cod-fiktif", "14715377"]] as const) {
      expect(guide(id)).toMatch(new RegExp(`<p class="gsrc">Sumber: Pusat Bantuan Mengantar, dibaca \\d+ [A-Z][a-z]+ \\d{4}\\.[^<]+<a href="https://help\\.mengantar\\.com/id/articles/${article}-`))
    }
    expect(guide("tiket")).toContain("hanya bisa diajukan pemilik gerai")
    // A claim starts from its packet, and its ticket is closed or prioritised at Mengantar.
    for (const t of ["<strong>Siapkan Klaim ke Mengantar</strong>", "<strong>Perlu Tindakan</strong>", "Foto besar dikecilkan otomatis."]) expect(guide("kendala"), t).toContain(t)
    expect(guide("tiket")).toContain("Menutup atau memprioritaskan tiket dilakukan di dashboard Mengantar")
    expect(h).not.toContain("layanan bantuan Mengantar")
  })

  it("step numbers run through a guide (ol start = previous steps + 1) so they match the markers in its images", async () => {
    const h = await html("/panduan")
    for (const g of h.split('<section class="guide" ').slice(1)) {
      let expected = 1
      for (const ol of g.matchAll(/<ol class="gsteps" start="(\d+)" style="counter-reset:gstep (\d+)">([\s\S]*?)<\/ol>/g)) {
        expect(Number(ol[1]), g.slice(0, 40)).toBe(expected)
        expect(Number(ol[2])).toBe(expected - 1)
        const n = ol[3]!.match(/<li><span>/g)?.length ?? 0
        expect(n).toBeGreaterThan(0)
        expected += n
      }
      expect(expected).toBeGreaterThan(1)
    }
  })

  it("every screenshot: allow-listed WebP, intrinsic size, lazy, alt 10–125 chars, caption, link, and a phone source", async () => {
    const h = await html("/panduan")
    const figs = [...h.matchAll(/<figure class="gshot(?: narrow)?"><a href="(\/panduan\/([a-z0-9-]+)\.webp)" aria-label="Perbesar gambar: [^"]+"><picture>(<source media="\(max-width:700px\)" srcset="\/panduan\/\2-hp\.webp" width="\d+" height="\d+">)<img src="\1" width="(\d+)" height="(\d+)" alt="([^"]+)" loading="lazy" decoding="async"><\/picture><span class="gzoom" aria-hidden="true">Perbesar<\/span><\/a><figcaption>[^<]+<\/figcaption><\/figure>/g)]
    expect(figs.length).toBe(h.match(/<figure/g)?.length)
    expect(figs.length).toBe(40)
    expect(new Set(figs.map((f) => f[1])).size).toBe(40)
    for (const f of figs) {
      expect(f[6]!.length, f[1]).toBeGreaterThanOrEqual(10)
      expect(f[6]!.length, f[1]).toBeLessThanOrEqual(125)
      expect(Number(f[4])).toBeGreaterThan(300)
    }
    // Side-by-side layout is for pictures of one card or dialog only: a wide picture beside its steps would squeeze
    // the step text into a sliver (it did, once, after a recapture made one picture wider).
    const narrow = [...h.matchAll(/<figure class="gshot narrow"><a href="[^"]+" aria-label="[^"]+"><picture>(?:<source[^>]+>)?<img src="[^"]+" width="(\d+)"/g)].map((m) => Number(m[1]))
    expect(narrow.length).toBeGreaterThan(1)
    for (const w of narrow) expect(w).toBeLessThanOrEqual(480)
    const wide = [...h.matchAll(/<figure class="gshot"><a href="[^"]+" aria-label="[^"]+"><picture>(?:<source[^>]+>)?<img src="[^"]+" width="(\d+)"/g)].map((m) => Number(m[1]))
    for (const w of wide) expect(w).toBeGreaterThan(480)
    expect(h.match(/<div class="gpair side">/g)?.length).toBe(narrow.length)
    // Served from the allow-list only (the test bundle has no asset files, so the status is 404 or 200, never the SPA).
    const first = await get(figs[0]![1]!)
    expect([200, 404]).toContain(first.status)
    expect(first.headers.get("set-cookie")).toBeNull()
    await first.body?.cancel()
    expect((await get("/panduan/tidak-ada.webp")).status).toBe(404)
    expect((await get("/panduan/../index.html")).status).toBe(404)
  })

  it("plain-language rules: no real-looking phone number, no English UI terms, no cost or margin vocabulary", async () => {
    const h = await html("/panduan")
    const body = h.slice(h.indexOf('<section class="sec tight gwrap">'), h.indexOf('<section class="closing"'))
    expect(body).not.toMatch(/(?<![\dA-Za-z])(?:\+?62|0)8\d{8,11}(?!\d)/)
    // "Webhook" only as the exact status label the owner reads in Pengaturan › Mengantar (WORDS-12).
    const jargonFree = body.replaceAll("<strong>Webhook aktif</strong>", "").replace(/data-search="[^"]*"/g, "")
    for (const banned of ["harga modal Rp", "margin", "spread", "webhook", "dashboard admin", "click", "submit", "login", "password baru"]) expect(jargonFree.toLowerCase(), banned).not.toContain(banned)
    expect(body).toContain("Ketuk gambar untuk memperbesar.")
    expect(body).toContain("Angka biru kecil di layar aplikasi adalah nama bagian layar, bukan urutan langkah.")
    // Button labels stay aligned with the live UI (`Pengirim Baru`, `Penerima Baru`, `Kecamatan`, `Nama pengirim`, `Cairkan ke Pengirim`).
    expect(body).toContain("<strong>Pengirim Baru</strong>")
    expect(body).toContain("<strong>Penerima Baru</strong>")
    // TASK-741: the pickup address is two fields.
    expect(body).toContain("<strong>Kecamatan</strong>")
    expect(body).toContain("<strong>Kelurahan / desa</strong>")
    expect(body).toContain("<strong>Cairkan ke Pengirim</strong>")
    expect(body).not.toContain("<strong>+ Baru</strong>")
    // Progressive enhancements: TOC highlighter, phone zoom sync, search/role filter, and native <dialog> lightbox.
    expect(h).toContain('setAttribute("aria-current","location")')
    expect(h).toContain("function syncShots()")
    expect(h).toContain("function applyFilter()")
    expect(h).toContain('<dialog class="glight" id="glight"')
  })

  it("is linked from `Lainnya`, the phone menu and the footer", async () => {
    const h = await html("/")
    expect(h.match(/<a href="\/panduan">Panduan Pakai<\/a>/g)?.length).toBe(3)
    expect(h).toContain('<details class="dmore"><summary>Lainnya</summary>')
  })

  it("CSP (TASK-747): every inline script is allowed by its hash, no 'unsafe-inline' script, no inline handlers", async () => {
    for (const p of PAGES) {
      const r = await get(p)
      const csp = r.headers.get("content-security-policy") ?? ""
      expect(r.headers.get("x-frame-options"), p).toBe("DENY")
      const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src ")) ?? ""
      expect(scriptSrc, p).not.toContain("unsafe-inline")
      expect(csp, p).toContain("frame-ancestors 'none'")
      const html = await r.text()
      expect(html, p).not.toMatch(/<[a-z][^>]*\son[a-z]+=/i)
      for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
        const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m[1]!)))
        expect(scriptSrc, p).toContain(`'sha256-${btoa(String.fromCharCode(...d))}'`)
      }
    }
  })
})
