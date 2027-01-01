// `/panduan` (index) and `/panduan/<id>` (one light page per guide) — plain Indonesian, readers 35–55+.
// Content is data (`GUIDES`). Every screenshot is produced by `scripts/panduan/` from the real local app with
// synthetic data; numbered orange markers in each picture match the step numbers on the page. Kasir flows run as
// Kasir so no cost, margin, discount or balance figure appears in a Kasir guide (visual 09 §6.2).
import { appealRuleText, WEIGHT_APPEAL_RULES, WEIGHT_APPEAL_SOURCE } from "@gx/domain/claims"
import { escapeHtml as e } from "../http/pages"
import { icon, whatsappMark, type IconName } from "./icons"
import SHOT_SIZES from "./panduan-shots.json"
import { benda } from "./stage"

/** What the 4-digit check opens on the public tracking page (spec 05 §3); identical on every brand page. */
export const LAST4_NOTE = "Setelah paket terkirim, nama penerima dapat dibuka dengan 4 angka terakhir nomor HP penerima. Nomor HP, alamat, dan nilai COD tidak pernah ditampilkan."

export interface GuideShot {
  /** File stem under `/panduan/` (`<file>.webp`, plus `<file>-hp.webp` for narrow screens). */
  file: string
  /** What the image shows (10–125 chars). */
  alt: string
  /** Visible caption under the image. */
  caption: string
  /** Derived: a picture at most NARROW_MAX_PX wide sits beside its steps on desktop. */
  narrow: boolean
}

export interface GuideStep {
  /** Step text. May contain `<strong>` for exact labels printed on screen. */
  html: string
}

export interface GuidePart {
  /** Optional heading inside a guide when it has more than one screen. */
  title?: string
  steps: GuideStep[]
  shot?: GuideShot
}

type Art = Parameters<typeof benda>[0]

export type GuideWho = "Pemilik" | "Kasir" | "Pemilik & Kasir" | "Pelanggan"

export interface Guide {
  id: string
  /** Short menu/topic label used in breadcrumbs, sidebar index and prev/next links. */
  nav: string
  /** Everyday question or job shown first on the `/panduan` index. */
  ask: string
  /** Menu path that opens the screen; shown as `Menu: …` on the guide page. */
  menu: string
  /** Core `<title>` stem (40–55 chars so `<stem> - GeraiExpress` lands in 55–70 chars). */
  titleStem: string
  /** Unique meta description (120–155 chars, ending in `.`). */
  description: string
  /** Full `<h1>` title on `/panduan/<id>`; also drawn on the share picture, so run `scripts/panduan/og.mjs` after a change. */
  title: string
  /** Who does this task. */
  who: GuideWho
  /** One or two sentences: when you need this guide and what you finish with. */
  intro: string
  /** Everyday search synonyms (never rendered as stuffing; matched by index search). */
  synonyms?: string[]
  /** Things to have ready before starting. */
  need?: string[]
  parts: GuidePart[]
  /** "Kalau Ada Kendala" notes: mistakes people actually hit. */
  tips?: string[]
  /** Mengantar help article the rules come from, with the day we read it. */
  source?: { href: string; title: string; readOn: string }
  /** Day of the last real change when this guide alone changed after `GUIDES_UPDATED`. */
  updated?: string
}

/** Every `/panduan/<id>` page went live with the production release of this day. */
export const GUIDES_PUBLISHED = "2026-12-31"
/** Last day all guides changed together. One guide changed later carries its own `updated`; never move a date without a real change. */
const GUIDES_UPDATED = "2027-01-01"
export const guideUpdated = (g: Guide) => g.updated ?? GUIDES_UPDATED
export const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

/** Pixel sizes of every WebP, written by scripts/panduan/optimize.mjs. */
const SIZES = SHOT_SIZES as Record<string, { w: number; h: number }>
/** Every image the brand site may request from `/panduan/*`. */
export const PANDUAN_ASSETS: string[] = Object.keys(SIZES).map((k) => `/panduan/${k}.webp`)
/** Widest picture that still leaves a readable column of steps beside it on desktop. */
export const NARROW_MAX_PX = 480
const shot = (file: string, alt: string, caption: string): GuideShot => {
  const size = SIZES[file]
  if (!size) throw new Error(`panduan: no image size for ${file} (run scripts/panduan/optimize.mjs)`)
  return { file, alt, caption, narrow: size.w <= NARROW_MAX_PX }
}
const s = (html: string): GuideStep => ({ html })
const b = (label: string) => `<strong>${label}</strong>`

