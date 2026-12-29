// `/panduan` — step-by-step user guide for gerai owners and Kasir staff (plain Indonesian, readers 35–55+).
// Content is data (`GUIDES`), rendered by `renderPanduan`. Every screenshot is produced by `scripts/panduan/` from
// the real screens with synthetic data; the numbered markers in an image match the numbered steps beside it. Screens
// are captured as Kasir wherever possible so no cost, margin, balance or discount figure appears on a public page
// (visual 09 §6.2).
import { appealRuleText, WEIGHT_APPEAL_RULES, WEIGHT_APPEAL_SOURCE } from "@gx/domain/claims"
import { escapeHtml as e } from "../http/pages"
import SHOT_SIZES from "./panduan-shots.json"

/** What the 4-digit check opens on the public tracking page (spec 05 §3); the same sentence on every brand page. */
export const LAST4_NOTE = "Setelah paket terkirim, nama penerima dapat dibuka dengan 4 angka terakhir nomor HP penerima. Nomor HP, alamat, dan nilai COD tidak pernah ditampilkan."

export interface GuideShot {
  /** File stem under `/panduan/` (`<file>.webp`, plus `<file>-hp.webp` for narrow screens). */
  file: string
  /** What the image shows, for screen readers and when images are off (10–125 chars). */
  alt: string
  /** Visible caption under the image. */
  caption: string
  /** Derived: a picture at most NARROW_MAX_PX wide (a single card, a dialog) sits beside its steps on desktop. */
  narrow: boolean
}

export interface GuideStep {
  /** Step text. May contain `<strong>` for the exact label printed on a button or field. */
  html: string
}

export interface GuidePart {
  /** Optional heading inside a guide when it has more than one screen. */
  title?: string
  steps: GuideStep[]
  shot?: GuideShot
}

export interface Guide {
  id: string
  /** Short label in the table of contents. */
  nav: string
  title: string
  /** Who does this: shown as a small role pill and used by the progressive role filter. */
  who: "Pemilik" | "Kasir" | "Pemilik & Kasir" | "Pelanggan"
  /** One or two sentences: when you need this guide and what you end up with. */
  intro: string
  /** What to have ready before starting. */
  need?: string[]
  parts: GuidePart[]
  /** "Kalau ada kendala" notes: the mistakes people actually make. */
  tips?: string[]
  /** Mengantar help article the rules come from. Its rules can change, so the day we read it is shown. */
  source?: { href: string; title: string; readOn: string }
}

