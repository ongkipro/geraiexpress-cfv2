import { type CSSProperties, useEffect, useState } from "react"
import { activeNotice, BOOKING_BRIEF, cutoffToday, localNow, mapsLink, openState, situsAbout, SITUS_DAYS, SITUS_SERVICES, situsFaq, situsServices, situsTheme, SITUS_STEPS, situsTagline, socialHandle, type Situs, type SitusFacts } from "@gx/domain/situs"
import { AlertTriangleIcon, ArrowLeftRightIcon, CalculatorIcon, CheckIcon, ClockIcon, CopyIcon, EqualIcon, FlagIcon, InfoIcon, MapPinIcon, PackageIcon, ScaleIcon, SearchIcon, StarIcon } from "lucide-react"
import { cn } from "cn"
import { CourierLogo } from "../../../components/admin/courier-logo"

const WaIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={cn("fill-current", className)}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
  </svg>
)

const clampText = (s: string, max: number) => {
  const chars = Array.from(s.trim())
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : chars.join("")
}

function ShopfrontIllustration({ name, area, ac, tint, isOpen }: { name: string; area: string | null; ac: string; tint: string; isOpen: boolean | null }) {
  const label = clampText(name || "Nama Gerai", 34)
  const sub = area ? clampText(area, 38) : ""
  const fs = Math.min(16, Math.max(12, Math.floor(300 / Math.max(Array.from(label).length, 12))))
  return (
    <svg viewBox="0 0 480 240" aria-hidden className="block h-auto w-full rounded-xl">
      <rect width="480" height="240" rx="16" fill={tint} />
      <path d="M0 212h480v28H0z" fill="#e6edf8" />
      <ellipse cx="240" cy="214" rx="194" ry="6" fill="#0f172a" fillOpacity=".07" />
      <rect x="76" y="88" width="328" height="126" rx="4" fill="#fff" stroke="#cbd5e1" strokeWidth="1.2" />
      <rect x="98" y="128" width="284" height="64" rx="4" fill="#f8fafc" stroke="#e2e8f0" />
      <path d="M108 134h46l-18 52h-28z" fill="#fff" fillOpacity=".65" />
      <rect x="114" y="156" width="44" height="24" rx="3" fill="#e9c898" />
      <rect x="133" y="156" width="6" height="10" fill="#f6e3c2" />
      <rect x="164" y="144" width="32" height="36" rx="3" fill="#dfba84" />
      <rect x="177" y="144" width="6" height="12" fill="#f6e3c2" />
      <rect x="276" y="166" width="56" height="14" rx="3" fill="#cbd5e1" />
      <rect x="288" y="156" width="32" height="10" rx="2" fill="#0F172A" />
      <rect x="294" y="159" width="20" height="4" rx="1" fill={tint} />
      <rect x="88" y="180" width="304" height="10" rx="2" fill="#fff" stroke="#cbd5e1" />
      <rect x="96" y="190" width="288" height="24" fill={ac} fillOpacity=".1" />
      <rect x="82" y="44" width="316" height="52" rx="10" fill="#0f172a" />
      <rect x="88" y="50" width="304" height="40" rx="6" fill="none" stroke="#fff" strokeOpacity=".18" />
      <text x="240" y={sub ? 69 : 75} textAnchor="middle" fontSize={fs} fontWeight="600" fill="#fff">{label}</text>
      {sub ? <text x="240" y="83" textAnchor="middle" fontSize="10.5" fill="#cbd5e1">{sub}</text> : null}
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={`M${(68 + i * 38.2).toFixed(1)} 96h38.2v21a19.1 13 0 0 1-38.2 0z`} fill={i % 2 ? "#fff" : ac} stroke={ac} strokeOpacity=".16" strokeWidth=".6" />
      ))}
      {isOpen === null ? null : isOpen ? (
        <g><rect x="332" y="135" width="46" height="18" rx="9" fill="#EAF7EF" /><text x="355" y="147.5" textAnchor="middle" fontSize="10" fontWeight="600" fill="#15703A">BUKA</text></g>
      ) : (
        <g><rect x="328" y="135" width="52" height="18" rx="9" fill="#FFF4E0" /><text x="354" y="147.5" textAnchor="middle" fontSize="10" fontWeight="600" fill="#8A4B00">TUTUP</text></g>
      )}
    </svg>
  )
}