export const GUIDES: Guide[] = [
  {
    id: "daftar",
    nav: "Daftar Gerai",
    ask: "Cara daftar jadi gerai mitra",
    menu: "Daftar Gerai",
    titleStem: "Cara Isi Formulir Daftar Gerai dan Titik Jemput",
    description: "Cara isi formulir daftar gerai GeraiExpress: lengkapi identitas toko, pilih kecamatan titik jemput, buat kata sandi, dan verifikasi kode email 6 angka.",
    title: "Cara Isi Formulir Daftar Gerai",
    who: "Pemilik",
    intro: "Dilakukan satu kali di awal. Gerai aktif begitu kode email benar, lalu akun pengiriman Mengantar dibuat otomatis.",
    synonyms: ["registrasi", "buka agen", "akun baru", "verifikasi email", "alamat jemput", "otp"],
    need: ["Email aktif untuk menerima kode verifikasi", "Nomor WhatsApp gerai", "Alamat lengkap toko dan nama penanggung jawab penjemputan"],
    parts: [
      {
        title: "Identitas Gerai",
        steps: [
          s(`Isi ${b("Nama gerai")}. Alamat situs <code>namagerai.geraimitra.com</code> muncul otomatis dan bisa diganti lewat ${b("Ubah")}.`),
          s(`Isi ${b("WhatsApp gerai")} dan ${b("Email untuk akun Mengantar")}. Pakai email yang benar-benar Anda pegang.`),
          s(`Tekan ${b("Lanjut ke Titik Jemput")}. Layar berpindah ke formulir alamat toko.`),
        ],
        shot: shot("daftar-4-gerai", "Formulir pendaftaran langkah 1: nama gerai, WhatsApp gerai, email akun Mengantar, dan tombol lanjut", "Alamat situs gerai muncul otomatis di bawah nama gerai."),
      },
      {
        title: "Titik Jemput Kurir",
        steps: [
          s(`Ketik minimal 3 huruf di ${b("Kecamatan")}, lalu pilih kecamatan toko dari daftar.`),
          s(`Pilih ${b("Kelurahan / desa")}. Kode pos terisi otomatis (pakai ${b("Ubah kode pos")} bila berbeda).`),
          s(`Isi ${b("Alamat lengkap titik jemput")}, ${b("Nama kontak jemput")}, dan ${b("HP kontak jemput")}.`),
          s(`Centang persetujuan, lalu tekan ${b("Lanjut ke Akun")}. Layar akun pemilik terbuka.`),
        ],
        shot: shot("daftar-5-titik-jemput", "Formulir pendaftaran langkah 2: Kecamatan, Kelurahan, alamat titik jemput, kontak jemput, dan tombol lanjut", "Alamat ini yang didatangi kurir saat menjemput paket."),
      },
      {
        title: "Akun Pemilik",
        steps: [
          s(`Periksa email pemilik (tekan ${b("Ganti")} bila ingin email lain) dan ${b("Nama lengkap")}.`),
          s(`Buat ${b("Kata sandi")} minimal 8 karakter, lalu catat di tempat aman.`),
          s(`Tekan ${b("Kirim Kode")}. Kode 6 angka dikirim ke email tersebut.`),
        ],
        shot: shot("daftar-3-akun", "Formulir pendaftaran langkah 3: email, nama lengkap, kata sandi, dan tombol Kirim Kode", "Email dan kata sandi ini dipakai untuk masuk ke aplikasi."),
      },
      {
        title: "Verifikasi Email",
        steps: [
          s(`Buka email, salin kodenya, lalu tempel di kolom ${b("Kode verifikasi")}.`),
          s(`Tekan ${b("Verifikasi & Daftarkan")}. Pendaftaran dikirim dan akun diaktifkan.`),
        ],
        shot: shot("daftar-2-kode", "Formulir pendaftaran: kolom kode verifikasi 6 angka dan tombol Verifikasi & Daftarkan", "Isian sebelumnya tetap tersimpan selama Anda membuka email."),
      },
      {
        title: "Gerai Aktif",
        steps: [
          s(`Tekan ${b("Masuk ke Beranda")} dari halaman ${b("Status Pendaftaran")}. Email konfirmasi juga masuk ke kotak surat Anda.`),
        ],
        shot: shot("daftar-6-status", "Halaman Status Pendaftaran setelah formulir dikirim: gerai aktif", "Gerai langsung aktif setelah kode verifikasi benar."),
      },
    ],
    tips: [
      "Kode tidak masuk? Cek folder Spam atau Promosi. Tombol Kirim ulang aktif setelah 30 detik.",
      "Kecamatan tidak muncul? Ketik 3 huruf pertama lalu pilih dari daftar.",
      "Pengajuan diminta diperbaiki? Masuk lagi lalu tekan Perbaiki pengajuan. Isian lama tetap tersimpan.",
    ],
  },
  {
    id: "aktifkan-mengantar",
    nav: "Aktifkan Mengantar",
    ask: "Cara aktifkan akun Mengantar dan verifikasi",
    menu: "Aktifkan akun Mengantar",
    titleStem: "Cara Aktifkan Akun Mengantar dan Verifikasi Gerai",
    description: "Cara aktifkan akun Mengantar: buat kata sandi lewat Lupa Password, kirim data verifikasi identitas, lalu tekan Periksa Akun agar dashboard Anda terbuka.",
    title: "Cara Aktifkan Akun Mengantar",
    who: "Pemilik",
    intro: "Layar ini tampil saat pertama masuk. Resi, saldo, dan pencairan COD memakai akun Mengantar gerai Anda.",
    synonyms: ["kyc", "verifikasi akun", "verifikasi identitas", "password mengantar", "sandi mengantar", "lupa password", "dashboard terkunci", "tidak bisa masuk mengantar"],
    need: ["Email akun Mengantar yang diisi saat mendaftar", "Data identitas pemilik"],
    parts: [
      {
        steps: [
          s(`Tekan ${b("Buka Mengantar")}, lalu ${b("Lupa Password")} di halaman masuknya. Isi email yang tertulis di layar.`),
          s(`Buka tautan di email dan buat kata sandi. Setelah bisa masuk, centang ${b("Saya sudah bisa masuk ke Mengantar")}.`),
          s(`Lengkapi verifikasi identitas di akun Mengantar. Setelah dikirim, centang ${b("Data verifikasi sudah saya kirim")}.`),
          s(`Tekan ${b("Periksa Akun")}. Dashboard terbuka setelah Mengantar membenarkan kedua langkah.`),
        ],
        shot: shot("aktif-1-mengantar", "Layar Aktifkan akun Mengantar: tombol Buka Mengantar, dua kotak centang, dan tombol Periksa Akun", "Kata sandi GeraiExpress tidak berlaku di Mengantar."),
      },
    ],
    tips: [
      "Tautan di email berlaku sekitar 30 menit. Tidak masuk? Cek folder Spam atau Promosi.",
      "Kata sandi Mengantar minimal 8 karakter: huruf besar, huruf kecil, dan angka.",
      "Verifikasi cukup sudah dikirim. Anda tidak perlu menunggu disetujui untuk membuka dashboard.",
      "Muncul “Nanti, buka dashboard”? Tombol itu membuka dashboard sampai hari berganti.",
      "Email salah? Tekan Email salah atau butuh bantuan di layar itu.",
    ],
  },
  {
    id: "persiapan",
    nav: "Persiapan pertama",
    ask: "Apa saja yang disiapkan setelah gerai aktif",
    menu: "Pengaturan",
    titleStem: "Persiapan Loket Paket: Saldo, Printer Label, Kasir",
    description: "Persiapan loket paket setelah gerai aktif: atur profil gerai, pin lokasi jemput, saldo Mengantar, printer label, ketebalan cetak, dan akun kasir.",
    title: "Persiapan Loket Setelah Gerai Aktif",
    who: "Pemilik",
    intro: "Atur profil toko, saldo Mengantar, printer label, dan akun kasir sebelum paket pertama masuk.",
    synonyms: ["setup", "awal", "printer", "undang kasir", "saldo mengantar", "data usaha", "npwp", "nib", "api", "mcp", "pin peta"],
    parts: [
      {
        title: "Profil Gerai dan Titik Jemput",
        steps: [
          s(`Buka ${b("Pengaturan › Profil Gerai")}. Unggah ${b("Logo gerai")} dan isi ${b("Jam buka")} bila perlu.`),
          s(`Tekan ${b("Pakai lokasi saya")} saat di toko atau geser pin peta, lalu tekan ${b("Simpan")}.`),
        ],
        shot: shot("siap-0-profil", "Halaman Profil Gerai: logo, jam buka, tombol Pakai lokasi saya, dan peta titik jemput", "Pin peta membantu kurir menemukan toko tanpa salah alamat."),
      },
      {
        title: "Akun Mengantar dan Saldo Ongkir",
        steps: [
          s(`Buka ${b("Pengaturan › Mengantar")}. Tulisan ${b("Status otomatis aktif")}, ${b("Webhook aktif")}, atau ${b("Sinkron otomatis aktif")} berarti gerai sudah terhubung; status kiriman diperbarui otomatis.`),
          s(`Tekan ${b("Buka Mengantar")}. Pertama kali masuk, pakai ${b("Lupa Password")} dengan email akun Mengantar Anda.`),
          s(`Isi saldo di Mengantar. Saldo terpotong setiap kali resi Non-COD terbit.`),
        ],
        shot: shot("siap-1-mengantar", "Halaman Pengaturan Mengantar: status Sinkron otomatis aktif dan tombol Buka Mengantar", "Koneksi ke Mengantar dan tautan untuk isi saldo."),
      },
      {
        title: "Printer Label",
        steps: [
          s(`Buka ${b("Pengaturan › Printer & Struk")}.`),
          s(`Pilih ${b("Format label bawaan")} sesuai kertas printer. Jika ragu, pilih ${b("10×15 · Paket + Bukti")}.`),
          s(`Tekan ${b("Cetak Uji Contoh")}. Ini memakai data contoh dan tidak memotong saldo.`),
        ],
        shot: shot("siap-3-printer", "Halaman Printer & Struk: pilihan format label bawaan, pratinjau label, dan tombol Cetak Uji Contoh", "Pratinjau berubah mengikuti format kertas yang dipilih."),
      },
      {
        title: "Ketebalan Cetak di Perangkat Ini",
        steps: [
          s(`Bila barcode tampak pudar, ubah ${b("Ketebalan cetak")} ke ${b("Tebal")}. Setelan ini langsung tersimpan untuk perangkat ini.`),
        ],
        shot: shot("siap-4-tebal", "Kartu Printer di perangkat ini dengan pilihan ketebalan cetak Normal dan Tebal", "Pilihan Tebal membuat garis barcode lebih pekat saat dipindai."),
      },
      {
        title: "Mengundang Kasir dan Izin COD",
        steps: [
          s(`Buka ${b("Pengaturan › Anggota")}.`),
          s(`Ketik email kasir di ${b("Undang kasir")}, lalu tekan ${b("Kirim Undangan")}. Undangan berlaku 7 hari.`),
          s(`Nyalakan ${b("Kasir boleh bayar COD")} bila kasir diizinkan mencairkan dana COD ke pengirim.`),
        ],
        shot: shot("siap-2-anggota", "Halaman Anggota: daftar anggota, formulir undang kasir, dan izin kasir bayar COD", "Kasir memakai akun sendiri tanpa membagikan kata sandi pemilik."),
      },
    ],
    tips: [
      "Perlu mencatat badan usaha, NIB, atau NPWP? Isi di Pengaturan › Data Usaha. Semua isian opsional dan hanya catatan gerai, belum dipakai untuk faktur.",
      "Ingin mengatur kurir aktif atau jam jemput? Buka panduan Pengaturan › Ekspedisi Aktif (bisa memilih Jam jemput utama atau Secepatnya).",
      "Status diskon mitra tampil di Pengaturan › Ekspedisi Aktif (hanya pemilik). Tulisan “sesuai” berarti sudah berlaku; “menunggu penyesuaian” berarti sedang diterapkan tim Mengantar.",
      "Menghubungkan toko online lewat Pengaturan › API & MCP? Menu ini mati dari awal; gerai perlu minta diaktifkan dulu lewat menu Bantuan. Setelah aktif, isi Kata sandi GeraiExpress Anda sebelum menekan Buat Kunci. Kuncinya hanya tampil sekali, jadi simpan di tempat aman.",
      "Kasir berhenti bekerja? Buka Pengaturan › Anggota, lalu tekan Cabut Akses di sebelah namanya.",
      "Di komputer, samakan ukuran kertas di driver printer dengan label (misalnya 100×150 mm) dan skala cetak 100%.",
    ],
  },
  {
    id: "mengenal",
    nav: "Mengenal layar",
    ask: "Di mana letak menu utama di layar",
    menu: "Beranda",
    titleStem: "Mengenal Menu Kasir, Cari Cepat, dan Ukuran Teks",
    description: "Mengenal menu kasir di HP dan komputer: Buat Kiriman, Cek Ongkir & Resi, Kiriman, pencarian cepat, dan Ukuran Teks di Beranda GeraiExpress.",
    title: "Mengenal Menu Kasir di HP dan Komputer",
    who: "Pemilik & Kasir",
    intro: "Setelah masuk, Beranda menampilkan jalan pintas kerja harian di komputer dan di HP.",
    synonyms: ["beranda", "menu", "huruf besar", "ukuran teks", "zoom", "cari cepat", "tampilan"],
    parts: [
      {
        title: "Empat Bagian yang Paling Sering Dipakai",
        steps: [
          s(`${b("Buat Kiriman")}: mulai transaksi baru. Di komputer ada di kiri (di atasnya ${b("Pindai QR")}); di HP tombol ${b("Buat")}.`),
          s(`${b("Cek Ongkir & Resi")}: cek tarif tanpa buat kiriman, atau lacak resi cepat.`),
          s(`${b("Kiriman")}: daftar semua paket, cetak massal, pickup, retur, dan klaim.`),
          s(`${b("Perlu dikerjakan")}: daftar pengingat harian, seperti paket belum dibayar atau menunggu kurir.`),
        ],
        shot: shot("mulai-dashboard", "Beranda kasir dengan penanda Buat Kiriman, Cek Ongkir & Resi, Kiriman, dan Perlu dikerjakan", "Di HP, menu lain ada di tombol Menu pojok kanan bawah."),
      },
      {
        title: "Cari Cepat dan Memperbesar Tulisan",
        steps: [
          s(`Pakai kotak ${b("Cari menu, INV, resi, atau HP…")} di atas (ikon kaca pembesar di HP) untuk lompat ke menu atau paket.`),
          s(`Huruf terasa kecil? Ketuk profil di kanan atas, lalu pilih ${b("Ukuran Teks")} (${b("Normal (100%)")}, ${b("Besar (112%)")}, atau ${b("Sangat Besar (125%)")}).`),
        ],
        shot: shot("mengenal-2-akun", "Bilah atas dan menu akun dengan kolom cari cepat serta pilihan Ukuran Teks 100, 112, dan 125 persen", "Tersedia juga tautan Halaman Publik Gerai dan Panduan."),
      },
    ],
    tips: [
      "Di akun pemilik, Beranda juga memuat ringkasan harian, grafik kiriman, dan menu Keuangan.",
      "Masuk tanpa kata sandi? Di halaman Masuk tekan Masuk dengan Kode Email, isi email, lalu tekan Kirim Kode. Ketik kode 8 angka dari email (berlaku 10 menit). Jangan bagikan kode itu.",
      "Lupa kata sandi? Tekan Lupa kata sandi di halaman Masuk lalu ikuti tautan di email.",
    ],
  },
  {
    id: "cek-ongkir",
    nav: "Cek ongkir",
    ask: "Berapa ongkir ke kota tujuan",
    menu: "Cek Ongkir & Resi › Cek Ongkir",
    titleStem: "Cara Cek Ongkir Banyak Ekspedisi untuk Pelanggan",
    description: "Cara cek ongkir banyak ekspedisi untuk pelanggan: bandingkan tarif reguler atau kargo dari yang termurah tanpa membuat kiriman, termasuk ukuran P×L×T.",
    title: "Cara Cek Ongkir untuk Pelanggan",
    who: "Kasir",
    intro: "Jawab pertanyaan harga dari pelanggan dengan cepat sebelum mencatat data pengirim dan penerima.",
    synonyms: ["ongkir", "tarif", "harga kirim", "kargo", "berat volume", "ekspedisi termurah", "biaya kirim"],
    need: ["Kecamatan tujuan", "Berat paket hasil timbangan"],
    parts: [
      {
        title: "Cari Kecamatan Tujuan",
        steps: [
          s(`Buka ${b("Cek Ongkir & Resi › Cek Ongkir")}. Ketik minimal 3 huruf nama kecamatan di ${b("Kecamatan tujuan")}.`),
          s(`Pilih kecamatan dari daftar. Perhatikan kota dan provinsinya agar tidak salah tujuan.`),
        ],
        shot: shot("ongkir-1-kecamatan", "Halaman Cek Ongkir: kolom kecamatan tujuan dan daftar hasil pencarian wilayah", "Pilih kecamatan beserta kota dan provinsinya dari daftar."),
      },
      {
        title: "Bandingkan dan Lanjut Kirim",
        steps: [
          s(`Lihat urutan tarif dari yang termurah. Tanda ${b("Termurah")} dan ${b("Tercepat")} membantu pelanggan memilih.`),
          s(`Pelanggan setuju? Tekan ${b("Buat Kiriman")} pada ekspedisi pilihan. Data tujuan dan berat langsung terisi.`),
        ],
        shot: shot("ongkir-2-hasil", "Hasil cek ongkir: daftar ekspedisi dengan tarif publik, tanda Termurah dan Tercepat, serta tombol Buat Kiriman", "Untuk paket 5 kg ke atas (Non-COD), tab Kargo ≥ 5 kg terbuka otomatis."),
      },
    ],
    tips: [
      "Paket ringan tapi besar (bantal, boneka)? Buka + Ukuran P×L×T, Packing & Opsi Lain lalu isi ukurannya.",
      "Paket berisi baterai, cairan, atau parfum? Centang Barang berbahaya (DG)—hanya SiCepat & iDexpress yang tampil.",
      "Ada ekspedisi yang butuh Nilai barang sebelum menampilkan tarif; keterangannya tertulis di barisnya.",
    ],
  },
  {
    id: "kirim",
    nav: "Kirim paket",
    ask: "Cara buat kiriman baru sampai resi keluar",
    menu: "Buat Kiriman › Kiriman Satuan",
    titleStem: "Cara Kirim Paket dan Cetak Resi di Loket Gerai",
    description: "Cara kirim paket dan cetak resi Non-COD di loket: pilih pengirim dan penerima, isi berat paket, pilih ekspedisi, catat pembayaran, hingga resi terbit.",
    title: "Cara Kirim Paket dan Cetak Resi",
    who: "Kasir",
    intro: "Alur utama di meja loket dari pelanggan datang sampai label tertempel di paket.",
    synonyms: ["kirim paket", "resi", "nota", "struk", "non-cod", "awb", "buat order", "draf qr", "barang berbahaya"],
    need: ["Nama dan HP pengirim", "Nama, HP, dan alamat penerima", "Berat paket hasil timbangan"],
    parts: [
      {
        title: "Pengirim dan Penerima",
        steps: [
          s(`Tekan ${b("Buat Kiriman")}. Pilih pengirim di kotak ${b("Pengirim")}, atau tekan ${b("Pengirim Baru")}.`),
          s(`Pilih penerima di kotak ${b("Penerima")}, atau tekan ${b("Penerima Baru")}. Mau cek tarif dulu? Tekan ${b("Cek ongkir tanpa penerima")}.`),
        ],
        shot: shot("kirim-1-pengirim-penerima", "Layar Kiriman Satuan: pilihan pengirim dan penerima di meja kasir", "Ketik nama atau nomor HP untuk mencari pelanggan lama."),
      },
      {
        title: "Detail Paket",
        steps: [
          s(`Pilih ${b("Non-COD")} bila ongkir dibayar pelanggan di loket.`),
          s(`Isi berat atau pakai tombol cepat (${b("500 g")}, ${b("1 kg")}, ${b("2 kg")}, ${b("5 kg")}, ${b("10 kg")}).`),
          s(`Tulis ${b("Isi paket")} dengan jujur beserta jumlahnya. Opsi packing dan ukuran ada di ${b("+ Ukuran P×L×T, Packing & Opsi Lain")}.`),
        ],
        shot: shot("kirim-2-detail-paket", "Kotak Detail Paket: pilihan Non-COD, COD Barang, COD Ongkir, berat paket, dan isi paket", "Berat bisa diisi dalam gram atau kilogram."),
      },
      {
        title: "Pilih Ekspedisi",
        steps: [
          s(`Ketuk baris ekspedisi yang dipilih pelanggan (atau tombol ${b("Pilih")} di komputer). Baris terpilih berwarna biru.`),
        ],
        shot: shot("kirim-3-pilih-ekspedisi", "Kotak Pilihan Ekspedisi: daftar kurir dengan estimasi tiba dan tarif publik", "Ongkir dihitung otomatis mengikuti tujuan dan berat."),
      },
      {
        title: "Bayar dan Terbitkan Resi",
        steps: [
          s(`Pilih cara bayar: ${b("QRIS gerai")}, ${b("Tunai")}, ${b("Transfer")}, atau ${b("Bayar nanti")}.`),
          s(`Bila tunai, isi ${b("Uang diterima")} atau tekan ${b("Uang pas")}. Kembalian tampil otomatis.`),
          s(`Centang ${b("Isi paket bukan barang terlarang atau berbahaya")} setelah bertanya ke pelanggan.`),
          s(`Tekan ${b("Tandai Lunas & Cetak")} (di komputer tampil beserta nominal). Resi diproses ke ekspedisi.`),
        ],
        shot: shot("kirim-4-bayar", "Kotak Ringkasan & Pembayaran: total bayar, cara bayar Tunai, uang diterima, kembalian, dan tombol utama", "Angka di tombol sama dengan yang ditagih ke pelanggan."),
      },
      {
        title: "Resi Terbit",
        steps: [
          s(`Nomor resi muncul di layar. Tekan ${b("Salin Resi")} atau ${b("Kirim Bukti via WA")} bila ingin dikirim lewat WhatsApp.`),
          s(`Jendela cetak terbuka otomatis; jika tertutup, tekan ${b("Cetak Label")}. Tempel label lalu serahkan bukti kirim.`),
        ],
        shot: shot("kirim-5-resi-terbit", "Layar setelah resi terbit: kembalian, nomor resi, tombol Salin Resi, status Lunas, dan tombol Cetak Label", "Resi terbit dalam beberapa detik."),
      },
      {
        title: "Pelanggan Mengisi dari Rumah",
        steps: [
          s(`Kode QR tidak terbaca? Buka ${b("Kiriman")} lalu tab ${b("Draf QR")}, lalu tekan ${b("Proses di Loket")}.`),
        ],
      },
    ],
    tips: [
      "Tombol utama tidak aktif? Cek pengirim, penerima, ekspedisi, isi paket, uang diterima (tunai), dan centang barang terlarang.",
      "Muncul “Menunggu saldo”? Saldo Mengantar kurang (hanya Non-COD). Kiriman sudah tersimpan; lihat panduan Lunasi & batalkan.",
      "Untuk Non-COD, isi Nilai barang sesuai harga barang. Nilai ini menjadi dasar penggantian Mengantar bila paket hilang atau rusak, tanpa biaya tambahan. Wajib untuk Anteraja, Pos, dan SPX.",
      "Pelanggan belum bayar? Pilih Bayar nanti agar muncul di pengingat Beranda.",
    ],
  },
  {
    id: "cod",
    nav: "Kirim & cairkan COD",
    ask: "Cara kirim paket COD dan mencairkan dananya",
    menu: "Kiriman Satuan › COD Barang",
    titleStem: "Cara Kirim Paket COD dan Cairkan Uang ke Pengirim",
    description: "Cara kirim paket COD Barang atau COD Ongkir: konfirmasi tagihan kurir dan estimasi cair ke pelanggan, lalu catat pencairan dana COD ke pengirim.",
    title: "Cara Kirim Paket COD dan Cairkan Uangnya",
    who: "Pemilik & Kasir",
    intro: "Pembeli membayar ke kurir saat paket tiba. Setelah dana masuk ke saldo Mengantar, cairkan hak penjual dari detail kiriman.",
    synonyms: ["cod", "bayar di tempat", "pencairan", "uang cod", "utang cod", "cod ongkir", "tagihan kurir", "resi tidak keluar"],
    need: ["WhatsApp pengirim sudah terverifikasi", "Harga barang COD minimal Rp 10.000"],
    parts: [
      {
        title: "Isi Data COD",
        steps: [
          s(`Di Detail Paket, pilih ${b("COD Barang")}.`),
          s(`Isi ${b("Harga barang (COD)")} sesuai harga jual pelanggan.`),
          s(`Pilih penanggung ${b("Biaya COD")}: ${b("Dibayar penerima")}, ${b("Dipotong pengirim")}, atau ${b("COD all-in")}.`),
        ],
        shot: shot("cod-1-harga-barang", "Kotak Detail Paket COD: pilihan COD Barang, harga barang COD, dan penanggung biaya COD", "Tiga isian pembeda antara COD dan kiriman biasa."),
      },
      {
        title: "Konfirmasi Angka ke Pelanggan",
        steps: [
          s(`Periksa ${b("Ditagih kurir ke penerima")} dan ${b("Estimasi cair ke pengirim")}.`),
          s(`Bacakan kedua angka tersebut ke pelanggan, lalu tekan ${b("Simpan & Cetak")}.`),
        ],
        shot: shot("cod-2-ringkasan", "Ringkasan kiriman COD: tagihan kurir ke penerima, estimasi cair ke pengirim, dan bayar di loket Rp 0", "Ongkir tidak dibayar di loket kecuali ada biaya packing."),
      },
      {
        title: "Cairkan Dana COD ke Pengirim",
        steps: [
          s(`Setelah paket terkirim dan dana masuk saldo Mengantar, buka detail INV dan lihat ${b("Hak COD pengirim")}.`),
          s(`Isi ${b("Nominal pencairan")} lalu pilih ${b("Tunai")} atau ${b("Transfer")}.`),
          s(`Tekan ${b("Cairkan ke Pengirim")}. Riwayat pembayaran langsung tercatat.`),
        ],
        shot: shot("cod-3-cairkan", "Detail kiriman COD: Hak COD pengirim, kolom nominal pencairan, cara bayar, dan tombol Cairkan ke Pengirim", "Pencairan tercatat rapi di riwayat kiriman."),
      },
      {
        title: "Cek COD yang Belum Dibayarkan",
        steps: [
          s(`Pemilik membuka ${b("Keuangan")}, lalu menekan ${b("Lihat daftar")} di bawah ${b("Utang COD ke pengirim")}. Daftar ${b("Belum dibayarkan ke pengirim")} urut dari yang terlama.`),
        ],
      },
    ],
    tips: [
      "Tanda “Retur atau hilang, periksa dulu” berarti jangan serahkan uang COD sebelum kondisi paket diperiksa.",
      "Pemilik dapat mencairkan lebih dulu dengan menekan Bayar Lebih Dulu, mengisi Alasan bayar sebelum cair, lalu menekan Cairkan ke Pengirim. Untuk mengizinkan kasir membayar COD yang sudah cair, aktifkan Kasir boleh bayar COD di Pengaturan › Anggota.",
      "Cek lencana riwayat COD di bawah nama penerima (Aman, Waspada, atau Risiko tinggi) sebelum mencetak resi.",
      "COD Ongkir hanya menagih ongkir ke pembeli. Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir. Untuk barang berharga, pilih Non-COD dan isi Nilai barang.",
    ],
  },
  {
    id: "cod-fiktif",
    nav: "Kenali COD fiktif",
    ask: "Tanda paket COD fiktif atau mencurigakan",
    menu: "Kiriman Satuan › COD",
    titleStem: "Ciri Order COD Fiktif dan Cara Memeriksanya",
    description: "Ciri order COD fiktif yang perlu Anda periksa sebelum resi terbit agar akun Mengantar gerai tidak terkena peninjauan atau penahanan dana 90 hari.",
    title: "Ciri Order COD Fiktif",
    who: "Pemilik & Kasir",
    intro: "Kiriman memakai akun Mengantar gerai, sehingga order COD fiktif dari pengirim dapat berdampak pada akun gerai.",
    synonyms: ["fraud", "penipuan", "fiktif", "cod palsu", "tahan dana", "90 hari"],
    parts: [
      {
        steps: [
          s("Untuk pengirim baru, minta lihat bukti pesanan. Cocokkan penerima, isi paket, dan harga COD."),
          s("Waspadai barang yang tidak dipesan, banyak nomor salah, minta resi tanpa paket, atau pencairan tunai lewat COD."),
          s("Periksa lencana riwayat COD penerima. Lencana itu pengingat untuk cek ulang, bukan bukti penipuan."),
          s("Jika masih ragu, tahan penerbitan resi lalu lapor ke pemilik gerai."),
        ],
      },
    ],
    tips: [
      "Menurut Mengantar, akun yang terbukti melanggar dapat ditinjau 90 hari. Dana yang tertahan tidak bisa ditarik selama peninjauan.",
      "Tanyakan dengan sopan. Pengirim jujur biasanya mudah menunjukkan bukti pesanan.",
    ],
    source: { href: "https://help.mengantar.com/id/articles/14715377-kenali-aktivitas-fraud-dan-penyalahgunaan-layanan-mengantar", title: "Kenali Aktivitas Fraud dan Penyalahgunaan Layanan Mengantar", readOn: "25 Desember 2026" },
  },
  {
    id: "pengirim-baru",
    nav: "Pengirim baru",
    ask: "Cara tambah pengirim baru dan verifikasi WA",
    menu: "Kiriman Satuan › Pengirim Baru",
    titleStem: "Cara Tambah Pengirim Baru dan Verifikasi WhatsApp",
    description: "Cara tambah pengirim baru di loket: pilih mode Umum atau Dropship, simpan kontak sekali saja, lalu verifikasi WhatsApp yang wajib untuk COD.",
    title: "Cara Tambah Pengirim Baru",
    who: "Kasir",
    intro: "Pelanggan baru cukup didata satu kali. Kunjungan berikutnya tinggal dipilih dari daftar.",
    synonyms: ["pengirim", "customer baru", "verifikasi wa", "dropship", "whatsapp", "pelanggan baru"],
    parts: [
      {
        title: "Buka Formulir Pengirim",
        steps: [
          s(`Buka ${b("Buat Kiriman › Kiriman Satuan")}, lalu tekan ${b("Pengirim Baru")} di kartu Pengirim.`),
        ],
        shot: shot("kontak-0-buka-pengirim", "Kartu Pengirim di Kiriman Satuan dengan tombol Pengirim Baru", "Pelanggan lama cukup dipilih dari daftar di bawahnya."),
      },
      {
        title: "Isi dan Simpan",
        steps: [
          s(`Pilih ${b("Umum")}, atau ${b("Dropship")} (nama toko hanya tercetak di label bila fitur ini sudah aktif untuk gerai Anda dan dinyalakan di ${b("Pengaturan › Label & Privasi")}). Isi ${b("Nama pengirim")} (${b("Nama pengirim asli")} untuk Dropship).`),
          s(`Isi ${b("Nomor WhatsApp")} pengirim yang aktif.`),
          s(`Tekan ${b("Simpan")} (di HP: ${b("Simpan & pakai")}). Alamat pengirim bersifat opsional.`),
        ],
        shot: shot("kontak-1-pengirim-baru", "Formulir pengirim baru: pilihan Umum atau Dropship, nama pengirim, nomor WhatsApp, dan tombol Simpan", "Di komputer terbuka sebagai jendela; di HP terbuka di dalam kartu."),
      },
      {
        title: "Verifikasi WhatsApp Pengirim (Wajib untuk COD)",
        steps: [
          s(`Tekan ${b("Kirim pesan uji")} di bawah nama pengirim, lalu kirim pesan WhatsApp yang terbuka.`),
          s(`Setelah pengirim memastikan pesan masuk, tekan ${b("Pengirim sudah menerima")}.`),
        ],
        shot: shot("kontak-2-verifikasi", "Kartu pengirim dengan tombol Kirim pesan uji dan Pengirim sudah menerima untuk verifikasi WhatsApp", "Verifikasi cukup satu kali untuk tiap nomor WhatsApp pengirim."),
      },
    ],
    tips: [
      "Tanda WhatsApp terverifikasi di loket langsung aktif setelah konfirmasi.",
      "Ubah nomor HP atau lihat riwayat paket di Kontak › Data Pengirim.",
    ],
  },
  {
    id: "penerima-baru",
    nav: "Penerima baru",
    ask: "Cara tambah penerima baru dan alamatnya",
    menu: "Kiriman Satuan › Penerima Baru",
    titleStem: "Cara Tambah Penerima Baru dan Isi Alamat Paket",
    description: "Tambah penerima baru di loket: isi nama dan nomor HP, pilih kecamatan dan kelurahan, kode pos terisi otomatis, lalu tulis alamat lengkapnya.",
    title: "Cara Tambah Penerima Baru",
    who: "Kasir",
    intro: "Alamat yang lengkap membuat paket tidak salah tujuan. Penerima tersimpan untuk kiriman berikutnya.",
    synonyms: ["penerima", "alamat tujuan", "alamat pembeli", "kecamatan", "kelurahan", "kode pos", "pembeli baru"],
    need: ["Nama dan nomor HP penerima", "Kecamatan, kelurahan, dan alamat jalan"],
    parts: [
      {
        title: "Buka Formulir Penerima",
        steps: [
          s(`Buka ${b("Buat Kiriman › Kiriman Satuan")}, lalu tekan ${b("Penerima Baru")} di kartu Penerima.`),
        ],
        shot: shot("penerima-0-buka", "Kartu Penerima di Kiriman Satuan dengan tombol Penerima Baru", "Penerima lama cukup dipilih dari daftar di bawahnya."),
      },
      {
        title: "Isi dan Simpan",
        steps: [
          s(`Isi ${b("Nama penerima")} dan ${b("Nomor HP penerima")}.`),
          s(`Ketik ${b("Kecamatan")}, pilih dari daftar, lalu pilih ${b("Kelurahan / desa")}. Kode pos terisi otomatis.`),
          s(`Tulis ${b("Alamat lengkap")}: nama jalan, nomor rumah, dan RT/RW. Isi ${b("Patokan")} bila ada.`),
          s(`Tekan ${b("Simpan")} (di HP: ${b("Simpan & pakai")}). Penerima langsung terpilih untuk kiriman ini.`),
        ],
        shot: shot("penerima-0-formulir", "Formulir penerima baru: nama, nomor HP, kecamatan, kelurahan, alamat lengkap, dan tombol Simpan", "Di komputer terbuka sebagai jendela; di HP terbuka di dalam kartu."),
      },
    ],
    tips: [
      "Kecamatan tidak muncul? Ketik minimal 3 huruf, lalu cocokkan kota dan provinsinya.",
      "Kode pos berbeda? Tekan Ubah kode pos.",
      "Ubah data atau lihat riwayat paket di Kontak › Data Penerima.",
    ],
  },
  {
    id: "massal",
    nav: "Paket massal",
    ask: "Cara kirim banyak paket dari satu pengirim",
    menu: "Buat Kiriman › Paket Massal",
    titleStem: "Cara Kirim Banyak Paket Sekaligus, Ketik atau Excel",
    description: "Cara kirim banyak paket sekaligus dari satu pengirim: ketik manual di layar atau unggah berkas Excel dan CSV hingga 200 baris.",
    title: "Cara Kirim Banyak Paket Sekaligus",
    who: "Kasir",
    intro: "Satu pengirim dan satu ekspedisi untuk banyak penerima. Anda bisa mengetik langsung di layar atau mengunggah berkas Excel/CSV.",
    synonyms: ["bulk", "banyak paket", "excel", "csv", "unggah", "massal", "template", "manual", "online shop"],
    need: ["Untuk unggah berkas: Excel (.xlsx) atau CSV, maksimal 200 baris dan 1 MB"],
    parts: [
      {
        title: "Pilih Pengirim, Ekspedisi, dan Mode COD",
        steps: [
          s(`Buka ${b("Buat Kiriman › Paket Massal")}. Pilih pengirim (atau tekan ${b("Pengirim Baru")}).`),
          s(`Pilih satu ekspedisi (${b("Reguler")} atau ${b("Kargo ≥ 5 kg (Non-COD)")}) dan mode COD untuk seluruh baris.`),
        ],
        shot: shot("massal-1-layanan", "Halaman Paket Massal bagian atas: pilihan pengirim, daftar ekspedisi, dan pilihan mode COD", "Semua paket dalam satu batch memakai pengirim dan ekspedisi ini."),
      },
      {
        title: "Cara 1: Ketik Manual (Beberapa Paket)",
        steps: [
          s(`Isi langsung nama penerima, nomor HP, alamat, dan isi paket pada baris pertama.`),
          s(`Tekan ${b("Tambah Baris")} untuk paket berikutnya, lalu lanjut tekan ${b("Periksa Baris")} di bagian bawah.`),
        ],
        shot: shot("massal-3-manual", "Formulir Paket Massal dengan satu baris penerima terisi manual dan tombol Tambah Baris", "Cocok untuk 2–5 paket tanpa membuat berkas Excel dulu."),
      },
      {
        title: "Cara 2: Unggah Berkas Excel atau CSV",
        steps: [
          s(`Tekan ${b("Unggah Excel/CSV")} (atau ${b("Unduh Template")} bila pelanggan belum punya formatnya).`),
          s(`Tekan ${b("Periksa Baris")}. Perbaiki baris yang ditandai kurang lengkap, lalu bayar sekali dan cetak lewat ${b("Cetak Resi Massal")}.`),
        ],
        shot: shot("massal-2-berkas", "Bagian Daftar paket di Paket Massal: tombol Unggah Excel/CSV, Unduh Template, dan Periksa Baris", "Berkas Excel dibaca dari lembar (sheet) pertama saja."),
      },
    ],
    tips: [
      "Saat memilih Non-COD dan mengunggah berkas Excel/CSV, baris yang tetap berisi nominal COD dikirim sebagai COD (biaya dibayar penerima). Untuk isian manual, mode Non-COD mematikan kolom COD.",
      "Riwayat pengiriman massal tersimpan di Kiriman › Riwayat Massal.",
    ],
  },
  {
    id: "cetak",
    nav: "Cetak label",
    ask: "Cara cetak ulang label atau ganti ukuran kertas",
    menu: "Detail Kiriman › Cetak Label",
    titleStem: "Cara Cetak Ulang Label Resi 10×15 dan Thermal 58 mm",
    description: "Cara cetak ulang label resi: pilih format 10×15, 10×10, atau roll thermal 58 mm, periksa pratinjau, cetak lewat sistem atau Bluetooth, dan unduh PDF.",
    title: "Cara Cetak Ulang Label Resi",
    who: "Kasir",
    intro: "Atur ukuran kertas dan cetak label dari jendela Pratinjau & Atur Cetak setelah resi terbit atau dari detail INV.",
    synonyms: ["print", "thermal", "58 mm", "10x15", "10x10", "label sobek", "cetak ulang", "struk", "pdf", "bluetooth"],
    parts: [
      {
        steps: [
          s(`Periksa ukuran kertas di bagian atas. Jika berbeda dengan kertas di printer, tekan ${b("Ganti kertas")} lalu pilih ${b("10×15 · Paket + Bukti")}, ${b("10×10 · Paket saja")}, ${b("10×15 · Paket saja")}, atau ${b("Roll 58 mm")}.`),
          s(`Periksa nama penerima, kota tujuan, dan tulisan ${b("NON-COD")} atau ${b("COD")} di pratinjau.`),
          s(`Tekan ${b("Cetak")} (roll 58 mm: ${b("Cetak Bluetooth")} atau ${b("Cetak lewat Sistem")}), atau pakai ${b("Buka PDF")} dan ${b("Unduh PDF")}.`),
        ],
        shot: shot("cetak-1-laci", "Jendela Pratinjau & Atur Cetak: ukuran kertas, tombol Cetak, Buka PDF, dan Unduh PDF, serta pratinjau label", "Pratinjau menampilkan isi label persis seperti hasil cetak."),
      },
    ],
    tips: [
      "Saat cetak ulang label yang rusak, tulis alasan singkat (misalnya “label sobek”) agar tidak tertukar.",
      "Hasil cetak terpotong? Samakan ukuran kertas di driver printer dan pilih skala 100% tanpa tepi.",
      "Mau cetak banyak label sekaligus? Buka panduan Cetak Resi Massal.",
    ],
  },
  {
    id: "cetak-massal",
    nav: "Cetak resi massal",
    ask: "Cara cetak banyak resi sekaligus dalam satu PDF",
    menu: "Kiriman › Cetak Resi Massal",
    titleStem: "Cara Cetak Banyak Resi Sekaligus dalam Satu PDF",
    description: "Cara cetak banyak resi sekaligus: saring kiriman di tab Belum Cetak, pilih format kertas, centang hingga 50 paket, lalu buat satu PDF gabungan.",
    title: "Cara Cetak Banyak Resi Sekaligus",
    who: "Kasir",
    intro: "Hemat waktu saat banyak paket selesai dibuat: cetak hingga 50 label sekaligus dalam satu berkas PDF.",
    synonyms: ["print banyak", "gabung pdf", "cetak massal", "50 label", "belum cetak", "resi banyak"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Kiriman › Cetak Resi Massal")}, lalu pilih tab ${b("Belum Cetak")}, ${b("Sudah Cetak")}, atau ${b("Semua")}.`),
          s(`Pilih format kertas di atas daftar (${b("10×15 · Paket + Bukti")}, ${b("10×10 · Paket saja")}, atau ${b("10×15 · Paket saja")}).`),
          s(`Centang paket satu per satu atau tekan ${b("Pilih Semua")} (maksimal 50 paket).`),
          s(`Tekan tombol ${b("Cetak")} di kanan bawah. Satu berkas PDF gabungan langsung dibuat.`),
        ],
        shot: shot("cetakmassal-1-pilih", "Halaman Cetak Resi Massal: tab status cetak, pilihan format label, tombol Pilih Semua, dan tombol Cetak", "Anda juga bisa menyaring berdasarkan kurir dan waktu."),
      },
    ],
    tips: [
      "Paket yang ikut dalam PDF otomatis berpindah ke tab Sudah Cetak.",
      "Lebih dari 50 paket? Cetak gelombang pertama dulu, lalu lanjutkan sisanya.",
    ],
  },
  {
    id: "bayar-batal",
    nav: "Lunasi & batalkan",
    ask: "Pelanggan bayar belakangan atau batal kirim",
    menu: "Kiriman › Belum Dibayar / Detail INV",
    titleStem: "Cara Batalkan Kiriman dan Lunasi Bayar Nanti",
    description: "Cara batalkan kiriman atau pembayaran sebelum paket dijemput kurir, serta catat pelunasan kiriman Bayar nanti di tab Belum Dibayar.",
    title: "Cara Batalkan Kiriman dan Lunasi Tagihan",
    who: "Pemilik & Kasir",
    intro: "Dipakai saat pelanggan datang melunasi “Bayar nanti” atau meminta batal kirim sebelum paket dijemput.",
    synonyms: ["batal", "void", "cancel", "bayar nanti", "belum bayar", "lunas", "menunggu saldo", "hapus resi"],
    parts: [
      {
        title: "Melunasi Kiriman “Bayar nanti”",
        steps: [
          s(`Buka ${b("Kiriman")}, lalu ketuk tab ${b("Belum Dibayar")}.`),
          s(`Tekan ${b("Tandai Lunas")} pada kiriman yang dibayar pelanggan.`),
          s(`Pilih cara bayar (${b("QRIS")}, ${b("Tunai")}, atau ${b("Transfer")}), isi uang diterima bila tunai, lalu tekan ${b("Simpan Lunas")}.`),
        ],
        shot: shot("batal-1-lunas", "Halaman Kiriman tab Belum Dibayar: daftar tagihan tertunda dan tombol Tandai Lunas", "Status langsung berubah menjadi Lunas setelah disimpan."),
      },
      {
        title: "Membatalkan Kiriman atau Pembayaran",
        steps: [
          s(`Buka detail INV, gulir ke bawah kartu status, lalu tekan ${b("Batalkan kiriman…")} (atau ${b("Batalkan kiriman atau pembayaran…")} bila sudah dibayar).`),
          s(`Tulis ${b("Alasan pembatalan")} minimal 3 karakter (misalnya “pengirim batal kirim”).`),
          s(`Tekan ${b("Batalkan Kiriman")} lalu ${b("Ya, Batalkan Kiriman")}. Untuk kiriman yang sudah dibayar, pemilik menekan ${b("Batalkan Pembayaran")} dulu.`),
        ],
        shot: shot("batal-2-batalkan", "Detail kiriman dengan panel pembatalan: kolom Alasan pembatalan dan tombol Batalkan Kiriman", "Pembatalan hanya bisa dilakukan sebelum paket dipindai kurir."),
      },
    ],
    tips: [
      "Tertahan di Menunggu Saldo? Setelah pemilik isi saldo Mengantar, buka detail INV lalu tekan Bayar ke Mengantar & Terbitkan Resi. Jangan buat kiriman baru.",
      "Membatalkan pembayaran, atau kiriman yang sudah dibayar, dilakukan pemilik gerai. Kasir meminta pemilik membuka INV itu lalu menekan Batalkan Pembayaran. Khusus kasir yang sedang membuka Shift Loket, pembayaran yang dicatat dalam shift itu bisa dibatalkan sendiri.",
      "Tombol Batalkan Pembayaran hanya membatalkan catatan bayar loket, bukan resinya.",
      "Robek label kertas dari resi yang dibatalkan supaya tidak terbawa kurir.",
    ],
  },
  {
    id: "pickup",
    nav: "Serah ke kurir",
    ask: "Cara serahkan paket ke kurir dan buat Surat Jalan",
    menu: "Kiriman › Pickup & Surat Jalan",
    titleStem: "Cara Serah Paket ke Kurir dan Cetak Surat Jalan",
    description: "Cara serah paket ke kurir dan cetak Surat Jalan: pindai barcode per ekspedisi, isi data dan tanda tangan kurir, atau pilih Diantar Sendiri ke Agen.",
    title: "Cara Serah Paket ke Kurir",
    who: "Kasir",
    intro: "Pindai setiap paket agar tidak tertukar ekspedisi, lalu minta tanda tangan kurir sebagai bukti Surat Jalan.",
    synonyms: ["pickup", "jemput", "kurir datang", "kurir belum datang", "surat jalan", "serah terima", "salah kurir", "drop off", "antar agen"],
    parts: [
      {
        title: "Pilih Ekspedisi yang Datang",
        steps: [
          s(`Buka ${b("Kiriman › Pickup & Surat Jalan")}. Tekan ${b("Mulai Pindai")} pada ekspedisi yang kurirnya tiba.`),
        ],
        shot: shot("pickup-1-antrean", "Halaman Pickup & Surat Jalan: antrean paket per ekspedisi dan tombol Mulai Pindai", "Paket dikelompokkan terpisah per ekspedisi."),
      },
      {
        title: "Pindai Setiap Paket",
        steps: [
          s(`Pindai barcode label di kolom ${b("Pindai barcode resi atau QR INV")} atau ketik nomor resi lalu tekan ${b("Tambah")}. Pastikan ${b("Belum dipindai (0)")}.`),
        ],
        shot: shot("pickup-2-pindai", "Bagian pindai barcode Surat Jalan dengan daftar Belum dipindai nol", "Jika muncul peringatan merah SALAH KURIR, sisihkan paket itu."),
      },
      {
        title: "Data dan Tanda Tangan Kurir",
        steps: [
          s(`Isi ${b("Nama kurir")}, ${b("No HP kurir")}, dan ${b("No. polisi")}.`),
          s(`Minta kurir tanda tangan di ${b("Tanda tangan kurir")} (atau pakai ${b("Cetak untuk Ditandatangani")} dan unggah ${b("Foto Surat Jalan")}).`),
          s(`Tekan ${b("Serahkan ke Kurir")}. Untuk antar sendiri ke agen, pilih ${b("Diantar Sendiri ke Agen")}. Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.`),
        ],
        shot: shot("pickup-2-serah", "Kartu Serah terima ke kurir: data kurir, kotak tanda tangan, dan tombol Serahkan ke Kurir", "Pastikan daftar Belum dipindai kosong sebelum kurir pergi."),
      },
      {
        title: "Simpan dan Cetak Surat Jalan",
        steps: [
          s(`Tekan ${b("Cetak Surat Jalan")} bila butuh salinan kertas. Riwayat tersimpan di ${b("Pickup & Surat Jalan")}.`),
        ],
        shot: shot("pickup-3-surat-jalan", "Halaman setelah serah terima selesai dengan tombol Cetak Surat Jalan", "Surat Jalan bisa dicetak ulang kapan saja."),
      },
    ],
    tips: [
      "Kurir tidak datang? Jemput ulang tidak bisa dipesan dari GeraiExpress. Buat tiket pickup di Mengantar atau antar sendiri ke agen (kecuali Anteraja).",
      "Ada peringatan “Belum dibayar pelanggan”? Tagih dulu sebelum paket diserahkan.",
      "Kurir sudah tanda tangan tetapi paket tertinggal? Pemilik membuka INV paket itu, menekan Paket Masih di Gerai di bagian Surat Jalan, mengisi alasan, lalu menekan Ya, Batalkan Serah Terima.",
    ],
  },
  {
    id: "lacak",
    nav: "Lacak paket",
    ask: "Di mana daftar kiriman dan status perjalanan paket",
    menu: "Kiriman › Daftar / Detail INV",
    titleStem: "Cara Lihat Daftar Kiriman dan Lacak Status Paket",
    description: "Cara lihat daftar kiriman dan lacak status paket: cari dengan INV, resi, nama, atau HP, saring periode atau kurir, lalu tekan Sinkronkan Status.",
    title: "Cara Lihat Daftar Kiriman dan Statusnya",
    who: "Pemilik & Kasir",
    intro: "Pantau seluruh paket gerai dan periksa riwayat perjalanannya dari satu daftar.",
    synonyms: ["lacak", "tracking", "status paket", "detail inv", "riwayat", "sinkron", "daftar paket"],
    parts: [
      {
        title: "Cari di Daftar Kiriman",
        steps: [
          s(`Buka ${b("Kiriman")}. Ketik INV, resi, nama, atau HP, atau saring periode, kurir, dan ${b("Semua pergerakan")}.`),
        ],
        shot: shot("lacak-2-daftar-kiriman", "Halaman Kiriman: kolom pencarian, filter periode dan pergerakan, serta daftar paket", "Di HP, aksi massal ada di tombol titik tiga di bawah judul Kiriman."),
      },
      {
        title: "Lihat Tahapan dan Sinkronkan",
        steps: [
          s(`Ketuk nomor INV (atau kartunya di HP) untuk membuka riwayat perjalanan paket.`),
          s(`Status terasa lama? Tekan ${b("Sinkronkan Status")} (di HP: ${b("Sinkronkan")}) untuk menarik kabar terbaru dari ekspedisi.`),
          s(`Dari layar ini Anda juga bisa tekan ${b("Salin Resi")}, cetak ulang label, lunasi, atau batalkan kiriman.`),
        ],
        shot: shot("lacak-1-detail-inv", "Detail kiriman: tahapan dari Dibuat sampai Terkirim, tombol Sinkronkan Status, resi, dan Cetak Label", "Tahap yang sedang berjalan ditandai warna."),
      },
    ],
    tips: [
      "INV adalah nomor dari gerai (7 huruf dan angka di label). Resi atau AWB adalah nomor dari ekspedisi.",
      "Untuk melacak satu nomor cepat termasuk resi luar gerai, pakai panduan Cek Resi.",
    ],
  },
  {
    id: "cek-resi",
    nav: "Cek resi",
    ask: "Cara cek satu resi cepat atau resi luar gerai",
    menu: "Cek Ongkir & Resi › Cek Resi",
    titleStem: "Cara Cek Resi untuk Pelanggan dan Resi Luar Gerai",
    description: "Cara cek resi pelanggan memakai INV, nomor resi, atau HP penerima, termasuk tombol situs lacak ekspedisi bila bukan kiriman gerai Anda.",
    title: "Cara Cek Resi untuk Pelanggan",
    who: "Pemilik & Kasir",
    intro: "Cara tercepat menjawab pertanyaan satu resi, termasuk resi dari luar gerai Anda.",
    synonyms: ["cek resi", "lacak cepat", "resi luar", "bukan kiriman gerai", "nomor awb", "lacak hp"],
    parts: [
      {
        title: "Cari Kiriman Gerai Anda",
        steps: [
          s(`Buka ${b("Cek Ongkir & Resi › Cek Resi")}. Ketik minimal 4 karakter INV, resi, atau HP penerima.`),
          s(`Tekan ${b("Cari")}. Hasil kiriman yang cocok langsung muncul di bawah formulir.`),
          s(`Tekan ${b("Detail")} pada kartu hasil untuk membuka riwayat lengkap dan tombol sinkronisasi.`),
        ],
        shot: shot("cekresi-1-hasil", "Halaman Cek Resi: kolom pencarian INV atau resi, tombol Cari, dan kartu hasil dengan tombol Detail", "Mendukung nomor INV, nomor resi kurir, dan HP penerima."),
      },
      {
        title: "Bila Resi Bukan Kiriman Gerai Anda",
        steps: [
          s(`Muncul keterangan resi bukan kiriman gerai. Tekan ${b("Salin Resi")} lalu buka tombol situs lacak ekspedisi di bawahnya.`),
        ],
        shot: shot("cekresi-2-eksternal", "Kartu hasil resi luar gerai dengan tombol Salin Resi dan tautan situs lacak ekspedisi", "Anda tetap bisa membantu pelanggan tanpa membuka banyak tab."),
      },
    ],
    tips: [
      "Pelanggan juga bisa melacak sendiri lewat menu Cek Resi di situs gerai Anda.",
      "Cek Resi tidak menyimpan data pribadi dari situs eksternal.",
    ],
  },
  {
    id: "retur",
    nav: "Paket retur",
    ask: "Paket kembali ke toko, cara terima dan serahkan",
    menu: "Kiriman › Meja Retur",
    titleStem: "Cara Terima Paket Retur dan Serahkan ke Pengirim",
    description: "Terima paket retur dari kurir, foto paket yang penyok atau terbuka, kirim 4 angka Kode Ambil via WhatsApp, dan serahkan ke pengirim asli.",
    title: "Cara Terima Paket Retur",
    who: "Kasir",
    intro: "Paket gagal antar dikembalikan ke gerai, bukan ke rumah pengirim. Serahkan hanya dengan 4 angka Kode Ambil.",
    synonyms: ["retur", "balikan", "rts", "gagal antar", "kode ambil", "paket kembali", "penyok", "rusak", "unboxing"],
    parts: [
      {
        title: "Terima Paket dari Kurir",
        steps: [
          s(`Buka ${b("Kiriman › Meja Retur")}. Pindai resi atau INV, lalu pilih kondisi paket (${b("Ambil foto paket")} bila penyok, rusak, atau terbuka).`),
          s(`Tekan ${b("Terima Paket Retur")}. Nama dan nomor pengirim asli tampil di layar.`),
        ],
        shot: shot("retur-1-terima", "Halaman Meja Retur: kolom pindai resi atau INV, kondisi paket, tombol foto, dan Terima Paket Retur", "Foto wajib untuk kondisi penyok, rusak, atau terbuka."),
      },
      {
        title: "Kirim Kode Ambil dan Serahkan",
        steps: [
          s(`Tekan ${b("Kirim Kode Ambil")}, lalu ${b("Buka WhatsApp")} (atau ${b("Salin Kode")}) untuk mengirim 4 angka kode.`),
          s(`Saat pengirim datang, ketik kode yang disebutkannya di kolom ${b("Kode Ambil")}.`),
          s(`Tekan ${b("Serahkan ke Pengirim")}. Status paket selesai diambil.`),
        ],
        shot: shot("retur-2-kode-ambil", "Meja Retur setelah diterima: tombol Buka WhatsApp, kolom Kode Ambil, dan Serahkan ke Pengirim", "Kode salah lima kali beruntun terkunci 15 menit."),
      },
    ],
    tips: [
      "Paket rusak atau penyok? Jangan buka dulu. Rekam video unboxing karena Mengantar mewajibkannya untuk klaim. Untuk SPX, kerusakan kemasan saja tidak bisa diklaim.",
      "HP pengirim hilang? Pemilik dapat memakai Tanpa kode (cek KTP) sambil mencatat identitas.",
      "Paket ternyata diterima di alamat lain? Pemilik menekan Diterima di Alamat Retur Lain, menulis alasan, lalu Ya, Tutup Retur.",
      "Hubungi ulang pengirim sebelum tanggal “simpan sampai” lewat. Biaya retur tercatat di Keuangan pemilik.",
    ],
    source: { href: "https://help.mengantar.com/id/articles/14715380-layanan-spx-di-mengantar-pengiriman-pickup-rts-hingga-claim", title: "Layanan SPX di Mengantar: Pengiriman, Pickup, RTS, hingga Claim", readOn: "25 Desember 2026" },
  },
  {
    id: "kendala",
    nav: "Paket macet & klaim",
    ask: "Paket macet, hilang, rusak, atau mau klaim",
    menu: "Kiriman › Kendala & Klaim",
    titleStem: "Paket Macet, Hilang, atau Rusak: Cara Ajukan Klaim",
    description: "Paket macet, hilang, atau rusak? Pantau gagal antar, selisih berat, dan batas waktu klaim, lalu siapkan draf dan bukti klaim ke Mengantar.",
    title: "Paket Macet, Hilang, atau Rusak: Cara Klaim",
    who: "Pemilik & Kasir",
    intro: "Semua paket bermasalah terkumpul di satu layar lengkap dengan hitung mundur batas waktu klaim.",
    synonyms: ["macet", "nyangkut", "hilang", "rusak", "klaim", "ganti rugi", "bisa klaim", "status bertentangan", "48 jam"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Kiriman › Kendala & Klaim")}. Pilih tab: ${b("Tidak Bergerak")}, ${b("Gagal Antar")}, ${b("Selisih Berat / Tujuan")}, ${b("Bisa Klaim")}, ${b("Status Bertentangan")}, atau ${b("Perlu Tindakan")}.`),
          s(`Di tab ${b("Bisa Klaim")}, cek hitung mundur batas waktu klaim agar tidak kedaluwarsa.`),
          s(`Tekan ${b("Ajukan Klaim")}, isi keterangan dan foto bukti, lalu tekan ${b("Buat Draf Klaim")}. Foto besar dikecilkan otomatis.`),
          s(`Pemilik membuka ${b("Paket klaim")} lalu menekan ${b("Siapkan Klaim ke Mengantar")}. Periksa isinya, lalu tekan ${b("Kirim ke Mengantar")}.`),
          s(`Pantau keputusan di ${b("Tiket")}. Untuk klaim di luar aplikasi, pakai ${b("Tandai Sudah Diajukan")}, lalu ${b("Disetujui")} atau ${b("Ditolak")}.`),
        ],
        shot: shot("kendala-1-daftar", "Halaman Kendala & Klaim: kategori kendala, hitung mundur Bisa Klaim, dan tombol Ajukan Klaim", "Ajukan sebelum batas waktu klaim ekspedisi habis."),
      },
    ],
    tips: [
      "Klaim paket rusak perlu video unboxing dan harus dilaporkan paling lambat 3 hari setelah paket diterima. Jika hitungan mundur di Bisa Klaim lebih singkat, ikuti hitungan mundur itu.",
      "Belum bisa diklaim: cairan lebih dari 100 ml, tanaman hidup, dan kemasan tidak sesuai standar. Untuk SPX, kerusakan kemasan saja juga tidak bisa diklaim.",
      "Ganti rugi klaim luar aplikasi sudah masuk saldo Mengantar? Setelah Disetujui, pemilik menekan Tandai Sudah Dibayar (hanya catatan).",
      "Lewat batas dan tidak diklaim? Pemilik menekan Tutup, Tidak Diklaim. Untuk Status Bertentangan, isi catatan lalu tekan Simpan & Tutup.",
    ],
    source: { href: "https://help.mengantar.com/id/articles/6046101-yang-belum-dapat-diajukan-klaim", title: "Yang Belum Dapat Diajukan Klaim", readOn: "25 Desember 2026" },
  },
  {
    id: "tiket",
    nav: "Tiket & klaim",
    ask: "Cara buat tiket atau tanya masalah ke Mengantar",
    menu: "Tiket",
    titleStem: "Cara Buat Tiket Mengantar untuk Masalah Kiriman",
    description: "Cara buat tiket Mengantar untuk masalah kiriman: pilih Masalah Pengiriman, lampirkan bukti, dan balas di tab Perlu Dibalas. Klaim khusus pemilik.",
    title: "Cara Buat Tiket ke Mengantar",
    who: "Pemilik & Kasir",
    intro: "Gunakan Tiket untuk melapor masalah satu resi ke Mengantar agar jawabannya terbaca semua staf loket.",
    synonyms: ["tiket", "cs mengantar", "komplain", "lapor kurir", "bantuan paket", "perlu dibalas", "tidak perlu dibalas"],
    need: ["Nomor INV atau resi aktif (belum bisa tanpa resi)", "Foto atau video bukti bila ada"],
    parts: [
      {
        steps: [
          s(`Buka menu ${b("Tiket")}, lalu tekan ${b("Buat Tiket")}. Cari nomor INV atau resi paket.`),
          s(`Pilih ${b("Masalah Pengiriman")} dan ${b("Kategori")}. ${b("Klaim Retur")} dan ${b("Klaim Rusak/Hilang")} hanya bisa diajukan pemilik gerai.`),
          s(`Tulis kendala minimal 30 karakter di ${b("Pesan")}, lampirkan bukti (foto besar dikecilkan otomatis), lalu tekan ${b("Kirim ke Mengantar")}.`),
          s(`Pantau tab ${b("Perlu Dibalas")} untuk membaca dan membalas tanggapan Mengantar di tempat yang sama.`),
        ],
        shot: shot("tiket-1-daftar", "Halaman Tiket dengan tombol Buat Tiket dan tab daftar percakapan Mengantar", "Semua percakapan tiket tersimpan rapi di satu halaman."),
      },
    ],
    tips: [
      "Jawaban sudah jelas? Buka tiket lalu tekan Tidak Perlu Dibalas (muncul lagi jika ada balasan baru).",
      "Menutup atau memprioritaskan tiket dilakukan di dashboard Mengantar, bukan di aplikasi ini.",
      "Jangan menjanjikan ganti rugi ke pelanggan sebelum ada keputusan Mengantar dan ekspedisi.",
      "Masalah aplikasi atau akun GeraiExpress tidak lewat Tiket: tekan Chat WhatsApp di menu Panduan, atau di menu akun bila memakai HP.",
    ],
  },
  {
    id: "banding-berat",
    nav: "Banding selisih berat",
    ask: "Berat ditagih lebih besar, cara ajukan banding",
    menu: "Kendala & Klaim › Selisih Berat / Tujuan",
    titleStem: "Cara Ajukan Banding Selisih Berat ke Mengantar",
    description: "Cara ajukan banding selisih berat: foto paket di atas timbangan sebelum dijemput, cek batas waktu ekspedisi, lalu kirim bukti ke Live Chat Mengantar.",
    title: "Cara Ajukan Banding Selisih Berat",
    who: "Pemilik & Kasir",
    intro: "Cocok bila berat tagihan ekspedisi lebih besar dari timbangan loket. Kuncinya adalah foto timbangan sebelum kurir menjemput.",
    synonyms: ["selisih berat", "berat beda", "overweight", "volume", "banding", "timbangan", "ongkir naik"],
    parts: [
      {
        title: "Sebelum Paket Diserahkan",
        steps: [
          s("Foto paket di atas timbangan. Pastikan resi, kondisi paket, dan angka timbangan terbaca jelas."),
          s("Simpan foto di HP atau komputer gerai. Aplikasi GeraiExpress tidak menyimpan foto timbangan."),
        ],
      },
      {
        title: "Saat Ada Selisih Berat",
        steps: [
          s(`Buka ${b("Kiriman › Kendala & Klaim › Selisih Berat / Tujuan")}, lalu tekan ${b("Ajukan Banding")}.`),
          s(`Periksa batas waktunya. ${WEIGHT_APPEAL_RULES.map((r) => `${b(`${e(r.names)}:`)} ${appealRuleText(r)}.`).join(" ")}`),
          s("Pemilik membuka Live Chat Mengantar, menyebut “banding selisih berat”, menempel pesan, dan mengirim foto timbangan atau label."),
        ],
      },
    ],
    tips: [
      "Banding diperiksa Mengantar dan ekspedisi; tidak otomatis disetujui.",
      "Anteraja: batas pengajuan tidak disebut Mengantar; tanyakan segera lewat Live Chat.",
      "Pos Indonesia: perubahan berat tanpa konfirmasi bisa dilaporkan ke Mengantar.",
    ],
    source: WEIGHT_APPEAL_SOURCE,
  },
  {
    id: "shift-kas",
    nav: "Shift loket",
    ask: "Cara buka shift, tutup kas, dan catat selisih",
    menu: "Bantuan › Shift Loket",
    titleStem: "Cara Buka Shift Loket, Tutup Kas, dan Catat Selisih",
    description: "Cara buka shift loket dan tutup kas: catat modal awal laci saat mulai jaga, hitung uang tunai fisik saat selesai, dan isi alasan bila ada selisih.",
    title: "Cara Buka Shift Loket dan Tutup Kas",
    who: "Pemilik & Kasir",
    intro: "Buka shift di awal jam jaga dan tutup di akhir hari supaya uang tunai di laci cocok dengan catatan aplikasi.",
    synonyms: ["shift", "kasir", "tutup kas", "buka kas", "laci", "modal awal", "selisih uang", "setoran"],
    parts: [
      {
        title: "Buka Shift Saat Mulai Jaga",
        steps: [
          s(`Buka ${b("Shift Loket")} dari halaman ${b("Bantuan")} (ketik Bantuan di kolom cari). Isi ${b("Modal awal laci")} sesuai uang kembalian di laci.`),
          s(`Tekan ${b("Buka Shift")}. Semua transaksi tunai selama jam jaga ikut dihitung.`),
        ],
        shot: shot("shift-1-buka", "Halaman Shift Loket bagian buka shift: kolom Modal awal laci dan tombol Buka Shift", "Catat uang kembalian fisik sebelum melayani pelanggan pertama."),
      },
      {
        title: "Tutup Shift dan Periksa Selisih",
        steps: [
          s(`Saat selesai jaga, hitung uang fisik lalu isi di ${b("Uang tunai fisik dihitung")}.`),
          s(`Ada selisih? Pilih salah satu ${b("Alasan selisih")} dan tulis catatan bila perlu.`),
          s(`Tekan ${b("Tutup Shift")}. Rekap shift langsung tersimpan untuk dicek pemilik.`),
        ],
        shot: shot("shift-2-tutup", "Kartu Tutup shift: kolom uang tunai fisik, pilihan alasan selisih, dan tombol Tutup Shift", "Jika uang fisik cocok dengan sistem, kolom alasan tidak perlu dipilih."),
      },
    ],
    tips: [
      "Hanya satu shift yang aktif dalam satu waktu di satu gerai.",
      "Riwayat dan selisih shift tampil di halaman Shift Loket (bagian Riwayat shift semua kasir untuk pemilik, atau Riwayat shift Anda untuk kasir).",
    ],
  },
  {
    id: "keuangan",
    nav: "Keuangan & laporan",
    ask: "Cara lihat laba, utang COD, dan unduh CSV",
    menu: "Keuangan",
    titleStem: "Cara Baca Laporan Keuangan Gerai dan Ekspor CSV",
    description: "Cara baca laporan keuangan gerai khusus pemilik: pantau saldo Mengantar, kas loket, dan utang COD, sinkronkan mutasi, pilih periode, lalu ekspor CSV.",
    title: "Cara Baca Laporan Keuangan Gerai",
    who: "Pemilik",
    intro: "Pantau dua buku secara terpisah: kas loket lokal dan catatan saldo Mengantar. Halaman ini hanya tampil di akun pemilik.",
    synonyms: ["keuangan", "laporan", "laba", "untung", "saldo", "mutasi", "csv", "unduh", "rekonsiliasi", "periode"],
    parts: [
      {
        title: "Ringkasan Saldo dan Utang COD",
        steps: [
          s(`Buka ${b("Keuangan")}. Tekan ${b("Sinkronkan Sekarang")} agar saldo dan mutasi Mengantar paling baru.`),
          s(`Lihat kartu ${b("Utang COD ke pengirim")} lalu tekan ${b("Lihat daftar")} untuk melihat kiriman yang belum dibayarkan.`),
        ],
        shot: shot("keuangan-1-ringkasan", "Halaman Keuangan pemilik: tombol Sinkronkan Sekarang dan kartu ringkasan dengan tautan Lihat daftar utang COD", "Angka contoh hanya untuk akun pemilik dan tidak tampil di kasir."),
      },
      {
        title: "Pilih Periode dan Ekspor CSV",
        steps: [
          s(`Buka tab ${b("Mutasi Mengantar")}, lalu pilih rentang waktu lewat tombol ${b("Periode")}.`),
          s(`Tekan ${b("Ekspor CSV")} untuk mengunduh mutasi periode tersebut ke Excel.`),
        ],
        shot: shot("keuangan-2-csv", "Tab Mutasi Mengantar dengan filter periode 30 hari terakhir dan tombol Ekspor CSV", "Cocok untuk pembukuan bulanan atau pemeriksaan bersama akuntan."),
      },
    ],
    tips: [
      "Tab Laba per Kiriman, Aktivitas Anggota, Cadangan Retur, dan Selisih ada di deretan tab yang sama.",
      "Estimasi sebelum data Mengantar sinkron belum dianggap angka final.",
    ],
  },
  {
    id: "layar-pelanggan",
    nav: "Layar pelanggan",
    ask: "Cara tampilkan total bayar dan QRIS ke pelanggan",
    menu: "Kiriman Satuan › Layar Pelanggan",
    titleStem: "Cara Pasang Layar Pelanggan untuk Total dan QRIS",
    description: "Cara pasang Layar Pelanggan di HP atau tablet kedua lewat kode QR agar pelanggan melihat rincian ongkir, total bayar, dan QRIS gerai secara langsung.",
    title: "Cara Pasang Layar Pelanggan",
    who: "Kasir",
    intro: "Gunakan tablet atau HP kedua menghadap pelanggan untuk menampilkan ongkir, total bayar, dan QRIS tanpa memperlihatkan data pemilik.",
    synonyms: ["layar kedua", "tablet", "qris", "display pelanggan", "qr pair", "total bayar", "monitor"],
    parts: [
      {
        title: "Pasangkan Perangkat Kedua",
        steps: [
          s(`Di ${b("Kiriman Satuan")}, tekan ${b("Layar Pelanggan")} lalu ${b("Pasangkan Layar")}. Pindai QR dengan kamera tablet/HP kedua.`),
        ],
        shot: shot("layar-1-hubung", "Jendela Layar Pelanggan dengan kode QR untuk memasangkan tablet atau HP kedua", "Bisa juga tekan Buka di Jendela Baru pada monitor kedua komputer."),
      },
      {
        title: "Tampilan di Depan Pelanggan",
        steps: [
          s(`Saat Anda memilih kurir, ongkir, ${b("Total Bayar")}, dan QRIS langsung tampil di layar kedua.`),
          s(`Selesai bertugas? Buka jendela Layar Pelanggan lalu tekan ${b("Putuskan Layar")}.`),
        ],
        shot: shot("layar-2-tampil", "Tampilan Layar Pelanggan menunjukkan kurir, rincian ongkir, Total Bayar, dan kotak QRIS", "Data biaya modal dan laba tidak pernah ditampilkan di layar ini."),
      },
    ],
    tips: [
      "Belum muncul kode QRIS? Pemilik dapat mengunggah gambar QRIS statis di Pengaturan › Printer & Struk.",
      "Bila QR hilang atau layar tidak tersambung, tekan Buat Kode Baru lalu pindai ulang.",
    ],
  },
  {
    id: "kontak-penerima",
    nav: "Kontak penerima",
    ask: "Cara cari, ubah, atau kirim ulang ke penerima lama",
    menu: "Kontak › Data Penerima",
    titleStem: "Cara Cari, Ubah, dan Kirim Ulang ke Penerima Lama",
    description: "Cari penerima lama lewat nama, HP, atau kecamatan, tambah atau ubah alamat penerima, lalu buat kiriman baru langsung dari halaman detailnya.",
    title: "Cara Cari dan Ubah Penerima Lama",
    who: "Pemilik & Kasir",
    intro: "Pelanggan yang sering mengirim ke alamat sama tidak perlu mengetik ulang nomor dan kecamatan setiap kunjungan.",
    synonyms: ["penerima", "alamat", "buku alamat", "kontak", "ubah nomor", "pelanggan lama"],
    parts: [
      {
        title: "Cari dan Ubah Penerima",
        steps: [
          s(`Buka ${b("Kontak › Data Penerima")}. Ketik nama, nomor HP, atau kecamatan di kolom pencarian.`),
          s(`Untuk data baru, tekan ${b("Tambah Penerima")}.`),
          s(`Untuk mengoreksi alamat atau HP, tekan ${b("Ubah")} di baris penerima.`),
        ],
        shot: shot("penerima-1-daftar", "Halaman Data Penerima: kolom pencarian, tombol Tambah Penerima, dan tombol Ubah pada baris", "Ketuk nama penerima untuk melihat riwayat kiriman."),
      },
      {
        title: "Kirim Ulang dari Detail Penerima",
        steps: [
          s(`Di halaman detail penerima, tekan ${b("Buat Kiriman")}. Alamat dan kecamatan langsung terisi di layar kasir.`),
        ],
        shot: shot("penerima-2-detail", "Detail penerima dengan nomor HP, alamat lengkap, dan tombol Buat Kiriman", "Lencana riwayat membantu memeriksa kiriman COD sebelumnya."),
      },
    ],
    tips: [
      "Mengubah data di Data Pengirim memakai langkah yang serupa di menu Kontak › Data Pengirim.",
      "Hanya simpan nomor dan alamat yang dibutuhkan untuk pengiriman paket.",
    ],
  },
  {
    id: "ekspedisi-aktif",
    nav: "Ekspedisi aktif",
    ask: "Cara atur kurir yang tampil dan jam jemput",
    menu: "Pengaturan › Ekspedisi Aktif",
    titleStem: "Cara Atur Ekspedisi Aktif dan Jam Jemput Kurir",
    description: "Cara atur ekspedisi aktif di kasir dan situs gerai: nyalakan atau matikan kurir, pilih Jam jemput utama atau Secepatnya, dan cek status diskon mitra.",
    title: "Cara Atur Ekspedisi Aktif dan Jam Jemput",
    who: "Pemilik",
    intro: "Tentukan kurir mana saja yang bisa dipilih di loket serta jam penjemputan utama paket gerai Anda.",
    synonyms: ["ekspedisi", "kurir", "jam jemput", "pickup", "secepatnya", "matikan kurir", "aktifkan kurir"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Pengaturan › Ekspedisi Aktif")}. Pilih ${b("Jam jemput utama")} (pukul 10.00–18.00 WIB atau ${b("Secepatnya")}).`),
          s(`Geser sakelar di sebelah nama kurir untuk menyalakan atau mematikan tampilannya di kasir dan situs gerai.`),
          s(`Perubahan langsung tersimpan otomatis. Periksa juga keterangan cara serah paket di baris kurir.`),
        ],
        shot: shot("ekspedisi-1-atur", "Halaman Ekspedisi Aktif: pilihan Jam jemput utama dan sakelar aktif tiap ekspedisi", "Jam pilihan dipakai bila kiriman terbit paling lambat sekitar 2 jam sebelumnya."),
      },
    ],
    tips: [
      "Selain itu, sistem memakai jadwal jemput terdekat. Kurir belum tentu datang tepat pada jam pilihan.",
      "Status diskon mitra (“sesuai” atau “menunggu penyesuaian”) hanya terlihat di akun pemilik.",
    ],
  },
  {
    id: "packing",
    nav: "Packing & biaya",
    ask: "Cara tambah harga bubble wrap, kardus, dan biaya loket",
    menu: "Pengaturan › Packing & Biaya",
    titleStem: "Cara Atur Harga Packing dan Biaya Layanan Loket",
    description: "Cara atur harga packing seperti plastik, bubble wrap, atau kardus, lalu aktifkan biaya layanan loket opsional untuk Non-COD dan COD Ongkir.",
    title: "Cara Atur Harga Packing dan Biaya Loket",
    who: "Pemilik",
    intro: "Item packing dan biaya layanan loket muncul sebagai baris terpisah di struk pelanggan, khusus pendapatan gerai.",
    synonyms: ["packing", "bubble wrap", "kardus", "plastik", "biaya loket", "biaya tambahan", "jasa bungkus"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Pengaturan › Packing & Biaya")}. Tekan ${b("Tambah Item")}, lalu isi nama (misalnya Bubble wrap) dan harganya.`),
          s(`Bila gerai menarik biaya layanan loket, nyalakan sakelar ${b("Aktifkan biaya layanan")} di bawahnya.`),
          s(`Item aktif langsung bisa dicentang kasir saat membuat kiriman baru.`),
        ],
        shot: shot("packing-1-daftar", "Halaman Packing & Biaya: daftar item packing, tombol Tambah Item, dan sakelar Aktifkan biaya layanan", "Biaya layanan loket hanya berlaku untuk Non-COD dan COD Ongkir."),
      },
    ],
    tips: [
      "Matikan sakelar Aktif bila stok kardus atau plastik tertentu sedang kosong tanpa menghapus harganya.",
      "Maksimal 20 item packing dapat disimpan di satu gerai.",
    ],
  },
  {
    id: "privasi-label",
    nav: "Label & privasi",
    ask: "Cara sembunyikan HP penerima atau pakai nama toko di label",
    menu: "Pengaturan › Label & Privasi",
    titleStem: "Cara Samarkan Nomor HP Penerima di Label Paket",
    description: "Cara samarkan nomor HP penerima COD di label paket lewat Label & Privasi, termasuk preset cetak dan syarat memakai nama toko pengirim.",
    title: "Cara Samarkan Nomor HP di Label",
    who: "Pemilik",
    intro: "Pengaturan opsional untuk memilih data pengirim dan penerima yang tercetak pada label paket.",
    synonyms: ["privasi", "label", "samarkan hp", "dropship", "dropshipper", "nama toko", "masking"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Pengaturan › Label & Privasi")}. Nyalakan ${b("Aktifkan masking label")} bila fitur ini sudah aktif untuk gerai Anda.`),
          s(`Untuk menyamarkan nomor HP pembeli COD di label, nyalakan ${b("Samarkan HP penerima untuk kiriman COD")}.`),
          s(`Pilih preset yang boleh dipakai kasir serta preset bawaannya, lalu simpan perubahan.`),
        ],
        shot: shot("privasi-1-label", "Halaman Label & Privasi: sakelar Aktifkan masking label, preset cetak, dan samarkan HP penerima COD", "Hanya mengatur tampilan label cetak; retur tetap kembali ke alamat gerai."),
      },
    ],
    tips: [
      "Nama toko reseller hanya tercetak di label bila fitur Dropshipper juga aktif di akun Seller Web Mengantar.",
      "Jika fitur ini belum aktif di gerai Anda, bagian pengaturan akan terlihat terkunci atau memakai Standar Gerai.",
    ],
  },
  {
    id: "situs-gerai",
    nav: "Situs gerai",
    ask: "Cara pelanggan cek ongkir dan isi data dari rumah",
    menu: "Situs Gerai (namagerai.geraimitra.com)",
    titleStem: "Cara Atur Situs Gerai untuk Cek Ongkir dan Resi",
    description: "Atur situs gerai agar pelanggan menemukan alamat, cek ongkir, dan cek resi sendiri dari HP. Kirim dari Rumah mati dari awal, nyalakan bila perlu.",
    title: "Cara Atur Situs Gerai Anda",
    who: "Pelanggan",
    intro: "Setiap gerai punya halaman publik di namagerai.geraimitra.com untuk mengurangi antrean ketik alamat di loket.",
    synonyms: ["minisite", "kirim dari rumah", "qr", "link gerai", "website gerai", "lacak pelanggan", "antrean", "jam buka", "foto gerai", "spam"],
    parts: [
      {
        title: "Atur Isi Situs",
        steps: [
          s(`Pemilik membuka ${b("Pengaturan › Situs Gerai")}, lalu mengisi yang perlu saja: ${b("Warna Situs")}, ${b("Profil & Foto")}, ${b("Jam & Lokasi")}, ${b("Layanan")}, dan ${b("Info & Tanya Jawab")}.`),
          s(`Nyalakan ${b("Tampilkan gerai saya")} supaya gerai muncul di halaman Gerai Terdekat GeraiExpress. Boleh dimatikan kapan saja.`),
          s(`Lihat contohnya, lalu tekan ${b("Simpan")}. Layanan dan tanya jawab umum sudah terisi otomatis.`),
        ],
        shot: shot("situs-1-atur", "Kartu Warna Situs dan Profil & Foto di Pengaturan Situs Gerai: pilihan warna, kalimat singkat, dan foto gerai", "Perubahan langsung terlihat pada contoh sebelum disimpan."),
      },
      {
        title: "Halaman Depan Situs",
        steps: [
          s(`Pelanggan langsung melihat alamat, patokan, jam buka, dan tombol ${b("Petunjuk Arah")}.`),
          s(`Isi patokan supaya gerai mudah dikenali. Tautan Google Maps boleh diisi, boleh tidak.`),
        ],
        shot: shot("minisite-0-beranda", "Halaman depan situs gerai: alamat, jam buka, Petunjuk Arah, Cek Ongkir, dan Cek Resi", "Yang dilihat pelanggan saat membuka alamat situs gerai."),
      },
      {
        title: "Cek Ongkir di Situs Gerai",
        steps: [
          s(`Pelanggan mengisi kecamatan dan berat, lalu menekan ${b("Hitung Ongkir")}. Barang besar? Buka ${b("Paket besar?")} untuk ukuran dan Kargo.`),
        ],
        shot: shot("minisite-1-cek-ongkir", "Halaman Cek Ongkir situs gerai: formulir kecamatan tujuan dan berat paket", "Pelanggan membandingkan ongkir sebelum datang."),
      },
      {
        title: "Kirim dari Rumah",
        steps: [
          s(`Fitur ini mati sejak awal. Jika ingin memakainya, nyalakan di ${b("Pengaturan › Situs Gerai › Kirim dari Rumah")}.`),
          s(`Pelanggan membuka ${b("Kirim dari Rumah")}, menekan ${b("Mulai Isi Data")}, mengisi data pengirim, penerima, dan isi paket, lalu menekan ${b("Buat Kode QR")}.`),
        ],
        shot: shot("minisite-2-kirim-dari-rumah", "Formulir Kirim dari Rumah: data pengirim, penerima, isi paket, dan tombol Buat Kode QR", "Pelanggan mengetik alamat sendiri dari HP."),
      },
      {
        title: "Pindai QR dan Lacak Paket",
        steps: [
          s(`Pelanggan menyimpan kode QR (berlaku 48 jam) lewat ${b("Kirim ke WA Saya")}. Kasir memindainya lewat ${b("Pindai QR")} atau kotak ${b("QR atau INV")}.`),
          s(`Setelah resi terbit, pelanggan melacak paket lewat ${b("Cek Resi")}. ${LAST4_NOTE}`),
        ],
        shot: shot("minisite-3-kode-qr", "Halaman kode QR kiriman: nomor INV, kode QR, tombol Kirim ke WA Saya, dan Cek Resi", "Kode QR ditunjukkan ke kasir saat menyerahkan paket."),
      },
    ],
    tips: [
      "Pasang alamat situs gerai di bio WhatsApp, nota, dan spanduk depan toko.",
      "Ada kode palsu? Buka Kiriman, tab Draf QR, lalu tekan Tandai Spam. Nomor itu tidak bisa membuat kode online selama 90 hari, tetapi tetap bisa dilayani di loket.",
      "Lupa alamatnya? Buka menu profil di pojok kanan atas lalu ketuk Halaman Publik Gerai.",
      "Ingin memakai domain sendiri? Lihat panduan Domain Sendiri. Muncul record TXT saat memasang domain? Salin ke DNS domain lalu tekan Periksa Lagi; jangan ubah record email.",
    ],
  },
  {
    id: "domain-sendiri",
    nav: "Domain sendiri",
    ask: "Cara pasang domain sendiri dan cetak poster QR",
    menu: "Pengaturan › Situs Gerai",
    titleStem: "Cara Pasang Domain Sendiri dan Cetak Poster QR",
    description: "Cara pasang domain sendiri (paket Pro) dengan petunjuk record DNS, serta bagikan tautan situs gerai dan cetak poster QR untuk meja loket.",
    title: "Cara Pasang Domain Sendiri dan Poster QR",
    who: "Pemilik",
    intro: "Ubah alamat gerai menjadi domain milik toko Anda (misalnya kirim.tokoanda.com) dan cetak poster QR untuk meja loket.",
    synonyms: ["domain", "dns", "cname", "txt", "https", "ssl", "poster qr", "pro", "alamat situs"],
    parts: [
      {
        title: "Bagikan Alamat dan Cetak Poster",
        steps: [
          s(`Buka ${b("Pengaturan › Situs Gerai")}. Tekan ${b("Buka Situs Gerai")} untuk menyalin atau memeriksa halaman publik.`),
          s(`Tekan ${b("Cetak Poster QR")} lalu tempel di meja loket agar pelanggan bisa langsung memindai.`),
        ],
        shot: shot("domain-1-poster", "Kartu Alamat situs gerai dan Poster QR loket dengan tombol Buka Situs Gerai dan Cetak Poster QR", "Poster QR langsung membawa pelanggan ke situs gerai Anda."),
      },
      {
        title: "Pasang Domain Sendiri (Paket Pro)",
        steps: [
          s(`Di kartu ${b("Domain Sendiri")}, ketik domain atau subdomain Anda di kolom ${b("Domain")}.`),
          s(`Tekan ${b("Tambah Domain")}, buat record DNS sesuai petunjuk (bila ada record ${b("TXT")}, salin juga), lalu tekan ${b("Periksa Lagi")}.`),
        ],
        shot: shot("domain-2-dns", "Kartu Domain Sendiri: kolom Domain dan tombol Tambah Domain untuk paket Pro", "Sertifikat HTTPS terbit otomatis setelah DNS benar."),
      },
    ],
    tips: [
      "Jangan menghapus atau mengubah record email (MX/SPF/DKIM) yang sudah ada pada domain Anda.",
      "Belum memakai paket Pro? Situs namagerai.geraimitra.com tetap aktif gratis tanpa batas.",
    ],
  },
  {
    id: "keamanan-akun",
    nav: "Keamanan akun",
    ask: "Lupa kata sandi, ganti sandi, atau cek perangkat",
    menu: "Masuk / Akun Saya",
    titleStem: "Lupa Kata Sandi, Ganti Sandi, dan Cek Perangkat",
    description: "Lupa kata sandi? Masuk lewat tautan atau kode email, ganti sandi di Akun Saya, serta periksa atau keluarkan perangkat lain yang masih masuk.",
    title: "Lupa Kata Sandi dan Cek Perangkat Masuk",
    who: "Pemilik & Kasir",
    intro: "Lindungi akun gerai dengan kata sandi pribadi dan rutin memeriksa daftar perangkat yang sedang masuk.",
    synonyms: ["lupa sandi", "reset password", "ganti sandi", "kata sandi", "perangkat", "logout", "keluar", "kode email", "keamanan"],
    parts: [
      {
        title: "Saat Tidak Bisa Masuk",
        steps: [
          s(`Di halaman Masuk, tekan ${b("Lupa kata sandi?")} bila sandi terlupa. Ikuti tautan di email Anda.`),
          s(`Ingin masuk tanpa mengetik sandi? Tekan ${b("Masuk dengan Kode Email")} untuk memakai kode 8 angka dari email.`),
        ],
        shot: shot("akun-1-masuk", "Halaman Masuk dengan tautan Lupa kata sandi? dan tombol Masuk dengan Kode Email", "Kode email hanya berlaku 10 menit; jangan diberikan ke siapa pun."),
      },
      {
        title: "Ganti Sandi dan Periksa Perangkat",
        steps: [
          s(`Setelah masuk, ketuk profil di kanan atas lalu buka ${b("Akun Saya")}. Di kartu ${b("Ganti Kata Sandi")}, isi sandi lama dan baru lalu tekan ${b("Ganti Kata Sandi")}.`),
          s(`Gulir ke ${b("Perangkat yang masuk")}. Keluarkan perangkat asing atau HP lama yang tidak dipakai lagi.`),
        ],
        shot: shot("akun-2-keamanan", "Halaman Akun Saya: kartu Ganti Kata Sandi dan daftar Perangkat yang masuk beserta label Perangkat ini", "Tiap pemilik dan kasir wajib memakai akun masing-masing."),
      },
    ],
    tips: [
      "Mencurigai perangkat tidak dikenal? Segera keluarkan perangkat itu lalu ganti kata sandi Anda.",
      "Pemilik dapat mencabut akses kasir yang sudah berhenti lewat Pengaturan › Anggota.",
    ],
  },
  {
    id: "notifikasi",
    nav: "Notifikasi",
    ask: "Di mana melihat pemberitahuan penting gerai",
    menu: "Notifikasi",
    titleStem: "Cara Lihat Notifikasi Kiriman dan Kurir di Gerai",
    description: "Cara lihat notifikasi kiriman, penjemputan kurir, dan status akun Mengantar dari ikon lonceng di komputer atau menu profil di HP.",
    title: "Cara Lihat Notifikasi Gerai",
    who: "Pemilik & Kasir",
    intro: "Kabar penting soal kiriman, jadwal penjemputan, dan status akun Mengantar dikumpulkan di halaman Notifikasi.",
    synonyms: ["notifikasi", "lonceng", "pemberitahuan", "info", "alert", "pesan sistem"],
    parts: [
      {
        steps: [
          s(`Di komputer, tekan ikon lonceng di bilah atas (lalu ${b("Lihat semua notifikasi")}); di HP, buka menu profil lalu pilih ${b("Notifikasi")}.`),
          s(`Angka kecil pada ikon lonceng (atau di samping ${b("Notifikasi")}) menunjukkan jumlah pemberitahuan yang belum dibaca.`),
          s(`Ketuk baris notifikasi untuk langsung membuka kiriman atau pengaturan yang dimaksud.`),
        ],
        shot: shot("notifikasi-1-daftar", "Halaman Notifikasi berisi daftar kabar paket yang bisa diketuk untuk membuka halamannya", "Titik biru berarti kabar itu belum dibaca; Tandai Semua Dibaca tampil bila ada yang belum dibaca."),
      },
    ],
    tips: [
      "Tampilan kosong berarti belum ada kabar baru yang memerlukan tindakan Anda.",
      "Untuk masalah paket tertentu yang butuh tanggapan kurir, buka menu Tiket.",
    ],
  },
]

