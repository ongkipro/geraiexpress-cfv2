import { useEffect, useState } from "react"
import { activeNotice, cutoffToday, localNow, mapsLink, openState, SITUS_COLORS, SITUS_DAYS, SITUS_SERVICES, situsFaq, situsServices, situsSteps, situsTagline, socialHandle, type Situs, type SitusFacts } from "@gx/domain/situs"
import { AlertTriangleIcon, CalculatorIcon, ClockIcon, MapPinIcon, MessageCircleIcon, PackageIcon, SearchIcon, StarIcon } from "lucide-react"
import { cn } from "cn"
import { CourierLogo } from "../../../components/admin/courier-logo"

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

/**
 * Live phone-frame preview of the public gerai site driven directly by unsaved form state.
 * Stays within admin-contract.json (min 12 px text, flat solid fills, crisp shadow-xs).
 */
export function SitusPreview({ situs, outletName, logoUrl, areaLabel, street, openingHours, whatsapp, photos, packing, couriers, facts }: PreviewProps) {
  const services = situsServices(situs, facts)
  const faq = situsFaq(situs, facts)
  const [tab, setTab] = useState<"ongkir" | "kirim" | "lacak">("ongkir")
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const palette = SITUS_COLORS[situs.color] ?? SITUS_COLORS.biru
  const local = localNow(situs.zone, now)
  const st = openState(situs, now)
  const todayHours = situs.hours && !situs.closedDates.includes(local.date) ? situs.hours[local.day] : null
  const cutoff = cutoffToday(situs, now)
  const upcomingOff = situs.closedDates.filter((d) => d >= local.date).length
  const notice = activeNotice(situs, now)
  const kec = districtOf(areaLabel)
  const where = [street, areaLabel].filter(Boolean).join(", ")
  const shownPhotos = situs.photos.map((id) => photos.find((p) => p.id === id)?.url).filter((u): u is string => Boolean(u))
  const reviewHref = mapsLink(situs.mapsLink)
  const ig = socialHandle(situs.instagram, "instagram.com")
  const tt = socialHandle(situs.tiktok, "tiktok.com")
  const initial = outletName.trim().slice(0, 2).toUpperCase() || "GE"
  const activeTab = tab === "kirim" && !situs.booking ? "ongkir" : tab
  const openText = st
    ? st.open
      ? `Buka sampai ${fmtTime(st.until)}`
      : st.next
        ? `Tutup, buka ${st.next.inDays === 0 ? "hari ini" : st.next.inDays === 1 ? "besok" : SITUS_DAYS[st.next.day]!} ${fmtTime(st.next.at)}`
        : "Sedang tutup"
    : null
  const navTabs: Array<{ id: "ongkir" | "kirim" | "lacak"; label: string }> = [
    { id: "ongkir", label: "Ongkir" },
    ...(situs.booking ? [{ id: "kirim" as const, label: "Kirim" }] : []),
    { id: "lacak", label: "Lacak" },
  ]

  return (
    <div className="flex flex-col gap-2.5" data-situs-preview>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">Contoh HP</span>
        <div role="group" aria-label="Halaman contoh situs" className="inline-flex shrink-0 gap-0.5 rounded-lg bg-slate-200/70 p-0.5">
          {navTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={activeTab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "min-h-11 rounded-md px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-8",
                activeTab === t.id ? "bg-white text-slate-950 shadow-xs" : "text-slate-600 hover:text-slate-950",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {/* Mini header */}
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-3.5 py-2.5">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="size-8 shrink-0 rounded-lg bg-slate-100 object-cover" />
          ) : (
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold text-white" style={{ backgroundColor: palette.ac }}>
              {initial}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-950">{outletName || "Nama Gerai"}</p>
            {kec ? <p className="truncate text-xs text-muted-foreground">{kec}</p> : null}
          </div>
        </div>

        {/* Notice ribbon */}
        {notice ? (
          <div className="flex items-start gap-2 bg-warn-bg px-3.5 py-2 text-xs text-slate-900">
            <AlertTriangleIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />
            <p className="min-w-0 flex-1 break-words">{notice}</p>
          </div>
        ) : null}

        {/* Active page content */}
        <div className="max-h-[34rem] overflow-y-auto overscroll-contain">
          {activeTab === "ongkir" ? (
            <div>
              {/* Soft tinted hero */}
              <div className="flex flex-col gap-2 px-3.5 py-4" style={{ backgroundColor: palette.tint }}>
                {openText ? (
                  <span className={cn("inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", "bg-white", st?.open ? "text-safe" : "text-warn")}>
                    <span aria-hidden className="size-1.5 rounded-full bg-current" />
                    {openText}
                  </span>
                ) : null}
                <p className="text-base leading-snug font-bold text-slate-950">
                  Kirim paket dari {outletName}
                </p>
                <p className="text-xs text-slate-600">{situsTagline(situs)}</p>
                {cutoff ? (
                  <p className="flex items-start gap-1.5 text-xs font-medium text-slate-900">
                    <ClockIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: palette.ac }} />
                    <span>
                      Diantar <mark className="rounded bg-[#FFE66B] px-1 font-bold text-slate-950">sebelum {fmtTime(cutoff)} {situs.zone}</mark>, berangkat hari itu juga
                    </span>
                  </p>
                ) : null}
                <div className="mt-1 rounded-xl bg-white p-3 shadow-xs">
                  <p className="text-xs font-semibold text-slate-950">Cek Ongkir</p>
                  <div className="mt-2 h-8 rounded-lg bg-[#eff2fb] px-2.5 py-1.5 text-xs text-[#5B6A80]">Kecamatan tujuan…</div>
                  <div className="mt-2 h-8 rounded-lg px-2.5 py-1.5 text-center text-xs font-semibold text-white" style={{ backgroundColor: palette.ac }}>
                    Hitung Ongkir
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3.5 px-3.5 py-3.5 text-xs">
                {shownPhotos.length > 0 ? (
                  <div className={cn("grid gap-1.5", shownPhotos.length === 2 ? "grid-cols-2" : shownPhotos.length >= 3 ? "grid-cols-2" : "grid-cols-1")}>
                    {shownPhotos.slice(0, 3).map((src, i) => (
                      <img key={src} src={src} alt={`Foto ${i + 1}`} className={cn("aspect-[16/10] w-full rounded-lg bg-slate-100 object-cover", shownPhotos.length >= 3 && i === 0 && "col-span-2")} />
                    ))}
                  </div>
                ) : null}

                {services.length > 0 ? (
                  <div>
                    <p className="font-semibold text-slate-950">Layanan di gerai ini</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">
                      {services.map((k) => (
                        <li key={k} className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-900">{SITUS_SERVICES[k]}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div>
                  <p className="font-semibold text-slate-950">Cara kirim</p>
                  <ol className="mt-1.5 flex flex-col gap-1.5">
                    {situsSteps(situs.booking).map((x, i) => (
                      <li key={x.t} className="flex items-center gap-2 text-slate-900">
                        <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full font-bold" style={{ backgroundColor: palette.tint, color: palette.ac }}>{i + 1}</span>
                        {x.t}
                      </li>
                    ))}
                  </ol>
                </div>

                {situs.showCouriers && couriers.length > 0 ? (
                  <div>
                    <p className="font-semibold text-slate-950">Ekspedisi tersedia</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {couriers.slice(0, 6).map((c) => <CourierLogo key={c.courierCode} code={c.courierCode} name={c.name} decorative />)}
                    </div>
                  </div>
                ) : null}

                {situs.showPacking && packing.length > 0 ? (
                  <div>
                    <p className="font-semibold text-slate-950">Biaya packing</p>
                    <ul className="mt-1 divide-y divide-slate-100">
                      {packing.slice(0, 4).map((p) => (
                        <li key={p.name} className="flex items-center justify-between gap-2 py-1 text-slate-900">
                          <span className="truncate">{p.name}</span>
                          <span className="shrink-0 font-semibold tabular-nums">{rp(p.priceIdr)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {faq.length > 0 ? (
                  <div>
                    <p className="font-semibold text-slate-950">Tanya jawab</p>
                    <ul className="mt-1 divide-y divide-slate-100">
                      {faq.slice(0, 5).map((item, i) => (
                        <li key={`${i}-${item.q}`} className="py-1.5 text-slate-900 font-medium">{item.q || "Pertanyaan…"}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {(where || situs.landmark || situs.hours || openingHours || whatsapp || reviewHref || ig || tt) ? (
                  <div className="rounded-xl bg-slate-100 p-3">
                    <p className="font-semibold text-slate-950">Lokasi &amp; Jam Buka</p>
                    {where ? <p className="mt-1 text-slate-700">{where}</p> : null}
                    {situs.landmark ? <p className="mt-0.5 text-muted-foreground">Patokan: {situs.landmark}</p> : null}
                    {situs.hours ? (
                      <p className="mt-1 text-slate-700 tabular-nums">
                        {SITUS_DAYS[local.day]}: {todayHours ? `${fmtTime(todayHours.open)}–${fmtTime(todayHours.close)} ${situs.zone}` : "Tutup"}
                        {upcomingOff > 0 ? ` · ${upcomingOff} tgl libur` : ""}
                      </p>
                    ) : openingHours ? (
                      <p className="mt-1 text-slate-700">Buka {openingHours}</p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {whatsapp ? <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-medium text-slate-900"><MessageCircleIcon aria-hidden className="size-3" /> WhatsApp</span> : null}
                      {reviewHref ? <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-medium text-slate-900"><StarIcon aria-hidden className="size-3" /> Lihat Ulasan</span> : null}
                    </div>
                    {(ig || tt) ? (
                      <p className="mt-2 text-muted-foreground">{[ig ? `IG @${ig}` : "", tt ? `TT @${tt}` : ""].filter(Boolean).join(" · ")}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          ) : activeTab === "kirim" ? (
            <div className="flex flex-col gap-3 px-3.5 py-4 text-xs">
              <p className="text-base font-bold text-slate-950">Kirim dari Rumah</p>
              <p className="rounded-lg px-2.5 py-2 text-slate-900" style={{ backgroundColor: palette.tint }}>
                Gratis, tanpa bayar di sini. Kode berlaku 48 jam. Bayar di loket saat paket diantar.
              </p>
              <div className="grid grid-cols-3 gap-1.5 text-center font-semibold">
                <span className="rounded-lg py-1.5" style={{ backgroundColor: palette.tint, color: palette.ac }}>1. Pengirim</span>
                <span className="rounded-lg bg-slate-100 py-1.5 text-slate-600">2. Penerima</span>
                <span className="rounded-lg bg-slate-100 py-1.5 text-slate-600">3. Paket</span>
              </div>
              <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
                <div className="h-8 rounded-lg bg-white px-2.5 py-1.5 text-[#5B6A80]">Nama pengirim</div>
                <div className="h-8 rounded-lg bg-white px-2.5 py-1.5 text-[#5B6A80]">Nomor WhatsApp</div>
                <div className="h-8 rounded-lg px-2.5 py-1.5 text-center font-semibold text-white" style={{ backgroundColor: palette.ac }}>Buat Kode QR</div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 px-3.5 py-4 text-xs">
              <p className="text-base font-bold text-slate-950">Lacak Paket</p>
              <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
                <div className="h-8 rounded-lg bg-white px-2.5 py-1.5 text-[#5B6A80]">Nomor INV atau resi…</div>
                <div className="h-8 rounded-lg px-2.5 py-1.5 text-center font-semibold text-white" style={{ backgroundColor: palette.ac }}>Lacak</div>
              </div>
              <p className="text-muted-foreground">Status kiriman tampil tanpa membuka nama dan alamat penerima.</p>
            </div>
          )}
        </div>

        {/* Mini bottom bar */}
        <div className="grid auto-cols-fr grid-flow-col gap-1 border-t border-slate-100 bg-white px-1.5 py-1.5 text-center text-xs font-medium text-slate-600">
          <span className="flex flex-col items-center gap-0.5 rounded-lg py-1" style={activeTab === "ongkir" ? { backgroundColor: palette.tint, color: palette.ac } : undefined}><CalculatorIcon aria-hidden className="size-3.5" />Ongkir</span>
          {situs.booking ? <span className="flex flex-col items-center gap-0.5 rounded-lg py-1" style={activeTab === "kirim" ? { backgroundColor: palette.tint, color: palette.ac } : undefined}><PackageIcon aria-hidden className="size-3.5" />Kirim</span> : null}
          <span className="flex flex-col items-center gap-0.5 rounded-lg py-1" style={activeTab === "lacak" ? { backgroundColor: palette.tint, color: palette.ac } : undefined}><SearchIcon aria-hidden className="size-3.5" />Lacak</span>
          <span className="flex flex-col items-center gap-0.5 rounded-lg py-1"><MapPinIcon aria-hidden className="size-3.5" />Lokasi</span>
        </div>
      </div>
    </div>
  )
}