/** Pixel sizes of every WebP, written by scripts/panduan/optimize.mjs. */
const SIZES = SHOT_SIZES as Record<string, { w: number; h: number }>
/** Every image the page may request: the allow-list entry for the brand asset route. */
export const PANDUAN_ASSETS: string[] = Object.keys(SIZES).map((k) => `/panduan/${k}.webp`)
/** Widest picture that still leaves a readable column of steps beside it (the guide column is 808 px on desktop). */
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
    nav: "Daftar gerai",
    title: "Mendaftar sebagai gerai mitra",
    who: "Pemilik",
    intro: "Dilakukan satu kali di awal. Anda mengisi data gerai, menentukan alamat tempat kurir menjemput paket, lalu membuat akun dengan kode verifikasi dari email. Gerai aktif begitu kode benar, dan akun pengiriman Mengantar dibuat otomatis.",
    need: ["Alamat email yang aktif (kode verifikasi dikirim ke sini)", "Nomor WhatsApp gerai", "Alamat lengkap toko: kecamatan, kelurahan, nama jalan, nomor, dan nama penanggung jawab penjemputan"],
    parts: [
      {
        title: "Langkah 1 dari 3 — Identitas gerai",
        steps: [
          s(`Buka halaman ${b("Daftar Gerai")}. Isi ${b("Nama gerai")}. Alamat situs gerai (contoh: <code>namagerai.geraimitra.com</code>) dibuat otomatis dari nama ini, langsung diperiksa ketersediaannya, dan bisa diganti lewat tombol ${b("Ubah")}.`),
          s(`Isi ${b("WhatsApp gerai")} dan ${b("Email untuk akun Mengantar")}. Email ini satu-satunya jalan masuk ke akun Mengantar gerai Anda nanti, jadi pakai email yang benar-benar Anda pegang.`),
          s(`Tekan ${b("Lanjut ke Titik Jemput")}.`),
        ],
        shot: shot("daftar-4-gerai", "Formulir pendaftaran langkah 1: nama gerai, alamat situs otomatis, WhatsApp gerai, dan email akun Mengantar", "Alamat situs gerai muncul otomatis di bawah nama gerai."),
      },
      {
        title: "Langkah 2 dari 3 — Titik jemput kurir",
        steps: [
          s(`Ketik nama kecamatan di kolom ${b("Kecamatan")} lalu pilih dari daftar. Kolom ${b("Kelurahan / desa")} langsung terbuka: pilih kelurahan toko agar titik jemput tepat. Kode pos terisi otomatis (tekan ${b("Ubah kode pos")} bila berbeda).`),
          s(`Isi ${b("Alamat lengkap titik jemput")}: nama jalan, nomor, RT/RW, dan patokan agar kurir mudah menemukan toko.`),
          s(`Isi ${b("Nama kontak jemput")} (nama penanggung jawab di toko) dan ${b("HP kontak jemput")}.`),
          s(`Centang persetujuan, lalu tekan ${b("Lanjut ke Akun")}.`),
        ],
        shot: shot("daftar-5-titik-jemput", "Formulir pendaftaran langkah 2: Kecamatan, Kelurahan, alamat titik jemput, kontak jemput, dan tombol Lanjut ke Akun", "Alamat ini yang didatangi kurir saat menjemput paket."),
      },
      {
        title: "Langkah 3 dari 3 — Akun pemilik",
        steps: [
          s(`Email terisi dari email akun Mengantar (tekan ${b("Ganti")} bila ingin memakai email lain) dan ${b("Nama lengkap")} dari kontak jemput; ubah bila perlu.`),
          s(`Buat ${b("Kata sandi")} minimal 8 karakter. Catat di tempat aman.`),
          s(`Tekan ${b("Kirim Kode")}. Kode 6 angka dikirim ke email itu.`),
        ],
        shot: shot("daftar-3-akun", "Formulir pendaftaran langkah 3: email, nama lengkap, kata sandi, dan tombol Kirim Kode", "Email dan kata sandi ini dipakai untuk masuk ke aplikasi."),
      },
      {
        steps: [
          s(`Buka email, salin kodenya, lalu isi di kolom ${b("Kode verifikasi")}. Isian sebelumnya tetap tersimpan selama Anda membuka aplikasi email.`),
          s(`Tekan ${b("Verifikasi & Daftarkan")}.`),
        ],
        shot: shot("daftar-2-kode", "Formulir pendaftaran: kolom kode verifikasi 6 angka dan tombol Verifikasi & Daftarkan", "Kode 6 angka dari email diisi di sini."),
      },
      {
        steps: [s(`Selesai. Halaman ${b("Status Pendaftaran")} menunjukkan gerai sudah aktif dan apakah akun Mengantar sudah terhubung. Tekan ${b("Masuk ke Beranda")} untuk mulai; Anda juga menerima email konfirmasi.`)],
        shot: shot("daftar-6-status", "Halaman Status Pendaftaran setelah formulir dikirim: gerai aktif", "Gerai langsung aktif setelah formulir dikirim."),
      },
    ],
    tips: [
      "Kode verifikasi tidak masuk? Periksa folder Spam atau Promosi. Tombol Kirim ulang bisa ditekan setelah 30 detik.",
      "Kecamatan tidak ditemukan? Ketik minimal 3 huruf lalu pilih dari daftar yang muncul, jangan diketik sampai habis.",
      "Pengajuan diminta diperbaiki? Masuk lagi ke akun Anda lalu tekan Perbaiki pengajuan—isian lama sudah tersimpan sehingga Anda tinggal memperbaiki bagian yang diminta.",
    ],
  },
  {
    id: "persiapan",
    nav: "Persiapan pertama",
    title: "Menyiapkan gerai setelah aktif",
    who: "Pemilik",
    intro: "Empat hal yang perlu disiapkan sebelum melayani pelanggan pertama: profil dan titik jemput, saldo Mengantar, printer label, dan akun untuk kasir. Semuanya ada di menu Pengaturan.",
    parts: [
      {
        title: "Profil gerai dan pin lokasi jemput",
        steps: [
          s(`Buka ${b("Pengaturan")} lalu ${b("Profil Gerai")}. Anda bisa mengunggah ${b("Logo gerai")} dan mengisi ${b("Jam buka")} supaya tampil di situs gerai dan struk pelanggan.`),
          s(`Di bagian ${b("Alamat jemput")}, tekan ${b("Pakai lokasi saya")} saat berada di toko atau geser pin di peta agar kurir (termasuk Pos Indonesia) mendapat titik jemput yang tepat, lalu tekan ${b("Simpan")}.`),
        ],
        shot: shot("siap-0-profil", "Halaman Profil Gerai: logo, identitas toko, kolom Kecamatan dan Kelurahan, tombol Pakai lokasi saya, dan peta titik jemput", "Titik pin di peta membantu kurir menemukan lokasi toko tanpa salah alamat."),
      },
      {
        title: "Akun Mengantar dan saldo ongkir",
        steps: [
          s(`Buka ${b("Pengaturan")} lalu ${b("Mengantar")}. Tulisan ${b("Status otomatis aktif")}, ${b("Webhook aktif")}, atau ${b("Sinkron otomatis aktif")} berarti gerai sudah terhubung; status kiriman diperbarui otomatis.`),
          s(`Tekan ${b("Buka Mengantar")}. Saat pertama kali masuk, tekan ${b("Lupa Password")} di halaman Mengantar untuk membuat kata sandi, memakai email akun Mengantar yang Anda isi saat mendaftar.`),
          s(`Isi saldo di Mengantar. Saldo inilah yang terpotong setiap kali resi Non-COD terbit.`),
        ],
        shot: shot("siap-1-mengantar", "Halaman Pengaturan Mengantar: status koneksi Sinkron otomatis aktif dan tombol Buka Mengantar", "Koneksi ke Mengantar dan jalan masuk untuk isi saldo."),
      },
      {
        title: "Printer label",
        steps: [
          s(`Buka ${b("Pengaturan")} lalu ${b("Printer & Struk")}.`),
          s(`Pilih ${b("Format label bawaan")} sesuai kertas di printer Anda. Kalau ragu, pakai ${b("10×15 · Paket + Bukti")}: satu lembar berisi label paket dan bukti kirim untuk pelanggan.`),
          s(`Tekan ${b("Cetak Uji Contoh")}. Ini memakai data contoh: tidak membuat kiriman dan tidak memotong saldo.`),
        ],
        shot: shot("siap-3-printer", "Halaman Printer dan Struk: pilihan format label bawaan, pratinjau label, dan tombol Cetak Uji Contoh", "Pratinjau berubah langsung mengikuti format kertas yang dipilih."),
      },
      {
        title: "Ketebalan cetak di perangkat ini",
        steps: [s(`Kalau barcode tampak pudar di kertas thermal tipis, gulir ke bawah lalu ganti ${b("Ketebalan cetak")} ke ${b("Tebal")}. Pengaturan ini langsung tersimpan khusus untuk perangkat yang sedang dipakai.`)],
        shot: shot("siap-4-tebal", "Kartu Printer di perangkat ini dengan pilihan ketebalan cetak Normal dan Tebal", "Pilihan Tebal membuat garis barcode lebih pekat saat dipindai kurir."),
      },
      {
        title: "Mengundang kasir & mengatur izin COD",
        steps: [
          s(`Buka ${b("Pengaturan")} lalu ${b("Anggota")}.`),
          s(`Ketik email kasir di ${b("Undang kasir")}, lalu tekan ${b("Kirim Undangan")}. Kasir membuka tautan di emailnya untuk mengisi nama dan kata sandi sendiri (undangan berlaku 7 hari).`),
          s(`Atur tombol geser ${b("Kasir boleh bayar COD")} bila kasir diizinkan menyerahkan uang pencairan COD ke pengirim di loket. Bila dimatikan, hanya pemilik yang boleh mencairkannya.`),
        ],
        shot: shot("siap-2-anggota", "Halaman Anggota: daftar anggota, formulir undang kasir lewat email, dan pengaturan izin kasir bayar COD", "Kasir punya akun sendiri; kata sandi pemilik tidak perlu dibagikan."),
      },
    ],
    tips: [
      "Kasir tidak bisa melihat harga modal, laba, dan saldo. Angka itu hanya tampil di akun pemilik.",
      "Ingin memilih ekspedisi mana saja yang tampil di kasir, atau mengubah cara serah (Dijemput kurir / Antar ke agen)? Atur di Pengaturan › Ekspedisi Aktif.",
      "Ingin melihat diskon ongkir gerai? Buka Pengaturan › Ekspedisi Aktif (hanya di akun pemilik). Diskon tertulis di setiap layanan. Tulisan “sesuai” berarti diskon mitra sudah berlaku di akun Mengantar gerai. Tulisan “menunggu penyesuaian” berarti diskon mitra sedang diterapkan oleh tim Mengantar. Selama menunggu, laba gerai dihitung dari diskon yang benar-benar didapat akun gerai. Gerai tidak perlu melakukan apa pun.",
      "Ingin paket dijadwalkan jemput pada jam tertentu? Di Pengaturan › Ekspedisi Aktif, pilih Jam jemput utama: pukul 10.00 sampai 18.00 WIB, atau Secepatnya. Jam itu dipakai bila kiriman terbit paling lambat sekitar 2 jam sebelumnya. Selain itu, dipakai jadwal terdekat. Kurir belum tentu datang tepat pada jam itu.",
      "Ingin menawarkan bubble wrap, kardus, atau biaya layanan loket? Tambahkan itemnya di Pengaturan › Packing & Biaya.",
      "Kasir berhenti bekerja? Buka Pengaturan › Anggota, tekan Cabut Akses di sebelah namanya.",
      "Menghubungkan toko online lewat Pengaturan › API & MCP? Isi Kata sandi GeraiExpress Anda sebelum menekan Buat Kunci. Kuncinya hanya tampil sekali, jadi langsung simpan di tempat aman.",
      "Di komputer, atur ukuran kertas di driver printer sama dengan label (misalnya 100×150 mm) dan skala cetak 100%.",
    ],
  },
  {
    id: "mengenal",
    nav: "Mengenal layar",
    title: "Mengenal layar utama",
    who: "Pemilik & Kasir",
    intro: "Begitu masuk, Anda melihat Beranda. Enam bagian ini yang paling sering dipakai sehari-hari, baik di komputer maupun di HP.",
    parts: [
      {
        steps: [
          s(`${b("Buat Kiriman")}: menu untuk mulai melayani pelanggan. Di komputer ada di menu kiri (di atasnya ada tombol ${b("Pindai QR")}); di HP berupa tombol ${b("+ Buat")} di tengah bawah.`),
          s(`${b("Cek Ongkir & Resi")}: bandingkan ongkir tanpa membuat kiriman, atau lacak paket pelanggan dengan cepat. Di HP ada di deretan pintasan Beranda.`),
          s(`${b("Kiriman")}: daftar semua paket, serah terima ke kurir, cetak resi massal, meja retur, dan kendala klaim.`),
          s(`${b("Perlu dikerjakan")}: pengingat harian yang langsung bisa diketuk, misalnya paket belum dibayar atau menunggu dijemput kurir.`),
        ],
        shot: shot("mulai-dashboard", "Beranda kasir dengan empat penanda: menu Buat Kiriman, Cek Ongkir dan Resi, Kiriman, dan kotak Perlu dikerjakan", "Beranda: tampilan pertama setelah masuk. Di HP, menu lainnya ada di tombol Menu pojok kanan bawah."),
      },
      {
        title: "Cari cepat & memperbesar tulisan",
        steps: [
          s(`Pakai kotak ${b("Cari menu, INV, resi, atau HP…")} di bagian atas (ikon kaca pembesar di HP) untuk melompat ke menu mana saja atau langsung mencari kiriman tanpa bolak-balik halaman.`),
          s(`Huruf terasa kecil? Ketuk ikon profil di kanan atas, lalu pilih ${b("Ukuran Teks")} (${b("100%")}, ${b("112%")}, atau ${b("125%")}). Di menu yang sama juga ada tautan ${b("Halaman Publik Gerai")} dan ${b("Bantuan & Panduan")}.`),
        ],
        shot: shot("mengenal-2-akun", "Bilah atas dan menu akun dengan kolom pencarian cepat serta pilihan Ukuran Teks 100, 112, dan 125 persen", "Atur ukuran huruf sesuai kenyamanan mata Anda kapan saja."),
      },
    ],
    tips: [
      "Di akun pemilik, Beranda juga menampilkan ringkasan harian, grafik pengiriman, dan menu Keuangan untuk memantau kas loket serta saldo Mengantar.",
      "Masuk tanpa kata sandi juga bisa. Di halaman Masuk tekan Masuk dengan Kode Email, isi email Anda, lalu tekan Kirim Kode. Ketik kode 8 angka dari email itu; berlaku 10 menit. Jangan berikan kodenya kepada siapa pun.",
      "Lupa kata sandi saat mau masuk? Tekan Lupa kata sandi di halaman Masuk, lalu ikuti tautan yang dikirim ke email Anda.",
    ],
  },
  {
    id: "cek-ongkir",
    nav: "Cek ongkir",
    title: "Cek ongkir untuk pelanggan",
    who: "Kasir",
    intro: "Pelanggan bertanya “kirim ke sana berapa?” — jawab dari sini tanpa membuat kiriman dulu.",
    need: ["Kecamatan tujuan", "Berat paket (timbang dulu)"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Cek Ongkir & Resi")} lalu ${b("Cek Ongkir")}. Ketik nama kecamatan tujuan di kolom ${b("Kecamatan tujuan")}.`),
          s(`Pilih kecamatan yang benar dari daftar. Perhatikan kota dan provinsinya, karena nama kecamatan bisa sama.`),
        ],
        shot: shot("ongkir-1-kecamatan", "Halaman Cek Ongkir: kolom kecamatan tujuan diisi tebet dan daftar hasil pencarian wilayah", "Ketik minimal 3 huruf, lalu pilih dari daftar."),
      },
      {
        steps: [
          s(`Daftar ekspedisi muncul otomatis, diurutkan dari yang paling murah. Tanda ${b("Termurah")} dan ${b("Tercepat")} membantu pelanggan memilih; untuk paket 5 kg ke atas (Non-COD), tab ${b("Kargo ≥ 5 kg")} terbuka otomatis.`),
          s(`Pelanggan setuju? Tekan ${b("Buat Kiriman")} pada ekspedisi yang dipilih. Anda langsung dibawa ke layar kiriman dengan tujuan, berat, dan ekspedisi yang sudah terisi.`),
        ],
        shot: shot("ongkir-2-hasil", "Hasil cek ongkir: daftar ekspedisi dengan tarif publik, tanda Termurah dan Tercepat, serta tombol Buat Kiriman", "Harga yang tampil adalah harga untuk pelanggan."),
      },
    ],
    tips: [
      "Paket besar tapi ringan (bantal, boneka)? Buka + Ukuran P×L×T, Packing & Opsi Lain lalu isi ukurannya. Ongkir memakai berat volume bila lebih besar dari berat timbangan.",
      "Paket berisi baterai, cairan, atau parfum? Centang Barang berbahaya (DG) di bagian yang sama—hanya ekspedisi yang mendukung (SiCepat & iDexpress) yang akan tampil.",
      "Beberapa ekspedisi baru menampilkan tarif setelah Nilai barang diisi. Keterangannya tertulis di barisnya.",
    ],
  },
  {
    id: "kirim",
    nav: "Kirim paket",
    title: "Membuat kiriman dan mencetak resi",
    who: "Kasir",
    intro: "Alur utama di loket: dari pelanggan datang sampai resi tercetak. Semua dikerjakan di satu layar.",
    need: ["Nama dan nomor HP pengirim", "Nama, nomor HP, dan alamat penerima", "Paket sudah ditimbang"],
    parts: [
      {
        title: "Pengirim dan penerima",
        steps: [
          s(`Tekan ${b("Buat Kiriman")}. Di kotak ${b("Pengirim")}, pilih nama pelanggan. Pelanggan baru? Tekan ${b("Pengirim Baru")}.`),
          s(`Di kotak ${b("Penerima")}, pilih dari daftar atau tekan ${b("Penerima Baru")}. Kecamatan penerima otomatis menjadi tujuan kiriman. Mau cek harga dulu sebelum mendata penerima? Tekan ${b("Cek ongkir tanpa penerima")}.`),
        ],
        shot: shot("kirim-1-pengirim-penerima", "Layar Kiriman Satuan: daftar pilihan pengirim di kiri dan daftar pilihan penerima di kanan", "Pelanggan lama tinggal dipilih; ketik nama atau nomor HP untuk mencari."),
      },
      {
        title: "Detail paket",
        steps: [
          s(`Pilih ${b("Non-COD")} bila ongkir dibayar pelanggan di loket.`),
          s(`Isi berat. Tombol cepat ${b("500 g")}, ${b("1 kg")}, ${b("2 kg")}, ${b("5 kg")}, ${b("10 kg")} bisa dipakai. Bila paket butuh bubble wrap, ukuran P×L×T, atau instruksi kurir, buka ${b("+ Ukuran P×L×T, Packing & Opsi Lain")}.`),
          s(`Tulis ${b("Isi paket")} dengan jujur, misalnya “Pakaian”, beserta jumlah barangnya.`),
        ],
        shot: shot("kirim-2-detail-paket", "Kotak Detail Paket: pilihan Non-COD, COD Barang, COD Ongkir, berat paket, dan isi paket", "Berat boleh diisi dalam gram atau kg."),
      },
      {
        title: "Pilih ekspedisi",
        steps: [s(`Ongkir dihitung otomatis. Ketuk atau pilih baris ekspedisi yang diinginkan pelanggan (di komputer bisa menekan barisnya atau tombol ${b("Pilih")}).`)],
        shot: shot("kirim-3-pilih-ekspedisi", "Kotak Pilihan Ekspedisi: daftar kurir dengan estimasi dan tarif publik, J&T Express dipilih", "Baris yang dipilih diberi tanda biru."),
      },
      {
        title: "Bayar dan cetak",
        steps: [
          s(`Pilih cara bayar: ${b("QRIS gerai")}, ${b("Tunai")}, ${b("Transfer")}, atau ${b("Bayar nanti")}.`),
          s(`Kalau tunai, isi ${b("Uang diterima")} atau tekan tombol cepat ${b("Uang pas")}. Kembalian dihitung otomatis.`),
          s(`Centang ${b("Isi paket bukan barang terlarang atau berbahaya")} setelah menanyakannya ke pelanggan.`),
          s(`Tekan ${b("Tandai Lunas & Cetak")}.`),
        ],
        shot: shot("kirim-4-bayar", "Kotak Ringkasan dan Pembayaran: total bayar di loket, cara bayar Tunai, uang diterima, kembalian, dan tombol Tandai Lunas", "Jumlah di tombol sama dengan yang ditagih ke pelanggan."),
      },
      {
        steps: [
          s(`Resi terbit. Nomor resi dari ekspedisi tampil di layar setelah tulisan Resi (tekan ${b("Salin Resi")} bila ingin dikirim ke WhatsApp pelanggan).`),
          s(`Jendela cetak terbuka otomatis; bila sudah ditutup, tekan ${b("Cetak Label")}. Tempel label di paket, lalu berikan bukti kirim ke pelanggan.`),
        ],
        shot: shot("kirim-5-resi-terbit", "Layar setelah resi terbit: uang kembalian, nomor resi, tombol Salin Resi, status Lunas, dan tombol Cetak Label", "Resi terbit dalam beberapa detik."),
      },
      {
        title: "Pelanggan sudah mengisi dari rumah",
        steps: [s(`Kode QR-nya tidak bisa dipindai? Buka ${b("Kiriman")} lalu tab ${b("Draf QR")}, cari nama pelanggan, dan tekan ${b("Proses di Loket")}. Datanya langsung terisi seperti hasil pindai.`)],
      },
    ],
    tips: [
      "Tombol utama tidak bisa ditekan? Biasanya ada yang belum diisi: pengirim, penerima, ekspedisi, isi paket, uang diterima (jika tunai), atau centang barang terlarang.",
      "Muncul “Menunggu saldo”? Saldo Mengantar gerai tidak cukup (hanya untuk Non-COD; kiriman COD tidak memakai saldo). Kiriman sudah tersimpan—jangan buat ulang; lihat panduan Lunasi & batalkan setelah pemilik mengisi saldo.",
      "Pelanggan belum bayar? Pilih Bayar nanti. Kiriman tercatat “Belum dibayar” dan muncul di pengingat Beranda.",
      "Untuk Non-COD, isi Nilai barang sesuai harga barang. Nilai ini menjadi dasar penggantian Mengantar bila paket hilang atau rusak, tanpa biaya tambahan. Wajib diisi untuk Anteraja, Pos, dan SPX.",
      "Punya tablet atau HP kedua di meja loket? Tekan Layar Pelanggan di kanan atas Kiriman Satuan untuk menampilkan rincian ongkir dan QRIS langsung ke hadapan pelanggan.",
    ],
  },
  {
    id: "cetak",
    nav: "Cetak label",
    title: "Mencetak dan mencetak ulang label",
    who: "Kasir",
    intro: "Label dicetak dari jendela Pratinjau & Atur Cetak. Jendela ini muncul setelah resi terbit, dan bisa dibuka lagi dari halaman kiriman.",
    parts: [
      {
        steps: [
          s(`Pilih ukuran kertas yang terpasang di printer: ${b("10×15 · Paket + Bukti")}, ${b("10×10 · Paket saja")}, ${b("10×15 · Paket saja")}, atau ${b("Roll 58 mm")} (untuk printer thermal Bluetooth atau USB).`),
          s(`Periksa pratinjau: nama penerima, tujuan, dan tulisan ${b("NON-COD")} atau ${b("COD")} harus benar.`),
          s(`Tekan ${b("Cetak")} (untuk roll 58 mm: ${b("Cetak Bluetooth")} atau ${b("Cetak lewat Sistem")}). Di komputer dengan printer biasa atau bila ingin mencetak lewat dialog sistem, pakai ${b("Buka PDF / Cetak Sistem")} atau ${b("Unduh PDF")}.`),
        ],
        shot: shot("cetak-1-laci", "Jendela Pratinjau dan Atur Cetak: empat pilihan ukuran kertas, tombol Cetak dan Buka PDF, serta pratinjau label 100×150 mm", "Pratinjau menampilkan label persis seperti yang akan tercetak."),
      },
    ],
    tips: [
      "Label rusak atau kertas macet? Cetak ulang dari halaman kiriman. Anda diminta menulis alasan singkat (misalnya “label sobek”) supaya tidak ada label ganda yang tertempel di paket lain.",
      "Mau mencetak banyak resi sekaligus dalam satu PDF? Buka Kiriman › Cetak Resi Massal—pilih hingga 50 paket pada tab Belum Cetak, lalu tekan Cetak.",
      "Hasil cetak terpotong? Ukuran kertas di printer tidak sama dengan format yang dipilih. Samakan dulu, lalu cetak dengan skala 100% tanpa tepi kosong.",
    ],
  },
  {
    id: "cod",
    nav: "Kirim & cairkan COD",
    title: "Kiriman COD dan pencairan ke pengirim",
    who: "Pemilik & Kasir",
    intro: "Untuk pelanggan yang berjualan online: pembeli membayar ke kurir saat paket tiba. Setelah dana masuk ke saldo Mengantar, hak penjual dicairkan dari halaman detail kiriman.",
    need: ["Nomor WhatsApp pengirim sudah terverifikasi (lihat tanda “WA terverifikasi” di bawah namanya)", "Harga barang yang harus ditagih ke pembeli (minimal Rp 10.000)"],
    parts: [
      {
        title: "Membuat kiriman COD",
        steps: [
          s(`Di Detail Paket, pilih ${b("COD Barang")}.`),
          s(`Isi ${b("Harga barang (COD)")} sesuai harga jual pelanggan.`),
          s(`Pilih siapa yang menanggung ${b("Biaya COD")}: ${b("Dibayar penerima")} (ditambahkan ke tagihan pembeli), ${b("Dipotong pengirim")} (dipotong dari uang penjual), atau ${b("COD all-in")} (pembeli cukup membayar tepat sebesar harga barang).`),
        ],
        shot: shot("cod-1-harga-barang", "Kotak Detail Paket untuk COD: pilihan COD Barang, kolom harga barang COD, dan pilihan penanggung biaya COD", "Tiga isian yang membedakan COD dari kiriman biasa."),
      },
      {
        steps: [
          s(`Periksa ringkasan sebelum mencetak: ${b("Ditagih kurir ke penerima")} adalah uang yang dibayar pembeli; ${b("Estimasi cair ke pengirim")} adalah uang yang nanti diterima penjual.`),
          s(`Bacakan kedua angka itu ke pelanggan, lalu tekan ${b("Simpan & Cetak")}. Tidak ada ongkir yang dibayar di loket (kecuali tambahan packing).`),
        ],
        shot: shot("cod-2-ringkasan", "Ringkasan kiriman COD: ongkir, tagihan kurir ke penerima, estimasi cair ke pengirim, dan bayar di loket Rp 0", "Pastikan pelanggan setuju dengan kedua angka ini."),
      },
      {
        title: "Mencairkan uang COD ke pengirim",
        steps: [
          s(`Setelah paket diterima pembeli dan dana COD masuk ke saldo Mengantar, buka detail INV di menu ${b("Kiriman")}. Periksa baris ${b("Hak COD pengirim")} untuk melihat sisa yang harus dibayarkan.`),
          s(`Isi ${b("Nominal pencairan")} lalu pilih cara bayar ke pengirim: ${b("Tunai")} atau ${b("Transfer")}.`),
          s(`Tekan ${b("Cairkan ke Pengirim")} untuk mencatat uang sudah diserahkan.`),
        ],
        shot: shot("cod-3-cairkan", "Detail kiriman COD: hak COD pengirim, kolom nominal pencairan, Tunai atau Transfer, dan tombol Cairkan ke Pengirim", "Pencairan tercatat di riwayat pembayaran kiriman."),
      },
      {
        title: "Melihat COD yang belum dibayarkan",
        steps: [s(`Pemilik membuka ${b("Keuangan")}, lalu menekan ${b("Lihat daftar")} di bawah ${b("Utang COD ke pengirim")}. Daftar ${b("Belum dibayarkan ke pengirim")} mulai dari yang terlama. Buka INV-nya untuk mencatat pembayaran. Tanda “Retur atau hilang, periksa dulu” berarti uangnya jangan diserahkan sebelum paketnya diperiksa.`)],
      },
    ],
    tips: [
      "Saat memilih penerima, perhatikan lencana Riwayat COD & Skor Mengantar (Aman, Waspada, atau Risiko tinggi) untuk membantu penjual menghindari pembeli yang sering menolak COD.",
      "Pemilik dapat mencairkan lebih dulu sebelum dana cair di Mengantar dengan mengisi kolom Alasan bayar sebelum cair. Untuk mengizinkan kasir mencairkan COD yang sudah cair, aktifkan Kasir boleh bayar COD di Pengaturan › Anggota.",
      "Pembeli menolak paket? Paket kembali ke gerai sebagai retur. Lihat panduan Paket retur di bawah.",
      "COD Ongkir dipakai bila pembeli hanya membayar ongkirnya saat paket tiba, tanpa harga barang. Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir. Untuk barang berharga, pilih Non-COD dan isi Nilai barang.",
    ],
  },
  {
    id: "cod-fiktif",
    nav: "Kenali COD fiktif",
    title: "Mengenali order COD fiktif",
    who: "Pemilik & Kasir",
    intro: "Kiriman memakai akun Mengantar gerai, jadi order COD fiktif dari pengirim bisa berdampak ke akun gerai. Periksa sebelum resi terbit.",
    parts: [
      {
        steps: [
          s("Untuk pengirim yang baru dikenal, minta lihat bukti pesanannya. Cocokkan nama penerima, isi paket, dan harga barang COD."),
          s("Waspadai tanda ini: barang tidak dipesan penerima, isi tidak sesuai pesanan, banyak nomor penerima yang salah, minta resi tanpa membawa paket, atau COD hanya dipakai untuk mencairkan uang tunai."),
          s("Lihat lencana riwayat COD di bawah nama penerima. Lencana itu tanda untuk memeriksa lagi, bukan bukti penipuan."),
          s("Bila masih ragu, jangan terbitkan resi dulu dan beri tahu pemilik gerai."),
        ],
      },
    ],
    tips: [
      "Menurut Mengantar, akun yang terbukti melanggar dapat ditinjau selama 90 hari. Dana yang tertahan tidak bisa ditarik selama peninjauan.",
      "Tanyakan dengan sopan. Pengirim baru belum tentu bermasalah, dan bukti pesanan biasanya mudah ditunjukkan.",
    ],
    source: { href: "https://help.mengantar.com/id/articles/14715377-kenali-aktivitas-fraud-dan-penyalahgunaan-layanan-mengantar", title: "Kenali Aktivitas Fraud dan Penyalahgunaan Layanan Mengantar", readOn: "25 Desember 2026" },
  },
  {
    id: "pengirim-baru",
    nav: "Pelanggan baru",
    title: "Menambah dan memverifikasi pelanggan baru",
    who: "Kasir",
    intro: "Pelanggan yang baru pertama kali kirim cukup didata sekali. Kunjungan berikutnya tinggal dipilih dari daftar.",
    parts: [
      {
        title: "Menyimpan pengirim baru",
        steps: [
          s(`Di kotak Pengirim tekan ${b("Pengirim Baru")}. Pilih ${b("Umum")} untuk pelanggan umum, atau ${b("Dropship")} untuk mencatat data toko pelanggan (nama toko hanya tercetak di label bila fitur ini sudah aktif untuk gerai Anda dan dinyalakan di ${b("Pengaturan › Label & Privasi")}). Isi ${b("Nama pengirim")} (atau ${b("Nama pengirim asli")} pada mode Dropship).`),
          s(`Isi ${b("Nomor WhatsApp")}. Nomor ini dipakai untuk mengabari pengirim bila paket retur dan untuk kiriman COD. Alamat pengirim bersifat opsional (di HP ada di bawah ${b("+ Tambah alamat (opsional)")}).`),
          s(`Tekan ${b("Simpan")} (di HP tertulis ${b("Simpan & pakai")}).`),
        ],
        shot: shot("kontak-1-pengirim-baru", "Formulir pengirim baru: pilihan Umum atau Dropship, nama pengirim, nomor WhatsApp, dan tombol Simpan", "Di komputer terbuka sebagai jendela; di HP langsung terbuka di dalam kartu Pengirim."),
      },
      {
        title: "Verifikasi WhatsApp pengirim (wajib untuk COD)",
        steps: [
          s(`Untuk kiriman COD, tekan ${b("Kirim pesan uji")} di bawah nama pengirim yang baru dipilih, lalu kirim pesan WhatsApp yang terbuka ke nomor pengirim.`),
          s(`Tanyakan apakah pesan masuk di HP pengirim. Jika sudah diterima, tekan ${b("Pengirim sudah menerima")} agar tanda ${b("WhatsApp terverifikasi di loket")} aktif.`),
        ],
        shot: shot("kontak-2-verifikasi", "Kartu pengirim di layar kasir dengan tombol Kirim pesan uji dan Pengirim sudah menerima untuk verifikasi WhatsApp", "Verifikasi cukup dilakukan satu kali untuk setiap nomor WhatsApp pengirim."),
      },
    ],
    tips: [
      "Menambah Penerima Baru caranya serupa: tekan Penerima Baru, isi nama, nomor HP, lalu ketik kecamatan di kolom Wilayah, pilih kelurahannya (kode pos terisi otomatis), dan tulis alamat jalan.",
      "Ingin mengubah nomor HP atau melihat semua riwayat paket seorang pelanggan? Buka menu Kontak › Data Pengirim atau Data Penerima.",
    ],
  },
  {
    id: "massal",
    nav: "Paket massal",
    title: "Mengirim banyak paket sekaligus",
    who: "Kasir",
    intro: "Untuk pelanggan online shop yang membawa puluhan paket dari satu pengirim. Alamat tidak perlu diketik satu per satu, cukup unggah berkas Excel atau CSV.",
    need: ["Daftar penerima dalam berkas Excel (.xlsx) atau CSV, maksimal 200 baris dan 1 MB"],
    parts: [
      {
        title: "Pilih pengirim, ekspedisi, dan mode COD",
        steps: [
          s(`Buka ${b("Buat Kiriman")} lalu ${b("Paket Massal")}. Pilih pengirimnya (atau tekan ${b("Pengirim Baru")}).`),
          s(`Pilih satu ekspedisi (tab ${b("Reguler")} atau ${b("Kargo ≥ 5 kg (Non-COD)")}) dan mode COD untuk seluruh baris paket.`),
        ],
        shot: shot("massal-1-layanan", "Halaman Paket Massal bagian atas: daftar pilihan pengirim, pilihan ekspedisi, dan mode COD", "Satu pengirim dan satu ekspedisi untuk semua paket dalam satu kiriman massal."),
      },
      {
        title: "Unggah berkas dan periksa baris",
        steps: [
          s(`Tekan ${b("Unggah Excel/CSV")} untuk memilih berkas daftar penerima. Belum punya berkasnya? Tekan ${b("Unduh Template")} di sebelahnya, minta pelanggan mengisi satu baris per paket.`),
          s(`Tekan ${b("Periksa Baris")}. Baris yang lengkap berstatus siap; baris yang bermasalah diberi keterangan apa yang perlu diperbaiki dan bisa langsung disesuaikan di layar.`),
          s(`Bayar sekali untuk semua paket yang siap, lalu cetak labelnya sekaligus dari menu ${b("Kiriman")} › ${b("Cetak Resi Massal")}.`),
        ],
        shot: shot("massal-2-berkas", "Bagian Daftar paket di Paket Massal: tombol Unggah Excel/CSV, Unduh Template, dan tombol Periksa Baris", "Untuk 2–5 paket saja, Anda juga bisa langsung mengetik di tabel tanpa unggah berkas."),
      },
    ],
    tips: [
      "Baris dengan nominal COD dikirim sebagai COD; baris tanpa nominal dikirim biasa.",
      "Berkas Excel dibaca dari lembar (sheet) pertama saja.",
      "Ingin melihat lagi hasil kiriman massal sebelumnya? Buka Kiriman › Riwayat Massal.",
    ],
  },
  {
    id: "bayar-batal",
    nav: "Lunasi & batalkan",
    title: "Melunasi tagihan dan membatalkan kiriman",
    who: "Pemilik & Kasir",
    intro: "Dua hal yang sering terjadi setelah resi terbit: pelanggan datang melunasi paket “Bayar nanti”, atau pelanggan minta batal kirim sebelum paket dibawa kurir.",
    parts: [
      {
        title: "Melunasi kiriman “Bayar nanti”",
        steps: [
          s(`Buka ${b("Kiriman")}, lalu ketuk tab ${b("Belum Dibayar")}. Semua kiriman yang belum dilunasi pelanggan terkumpul di sini.`),
          s(`Tekan ${b("Tandai Lunas")} pada kiriman yang dibayar (atau buka nomor INV-nya lalu tekan ${b("Tandai Lunas")}).`),
          s(`Pilih cara bayar (${b("QRIS")}, ${b("Tunai")}, atau ${b("Transfer")}), isi uang diterima bila tunai, lalu tekan ${b("Simpan Lunas")}.`),
        ],
        shot: shot("batal-1-lunas", "Halaman Kiriman pada tab Belum Dibayar dengan daftar tagihan belum lunas dan tombol Tandai Lunas", "Setelah disimpan lewat Tandai Lunas, status pembayaran langsung berubah menjadi Lunas."),
      },
      {
        title: "Membatalkan kiriman atau pembayaran",
        steps: [
          s(`Buka nomor INV yang ingin dibatalkan dari menu ${b("Kiriman")}. Gulir ke bagian bawah kartu status lalu tekan tautan merah ${b("Batalkan kiriman atau pembayaran…")} (atau ${b("Batalkan kiriman…")}).`),
          s(`Tulis ${b("Alasan pembatalan")} singkat (minimal 3 karakter, misalnya “pengirim batal kirim”).`),
          s(`Tekan ${b("Batalkan Kiriman")} lalu konfirmasi ${b("Ya, Batalkan Kiriman")}. Kiriman yang sudah dibayar: pemilik menekan ${b("Batalkan Pembayaran")} lebih dulu. Tombol itu hanya membatalkan catatan bayar loket, bukan resinya.`),
        ],
        shot: shot("batal-2-batalkan", "Detail kiriman dengan bagian pembatalan terbuka: kolom Alasan pembatalan, tombol Batalkan Pembayaran, dan Batalkan Kiriman", "Pembatalan kiriman hanya bisa dilakukan sebelum paket dipindai naik oleh kurir."),
      },
    ],
    tips: [
      "Kiriman tertahan di tab Menunggu Saldo karena saldo Mengantar kurang? Setelah pemilik mengisi saldo, buka detail INV-nya lalu tekan Bayar ke Mengantar & Terbitkan Resi—jangan buat kiriman baru.",
      "Membatalkan pembayaran, atau kiriman yang sudah dibayar, dilakukan pemilik gerai. Kasir meminta pemilik membuka INV itu lalu menekan Batalkan Pembayaran.",
      "Resi yang sudah dibatalkan tidak dapat dipakai lagi; pastikan label kertasnya dirobek supaya tidak ikut terbawa kurir.",
    ],
  },
  {
    id: "pickup",
    nav: "Serah ke kurir",
    title: "Menyerahkan paket ke kurir",
    who: "Kasir",
    intro: "Saat kurir datang menjemput, paket dipindai satu per satu supaya tidak ada yang tertukar ekspedisi, lalu kurir tanda tangan. Hasilnya Surat Jalan sebagai bukti serah terima.",
    parts: [
      {
        steps: [s(`Buka ${b("Kiriman")} lalu ${b("Pickup & Surat Jalan")}. Paket dikelompokkan per ekspedisi. Tekan ${b("Mulai Pindai")} pada ekspedisi yang kurirnya datang.`)],
        shot: shot("pickup-1-antrean", "Halaman Pickup dan Surat Jalan: antrean paket per ekspedisi dengan tombol Mulai Pindai", "Satu kelompok untuk setiap ekspedisi."),
      },
      {
        steps: [
          s(`Pindai barcode di label setiap paket, atau ketik nomor resinya lalu tekan ${b("Tambah")}. Paket pindah ke daftar ${b("Dipindai")}.`),
          s(`Isi ${b("Nama kurir")}, ${b("No HP kurir")}, dan ${b("No. polisi")} kendaraannya.`),
          s(`Minta kurir tanda tangan di kotak ${b("Tanda tangan kurir")}. Lebih suka di kertas? Tekan ${b("Cetak untuk Ditandatangani")}, minta kurir tanda tangan, lalu unggah fotonya lewat ${b("Foto Surat Jalan")}.`),
          s(`Tekan ${b("Serahkan ke Kurir")}. Jika paket diantar sendiri oleh gerai ke agen ekspedisi, pakai ${b("Diantar Sendiri ke Agen")}. Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.`),
        ],
        shot: shot("pickup-2-pindai-serah", "Halaman Surat Jalan: pindai barcode, daftar dipindai, data kurir, kotak tanda tangan, dan tombol penyerahan ke kurir", "Daftar Belum dipindai harus kosong sebelum kurir pergi, seperti di gambar."),
      },
      {
        steps: [s(`Tekan ${b("Cetak Surat Jalan")} bila kurir atau gerai perlu salinan kertasnya. Semua riwayat serah terima tersimpan di halaman ${b("Pickup & Surat Jalan")}.`)],
        shot: shot("pickup-3-surat-jalan", "Halaman setelah serah terima selesai dengan tautan Cetak Surat Jalan", "Surat Jalan tersimpan dan bisa diunduh lagi kapan saja."),
      },
    ],
    tips: [
      "Muncul peringatan merah “SALAH KURIR”? Paket itu milik ekspedisi lain. Sisihkan, jangan ikut diserahkan.",
      "Muncul peringatan “Belum dibayar pelanggan”? Tagih dulu sebelum paket dibawa kurir.",
      "Salah pindai? Tekan Keluarkan di sebelah paket itu.",
      "Kurir sudah tanda tangan, tetapi ada paket yang tertinggal di gerai? Pemilik membuka INV paket itu, menekan Paket Masih di Gerai di bagian Surat Jalan, menulis alasannya, lalu menekan Ya, Batalkan Serah Terima. Paket kembali ke antrean Pickup; jadwal jemput di Mengantar tidak berubah. Tombolnya hilang setelah ekspedisi mencatat paket dijemput.",
    ],
  },
  {
    id: "lacak",
    nav: "Lacak paket",
    title: "Melacak paket",
    who: "Pemilik & Kasir",
    intro: "Pelanggan menanyakan paketnya sudah sampai mana. Ada dua jalan: lewat daftar Kiriman, atau langsung cari satu nomor lewat Cek Resi.",
    parts: [
      {
        steps: [
          s(`Buka ${b("Kiriman")}. Cari dengan nomor INV, nomor resi, nama, atau nomor HP. Anda juga bisa menyaring berdasarkan periode, kurir, status cetak, atau ${b("Semua pergerakan")} untuk mencari paket yang macet beberapa hari.`),
        ],
        shot: shot("lacak-2-daftar-kiriman", "Halaman Kiriman: kolom pencarian, pilihan periode, filter pergerakan, dan daftar kiriman beserta statusnya", "Semua kiriman gerai dalam satu daftar. Di HP, aksi massal ada di tombol titik tiga di bawah judul Kiriman."),
      },
      {
        steps: [
          s(`Tekan nomor INV (atau ketuk kartunya di HP) untuk membuka rinciannya. Daftar tahapan menunjukkan perjalanan paket dari atas ke bawah (di HP: dari kiri ke kanan), dilengkapi riwayat lengkapnya.`),
          s(`Status terasa lama tidak berubah? Tekan ${b("Sinkronkan Status")} (di HP: ${b("Sinkronkan")}) untuk mengambil kabar terbaru langsung dari ekspedisi.`),
          s(`Dari halaman yang sama, Anda juga bisa menekan ${b("Salin Resi")}, ${b("Cetak Ulang Label")}, melunasi tagihan, atau membatalkan kiriman.`),
        ],
        shot: shot("lacak-1-detail-inv", "Rincian kiriman: tahapan dari Dibuat hingga Terkirim, tombol Sinkronkan Status, nomor resi, dan tombol Cetak Label", "Tahap yang sedang berjalan diberi warna."),
      },
    ],
    tips: [
      "Butuh cek satu paket super cepat—atau pelanggan menanyakan resi yang bukan kiriman gerai Anda? Buka Cek Ongkir & Resi › Cek Resi: masukkan INV, resi, atau HP penerima (bila bukan dari gerai Anda, langsung tampil tombol menuju situs lacak 9 ekspedisi).",
      "INV adalah nomor kiriman dari gerai (7 huruf dan angka, tercetak di label dan bukti kirim). Resi atau AWB adalah nomor dari ekspedisi. Keduanya bisa dipakai untuk mencari.",
      "Pelanggan bisa melacak sendiri di situs gerai, menu Lacak Paket, dengan nomor INV atau resinya.",
    ],
  },
  {
    id: "retur",
    nav: "Paket retur",
    title: "Menangani paket retur",
    who: "Kasir",
    intro: "Paket yang gagal diantar dikembalikan ekspedisi ke gerai, bukan ke rumah pengirim. Gerai menerimanya, mengabari pengirim, lalu menyerahkan paket dengan Kode Ambil supaya tidak jatuh ke orang yang salah.",
    parts: [
      {
        steps: [
          s(`Buka ${b("Kiriman")} lalu ${b("Meja Retur")}. Pindai resi atau INV di paket yang dikembalikan kurir. Pilih kondisi paket; bila penyok, rusak, atau terbuka, ambil fotonya lewat ${b("Ambil foto paket")}.`),
          s(`Tekan ${b("Terima Paket Retur")}. Nama dan nomor pengirim asli langsung tampil di layar.`),
        ],
        shot: shot("retur-1-terima", "Halaman Meja Retur: kolom pindai resi atau INV, pilihan kondisi paket, tombol ambil foto, dan tombol Terima Paket Retur", "Foto wajib untuk paket yang penyok, rusak, atau terbuka."),
      },
      {
        steps: [
          s(`Tekan ${b("Kirim Kode Ambil")}, lalu ${b("Buka WhatsApp")} (atau ${b("Salin Kode")} bila mengirim dari HP lain). Pesan berisi 4 angka kode untuk pengirim sudah disiapkan; tinggal kirim.`),
          s(`Saat pengirim datang, minta ia menyebutkan kodenya. Ketik di kolom ${b("Kode Ambil")}.`),
          s(`Tekan ${b("Serahkan ke Pengirim")}. Paket tercatat sudah diambil.`),
        ],
        shot: shot("retur-2-kode-ambil", "Meja Retur setelah paket diterima: tombol Buka WhatsApp, kolom Kode Ambil, dan tombol Serahkan ke Pengirim", "Paket hanya diserahkan kepada orang yang menyebut kode yang benar."),
      },
    ],
    tips: [
      "Paket kembali dalam keadaan penyok atau rusak? Jangan buka paket dulu. Rekam video saat membukanya; Mengantar mewajibkannya untuk klaim rusak. Untuk SPX, kerusakan pada kemasan saja tidak bisa diklaim.",
      "Kode salah lima kali berturut-turut akan terkunci 15 menit. Minta pengirim membuka lagi pesan WhatsApp dari gerai.",
      "HP pengirim hilang atau tidak bisa menerima WhatsApp? Pemilik gerai dapat menyerahkan paket dengan tombol Tanpa kode (cek KTP) sambil mencatat identitas yang diperiksa.",
      "Paket retur ternyata diterima di alamat lain? Di Meja Retur, pemilik menekan Diterima di Alamat Retur Lain, menulis alasannya, lalu menekan Ya, Tutup Retur. Bila paketnya akhirnya tiba di gerai, tetap bisa dipindai.",
      "Tanggal “simpan sampai” tertulis di setiap paket retur. Hubungi lagi pengirim sebelum tanggal itu lewat.",
      "Biaya retur dari ekspedisi dipotong dari saldo Mengantar gerai dan tercatat di menu Keuangan (akun pemilik).",
    ],
    source: { href: "https://help.mengantar.com/id/articles/14715380-layanan-spx-di-mengantar-pengiriman-pickup-rts-hingga-claim", title: "Layanan SPX di Mengantar: Pengiriman, Pickup, RTS, hingga Claim", readOn: "25 Desember 2026" },
  },
  {
    id: "kendala",
    nav: "Paket macet & klaim",
    title: "Menangani paket macet dan mengajukan klaim",
    who: "Pemilik & Kasir",
    intro: "Paket tidak bergerak lebih dari 48 jam, gagal antar, rusak saat retur, atau hilang di ekspedisi? Semua terkumpul di Kendala & Klaim lengkap dengan pengingat batas waktu klaim.",
    parts: [
      {
        steps: [
          s(`Buka ${b("Kiriman")} lalu ${b("Kendala & Klaim")}. Pilih kelompok yang ingin diperiksa: ${b("Tidak Bergerak")}, ${b("Gagal Antar")}, ${b("Selisih Berat / Tujuan")}, ${b("Bisa Klaim")}, ${b("Status Bertentangan")}, atau ${b("Perlu Tindakan")}.`),
          s(`Pada tab ${b("Bisa Klaim")}, perhatikan tanda hitungan mundur batas klaim tiap ekspedisi supaya tidak lewat batas waktu.`),
          s(`Tekan ${b("Ajukan Klaim")} untuk mengumpulkan keterangan dan foto bukti dalam draf. Foto besar dikecilkan otomatis.`),
          s(`Pemilik membuka ${b("Paket klaim")}, lalu menekan ${b("Siapkan Klaim ke Mengantar")}. Tiket klaim terbuka dengan pesan dan foto yang sudah terisi. Periksa isinya, lalu tekan ${b("Kirim ke Mengantar")}.`),
          s(`Ikuti keputusan klaimnya di ${b("Tiket")}. Untuk klaim yang diajukan di luar aplikasi, tekan ${b("Tandai Sudah Diajukan")}, lalu pemilik menandainya ${b("Disetujui")} atau ${b("Ditolak")} saat keputusan keluar.`),
        ],
        shot: shot("kendala-1-daftar", "Halaman Kendala dan Klaim: tombol kategori kendala, lencana batas waktu Bisa Klaim, dan tombol Ajukan Klaim", "Pantau paket bermasalah sebelum batas klaim ekspedisi habis."),
      },
    ],
    tips: [
      "Paket tidak bergerak atau gagal antar? Kasir juga bisa menekan Buat Tiket pada kiriman itu. Untuk selisih berat, lihat panduan Banding selisih berat.",
      "Batas klaim mengikuti ketentuan tiap ekspedisi di Mengantar. Selalu foto kondisi paket yang penyok atau terbuka saat menerimanya di Meja Retur sebagai bukti klaim.",
      "Klaim paket rusak perlu video unboxing dan harus dilaporkan paling lambat 3 hari setelah paket diterima. Jika hitungan mundur di Bisa Klaim lebih singkat, ikuti hitungan mundur itu.",
      "Yang belum bisa diklaim: cairan lebih dari 100 ml, tanaman hidup, dan paket yang pengemasannya tidak sesuai standar. Untuk SPX, kerusakan pada kemasan saja juga tidak bisa diklaim (sumbernya ada di panduan Paket retur).",
      "Ganti rugi klaim yang diajukan di luar aplikasi sudah masuk ke saldo Mengantar? Setelah klaimnya ditandai Disetujui, pemilik menekan Tandai Sudah Dibayar. Ini hanya catatan, saldonya tidak berubah.",
      "Batas klaim sudah lewat dan paket tidak akan diklaim? Pemilik menekan Tutup, Tidak Diklaim supaya paket itu keluar dari Bisa Klaim.",
      "Muncul paket di tab Status Bertentangan (misalnya ekspedisi mencatat terkirim padahal paket fisik kembali ke gerai)? Pemilik bisa menuliskan catatan pengecekan lalu menekan Simpan & Tutup setelah selesai diperiksa.",
    ],
    source: { href: "https://help.mengantar.com/id/articles/6046101-yang-belum-dapat-diajukan-klaim", title: "Yang Belum Dapat Diajukan Klaim", readOn: "25 Desember 2026" },
  },
  {
    id: "tiket",
    nav: "Tiket & klaim",
    title: "Membuat tiket dan klaim ke Mengantar",
    who: "Pemilik & Kasir",
    intro: "Tiket dipakai untuk bertanya atau melaporkan masalah satu kiriman ke Mengantar dan kurir. Jawabannya masuk ke menu Tiket, jadi semua orang di loket bisa melihatnya.",
    need: ["Nomor INV atau nomor resi (kiriman tanpa resi belum bisa dibuatkan tiket)", "Foto atau video paket bila ada"],
    parts: [
      {
        steps: [
          s(`Buka ${b("Tiket")}, tekan ${b("Buat Tiket")}, lalu cari INV atau nomor resinya.`),
          s(`Pilih ${b("Masalah Pengiriman")} untuk paket tidak ada update, kirim ulang, tahan paket, atau pengembalian, lalu pilih ${b("Kategori")}. ${b("Klaim Retur")} dan ${b("Klaim Rusak/Hilang")} hanya bisa diajukan pemilik gerai.`),
          s(`Tulis kendalanya di ${b("Pesan")}, minimal 30 karakter. Tambahkan lampiran bila ada (foto besar dikecilkan otomatis), lalu tekan ${b("Kirim ke Mengantar")}.`),
          s(`Periksa tab ${b("Perlu Dibalas")}. Buka tiketnya dan balas di sana supaya percakapan tetap dalam satu tempat.`),
        ],
      },
    ],
    tips: [
      "Jenis klaim tidak bisa dipilih? Alasannya tertulis di bawah pilihan itu, misalnya status kiriman belum memenuhi syarat.",
      "Jawaban Mengantar sudah jelas dan tidak perlu dibalas? Buka tiketnya lalu tekan Tidak Perlu Dibalas. Tiket keluar dari Perlu Dibalas dan muncul lagi bila ada jawaban baru. Status di Mengantar tidak berubah.",
      "Menutup atau memprioritaskan tiket dilakukan di dashboard Mengantar, bukan di aplikasi ini.",
      "Keputusan klaim ada di Mengantar dan ekspedisi. Jangan menjanjikan ganti rugi ke pelanggan sebelum ada keputusan.",
      "Masalah aplikasi atau akun GeraiExpress tidak lewat Tiket. Buka Bantuan & Panduan di aplikasi, lalu tekan Hubungi Bantuan.",
    ],
  },
  {
    id: "banding-berat",
    nav: "Banding selisih berat",
    title: "Mengajukan banding selisih berat",
    who: "Pemilik & Kasir",
    intro: "Dipakai saat berat yang ditagih ekspedisi berbeda dengan berat di loket. Bukti utamanya foto timbangan, dan foto itu harus diambil sebelum paket diserahkan ke kurir.",
    parts: [
      {
        title: "Sebelum paket diserahkan",
        steps: [
          s("Foto paket di atas timbangan. Nomor resi, kondisi paket, dan angka timbangan harus terbaca jelas."),
          s("Simpan fotonya di HP atau komputer gerai. Aplikasi GeraiExpress tidak menyimpan foto timbangan."),
        ],
      },
      {
        title: "Saat ada selisih berat",
        steps: [
          s(`Buka ${b("Kiriman")}, ${b("Kendala & Klaim")}, lalu ${b("Selisih Berat / Tujuan")}. Tekan ${b("Ajukan Banding")} untuk melihat batas pengajuan paket itu dan menyalin pesannya.`),
          s(`Periksa batas pengajuannya. ${WEIGHT_APPEAL_RULES.map((r) => `${b(`${e(r.names)}:`)} ${appealRuleText(r)}.`).join(" ")}`),
          s("Pemilik menghubungi Live Chat Mengantar, menyebut “banding selisih berat”, lalu menempel pesan tadi dan mengirim foto timbangan dan/atau foto label yang menunjukkan berat."),
        ],
      },
    ],
    tips: [
      "Banding diperiksa oleh Mengantar dan ekspedisi, dan tidak otomatis disetujui.",
      "Sudah lewat batas? Menurut Mengantar, banding masih bisa dicoba lewat Live Chat untuk dicek, tetapi belum tentu diproses.",
      "Anteraja: Mengantar tidak menyebut batas pengajuannya. Tanyakan lewat Live Chat secepatnya.",
      "Pos Indonesia: paket seharusnya tidak diberangkatkan sebelum Anda mengonfirmasi perbedaan berat. Bila berat berubah tanpa konfirmasi, laporkan ke Mengantar.",
    ],
    source: WEIGHT_APPEAL_SOURCE,
  },
  {
    id: "situs-gerai",
    nav: "Situs gerai",
    title: "Situs gerai untuk pelanggan Anda",
    who: "Pelanggan",
    intro: "Setiap gerai punya situs sendiri di alamat namagerai.geraimitra.com. Bagikan alamatnya ke pelanggan: mereka bisa cek ongkir, mengisi data kiriman dari rumah, dan melacak paket tanpa menelepon gerai.",
    parts: [
      {
        steps: [s(`Halaman depan situs: pelanggan mengisi kecamatan tujuan, berat, dan layanan ${b("Reguler")} atau ${b("Kargo")}, lalu melihat perbandingan ongkir dari gerai Anda beserta jam buka dan tombol ${b("Buka Peta")}.`)],
        shot: shot("minisite-1-cek-ongkir", "Halaman depan situs gerai: formulir cek ongkir, logo ekspedisi yang dilayani, serta lokasi dan jam buka gerai", "Yang dilihat pelanggan saat membuka alamat situs gerai."),
      },
      {
        title: "Kirim dari Rumah",
        steps: [s(`Pelanggan membuka menu ${b("Kirim dari Rumah")}, mengisi nama, nomor HP, alamat penerima, serta isi paket dari rumah, lalu menekan ${b("Buat Kode QR")}.`)],
        shot: shot("minisite-2-kirim-dari-rumah", "Formulir Kirim dari Rumah di situs gerai: data pengirim, data penerima, isi paket, dan tombol Buat Kode QR", "Pelanggan mengetik alamat sendiri, tanpa antre."),
      },
      {
        steps: [
          s(`Pelanggan mendapat kode QR yang berlaku 48 jam dan bisa menyimpannya lewat ${b("Kirim ke WA Saya")}. Di loket, kasir menekan ${b("Pindai QR")} di menu kiri (atau memindai di kotak ${b("Pindai QR / ketik INV")}), dan semua data langsung terisi. Tinggal timbang ulang, pilih ekspedisi, bayar.`),
          s(`Setelah resi terbit, pelanggan bisa memantau perjalanannya sendiri lewat menu ${b("Lacak Paket")} di situs gerai. ${LAST4_NOTE}`),
        ],
        shot: shot("minisite-3-kode-qr", "Halaman kode QR kiriman di situs gerai: nomor INV, kode QR, tombol Kirim ke WA Saya dan Lacak Paket", "Kode QR ditunjukkan ke kasir saat datang ke gerai."),
      },
    ],
    tips: [
      "Pasang alamat situs gerai di status WhatsApp, spanduk, atau nota. Semakin banyak pelanggan mengisi dari rumah, semakin pendek antrean di loket.",
      "Lupa alamat situs gerai? Buka menu profil di pojok kanan atas aplikasi lalu ketuk Halaman Publik Gerai.",
      "Ingin memakai domain sendiri seperti kirim.tokoanda.com? Pemilik bisa mengaturnya di Pengaturan › Situs Gerai (paket Pro).",
      "Muncul record TXT saat memasang domain sendiri? Itu bukti bahwa domainnya milik Anda, misalnya karena pernah dipakai gerai lain. Salin record itu ke pengelola DNS domain Anda, tunggu beberapa menit, lalu tekan Periksa Lagi. Jangan mengubah record email yang sudah ada.",
    ],
  },
]

