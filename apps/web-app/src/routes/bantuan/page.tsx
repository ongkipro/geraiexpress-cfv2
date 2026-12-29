import { useEffect, useMemo, useState } from "react"
import { BookOpenIcon, ChevronDownIcon, ExternalLinkIcon, LifeBuoyIcon, MessageCircleIcon, SearchIcon, TicketIcon } from "lucide-react"
import { Field, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { appealRuleText, WEIGHT_APPEAL_RULES, WEIGHT_APPEAL_SOURCE } from "@gx/domain/claims"
import { api } from "../../lib/api"
import { brandOrigin } from "../../lib/brand-origin"
import { PageTitle } from "../../shell/states"
import { isOwner, useWorkspace } from "../../shell/workspace"
import { Button } from "../../components/ui/button"
import { EmptyState, Panel, SectionCard } from "../../components/admin/page"
import { AnchorButton, LinkButton } from "../../components/admin/link-button"

// `Bantuan & Panduan` (visual 07 `/bantuan`): searchable quick-reference guides for daily counter work, linked to both
// the target in-app screen and the matching illustrated section on `geraiexpress.com/panduan`, plus WhatsApp/email support.
interface Guide {
  id: string
  title: string
  /** Anchor on `geraiexpress.com/panduan#<anchor>` for the illustrated walkthrough. */
  anchor: string
  steps: string[]
  link?: { to: string; label: string; ownerOnly?: boolean }
  /** Mengantar help article the rules come from. Its rules can change, so the day we read it is shown. */
  source?: { href: string; title: string; readOn: string }
}

const GUIDES: Guide[] = [
  {
    id: "mulai",
    title: "Persiapan pertama gerai",
    anchor: "persiapan",
    steps: [
      "Lengkapi Profil Gerai: logo, jam buka, WhatsApp, dan pin lokasi jemput (Pakai lokasi saya) di Pengaturan › Profil Gerai.",
      "Pastikan status di Pengaturan › Mengantar menunjukkan Status otomatis aktif, Webhook aktif, atau Sinkron otomatis aktif, lalu isi saldo Mengantar untuk kiriman Non-COD.",
      "Pilih format label bawaan dan lakukan Cetak Uji Contoh di Pengaturan › Printer & Struk.",
      "Atur kurir yang dipakai di Pengaturan › Ekspedisi Aktif dan undang kasir di Pengaturan › Anggota.",
    ],
    link: { to: "/pengaturan/profil", label: "Buka Profil Gerai", ownerOnly: true },
  },
  {
    id: "mengantar",
    title: "Masuk Seller Web Mengantar & Top-up Saldo",
    anchor: "persiapan",
    steps: [
      "Buka Pengaturan › Mengantar lalu tekan Buka Mengantar, kemudian masuk memakai email akun Mengantar yang Anda daftarkan.",
      "Bila akun dibuat otomatis oleh GeraiExpress dan belum punya kata sandi, tekan Lupa Password di Mengantar untuk membuat kata sandi.",
      "Isi saldo Mengantar melalui menu Saldo / Top-up agar kiriman Non-COD langsung terbit resi otomatis.",
      "Status kiriman diperbarui otomatis (dan bisa ditarik kapan saja lewat tombol Sinkronkan Status di detail INV). Webhook real-time bersifat opsional bila fitur itu sudah aktif di akun Mengantar Anda.",
    ],
    link: { to: "/pengaturan/mengantar", label: "Buka Pengaturan Mengantar", ownerOnly: true },
  },
  {
    id: "kirim",
    title: "Membuat kiriman & pindai QR dari rumah",
    anchor: "kirim",
    steps: [
      "Tekan Buat Kiriman, pilih pengirim dan penerima (atau tekan Pengirim Baru / Penerima Baru bila pelanggan baru).",
      "Jika pelanggan sudah mengisi data di situs gerai, pindai kode QR-nya di kotak Pindai QR / ketik INV agar semua data langsung terisi.",
      "Untuk Non-COD, isi Nilai barang sesuai harga barang. Nilai ini menjadi dasar penggantian Mengantar bila paket hilang atau rusak, tanpa biaya tambahan. Wajib diisi untuk Anteraja, Pos, dan SPX.",
      "Isi berat, isi paket, pilih ekspedisi, pilih cara bayar, centang pernyataan bukan barang terlarang, lalu tekan Tandai Lunas & Cetak.",
      "Punya tablet/HP kedua di loket? Gunakan tombol Layar Pelanggan di kanan atas untuk menampilkan rincian ongkir dan QRIS ke pelanggan.",
    ],
    link: { to: "/kasir", label: "Buka Kiriman Satuan" },
  },
  {
    id: "printer",
    title: "Printer thermal 100 mm di PC",
    anchor: "cetak",
    steps: [
      "Pasang driver printer dari pabrikannya, lalu tes cetak dari Windows.",
      "Di pengaturan driver, buat ukuran kertas 100×150 mm (atau 100×100 mm sesuai label).",
      "Saat dialog cetak muncul, pilih printer thermal, ukuran kertas yang sama, dan skala 100% (Ukuran sebenarnya).",
      "Matikan header/footer browser dan tepi kosong (margin).",
      "Bila barcode pudar, pilih ketebalan Tebal di Pengaturan › Printer & Struk. Untuk mencetak banyak paket sekaligus (hingga 50 label dalam satu PDF), buka Kiriman › Cetak Resi Massal.",
    ],
    link: { to: "/pengaturan/printer", label: "Buka Printer & Struk" },
  },
  {
    id: "cod",
    title: "Alur kiriman COD & pencairan ke pengirim",
    anchor: "cod",
    steps: [
      "Verifikasi WhatsApp pengirim dulu langsung dari kartu Pengirim (Kirim pesan uji › Pengirim sudah menerima).",
      "Pilih COD Barang (atau COD Ongkir), isi Harga barang (COD), lalu pilih penanggung Biaya COD (Dibayar penerima, Dipotong pengirim, atau COD all-in).",
      "Kurir menagih pembeli; dana COD masuk ke saldo Mengantar setelah paket diterima.",
      "Buka Kiriman › detail INV › bagian Hak COD pengirim, isi Nominal pencairan, pilih Tunai/Transfer, lalu tekan Cairkan ke Pengirim.",
      "Pemilik bisa membayar sebelum dana cair lewat Bayar Lebih Dulu dengan mengisi alasan, atau mengizinkan kasir mencairkan COD yang sudah cair lewat Pengaturan › Anggota.",
      "Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir. Untuk barang berharga, pilih Non-COD dan isi Nilai barang.",
    ],
    link: { to: "/kiriman", label: "Buka Daftar Kiriman" },
  },
  {
    id: "bayar-batal",
    title: "Melunasi “Bayar nanti” & membatalkan kiriman",
    anchor: "bayar-batal",
    steps: [
      "Untuk melunasi kiriman Bayar nanti: buka Kiriman › tab Belum Dibayar, tekan Tandai Lunas, pilih QRIS/Tunai/Transfer, lalu tekan Simpan Lunas.",
      "Jika kiriman Non-COD tertahan di tab Menunggu Saldo karena saldo Mengantar kurang, isi saldo dulu lalu buka detail INV dan tekan Bayar ke Mengantar & Terbitkan Resi. Kiriman COD tidak memakai saldo; alasan lain resi belum terbit tertulis di detail INV.",
      "Untuk membatalkan kiriman sebelum dibawa kurir: buka detail INV, tekan tautan merah Batalkan kiriman atau pembayaran…, isi Alasan pembatalan (min. 3 karakter), lalu konfirmasi Batalkan Kiriman.",
      "Membatalkan pembayaran, atau kiriman yang sudah dibayar, dilakukan pemilik gerai. Kasir meminta pemilik membuka INV itu lalu menekan Batalkan Pembayaran.",
    ],
    link: { to: "/kiriman?tab=belum-dibayar", label: "Buka Belum Dibayar" },
  },
  {
    id: "pickup",
    title: "Serah terima paket ke kurir (Pickup & Surat Jalan)",
    anchor: "pickup",
    steps: [
      "Buka Kiriman › Pickup & Surat Jalan, lalu tekan Mulai Pindai pada ekspedisi yang kurirnya datang.",
      "Pindai barcode setiap paket sampai daftar Belum dipindai kosong. Jika muncul peringatan merah SALAH KURIR, sisihkan paket tersebut.",
      "Isi Nama kurir, No HP kurir, No. polisi, minta kurir tanda tangan, lalu tekan Serahkan ke Kurir (atau Diantar Sendiri ke Agen bila gerai mengantar sendiri). Pilih agen di kecamatan yang sama dengan gerai agar paket tidak tertahan di ekspedisi.",
      "Kurir tidak bisa tanda tangan di layar? Tekan Cetak untuk Ditandatangani, minta kurir tanda tangan di kertas, lalu unggah lewat Foto Surat Jalan.",
      "Kurir tidak datang? Jemput ulang tidak bisa dipesan dari GeraiExpress. Buat tiket pickup di Mengantar, atau antar sendiri ke agen (kecuali Anteraja).",
      "Cetak Surat Jalan sebagai bukti serah terima; salinannya tersimpan di riwayat Pickup & Surat Jalan.",
    ],
    link: { to: "/kiriman?tab=pickup", label: "Buka Pickup & Surat Jalan" },
  },
  {
    id: "retur",
    title: "Paket retur",
    anchor: "retur",
    steps: [
      "Paket retur kembali ke alamat gerai, bukan ke rumah pengirim. Buka Kiriman › Meja Retur.",
      "Pindai resi atau INV, pilih kondisi paket (wajib ambil foto bila penyok, rusak, atau terbuka), lalu tekan Terima Paket Retur.",
      "Paket penyok atau rusak? Jangan buka paket dulu. Rekam video saat membukanya; Mengantar mewajibkannya untuk klaim rusak. Untuk SPX, kerusakan pada kemasan saja tidak bisa diklaim.",
      "Tekan Kirim Kode Ambil lalu Buka WhatsApp (atau Salin Kode) untuk mengirim 4 angka Kode Ambil ke pengirim asli.",
      "Saat pengirim datang, ketik 4 angka Kode Ambil yang disebutkannya lalu tekan Serahkan ke Pengirim (pemilik juga bisa memakai Tanpa kode (cek KTP) bila HP pengirim bermasalah).",
      "Biaya retur dipotong dari saldo Mengantar sesuai tagihan ekspedisi dan tercatat di menu Keuangan pemilik.",
    ],
    link: { to: "/kiriman?tab=retur", label: "Buka Meja Retur" },
    source: { href: "https://help.mengantar.com/id/articles/14715380-layanan-spx-di-mengantar-pengiriman-pickup-rts-hingga-claim", title: "Layanan SPX di Mengantar: Pengiriman, Pickup, RTS, hingga Claim", readOn: "25 Desember 2026" },
  },
  {
    id: "kendala",
    title: "Paket macet & pengajuan klaim",
    anchor: "kendala",
    steps: [
      "Buka Kiriman › Kendala & Klaim untuk memantau paket Tidak Bergerak, Gagal Antar, Selisih Berat / Tujuan, Bisa Klaim, Status Bertentangan, dan Perlu Tindakan.",
      "Pada tab Bisa Klaim, perhatikan hitungan mundur batas waktu klaim tiap ekspedisi agar tidak kedaluwarsa.",
      "Tekan Ajukan Klaim untuk mengumpulkan keterangan dan foto bukti dalam draf. Foto besar dikecilkan otomatis.",
      "Pemilik membuka Paket klaim, lalu menekan Siapkan Klaim ke Mengantar. Tiket klaim terbuka dengan pesan dan foto yang sudah terisi. Periksa isinya, lalu tekan Kirim ke Mengantar.",
      "Paket tidak bergerak atau gagal antar? Kasir juga bisa menekan Buat Tiket. Untuk selisih berat, ikuti panduan Banding selisih berat.",
      "Klaim paket rusak perlu video unboxing dan harus dilaporkan paling lambat 3 hari setelah paket diterima. Jika hitungan mundur di Bisa Klaim lebih singkat, ikuti hitungan mundur itu. Yang belum bisa diklaim: cairan lebih dari 100 ml, tanaman hidup, dan paket yang pengemasannya tidak sesuai standar. Untuk SPX, kerusakan pada kemasan saja juga tidak bisa diklaim (sumbernya ada di panduan Paket retur).",
    ],
    link: { to: "/kiriman?tab=kendala", label: "Buka Kendala & Klaim" },
    source: { href: "https://help.mengantar.com/id/articles/6046101-yang-belum-dapat-diajukan-klaim", title: "Yang Belum Dapat Diajukan Klaim", readOn: "25 Desember 2026" },
  },
  {
    id: "tiket",
    title: "Tiket & klaim",
    anchor: "tiket",
    steps: [
      "Buka Tiket › Buat Tiket, lalu cari INV atau nomor resi. Tiket hanya bisa dibuat untuk kiriman yang sudah punya resi.",
      "Pilih Masalah Pengiriman untuk paket tidak ada update, kirim ulang, tahan paket, atau pengembalian. Klaim Retur dan Klaim Rusak/Hilang hanya bisa diajukan pemilik gerai.",
      "Tulis kendalanya minimal 30 karakter, tambahkan foto atau video bila ada, lalu tekan Kirim ke Mengantar. Foto besar dikecilkan otomatis.",
      "Periksa tab Perlu Dibalas. Buka tiketnya dan balas di sana supaya percakapan tetap dalam satu tempat.",
      "Menutup atau memprioritaskan tiket dilakukan di dashboard Mengantar, bukan di aplikasi ini.",
      "Keputusan klaim ada di Mengantar dan ekspedisi. Jangan menjanjikan ganti rugi ke pelanggan sebelum ada keputusan.",
    ],
    link: { to: "/tiket", label: "Buka Tiket" },
  },
  {
    id: "banding-berat",
    title: "Banding selisih berat",
    anchor: "banding-berat",
    steps: [
      "Sebelum paket diserahkan ke kurir, foto paket di atas timbangan. Nomor resi, kondisi paket, dan angka timbangan harus terbaca. Simpan fotonya di HP atau komputer gerai karena aplikasi ini tidak menyimpan foto timbangan.",
      "Bila berat yang ditagih berbeda, buka Kiriman › Kendala & Klaim › Selisih Berat / Tujuan, lalu tekan Ajukan Banding untuk melihat batas pengajuan dan menyalin pesannya.",
      `Batas pengajuannya berbeda. ${WEIGHT_APPEAL_RULES.map((r) => `${r.names}: ${appealRuleText(r)}.`).join(" ")} Untuk Anteraja dan Pos Indonesia, Mengantar tidak menyebut tanggal batasnya.`,
      "Pemilik menghubungi Live Chat Mengantar, menyebut “banding selisih berat”, lalu menempel pesan tadi dan mengirim fotonya. Banding tidak lewat Tiket dan tidak otomatis disetujui.",
    ],
    link: { to: "/kiriman?tab=kendala&bucket=selisih_berat", label: "Buka Selisih Berat" },
    source: WEIGHT_APPEAL_SOURCE,
  },
  {
    id: "cod-fiktif",
    title: "Kenali order COD fiktif",
    anchor: "cod-fiktif",
    steps: [
      "Untuk pengirim yang baru dikenal, minta lihat bukti pesanannya. Cocokkan nama penerima, isi paket, dan harga barang COD.",
      "Waspadai barang yang tidak dipesan penerima, banyak nomor penerima yang salah, permintaan resi tanpa paket, atau COD yang hanya dipakai untuk mencairkan uang tunai.",
      "Lihat lencana riwayat COD penerima di Kiriman Satuan. Lencana itu tanda untuk memeriksa lagi, bukan bukti penipuan.",
      "Bila masih ragu, jangan terbitkan resi dulu dan beri tahu pemilik gerai.",
      "Kiriman memakai akun Mengantar gerai. Akun yang terbukti melanggar dapat ditinjau selama 90 hari, dan dana yang tertahan tidak bisa ditarik selama peninjauan.",
    ],
    link: { to: "/kasir", label: "Buka Kiriman Satuan" },
    source: { href: "https://help.mengantar.com/id/articles/14715377-kenali-aktivitas-fraud-dan-penyalahgunaan-layanan-mengantar", title: "Kenali Aktivitas Fraud dan Penyalahgunaan Layanan", readOn: "25 Desember 2026" },
  },
  {
    id: "domain",
    title: "Domain sendiri untuk situs gerai",
    anchor: "situs-gerai",
    steps: [
      "Siapkan domain atau subdomain milik gerai.",
      "Tambahkan domain di Pengaturan › Situs Gerai (paket Pro).",
      "Buat record DNS sesuai petunjuk yang muncul, lalu tunggu verifikasi.",
      "Sertifikat HTTPS dibuat otomatis setelah DNS benar.",
    ],
    link: { to: "/pengaturan/mini-site", label: "Buka Pengaturan Situs Gerai", ownerOnly: true },
  },
]

export function BantuanPage() {
  const w = useWorkspace()
  const owner = isOwner(w)
  const [q, setQ] = useState("")
  const [support, setSupport] = useState<{ whatsapp: string | null; email: string } | null>(null)
  const panduanBase = `${brandOrigin()}/panduan`
  useEffect(() => {
    api<{ whatsapp: string | null; email: string }>("/support").then(setSupport).catch(() => setSupport({ whatsapp: null, email: "bantuan@geraiexpress.com" }))
  }, [])
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return GUIDES.filter((g) => words.every((word) => `${g.title} ${g.steps.join(" ")}`.toLowerCase().includes(word)))
  }, [q])
  const contact = support?.whatsapp
    ? <AnchorButton href={`https://wa.me/${support.whatsapp}`} target="_blank" rel="noopener noreferrer"><MessageCircleIcon aria-hidden /> Hubungi Bantuan</AnchorButton>
    : <AnchorButton href={`mailto:${support?.email ?? "bantuan@geraiexpress.com"}`}><MessageCircleIcon aria-hidden /> Hubungi Bantuan</AnchorButton>
  return (
    <div className="flex w-full max-w-4xl flex-col gap-4 pb-24 md:gap-5 md:pb-0">
      <PageTitle title="Bantuan & Panduan" description="Panduan ringkas untuk pekerjaan sehari-hari di loket. Huruf terasa kecil? Atur Ukuran Teks (100% / 112% / 125%) di menu profil pojok kanan atas." />
      <Panel className="flex flex-wrap items-center justify-between gap-3 border-primary/20 bg-brand-tint/60">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-tint text-primary"><BookOpenIcon className="size-4" /></span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-sm font-semibold text-slate-950 md:text-base">Panduan bergambar langkah demi langkah</h2>
            <p className="text-sm text-muted-foreground">Dilengkapi tangkapan layar asli dan penanda nomor untuk pemilik gerai serta kasir baru.</p>
          </div>
        </div>
        <AnchorButton variant="outline" className="bg-white" href={panduanBase} target="_blank" rel="noopener noreferrer">
          Buka Panduan Bergambar <ExternalLinkIcon aria-hidden />
        </AnchorButton>
      </Panel>
      <Panel className="flex flex-col gap-2">
        <Field>
          <FieldLabel htmlFor="cari-panduan">Cari panduan</FieldLabel>
          <div className="relative">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="cari-panduan" type="search" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="printer, COD, retur, batal, klaim…" />
          </div>
        </Field>
      </Panel>
      <SectionCard icon={BookOpenIcon} title="Panduan" description={<span className="tabular-nums">{list.length} dari {GUIDES.length} panduan</span>} flush>
        {list.length === 0 ? (
          <EmptyState
            icon={SearchIcon}
            title="Panduan tidak ditemukan"
            body="Coba kata kunci lain seperti printer, COD, retur, atau klaim."
            action={<Button type="button" variant="outline" size="sm" onClick={() => setQ("")}>Hapus Pencarian</Button>}
          />
        ) : null}
        <ul className="divide-y divide-slate-100">
          {list.map((g) => (
            <li key={g.id}>
              <details open={q.length > 0} className="group px-4 md:px-5">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-lg py-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600 transition-colors group-open:bg-brand-tint group-open:text-primary"><BookOpenIcon className="size-4" /></span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-semibold text-slate-950">{g.title}</span>
                    <span className="text-xs text-muted-foreground">{g.steps.length} langkah</span>
                  </span>
                  <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="pb-4 pl-0 sm:pl-11">
                  <ol className="flex flex-col gap-2 text-sm">
                    {g.steps.map((s, i) => (
                      <li key={s} className="flex gap-2.5">
                        <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">{i + 1}</span>
                        <span>{s}</span>
                      </li>
                    ))}
                  </ol>
                  {g.source ? (
                    <p className="mt-3 text-sm text-muted-foreground">
                      Sumber: Pusat Bantuan Mengantar, dibaca {g.source.readOn}. Ketentuannya bisa berubah; yang terbaru ada di artikelnya.{" "}
                      <a href={g.source.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline-offset-4 hover:underline md:min-h-0">
                        {g.source.title} <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
                      </a>
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {g.link && (!g.link.ownerOnly || owner) ? <LinkButton variant="outline" size="sm" to={g.link.to}>{g.link.label}</LinkButton> : null}
                    <AnchorButton variant="ghost" size="sm" href={`${panduanBase}#${g.anchor}`} target="_blank" rel="noopener noreferrer">
                      Lihat panduan lengkap <ExternalLinkIcon aria-hidden />
                    </AnchorButton>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </SectionCard>
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600"><LifeBuoyIcon className="size-4" /></span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className="text-sm font-semibold md:text-base">Masih butuh bantuan?</h2>
            <p className="text-sm text-muted-foreground">Masalah paket atau klaim: buat Tiket ke Mengantar dan kurir.</p>
            <p className="text-sm text-muted-foreground">Masalah aplikasi atau akun: hubungi tim GeraiExpress{support && !support.whatsapp ? <> di <span className="break-words">{support.email}</span></> : null}.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton variant="outline" to="/tiket"><TicketIcon aria-hidden /> Buka Tiket</LinkButton>
          {contact}
        </div>
      </Panel>
    </div>
  )
}