export const GUIDE_BY_ID = new Map(GUIDES.map((g) => [g.id, g]))

/** At most 6 everyday counter jobs pinned above the collapsible groups on `/panduan`. */
export const POPULAR_IDS: string[] = ["kirim", "cod", "cek-ongkir", "cek-resi", "pickup", "retur"]

/** The five groups of `/panduan` and of the sidebar; `cls` carries the group's colour (`gt-*`). */
export const GROUPS: Array<{ id: string; label: string; ic: IconName; art: Art; ids: string[] }> = [
  { id: "mulai", label: "Mulai dari sini", ic: "store", art: "laptop", ids: ["daftar", "aktifkan-mengantar", "persiapan", "mengenal"] },
  { id: "paket", label: "Terima & kirim paket", ic: "box", art: "paket", ids: ["cek-ongkir", "kirim", "cod", "cod-fiktif", "pengirim-baru", "penerima-baru", "massal", "cetak", "cetak-massal"] },
  { id: "masalah", label: "Kurir, lacak & masalah", ic: "truck", art: "motor", ids: ["bayar-batal", "pickup", "lacak", "cek-resi", "retur", "kendala", "tiket", "banding-berat"] },
  { id: "kas", label: "Kas & pelanggan", ic: "cash", art: "laci-kas", ids: ["shift-kas", "keuangan", "layar-pelanggan", "kontak-penerima"] },
  { id: "atur", label: "Pengaturan & situs gerai", ic: "globe", art: "qr-rumah", ids: ["ekspedisi-aktif", "packing", "privasi-label", "situs-gerai", "domain-sendiri", "keamanan-akun", "notifikasi"] },
]

