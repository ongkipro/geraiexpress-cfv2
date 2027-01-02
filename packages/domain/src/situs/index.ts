// Situs Gerai content (TASK-876, DEC-387): what a gerai owner sets in Pengaturan › Situs Gerai and the public page
// shows. One contract for the form, the API and the page: keys, limits, parsing and the "open now" rule.
import { cleanText } from "../contacts"
import { areaName, district } from "../geo"

/** Accent presets, never a free colour: white text on `ac`, and `ac` on `tint`, are both at least 4.5:1. */
export const SITUS_COLORS = {
  biru: { label: "Biru", ac: "#0B4FE3", dark: "#083CB3", tint: "#EFF6FF" },
  hijau: { label: "Hijau", ac: "#15703A", dark: "#0F552B", tint: "#EAF7EF" },
  merah: { label: "Merah", ac: "#B91C1C", dark: "#8F1414", tint: "#FEF1F1" },
  oranye: { label: "Oranye", ac: "#A9440A", dark: "#833307", tint: "#FFF3EA" },
  ungu: { label: "Ungu", ac: "#6D28D9", dark: "#5319AE", tint: "#F4EFFE" },
  tosca: { label: "Tosca", ac: "#0F6B72", dark: "#0A5157", tint: "#E9F6F7" },
} as const
export type SitusColor = keyof typeof SITUS_COLORS

/** `pct` percent of `a` over `b`, as `#rrggbb`. */
const blend = (a: string, b: string, pct: number) =>
  `#${[1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) * pct + parseInt(b.slice(i, i + 2), 16) * (100 - pct)) / 100).toString(16).padStart(2, "0")).join("")}`

/**
 * One choice, the whole site (DEC-395): every surface, field, line and shadow is derived from the accent, so no blue is
 * left behind on a green gerai. Text, the open/closed state and the yellow marker keep their own meaning.
 */
export function situsTheme(color: SitusColor) {
  const { ac, dark, tint } = SITUS_COLORS[color] ?? SITUS_COLORS.biru
  return {
    ac,
    dark,
    tint,
    tile: blend(ac, "#FFFFFF", 5),
    tileHover: blend(ac, "#FFFFFF", 11),
    field: blend(ac, "#FFFFFF", 7),
    fieldHover: blend(ac, "#FFFFFF", 10),
    fieldSide: blend(ac, "#FFFFFF", 19),
    fieldSideHover: blend(ac, "#FFFFFF", 50),
    fieldEdge: blend(ac, "#64748B", 25),
  }
}

/** Services an owner may tick. Until they choose, the page shows only what the gerai's own data proves (`situsServices`). */
export const SITUS_SERVICES = {
  packing: "Bantu packing",
  jemput: "Jemput paket ke rumah",
  cod: "Kirim COD",
  kargo: "Kargo barang besar",
  cetak_resi: "Cetak resi",
  titip_resi: "Terima paket yang sudah ada resinya",
  qris: "Bayar pakai QRIS",
  parkir: "Parkir mudah",
} as const
export type SitusService = keyof typeof SITUS_SERVICES

export const SITUS_ZONES = { WIB: "Asia/Jakarta", WITA: "Asia/Makassar", WIT: "Asia/Jayapura" } as const
export type SitusZone = keyof typeof SITUS_ZONES

export const SITUS_LIMITS = { tagline: 60, about: 400, notice: 120, landmark: 80, photos: 3, faq: 6, question: 80, answer: 240, closedDates: 10 } as const

