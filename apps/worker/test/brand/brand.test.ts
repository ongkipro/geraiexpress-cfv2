// TASK-502 brand site (DEC-202, DEC-218, visual 03 §2): every page renders, no cookies on the apex (even with an app
// cookie present), API families 404, titles `X - GeraiExpress`, meta descriptions 120–155 chars, valid sitemap and
// robots, legal footer renders only filled fields (NULL vs filled).
import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { PRIMARY_NAV } from "../../src/brand/seo"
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
  "/cek-ongkir",
  "/status",
  "/pembaruan",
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
      // The home opens with the brand, every other page ends with it (DEC-374).
      const t = (p === "/" ? /<title>(GeraiExpress: [^<]+)<\/title>/ : /<title>([^<]+ - GeraiExpress)<\/title>/).exec(h)
      expect(t, p).not.toBeNull()
      const fullTitle = t![1]!.replaceAll("&amp;", "&")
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

  it("DEC-367: every page has a WebP preview that is served, then the same as JPEG for readers that do not take WebP", async () => {
    const own = new Set<string>()
    for (const p of PAGES) {
      const h = await (await get(p)).text()
      const shown = [...h.matchAll(/<meta property="og:image" content="https:\/\/geraiexpress\.localhost([^"]+)">\n<meta property="og:image:type" content="([^"]+)">/g)].map((m) => [m[1]!, m[2]!])
      expect(shown.map((s) => s[1]), p).toEqual(["image/webp", "image/jpeg"])
      for (const [src, type] of shown) {
        const r = await get(src!)
        expect([r.status, r.headers.get("content-type")], `${p} ${src}`).toEqual([200, type])
        // Small enough for a chat app on a slow phone.
        expect((await r.arrayBuffer()).byteLength, src).toBeLessThan(300 * 1024)
      }
      own.add(shown[0]![0]!)
    }
    // One picture per page: a shared link tells which page it is (owner, TASK-910).
    expect(own.size).toBe(PAGES.length)
  })

  it("sitemap lists every brand page plus thirty guide pages, with a day only where the content change was recorded; robots points to it", async () => {
    const { ORDERED_GUIDES } = await import("../../src/brand/panduan")
    const sm = await (await get("/sitemap.xml")).text()
    expect(sm.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toEqual([...PAGES, ...ORDERED_GUIDES.map((g) => `/panduan/${g.id}`)].map((p) => `https://geraiexpress.localhost${p}`))
    expect(sm).toContain("<loc>https://geraiexpress.localhost/</loc><lastmod>2027-01-02</lastmod>")
    expect(sm).toMatch(/<loc>https:\/\/geraiexpress\.localhost\/panduan\/kirim<\/loc><lastmod>2027-01-02<\/lastmod><image:image><image:loc>https:\/\/geraiexpress\.localhost\/panduan\/[a-z0-9-]+\.webp<\/image:loc><\/image:image>/)
    for (const m of sm.matchAll(/<image:loc>https:\/\/[^/]+([^<]+)</g)) expect((await get(m[1]!)).status, m[1]).toBe(200)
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
      ["/og/beranda.webp", "image/webp"],
      ["/og/panduan.jpg", "image/jpeg"],
      ["/logo-192.png", "image/png"],
      ["/tokoh.js", "text/javascript"],
      ["/cetak.js", "text/javascript"],
      ["/tokoh/p.svg", "image/svg+xml"],
      ["/tokoh/poses.json", "application/json"],
      ["/tokoh/k-full.svg", "image/svg+xml"],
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

  it("DEC-342: `/tokoh.js` is the only script file (plus the label renderer on the simulation); the demos call no API; the home stays under 40 KB compressed", async () => {
    for (const p of PAGES) {
      const h = await (await get(p)).text()
      expect([...h.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).sort(), p).toEqual(p === "/simulasi-kasir" ? ["/cetak.js", "/tokoh.js"] : ["/tokoh.js"])
      expect(h, p).not.toMatch(/<canvas|three\.min/)
      // Every figure names a drawing that is served.
      for (const m of h.matchAll(/(?:src|href)="(\/(?:tokoh|benda|toko)\/[^"]+)"/g)) expect((await get(m[1]!)).status, `${p} ${m[1]}`).toBe(200)
    }
    for (const p of ["/", "/simulasi-kasir"]) expect(await (await get(p)).text(), p).not.toMatch(/fetch\(|XMLHttpRequest|\/api\//)
    // The shared script reads its own drawings and nothing else.
    const js = await (await get("/tokoh.js")).text()
    expect([...js.matchAll(/get\("([^"]+)"/g)].map((m) => m[1])).toEqual(["/tokoh/", "/tokoh/poses.json", "/tokoh/"])
    const home = await (await get("/")).text()
    const gz = await new Response(new Blob([home]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()
    expect(gz.byteLength).toBeLessThan(40_000)
  })

  it("TASK-865 email spot illustrations: served from BRAND_ASSETS as PNG under 25 KB with cache and no cookie", async () => {
    for (const p of ["/email/logo.png", "/email/logo-gelap.png", "/email/gerai-aktif.png", "/email/undangan-kasir.png", "/email/pengajuan.png", ...["baru", "kasir", "bantuan", "warung", "panduan"].map((n) => `/email/tokoh-${n}.png`), ...["instagram", "facebook", "threads"].map((n) => `/email/sosmed-${n}.png`)]) {
      const r = await exports.default.fetch(`${APEX}${p}`, { headers: { cookie: "dev_ge_app=whatever" } })
      expect(r.status, p).toBe(200)
      expect(r.headers.get("content-type"), p).toContain("image/png")
      expect(r.headers.get("cache-control"), p).toBe("public, max-age=86400")
      expect(r.headers.get("x-content-type-options"), p).toBe("nosniff")
      expect(r.headers.get("set-cookie"), p).toBeNull()
      const bytes = new Uint8Array(await r.arrayBuffer())
      expect(bytes.slice(0, 4), p).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
      expect(bytes.byteLength, p).toBeLessThan(25 * 1024)
    }
    expect((await get("/email/tidak-ada.png")).status).toBe(404)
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
    // DEC-366: the marker of the hero stands on the discount, once, and adds no word.
    expect(home.match(/class="mk"/g)).toHaveLength(1)
    expect(home).toContain('Untung dari diskon ongkir <span class="mk">sampai 25%.</span>')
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
    const standard = biaya.slice(biaya.indexOf("<h3>Mitra Gerai Standar</h3>"), biaya.indexOf('<h3>Mitra Gerai + Domain Sendiri (Pro)</h3>'))
    expect(standard).toContain("Diskon ongkir mitra sampai 25%")
    expect(biaya).toContain("Kunci API toko &amp; konektor MCP")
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
    for (const p of ["/tanya-jawab", "/privasi", "/hubungi-kami", "/panduan/situs-gerai"]) expect(await text(p), p).toContain(LAST4_NOTE)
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
    expect(await text("/tanya-jawab")).toContain("Sistem mencatat kondisinya dan membuat Kode Ambil untuk pengirim")
  })

  it("/simulasi-kasir: cargo is listed only for the couriers that have it on /ekspedisi", async () => {
    const h = await (await get("/simulasi-kasir")).text()
    for (const cargo of ["JNE Cargo", "SiCepat Cargo", "SAP Cargo", "iDexpress Cargo"]) expect(h).toContain(`"name":"${cargo}"`)
    expect(h).not.toContain("cargoBase")
    expect(h).toContain("Belum termasuk biaya COD.")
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

    const fitur = await (await get("/fitur")).text()
    expect(fitur).toContain("Sampai 200 kiriman dari satu berkas Excel.")
    expect(fitur).toContain("Modal dan laba hanya untuk Pemilik")
    expect(fitur).toContain("<div><dt>Halaman lacak publik</dt><dd>Tanpa nomor HP, alamat, &amp; COD</dd></div>")
    expect(fitur).toContain("<dt>Riwayat COD penerima</dt><dd>Saat memilih penerima di Kiriman Satuan")

    const faq = await (await get("/tanya-jawab")).text()
    expect(faq).toContain('<h2 id="operasional-retur-title">Operasional Harian &amp; Retur</h2>')
    expect(faq).toContain("<summary>Bisakah pelanggan toko online mengirim banyak paket sekaligus?</summary>")
    expect(faq).toContain("Unggah berkas Excel atau CSV hingga 200 baris di menu Paket Massal")
    expect(faq).toContain("hingga 50 paket per berkas di Cetak Resi Massal")
    expect(faq).toContain('kirim massal Excel/CSV, dan akses kasir.')

    const panduan = await text("/panduan/pengirim-baru")
    expect(panduan).toContain("Dropship")
    expect(panduan).toContain("nama toko hanya tercetak di label bila fitur ini sudah aktif untuk gerai Anda dan dinyalakan di Pengaturan › Label & Privasi")
  })

  it("/panduan/<id>: connection states, who voids, the drop-off agent, goods value and damage claims with their sources", async () => {
    expect(await text("/panduan/persiapan")).toContain("Tulisan Status otomatis aktif, Webhook aktif, atau Sinkron otomatis aktif berarti gerai sudah terhubung; status kiriman diperbarui otomatis.")
    expect(await text("/panduan/bayar-batal")).toContain("Membatalkan pembayaran, atau kiriman yang sudah dibayar, dilakukan pemilik gerai.")
    expect(await text("/panduan/pickup")).toContain("pilih Diantar Sendiri ke Agen. Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.")
    expect(await text("/panduan/pickup")).not.toContain("Mandiri ke Cabang")
    expect(await text("/panduan/kirim")).toContain("Nilai ini menjadi dasar penggantian Mengantar bila paket hilang atau rusak, tanpa biaya tambahan.")
    expect(await text("/panduan/cod")).toContain("Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir.")
    expect(await text("/panduan/kendala")).toContain("Klaim paket rusak perlu video unboxing dan harus dilaporkan paling lambat 3 hari setelah paket diterima. Jika hitungan mundur di Bisa Klaim lebih singkat, ikuti hitungan mundur itu.")
    expect(await (await get("/panduan/kendala")).text()).toContain('href="https://help.mengantar.com/id/articles/6046101-')
    expect(await (await get("/panduan/retur")).text()).toContain('href="https://help.mengantar.com/id/articles/14715380-')
    // Both roles keep `bayar-batal`: a Kasir still settles `Bayar nanti` and cancels an unpaid parcel.
    expect(await (await get("/panduan")).text()).toMatch(/data-g-id="bayar-batal" data-who="pemilik kasir"/)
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
      expect(h.match(/<header class="hdr"[^>]*>/g)?.length, p).toBe(1)
      expect(h.includes('<header class="hdr" data-top'), p).toBe(p === "/") // DEC-343: only the home header stands in the sky
      const nav = /<nav class="dnav" aria-label="Menu utama">(.*?)<\/nav>/.exec(h)![1]!
      expect([...nav.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]), p).toEqual(["/fitur", "/ekspedisi", "/biaya-dan-paket", "/simulasi-kasir", "/cek-ongkir", "/cara-kerja", "/jenis-usaha", "/panduan", "/tanya-jawab", "/tentang-kami", "/hubungi-kami"])
      if (!["/", "/status", "/pembaruan", "/ketentuan", "/privasi"].includes(p)) expect(nav, p).toContain(`<a href="${p}" aria-current="page">`)
      else expect(nav, p).not.toContain("aria-current")
      expect(h, p).toContain('<a class="login-lk" href="http://app.geraiexpress.localhost:8787/masuk">Masuk</a>')
      expect(h, p).not.toContain('class="hround acct"') // DEC-399: on phones Masuk is in the menu
      expect(h, p).toContain('<button type="button" id="mnav-btn" class="hround burger" aria-label="Buka menu navigasi" aria-expanded="false" aria-controls="mnav">')
      expect(h, p).toContain('<nav id="mnav" class="mnav" aria-label="Menu navigasi" inert>')
      const menu = h.slice(h.indexOf('<nav id="mnav"'), h.indexOf("</nav>", h.indexOf('<nav id="mnav"')))
      expect([...menu.matchAll(/<span class="r-i"><svg/g)].length, p).toBe(6)
      expect(menu.match(/<a href="\/[a-z-]+"/g)?.length, p).toBe(11)
      expect(menu, p).toMatch(/<a class="mnav-sec" href="[^"]+\/masuk"><svg.*?<\/svg>Masuk<\/a><a class="cta" href="[^"]+\/daftar">Daftar Gerai<\/a>/)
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

  it("DEC-342 look: no eyebrow pills, no orphan trailing links; every page closes with two shopkeepers of its own in the evening colour of the footer", async () => {
    const pairs = new Set<string>()
    for (const p of PAGES) {
      const h = await html(p)
      expect(h.toUpperCase(), p).not.toContain("#061B52")
      expect(h, p).not.toMatch(/class="(?:deep|eyebrow|stage|bento|next-links)"|pill-eyebrow/)
      expect(h, p).not.toMatch(/Pelajari [^<]*→/)
      const c = h.slice(h.indexOf('<section class="closing"'), h.indexOf("</section>", h.indexOf('<section class="closing"')))
      expect(c, p).toMatch(/<h2 id="tutup-title">Buka Loket di Toko Anda<\/h2>\n<p>Gerai aktif begitu email terverifikasi\.<\/p>\n<div class="row"><a class="cta" href="[^"]+\/daftar">Daftar Gerai<\/a><a class="cta ghost" href="\/[a-z-]+">[^<]+<\/a><\/div>/)
      // TASK-924: three different people per page, at the head and at the close; no person stands twice on one page.
      const people = (x: string) => [...x.matchAll(/<div class="tk" data-sk="[a-z-]+" aria-hidden="true"><img src="\/tokoh\/([a-z-]+)\.svg"/g)].map((m) => m[1]!)
      expect(people(c), p).toHaveLength(2)
      expect(new Set(people(h)).size, p).toBe(people(h).length)
      pairs.add(people(c).join("+"))
      expect(h, p).toContain('<footer class="ftr">')
      // Figures are decoration: the words beside them carry the meaning.
      for (const m of h.matchAll(/<div class="tk[ "][^>]*>/g)) expect(m[0], p).toContain('aria-hidden="true"')
    }
    expect(pairs.size).toBeGreaterThan(8)
    const css = /<style>([\s\S]*?)<\/style>/.exec(await html("/"))![1]!
    expect(css).toContain("footer.ftr{background:#0a1a52;color:#c9d4f5")
    expect(css).toContain(".closing{padding:0 0 28px;background:#0a1a52")
    expect(css).toMatch(/@media\(prefers-reduced-motion:reduce\)\{\.tk,\.tk-on g\[data-pivot\]/)
  })

  it("DEC-342 words: a page a shopkeeper reads stays short; the full wording waits, closed, under `Rincian`", async () => {
    const most: Record<string, number> = { "/": 380, "/fitur": 140, "/ekspedisi": 130, "/cara-kerja": 170, "/biaya-dan-paket": 170, "/jenis-usaha": 280, "/tentang-kami": 150 }
    for (const [p, n] of Object.entries(most)) {
      const h = await html(p)
      const main = h.slice(h.indexOf("<main"), h.indexOf('<section class="closing"')).replace(/<script[\s\S]*?<\/script>|<svg[\s\S]*?<\/svg>/g, " ")
      const open = main.replace(/<details[\s\S]*?<\/details>/g, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w))
      expect(open.length, `${p}: ${open.length} words`).toBeLessThanOrEqual(n)
      for (const m of main.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)) expect(m[1]!.replace(/<[^>]+>/g, "").replace(/&amp;/g, "").trim().split(/\s+/).length, `${p}: ${m[1]}`).toBeLessThanOrEqual(6)
    }
    const idx = await html("/panduan")
    expect(idx).not.toContain("<figure")
    expect(idx).not.toContain('<ol class="gsteps"')
    for (const p of ["/fitur", "/ekspedisi", "/cara-kerja", "/biaya-dan-paket"]) expect(await html(p), p).toMatch(/<details class="rinci"><summary>/)
  })

  it("home estimate, courier band; /ekspedisi lights the couriers that take what is sent", async () => {
    const h = await html("/")
    expect(h).toContain('<h2 id="coba-title">Berapa Untungnya?</h2>')
    expect(h).toContain("Contoh, dihitung dari diskon ongkir mitra sampai 25%. Besarnya mengikuti layanan.")
    // The first answer is there before any script: 25% of Rp 10.500.
    expect(h).toContain("<span>Pelanggan bayar</span><b>Rp 10.500</b>")
    expect(h).toContain("<span>Untung toko sampai</span><b>Rp 2.625</b>")
    expect(h.match(/<div class="pband">\n<ul class="mq-list" aria-label="Sembilan ekspedisi mitra Mengantar">(<li class="pbadge"><img src="\/couriers\/\w+\.svg" alt="[^"]+"[^>]*><\/li>){9}<\/ul>\n<\/div>/)).not.toBeNull()
    const e = await html("/ekspedisi")
    const kinds = Object.fromEntries([...e.matchAll(/<button type="button" aria-pressed="\w+" data-on="([^"]+)" data-t="[^"]+">[\s\S]*?<b>([^<]+)<\/b>/g)].map((m) => [m[2]!, m[1]!.split(" ")]))
    // The choices say what the table says: a cargo service, COD, the two couriers that take dangerous goods.
    const rows = [...e.matchAll(/<tr role="row"><td role="cell"><span class="tcour">[\s\S]*?couriers\/(\w+)\.svg[\s\S]*?<\/tr>/g)].map((m) => [m[1]!, m[0]] as const)
    expect(rows).toHaveLength(9)
    const having = (re: RegExp) => rows.filter(([, r]) => re.test(r)).map(([k]) => k).sort()
    expect(kinds["Paket biasa"]).toHaveLength(9)
    expect([...kinds["Barang berat"]!].sort()).toEqual(having(/Cargo \(≥ 5 kg, Non-COD\)/))
    expect([...kinds["COD"]!].sort()).toEqual(having(/Non-COD(?:,| &amp;) COD/))
    expect([...kinds["Baterai, cairan"]!].sort()).toEqual(having(/barang berbahaya tertentu/))
  })

  it("/biaya-dan-paket: a slider with an example, two ways to join without an invented price, a comparison without brands", async () => {
    const h = await html("/biaya-dan-paket")
    expect(h).toContain('<input id="pkt" type="range" min="5" max="100" step="5" value="30">')
    expect(h).toContain('<label for="pkt">')
    // 30 parcels × 25% of Rp 20.000, always "s.d." and never a promise.
    expect(h).toContain("s.d. Rp 150.000")
    expect(h).toContain("s.d. Rp 4.500.000")
    expect(h).toContain("Contoh, bukan jaminan pendapatan. Ongkir rata-rata Rp 20.000, diskon sampai 25% mengikuti layanan.")
    const duo = h.slice(h.indexOf('<div class="duo">'), h.indexOf('<details class="rinci">'))
    const [std, pro] = [duo.slice(0, duo.indexOf("Hubungi Kami")), duo.slice(duo.indexOf("Hubungi Kami"))]
    expect(std).toContain("Mitra Gerai Standar")
    expect(std).toContain("Rp 0")
    expect(pro).toContain("Mitra Gerai + Domain Sendiri (Pro)")
    expect(pro).not.toMatch(/Rp\s?\d/)
    expect(pro).toContain('href="/hubungi-kami"')
    const cmp = h.slice(h.indexOf('<table class="cmp">'), h.indexOf("</table>", h.indexOf('<table class="cmp">')))
    expect([...cmp.matchAll(/<th scope="col"[^>]*>(?:<span[^>]*><\/span>)?([^<]+)<\/th>/g)].map((m) => m[1])).toEqual(["Kebutuhan loket", "Manual ekspedisi satu-satu", "Sistem keagenan kunci perangkat", "GeraiExpress"])
    expect(cmp.match(/<td class="ours"/g)?.length).toBe(7)
    for (const brand of ["Pos Aja", "Mitra Bukalapak", "Shopee", "Tokopedia", "Lazada", "Kioser", "Agen46"]) expect(cmp, brand).not.toContain(brand)
  })

  it("/tanya-jawab: open hairline <details> rows, no boxed cards", async () => {
    const h = await html("/tanya-jawab")
    expect(h.slice(h.indexOf("<main"), h.indexOf("</main>")).match(/<details[ >]/g)?.length).toBe(19)
    // DEC-247B: four 4fr/8fr groups, each reachable from a tile above them.
    const ids = [...h.matchAll(/<section class="fgroup" id="([a-z-]+)"/g)].map((m) => m[1])
    expect(ids).toEqual(["pendaftaran-lokasi", "perangkat-cetak", "saldo-cod-keuangan", "operasional-retur"])
    const nav = h.slice(h.indexOf('<nav class="wrap faq-index"'), h.indexOf("</nav>", h.indexOf('<nav class="wrap faq-index"')))
    expect([...nav.matchAll(/<a href="#([a-z-]+)">/g)].map((m) => m[1])).toEqual(ids)
    expect(h).not.toContain('class="card"')
  })

  it("DEC-328 home: the named gerai, its four parts of the day, five blocks, courier band and the street of shops", async () => {
    const h = await html("/")
    // First screen: what it is, one field that submits to the registration form of the app, and a complete picture.
    const hero = h.slice(h.indexOf('<section class="hero"'), h.indexOf("</section>", h.indexOf('<section class="hero"')))
    expect(hero).toContain('<h1 id="h-title">Buka Agen Multi Ekspedisi di Toko Anda</h1>')
    expect(hero).toMatch(/<form class="h-form" action="[^"]+\/daftar" method="get">\n<label for="h-name">/)
    expect(hero).toContain('<input id="h-name" name="nama" type="text" maxlength="80"')
    expect([...hero.matchAll(/data-d="(\w+)" aria-pressed="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["pagi true", "siang false", "sore false", "malam false"])
    expect(hero.match(/data-d="\w+"[^>]*><svg /g)).toHaveLength(4)
    // The two people who are not on stage in the morning are fetched later, not with the page.
    expect(hero).toContain('<g class="owner" data-tk="p" data-pose="rest"><image href="/tokoh/p.svg"')
    expect([...hero.matchAll(/data-href="([^"]+)"/g)].map((m) => m[1])).toEqual(["/tokoh/c-full.svg", "/tokoh/k-full.svg"])
    expect((await get("/")).headers.get("content-security-policy")).toContain("form-action 'self' http://app.geraiexpress.localhost:8787")
    // Five blocks after the hero: what it earns, for which shop, how it works, what it costs, doubts (+ the shared closing).
    const main = h.slice(h.indexOf("</section>", h.indexOf('<section class="hero"')))
    expect([...main.matchAll(/<section class="([^"]+)"(?: id="[^"]+")?(?: aria-labelledby="([^"]+)")?/g)].map((m) => m[2] ?? m[1])).toEqual([
      "coba-title", "toko-title", "cara-title", "paket-title", "faq-title", "tutup-title",
    ])
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!
    // Addendum 2026-12-26: static balanced courier band (5+4 wrap below 1024px, 1 row of 9 at >= 1024px, uniform height).
    expect(css).toContain(".mq-list{list-style:none;margin:0 auto;padding:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;--logo-h:15px;gap:14px 12px;max-width:380px}")
    expect(css).toContain("@media(min-width:640px){.mq-list{--logo-h:25px;gap:18px 26px;max-width:580px}}")
    // The logos stand on the page itself: no panel behind them.
    expect(css).toContain(".pband{padding:6px 0}")
    expect(css).toContain("@media(min-width:1024px){.mq-list{--logo-h:22px;gap:16px 22px;max-width:none;flex-wrap:nowrap}}")
    expect(css).toContain(".pbadge img{display:block;height:var(--logo-h);width:auto;max-width:100%;max-height:none}")
    expect(css).not.toContain("@keyframes gx-mq")
    expect(css).not.toContain(".mq-pause")
    const street = h.slice(h.indexOf('<ul class="street">'), h.indexOf("</ul>", h.indexOf('<ul class="street">')))
    const page = await html("/jenis-usaha")
    const ids = [...street.matchAll(/<a href="\/jenis-usaha#([a-z-]+)">/g)].map((m) => m[1])
    expect(ids).toEqual(["konter-pulsa", "fotokopi", "warung", "laundry", "koperasi", "toko-online"])
    for (const id of ids) expect(page, id).toContain(`id="${id}" aria-labelledby="${id}-title"`)
  })

  it("homepage interactive parcel flow and selectable estimate: controls, SSR fallback rows, live regions, no-JS rules", async () => {
    const h = await html("/")
    for (const id of ['id="h-live"', 'id="e-host"', 'id="h-wt"', 'id="h-qmeta"', 'id="h-picked"', 'id="e-live"']) {
      expect(h, id).toContain(id)
    }
    // DEC-344: one button per part of the day, nothing else to choose in the hero.
    expect([...h.matchAll(/class="hd-go" data-act="(\w+)">([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`)).toEqual(["pagi: Buka loket", "siang: Cetak label", "sore: Pindai paket", "malam: Cocokkan kas"])
    expect(h).toContain('data-open="1"')
    expect(h).not.toContain('<ul class="rates rates-logo" id="h-list" aria-live="polite">')
    const estList = h.slice(h.indexOf('<ul class="rates rates-logo" id="h-list">'), h.indexOf("</ul>", h.indexOf('id="h-list"')))
    expect(estList.match(/<li>/g)).toHaveLength(4)
    for (const name of ["Lion Parcel · REGPACK", "J&amp;T Express · EZ", "SiCepat · REG", "JNE · REG"]) expect(estList, name).toContain(name)
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!
    for (const rule of ["html:not(.js) .hd-go{display:none}", "html:not(.js) .h-wt{display:none}"]) {
      expect(css, rule).toContain(rule)
    }
  })

  it("DEC-328 /tentang-kami, complaints and structured data: who holds the money, the ministry line, a zero-price offer", async () => {
    const t = await html("/tentang-kami")
    expect(t).toContain("Tidak menyimpan uang pelanggan maupun saldo gerai; hanya mencatat.")
    expect(t).toContain('"@type":"AboutPage"')
    expect(t).toContain("Memegang saldo kiriman dan mencairkan dana COD ke akun gerai.")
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

  it("DEC-342 inner pages: the title and one sentence, nothing above them", async () => {
    for (const p of PAGES.filter((x) => x !== "/")) {
      const h = await html(p)
      expect(h, p).toMatch(/<section class="phead" aria-labelledby="page-title"><div class="wrap head(?: with-tk)?" data-look>\n<div class="ph-t"><h1 id="page-title">[^<]+<\/h1>\n<p class="lead">[^<]+<\/p>/)
      expect(h.match(/<h1[ >]/g)?.length, p).toBe(1)
    }
  })

  it("DEC-342 /fitur: six steps with the anchors other pages link to, each readable without script, the full wording under `Rincian`", async () => {
    const h = await html("/fitur")
    const steps = [...h.matchAll(/<button type="button" data-step data-poses="([^"]+)"(?: data-then="[^"]+")? aria-pressed="(\w+)" id="([a-z0-9-]+)">/g)]
    expect(steps.map((m) => m[3])).toEqual(["kasir", "kirim-dari-rumah", "paket-massal", "pickup", "retur", "keuangan"])
    expect(steps.map((m) => m[2])).toEqual(["true", "false", "false", "false", "false", "false"])
    // Sentences are never hidden by the server; the script does that.
    expect(h.match(/<p class="fl-say" data-pane="\d">[^<]+<\/p>/g)).toHaveLength(6)
    const poses = JSON.parse(await (await get("/tokoh/poses.json")).text()) as Record<string, Record<string, unknown>>
    for (const p of ["/", "/fitur", "/cara-kerja"])
      for (const m of (await html(p)).matchAll(/data-(?:poses|then)="([^"]+)"/g)) for (const q of m[1]!.split(" ")) expect(poses[q.split(":")[0]!], `${p} ${q}`).toHaveProperty(q.split(":")[1]!)
    const more = h.slice(h.indexOf('<details class="rinci">'), h.indexOf("</details>", h.indexOf('<details class="rinci">')))
    expect(more.match(/<h3>/g)).toHaveLength(6)
    const caps = more.slice(more.indexOf('<dl class="caps">'))
    expect(caps.match(/<div><dt>/g)?.length).toBe(7)
    expect(h).not.toMatch(/tahu persis berapa Saldo Aman|tidak lagi selisih/)
  })

  it("DEC-342 /cara-kerja: five steps, the two ways money moves, and the roles under `Rincian`", async () => {
    const h = await html("/cara-kerja")
    const steps = [...h.matchAll(/<button type="button" data-step data-poses="([^"]+)"(?: data-then="[^"]+")? aria-pressed="(\w+)" id="([a-z0-9-]+)">/g)]
    expect(steps.map((m) => m[3])).toEqual(["langkah-1", "langkah-2", "langkah-3", "langkah-4", "langkah-5"])
    expect(h.match(/<dl class="who"><div><dt>[^<]+<\/dt><dd>[^<]+<\/dd><\/div><div><dt>Sistem GeraiExpress &amp; Mengantar<\/dt>/g)?.length).toBe(5)
    // The two payment paths are told apart (spec 02 §3.3): Non-COD pays at the counter and is debited at issue; COD is
    // paid by the recipient to the courier and netted from the collected funds.
    const money = h.slice(h.indexOf('id="alur-title"'), h.indexOf('id="alat-title"'))
    const text = money.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "\n")
    const [counter, cod] = [text.slice(text.indexOf("Bayar di loket"), text.indexOf("\nCOD\n")), text.slice(text.indexOf("\nCOD\n"))]
    expect(counter).toContain("Resi terbit, saldo Mengantar terpotong")
    expect(cod).toContain("Penerima membayar kurir saat paket tiba")
    expect(cod).toContain("Mengantar memotong ongkir dan biaya COD")
    expect(cod).toContain("Sisanya masuk saldo Mengantar gerai")
    expect(cod).not.toContain("saldo Mengantar terpotong")
    expect(h).toContain("COD Barang dan COD Ongkir: penerima membayar tagihan kurir saat paket tiba. Biaya jasa loket hanya untuk Non-COD dan COD Ongkir.")
    expect(h).toContain("(hanya Non-COD yang memotong saldo saat itu)")
    expect(h).toContain("Untuk COD, Mengantar memotong ongkir dan biaya COD dari dana tagihan, lalu mengkreditkan sisanya ke saldo.")
    expect(h).toContain("COD Barang: hanya packing bila dipilih. COD Ongkir: packing dan biaya jasa loket bila ada.")
    expect(h).toContain("COD tidak memotong saldo: Mengantar memotong ongkir dan biaya COD dari dana tagihan, lalu mengkreditkan sisanya ke saldo.")
    expect(h).toContain("apakah saldo dipotong saat resi terbit (Non-COD) atau menerima dana COD bersih")
    for (const wrong of ["Pelanggan membayar tarif publik di loket dan kasnya tercatat", "dilewati setiap kiriman, dicatat otomatis", "biaya packing dan layanan untuk COD", "packing atau biaya layanan bila ada", "kapan saldo terpotong"])
      expect(h, wrong).not.toContain(wrong)
  })

  it("TASK-861: pictures that are content say what they show, repeated decoration stays silent", async () => {
    const alts = (h: string, dir: string) => [...h.matchAll(new RegExp(`<img[^>]*src="/${dir}/[^"]+" alt="([^"]*)"`, "g"))].map((m) => m[1]!)
    const shops = alts(await html("/jenis-usaha"), "toko")
    expect(shops).toHaveLength(6)
    for (const t of shops) expect(t).toMatch(/^.{20,90}paket kiriman$/)
    const home = await html("/")
    expect(alts(home, "toko")).toEqual(["", "", "", "", "", ""]) // each stands in a link beside its printed name
    expect(home).toMatch(/<svg class="gerai"[^>]* role="img" aria-label="Ilustrasi loket agen multi ekspedisi: [^"]+">/)
    const gear = await html("/cara-kerja")
    for (const t of ["HP Android untuk aplikasi kasir agen ekspedisi", "Timbangan digital untuk menimbang paket", "Printer thermal 58 mm untuk mencetak struk dan resi", "Pemindai barcode untuk resi paket"]) expect(gear).toContain(`alt="${t}"`)
    expect(await html("/ekspedisi")).toContain('alt="Logo J&amp;T Express"')
    for (const p of PAGES) for (const m of (await html(p)).matchAll(/<svg\b[^>]*>/g)) expect(m[0], p).toMatch(/aria-hidden="true"|role="img" aria-label="[^"]+"/)
  })

  it("TASK-860: call, WhatsApp and email stand in every footer and on /hubungi-kami, and follow the stored profile", async () => {
    const three = ["tel:+6282136093430", "https://wa.me/6282136093430", "mailto:bantuan@geraiexpress.com"]
    for (const p of PAGES) {
      const foot = /<ul class="fcontact"[\s\S]*?<\/ul>/.exec(await html(p))![0]
      expect([...foot.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), p).toEqual(three)
      expect(foot, p).toContain("+62 821-3609-3430")
    }
    const reach = /<ul class="reach">[\s\S]*?<\/ul>/.exec(await html("/hubungi-kami"))![0]
    expect([...reach.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).sort()).toEqual([...three].sort())
    const { contactOf } = await import("../../src/brand/seo")
    expect(contactOf({ support_whatsapp: "0812-0000-0001", support_email: "halo@contoh.test" } as never)).toEqual({ intl: "6281200000001", phone: "+62 812-0000-0001", email: "halo@contoh.test" })
  })

  it("TASK-921: three social icons in every footer, each with a spoken name; the same accounts in the structured data", async () => {
    const three = ["https://www.instagram.com/geraiexpress.id/", "https://www.facebook.com/geraiexpress.id", "https://www.threads.com/@geraiexpress.id"]
    for (const p of PAGES) {
      const list = /<ul class="fsoc"[\s\S]*?<\/ul>/.exec(await html(p))![0]
      expect([...list.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener" aria-label="(\w+) GeraiExpress"/g)].map((m) => m[1]), p).toEqual(three)
      expect(list.match(/<svg [^>]*aria-hidden="true">/g), p).toHaveLength(3)
    }
    expect(await html("/")).toContain(`"sameAs":${JSON.stringify(three)}`)
  })

  it("DEC-342 /hubungi-kami: two doors, partners and people looking for a parcel", async () => {
    const h = await html("/hubungi-kami")
    expect([...h.matchAll(/<section aria-labelledby="(mitra-title|pengirim-title)">\n<h2 id="\1">([^<]+)<\/h2>/g)].map((m) => m[2])).toEqual(["Mau Buka Gerai", "Paket Saya di Mana?"])
    expect(h).toMatch(/<a href="[^"]+\/masuk">Masuk ke Beranda Gerai<\/a>/)
    expect(h).toContain("UU PDP")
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

  it("footer: `Aplikasi` is the main menu with the same names and order; the three columns are equally long", async () => {
    const h = await html("/")
    const foot = h.slice(h.indexOf('<footer class="ftr">'), h.indexOf('<div class="flegal">'))
    const cols = foot.split('<nav class="fcol').slice(1).map((c) => [...c.matchAll(/<a href="([^"]+)">/g)].map((m) => m[1]!))
    expect(cols[0]).toEqual(PRIMARY_NAV.map(([to]) => to))
    expect(cols.map((c) => c.length)).toEqual([5, 5, 5])
    expect(new Set(cols.flat()).size).toBe(15)
  })

  it("TASK-914 /fitur simulation: 4 native radio moments with real TASK-913 label, no dashboard screenshots or cost/profit terms, /layar/* returns 404", async () => {
    for (const p of ["/layar/kasir.webp", "/layar/kasir-hp.webp", "/layar/beranda.webp", "/layar/kiriman.webp", "/layar/keuangan.webp"]) {
      expect((await get(p)).status, p).toBe(404)
    }
    const h = await html("/fitur")
    const secStart = h.indexOf('<section class="sec" aria-labelledby="layar-title">')
    const secEnd = h.indexOf("</section>", secStart)
    expect(secStart).toBeGreaterThan(-1)
    const sec = h.slice(secStart, secEnd)
    expect([...sec.matchAll(/<input type="radio" name="tahap" value="([^"]+)"/g)].map((m) => m[1])).toEqual(["ongkir", "bayar", "resi", "kas"])
    expect(sec).toContain('href="/simulasi-kasir">Coba Simulasi Kasir')
    // Real TASK-913 100×100 label rendered via @gx/thermal-print (fixed rows, grouped AWB, destination bar, redacted phones).
    expect(sec).toContain("CGK2 5008 1942 10")
    expect(sec).toContain("TEBET, JAKARTA SELATAN")
    expect(sec).toContain("INV 8K4M2P7")
    expect(sec).toContain("08xx-xxxx-8821")
    expect(sec).not.toMatch(/(?<![\dA-Za-z])(?:\+?62|0)8\d{8,11}(?!\d)/)
    expect(sec).not.toContain("/layar/")
    for (const m of sec.matchAll(/<svg\b[\s\S]*?<\/svg>/g)) {
      expect(new TextEncoder().encode(m[0]).byteLength).toBeLessThan(10 * 1024)
    }
    for (const banned of ["laba", "modal", "selisih tarif", "saldo mengantar", "diskon"]) {
      expect(sec.toLowerCase(), banned).not.toContain(banned)
    }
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

  it("home: three questions worded exactly as on /tanya-jawab, a price of Rp 0, and links to the full pages", async () => {
    const home = await html("/")
    const faq = home.slice(home.indexOf('aria-labelledby="faq-title"'), home.indexOf("</section>", home.indexOf('aria-labelledby="faq-title"')))
    expect(faq.match(/<details/g)).toHaveLength(3)
    const all = await html("/tanya-jawab")
    for (const q of faq.matchAll(/<summary>([^<]+)<\/summary>/g)) expect(all).toContain(`<summary>${q[1]}</summary>`)
    for (const m of all.matchAll(/<div class="ans">([\s\S]*?)<\/div>|<p class="ans">([\s\S]*?)<\/p>/g)) expect((m[1] ?? m[2])!.replace(/<[^>]+>/g, " ").trim().split(/\s+/).length).toBeLessThanOrEqual(40)
    expect(home).toContain('<h2 id="paket-title">Mulai <strong>Rp 0</strong></h2>')
    for (const to of ["/fitur", "/biaya-dan-paket", "/tanya-jawab"]) expect(home).toContain(`href="${to}"`)
    const css = /<style>([\s\S]*?)<\/style>/.exec(home)![1]!
    expect(css).toContain('.faq summary::after{content:"+"')
    expect(css).toContain(".faq details[open] summary::after{transform:rotate(45deg)")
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
    // check-page needs a visible breadcrumb next to BreadcrumbList; it stays, quieter on phones.
    expect(eks).toContain('<nav class="wrap crumbs" aria-label="Breadcrumb">')
  })
})

// `/panduan` (index) and `/panduan/<id>` (32 light pages): index holds no steps or large pictures, every guide page
// meets SEO/breadcrumb/JSON-LD/CSP rules, step numbers match screenshot markers, and all 68 WebP pairs are valid.
describe("brand /panduan user guide catalogue", () => {
  const html = (p: string) => get(p).then((r) => r.text())

  it("index is lightweight: no steps, no figures, 6 popular jobs, 5 groups (only first open on phone), 32 everyday items", async () => {
    const { ORDERED_GUIDES, POPULAR_IDS, GROUPS } = await import("../../src/brand/panduan")
    const h = await html("/panduan")
    expect(ORDERED_GUIDES).toHaveLength(32)
    expect(GROUPS).toHaveLength(5)
    expect(POPULAR_IDS).toHaveLength(6)
    expect(h).not.toContain("<figure")
    expect(h).not.toContain('<ol class="gsteps"')
    expect(h.match(/class="gpop-lk gt-[a-z]+"/g)?.length).toBe(6)
    expect(h.match(/<details class="ggrp" /g)?.length).toBe(5)
    expect(h.match(/<details class="ggrp" data-grp="[^"]+" open>/g)?.length).toBe(1)
    expect(h).toContain('<details class="ggrp" data-grp="mulai" open>')
    const ids = [...h.matchAll(/data-g-id="([a-z-]+)"/g)].map((m) => m[1])
    expect(ids).toEqual(ORDERED_GUIDES.map((g) => g.id))
    expect(h).toContain('location.replace("/panduan/"+h)')
    expect(h).toContain("function applyFilter()")
    expect(h).toContain('l.rel="prefetch"')
    expect(h).toContain("balikan")
    expect(h).toContain("kurir belum datang")
    expect((await get("/panduan/tidak-ada")).status).toBe(404)
  })

  it("every /panduan/<id> page: 200, title 55–70, description 120–155, canonical, single h1, 3-item BreadcrumbList + Article with the dates and picture of the page, WhatsApp share, print, CSP", async () => {
    const { ORDERED_GUIDES } = await import("../../src/brand/panduan")
    for (let i = 0; i < ORDERED_GUIDES.length; i++) {
      const g = ORDERED_GUIDES[i]!
      const p = `/panduan/${g.id}`
      const r = await get(p, { cookie: "dev_ge_app=whatever" })
      expect(r.status, p).toBe(200)
      expect(r.headers.get("set-cookie"), p).toBeNull()
      const h = await r.text()
      const t = /<title>([^<]+ - GeraiExpress)<\/title>/.exec(h)
      expect(t, p).not.toBeNull()
      const fullTitle = t![1]!.replaceAll("&amp;", "&")
      expect(fullTitle.length, `${p} title ${fullTitle.length}`).toBeGreaterThanOrEqual(55)
      expect(fullTitle.length, `${p} title ${fullTitle.length}`).toBeLessThanOrEqual(70)
      const d = /<meta name="description" content="([^"]+)">/.exec(h)![1]!
      expect(d.length, `${p} desc ${d.length}`).toBeGreaterThanOrEqual(120)
      expect(d.length, `${p} desc ${d.length}`).toBeLessThanOrEqual(155)
      expect(h, p).toContain(`<link rel="canonical" href="https://geraiexpress.localhost${p}">`)
      expect(h.match(/<h1[\s>]/g)?.length, p).toBe(1)
      expect(h, p).toContain('<li><a href="/panduan">Panduan</a></li>')
      expect(h, p).toContain(`<a href="/panduan/${g.id}" aria-current="page"`)
      expect(h, p).toContain('https://wa.me/?text=')
      expect(h, p).toContain('id="gprint"')
      expect(h, p).toContain('id="gprog"')
      expect(h, p).toContain('<dialog class="glight" id="glight"')
      if (i > 0) expect(h, p).toContain("← Sebelumnya:")
      if (i < ORDERED_GUIDES.length - 1) expect(h, p).toContain("Berikutnya:")
      const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(h)![1]!) as { "@graph": Array<Record<string, unknown>> }
      const types = ld["@graph"].map((n) => n["@type"])
      expect(types, p).toEqual(["Organization", "Article", "BreadcrumbList"])
      const art = ld["@graph"][1] as { headline: string; datePublished: string; dateModified: string; image: string[] }
      expect(art.headline, p).toBe(/<h1[^>]*>([^<]+)<\/h1>/.exec(h)![1]!.replaceAll("&amp;", "&"))
      expect(art.datePublished <= art.dateModified, p).toBe(true)
      expect(art.dateModified, p).toMatch(/T00:00:00\+07:00$/)
      expect(h, p).toContain(`Diperbarui <time datetime="${art.dateModified.slice(0, 10)}">`)
      for (const src of art.image) expect(h, `${p} ${src}`).toContain(src.replace("https://geraiexpress.localhost", ""))
      // Own share picture (scripts/panduan/og.mjs), in both formats, with the title as its text.
      for (const type of ["webp", "jpg"]) expect(h, p).toContain(`<meta property="og:image" content="https://geraiexpress.localhost/og/panduan-${g.id}.${type}">`)
      const ogAlt = /<meta property="og:image:alt" content="([^"]+)">/.exec(h)![1]!
      expect(ogAlt, p).toContain(art.headline)
      expect(ogAlt.length, p).toBeLessThanOrEqual(125)
      // No heading level is skipped.
      let level = 0
      for (const m of h.matchAll(/<h([1-6])[\s>]/g)) {
        expect(Number(m[1]), `${p} h${level} -> h${m[1]}`).toBeLessThanOrEqual(level + 1)
        level = Number(m[1])
      }
      expect(JSON.stringify(ld), p).not.toMatch(/FAQPage|HowTo|aggregateRating|"review"/i)
      const bc = ld["@graph"].find((n) => n["@type"] === "BreadcrumbList")!.itemListElement as Array<{ position: number; name: string }>
      expect(bc.map((x) => x.name), p).toEqual(["Beranda", "Panduan", g.nav])
      const scriptSrc = (r.headers.get("content-security-policy") ?? "").split("; ").find((x) => x.startsWith("script-src ")) ?? ""
      expect(scriptSrc, p).not.toContain("unsafe-inline")
      expect(h, p).not.toMatch(/<[a-z][^>]*\son[a-z]+=/i)
      for (const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
        const dig = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m[1]!)))
        expect(scriptSrc, p).toContain(`'sha256-${btoa(String.fromCharCode(...dig))}'`)
      }
      // Header nav highlights Panduan Pakai on nested guide pages.
      expect(h, p).toContain('<a href="/panduan" aria-current="page">Panduan Pakai</a>')
    }
  })

  it("every guide has its share pictures on disk and is named as related by another guide; the product pages link guides directly", async () => {
    const { ORDERED_GUIDES } = await import("../../src/brand/panduan")
    const files = Object.keys(import.meta.glob("../../../web-app/public/og/panduan-*.{webp,jpg}")).map((f) => f.split("/").pop())
    expect(files.sort()).toEqual(ORDERED_GUIDES.flatMap((g) => [`panduan-${g.id}.jpg`, `panduan-${g.id}.webp`]).sort())
    const related = (h: string) => [.../<section class="gsee"[\s\S]*?<\/section>/.exec(h)![0].matchAll(/href="\/panduan\/([a-z-]+)"/g)].map((m) => m[1]!)
    const named = new Set<string>()
    for (const g of ORDERED_GUIDES) {
      const ids = related(await html(`/panduan/${g.id}`))
      expect(ids.length, g.id).toBeGreaterThanOrEqual(2)
      expect(ids, g.id).not.toContain(g.id)
      for (const id of ids) named.add(id)
    }
    expect([...named].sort()).toEqual(ORDERED_GUIDES.map((g) => g.id).sort())
    for (const p of ["/fitur", "/ekspedisi", "/cara-kerja", "/tanya-jawab"]) {
      const h = await html(p)
      expect(related(h).length, p).toBeGreaterThanOrEqual(4)
      expect(h, p).not.toContain('href="/panduan#')
    }
  })

  it("what the guide tells the operator to press stands on the screens themselves", async () => {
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
      ["situs-gerai", "kasir/scan-box", ["QR atau INV"]],
      ["situs-gerai", "pengaturan/mini-site/page", ["Warna Situs", "Info & Tanya Jawab"]],
      ["domain-sendiri", "pengaturan/mini-site/page", ["Tambah Domain", "Cetak Poster QR", "Buka Situs Gerai"]],
      ["shift-kas", "kasir/shift", ["Modal awal laci", "Buka Shift", "Uang tunai fisik dihitung", "Tutup Shift"]],
      ["cetak-massal", "kiriman/cetak-massal/page", ["Belum Cetak", "Pilih Semua"]],
    ]
    for (const [id, screen, labels] of uses) {
      const h = await html(`/panduan/${id}`)
      const folder = `/routes/${screen.replace(/\/page$/, "")}/`
      const source = Object.entries(screens).flatMap(([p, text]) => (p.endsWith(`/routes/${screen}.tsx`) || p.includes(folder) ? [text] : [])).join("\n")
      for (const l of labels) {
        expect(h, `${id}: ${l}`).toContain(l)
        expect(source, `${screen}: ${l}`).toContain(l)
      }
    }
  })

  it("guides that repeat a Mengantar rule link its article with the day it was read; claims stay owner-only", async () => {
    for (const [id, article] of [["banding-berat", "14715375"], ["cod-fiktif", "14715377"], ["retur", "14715380"], ["kendala", "6046101"]] as const) {
      expect(await html(`/panduan/${id}`), id).toMatch(new RegExp(`<p class="gsrc">Sumber: Pusat Bantuan Mengantar, dibaca \\d+ [A-Z][a-z]+ \\d{4}\\.[^<]+<a href="https://help\\.mengantar\\.com/id/articles/${article}-`))
    }
    const tiket = await html("/panduan/tiket")
    expect(tiket).toContain("hanya bisa diajukan pemilik gerai")
    expect(tiket).toContain("Menutup atau memprioritaskan tiket dilakukan di dashboard Mengantar")
    const kendala = await html("/panduan/kendala")
    for (const t of ["<strong>Siapkan Klaim ke Mengantar</strong>", "<strong>Perlu Tindakan</strong>", "Foto besar dikecilkan otomatis."]) expect(kendala, t).toContain(t)
    expect(tiket).not.toContain("layanan bantuan Mengantar")
  })

  it("step numbers run through every guide (ol start = previous steps + 1) so they match the markers in its images", async () => {
    const { ORDERED_GUIDES } = await import("../../src/brand/panduan")
    for (const g of ORDERED_GUIDES) {
      const h = await html(`/panduan/${g.id}`)
      let expected = 1
      for (const ol of h.matchAll(/<ol class="gsteps" start="(\d+)" style="counter-reset:gstep (\d+)">([\s\S]*?)<\/ol>/g)) {
        expect(Number(ol[1]), g.id).toBe(expected)
        expect(Number(ol[2]), g.id).toBe(expected - 1)
        const n = ol[3]!.match(/<li data-step-n="\d+"><span>/g)?.length ?? 0
        expect(n, g.id).toBeGreaterThan(0)
        expected += n
      }
      expect(expected, g.id).toBeGreaterThan(1)
    }
  })

  it("all 68 screenshots across 32 guides: allow-listed WebP, intrinsic size, lazy, alt 10–125 chars, caption, link, and phone source", async () => {
    const { ORDERED_GUIDES } = await import("../../src/brand/panduan")
    const seen = new Set<string>()
    let narrowCount = 0
    for (const g of ORDERED_GUIDES) {
      const h = await html(`/panduan/${g.id}`)
      const figs = [...h.matchAll(/<figure class="gshot(?: narrow)?"><a href="(\/panduan\/([a-z0-9-]+)\.webp)" aria-label="Perbesar gambar: [^"]+"><picture>(<source media="\(max-width:700px\)" srcset="\/panduan\/\2-hp-s\.webp 672w, \/panduan\/\2-hp\.webp \d+w" sizes="calc\(100vw - 32px\)" width="\d+" height="\d+">)<img src="\1" width="(\d+)" height="(\d+)" alt="([^"]+)"(?: loading="lazy"| fetchpriority="high") decoding="async"><\/picture><span class="gzoom" aria-hidden="true">Perbesar<\/span><\/a><figcaption>[^<]+<\/figcaption><\/figure>/g)]
      expect(figs.length, g.id).toBe(h.match(/<figure/g)?.length ?? 0)
      for (const f of figs) {
        seen.add(f[1]!)
        expect(f[6]!.length, f[1]).toBeGreaterThanOrEqual(10)
        expect(f[6]!.length, f[1]).toBeLessThanOrEqual(125)
        expect(Number(f[4]), f[1]).toBeGreaterThan(300)
      }
      const narrow = [...h.matchAll(/<figure class="gshot narrow"><a href="[^"]+" aria-label="[^"]+"><picture>(?:<source[^>]+>)?<img src="[^"]+" width="(\d+)"/g)].map((m) => Number(m[1]))
      narrowCount += narrow.length
      for (const w of narrow) expect(w, g.id).toBeLessThanOrEqual(480)
      const wide = [...h.matchAll(/<figure class="gshot"><a href="[^"]+" aria-label="[^"]+"><picture>(?:<source[^>]+>)?<img src="[^"]+" width="(\d+)"/g)].map((m) => Number(m[1]))
      for (const w of wide) expect(w, g.id).toBeGreaterThan(480)
      expect(h.match(/<div class="gpair side">/g)?.length ?? 0, g.id).toBe(narrow.length)
    }
    expect(seen.size).toBe(68)
    expect(narrowCount).toBeGreaterThan(1)
    const first = await get([...seen][0]!)
    expect([200, 404]).toContain(first.status)
    expect(first.headers.get("set-cookie")).toBeNull()
    await first.body?.cancel()
    expect((await get("/panduan/tidak-ada.webp")).status).toBe(404)
    expect((await get("/panduan/../index.html")).status).toBe(404)
  })

  it("plain-language rules: no real-looking phone number, no English UI terms, no cost or margin vocabulary", async () => {
    const { ORDERED_GUIDES } = await import("../../src/brand/panduan")
    const bodies = await Promise.all(["/panduan", ...ORDERED_GUIDES.map((g) => `/panduan/${g.id}`)].map(async (p) => [p, await html(p)] as const))
    for (const [p, h] of bodies) {
      const body = h.slice(h.indexOf("<main"), h.indexOf('<section class="closing"'))
      expect(body, p).not.toMatch(/(?<![\dA-Za-z])(?:\+?62|0)8\d{8,11}(?!\d)/)
      const jargonFree = body.replaceAll("<strong>Webhook aktif</strong>", "").replace(/data-search="[^"]*"/g, "")
      for (const banned of ["harga modal Rp", "margin", "spread", "webhook", "dashboard admin", "click", "submit", "login", "password baru"]) {
        expect(jargonFree.toLowerCase(), `${p}: ${banned}`).not.toContain(banned)
      }
      expect(body, p).not.toContain("<strong>+ Baru</strong>")
    }
    const kirim = bodies.find(([p]) => p === "/panduan/kirim")![1]
    const daftar = bodies.find(([p]) => p === "/panduan/daftar")![1]
    const cod = bodies.find(([p]) => p === "/panduan/cod")![1]
    expect(kirim).toContain("<strong>Pengirim Baru</strong>")
    expect(kirim).toContain("<strong>Penerima Baru</strong>")
    expect(daftar).toContain("<strong>Kecamatan</strong>")
    expect(daftar).toContain("<strong>Kelurahan / desa</strong>")
    expect(cod).toContain("<strong>Cairkan ke Pengirim</strong>")
    expect(kirim).toContain("function syncShots()")
    expect(kirim).toContain("requestAnimationFrame(read)")
  })

  it("is linked from `Lainnya`, the phone menu and the footer", async () => {
    const h = await html("/")
    expect(h.match(/<a href="\/panduan">(<span class="r-i">.*?<\/span>)?Panduan Pakai<\/a>/g)?.length).toBe(3)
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

  it("TASK-874: public site and hero serve soft DEC-371 field tokens without harsh #7B879C or #64748b borders", async () => {
    for (const p of ["/", "/simulasi-kasir"]) {
      const css = /<style>([\s\S]*?)<\/style>/.exec(await (await get(p)).text())![1]!
      expect(css, p).toContain("--field:#eff2fb")
      expect(css, p).toContain("--field-edge:#7c86a8")
      expect(css, p).not.toMatch(/#7b879c/i)
      expect(css, p).not.toContain("1.5px solid #64748b")
    }
    const homeCss = /<style>([\s\S]*?)<\/style>/.exec(await (await get("/")).text())![1]!
    expect(homeCss).toContain("--hf-edge:var(--slate)")
    expect(homeCss).toContain("[data-day=sore] .h-field{--hf-edge:var(--body)}")
    expect(homeCss).toContain("[data-day=malam] .h-field{--hf-side:rgba(255,255,255,.35);--hf-edge:var(--field-edge)}")
  })
})
