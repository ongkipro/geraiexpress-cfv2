// Ten transactional templates in Bahasa Indonesia (spec 12 §1, §4). Plain text always; one shared HTML layout
// (`layout`): a soft blue-grey backdrop with one rounded 520 px white column, the transparent wordmark on
// a tinted header band (blue for codes/links/invites, green for active gerai, amber for
// review/revision, red only for security alerts), thin yellow marker highlight for the single key point, one small
// person per email (@2x PNG) served from BRAND_ASSETS (alt="" so blocked images leave no broken box), tables and inline styles as
// the base with a small <style> block for phone width and dark mode. Links only to geraiexpress.com hosts and our social accounts; no pixels,
// forms, scripts, web fonts, or attachments. The footer reads only filled legal fields (DEC-218).

import { SOCIAL_LINKS } from "../brand/seo"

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
const CONTACT_URL = "https://geraiexpress.com/hubungi-kami"
// The transparent wordmark stands on the colour band. PNG, exported from the SVG by scripts/brand/sync-logo.mjs: Gmail and
// Outlook do not draw SVG. Clients that report dark mode swap to the white letters; Outlook never sees the second picture.
const LOGO_STYLE = "width:172px;height:28px;border:0;outline:none;font-size:18px;line-height:28px;font-weight:700"
const LOGO = `<img class="em-logo" src="https://geraiexpress.com/email/logo.png" width="172" height="28" alt="GeraiExpress" style="display:block;${LOGO_STYLE};color:#012676"><!--[if !mso]><!--><img class="em-logo-dark" src="https://geraiexpress.com/email/logo-gelap.png" width="172" height="28" alt="GeraiExpress" style="display:none;${LOGO_STYLE};color:#F1F5F9"><!--<![endif]-->`

// People of the public site as @2x palette PNGs of about 10 KB (scripts/brand/email-tokoh.mjs): one per email, no GIF and
// no SVG, because Gmail draws no SVG. They stand on the lower edge of the header band. The security alert, and the
// internal notice, carry nobody.
const person = (name: string, width: number) => ({ url: `https://geraiexpress.com/email/tokoh-${name}.png`, width, height: 104 })
const PERSON = {
  daftar: person("baru", 80),
  kasir: person("kasir", 110),
  bantuan: person("bantuan", 83),
  aktif: person("warung", 112),
  periksa: person("panduan", 71),
}

type Tone = "blue" | "green" | "amber" | "red"
const TONES: Record<Tone, { bg: string; tag: string }> = {
  blue: { bg: "#EEF4FF", tag: "#012676" },
  green: { bg: "#ECFDF3", tag: "#14532D" },
  amber: { bg: "#FFFBEB", tag: "#78350F" },
  red: { bg: "#FEF2F2", tag: "#991B1B" },
}

/** Legal lines shared by both parts: why the recipient got this, then the legal name when filled. */
function legalLines(f: LegalFooter, why: string): string[] {
  return f.legalName ? [why, f.legalName] : [why]
}

const textFooter = (f: LegalFooter, why: string) =>
  `\n\n—\nButuh bantuan?\n${[`Hubungi Kami: ${assertLink(CONTACT_URL)}`, `Panduan: ${assertLink(GUIDE_URL)}`, ...(f.supportEmail ? [`Email: ${f.supportEmail}`] : [])].join("\n")}\n\n${legalLines(f, why).join("\n")}`

/** "Gerai Berkah", and not "Gerai Gerai Berkah" for a name that already says it. */
const gerai = (name: string, word = "Gerai") => (/^gerai\b/i.test(name) ? name : `${word} ${name}`)

const siteAddress = (slug: string) => (slug.includes(".") ? slug : `${slug}.geraimitra.com`)