/** Monday first. `null` = closed that day. Times are `HH:MM` in the gerai's own zone; `24:00` = until midnight. */
export type SitusDay = { open: string; close: string } | null
export type SitusFaq = { q: string; a: string }
export interface Situs {
  color: SitusColor
  tagline: string | null
  /** `Tentang gerai` in the owner's words. Null = `situsAbout` writes it from the gerai's own data. */
  about: string | null
  /** Shown until the end of `until` (gerai's zone); without a date until the owner clears it. */
  notice: { text: string; until: string | null } | null
  zone: SitusZone
  /** Null = not set: the page falls back to the free text of Profil Gerai and shows no open/closed state. */
  hours: SitusDay[] | null
  /** Days off, `YYYY-MM-DD`. */
  closedDates: string[]
  /** Parcels brought before this time leave the same day. */
  cutoff: string | null
  landmark: string | null
  /** Null = never chosen: `situsServices` answers. `[]` = the owner wants none. */
  services: SitusService[] | null
  /** `media_objects` ids, purpose `photo`; the first is the main picture. */
  photos: string[]
  /** Null = never chosen: `situsFaq` answers. `[]` = the owner wants none. */
  faq: SitusFaq[] | null
  instagram: string | null
  tiktok: string | null
  /** Google Maps link of the gerai, where people read and write reviews. */
  mapsLink: string | null
  /** Show the prices of the active packing items. */
  showPacking: boolean
  showCouriers: boolean
  /** `Kirim dari Rumah` accepts new bookings. Off until the owner switches it on: strangers can fill it in (DEC-389). */
  booking: boolean
  /** Shown on the map of `geraimitra.com`: on until the owner switches it off (DEC-416). */
  listed: boolean
  /** The owner moved that switch, here or at registration. Without it a stored `listed` is only the old default. */
  listedByOwner: boolean
}

export const DEFAULT_SITUS: Situs = {
  color: "biru", tagline: null, about: null, notice: null, zone: "WIB", hours: null, closedDates: [], cutoff: null, landmark: null, services: null, photos: [], faq: null,
  instagram: null, tiktok: null, mapsLink: null, showPacking: false, showCouriers: true, booking: false, listed: true, listedByOwner: false,
}

/** What the gerai's own data says it can do, read when the page is made: active couriers, active packing items, its QRIS picture. */
export type SitusFacts = { packing: boolean; cod: boolean; kargo: boolean; qris: boolean }

export const situsServices = (s: Pick<Situs, "services">, f: SitusFacts): SitusService[] =>
  s.services ?? (["packing", "cod", "kargo", "qris"] as const).filter((k) => f[k])

/** Common questions with answers that hold for every gerai because the application works that way. */
export function situsFaq(s: Pick<Situs, "faq">, f: SitusFacts): SitusFaq[] {
  if (s.faq) return s.faq
  return [
    { q: "Berapa ongkirnya?", a: "Isi kecamatan tujuan dan berat paket di Cek Ongkir. Harga akhir mengikuti hasil timbang di gerai." },
    ...(f.cod ? [{ q: "Bisa COD?", a: "Bisa, untuk ekspedisi dan tujuan yang mendukung. Kasir membantu memilihkan." }] : []),
    ...(f.kargo ? [{ q: "Bisa kirim barang besar?", a: "Bisa lewat layanan Kargo, mulai 5 kg dan tanpa COD." }] : []),
    { q: "Bagaimana cara melacak paket?", a: "Buka Cek Resi, lalu isi nomor resi atau nomor INV yang ada di struk." },
  ]
}

/** The line under the name until the owner writes one. */
export const situsTagline = (s: Pick<Situs, "tagline">): string => s.tagline ?? "Bandingkan ongkir banyak ekspedisi di satu tempat."

/** `Tentang gerai` until the owner writes it: only what the application knows to be true of this gerai. */
export function situsAbout(s: Pick<Situs, "about">, g: { name: string; place: string | null; couriers: string[]; kargo: boolean }): string {
  if (s.about) return s.about
  return [
    `${g.name} melayani kirim paket${g.place ? ` di ${g.place}` : ""}.`,
    g.couriers.length > 1 ? `Ada ${g.couriers.length} ekspedisi di satu loket: ${g.couriers.slice(0, -1).join(", ")} dan ${g.couriers.at(-1)}.` : "",
    `Kasir membantu menimbang, menghitung ongkir, dan mencetak resi${g.kargo ? ", termasuk untuk barang besar lewat Kargo" : ""}.`,
  ].filter(Boolean).join(" ")
}