const WHO_META: Record<Guide["who"], { note: string; cls: string }> = {
  Pemilik: { note: "Dikerjakan pemilik gerai", cls: "owner" },
  Kasir: { note: "Dikerjakan kasir (pemilik juga bisa)", cls: "cashier" },
  "Pemilik & Kasir": { note: "Untuk pemilik dan kasir", cls: "both" },
  Pelanggan: { note: "Yang dilihat pelanggan gerai", cls: "customer" },
}

const WHO_FILTER_KEY: Record<Guide["who"], string> = {
  Pemilik: "pemilik",
  Kasir: "kasir",
  "Pemilik & Kasir": "pemilik kasir",
  Pelanggan: "pelanggan",
}

/**
 * One screenshot. Phones get the same step captured in a 390 px window (`-hp`, 2×) through `<picture>`: a desktop
 * screen scaled down to a phone is unreadable. Without JS the link opens the full image; with JS it opens the
 * in-page lightbox `<dialog>` so readers never lose their scroll position.
 */
const figure = (g: GuideShot) => {
  const d = SIZES[g.file]!
  const hp = SIZES[`${g.file}-hp`]
  const source = hp ? `<source media="(max-width:700px)" srcset="/panduan/${g.file}-hp.webp" width="${hp.w}" height="${hp.h}">` : ""
  return `<figure class="gshot${g.narrow ? " narrow" : ""}"><a href="/panduan/${g.file}.webp" aria-label="Perbesar gambar: ${e(g.caption)}"><picture>${source}<img src="/panduan/${g.file}.webp" width="${d.w}" height="${d.h}" alt="${e(g.alt)}" loading="lazy" decoding="async"></picture><span class="gzoom" aria-hidden="true">Perbesar</span></a><figcaption>${e(g.caption)}</figcaption></figure>`
}