// Every text/background pair is >= 4.5:1 in light mode and in explicit dark mode.
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const MONO = "font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace"
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`
const WIDE = `${TABLE} width="100%"`

/** Progressive enhancement CSS for phone width and dark mode; inline styles alone remain complete without it. */
const EMAIL_STYLE =
  "@media only screen and (max-width:480px){" +
  ".em-wrap{padding:12px 10px!important}" +
  ".em-head{padding-left:18px!important;padding-right:18px!important}" +
  ".em-body{padding:20px 18px 20px!important}" +
  ".em-foot{padding:20px 18px 12px!important}" +
  ".em-h1{font-size:22px!important;line-height:29px!important}" +
  ".em-btn{width:100%!important}" +
  ".em-btn a{display:block!important;text-align:center!important}" +
  ".em-code{font-size:30px!important;line-height:38px!important;letter-spacing:4px!important}" +
  ".em-ill{width:auto!important;height:92px!important}" +
  ".em-ill-cell{width:auto!important;padding-left:10px!important}" +
  "}" +
  "@media only screen and (max-width:350px){" +
  ".em-ill{height:76px!important}" +
  ".em-ill-cell{padding-left:8px!important}" +
  "}" +
  "@media (prefers-color-scheme:dark){" +
  "body,.em-bg{background-color:#0F172A!important}" +
  ".em-card{background-color:#1E293B!important}" +
  ".em-logo{display:none!important}.em-logo-dark{display:block!important}" +
  ".em-head-blue{background-color:#172554!important}" +
  ".em-head-green{background-color:#052E16!important}" +
  ".em-head-amber{background-color:#451A03!important}" +
  ".em-head-red{background-color:#450A0A!important}" +
  ".em-tag-blue{color:#BFDBFE!important}" +
  ".em-tag-green{color:#BBF7D0!important}" +
  ".em-tag-amber{color:#FDE68A!important}" +
  ".em-tag-red{color:#FECACA!important}" +
  ".em-h1,.em-ink{color:#F1F5F9!important}" +
  ".em-muted,.em-foot{color:#CBD5E1!important}" +
  ".em-link{color:#93C5FD!important}" +
  ".em-mk{border-bottom-color:#FACC15!important}" +
  ".em-code-box{background-color:#3B310B!important}" +
  ".em-code{color:#FEF08A!important}" +
  ".em-panel{background-color:#0F172A!important}" +
  ".em-reason{background-color:#422006!important;border-left-color:#F59E0B!important}" +
  ".em-reason-lbl{color:#FCD34D!important}" +
  ".em-step-num{background-color:#1E3A8A!important;color:#DBEAFE!important}" +
  "}"

/** Paragraph of trusted HTML: callers escape every interpolated value. */
const p = (html: string, mb = 16) => `<p class="em-ink" style="margin:0 0 ${mb}px;font-size:16px;line-height:25px;color:#0F172A">${html}</p>`

/** Secondary sentence (trusted HTML): >= 16px, muted. */
const muted = (html: string, mb = 16) => `<p class="em-muted" style="margin:0 0 ${mb}px;font-size:16px;line-height:24px;color:#475569">${html}</p>`

/** Thin yellow marker underline behind ONE key phrase at most; survives forced-dark inversion cleanly. */
const mark = (text: string) => `<span class="em-mk" style="border-bottom:4px solid #FFE66B;padding-bottom:1px;font-weight:700">${esc(text)}</span>`

/** One-time code on a soft yellow-marker tint, isolated so tap/select grabs it cleanly as one piece. */
const code = (value: string, validity: string) =>
  `<table ${WIDE} style="margin:8px 0 20px"><tr><td class="em-code-box" bgcolor="#FFF7CC" style="background-color:#FFF7CC;border-radius:12px;padding:20px 20px 18px;text-align:left"><div class="em-code" style="${MONO};font-size:36px;line-height:44px;font-weight:700;letter-spacing:6px;font-variant-numeric:tabular-nums;color:#012676;user-select:all;-webkit-user-select:all">${esc(value)}</div><p class="em-muted" style="margin:8px 0 0;font-size:14px;line-height:20px;color:#475569">${esc(validity)}</p></td></tr></table>`

/** Borderless soft panel for structured facts (time, device, pickup area). Never breaks mid-word on normal text. */
const facts = (rows: [label: string, value: string][]) =>
  `<table ${WIDE} style="margin:8px 0 20px"><tr><td class="em-panel" bgcolor="#F4F6FA" style="background-color:#F4F6FA;border-radius:12px;padding:12px 14px"><table ${WIDE}>${rows.map(([label, value]) => `<tr><td width="92" valign="top" class="em-muted" style="width:92px;padding:6px 8px 6px 0;font-size:14px;line-height:22px;color:#475569">${esc(label)}</td><td valign="top" class="em-ink" style="padding:5px 0;font-size:16px;line-height:24px;font-weight:600;color:#0F172A;word-break:normal;overflow-wrap:anywhere">${esc(value)}</td></tr>`).join("")}</table></td></tr></table>`

/** Rejection reason callout: soft amber wash with left accent bar only (no four-sided box). */
const reasonBox = (reason: string) =>
  `<table ${WIDE} style="margin:0 0 18px"><tr><td class="em-reason" bgcolor="#FFFBEB" style="background-color:#FFFBEB;border-left:4px solid #D97706;border-radius:0 10px 10px 0;padding:14px 16px"><p class="em-reason-lbl" style="margin:0 0 4px;font-size:14px;line-height:20px;font-weight:700;color:#78350F">Alasan:</p><p class="em-ink" style="margin:0;font-size:16px;line-height:24px;color:#0F172A;word-break:normal;overflow-wrap:anywhere">${esc(reason)}</p></td></tr></table>`

/** "Langkah berikutnya": at most three short rows with numbered soft circles sized in `em` so 200% zoom stays clean. */
const steps = (items: string[], last = false) =>
  `<p class="em-ink" style="margin:4px 0 12px;font-size:16px;line-height:24px;font-weight:700;color:#0F172A">Langkah berikutnya</p><table ${WIDE} style="margin:0 0 ${last ? 0 : 18}px">${items.map((item, i) => {
    const pb = i === items.length - 1 ? 0 : 12
    return `<tr><td valign="top" style="width:2em;padding:0 6px ${pb}px 0"><div class="em-step-num" style="width:2em;height:2em;line-height:2em;min-width:26px;min-height:26px;text-align:center;border-radius:999px;background-color:#E8F0FE;color:#012676;font-size:13px;font-weight:700">${i + 1}</div></td><td valign="top" class="em-ink" style="padding:1px 0 ${pb}px 0;font-size:16px;line-height:24px;color:#0F172A">${esc(item)}</td></tr>`
  }).join("")}</table>`

const stepsText = (items: string[]) => `\n\nLangkah berikutnya:\n${items.map((item, i) => `${i + 1}. ${item}`).join("\n")}`

/**
 * Primary action: 48 px tall button (full width on phones), then the plain URL quietly below.
 * Outlook for Windows ignores padding on `<a>` and margins on tables: `mso-padding-alt` pads the cell there.
 */
function button(link: string, label: string, opts: { danger?: boolean; last?: boolean } = {}): string {
  const href = esc(assertLink(link))
  const bg = opts.danger ? "#B91C1C" : "#0B4FE3"
  const mb = opts.last ? 0 : 22
  return `<table class="em-btn" ${TABLE} style="margin:8px 0 0"><tr><td align="center" bgcolor="${bg}" style="background-color:${bg};border-radius:10px;mso-padding-alt:14px 28px"><a href="${href}" style="display:block;padding:14px 28px;font-size:16px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;text-align:center">${esc(label)}</a></td></tr></table><p class="em-muted" style="margin:12px 0 ${mb}px;font-size:13px;line-height:20px;color:#526075">Tombol tidak bisa ditekan? Salin tautan ini:<br><a class="em-link" href="${href}" style="color:#0B4FE3;word-break:break-all">${href}</a></p>`
}

interface SpotIllustration {
  url: string
  width: number
  height: number
}

interface Layout {
  /** Inbox preview line; hidden in the opened email. */
  preheader: string
  tone: Tone
  /** Optional short label where the color alone does not carry extra meaning beyond the title (e.g. alert, revision). */
  tag?: string
  title: string
  /** Gerai the email is about: one line under the title, with its mini-site address when known. */
  gerai?: { name: string; address?: string | null }
  /** One person standing on the lower edge of the header band, right; decorative (alt=""). */
  illustration?: SpotIllustration
  /** Trusted HTML built from `p`, `muted`, `mark`, `code`, `facts`, `reasonBox`, `steps`, and `button`. */
  body: string
  legal: LegalFooter
  why: string
}

function layout(l: Layout): string {
  const t = TONES[l.tone]
  const geraiLine = l.gerai
    ? `<p class="em-muted" style="margin:6px 0 0;font-size:15px;line-height:22px;color:#334155;word-break:normal;overflow-wrap:anywhere"><strong class="em-ink" style="font-weight:700;color:#0F172A">${esc(l.gerai.name)}</strong>${l.gerai.address ? `<br>${esc(l.gerai.address)}` : ""}</p>`
    : ""
  const tagHtml = l.tag
    ? `<p class="em-tag-${l.tone}" style="margin:0;font-size:13px;line-height:18px;font-weight:700;color:${t.tag}">${esc(l.tag)}</p>`
    : ""
  const titleBlock = `${tagHtml}<h1 class="em-h1" style="margin:${l.tag ? 4 : 0}px 0 0;font-size:24px;line-height:31px;font-weight:700;letter-spacing:-.015em;color:#0F172A">${esc(l.title)}</h1>${geraiLine}`
  const headerMain = l.illustration
    ? `<table ${WIDE}><tr><td valign="middle" style="padding:0 0 20px">${titleBlock}</td><td class="em-ill-cell" width="${l.illustration.width + 12}" valign="bottom" align="right" style="width:${l.illustration.width + 12}px;padding-left:12px"><img class="em-ill" src="${l.illustration.url}" width="${l.illustration.width}" height="${l.illustration.height}" alt="" style="display:block;border:0;outline:none;max-width:${l.illustration.width}px;height:auto"></td></tr></table>`
    : titleBlock
  const h = l.illustration ? 12 : 16
// Help first, as two links a thumb can hit; the reason and the legal name stand apart below. No "reply to this mail": a
  // reply quotes the code.
  const link = (href: string, label: string) => `<a class="em-link" href="${esc(assertLink(href))}" style="display:inline-block;padding:10px 20px 10px 0;font-size:15px;line-height:24px;font-weight:700;color:#0B4FE3;text-decoration:none">${label}</a>`
  const foot = `<p class="em-ink" style="margin:0;font-size:15px;line-height:22px;font-weight:700;color:#0F172A">Butuh bantuan?</p><div>${link(CONTACT_URL, "Hubungi Kami")}${link(GUIDE_URL, "Baca Panduan")}</div>${l.legal.supportEmail ? `<a class="em-link" href="mailto:${esc(l.legal.supportEmail)}" style="display:inline-block;padding:4px 0;font-size:15px;line-height:24px;color:#0B4FE3;text-decoration:none">${esc(l.legal.supportEmail)}</a>` : ""}<div style="margin:6px 0 0">${SOCIAL_LINKS.map(([k, name, url]) => `<a href="${url}" style="display:inline-block;padding:10px 20px 10px 0;font-size:13px;line-height:24px;color:#64748B;text-decoration:none"><img src="https://geraiexpress.com/email/sosmed-${k}.png" width="24" height="24" alt="${name}" style="display:block;border:0;outline:none"></a>`).join("")}</div><p style="margin:8px 0 0;font-size:13px;line-height:20px">${legalLines(l.legal, l.why).map(esc).join("<br>")}</p>`
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(l.title)}</title><style>${EMAIL_STYLE}</style></head><body bgcolor="#F1F5FB" style="margin:0;padding:0;background-color:#F1F5FB"><div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#F1F5FB">${esc(l.preheader)}</div><table class="em-bg" ${WIDE} bgcolor="#F1F5FB" style="background-color:#F1F5FB"><tr><td class="em-wrap" align="center" style="padding:28px 16px"><!--[if mso]><table role="presentation" width="520" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]--><table class="em-card" ${WIDE} bgcolor="#FFFFFF" style="max-width:520px;background-color:#FFFFFF;border-radius:16px;overflow:hidden"><tr><td class="em-head em-head-${l.tone}" bgcolor="${t.bg}" style="background-color:${t.bg};padding:20px 28px ${l.illustration ? 0 : 20}px;text-align:left;${FONT}">${LOGO}<div style="height:${h}px;line-height:${h}px;font-size:${h}px">&nbsp;</div>${headerMain}</td></tr><tr><td class="em-body em-ink" style="padding:24px 28px 24px;text-align:left;${FONT};font-size:16px;line-height:25px;color:#0F172A">${l.body}</td></tr></table><table ${WIDE} style="max-width:520px"><tr><td class="em-foot" style="padding:24px 28px 8px;text-align:left;${FONT};font-size:13px;line-height:20px;color:#475569">${foot}</td></tr></table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`
}