export type SitusSeoFacts = { name: string; area: string | null; street: string | null; couriers: string[]; cod: boolean; kargo: boolean }

/**
 * Title and description for search results, always built from the gerai's own data (DEC-389): on the front page its name
 * first, on the price page no name (owner), then the kecamatan and kota of its address and what it offers now. There is no field for it, so it follows every change of address or courier.
 * The longest wording that is not cut off in the results wins: 70 characters for a title, 155 for a description.
 */
export function situsSeo(page: "beranda" | "ongkir", g: SitusSeoFacts): { title: string; description: string } {
  const at = district(areaName(g.area))
  const link = page === "beranda" ? "di" : "dari"
  const lead = page === "beranda" ? `${g.name} - Jasa Kirim Paket` : "Cek Ongkir Pengiriman"
  const title = [at, at?.split(",")[0]].flatMap((p) => (p ? [`${lead} ${link} ${p}`] : [])).concat(lead).find((x) => x.length <= 70) ?? g.name
  // Two gerai in one kecamatan would share the price page's title word for word; the name sets them apart where it fits.
  const named = page === "ongkir" && `${title} - ${g.name}`.length <= 70 ? `${title} - ${g.name}` : title
  const shown = g.couriers.slice(0, 3), more = g.couriers.length - shown.length
  const list = shown.length ? (more ? `${shown.join(", ")} dan ${more} ekspedisi lain` : shown.join(", ")) : ""
  const first = (where: string | null | undefined, what: string) => (page === "beranda"
    ? `${g.name} melayani kirim paket${where ? ` di ${where}` : ""}${what ? ` lewat ${what}` : ""}.`
    : `Cek ongkir pengiriman${where ? ` dari ${where}` : ""} di ${g.name}${what ? `: ${what}` : ""}.`)
  const kec = at?.split(",")[0]
  const start = [first(at, list), first(kec, list), first(at, ""), first(kec, "")].find((x) => x.length <= 155) ?? first(null, "")
  const extra = page === "beranda"
    ? [g.cod && g.kargo ? "Bisa COD dan Kargo." : g.cod ? "Bisa COD." : g.kargo ? "Bisa Kargo." : "", g.street ? `Alamat: ${g.street}.` : ""]
    : ["Isi kecamatan tujuan dan berat paket.", "Bandingkan harganya."]
  const description = extra.filter(Boolean).reduce((s, x) => (s.length + 1 + x.length <= 155 ? `${s} ${x}` : s), start)
  return { title: named, description }
}

/** `Cara kirim` on the front page: the counter, never the online form, which has its own page (DEC-389). */
export const SITUS_STEPS = [
  { t: "Bawa paket ke gerai", d: "Siapkan alamat dan nomor HP penerima." },
  { t: "Pilih ekspedisi", d: "Kasir membandingkan ongkirnya." },
  { t: "Timbang dan bayar", d: "Resi langsung jadi." },
] as const

/** The brief that opens `Kirim dari Rumah`, before the form. */
export const BOOKING_BRIEF = {
  title: "Kirim dari Rumah",
  line: "Isi alamat dari rumah, di gerai tinggal timbang dan bayar.",
  steps: [
    { t: "Isi data paket", d: "Pengirim, penerima, dan isi paket." },
    { t: "Simpan kode QR", d: "Berlaku 48 jam." },
    { t: "Bawa ke gerai", d: "Tunjukkan kode, timbang, lalu bayar." },
  ],
  prepare: ["Nama dan nomor HP penerima", "Alamat lengkap dan kecamatannya", "Perkiraan berat paket"],
  notes: ["Gratis, bayar ongkir di kasir.", "Tidak wajib. Anda bisa langsung datang.", "Ini bukan pesan jemput. Paket tetap Anda bawa ke gerai."],
  start: "Mulai Isi Data",
} as const

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const realDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
const empty = (x: unknown) => x === undefined || x === null || (typeof x === "string" && !x.trim())
const has = <T extends object>(o: T, k: unknown): k is keyof T => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k)