/** Strip HTML tags to produce plain searchable text for client-side instant filtering. */
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase()

/** Renders one guide. Step numbers run through the whole guide so they match the markers drawn in its screenshots. */
function renderGuide(g: Guide, next?: Guide): string {
  let n = 0
  const parts = g.parts
    .map((p) => {
      const start = n + 1
      n += p.steps.length
      const steps = `<ol class="gsteps" start="${start}" style="counter-reset:gstep ${start - 1}">${p.steps.map((st) => `<li><span>${st.html}</span></li>`).join("")}</ol>`
      return `<div class="gpart">${p.title ? `<h3>${e(p.title)}</h3>` : ""}<div class="gpair${p.shot?.narrow ? " side" : ""}">${steps}${p.shot ? figure(p.shot) : ""}</div></div>`
    })
    .join("\n")
  const searchBlob = plain(
    [g.nav, g.title, g.who, g.intro, ...(g.need ?? []), ...g.parts.flatMap((p) => [p.title ?? "", ...p.steps.map((x) => x.html), p.shot?.caption ?? ""]), ...(g.tips ?? [])].join(" "),
  )
  const wm = WHO_META[g.who]
  return `<section class="guide" id="${e(g.id)}" aria-labelledby="${e(g.id)}-title" data-who="${WHO_FILTER_KEY[g.who]}" data-search="${e(searchBlob)}">
<header class="ghead"><p class="gwho gwho-${wm.cls}"><i aria-hidden="true"></i>${e(wm.note)}</p><h2 id="${e(g.id)}-title">${e(g.title)}</h2><p class="gintro">${e(g.intro)}</p>
${g.need ? `<div class="gneed"><p>Siapkan dulu</p><ul>${g.need.map((x) => `<li>${e(x)}</li>`).join("")}</ul></div>` : ""}</header>
${parts}
${g.tips ? `<div class="gtips"><h3>Kalau ada kendala</h3><ul>${g.tips.map((t) => `<li>${e(t)}</li>`).join("")}</ul></div>` : ""}
${g.source ? `<p class="gsrc">Sumber: Pusat Bantuan Mengantar, dibaca ${e(g.source.readOn)}. Ketentuannya bisa berubah; yang terbaru ada di artikelnya. <a href="${e(g.source.href)}" target="_blank" rel="noopener noreferrer">${e(g.source.title)}</a></p>` : ""}
<div class="gfoot"><p class="gtop"><a href="#daftar-isi">Kembali ke daftar isi</a></p>${next ? `<p class="gnext"><a href="#${e(next.id)}">Berikutnya: ${e(next.nav)} <span aria-hidden="true">→</span></a></p>` : ""}</div>
</section>`
}