const HOW_ICONS = [PackageIcon, ArrowLeftRightIcon, ScaleIcon] as const

export interface PreviewCourier {
  courierCode: string
  name: string
}

export interface PreviewProps {
  situs: Situs
  outletName: string
  logoUrl: string | null
  areaLabel: string | null
  street: string | null
  openingHours: string | null
  whatsapp: string | null
  photos: Array<{ id: string; url: string }>
  packing: Array<{ name: string; priceIdr: number }>
  couriers: PreviewCourier[]
  facts: SitusFacts
}

const fmtTime = (hhmm: string) => hhmm.replace(":", ".")
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`
const districtOf = (area: string | null) => {
  const parts = (area ?? "").split(",").map((x) => x.trim()).filter(Boolean)
  return (parts.length >= 3 ? parts.slice(1, 3) : parts.slice(-2)).join(", ") || null
}
const splitAreaOf = (area: string | null) => {
  const parts = (area ?? "").split(",").map((x) => x.trim()).filter(Boolean)
  if (parts.length >= 4) return { sub: parts.slice(0, 2).join(", "), city: parts.slice(2).join(", ") }
  if (parts.length === 3) return { sub: parts.slice(0, 2).join(", "), city: parts[2]! }
  if (parts.length === 2) return { sub: parts[0]!, city: parts[1]! }
  return { sub: null, city: parts[0] ?? null }
}

/**
 * Live phone-frame preview of the public gerai site driven directly by unsaved form state (DEC-389).
 * Stays within admin-contract.json (min 12 px text, flat solid fills, crisp shadow-xs).
 */
export function SitusPreview({ situs, outletName, logoUrl, areaLabel, street, openingHours, whatsapp, photos, packing, couriers, facts }: PreviewProps) {
  const services = situsServices(situs, facts)
  const faq = situsFaq(situs, facts)
  const [tab, setTab] = useState<"beranda" | "ongkir" | "kirim" | "lacak">("beranda")
  const [panel, setPanel] = useState<"datang" | "ongkir" | "resi">("datang")
  const [sampleDest, setSampleDest] = useState<"Surabaya" | "Jakarta" | "Bandung">("Surabaya")
  const [sampleKg, setSampleKg] = useState(2)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const palette = situsTheme(situs.color)
  const local = localNow(situs.zone, now)
  const st = openState(situs, now)
  const todayHours = situs.hours && !situs.closedDates.includes(local.date) ? situs.hours[local.day] : null
  const cutoff = cutoffToday(situs, now)
  const upcomingOff = situs.closedDates.filter((d) => d >= local.date).length
  const notice = activeNotice(situs, now)
  const kec = districtOf(areaLabel)
  const areaParts = splitAreaOf(areaLabel)
  const where = [street, areaLabel].filter(Boolean).join(", ")
  const shortAddr = [street, kec].filter(Boolean).join(", ")
  const todayText = situs.hours
    ? situs.closedDates.includes(local.date) || !todayHours
      ? "Hari ini: Tutup"
      : todayHours.open === "00:00" && todayHours.close === "24:00"
        ? "Hari ini: Buka 24 jam"
        : `Hari ini: ${fmtTime(todayHours.open)}–${fmtTime(todayHours.close)} ${situs.zone}`
    : openingHours
      ? `Buka ${openingHours}`
      : null
  const shownPhotos = situs.photos.map((id) => photos.find((p) => p.id === id)?.url).filter((u): u is string => Boolean(u))
  const reviewHref = mapsLink(situs.mapsLink)
  const ig = socialHandle(situs.instagram, "instagram.com")
  const tt = socialHandle(situs.tiktok, "tiktok.com")
  const initial = outletName.trim().slice(0, 2).toUpperCase() || "GE"
  const activeTab = tab === "kirim" && !situs.booking ? "beranda" : tab
  const openText = st
    ? st.open
      ? st.until === "24:00" ? "Buka sampai tengah malam" : `Buka sampai ${fmtTime(st.until)}`
      : st.next
        ? `Tutup, buka ${st.next.inDays === 0 ? "hari ini" : st.next.inDays === 1 ? "besok" : SITUS_DAYS[st.next.day]!} ${fmtTime(st.next.at)}`
        : "Sedang tutup"
    : null
  const navTabs: Array<{ id: "beranda" | "ongkir" | "lacak" | "kirim"; label: string }> = [
    { id: "beranda", label: "Beranda" },
    { id: "ongkir", label: "Ongkir" },
    { id: "lacak", label: "Cek Resi" },
    ...(situs.booking ? [{ id: "kirim" as const, label: "Kirim" }] : []),
  ]
  const h1 = kec ? `Kirim paket di ${kec}` : `Kirim paket dari ${outletName || "Nama Gerai"}`
  const aboutText = situsAbout(situs, { name: outletName || "Nama Gerai", place: kec, couriers: couriers.map((x) => x.name), kargo: facts.kargo })
  const destMult = sampleDest === "Jakarta" ? 11_000 : sampleDest === "Bandung" ? 10_000 : 9_000
  const sampleCouriers = couriers.length > 0 ? couriers.slice(0, 3).map((c) => c.name) : ["Ekspedisi A", "Ekspedisi B", "Ekspedisi C"]
  const sampleRates = sampleCouriers.map((name, idx) => ({ name, price: sampleKg * destMult + idx * 2_000 * Math.max(1, Math.round(sampleKg / 3)) }))
  const heroFade = { backgroundColor: palette.tint }

  return (
    <div className="flex flex-col gap-2" data-situs-preview>
      <span className="text-xs font-medium text-muted-foreground">Contoh tampilan HP</span>
      <div role="group" aria-label="Halaman contoh situs" className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-lg bg-slate-200/70 p-0.5">
        {navTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={activeTab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "min-h-11 rounded-md px-1.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8",
              activeTab === t.id ? "bg-white text-slate-950 shadow-xs" : "text-slate-600 hover:text-slate-950",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs" style={{ "--pv-tile": palette.tile, "--pv-tile-h": palette.tileHover, "--pv-field": palette.field } as CSSProperties}>
        {/* Mini header */}
        <div style={heroFade} className="p-2 pb-0">
        <div className="flex items-center gap-2.5 rounded-xl bg-white px-2 py-2 shadow-sm">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="size-8 shrink-0 rounded-lg bg-(--pv-tile) object-cover" />
          ) : (
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold text-white" style={{ backgroundImage: `linear-gradient(135deg, ${palette.ac}, ${palette.dark})` }}>
              {initial}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-950">{outletName || "Nama Gerai"}</p>
            {kec ? <p className="truncate text-xs text-muted-foreground">{kec}</p> : null}
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold" style={{ backgroundColor: palette.tint, color: palette.ac }}><EqualIcon aria-hidden className="size-3.5" />Menu</span>
        </div>
        </div>

        {/* Notice ribbon */}
        {notice ? (
          <div className="mx-2 mt-2 flex items-start gap-2 rounded-xl border border-warn/20 bg-warn-bg px-3 py-2 text-xs text-slate-900">
            <AlertTriangleIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />
            <p className="min-w-0 flex-1 break-words">{notice}</p>
          </div>
        ) : null}

        {/* Active page content */}
        <div className="max-h-[34rem] overflow-y-auto overscroll-contain bg-white">
          {activeTab === "beranda" ? (
            <div>
              {/* 1. Light tinted hero fading to white + 3-way switch + panel + photo/illustration */}
              <div className="flex flex-col gap-2.5 px-3.5 py-3.5" style={heroFade}>
                <div className="flex flex-col gap-1">
                  <p className="text-lg leading-tight font-bold text-slate-950">{h1}</p>
                  <p className="text-xs text-slate-600">{situsTagline(situs)}</p>
                </div>

                {/* 3-way switch: soft neutral track, active tab WHITE with accent text */}
                <div role="group" aria-label="Pilihan layanan loket contoh" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900/6 p-1">
                  {([
                    ["datang", "Datang ke Gerai", MapPinIcon],
                    ["ongkir", "Cek Ongkir", CalculatorIcon],
                    ["resi", "Cek Resi", SearchIcon],
                  ] as const).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={panel === id}
                      onClick={() => setPanel(id)}
                      className={cn(
                        "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-center text-xs leading-tight transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8",
                        panel === id ? "bg-white font-semibold" : "font-medium text-slate-600 hover:text-slate-950",
                      )}
                      style={panel === id ? { color: palette.ac } : undefined}
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {panel === "datang" ? (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xs">
                    {openText ? (
                      <span className={cn("mb-0.5 inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", st?.open ? "bg-safe-bg text-safe" : "bg-warn-bg text-warn")}>
                        <span aria-hidden className="size-1.5 rounded-full bg-current" />
                        {openText}
                      </span>
                    ) : null}
                    {street || areaParts.sub || areaParts.city ? (
                      <div className="flex items-start gap-1.5">
                        <MapPinIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />
                        <div className="min-w-0">
                          {street ? <p className="text-sm font-semibold text-slate-950 break-words">{street}</p> : null}
                          {areaParts.sub ? <p className="text-slate-600 break-words">{areaParts.sub}</p> : null}
                          {areaParts.city ? <p className="text-slate-600 break-words">{areaParts.city}</p> : null}
                        </div>
                      </div>
                    ) : null}
                    {situs.landmark ? (
                      <p className="flex items-start gap-1.5 text-slate-900">
                        <FlagIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />
                        <span>Patokan: <mark className="rounded bg-[#FFE66B] px-1 font-medium text-slate-950">{situs.landmark}</mark></span>
                      </p>
                    ) : null}
                    {todayText ? (
                      <p className="flex items-center gap-1.5 font-medium text-slate-900">
                        <ClockIcon aria-hidden className="size-3.5 shrink-0" style={{ color: palette.ac }} />
                        <span>{todayText}</span>
                      </p>
                    ) : null}
                    {(street || areaParts.sub || areaParts.city || whatsapp) ? (
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        {where ? (
                          <span className="col-span-2 inline-flex w-full items-center justify-center gap-1 rounded-full px-2.5 py-1.5 font-semibold text-white" style={{ backgroundColor: palette.ac }}>
                            <MapPinIcon aria-hidden className="size-3" />Petunjuk Arah
                          </span>
                        ) : null}
                        {where ? (
                          <span className={cn("inline-flex items-center justify-center gap-1 rounded-full px-2 py-1 font-medium text-slate-600", !whatsapp && "col-span-2")}>
                            <CopyIcon aria-hidden className="size-3" />Salin Alamat
                          </span>
                        ) : null}
                        {whatsapp ? (
                          <span className={cn("inline-flex items-center justify-center gap-1 rounded-full px-2 py-1 font-medium text-slate-600", !where && "col-span-2")}>
                            <WaIcon className="size-3" />WhatsApp
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : panel === "ongkir" ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xs">
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tujuan contoh">
                      {(["Surabaya", "Jakarta", "Bandung"] as const).map((city) => (
                        <button
                          key={city}
                          type="button"
                          aria-pressed={sampleDest === city}
                          onClick={() => setSampleDest(city)}
                          className={cn(
                            "min-h-11 rounded-full px-3 text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8 md:px-2.5 transition-colors",
                            sampleDest === city ? "font-semibold" : "bg-(--pv-tile) font-medium text-slate-700 hover:bg-(--pv-tile-h)",
                          )}
                          style={sampleDest === city ? { backgroundColor: palette.tint, color: palette.ac } : undefined}
                        >
                          {city}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900">Berat paket</span>
                        <span className="font-medium text-slate-900 tabular-nums">{sampleKg} kg</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilih berat cepat">
                        {[1, 2, 3, 5].map((kg) => (
                          <button
                            key={kg}
                            type="button"
                            aria-pressed={sampleKg === kg}
                            onClick={() => setSampleKg(kg)}
                            className={cn(
                              "min-h-11 rounded-full px-3 text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8 md:px-2.5 tabular-nums transition-colors",
                              sampleKg === kg ? "font-semibold" : "bg-(--pv-tile) font-medium text-slate-700 hover:bg-(--pv-tile-h)",
                            )}
                            style={sampleKg === kg ? { backgroundColor: palette.tint, color: palette.ac } : undefined}
                          >
                            {kg} kg
                          </button>
                        ))}
                      </div>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {sampleRates.map((r, i) => (
                        <li key={r.name} className="flex items-center justify-between gap-2 py-1.5">
                          <span className="truncate font-medium text-slate-900">{r.name}</span>
                          {i === 0 ? (
                            <mark className="shrink-0 rounded bg-[#FFE66B] px-1.5 py-0.5 font-medium text-slate-950 tabular-nums">{rp(r.price)}</mark>
                          ) : (
                            <span className="shrink-0 font-medium text-slate-900 tabular-nums">{rp(r.price)}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-muted-foreground">Harga contoh</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xs">
                    <div className="rounded-lg bg-(--pv-field) px-2.5 py-2 font-mono text-slate-900">INV CONTOH1</div>
                    <ol className="flex flex-col gap-1.5 border-l-2 pl-2.5" style={{ borderColor: palette.ac }}>
                      <li><b className="block font-medium text-slate-950">Dalam perjalanan</b><span className="text-muted-foreground">Hari ini 09.10</span></li>
                      <li><b className="block font-medium text-slate-950">Diserahkan ke kurir</b><span className="text-muted-foreground">Kemarin 16.05</span></li>
                      <li><b className="block font-medium text-slate-950">Diterima gerai</b><span className="text-muted-foreground">Kemarin 14.20</span></li>
                    </ol>
                    <p className="text-xs text-muted-foreground">Contoh status</p>
                  </div>
                )}

                <div>
                  {shownPhotos[0] ? (
                    <img src={shownPhotos[0]} alt="Foto utama" className="h-[120px] w-full rounded-xl bg-(--pv-tile) object-cover" />
                  ) : (
                    <figure className="m-0">
                      <ShopfrontIllustration name={outletName} area={kec} ac={palette.ac} tint={palette.tint} isOpen={st ? st.open : null} />
                      <figcaption className="mt-1 text-xs text-muted-foreground">Ilustrasi</figcaption>
                    </figure>
                  )}
                </div>
              </div>

              {/* 3. Ekspedisi: bare ink-area-matched logos */}
              {situs.showCouriers && couriers.length > 0 ? (
                <div className="px-3.5 py-4 text-xs">
                  <p className="text-sm font-semibold text-slate-950">Ekspedisi di gerai ini</p>
                  <div className={cn("mt-2 flex flex-wrap items-center justify-center gap-2")}>
                    {couriers.slice(0, 9).map((c) => <CourierLogo key={c.courierCode} code={c.courierCode} name={c.name} bare scale={0.68} decorative />)}
                  </div>
                  <p className="mt-1.5 text-center text-xs text-muted-foreground">Ketuk logo untuk lihat layanan</p>
                </div>
              ) : null}

              {/* 4. Layanan: bare icons on white */}
              {services.length > 0 ? (
                <div className="px-3.5 py-4 text-xs">
                  <p className="text-sm font-semibold text-slate-950">Layanan di gerai ini</p>
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {services.map((k) => (
                      <li key={k} className="flex items-center gap-2 text-xs text-slate-900">
                        <CheckIcon aria-hidden className="size-3.5 shrink-0" style={{ color: palette.ac }} />
                        <span>{SITUS_SERVICES[k]}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* 5. Suasana gerai */}
              {shownPhotos.length > 1 ? (
                <div className="px-3.5 py-4 text-xs">
                  <p className="text-sm font-semibold text-slate-950">Suasana gerai</p>
                  <div className={cn("mt-2 grid gap-2", shownPhotos.length > 2 ? "grid-cols-2" : "grid-cols-1")}>
                    {shownPhotos.slice(1, 3).map((src, i) => (
                      <img key={src} src={src} alt={`Foto ${i + 2}`} className="aspect-[3/2] w-full rounded-xl bg-(--pv-tile) object-cover" />
                    ))}
                  </div>
                </div>
              ) : null}

              {/* 6. Cara kirim: bare icons */}
              <div className="px-3.5 py-4 text-xs">
                <p className="text-sm font-semibold text-slate-950">Cara kirim</p>
                <ol className="mt-2 flex flex-col gap-2">
                  {SITUS_STEPS.map((x, i) => {
                    const Icon = HOW_ICONS[i] ?? PackageIcon
                    return (
                      <li key={x.t} className="grid grid-cols-[20px_1fr] items-start gap-2 text-slate-900">
                        <Icon aria-hidden className="mt-0.5 size-4 shrink-0" style={{ color: palette.ac }} />
                        <span><b className="block font-medium">{x.t}</b><span className="text-slate-600">{x.d}</span></span>
                      </li>
                    )
                  })}
                </ol>
              </div>

              {/* 7. Tentang gerai: pure white */}
              <div className="flex flex-col gap-2 px-3.5 py-4 text-xs">
                <p className="text-sm font-semibold text-slate-950">Tentang gerai</p>
                <p className="leading-relaxed text-slate-600">{aboutText}</p>
                <figure className="m-0 mt-1">
                  <img src="/situs/packing-640.webp" alt="Ilustrasi: petugas membungkus paket" width={640} height={427} className="aspect-[3/2] w-full rounded-xl bg-(--pv-tile) object-cover" />
                  <figcaption className="mt-1 text-xs text-muted-foreground">Ilustrasi</figcaption>
                </figure>
              </div>

              {/* 8. Harga packing & Tanya Jawab */}
              <div className="flex flex-col gap-4 px-3.5 py-4 text-xs">
                {situs.showPacking && packing.length > 0 ? (
                  <div>
                    <p className="text-sm font-semibold text-slate-950">Harga packing</p>
                    <ul className="mt-1.5 divide-y divide-slate-100">
                      {packing.slice(0, 4).map((p) => (
                        <li key={p.name} className="flex items-center justify-between gap-2 py-1 text-slate-900">
                          <span className="truncate">{p.name}</span>
                          <span className="shrink-0 font-medium tabular-nums">{rp(p.priceIdr)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {faq.length > 0 ? (
                  <div>
                    <p className="text-sm font-semibold text-slate-950">Tanya Jawab</p>
                    <ul className="mt-1.5 divide-y divide-slate-100 border-y border-slate-100">
                      {faq.slice(0, 4).map((item, i) => (
                        <li key={`${i}-${item.q}`} className="flex items-center justify-between gap-2 py-2 font-medium text-slate-900">
                          <span className="truncate">{item.q || "Pertanyaan…"}</span>
                          <span aria-hidden className="text-muted-foreground">+</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              {/* Lokasi & Jam Buka */}
              {(where || situs.landmark || situs.hours || openingHours || cutoff || whatsapp || reviewHref || ig || tt) ? (
                <div className="px-3.5 py-4 text-xs">
                  <p className="text-sm font-semibold text-slate-950">Lokasi &amp; Jam Buka</p>
                  {where ? <p className="mt-1 flex items-start gap-1.5 text-slate-700 break-words"><MapPinIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} /><span>{where}</span></p> : null}
                  {situs.landmark ? <p className="mt-0.5 flex items-start gap-1.5 text-muted-foreground"><FlagIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" /><span>Patokan: {situs.landmark}</span></p> : null}
                  {situs.hours ? (
                    <p className="mt-1 flex items-start gap-1.5 text-slate-700 tabular-nums">
                      <ClockIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />
                      <span>
                        {SITUS_DAYS[local.day]}: {todayHours ? `${fmtTime(todayHours.open)}–${fmtTime(todayHours.close)} ${situs.zone}` : "Tutup"}
                        {upcomingOff > 0 ? ` · ${upcomingOff} tgl libur` : ""}
                      </span>
                    </p>
                  ) : openingHours ? (
                    <p className="mt-1 flex items-start gap-1.5 text-slate-700"><ClockIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} /><span>Buka {openingHours}</span></p>
                  ) : null}
                  {cutoff ? (
                    <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-900">
                      <ClockIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />
                      <span>Diantar sebelum {fmtTime(cutoff)} {situs.zone}, berangkat hari itu juga</span>
                    </p>
                  ) : null}
                  <div className="mt-2.5 flex flex-col gap-1.5">
                    {where ? <span className="inline-flex items-center justify-center gap-1 rounded-full bg-(--pv-tile) px-2.5 py-1.5 font-medium text-slate-900"><MapPinIcon aria-hidden className="size-3" />Petunjuk Arah</span> : null}
                    {whatsapp ? <span className="inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1.5 font-medium" style={{ backgroundColor: palette.tint, color: palette.ac }}><WaIcon className="size-3" /> Chat WhatsApp Gerai</span> : null}
                    {reviewHref ? <span className="inline-flex items-center justify-center gap-1 rounded-full bg-(--pv-tile) px-2.5 py-1.5 font-medium text-slate-900"><StarIcon aria-hidden className="size-3" /> Lihat Ulasan</span> : null}
                  </div>
                  {(ig || tt) ? (
                    <p className="mt-2 text-muted-foreground">{[ig ? `IG @${ig}` : "", tt ? `TT @${tt}` : ""].filter(Boolean).join(" · ")}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : activeTab === "ongkir" ? (
            <div className="flex flex-col gap-2.5 px-3.5 py-3.5 text-xs" style={heroFade}>
              <p className="text-base font-bold text-slate-950">{kec ? `Cek ongkir pengiriman dari ${kec}` : "Cek ongkir pengiriman"}</p>
              <div className="flex flex-col gap-1">
                {shortAddr ? <p className="text-slate-600">Dari: <b className="font-medium text-slate-950">{shortAddr}</b></p> : null}
                {openText ? (
                  <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", st?.open ? "bg-safe-bg text-safe" : "bg-warn-bg text-warn")}>
                    <span aria-hidden className="size-1.5 rounded-full bg-current" />
                    {openText}
                  </span>
                ) : null}
                {cutoff ? <p className="text-slate-900">Diantar sebelum {fmtTime(cutoff)} {situs.zone}, berangkat hari itu juga</p> : null}
              </div>
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                <div className="h-8 rounded-lg bg-(--pv-field) px-2.5 py-1.5 text-[#5B6A80]">Kecamatan tujuan…</div>
                <div className="grid grid-cols-[3fr_2fr] gap-2">
                  <div className="h-8 rounded-lg bg-(--pv-field) px-2.5 py-1.5 text-slate-900 tabular-nums">1000</div>
                  <div className="grid grid-cols-2 gap-0.5 rounded-full bg-(--pv-tile) p-0.5">
                    <div className="flex items-center justify-center rounded-full bg-white text-xs font-semibold" style={{ color: palette.ac }}>gram</div>
                    <div className="flex items-center justify-center text-xs font-medium text-slate-600">kg</div>
                  </div>
                </div>
                <div className="h-8 rounded-full px-2.5 py-1.5 text-center font-semibold text-white" style={{ backgroundColor: palette.ac }}>Hitung Ongkir</div>
              </div>
            </div>
          ) : activeTab === "kirim" ? (
            <div className="flex flex-col gap-4 px-3.5 py-3.5 text-xs">
              <div className="flex flex-col gap-2 rounded-xl p-3" style={heroFade}>
                {shortAddr ? <p className="text-slate-600">Dari: <b className="font-medium text-slate-950">{shortAddr}</b></p> : null}
                <p className="text-base font-bold text-slate-950">{BOOKING_BRIEF.title}</p>
                <p className="text-slate-600">{BOOKING_BRIEF.line}</p>
                <ol className="mt-1 flex flex-col gap-1.5">
                  {BOOKING_BRIEF.steps.map((x, i) => (
                    <li key={x.t} className="grid grid-cols-[20px_1fr] items-baseline gap-2 text-slate-900">
                      <span aria-hidden className="font-medium text-muted-foreground tabular-nums">0{i + 1}</span>
                      <span><b className="block font-medium">{x.t}</b><span className="text-slate-600">{x.d}</span></span>
                    </li>
                  ))}
                </ol>
                <span className="mt-1 rounded-full px-3 py-1.5 text-center font-semibold text-white" style={{ backgroundColor: palette.ac }}>{BOOKING_BRIEF.start}</span>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-950">Yang perlu disiapkan</p>
                <ul className="mt-1.5 flex flex-col gap-1 text-slate-900">
                  {BOOKING_BRIEF.prepare.map((x) => (
                    <li key={x} className="flex items-start gap-1.5"><CheckIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />{x}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-950">Catatan penting</p>
                <ul className="mt-1.5 flex flex-col gap-1 text-slate-900">
                  {BOOKING_BRIEF.notes.map((x) => (
                    <li key={x} className="flex items-start gap-1.5"><InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />{x}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 px-3.5 py-3.5 text-xs" style={heroFade}>
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                <p className="text-base font-bold text-slate-950">Cek resi</p>
                <div className="h-8 rounded-lg bg-(--pv-field) px-2.5 py-1.5 text-[#5B6A80]">Nomor INV atau resi…</div>
                <div className="h-8 rounded-full px-2.5 py-1.5 text-center font-semibold text-white" style={{ backgroundColor: palette.ac }}>Cek Resi</div>
              </div>
              <p className="text-muted-foreground">Status kiriman tampil tanpa membuka nama dan alamat penerima.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