/** One drawing per guide (`/benda/*.svg`, under 1 KB each). */
const ART: Record<string, Art> = {
  daftar: "dokumen", "aktifkan-mengantar": "surat-jalan", persiapan: "timbangan", mengenal: "laptop",
  "cek-ongkir": "timbangan", kirim: "paket", cod: "uang", "cod-fiktif": "dokumen", "pengirim-baru": "hp", "penerima-baru": "qr-rumah", massal: "karung", cetak: "printer-label", "cetak-massal": "label",
  "bayar-batal": "struk", pickup: "van", lacak: "motor", "cek-resi": "pemindai", retur: "meja-retur", kendala: "surat-jalan", tiket: "hp", "banding-berat": "timbangan",
  "shift-kas": "laci-kas", keuangan: "uang", "layar-pelanggan": "laptop", "kontak-penerima": "berkas-excel",
  "ekspedisi-aktif": "van", packing: "botol-baterai", "privasi-label": "label", "situs-gerai": "qr-rumah", "domain-sendiri": "laptop", "keamanan-akun": "hp", notifikasi: "hp",
}
/** Guides a reader needs next to this one, shown as `Panduan terkait`. Every guide is named here by at least one other. */
const SEE: Record<string, string[]> = {
  daftar: ["aktifkan-mengantar", "persiapan"], "aktifkan-mengantar": ["daftar", "keuangan"], persiapan: ["ekspedisi-aktif", "cetak", "packing"], mengenal: ["keamanan-akun", "notifikasi"],
  "cek-ongkir": ["ekspedisi-aktif", "situs-gerai"], kirim: ["cetak", "bayar-batal", "massal"], cod: ["cod-fiktif", "pengirim-baru", "keuangan"], "cod-fiktif": ["cod", "tiket"],
  "pengirim-baru": ["cod", "privasi-label"], "penerima-baru": ["kontak-penerima", "kirim"], massal: ["cetak-massal", "pengirim-baru"], cetak: ["cetak-massal", "privasi-label"], "cetak-massal": ["cetak", "pickup"],
  "bayar-batal": ["shift-kas", "kirim"], pickup: ["cetak-massal", "kendala"], lacak: ["cek-resi", "kendala"], "cek-resi": ["lacak", "situs-gerai"], retur: ["kendala", "cod"],
  kendala: ["tiket", "banding-berat", "retur"], tiket: ["kendala", "banding-berat"], "banding-berat": ["kendala", "tiket"],
  "shift-kas": ["bayar-batal", "keuangan"], keuangan: ["cod", "shift-kas"], "layar-pelanggan": ["kirim", "packing"], "kontak-penerima": ["penerima-baru", "pengirim-baru"],
  "ekspedisi-aktif": ["pickup", "cek-ongkir"], packing: ["kirim", "layar-pelanggan"], "privasi-label": ["cetak", "pengirim-baru"], "situs-gerai": ["domain-sendiri", "cek-ongkir"],
  "domain-sendiri": ["situs-gerai", "mengenal"], "keamanan-akun": ["mengenal", "persiapan"], notifikasi: ["tiket", "pickup"],
}
const art = (g: Guide) => benda(ART[g.id] ?? "paket")
const groupOf = (id: string) => GROUPS.find((x) => x.ids.includes(id))!

