// Ten transactional templates in Bahasa Indonesia (spec 12 §1, §4). Plain text always; one shared HTML layout
// (`layout`): a single left-aligned white column, tables and inline styles only, no card and no ornament. The only
// image is the wordmark logo (a PNG the brand Worker serves, exported from `@gx/domain/brand`); its alt text
// `GeraiExpress` fits when images are blocked. The PNG sits on a white rounded pill so it stays readable in forced-dark
// mail clients.
// Links only to geraiexpress.com hosts; no pixels or attachments. The footer reads only filled legal fields (DEC-218).

export type TemplateId =
  | "signup_otp"
  | "password_reset"
  | "kasir_invite"
  | "email_change_otp"
  | "application_status"
  | "security_alert"
  | "application_submitted"
  | "admin_new_application"
  | "mengantar_key_otp"
  | "login_code"

export interface LegalFooter {
  legalName: string | null
  supportEmail: string | null
}

export type TemplateVars = {
  signup_otp: { code: string }
  password_reset: { link: string }
  kasir_invite: { link: string; outletName: string; inviterName: string }
  email_change_otp: { code: string }
  /** TASK-740: replacing the gerai's working Mengantar API key. */
  mengantar_key_otp: { code: string; outletName: string }
  /** Sign-in by email code; `when` and `device` are those of the request, so a stranger's request is visible. */
  login_code: { code: string; when: string; device: string }
  /** `slug`: shown as the mini-site address on the approval; rows queued before it existed render without it. */
  application_status: { outletName: string; decision: "approved" | "rejected"; reason?: string | null; link: string; slug?: string | null }
  security_alert: { when: string; device: string; link: string }
  application_submitted: { outletName: string; slug: string; link: string }
  /** `active`: the gerai went live at registration (DEC-264); without it the application waits for a review. */
  admin_new_application: { outletName: string; slug: string; areaLabel: string; link: string; active?: boolean }
}

