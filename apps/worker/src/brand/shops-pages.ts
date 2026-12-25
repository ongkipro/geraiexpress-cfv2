// `/jenis-usaha` and `/tentang-kami` (DEC-328): two questions the site did not answer on a page of their own, "does this
// fit my kind of shop?" and "who is behind this and who holds the money?". Every line is a product or contract fact.
import { escapeHtml as e } from "../http/pages"
import type { Legal } from "./seo"
import { SHOPS, shopArt } from "./street"

const FIT: Record<string, { title: string; fit: string; points: [string, string, string] }> = {
  "konter-pulsa": {
    title: "Konter pulsa &amp; aksesori HP",
    fit: "Pelanggan konter sudah terbiasa datang untuk urusan singkat dan membayar di meja. Kirim paket menambah satu alasan lagi untuk mampir.",
    points: ["<strong>Mejanya cukup:</strong> HP Android atau laptop, timbangan digital, dan printer 58 mm muat di meja konter.", "<strong>Cocok untuk paket kecil:</strong> aksesori, pakaian, dan kiriman toko online tetangga.", "<strong>Perhatikan:</strong> barang berbaterai hanya diterima ekspedisi yang mendukungnya. Tanyakan isi paket sebelum memilih kurir."],
  },
  fotokopi: {
    title: "Fotokopi, percetakan &amp; toko ATK",
    fit: "Lakban, amplop, dan kardus sudah tersedia, dan petugasnya terbiasa mencetak. Pelanggan bisa mengemas dan mengirim di tempat yang sama.",
    points: ["<strong>Jasa packing:</strong> biaya bubble wrap atau kardus dicatat sebagai baris tersendiri di struk.", "<strong>Dokumen:</strong> berat dihitung dalam gram, jadi amplop tipis tetap tercatat apa adanya.", "<strong>Perhatikan:</strong> printer label 100 mm terpisah dari mesin fotokopi. Kertas A4 biasa bukan label tempel."],
  },
  warung: {
    title: "Warung &amp; toko kelontong",
    fit: "Warung buka sejak pagi dan dikenal warga sekitar. Tetangga yang berjualan online tidak perlu lagi pergi jauh untuk mengirim.",
    points: ["<strong>Mulai dari HP:</strong> cek ongkir dan terbitkan resi dari HP Android, struk dari printer Bluetooth 58 mm.", "<strong>Isi dari rumah:</strong> warga mengisi alamat di situs gerai Anda, lalu menunjukkan QR ke warung.", "<strong>Perhatikan:</strong> sediakan satu tempat kering dan tertutup untuk paket yang menunggu dijemput."],
  },
  laundry: {
    title: "Laundry &amp; ruko jasa",
    fit: "Usaha jasa sudah punya petugas jaga, meja kasir, dan jam buka yang tetap. Itu juga yang dibutuhkan kurir penjemput.",
    points: ["<strong>Petugas bergantian:</strong> tiap kasir punya akun sendiri; modal dan diskon tidak terlihat oleh mereka.", "<strong>Tutup shift:</strong> uang di laci dicocokkan dengan catatan kiriman sebelum petugas berganti.", "<strong>Perhatikan:</strong> pisahkan barang jasa Anda dari paket kiriman supaya tidak ikut terangkut kurir."],
  },
  koperasi: {
    title: "Koperasi &amp; BUMDes",
    fit: "Anggota menjual hasil bumi dan kerajinan ke luar daerah. Satu loket bersama membuat ongkos dan catatannya bisa dilihat pengurus.",
    points: ["<strong>Catatan terbuka:</strong> kas loket dan mutasi akun Mengantar dicocokkan per resi.", "<strong>Barang berat:</strong> layanan Kargo tersedia mulai 5 kg untuk kiriman Non-COD.", "<strong>Perhatikan:</strong> jemputan kurir mengikuti jangkauan ekspedisi di wilayah Anda. Cek kecamatan saat mendaftar."],
  },
  "toko-online": {
    title: "Toko online &amp; gudang UMKM",
    fit: "Paket sudah menumpuk setiap hari. Dengan satu akun, kiriman sendiri dan titipan penjual lain keluar dari meja yang sama.",
    points: ["<strong>Kirim sekaligus:</strong> unggah hingga 200 baris dari satu berkas Excel atau CSV.", "<strong>Cetak sekaligus:</strong> hingga 50 label per berkas di Cetak Resi Massal.", "<strong>Perhatikan:</strong> COD cair setelah paket terkirim. Siapkan saldo untuk kiriman Non-COD dan ongkir retur."],
  },
}

export const streetList = () =>
  `<ul class="street">${SHOPS.map((s) => `<li><a href="/jenis-usaha#${s.id}">${shopArt(s)}<span>${e(s.name)}</span></a></li>`).join("")}</ul>`

export const jenisUsahaBody = () => `<section class="sec tight" aria-label="Enam jenis usaha"><div class="wrap">
<ol class="jump six" aria-label="Lompat ke jenis usaha">${SHOPS.map((s) => `<li><a href="#${s.id}">${e(s.name)}</a></li>`).join("")}</ol>
<div class="prows srows">
${SHOPS.map((s, i) => {
  const f = FIT[s.id]!
  return `<article class="prow${i % 2 ? " flip" : ""}" id="${s.id}" aria-labelledby="${s.id}-title">