export const ORDERED_GUIDES: Guide[] = GROUPS.flatMap((grp) => grp.ids.map((id) => GUIDE_BY_ID.get(id)!))

export function guideStepCount(g: Guide): number {
  return g.parts.reduce((acc, p) => acc + p.steps.length, 0)
}

const WHO_META: Record<GuideWho, { short: string; note: string; cls: string; ic: IconName }> = {
  Pemilik: { short: "Pemilik", note: "Untuk pemilik", cls: "owner", ic: "store" },
  Kasir: { short: "Kasir", note: "Untuk kasir, pemilik juga bisa", cls: "cashier", ic: "user" },
  "Pemilik & Kasir": { short: "Pemilik & Kasir", note: "Untuk pemilik dan kasir", cls: "both", ic: "users" },
  Pelanggan: { short: "Pelanggan", note: "Yang dilihat pelanggan", cls: "customer", ic: "phone" },
}

const WHO_FILTER_KEY: Record<GuideWho, string> = {
  Pemilik: "pemilik",
  Kasir: "kasir",
  "Pemilik & Kasir": "pemilik kasir",
  Pelanggan: "pelanggan",
}

const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().toLowerCase()

function guideSearchBlob(g: Guide): string {
  return plain([
    g.nav,
    g.ask,
    g.menu,
    g.title,
    g.who,
    g.intro,
    ...(g.synonyms ?? []),
    ...(g.need ?? []),
    ...g.parts.flatMap((p) => [p.title ?? "", ...p.steps.map((x) => x.html), p.shot?.caption ?? ""]),
    ...(g.tips ?? []),
  ].join(" "))
}