export interface Rendered {
  subject: string
  text: string
  html: string
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

const ALLOWED_LINK = /^https?:\/\/([a-z0-9-]+\.)*geraiexpress\.(com|localhost)(:\d+)?\//

function assertLink(link: string): string {
  if (!ALLOWED_LINK.test(link)) throw new Error("email links must point to geraiexpress.com hosts")
  return link
}

const GUIDE_URL = "https://geraiexpress.com/panduan"
// The GeraiExpress wordmark on a white rounded pill, registered in BRAND_ASSETS (apps/worker/src/brand/index.ts).
// PNG: mail clients do not render SVG.
const LOGO_URL = "https://geraiexpress.com/logo-email.png"

/** Legal lines shared by both parts: why the recipient got this, then the legal name when filled. */
function legalLines(f: LegalFooter, why: string): string[] {
  return f.legalName ? [why, f.legalName] : [why]
}

const textFooter = (f: LegalFooter, why: string) =>
  `\n\n—\n${[...legalLines(f, why), ...(f.supportEmail ? [`Bantuan: ${f.supportEmail}`] : []), `Panduan: ${assertLink(GUIDE_URL)}`].join("\n")}`

const siteAddress = (slug: string) => (slug.includes(".") ? slug : `${slug}.geraimitra.com`)

// Ink #0F172A, muted #475569 / #64748B, hairline #E2E8F0, and one accent (#0B4FE3) for the button and links only.
// Every text/background pair is >= 4.5:1 on white.
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`
const WIDE = `${TABLE} width="100%"`
const RULE = "1px solid #E2E8F0"

/** Paragraph of trusted HTML: callers escape every interpolated value. */
const p = (html: string) => `<p style="margin:0 0 16px">${html}</p>`

/** Secondary sentence (trusted HTML): same size, muted. */
const muted = (html: string) => `<p style="margin:0 0 16px;color:#475569">${html}</p>`

/** One-time code between two hairlines, its validity underneath. */
const code = (value: string, validity: string) =>
  `<table ${WIDE} style="margin:8px 0 12px"><tr><td style="border-top:${RULE};border-bottom:${RULE};padding:24px 0;font-size:34px;line-height:40px;font-weight:700;letter-spacing:6px;font-variant-numeric:tabular-nums">${esc(value)}</td></tr></table><p style="margin:0 0 24px;font-size:14px;line-height:22px;color:#475569">${esc(validity)}</p>`

const facts = (rows: [label: string, value: string][]) =>
  `<table ${WIDE} style="margin:8px 0 24px;border-top:${RULE}">${rows.map(([label, value]) => `<tr><td width="104" valign="top" style="width:104px;padding:12px 8px 12px 0;border-bottom:${RULE};font-size:15px;line-height:24px;color:#475569">${esc(label)}</td><td valign="top" style="padding:12px 0;border-bottom:${RULE};font-size:15px;line-height:24px;word-break:break-word">${esc(value)}</td></tr>`).join("")}</table>`

/** "Langkah berikutnya": at most three numbered steps, each one checked against /panduan. */
const steps = (items: string[]) =>
  `<p style="margin:8px 0 8px;font-weight:600">Langkah berikutnya</p><table ${WIDE} style="margin:0 0 24px">${items.map((item, i) => `<tr><td width="24" valign="top" style="width:24px;padding:4px 0;color:#475569">${i + 1}.</td><td valign="top" style="padding:4px 0">${esc(item)}</td></tr>`).join("")}</table>`

const stepsText = (items: string[]) => `\n\nLangkah berikutnya:\n${items.map((item, i) => `${i + 1}. ${item}`).join("\n")}`

/**
 * Primary action: a 48px-tall table-cell button, then the same link as text for clients that drop the button.
 * Outlook for Windows ignores padding on `<a>` and margins on tables: `mso-padding-alt` pads the cell there, and the
 * gap under the button is the paragraph's own margin.
 */
function button(link: string, label: string): string {
  const href = esc(assertLink(link))
  return `<table ${TABLE} style="margin:8px 0 0"><tr><td bgcolor="#0B4FE3" style="background:#0B4FE3;border-radius:8px;mso-padding-alt:14px 24px"><a href="${href}" style="display:inline-block;padding:14px 24px;font-size:16px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px">${esc(label)}</a></td></tr></table><p style="margin:16px 0 24px;font-size:13px;line-height:20px;color:#64748B">Jika tombol tidak berfungsi, salin tautan ini ke peramban Anda:<br><a href="${href}" style="color:#0B4FE3;word-break:break-all">${href}</a></p>`
}

interface Layout {
  /** Inbox preview line; hidden in the opened email. */
  preheader: string
  title: string
  /** Gerai the email is about: one line under the title, with its mini-site address when known. */
  gerai?: { name: string; address?: string | null }
  /** Trusted HTML built from `p`, `muted`, `code`, `facts`, `steps` and `button`. */
  body: string
  legal: LegalFooter
  why: string
}

function layout(l: Layout): string {
  const gerai = l.gerai
    ? `<p style="margin:0 0 24px;font-size:15px;line-height:24px;color:#475569"><span style="font-weight:600;color:#0F172A">${esc(l.gerai.name)}</span>${l.gerai.address ? ` · ${esc(l.gerai.address)}` : ""}</p>`
    : ""
  const help = `Butuh bantuan? ${l.legal.supportEmail ? `Tulis ke ${esc(l.legal.supportEmail)} atau baca` : "Baca"} <a href="${esc(assertLink(GUIDE_URL))}" style="color:#0B4FE3">Panduan GeraiExpress</a>.`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(l.title)}</title></head><body style="margin:0;padding:0;background:#FFFFFF"><div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#FFFFFF">${esc(l.preheader)}</div><table ${WIDE} bgcolor="#FFFFFF" style="background:#FFFFFF"><tr><td align="center" style="padding:32px 24px"><!--[if mso]><table role="presentation" width="520" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]--><table ${WIDE} style="max-width:520px"><tr><td style="text-align:left;${FONT};font-size:16px;line-height:26px;color:#0F172A"><img src="${LOGO_URL}" width="172" height="32" alt="GeraiExpress" style="display:block;width:172px;height:32px;border:0;outline:none;font-size:18px;line-height:32px;font-weight:700;color:#012676"><h1 style="margin:32px 0 ${gerai ? 4 : 24}px;font-size:24px;line-height:32px;font-weight:700;letter-spacing:-.2px">${esc(l.title)}</h1>${gerai}${l.body}<div style="margin-top:16px;padding-top:24px;border-top:${RULE};font-size:13px;line-height:20px;color:#64748B">${[help, ...legalLines(l.legal, l.why).map(esc)].join("<br>")}</div></td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`
}

