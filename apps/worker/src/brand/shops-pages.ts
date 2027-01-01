// `/jenis-usaha` and `/tentang-kami` (DEC-328): two questions the site did not answer on a page of their own, "does this
// fit my kind of shop?" and "who is behind this and who holds the money?". Every line is a product or contract fact.
import { escapeHtml as e } from "../http/pages"
import { icon, type IconName } from "./icons"
import type { Legal } from "./seo"
import { marks, tabs } from "./stage"
import { SHOPS, shopArt } from "./street"

type Fit = { title: string; fit: string; good: Array<[IconName, string]>; care: string }
const FIT: Record<string, Fit> = {
  "konter-pulsa": { title: "Konter Pulsa &amp; Aksesori HP", fit: "Pelanggan sudah biasa mampir dan membayar di meja.", good: [["phone", "HP, timbangan, dan printer 58 mm muat di meja"], ["box", "Cocok untuk paket kecil"]], care: "Barang berbaterai hanya diterima ekspedisi yang mendukungnya." },
  fotokopi: { title: "Fotokopi, Percetakan &amp; Toko ATK", fit: "Lakban, amplop, dan kardus sudah tersedia.", good: [["receipt", "Biaya packing tercatat sendiri di struk"], ["doc", "Amplop tipis dihitung dalam gram"]], care: "Kertas A4 biasa bukan label tempel." },
  warung: { title: "Warung &amp; Toko Kelontong", fit: "Tetangga yang berjualan online tidak perlu pergi jauh.", good: [["phone", "Cukup HP dan printer Bluetooth"], ["qr", "Warga isi alamat dari rumah, tunjukkan QR"]], care: "Sediakan tempat kering dan tertutup untuk paket." },
  laundry: { title: "Laundry &amp; Ruko Jasa", fit: "Petugas jaga dan jam buka sudah tetap.", good: [["users", "Tiap kasir punya akun sendiri"], ["cash", "Uang di laci dicocokkan saat tutup shift"]], care: "Pisahkan cucian dari paket kiriman." },
  koperasi: { title: "Koperasi &amp; BUMDes", fit: "Satu loket bersama untuk hasil bumi dan kerajinan anggota.", good: [["book", "Catatan kas bisa dilihat pengurus"], ["heavy", "Kargo mulai 5 kg, Non-COD"]], care: "Jemputan mengikuti jangkauan ekspedisi di wilayah Anda." },
  "toko-online": { title: "Toko Online &amp; Gudang UMKM", fit: "Kiriman sendiri dan titipan keluar dari meja yang sama.", good: [["sheet", "Sampai 200 baris dari satu berkas Excel atau CSV"], ["print", "Sampai 50 label per berkas"]], care: "Siapkan saldo untuk Non-COD dan ongkir retur." },
}

export const streetList = () =>
  `<ul class="street">${SHOPS.map((s) => `<li><a href="/jenis-usaha#${s.id}">${shopArt(s, true)}<span>${e(s.name)}</span></a></li>`).join("")}</ul>`

export const jenisUsahaBody = () => `<section class="sec tight" aria-label="Enam jenis usaha"><div class="wrap usaha">
${SHOPS.map((s) => {
  const f = FIT[s.id]!
  return `<article id="${s.id}" aria-labelledby="${s.id}-title"><div class="us-t"><h2 id="${s.id}-title">${f.title}</h2>
<p>${f.fit}</p>
<ul class="marks one">${f.good.map(([i, t]) => `<li>${icon(i, 26)}<span>${t}</span></li>`).join("")}<li class="hati">${icon("shield", 26)}<span>${f.care}</span></li></ul></div>
${shopArt(s)}</article>`
}).join("\n")}
</div></section>
<section class="sec" aria-labelledby="sama-title"><div class="wrap">
<h2 id="sama-title">Yang Perlu Disiapkan</h2>
${marks([["pin", "Alamat yang bisa dijemput motor atau mobil"], ["weigh", 'HP atau laptop, timbangan, printer. <a href="/cara-kerja#alat-title">Lihat alatnya</a>'], ["mail", "Email dan WhatsApp aktif"]])}
</div></section>`