/** Links to guides by the question they answer; on a guide and on the product pages. */
export const guideLinks = (ids: string[], title: string) => `<section class="gsee" aria-labelledby="gsee-t"><h2 id="gsee-t">${e(title)}</h2><ul class="glist">${ids.map((id) => {
  const g = GUIDE_BY_ID.get(id)!
  return `<li><a class="gitem" href="/panduan/${e(id)}"><span class="gart">${art(g)}</span><span class="gitem-body"><span class="gitem-q">${e(g.ask)}</span></span><span class="gitem-go">${icon("right", 20)}</span></a></li>`
}).join("")}</ul></section>`

/** Path of the first screenshot of a guide: the picture of the article in its structured data. */
export const guideShot = (g: Guide) => g.parts.flatMap((p) => (p.shot ? [`/panduan/${p.shot.file}.webp`] : []))[0]

/** One screenshot. Phones receive the 390 px capture via `<picture>`: `-hp.webp` (2×), or the 672 px `-hp-s.webp` where that already fills the screen's own pixels. */
const figure = (g: GuideShot, first = false) => {
  const d = SIZES[g.file]!
  const hp = SIZES[`${g.file}-hp`]
  const source = hp ? `<source media="(max-width:700px)" srcset="/panduan/${g.file}-hp-s.webp ${SIZES[`${g.file}-hp-s`]!.w}w, /panduan/${g.file}-hp.webp ${hp.w}w" sizes="calc(100vw - 32px)" width="${hp.w}" height="${hp.h}">` : ""
  return `<figure class="gshot${g.narrow ? " narrow" : ""}"><a href="/panduan/${g.file}.webp" aria-label="Perbesar gambar: ${e(g.caption)}"><picture>${source}<img src="/panduan/${g.file}.webp" width="${d.w}" height="${d.h}" alt="${e(g.alt)}"${first ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></picture><span class="gzoom" aria-hidden="true">Perbesar</span></a><figcaption>${e(g.caption)}</figcaption></figure>`
}