export function renderTemplate<T extends TemplateId>(id: T, vars: TemplateVars[T], legal: LegalFooter): Rendered {
  switch (id) {
    case "signup_otp": {
      const { code: otp } = vars as TemplateVars["signup_otp"]
      const why = "Anda menerima email ini karena alamat ini dipakai untuk mendaftar gerai di GeraiExpress."
      const secret = "Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku dari GeraiExpress."
      return {
        subject: `Kode verifikasi GeraiExpress: ${otp}`,
        text: `Kode verifikasi Anda: ${otp}\n\nKode berlaku 10 menit. ${secret}\nJika Anda tidak mendaftar, abaikan email ini.${textFooter(legal, why)}`,
        html: layout({
          preheader: `Kode berlaku 10 menit. ${secret}`,
          title: "Kode verifikasi Anda",
          body: `${code(otp, "Berlaku 10 menit")}${muted(secret)}${muted("Jika Anda tidak mendaftar, abaikan email ini.")}`,
          legal,
          why,
        }),
      }
    }
    case "login_code": {
      const { code: raw, when, device } = vars as TemplateVars["login_code"]
      const otp = `${raw.slice(0, 4)} ${raw.slice(4)}`
      const why = "Anda menerima email ini karena ada permintaan masuk ke akun GeraiExpress dengan alamat ini."
      const secret = "Jangan berikan kode ini kepada siapa pun, termasuk yang mengaku dari GeraiExpress atau Mengantar. Kami tidak pernah meminta kode lewat telepon atau WhatsApp."
      const ignore = "Jika bukan Anda yang meminta, abaikan email ini. Akun Anda tetap aman selama kode tidak dibagikan."
      return {
        // Unlike the sign-up code this one opens an account by itself: never on a lock screen or in a subject log.
        subject: "Kode masuk GeraiExpress",
        // Previews may come from the text part as well, so the code stands after the warning there too.
        text: `Berlaku 10 menit. ${secret}\n\nKode untuk masuk ke akun GeraiExpress Anda: ${otp}\n\nWaktu: ${when}\nPerangkat: ${device}\n\n${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Berlaku 10 menit. ${secret}`,
          title: "Kode masuk Anda",
          body: `${p("Pakai kode ini untuk masuk ke akun GeraiExpress Anda:")}${code(otp, "Berlaku 10 menit")}${facts([["Waktu", when], ["Perangkat", device]])}${p(secret)}${muted(ignore)}`,
          legal,
          why,
        }),
      }
    }
    case "mengantar_key_otp": {
      const { code: otp, outletName } = vars as TemplateVars["mengantar_key_otp"]
      const why = `Anda menerima email ini karena ada permintaan mengganti API key Mengantar gerai ${outletName} di GeraiExpress.`
      const ignore = "Jika bukan Anda yang meminta, abaikan email ini dan segera ganti kata sandi akun GeraiExpress Anda."
      return {
        subject: `Kode ganti API key Mengantar: ${otp}`,
        text: `Kode untuk mengganti API key Mengantar gerai ${outletName}: ${otp}\n\nKode berlaku 10 menit. ${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Kode berlaku 10 menit. ${ignore}`,
          title: "Kode ganti API key Mengantar",
          body: `${p(`Kode untuk mengganti API key Mengantar gerai ${esc(outletName)}:`)}${code(otp, "Berlaku 10 menit")}${muted(ignore)}`,
          legal,
          why,
        }),
      }
    }
    case "email_change_otp": {
      const { code: otp } = vars as TemplateVars["email_change_otp"]
      const why = "Anda menerima email ini karena ada permintaan mengganti email akun GeraiExpress ke alamat ini."
      const ignore = "Jika Anda tidak meminta penggantian email, abaikan email ini."
      return {
        subject: `Kode ganti email GeraiExpress: ${otp}`,
        text: `Kode untuk mengganti email akun Anda: ${otp}\n\nKode berlaku 10 menit. ${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Kode berlaku 10 menit. ${ignore}`,
          title: "Kode ganti email",
          body: `${p("Kode untuk mengganti email akun Anda:")}${code(otp, "Berlaku 10 menit")}${muted(ignore)}`,
          legal,
          why,
        }),
      }
    }
    case "password_reset": {
      const { link } = vars as TemplateVars["password_reset"]
      const why = "Anda menerima email ini karena ada permintaan atur ulang kata sandi untuk akun GeraiExpress Anda."
      const validity = "Tautan berlaku 30 menit dan hanya bisa dipakai sekali. Setelah kata sandi diganti, perangkat lain akan dikeluarkan dari akun."
      const ignore = "Jika Anda tidak meminta ini, abaikan email ini; kata sandi Anda tidak berubah."
      return {
        subject: "Atur ulang kata sandi GeraiExpress",
        text: `Buka tautan ini untuk membuat kata sandi baru:\n${assertLink(link)}\n\n${validity}\n${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: validity,
          title: "Atur ulang kata sandi",
          body: `${p("Tekan tombol di bawah untuk membuat kata sandi baru.")}${button(link, "Buat Kata Sandi Baru")}${p(validity)}${muted(ignore)}`,
          legal,
          why,
        }),
      }
    }
    case "kasir_invite": {
      const { link, outletName, inviterName } = vars as TemplateVars["kasir_invite"]
      const why = "Anda menerima email ini karena pemilik gerai mengundang alamat ini sebagai kasir."
      const validity = "Undangan berlaku 7 hari dan hanya bisa dipakai sekali."
      // Checked against /panduan "Mengundang kasir" and the /undangan page (it lands on Beranda).
      const next = ["Tekan Buat Akun Kasir, lalu isi data yang diminta.", "Setelah itu Anda langsung masuk ke Beranda gerai.", "Layani pelanggan dari menu Buat Kiriman."]
      return {
        subject: `Undangan menjadi kasir di ${outletName}`,
        text: `${inviterName} mengundang Anda menjadi kasir di ${outletName} pada GeraiExpress.\n\nBuat akun melalui tautan ini:\n${assertLink(link)}\n\n${validity}${stepsText(next)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `${inviterName} mengundang Anda menjadi kasir di ${outletName} pada GeraiExpress.`,
          title: "Undangan menjadi kasir",
          gerai: { name: outletName },
          body: `${p(`${esc(inviterName)} mengundang Anda menjadi kasir di <strong>${esc(outletName)}</strong> pada GeraiExpress.`)}${button(link, "Buat Akun Kasir")}${steps(next)}${p(validity)}`,
          legal,
          why,
        }),
      }
    }
    case "application_status": {
      const { outletName, decision, reason, link, slug } = vars as TemplateVars["application_status"]
      const why = "Anda menerima email ini karena mengajukan pendaftaran gerai di GeraiExpress."
      if (decision === "approved") {
        const mengantar = "Status koneksi akun pengiriman Mengantar dapat dilihat di Pengaturan › Mengantar."
        // Checked against /panduan "Menyiapkan gerai setelah aktif" and "Mengenal layar utama".
        const next = ["Buka Pengaturan › Mengantar, lalu isi saldo di Mengantar.", "Pilih format label di Pengaturan › Printer & Struk, lalu tekan Cetak Uji Contoh.", "Buat kiriman pertama dari menu Buat Kiriman."]
        return {
          subject: `Gerai ${outletName} sudah aktif`,
          text: `Selamat, gerai ${outletName} sudah aktif dan Anda sudah bisa masuk untuk menyiapkannya. ${mengantar}\n\nMasuk ke beranda gerai:\n${assertLink(link)}${stepsText(next)}${textFooter(legal, why)}`,
          html: layout({
            preheader: `Selamat, gerai ${outletName} sudah aktif dan Anda sudah bisa masuk untuk menyiapkannya.`,
            title: "Gerai Anda sudah aktif",
            gerai: { name: outletName, address: slug ? siteAddress(slug) : null },
            body: `${p(`Selamat, gerai <strong>${esc(outletName)}</strong> sudah aktif dan Anda sudah bisa masuk untuk menyiapkannya. ${esc(mengantar)}`)}${button(link, "Masuk ke Beranda")}${steps(next)}`,
            legal,
            why,
          }),
        }
      }
      const sorry = `Mohon maaf, pengajuan gerai ${outletName} belum dapat kami setujui.`
      return {
        subject: `Pengajuan ${outletName} belum dapat disetujui`,
        text: `${sorry}${reason ? `\n\nAlasan: ${reason}` : ""}\n\nAnda dapat memperbaiki data lalu mengajukan kembali:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: sorry,
          title: "Pengajuan belum dapat disetujui",
          gerai: { name: outletName },
          body: `${p(`Mohon maaf, pengajuan gerai <strong>${esc(outletName)}</strong> belum dapat kami setujui.`)}${reason ? p(`<strong style="font-weight:600">Alasan:</strong> ${esc(reason)}`) : ""}${p("Anda dapat memperbaiki data lalu mengajukan kembali.")}${button(link, "Perbaiki Pengajuan")}`,
          legal,
          why,
        }),
      }
    }
    case "security_alert": {
      const { when, device, link } = vars as TemplateVars["security_alert"]
      const why = "Anda menerima email ini untuk menjaga keamanan akun GeraiExpress Anda."
      return {
        subject: "Ada yang masuk ke akun GeraiExpress Anda",
        text: `Akun Anda baru saja dipakai masuk pada ${when} dari ${device}.\n\nJika itu Anda, tidak perlu melakukan apa pun. Jika bukan, segera ganti kata sandi dan keluarkan perangkat lain:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Akun Anda baru saja dipakai masuk pada ${when} dari ${device}.`,
          title: "Ada yang masuk ke akun Anda",
          body: `${p("Akun Anda baru saja dipakai masuk:")}${facts([["Waktu", when], ["Perangkat", device]])}${p("Jika itu Anda, tidak perlu melakukan apa pun. Jika bukan, segera ganti kata sandi dan keluarkan perangkat lain.")}${button(link, "Amankan Akun")}`,
          legal,
          why,
        }),
      }
    }
    case "application_submitted": {
      const { outletName, slug, link } = vars as TemplateVars["application_submitted"]
      const domain = siteAddress(slug)
      const why = "Anda menerima email ini karena mengajukan pendaftaran gerai di GeraiExpress."
      return {
        subject: `Pengajuan gerai ${outletName} sedang kami periksa`,
        text: `Terima kasih, pengajuan gerai ${outletName} (${domain}) sudah kami terima dan sedang ditinjau oleh tim GeraiExpress.\n\nPantau status pendaftaran Anda di sini:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Terima kasih, pengajuan gerai ${outletName} sudah kami terima dan sedang ditinjau oleh tim GeraiExpress.`,
          title: "Pengajuan sedang diperiksa",
          gerai: { name: outletName, address: domain },
          body: `${p(`Terima kasih, pengajuan gerai <strong>${esc(outletName)}</strong> sudah kami terima dan sedang ditinjau oleh tim GeraiExpress.`)}${button(link, "Pantau Status Pendaftaran")}`,
          legal,
          why,
        }),
      }
    }
    case "admin_new_application": {
      const { outletName, slug, areaLabel, link, active } = vars as TemplateVars["admin_new_application"]
      const domain = siteAddress(slug)
      const why = "Notifikasi otomatis konsol Super Admin GeraiExpress."
      const title = active ? "Gerai baru aktif" : "Pengajuan gerai baru"
      const lead = active ? "Gerai baru mendaftar dan langsung aktif. Verifikasi seller dilakukan Mengantar:" : "Ada pengajuan gerai baru yang menunggu tinjauan:"
      const action = active ? "Buka Detail Gerai" : "Tinjau Pengajuan"
      return {
        subject: `${title}: ${outletName}`,
        text: `${lead}\n- Nama gerai: ${outletName}\n- Alamat: ${domain}\n- Wilayah titik jemput: ${areaLabel}\n\n${action} di konsol Super Admin:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `${lead} ${outletName}`,
          title,
          gerai: { name: outletName, address: domain },
          body: `${p(lead)}${facts([["Titik jemput", areaLabel]])}${button(link, action)}`,
          legal,
          why,
        }),
      }
    }
  }
  throw new Error(`unknown template ${String(id)}`)
}