/** A Google Maps link and nothing else: the page prints it as a link of the gerai. */
export function mapsLink(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 400) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null
  const ok = ["maps.app.goo.gl", "g.page", "maps.google.com"].includes(u.hostname) || (["www.google.com", "google.com", "www.google.co.id", "google.co.id"].includes(u.hostname) && u.pathname.startsWith("/maps"))
  return ok ? u.toString() : null
}

/** `@nama`, `nama` or the profile link → `nama`. */
export function socialHandle(raw: unknown, host: "instagram.com" | "tiktok.com"): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim().replace(/^https?:\/\/(?:www\.)?/i, "")
  const h = (s.toLowerCase().startsWith(`${host}/`) ? s.slice(host.length + 1).split(/[/?#]/)[0]! : s).replace(/^@/, "")
  return /^[A-Za-z0-9._]{2,30}$/.test(h) ? h : null
}

export function parseSitus(b: Record<string, unknown>): { ok: true; value: Situs } | { ok: false; errors: Record<string, string> } {
  const e: Record<string, string> = {}
  const v: Situs = structuredClone(DEFAULT_SITUS)
  const text = (key: string, raw: unknown, max: number, message: string): string | null => {
    if (empty(raw)) return null
    const t = cleanText(raw, max)
    if (!t) e[key] = message
    return t
  }
  if (has(SITUS_COLORS, b.color)) v.color = b.color
  else if (!empty(b.color)) e.color = "Pilih warna dari daftar."
  if (has(SITUS_ZONES, b.zone)) v.zone = b.zone
  else if (!empty(b.zone)) e.zone = "Pilih WIB, WITA, atau WIT."
  v.tagline = text("tagline", b.tagline, SITUS_LIMITS.tagline, `Maksimal ${SITUS_LIMITS.tagline} huruf, tanpa tautan.`)
  v.about = text("about", b.about, SITUS_LIMITS.about, `Maksimal ${SITUS_LIMITS.about} huruf, tanpa tautan.`)
  v.landmark = text("landmark", b.landmark, SITUS_LIMITS.landmark, `Maksimal ${SITUS_LIMITS.landmark} huruf, tanpa tautan.`)
  const n = (b.notice ?? {}) as Record<string, unknown>
  const notice = text("notice.text", n.text, SITUS_LIMITS.notice, `Maksimal ${SITUS_LIMITS.notice} huruf, tanpa tautan.`)
  if (!empty(n.until) && !realDate(n.until)) e["notice.until"] = "Tanggal tidak valid."
  v.notice = notice ? { text: notice, until: realDate(n.until) ? n.until : null } : null
  if (b.hours != null) {
    if (!Array.isArray(b.hours) || b.hours.length !== 7) e.hours = "Isi jam buka untuk tujuh hari."
    else {
      v.hours = b.hours.map((d: { open?: unknown; close?: unknown } | null, i) => {
        if (d === null) return null
        const open = d?.open, close = d?.close
        if (typeof open !== "string" || !TIME.test(open) || typeof close !== "string" || !(TIME.test(close) || close === "24:00")) e[`hours.${i}`] = "Isi jam buka dan jam tutup."
        else if (close <= open) e[`hours.${i}`] = "Jam tutup harus setelah jam buka."
        return { open: String(open), close: String(close) }
      })
    }
  }
  if (!empty(b.cutoff)) {
    if (typeof b.cutoff === "string" && TIME.test(b.cutoff)) v.cutoff = b.cutoff
    else e.cutoff = "Isi jam, contoh 16:00."
  }
  const list = (key: string, raw: unknown, max: number, message: string): unknown[] => {
    if (raw == null) return []
    if (Array.isArray(raw) && raw.length <= max) return raw
    e[key] = message
    return []
  }
  const off = list("closedDates", b.closedDates, SITUS_LIMITS.closedDates, `Maksimal ${SITUS_LIMITS.closedDates} tanggal libur.`)
  if (!off.every(realDate)) e.closedDates = "Tanggal libur tidak valid."
  else v.closedDates = [...new Set(off)].sort()
  const services = list("services", b.services, Object.keys(SITUS_SERVICES).length, "Pilih layanan dari daftar.")
  if (!services.every((s) => has(SITUS_SERVICES, s))) e.services = "Pilih layanan dari daftar."
  else if (b.services != null) v.services = (Object.keys(SITUS_SERVICES) as SitusService[]).filter((k) => services.includes(k))
  const photos = list("photos", b.photos, SITUS_LIMITS.photos, `Maksimal ${SITUS_LIMITS.photos} foto.`)
  if (!photos.every((p) => typeof p === "string" && /^[0-9a-f-]{36}$/.test(p))) e.photos = "Foto tidak ditemukan. Unggah ulang."
  else v.photos = [...new Set(photos as string[])]
  if (b.faq != null) v.faq = list("faq", b.faq, SITUS_LIMITS.faq, `Maksimal ${SITUS_LIMITS.faq} pertanyaan.`).map((raw, i) => {
    const x = (raw ?? {}) as { q?: unknown; a?: unknown }
    const q = cleanText(x.q, SITUS_LIMITS.question), a = cleanText(x.a, SITUS_LIMITS.answer)
    if (!q) e[`faq.${i}.q`] = `Isi pertanyaan, maksimal ${SITUS_LIMITS.question} huruf tanpa tautan.`
    if (!a) e[`faq.${i}.a`] = `Isi jawaban, maksimal ${SITUS_LIMITS.answer} huruf tanpa tautan.`
    return { q: q ?? "", a: a ?? "" }
  })
  for (const [k, host] of [["instagram", "instagram.com"], ["tiktok", "tiktok.com"]] as const) {
    if (empty(b[k])) continue
    v[k] = socialHandle(b[k], host)
    if (!v[k]) e[k] = "Isi nama akun saja, contoh geraianda."
  }
  if (!empty(b.mapsLink)) {
    v.mapsLink = mapsLink(b.mapsLink)
    if (!v.mapsLink) e.mapsLink = "Tempel tautan dari Google Maps."
  }
  v.showPacking = b.showPacking === true
  v.showCouriers = b.showCouriers !== false
  v.booking = b.booking === true
  v.listedByOwner = b.listedByOwner === true
  v.listed = !v.listedByOwner || b.listed === true
  return Object.keys(e).length ? { ok: false, errors: e } : { ok: true, value: v }
}

/** The stored text; anything unreadable is the default, never a broken public page. */
export function readSitus(json: string | null | undefined): Situs {
  try {
    const r = parseSitus(JSON.parse(json ?? "{}") as Record<string, unknown>)
    return r.ok ? r.value : structuredClone(DEFAULT_SITUS)
  } catch {
    return structuredClone(DEFAULT_SITUS)
  }
}

export const SITUS_DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"] as const

/** Date, weekday (Monday = 0) and `HH:MM` in the gerai's zone. */
export function localNow(zone: SitusZone, now: number): { date: string; day: number; time: string } {
  const shifted = new Date(now + { WIB: 7, WITA: 8, WIT: 9 }[zone] * 3600_000).toISOString()
  return { date: shifted.slice(0, 10), day: (new Date(`${shifted.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7, time: shifted.slice(11, 16) }
}

export type OpenState = { open: true; until: string } | { open: false; next: { inDays: number; day: number; at: string } | null }

/** Open now, or when it opens next (within 14 days, days off skipped). Null while no hours are set. */
export function openState(s: Pick<Situs, "hours" | "closedDates" | "zone">, now: number): OpenState | null {
  if (!s.hours) return null
  const t = localNow(s.zone, now)
  for (let i = 0; i < 14; i++) {
    const day = (t.day + i) % 7
    const h = s.hours[day]
    if (!h || s.closedDates.includes(new Date(Date.parse(t.date) + i * 86_400_000).toISOString().slice(0, 10))) continue
    if (i > 0 || t.time < h.open) return { open: false, next: { inDays: i, day, at: h.open } }
    if (t.time < h.close) return { open: true, until: h.close }
  }
  return { open: false, next: null }
}

/** The same-day promise, only while today's hours can keep it: not on a day off, nor when it opens later or closes earlier. */
export function cutoffToday(s: Pick<Situs, "cutoff" | "hours" | "closedDates" | "zone">, now: number): string | null {
  const t = localNow(s.zone, now), h = s.hours?.[t.day]
  if (!s.cutoff || s.closedDates.includes(t.date)) return null
  return !s.hours || (h && h.open < s.cutoff && h.close >= s.cutoff) ? s.cutoff : null
}

/** The notice while it is still valid. */
export const activeNotice = (s: Pick<Situs, "notice" | "zone">, now: number): string | null => (s.notice && (!s.notice.until || localNow(s.zone, now).date <= s.notice.until) ? s.notice.text : null)

/**
 * Canonical courier logo display metrics measured from the real ink bounds of `public/couriers/*.svg`
 * (target ink area ~440–480 px², height cap <= 30 px, optical vertical shift `dy = -massY * h`).
 * One shared table for the worker mini-site (`/` strip, `/ongkir`, `/lacak`) and the admin preview.
 */
export const COURIER_LOGO_SPEC = {
  JNE: { key: "jne", name: "JNE", w: 45, h: 19, dy: 1.5 },
  JT: { key: "jt", name: "J&T Express", w: 74, h: 16, dy: -1 },
  SiCepat: { key: "sicepat", name: "SiCepat", w: 67, h: 19, dy: 0 },
  Sap: { key: "sap", name: "SAP Express", w: 43, h: 30, dy: -0.5 },
  lion: { key: "lion", name: "Lion Parcel", w: 85, h: 16, dy: -0.5 },
  anteraja: { key: "anteraja", name: "Anteraja", w: 73, h: 22, dy: -0.5 },
  iDexpress: { key: "idexpress", name: "iDexpress", w: 31, h: 26, dy: 0 },
  pos: { key: "pos", name: "Pos Indonesia", w: 35, h: 24, dy: 0.5 },
  spx: { key: "spx", name: "SPX Express", w: 49, h: 20, dy: 0 },
} as const
export type CourierLogoCode = keyof typeof COURIER_LOGO_SPEC
export type CourierLogoKey = (typeof COURIER_LOGO_SPEC)[CourierLogoCode]["key"]
export type CourierLogoSpec = (typeof COURIER_LOGO_SPEC)[CourierLogoCode]

export const COURIER_LOGO_BY_KEY = Object.fromEntries(
  Object.values(COURIER_LOGO_SPEC).map((c) => [c.key, c]),
) as Record<CourierLogoKey, CourierLogoSpec>

const COURIER_LOGO_KEYS = Object.keys(COURIER_LOGO_BY_KEY) as CourierLogoKey[]

/** Resolve logo metrics from a catalog code (`JT`, `SapCargo`), display name (`J&T Express`), or file key (`jt`). */
export function courierLogoSpec(value: string | null | undefined): CourierLogoSpec | null {
  if (!value) return null
  if (Object.prototype.hasOwnProperty.call(COURIER_LOGO_SPEC, value)) return COURIER_LOGO_SPEC[value as CourierLogoCode]
  const s = value.toLowerCase().replace(/[^a-z0-9]/g, "")
  const k = COURIER_LOGO_KEYS.find((x) => s.startsWith(x))
  return k ? COURIER_LOGO_BY_KEY[k] : null
}

/**
 * Booking limits of `Kirim dari Rumah` (codes still open: not brought to the counter, not older than 48 hours).
 * A number the gerai has shipped for before may hold more. An unknown number that let three codes lapse, with less than
 * 30 days between them, holds one. The network limit keeps one visitor from using up the share of the whole gerai.
 */
export const BOOKING_LIMITS = { newNumber: 3, knownNumber: 20, afterMissed: 1, missedCount: 3, missedDays: 30, newNumbersPerGerai: 40, newNumbersPerNetwork: 10, blockedDays: 90 } as const