/** Lightweight `/panduan` index: zero steps, zero large screenshots. Desktop picks a group by its picture; the phone unfolds it in place. */
export function renderPanduanIndex(): string {
  const popular = POPULAR_IDS.map((id) => GUIDE_BY_ID.get(id)!).map((g) =>
    `<li><a class="gpop-lk gt-${groupOf(g.id).id}" href="/panduan/${e(g.id)}" data-prefetch data-done="${e(g.id)}"><span class="gart">${art(g)}</span><span class="gpop-q">${e(g.nav)}</span><span class="gpop-m">${guideStepCount(g)} langkah</span></a></li>`).join("")

  const tabs = GROUPS.map((grp, gi) => `<button type="button" class="gtab gt-${grp.id}" data-tab="${e(grp.id)}" aria-pressed="${gi === 0}" aria-controls="grp-${e(grp.id)}">${benda(grp.art)}<span class="gtab-t">${e(grp.label)}</span><span class="gtab-n" data-count="${e(grp.id)}">${grp.ids.length} panduan</span></button>`).join("")

  const groupsHtml = GROUPS.map((grp, gi) => {
    const items = grp.ids.map((id) => {
      const g = GUIDE_BY_ID.get(id)!
      const wm = WHO_META[g.who]
      return `<li data-g-id="${e(g.id)}" data-who="${WHO_FILTER_KEY[g.who]}" data-search="${e(guideSearchBlob(g))}"><a class="gitem" href="/panduan/${e(g.id)}" data-prefetch data-done="${e(g.id)}"><span class="gart">${art(g)}</span><span class="gitem-body"><span class="gitem-q">${e(g.ask)}</span><span class="gitem-meta"><span class="gpill gwho-${wm.cls}">${icon(wm.ic, 14)}${e(wm.short)}</span><span class="gitem-n">${guideStepCount(g)} langkah</span></span></span><span class="gitem-go">${icon("right", 20)}</span></a></li>`
    }).join("")
    return `<details class="ggrp" data-grp="${e(grp.id)}"${gi === 0 ? " open" : ""}><summary class="gt-${grp.id}">${benda(grp.art)}<span class="ggrp-t">${e(grp.label)}</span><span class="ggrp-c">${grp.ids.length}</span></summary><ul class="glist" id="grp-${e(grp.id)}">${items}</ul></details>`
  }).join("\n")

  return `<section class="sec tight gidx-wrap"><div class="wrap gidx-shell">
<div class="gtools" role="search" aria-label="Cari dan saring panduan">
<div class="gsearch">${icon("search", 22)}<label class="sr" for="panduan-cari">Cari pertanyaan atau topik panduan</label><input id="panduan-cari" type="search" placeholder="Cari: ongkir, resi, retur…" autocomplete="off"></div>
<div class="groles" role="group" aria-label="Saring menurut peran">
<button type="button" data-role="semua" aria-pressed="true">Semua</button>
<button type="button" data-role="pemilik" aria-pressed="false">${icon("store", 18)}Pemilik</button>
<button type="button" data-role="kasir" aria-pressed="false">${icon("user", 18)}Kasir</button>
<button type="button" data-role="pelanggan" aria-pressed="false">${icon("phone", 18)}Pelanggan</button>
</div>
<p class="gcount" id="panduan-count" aria-live="polite"></p>
</div>
<div class="gscore" id="gscore" hidden>${benda("surat-jalan")}<p><strong id="gscore-n"></strong><span class="gprog-track" aria-hidden="true"><i id="gscore-bar"></i></span></p></div>
<section class="gpop" id="gpop" aria-labelledby="gpop-title">
<h2 id="gpop-title">Paling Sering Dicari</h2>
<ul class="gpop-grid">${popular}</ul>
</section>
<div class="gempty hidden" id="panduan-empty"><p>Tidak ada panduan yang cocok dengan pencarian Anda.</p><button type="button" class="cta sm soft" id="panduan-reset">Tampilkan semua panduan</button></div>
<section class="gall" aria-labelledby="gall-title">
<h2 id="gall-title">Semua Panduan</h2>
<div class="gtabs" id="gtabs" role="group" aria-label="Kelompok panduan">${tabs}</div>
<div class="ggrps" id="ggrps">${groupsHtml}</div>
</section>
</div></section>`
}