/** Guides grouped for the table of contents, in the order a new gerai meets them. */
const GROUPS: Array<[string, string[]]> = [
  ["Mulai", ["daftar", "persiapan", "mengenal"]],
  ["Melayani pelanggan", ["cek-ongkir", "kirim", "cetak", "cod", "cod-fiktif", "pengirim-baru", "massal"]],
  ["Setelah paket dibuat", ["bayar-batal", "pickup", "lacak", "retur", "kendala", "tiket", "banding-berat"]],
  ["Untuk pelanggan Anda", ["situs-gerai"]],
]

export function renderPanduanBody(): string {
  const byId = new Map(GUIDES.map((g) => [g.id, g]))
  const ordered = GROUPS.flatMap(([, ids]) => ids.map((id) => byId.get(id)!))
  const toc = `<nav class="gtoc" id="daftar-isi" aria-label="Daftar isi panduan">${GROUPS.map(
    ([label, ids]) => `<div class="gtoc-g"><p>${e(label)}</p><ul>${ids.map((id) => {
      const g = byId.get(id)!
      return `<li data-toc-id="${e(id)}"><a href="#${e(id)}">${e(g.nav)}</a></li>`
    }).join("")}</ul></div>`,
  ).join("")}</nav>`
  const tools = `<div class="gtools" role="search" aria-label="Cari dan saring panduan">
<div class="gsearch"><label class="sr" for="panduan-cari">Cari topik panduan</label><input id="panduan-cari" type="search" placeholder="Cari topik, tombol, atau kendala (mis. COD, printer, batal)…" autocomplete="off"></div>
<div class="groles" role="group" aria-label="Saring menurut peran">
<button type="button" data-role="semua" aria-pressed="true">Semua (${ordered.length})</button>
<button type="button" data-role="pemilik" aria-pressed="false">Pemilik</button>
<button type="button" data-role="kasir" aria-pressed="false">Kasir</button>
<button type="button" data-role="pelanggan" aria-pressed="false">Pelanggan</button>
</div>
<p class="gcount" id="panduan-count" aria-live="polite"></p>
</div>`
  return `<section class="sec tight gwrap"><div class="wrap glayout">
${toc}
<div class="gbody">
<div class="glead">
${tools}
<div class="gnote"><p>Gambar di panduan ini diambil dari aplikasi dengan data contoh. <span class="gdot-ex" aria-hidden="true">1</span> Angka bulat berwarna jingga di gambar sama dengan nomor langkah yang sedang dibaca. <span class="gdot-app" aria-hidden="true">1</span> Angka biru kecil di layar aplikasi adalah nama bagian layar, bukan urutan langkah. Ketuk gambar untuk memperbesar.</p></div>
</div>
<div class="gempty hidden" id="panduan-empty"><p>Tidak ada panduan yang cocok dengan pencarian Anda.</p><button type="button" class="cta sm soft" id="panduan-reset">Tampilkan semua panduan</button></div>
${ordered.map((g, i) => renderGuide(g, ordered[i + 1])).join("\n")}
</div>
</div></section>
<a href="#daftar-isi" class="gfab" id="gfab" aria-label="Kembali ke daftar isi" hidden>↑ Daftar isi</a>
<dialog class="glight" id="glight" aria-labelledby="glight-cap">
<div class="glight-bar"><p id="glight-cap" class="glight-cap"></p><div class="glight-act"><a id="glight-raw" class="cta sm soft" href="#" target="_blank" rel="noopener noreferrer">Buka penuh</a><button type="button" id="glight-close" class="cta sm">Tutup</button></div></div>
<div class="glight-stage" id="glight-stage"></div>
</dialog>`
}