export function renderTemplate<T extends TemplateId>(id: T, vars: TemplateVars[T], legal: LegalFooter): Rendered {
  switch (id) {
    case "signup_otp": {
      const { code: otp } = vars as TemplateVars["signup_otp"]
      const why = "Dikirim karena alamat ini dipakai mendaftar."
      const secret = "Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku dari GeraiExpress."
      const ignore = "Tidak merasa mendaftar? Abaikan email ini."
      return {
        subject: `Kode verifikasi GeraiExpress: ${otp}`,
        text: `Masukkan kode ini di halaman pendaftaran: ${otp}\n\nBerlaku 10 menit · sekali pakai. ${secret}\n${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Berlaku 10 menit. ${secret}`,
          tone: "blue",
          title: "Kode Verifikasi Anda",
          illustration: PERSON.daftar,
          body: `${p("Masukkan kode ini di halaman pendaftaran:")}${code(otp, "Berlaku 10 menit · sekali pakai")}${p(secret)}${muted(ignore, 0)}`,
          legal,
          why,
        }),
      }
    }
    case "login_code": {
      const { code: raw, when, device } = vars as TemplateVars["login_code"]
      const otp = `${raw.slice(0, 4)} ${raw.slice(4)}`
      const why = "Dikirim karena ada yang meminta masuk dengan alamat ini."
      const secret = "Jangan berikan kode ini kepada siapa pun, termasuk yang mengaku dari GeraiExpress atau Mengantar. Kami tidak pernah memintanya."
      const ignore = "Bukan Anda yang meminta? Abaikan email ini."
      return {
        // Unlike the sign-up code this one opens an account by itself: never on a lock screen or in a subject log.
        subject: "Kode masuk GeraiExpress",
        // Previews may come from the text part as well, so the code stands after the warning there too.
        text: `Berlaku 10 menit. ${secret}\n\nKode untuk masuk ke akun GeraiExpress Anda: ${otp}\n\nWaktu: ${when}\nPerangkat: ${device}\n\n${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Berlaku 10 menit. ${secret}`,
          tone: "blue",
          title: "Kode Masuk Anda",
          illustration: PERSON.kasir,
          body: `${p("Masukkan kode ini di halaman Masuk:")}${code(otp, "Berlaku 10 menit · sekali pakai")}${facts([["Waktu", when], ["Perangkat", device]])}${p(secret)}${muted(ignore, 0)}`,
          legal,
          why,
        }),
      }
    }
    case "mengantar_key_otp": {
      const { code: otp, outletName } = vars as TemplateVars["mengantar_key_otp"]
      const why = "Dikirim karena ada yang meminta ganti API key Mengantar."
      const secret = "Jangan bagikan kode ini kepada siapa pun."
      const ignore = "Bukan Anda yang meminta? Abaikan email ini dan segera ganti kata sandi akun Anda."
      return {
        subject: `Kode ganti API key Mengantar: ${otp}`,
        text: `Masukkan kode ini untuk mengganti API key Mengantar ${gerai(outletName, "gerai")}: ${otp}\n\nBerlaku 10 menit · sekali pakai. ${secret} ${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Berlaku 10 menit. ${ignore}`,
          tone: "blue",
          title: "Kode Ganti API Key Mengantar",
          illustration: PERSON.bantuan,
          gerai: { name: outletName },
          body: `${p("Masukkan kode ini untuk mengganti API key Mengantar:")}${code(otp, "Berlaku 10 menit · sekali pakai")}${p(secret)}${muted(ignore, 0)}`,
          legal,
          why,
        }),
      }
    }
    case "email_change_otp": {
      const { code: otp } = vars as TemplateVars["email_change_otp"]
      const why = "Dikirim karena ada yang meminta alamat ini menjadi email akun."
      const secret = "Jangan bagikan kode ini kepada siapa pun."
      const ignore = "Bukan Anda yang meminta? Abaikan email ini."
      return {
        subject: `Kode ganti email GeraiExpress: ${otp}`,
        text: `Masukkan kode ini untuk mengganti email akun Anda: ${otp}\n\nBerlaku 10 menit · sekali pakai. ${secret} ${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Berlaku 10 menit. ${ignore}`,
          tone: "blue",
          title: "Kode Ganti Email",
          illustration: PERSON.bantuan,
          body: `${p("Masukkan kode ini untuk mengganti email akun Anda:")}${code(otp, "Berlaku 10 menit · sekali pakai")}${p(secret)}${muted(ignore, 0)}`,
          legal,
          why,
        }),
      }
    }
    case "password_reset": {
      const { link } = vars as TemplateVars["password_reset"]
      const why = "Dikirim karena ada yang meminta kata sandi baru untuk akun Anda."
      const validity = "Berlaku 30 menit · sekali pakai. Setelah diganti, perangkat lain otomatis keluar."
      const ignore = "Bukan Anda yang meminta? Abaikan email ini. Kata sandi Anda tidak berubah."
      return {
        subject: "Atur ulang kata sandi GeraiExpress",
        text: `Buka tautan ini untuk membuat kata sandi baru:\n${assertLink(link)}\n\n${validity}\n${ignore}${textFooter(legal, why)}`,
        html: layout({
          preheader: validity,
          tone: "blue",
          title: "Atur Ulang Kata Sandi",
          illustration: PERSON.bantuan,
          body: `${p(`Tekan tombol ini untuk membuat ${mark("kata sandi baru")}.`)}${button(link, "Buat Kata Sandi Baru")}${p(validity)}${muted(ignore, 0)}`,
          legal,
          why,
        }),
      }
    }
    case "kasir_invite": {
      const { link, outletName, inviterName } = vars as TemplateVars["kasir_invite"]
      const why = "Dikirim karena pemilik gerai mengundang alamat ini."
      const validity = "Berlaku 7 hari · sekali pakai."
      // Checked against /panduan "Mengundang kasir" and the /undangan page (it lands on Beranda).
      const next = ["Tekan Buat Akun Kasir, lalu isi data Anda.", "Anda langsung masuk ke Beranda.", "Layani pelanggan di Buat Kiriman."]
      return {
        subject: `Undangan menjadi kasir di ${outletName}`,
        text: `${inviterName} mengundang Anda menjadi kasir di ${outletName}.\n\nBuat akun melalui tautan ini:\n${assertLink(link)}\n\n${validity}${stepsText(next)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `${inviterName} mengundang Anda menjadi kasir di ${outletName}.`,
          tone: "blue",
          title: "Undangan Menjadi Kasir",
          gerai: { name: outletName },
          illustration: PERSON.kasir,
          body: `${p(`${esc(inviterName)} mengundang Anda sebagai ${mark("kasir")}.`)}${button(link, "Buat Akun Kasir")}${steps(next)}${muted(validity, 0)}`,
          legal,
          why,
        }),
      }
    }
    case "application_status": {
      const { outletName, decision, reason, link, slug } = vars as TemplateVars["application_status"]
      const why = "Dikirim karena Anda mendaftarkan gerai."
      if (decision === "approved") {
        // Checked against /panduan "Menyiapkan gerai setelah aktif" and "Mengenal layar utama".
        const next = [
          "Cek koneksi di Pengaturan › Mengantar, lalu isi saldo di Mengantar.",
          "Atur label di Pengaturan › Printer & Struk, lalu Cetak Uji Contoh.",
          "Buat kiriman pertama di Buat Kiriman.",
        ]
        return {
          subject: `${gerai(outletName)} sudah aktif`,
          text: `${gerai(outletName)} sudah aktif dan akun Anda sudah bisa dipakai.\n\nMasuk ke Beranda gerai:\n${assertLink(link)}${stepsText(next)}${textFooter(legal, why)}`,
          html: layout({
            preheader: `${gerai(outletName)} sudah aktif dan akun Anda sudah bisa dipakai.`,
            tone: "green",
            title: "Gerai Anda Sudah Aktif",
            gerai: { name: outletName, address: slug ? siteAddress(slug) : null },
            illustration: PERSON.aktif,
            body: `${p(`Akun Anda ${mark("sudah bisa dipakai")}.`)}${button(link, "Masuk ke Beranda")}${steps(next, true)}`,
            legal,
            why,
          }),
        }
      }
      const sorry = `Pengajuan ${gerai(outletName, "gerai")} belum dapat kami setujui.`
      return {
        subject: `Pengajuan ${outletName} belum dapat disetujui`,
        text: `${sorry}${reason ? `\n\nAlasan: ${reason}` : ""}\n\nPerbaiki data yang diminta, lalu ajukan kembali:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: sorry,
          tone: "amber",
          tag: "Perlu diperbaiki",
          title: "Pengajuan Belum Dapat Disetujui",
          illustration: PERSON.bantuan,
          gerai: { name: outletName },
          body: `${reason ? reasonBox(reason) : ""}${p(reason ? "Perbaiki data yang diminta, lalu ajukan kembali." : "Perbaiki data pengajuan Anda, lalu ajukan kembali.")}${button(link, "Perbaiki Pengajuan", { last: true })}`,
          legal,
          why,
        }),
      }
    }
    case "security_alert": {
      const { when, device, link } = vars as TemplateVars["security_alert"]
      const why = "Dikirim untuk menjaga keamanan akun Anda."
      return {
        subject: "Ada yang masuk ke akun GeraiExpress Anda",
        text: `Akun Anda baru saja dipakai masuk pada ${when} dari ${device}.\n\nJika itu Anda, abaikan email ini. Jika bukan, segera ganti kata sandi dan keluarkan perangkat lain:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Akun Anda baru saja dipakai masuk pada ${when} dari ${device}.`,
          tone: "red",
          tag: "Peringatan keamanan",
          title: "Ada yang Masuk ke Akun Anda",
          body: `${p("Akun Anda baru saja dipakai masuk:")}${facts([["Waktu", when], ["Perangkat", device]])}${p("Jika itu Anda, abaikan email ini.", 8)}${p(`Jika bukan, ${mark("segera ganti kata sandi")} dan keluarkan perangkat lain.`)}${button(link, "Amankan Akun", { danger: true, last: true })}`,
          legal,
          why,
        }),
      }
    }
    case "application_submitted": {
      const { outletName, slug, link } = vars as TemplateVars["application_submitted"]
      const domain = siteAddress(slug)
      const why = "Dikirim karena Anda mendaftarkan gerai."
      return {
        subject: `Pengajuan ${gerai(outletName, "gerai")} sedang kami periksa`,
        text: `Pengajuan ${gerai(outletName, "gerai")} (${domain}) sudah kami terima dan sedang diperiksa. Hasilnya kami kirim ke email ini.\n\nPantau status pendaftaran Anda di sini:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `Pengajuan ${gerai(outletName, "gerai")} sudah kami terima dan sedang diperiksa.`,
          tone: "amber",
          title: "Pengajuan Sedang Diperiksa",
          gerai: { name: outletName, address: domain },
          illustration: PERSON.periksa,
          body: `${p(`Data Anda sudah kami terima dan ${mark("sedang ditinjau")}. Hasilnya kami kirim ke email ini.`)}${button(link, "Pantau Status Pendaftaran", { last: true })}`,
          legal,
          why,
        }),
      }
    }
    case "admin_new_application": {
      const { outletName, slug, areaLabel, link, active } = vars as TemplateVars["admin_new_application"]
      const domain = siteAddress(slug)
      const why = "Notifikasi otomatis konsol Super Admin GeraiExpress."
      const title = active ? "Gerai Baru Aktif" : "Pengajuan Gerai Baru"
      const leadText = active
        ? "Gerai baru mendaftar dan langsung aktif. Verifikasi seller diproses Mengantar."
        : "Ada pengajuan gerai baru yang menunggu tinjauan."
      const leadHtml = active
        ? "Gerai ini mendaftar dan langsung aktif. Verifikasi seller diproses Mengantar."
        : "Pengajuan baru menunggu tinjauan Anda."
      const action = active ? "Buka Detail Gerai" : "Tinjau Pengajuan"
      return {
        subject: `${active ? "Gerai baru aktif" : "Pengajuan gerai baru"}: ${outletName}`,
        text: `${leadText}\n- Nama gerai: ${outletName}\n- Alamat: ${domain}\n- Titik jemput: ${areaLabel}\n\n${action} di konsol Super Admin:\n${assertLink(link)}${textFooter(legal, why)}`,
        html: layout({
          preheader: `${leadText} ${outletName}`,
          tone: active ? "green" : "amber",
          title,
          gerai: { name: outletName, address: domain },
          body: `${p(leadHtml)}${facts([["Titik jemput", areaLabel]])}${button(link, action, { last: true })}`,
          legal,
          why,
        }),
      }
    }
  }
  throw new Error(`unknown template ${String(id)}`)
}