export const tentangBody = (l: Legal | null) => {
  const brand = e(l?.brand_name || "GeraiExpress")
  const facts = [
    l?.legal_name && ["Penyelenggara", l.legal_name],
    l?.nib && ["NIB", l.nib],
    l?.pse_registration_number && ["Tanda daftar PSE", l.pse_registration_number],
    l?.registered_address && ["Alamat terdaftar", l.registered_address],
    l?.support_email && ["Email", l.support_email],
  ].filter(Boolean) as Array<[string, string]>
  const who = (job: string, money: string) => `<ol class="chain duo-c"><li>${icon("check", 30)}<span>${job}</span></li><li>${icon("cash", 30)}<span>${money}</span></li></ol>`
  return `<section class="sec tight" aria-labelledby="siapa-title"><div class="wrap">
<h2 id="siapa-title">Siapa Mengerjakan Apa</h2>
${tabs("Empat pihak", [
    { icon: "store", name: "Gerai mitra", html: who("Menerima, menimbang, dan melabeli paket.", "Menerima pembayaran pelanggan di loket.") },
    { icon: "monitor", name: brand, html: who("Menyediakan aplikasi kasir, label, dan situs gerai.", "Tidak menyimpan uang pelanggan maupun saldo gerai; hanya mencatat.") },
    { icon: "contact", name: "Mengantar", html: who("Menghubungkan gerai dengan ekspedisi.", "Memegang saldo kiriman dan mencairkan dana COD ke akun gerai.") },
    { icon: "truck", name: "Ekspedisi", html: who("Menjemput dan mengantar paket.", "Menagih penerima untuk kiriman COD.") },
  ], "four")}
</div></section>
<section class="sec" aria-labelledby="pegang-title"><div class="wrap">
<h2 id="pegang-title">Yang Kami Pegang</h2>
${marks([["receipt", "Pelanggan melihat tarif yang benar-benar dibayar"], ["history", "Angka perkiraan tidak ditulis sebagai uang cair"], ["shield", 'Data seperlunya. <a href="/privasi">Kebijakan Privasi</a>']])}
</div></section>
${facts.length ? `<section class="sec tight" aria-labelledby="identitas-title"><div class="wrap"><div class="shead"><h2 id="identitas-title">Identitas Penyelenggara</h2></div><dl class="spec facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${e(v)}</dd></div>`).join("")}</dl></div></section>` : ""}`
}

/** Ministry of Trade consumer line, from its own press releases (kemendag.go.id, read 2026-12-25). */
export const PENGADUAN = `<section class="sec tight" id="pengaduan" aria-labelledby="pengaduan-title"><div class="wrap">
<div class="shead"><h2 id="pengaduan-title">Layanan Pengaduan Konsumen</h2><p class="sub">Mulai dari yang paling dekat dengan paket Anda, supaya cepat ditangani.</p></div>
<div class="open-cols"><div><h3>1. Gerai Tempat Anda Mengirim</h3><p>Gerai memegang data kiriman dan bisa langsung memeriksa resi. Kontaknya ada di situs gerai tersebut.</p></div><div><h3>2. Tim GeraiExpress</h3><p>Bila gerai tidak menanggapi, kirim email ke alamat di atas. Sertakan nama gerai, nomor resi, dan bukti pembayaran.</p></div><div><h3>3. Kementerian Perdagangan RI</h3><p>Direktorat Jenderal Perlindungan Konsumen dan Tertib Niaga: WhatsApp <a href="https://wa.me/6285311111010" rel="noopener">0853-1111-1010</a> atau email <a href="mailto:pengaduan.konsumen@kemendag.go.id">pengaduan.konsumen@kemendag.go.id</a>.</p></div></div>
</div></section>`