/**
 * Progressive enhancements (the page works without JS):
 * (1) Match zoom links to the active picture source (`-hp.webp` at <= 700 px).
 * (2) Highlight the active guide in the sticky TOC (`aria-current="location"`).
 * (3) Instant search + role filter across guides and TOC entries.
 * (4) In-page lightbox `<dialog>` on screenshot click (Escape / backdrop / Tutup closes, focus returns).
 * (5) Floating "Daftar isi" shortcut on narrow viewports once scrolled past the TOC.
 */
export const PANDUAN_SCRIPT = `<script>
(function(){
  var d=document,mq=matchMedia("(max-width:700px)");
  function activeSrc(a){var s=a.querySelector("source"),i=a.querySelector("img");if(!i)return "";return mq.matches&&s?s.getAttribute("srcset"):i.getAttribute("src")}
  function syncShots(){[].forEach.call(d.querySelectorAll(".gshot a"),function(a){var u=activeSrc(a);if(u)a.setAttribute("href",u)})}
  syncShots();if(mq.addEventListener)mq.addEventListener("change",syncShots);

  var links=[].slice.call(d.querySelectorAll(".gtoc a")),secs=[].slice.call(d.querySelectorAll("section.guide"));
  /* Scrolls only the list itself (scrollIntoView could move the page). */
  function showInToc(a){var l=d.getElementById("daftar-isi");if(!l)return;var b=l.getBoundingClientRect(),r=a.getBoundingClientRect();if(r.top<b.top+24||r.bottom>b.bottom-24)l.scrollTop+=r.top-b.top-(b.height-r.height)/2}
  if(links.length&&secs.length&&"IntersectionObserver" in window){
    var io=new IntersectionObserver(function(es){es.forEach(function(en){if(!en.isIntersecting)return;
      links.forEach(function(a){var on=a.getAttribute("href")==="#"+en.target.id;if(on){a.setAttribute("aria-current","location");showInToc(a)}else a.removeAttribute("aria-current")})})},{rootMargin:"-20% 0px -70% 0px"});
    secs.forEach(function(s){io.observe(s)});
  }

  var qEl=d.getElementById("panduan-cari"),cnt=d.getElementById("panduan-count"),emp=d.getElementById("panduan-empty"),rst=d.getElementById("panduan-reset");
  var rBtns=[].slice.call(d.querySelectorAll(".groles button")),tocGroups=[].slice.call(d.querySelectorAll(".gtoc-g"));
  var role="semua";
  function applyFilter(){
    var words=(qEl?qEl.value:"").toLowerCase().trim().split(/\\s+/).filter(Boolean);
    var shown=0,visible={};
    secs.forEach(function(sec){
      var who=(sec.getAttribute("data-who")||"").split(" ");
      var blob=sec.getAttribute("data-search")||"";
      var ok=(role==="semua"||who.indexOf(role)!==-1)&&words.every(function(w){return blob.indexOf(w)!==-1});
      sec.classList.toggle("hidden",!ok);
      if(ok){shown++;visible[sec.id]=1}
    });
    tocGroups.forEach(function(g){
      var any=false;
      [].forEach.call(g.querySelectorAll("li[data-toc-id]"),function(li){
        var ok=!!visible[li.getAttribute("data-toc-id")];
        li.classList.toggle("hidden",!ok);
        if(ok)any=true;
      });
      g.classList.toggle("hidden",!any);
    });
    if(emp)emp.classList.toggle("hidden",shown>0);
    if(cnt)cnt.textContent=(role!=="semua"||words.length)?"Menampilkan "+shown+" dari "+secs.length+" panduan.":"";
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

  var dlg=d.getElementById("glight"),dStage=d.getElementById("glight-stage"),dCap=d.getElementById("glight-cap"),dRaw=d.getElementById("glight-raw"),dClose=d.getElementById("glight-close"),opener=null,dImg=null;
  if(dlg&&dStage&&typeof dlg.showModal==="function"){
    [].forEach.call(d.querySelectorAll(".gshot a"),function(a){
      a.addEventListener("click",function(ev){
        if(ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||ev.button!==0)return;
        ev.preventDefault();
        opener=a;
        var src=activeSrc(a)||a.getAttribute("href"),img=a.querySelector("img"),cap=a.parentElement.querySelector("figcaption");
        if(!dImg){dImg=d.createElement("img");dImg.id="glight-img";dStage.appendChild(dImg)}
        dImg.src=src;dImg.alt=img?img.alt:"";
        dCap.textContent=cap?cap.textContent:"";
        dRaw.href=src;
        dlg.showModal();
        if(dClose)dClose.focus();
      });
    });
    if(dClose)dClose.addEventListener("click",function(){dlg.close()});
    dlg.addEventListener("click",function(ev){if(ev.target===dlg)dlg.close()});
    dlg.addEventListener("close",function(){if(opener){opener.focus();opener=null}});
  }

  var fab=d.getElementById("gfab"),toc=d.getElementById("daftar-isi");
  if(fab&&toc&&"IntersectionObserver" in window){
    var fio=new IntersectionObserver(function(es){
      var hide=es[0].isIntersecting||matchMedia("(min-width:1000px)").matches;
      fab.hidden=hide;
    },{threshold:0});
    fio.observe(toc);
    var mqDesk=matchMedia("(min-width:1000px)");
    if(mqDesk.addEventListener)mqDesk.addEventListener("change",function(){if(mqDesk.matches)fab.hidden=true});
  }
})();
</script>`