/** Single lightweight guide page `/panduan/<id>`: phone hides sidebar index; desktop keeps it sticky on the left. */
export function renderPanduanGuide(g: Guide, host: string): string {
  const idx = ORDERED_GUIDES.findIndex((x) => x.id === g.id)
  const prev = idx > 0 ? ORDERED_GUIDES[idx - 1] : undefined
  const next = idx >= 0 && idx < ORDERED_GUIDES.length - 1 ? ORDERED_GUIDES[idx + 1] : undefined
  const total = guideStepCount(g)
  const wm = WHO_META[g.who]
  const canonicalUrl = `https://${host}/panduan/${g.id}`
  const waHref = `https://wa.me/?text=${encodeURIComponent(`${g.title} — ${canonicalUrl}`)}`

  const here = groupOf(g.id)
  const sideNav = `<nav class="gsnav" aria-label="Daftar panduan"><a class="gsnav-all" href="/panduan" data-prefetch>${icon("book", 20)}Semua panduan</a>${GROUPS.map((grp) => `<details class="gsnav-g"${grp === here ? " open" : ""}><summary><span class="gsnav-ic gt-${grp.id}">${icon(grp.ic, 20)}</span><span>${e(grp.label)}</span></summary><ul>${grp.ids.map((id) => {
    const item = GUIDE_BY_ID.get(id)!
    const cur = id === g.id ? ' aria-current="page"' : ""
    return `<li><a href="/panduan/${e(id)}"${cur} data-prefetch data-done="${e(id)}">${e(item.nav)}</a></li>`
  }).join("")}</ul></details>`).join("")}</nav>`

  let n = 0
  const parts = g.parts
    .map((p, pi) => {
      const start = n + 1
      n += p.steps.length
      const steps = `<ol class="gsteps" start="${start}" style="counter-reset:gstep ${start - 1}">${p.steps.map((st, si) => `<li data-step-n="${start + si}"><span>${st.html.replace(/(\d) (k?g)\b/g, "$1&nbsp;$2")}</span></li>`).join("")}</ol>`
      return `<div class="gpart" id="bagian-${pi + 1}" data-from="${start}" data-title="${e(p.title ?? "")}">${p.title ? `<h2>${e(p.title)}</h2>` : ""}<div class="gpair${p.shot?.narrow ? " side" : ""}">${steps}${p.shot ? figure(p.shot, pi === 0) : ""}</div></div>`
    })
    .join("\n")

  return `<section class="sec tight gpage"><div class="wrap glayout">
<aside class="gside">${sideNav}</aside>
<article class="guide" id="${e(g.id)}" aria-labelledby="${e(g.id)}-title" data-total="${total}">
<div class="gtop-bar"><a class="gback" href="/panduan" data-prefetch>← Daftar panduan</a><button type="button" class="gprint-btn" id="gprint">${icon("print", 18)}Cetak panduan</button></div>
<header class="ghead"><div class="ghead-t">
<h1 id="${e(g.id)}-title">${e(g.title)}</h1>
<p class="gintro">${e(g.intro)}</p>
<ul class="gmeta"><li class="gwho-${wm.cls}">${icon(wm.ic, 18)}${e(wm.note)}</li><li>${icon("choose", 18)}${total} langkah</li><li>${icon("pin", 18)}<span>Menu: ${e(g.menu)}</span></li></ul>
<p class="gupd">Diperbarui <time datetime="${guideUpdated(g)}">${longDate(guideUpdated(g))}</time></p>
</div><span class="ghead-art gt-${here.id}">${art(g)}</span></header>
${g.need ? `<fieldset class="gneed"><legend>Siapkan Dulu</legend>${g.need.map((x) => `<label><input type="checkbox"><span>${e(x)}</span></label>`).join("")}<p class="gneed-ok">${icon("check", 20)}Siap, mulai dari langkah 1.</p></fieldset>` : ""}
<div class="gprog" id="gprog" hidden><p><strong id="gprog-txt">Langkah 1 dari ${total}</strong><span id="gprog-part"></span></p><button type="button" id="gprog-prev" aria-label="Bagian sebelumnya">${icon("right", 20)}</button><button type="button" id="gprog-next" aria-label="Bagian berikutnya">${icon("right", 20)}</button><span class="gprog-track" aria-hidden="true"><i id="gprog-bar"></i></span></div>
<div class="gparts">${parts}</div>
${guideShot(g) ? `<p class="gnote-mini"><span class="gdot-ex" aria-hidden="true">1</span> Angka jingga di gambar sama dengan nomor langkah. Ketuk gambar untuk memperbesar.</p>` : ""}
${g.tips ? `<div class="gtips"><h2>Kalau Ada Kendala</h2><ul>${g.tips.map((t) => `<li>${e(t)}</li>`).join("")}</ul></div>` : ""}
${g.source ? `<p class="gsrc">Sumber: Pusat Bantuan Mengantar, dibaca ${e(g.source.readOn)}. Ketentuannya bisa berubah; yang terbaru ada di artikelnya. <a href="${e(g.source.href)}" target="_blank" rel="noopener noreferrer">${e(g.source.title)}</a></p>` : ""}
<div class="gdone" id="gdone" hidden>${benda("surat-jalan")}<p id="gdone-t" aria-live="polite"><strong>Sudah bisa?</strong> Tandai supaya kemajuan Anda tercatat di perangkat ini.</p><button type="button" class="cta" id="gdone-b" aria-pressed="false">Sudah Paham</button></div>
${guideLinks(SEE[g.id]!, "Panduan Terkait")}
<nav class="gfoot" aria-label="Navigasi panduan">
${next ? `<a class="gnext gt-${groupOf(next.id).id}" href="/panduan/${e(next.id)}" data-prefetch><span class="gart">${art(next)}</span><span><small>Berikutnya:</small> <strong>${e(next.nav)}</strong></span>${icon("right", 24)}</a>` : ""}
<div class="gfoot-act">
${prev ? `<a class="gnav-lk" href="/panduan/${e(prev.id)}" data-prefetch>← Sebelumnya: ${e(prev.nav)}</a>` : ""}
<a class="cta sm gwa" href="${e(waHref)}" target="_blank" rel="noopener noreferrer">${whatsappMark(20)}Kirim ke WhatsApp</a>
</div>
</nav>
</article>
</div></section>
<dialog class="glight" id="glight" aria-labelledby="glight-cap">
<div class="glight-bar"><p id="glight-cap" class="glight-cap"></p><div class="glight-act"><a id="glight-raw" class="cta sm soft" href="#" target="_blank" rel="noopener noreferrer">Buka penuh</a><button type="button" id="glight-close" class="cta sm">Tutup</button></div></div>
<div class="glight-stage" id="glight-stage"></div>
</dialog>`
}

/** Finished guides, kept only on this device. Marks every link to one; without storage nothing is marked. */
const DONE_JS = `  var done={};try{done=JSON.parse(localStorage.getItem("ge_panduan")||"{}")||{}}catch(_){done={}}
  function markDone(){[].forEach.call(d.querySelectorAll("a[data-done]"),function(a){var y=!!done[a.getAttribute("data-done")];a.classList.toggle("is-done",y);var s=a.querySelector(".gok");if(y&&!s){s=d.createElement("span");s.className="gok";s.innerHTML='<span class="sr">Sudah paham</span>';a.appendChild(s)}else if(!y&&s)s.remove()})}
  markDone();`

const VALID_IDS_JSON = JSON.stringify(ORDERED_GUIDES.map((g) => g.id))

/**
 * Index script (works without JS except search/filter/redirect):
 * (1) Legacy `/panduan#<id>` redirects cleanly to `/panduan/<id>`.
 * (2) From 760 px the picture tiles show one group at a time; the phone unfolds groups in place, `Mulai dari sini` first.
 * (3) Instant search (with everyday synonyms) + role filter.
 * (4) Lightweight hover/touch prefetch for linked guide pages.
 */
export const PANDUAN_INDEX_SCRIPT = `<script>
(function(){
  var d=document,ids=${VALID_IDS_JSON};
  function goHash(){var h=(location.hash||"").replace(/^#/,"");if(h&&ids.indexOf(h)!==-1){location.replace("/panduan/"+h);return true}return false}
  if(goHash())return;addEventListener("hashchange",goHash);

  var grps=[].slice.call(d.querySelectorAll("details.ggrp"));
  var mq=matchMedia("(min-width:760px)"),tabs=[].slice.call(d.querySelectorAll(".gtab")),cur=grps[0]&&grps[0].getAttribute("data-grp");
  function syncOpen(){grps.forEach(function(g,i){var on=g.getAttribute("data-grp")===cur;g.open=mq.matches?on:(on||(i===0&&!cur));g.classList.toggle("off",mq.matches&&!on)});
    tabs.forEach(function(b){b.setAttribute("aria-pressed",b.getAttribute("data-tab")===cur?"true":"false")})}
  tabs.forEach(function(b){b.addEventListener("click",function(){cur=b.getAttribute("data-tab");syncOpen()})});
  syncOpen();if(mq.addEventListener)mq.addEventListener("change",function(){applyFilter()});

  var qEl=d.getElementById("panduan-cari"),cnt=d.getElementById("panduan-count"),emp=d.getElementById("panduan-empty"),rst=d.getElementById("panduan-reset"),pop=d.getElementById("gpop");
  var rBtns=[].slice.call(d.querySelectorAll(".groles button"));
  var role="semua";
  function applyFilter(){
    var words=(qEl?qEl.value:"").toLowerCase().trim().split(/\\s+/).filter(Boolean);
    var active=role!=="semua"||words.length>0,shown=0;
    grps.forEach(function(g){
      var inGrp=0;
      [].forEach.call(g.querySelectorAll("li[data-g-id]"),function(li){
        var who=(li.getAttribute("data-who")||"").split(" ");
        var blob=li.getAttribute("data-search")||"";
        var ok=(role==="semua"||who.indexOf(role)!==-1)&&words.every(function(w){return blob.indexOf(w)!==-1});
        li.classList.toggle("hidden",!ok);
        if(ok){inGrp++;shown++}
      });
      g.classList.toggle("hidden",inGrp===0);
      if(active){g.classList.remove("off");if(inGrp>0)g.open=true}
    });
    if(!active)syncOpen();
    if(pop)pop.classList.toggle("hidden",active);
    var box=d.getElementById("gtabs");if(box)box.classList.toggle("hidden",active);d.getElementById("ggrps").classList.toggle("found",active);
    if(emp)emp.classList.toggle("hidden",shown>0);
    if(cnt)cnt.textContent=active?"Menampilkan "+shown+" dari "+ids.length+" panduan.":"";
  }
  if(qEl)qEl.addEventListener("input",applyFilter);
  rBtns.forEach(function(btn){btn.addEventListener("click",function(){
    role=btn.getAttribute("data-role")||"semua";
    rBtns.forEach(function(b){b.setAttribute("aria-pressed",b===btn?"true":"false")});
    applyFilter();
  })});
  if(rst)rst.addEventListener("click",function(){
    role="semua";if(qEl)qEl.value="";
    rBtns.forEach(function(b){b.setAttribute("aria-pressed",b.getAttribute("data-role")==="semua"?"true":"false")});
    applyFilter();if(qEl)qEl.focus();
  });

${DONE_JS}
  var have=ids.filter(function(x){return done[x]}).length,sc=d.getElementById("gscore");
  if(have&&sc){sc.hidden=false;d.getElementById("gscore-n").textContent=have===ids.length?"Semua panduan selesai. Hebat!":have+" dari "+ids.length+" panduan sudah Anda pahami";d.getElementById("gscore-bar").style.width=Math.round(have/ids.length*100)+"%"}

  var pref={};
  function warm(a){var u=a&&a.getAttribute("href");if(!u||pref[u]||u.charAt(0)!=="/")return;pref[u]=1;var l=d.createElement("link");l.rel="prefetch";l.href=u;d.head.appendChild(l)}
  d.addEventListener("pointerenter",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[data-prefetch]");if(a)warm(a)},true);
  d.addEventListener("touchstart",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[data-prefetch]");if(a)warm(a)},{capture:true,passive:true});
  d.addEventListener("focusin",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[data-prefetch]");if(a)warm(a)},true);
})();
</script>`

/**
 * Guide page script (works without JS except lightbox, sticky step counter, print button and prefetch):
 * (1) Match zoom links to active source (`-hp.webp` at <= 700 px).
 * (2) In-page `<dialog>` lightbox.
 * (3) Thin sticky `Langkah X dari Y` progress marker, read again on every scrolled frame.
 *     The bar and the `Sudah Paham` card keep their room from the first paint (`visibility`), so filling them moves nothing.
 * (4) `Cetak panduan` button (`window.print()`).
 * (5) Hover/touch/focus prefetch for adjacent guides.
 */
export const PANDUAN_GUIDE_SCRIPT = `<script>
(function(){
  var d=document,mq=matchMedia("(max-width:700px)");
  function activeSrc(a){var s=a.querySelector("source"),i=a.querySelector("img");if(!i)return "";return mq.matches&&s?s.getAttribute("srcset").split(", ").pop().split(" ")[0]:i.getAttribute("src")}
  function syncShots(){[].forEach.call(d.querySelectorAll(".gshot a"),function(a){var u=activeSrc(a);if(u)a.setAttribute("href",u)})}
  syncShots();if(mq.addEventListener)mq.addEventListener("change",syncShots);

  var dlg=d.getElementById("glight"),dStage=d.getElementById("glight-stage"),dCap=d.getElementById("glight-cap"),dRaw=d.getElementById("glight-raw"),dClose=d.getElementById("glight-close"),opener=null,dImg=null;
  if(dlg&&dStage&&typeof dlg.showModal==="function"){
    [].forEach.call(d.querySelectorAll(".gshot a"),function(a){
      a.addEventListener("click",function(ev){
        if(ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||ev.button!==0)return;
        ev.preventDefault();opener=a;
        var src=activeSrc(a)||a.getAttribute("href"),img=a.querySelector("img"),cap=a.parentElement.querySelector("figcaption");
        if(!dImg){dImg=d.createElement("img");dImg.id="glight-img";dStage.appendChild(dImg)}
        dImg.src=src;dImg.alt=img?img.alt:"";
        dCap.textContent=cap?cap.textContent:"";
        dRaw.href=src;dlg.showModal();if(dClose)dClose.focus();
      });
    });
    if(dClose)dClose.addEventListener("click",function(){dlg.close()});
    dlg.addEventListener("click",function(ev){if(ev.target===dlg)dlg.close()});
    dlg.addEventListener("close",function(){if(opener){opener.focus();opener=null}});
  }

  var art=d.querySelector("article.guide"),prog=d.getElementById("gprog"),ptxt=d.getElementById("gprog-txt"),pbar=d.getElementById("gprog-bar");
  var items=[].slice.call(d.querySelectorAll("li[data-step-n]"));
  var secs=[].slice.call(d.querySelectorAll(".gpart")),pPart=d.getElementById("gprog-part"),bPrev=d.getElementById("gprog-prev"),bNext=d.getElementById("gprog-next"),at=0;
  if(art&&prog&&ptxt&&pbar&&items.length){
    var total=Number(art.getAttribute("data-total"))||items.length;
    function setStep(n){
      prog.hidden=false;ptxt.textContent="Langkah "+n+" dari "+total;pbar.style.width=Math.round((n/total)*100)+"%";
      items.forEach(function(li){li.classList.toggle("on",Number(li.getAttribute("data-step-n"))===n)});
      secs.forEach(function(s,i){if(Number(s.getAttribute("data-from"))<=n)at=i});
      pPart.textContent=secs[at].getAttribute("data-title")||"";
      bPrev.hidden=bNext.hidden=secs.length<2;bPrev.disabled=at===0;bNext.disabled=at===secs.length-1;
    }
    setStep(1);
    // A jump keeps its own step until the page has come to rest there; the reader's own scrolling ends it at once.
    var aim=null,rest=0;
    function settle(){var s=aim;aim=null;if(s)s.scrollIntoView({behavior:"instant",block:"start"})}
    function wait(){clearTimeout(rest);rest=setTimeout(settle,160)}
    function go(n){var s=secs[n];if(!s)return;aim=s;s.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"auto":"smooth",block:"start"});setStep(Number(s.getAttribute("data-from")));wait()}
    ["wheel","touchmove","keydown"].forEach(function(t){addEventListener(t,function(){aim=null},{passive:true})});
    bPrev.addEventListener("click",function(){go(at-1)});bNext.addEventListener("click",function(){go(at+1)});
    // The current step is the last one whose top has passed the line under the sticky bar.
    var line=228,due=0;
    function read(){due=0;var n=1;items.forEach(function(li){if(li.getBoundingClientRect().top<=line)n=Number(li.getAttribute("data-step-n"))});setStep(n)}
    addEventListener("scroll",function(){if(aim)wait();else if(!due)due=requestAnimationFrame(read)},{passive:true});
  }

${DONE_JS}
  var dn=d.getElementById("gdone"),db=d.getElementById("gdone-b"),dt=d.getElementById("gdone-t"),ask=dt?dt.innerHTML:"";
  if(dn&&db&&art){
    function paint(){var y=!!done[art.id];dn.hidden=false;dn.classList.toggle("yes",y);db.setAttribute("aria-pressed",y?"true":"false");db.textContent=y?"Batalkan Tanda":"Sudah Paham";
      if(y){var n=Object.keys(done).length;dt.innerHTML="<strong>Hebat, satu lagi beres!</strong> "+n+" dari ${GUIDES.length} panduan sudah Anda pahami."}else dt.innerHTML=ask}
    db.addEventListener("click",function(){if(done[art.id])delete done[art.id];else done[art.id]=1;try{localStorage.setItem("ge_panduan",JSON.stringify(done))}catch(_){}paint();markDone()});
    paint();
  }

  var pr=d.getElementById("gprint");
  if(pr)pr.addEventListener("click",function(){window.print()});

  var pref={};
  function warm(a){var u=a&&a.getAttribute("href");if(!u||pref[u]||u.charAt(0)!=="/")return;pref[u]=1;var l=d.createElement("link");l.rel="prefetch";l.href=u;d.head.appendChild(l)}
  d.addEventListener("pointerenter",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[data-prefetch]");if(a)warm(a)},true);
  d.addEventListener("touchstart",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[data-prefetch]");if(a)warm(a)},{capture:true,passive:true});
  d.addEventListener("focusin",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[data-prefetch]");if(a)warm(a)},true);
})();
</script>`