<div class="prow-text"><h2 id="${s.id}-title">${f.title}</h2>
<p class="ptext">${f.fit}</p>
<ul class="sqlist">${f.points.map((p) => `<li><span>${p}</span></li>`).join("")}</ul></div>
<div class="stage shop-stage">${shopArt(s)}</div>
</article>`
}).join("\n")}
</div></div></section>
<section class="sec tight" aria-labelledby="sama-title"><div class="wrap">
<div class="shead"><h2 id="sama-title">Yang dibutuhkan semua jenis usaha</h2><p class="sub">Tidak harus ruko besar. Usaha rumahan pun bisa, asalkan tiga hal ini ada.</p></div>
<div class="open-cols"><div><h3>Alamat yang bisa dijemput</h3><p>Motor atau mobil kurir bisa berhenti di depan, dan ada orang di jam buka.</p></div><div><h3>Alat meja kasir</h3><p>HP Android atau laptop, timbangan digital, dan printer thermal merek apa pun. <a href="/cara-kerja#alat-title">Lihat spesifikasi alat</a>.</p></div><div><h3>Email dan WhatsApp aktif</h3><p>Email untuk kode verifikasi, WhatsApp untuk dihubungi pelanggan dan kurir.</p></div></div>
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
  return `<section class="sec tight" aria-labelledby="siapa-title"><div class="wrap">
<div class="shead"><h2 id="siapa-title">Siapa mengerjakan apa</h2><p class="sub">Satu paket melewati empat pihak. Masing-masing punya tugas sendiri, termasuk soal uang.</p></div>
<div class="tbl-wrap"><table class="tbl stack" role="table">
<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Pihak</th><th scope="col" role="columnheader">Tugas</th><th scope="col" role="columnheader">Hubungan dengan uang</th></tr></thead>
<tbody role="rowgroup">
<tr role="row"><td role="cell"><strong>Gerai mitra</strong></td><td role="cell" data-col="Tugas">Menerima, menimbang, mengemas, dan melabeli paket; melayani pertanyaan pengirim</td><td role="cell" data-col="Hubungan dengan uang">Menerima pembayaran pelanggan di loket: tunai, QRIS milik gerai, atau transfer</td></tr>
<tr role="row"><td role="cell"><strong>${brand}</strong></td><td role="cell" data-col="Tugas">Menyediakan aplikasi kasir, cetak label dan struk, situs gerai, serta catatan keuangan</td><td role="cell" data-col="Hubungan dengan uang">Tidak menyimpan uang pelanggan maupun saldo gerai; hanya mencatat dan mencocokkan</td></tr>
<tr role="row"><td role="cell"><strong>Mengantar</strong></td><td role="cell" data-col="Tugas">Menghubungkan gerai dengan ekspedisi lewat akun seller milik gerai</td><td role="cell" data-col="Hubungan dengan uang">Memegang saldo kiriman dan mencairkan dana COD ke akun gerai</td></tr>
<tr role="row"><td role="cell"><strong>Ekspedisi</strong></td><td role="cell" data-col="Tugas">Menjemput, mengangkut, dan mengantar paket sampai penerima</td><td role="cell" data-col="Hubungan dengan uang">Menagih penerima untuk kiriman COD</td></tr>
</tbody></table></div>
</div></section>
<section class="sec tight" aria-labelledby="pegang-title"><div class="wrap">
<div class="shead"><h2 id="pegang-title">Yang kami pegang saat membangun aplikasi ini</h2></div>
<div class="open-cols"><div><h3>Struk apa adanya</h3><p>Pelanggan melihat tarif publik yang benar-benar dibayar. Modal dan diskon hanya terlihat oleh pemilik gerai.</p></div><div><h3>Angka yang belum pasti ditandai</h3><p>Perkiraan tidak ditulis sebagai uang cair. Nilai dianggap selesai setelah cocok dengan mutasi Mengantar.</p></div><div><h3>Data seperlunya</h3><p>Halaman lacak publik tidak menampilkan nomor HP, alamat, dan nilai COD. Selengkapnya di <a href="/privasi">Kebijakan Privasi</a>.</p></div></div>
</div></section>
${facts.length ? `<section class="sec tight" aria-labelledby="identitas-title"><div class="wrap"><div class="shead"><h2 id="identitas-title">Identitas penyelenggara</h2></div><dl class="spec facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${e(v)}</dd></div>`).join("")}</dl></div></section>` : ""}`
}

/** Ministry of Trade consumer line, from its own press releases (kemendag.go.id, read 2026-12-25). */
export const PENGADUAN = `<section class="sec tight" id="pengaduan" aria-labelledby="pengaduan-title"><div class="wrap">
<div class="shead"><h2 id="pengaduan-title">Layanan pengaduan konsumen</h2><p class="sub">Mulai dari yang paling dekat dengan paket Anda, supaya cepat ditangani.</p></div>
<div class="open-cols"><div><h3>1. Gerai tempat Anda mengirim</h3><p>Gerai memegang data kiriman dan bisa langsung memeriksa resi. Kontaknya ada di situs gerai tersebut.</p></div><div><h3>2. Tim GeraiExpress</h3><p>Bila gerai tidak menanggapi, kirim email ke alamat di atas. Sertakan nama gerai, nomor resi, dan bukti pembayaran.</p></div><div><h3>3. Kementerian Perdagangan RI</h3><p>Direktorat Jenderal Perlindungan Konsumen dan Tertib Niaga: WhatsApp <a href="https://wa.me/6285311111010" rel="noopener">0853-1111-1010</a> atau email <a href="mailto:pengaduan.konsumen@kemendag.go.id">pengaduan.konsumen@kemendag.go.id</a>.</p></div></div>
</div></section>`
