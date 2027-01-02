import { lazy, Suspense, useRef, useState, type ChangeEvent, type CSSProperties } from "react"
import { BOOKING_LIMITS, localNow, SITUS_COLORS, SITUS_DAYS, SITUS_LIMITS, SITUS_SERVICES, situsFaq, situsServices, situsTheme, type Situs, type SitusFacts, type SitusColor, type SitusService, type SitusZone } from "@gx/domain/situs"
import { cn } from "cn"
import { MapPinnedIcon, CalendarIcon, ChevronDownIcon, ClockIcon, CopyIcon, HelpCircleIcon, ImageUpIcon, MessageSquareTextIcon, PaletteIcon, Share2Icon, ShieldBanIcon, SparklesIcon, Trash2Icon, XIcon } from "lucide-react"
import { LinkButton } from "../../../components/admin/link-button"
import { CheckboxField, ChoiceGroup, SectionCard, ToggleRow } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../../components/ui/select"
import { Switch } from "../../../components/ui/switch"
import { Textarea } from "../../../components/ui/textarea"
import { ApiError } from "../../../lib/api"

const DayCalendar = lazy(() => import("../../../components/period-filter/inline-calendar").then((m) => ({ default: m.DayCalendar })))

export interface SitusPhoto { id: string; url: string }
export interface BlockedNumber { id: string; phone: string; until: number }

const PHOTO_MAX_BYTES = 2 * 1024 * 1024
/** What a phone camera makes; it is made small here before it is sent. */
const PHOTO_PICK_BYTES = 20 * 1024 * 1024
const ALLOWED_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])
const PHOTO_UPLOAD_FAILED = "Gagal mengunggah foto. Periksa koneksi lalu coba lagi."

const OPEN_TIMES = Array.from({ length: 48 }, (_, i) => {
  const h = String(Math.floor(i / 2)).padStart(2, "0")
  const m = i % 2 === 0 ? "00" : "30"
  return { value: `${h}:${m}`, label: `${h}.${m}` }
})
const CLOSE_TIMES = [...OPEN_TIMES.slice(1), { value: "24:00", label: "24.00" }]
const CUTOFF_TIMES = [{ value: "", label: "Tidak ditampilkan" }, ...Array.from({ length: 29 }, (_, i) => {
  const total = 8 * 60 + i * 30
  const h = String(Math.floor(total / 60)).padStart(2, "0")
  const m = String(total % 60).padStart(2, "0")
  return { value: `${h}:${m}`, label: `${h}.${m}` }
})]

const FAQ_EXAMPLES = [
  "Apakah bisa bantu packing?",
  "Sampai jam berapa kirim hari ini?",
  "Apakah bisa jemput paket?",
  "Bisa titip paket yang sudah ada resi?",
  "Di mana lokasi parkir?",
]

const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number)
  if (!y || !m || !d) return ymd
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d))
}
const fmtUntil = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(ms)
const addYears = (ymd: string, years: number) => {
  const [y, m, d] = ymd.split("-").map(Number)
  return `${(y ?? 2026) + years}-${String(m ?? 1).padStart(2, "0")}-${String(d ?? 1).padStart(2, "0")}`
}
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`

/** Resize uploaded outlet photos client-side to at most 1600 px JPEG so pages stay fast. */
async function shrinkPhoto(file: File): Promise<{ blob: Blob; contentType: string }> {
  try {
    const url = URL.createObjectURL(file)
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error("decode"))
        el.src = url
      })
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      if (!w || !h) return { blob: file, contentType: file.type || "application/octet-stream" }
      const scale = Math.min(1, 1600 / Math.max(w, h))
      const cw = Math.max(1, Math.round(w * scale))
      const ch = Math.max(1, Math.round(h * scale))
      const canvas = document.createElement("canvas")
      canvas.width = cw
      canvas.height = ch
      const ctx = canvas.getContext("2d")
      if (!ctx) return { blob: file, contentType: file.type || "application/octet-stream" }
      ctx.fillStyle = "#FFFFFF"
      ctx.fillRect(0, 0, cw, ch)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(img, 0, 0, cw, ch)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86))
      if (!blob || blob.size === 0 || blob.size > PHOTO_MAX_BYTES) return { blob: file, contentType: file.type || "application/octet-stream" }
      return { blob, contentType: "image/jpeg" }
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    return { blob: file, contentType: file.type || "application/octet-stream" }
  }
}

type SectionProps = {
  situs: Situs
  fields: Record<string, string>
  patch: (p: Partial<Situs>) => void
}

const SCHEMES = (Object.keys(SITUS_COLORS) as SitusColor[]).map((key) => ({ key, label: SITUS_COLORS[key].label, ...situsTheme(key) }))

/** One choice recolours the whole public site (DEC-395); each option is a small drawing of the page in that scheme. */
export function WarnaSection({ situs, fields, patch }: { situs: Situs; fields: Record<string, string>; patch: (p: Partial<Situs>) => void }) {
  return (
    <SectionCard icon={PaletteIcon} title="Warna Situs" description="Pilih satu. Seluruh situs langsung mengikuti.">
      <Field data-invalid={fields.color ? true : undefined}>
        <RadioGroup aria-label="Warna situs" value={situs.color} onValueChange={(v) => patch({ color: v as SitusColor })} className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3">
          {SCHEMES.map((c) => (
            <label
              key={c.key}
              className="flex cursor-pointer flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 transition-shadow hover:ring-slate-400 has-data-checked:ring-2 has-data-checked:ring-(--scheme)"
              style={{ "--scheme": c.ac } as CSSProperties}
            >
              <span aria-hidden className="flex flex-col gap-2 p-2" style={{ backgroundColor: c.tint }}>
                <span className="flex items-center gap-1.5 rounded-md bg-white p-1.5 shadow-xs">
                  <span className="size-4 rounded" style={{ backgroundImage: `linear-gradient(135deg, ${c.ac}, ${c.dark})` }} />
                  <span className="h-1.5 flex-1 rounded-full bg-slate-300" />
                  <span className="h-3 w-6 rounded-full" style={{ backgroundColor: c.tileHover }} />
                </span>
                <span className="flex flex-col gap-1.5 rounded-md bg-white p-1.5 shadow-xs">
                  <span className="h-3 rounded" style={{ backgroundColor: c.field }} />
                  <span className="h-3.5 rounded-full" style={{ backgroundColor: c.ac }} />
                </span>
              </span>
              <span className="flex min-h-11 items-center gap-2 px-3 text-sm font-medium">
                <RadioGroupItem value={c.key} />
                {c.label}
              </span>
            </label>
          ))}
        </RadioGroup>
        {fields.color ? <FieldError>{fields.color}</FieldError> : null}
      </Field>
    </SectionCard>
  )
}

export function TampilanSection({
  situs,
  fields,
  patch,
  photos,
  onPhotoAdded,
}: SectionProps & { photos: SitusPhoto[]; onPhotoAdded: (p: SitusPhoto) => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [upErr, setUpErr] = useState<string | null>(null)

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ""
    if (!f || uploading) return
    setUpErr(null)
    if (situs.photos.length >= SITUS_LIMITS.photos) return setUpErr(`Maksimal ${SITUS_LIMITS.photos} foto.`)
    if (f.size > PHOTO_PICK_BYTES) return setUpErr("Ukuran foto maksimal 20 MB.")
    if (f.type && !ALLOWED_PHOTO_TYPES.has(f.type)) return setUpErr("Foto harus berupa JPG, PNG, atau WEBP.")
    setUploading(true)
    try {
      const prepared = await shrinkPhoto(f)
      if (prepared.blob.size > PHOTO_MAX_BYTES) return setUpErr("Foto ini tidak bisa diperkecil. Pilih foto lain.")
      const up = await fetch("/api/app/media?purpose=photo", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": prepared.contentType },
        body: prepared.blob,
      })
      const j = (await up.json().catch(() => null)) as { ok: boolean; data?: { id: string; url?: string }; error?: { code?: string; message: string } } | null
      if (!j?.ok || !j.data?.id) throw new ApiError(up.status, { code: j?.error?.code ?? "UPLOAD_FAILED", message: j?.error?.message ?? PHOTO_UPLOAD_FAILED, field_errors: {} })
      const url = j.data.url || URL.createObjectURL(prepared.blob)
      onPhotoAdded({ id: j.data.id, url })
      patch({ photos: [...situs.photos, j.data.id].slice(0, SITUS_LIMITS.photos) })
    } catch (err) {
      setUpErr(err instanceof ApiError ? err.body.message : PHOTO_UPLOAD_FAILED)
    } finally {
      setUploading(false)
    }
  }

  return (
    <SectionCard icon={ImageUpIcon} fold={{ invalid: Object.keys(fields).some((k) => k.startsWith("tagline") || k.startsWith("about") || k.startsWith("photos")), filled: Boolean(situs.tagline || situs.about) || situs.photos.length > 0 }} title="Profil & Foto" description="Profil singkat dan foto tempat gerai Anda.">
      <div className="flex flex-col gap-5">
        <Field data-invalid={fields.tagline ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="situs-tagline">Kalimat singkat</FieldLabel>
            <span className="text-xs text-muted-foreground tabular-nums">{(situs.tagline ?? "").length}/{SITUS_LIMITS.tagline}</span>
          </div>
          <Input
            id="situs-tagline"
            value={situs.tagline ?? ""}
            maxLength={SITUS_LIMITS.tagline}
            placeholder="Contoh: Terima paket & bantu packing setiap hari"
            onChange={(e) => patch({ tagline: e.target.value || null })}
            aria-invalid={fields.tagline ? true : undefined}
          />
          {fields.tagline ? <FieldError>{fields.tagline}</FieldError> : <FieldDescription>Tampil di bawah nama gerai.</FieldDescription>}
        </Field>

        <Field data-invalid={fields.about ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="situs-about">Tentang gerai</FieldLabel>
            <span className="text-xs text-muted-foreground tabular-nums">{(situs.about ?? "").length}/{SITUS_LIMITS.about}</span>
          </div>
          <Textarea
            id="situs-about"
            rows={4}
            className="min-h-28"
            maxLength={SITUS_LIMITS.about}
            value={situs.about ?? ""}
            placeholder="Contoh: Melayani warga sekitar pasar sejak 2019. Bisa bantu packing barang pecah belah."
            onChange={(e) => patch({ about: e.target.value || null })}
            aria-invalid={fields.about ? true : undefined}
          />
          {fields.about ? <FieldError>{fields.about}</FieldError> : <FieldDescription>Kosongkan untuk memakai teks otomatis.</FieldDescription>}
        </Field>

        <Field data-invalid={fields.photos ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel>Foto gerai</FieldLabel>
            <span className="text-xs text-muted-foreground tabular-nums">{situs.photos.length}/{SITUS_LIMITS.photos} foto</span>
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onPick} aria-label="Pilih foto gerai" tabIndex={-1} />
          {situs.photos.length > 0 ? (
            <ul className="flex flex-col gap-2.5">
              {situs.photos.map((id, idx) => {
                const src = photos.find((p) => p.id === id)?.url
                return (
                  <li key={id} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="relative w-28 shrink-0 overflow-hidden rounded-lg bg-slate-200">
                      {src ? <img src={src} alt={`Foto gerai ${idx + 1}`} className="aspect-[16/10] w-full object-cover" /> : <div className="grid aspect-[16/10] place-items-center text-xs text-muted-foreground">Foto {idx + 1}</div>}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="text-xs font-semibold text-slate-900">{idx === 0 ? "Foto utama" : `Foto ${idx + 1}`}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {idx > 0 ? (
                          <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => patch({ photos: [id, ...situs.photos.filter((x) => x !== id)] })}>
                            Jadikan Utama
                          </Button>
                        ) : null}
                        <Button type="button" variant="outline" size="sm" disabled={uploading} className="text-danger hover:bg-danger-bg hover:text-danger" onClick={() => patch({ photos: situs.photos.filter((x) => x !== id) })}>
                          <Trash2Icon aria-hidden /> Hapus
                        </Button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={uploading || situs.photos.length >= SITUS_LIMITS.photos} onClick={() => fileRef.current?.click()}>
              <ImageUpIcon aria-hidden /> {uploading ? "Mengunggah…" : "Tambah Foto"}
            </Button>
            <span className="text-xs text-muted-foreground">JPG, PNG, atau WEBP. Ukurannya diperkecil otomatis.</span>
          </div>
          {upErr ? <FormAlert>{upErr}</FormAlert> : null}
          {fields.photos ? <FieldError>{fields.photos}</FieldError> : null}
        </Field>
      </div>
    </SectionCard>
  )
}

export function JamLokasiSection({ situs, fields, patch }: SectionProps) {
  const [calOpen, setCalOpen] = useState(false)
  const calRef = useRef<HTMLButtonElement>(null)
  const [now] = useState(() => Date.now())
  const today = localNow(situs.zone, now).date
  const maxDay = addYears(today, 1)

  const setDay = (i: number, next: { open: string; close: string } | null) => {
    if (!situs.hours) return
    patch({ hours: situs.hours.map((d, j) => (j === i ? next : d)) })
  }
  const copyMonday = () => {
    if (!situs.hours) return
    const mon = situs.hours[0]
    patch({ hours: situs.hours.map(() => (mon ? { ...mon } : null)) })
  }
  const initHours = () => {
    patch({ hours: Array.from({ length: 7 }, (_, i) => (i < 6 ? { open: "08:00", close: "20:00" } : null)) })
  }

  return (
    <SectionCard icon={ClockIcon} fold={{ invalid: Object.keys(fields).some((k) => k.startsWith("zone") || k.startsWith("hours") || k.startsWith("closedDates") || k.startsWith("cutoff") || k.startsWith("landmark") || k.startsWith("mapsLink")), filled: Boolean(situs.hours || situs.cutoff || situs.landmark || situs.mapsLink || situs.closedDates.length) }} title="Jam & Lokasi" description="Jadwal buka harian, tanggal libur, batas kirim, patokan, dan tautan ulasan Google Maps.">
      <div className="flex flex-col gap-5">
        <Field data-invalid={fields.zone ? true : undefined}>
          <FieldLabel>Zona waktu</FieldLabel>
          <ChoiceGroup
            layout="segmented"
            label="Zona waktu"
            value={situs.zone}
            onValueChange={(z) => patch({ zone: z as SitusZone })}
            choices={[{ value: "WIB", label: "WIB" }, { value: "WITA", label: "WITA" }, { value: "WIT", label: "WIT" }]}
          />
          {fields.zone ? <FieldError>{fields.zone}</FieldError> : null}
        </Field>

        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-slate-900">Jam buka per hari</span>
            {situs.hours ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" disabled={!situs.hours[0]} onClick={copyMonday}>
                  <CopyIcon aria-hidden /> Salin Senin ke semua hari
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => patch({ hours: null })}>
                  Pakai teks Profil Gerai
                </Button>
              </div>
            ) : null}
          </div>
          {!situs.hours ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm">
              <p className="text-muted-foreground">Belum diatur per hari. Situs menampilkan teks jam buka dari Profil Gerai.</p>
              <Button type="button" variant="outline" size="sm" onClick={initHours}>Atur Jam per Hari</Button>
            </div>
          ) : (
            <ul className="flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-200">
              {SITUS_DAYS.map((dayName, i) => {
                const row = situs.hours![i]
                const err = fields[`hours.${i}`]
                return (
                  <li key={dayName} className="flex flex-col gap-2 px-3 py-2.5" data-invalid={err ? true : undefined}>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex min-h-11 w-28 shrink-0 cursor-pointer items-center justify-between gap-2 text-sm font-medium text-slate-900 md:min-h-9">
                        <span>{dayName}</span>
                        <Switch
                          aria-label={`${dayName} buka`}
                          checked={row !== null}
                          onCheckedChange={(on) => setDay(i, on ? { open: "08:00", close: "20:00" } : null)}
                        />
                      </label>
                      {row ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Select items={OPEN_TIMES} value={row.open} onValueChange={(v) => v && setDay(i, { ...row, open: String(v) })}>
                            <SelectTrigger aria-label={`Jam buka ${dayName}`} aria-invalid={err ? true : undefined} className="w-24 tabular-nums">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent><SelectGroup>{OPEN_TIMES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectGroup></SelectContent>
                          </Select>
                          <span className="text-xs text-muted-foreground">sampai</span>
                          <Select items={CLOSE_TIMES} value={row.close} onValueChange={(v) => v && setDay(i, { ...row, close: String(v) })}>
                            <SelectTrigger aria-label={`Jam tutup ${dayName}`} aria-invalid={err ? true : undefined} className="w-24 tabular-nums">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent><SelectGroup>{CLOSE_TIMES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectGroup></SelectContent>
                          </Select>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">Tutup</span>
                      )}
                    </div>
                    {err ? <FieldError>{err}</FieldError> : null}
                  </li>
                )
              })}
            </ul>
          )}
          {fields.hours ? <FieldError>{fields.hours}</FieldError> : null}
        </div>

        <Field data-invalid={fields.closedDates ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel>Tanggal libur khusus</FieldLabel>
            <span className="text-xs text-muted-foreground tabular-nums">{situs.closedDates.length}/{SITUS_LIMITS.closedDates} tanggal</span>
          </div>
          {situs.closedDates.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {situs.closedDates.map((d) => (
                <li key={d} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 pr-0.5 pl-3 text-xs font-medium text-slate-900 md:min-h-8 md:pr-1">
                  <span>{fmtDate(d)}</span>
                  <button
                    type="button"
                    aria-label={`Hapus libur ${fmtDate(d)}`}
                    onClick={() => patch({ closedDates: situs.closedDates.filter((x) => x !== d) })}
                    className="grid size-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-slate-200 hover:text-slate-950 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:size-7"
                  >
                    <XIcon aria-hidden className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="aria-disabled:opacity-50"
              aria-disabled={(!calOpen && situs.closedDates.length >= SITUS_LIMITS.closedDates) || undefined}
              ref={calRef}
              onClick={() => setCalOpen((o) => !o && situs.closedDates.length < SITUS_LIMITS.closedDates)}
              aria-expanded={calOpen}
            >
              <CalendarIcon aria-hidden /> {calOpen ? "Tutup Kalender" : "Tambah Tanggal Libur"}
            </Button>
          </div>
          {calOpen ? (
            <div className="w-fit rounded-xl border border-slate-200 bg-white p-3">
              <Suspense fallback={<p className="text-xs text-muted-foreground">Memuat kalender…</p>}>
                <DayCalendar
                  value={null}
                  min={today}
                  max={maxDay}
                  today={today}
                  onPick={(day) => {
                    if (!situs.closedDates.includes(day) && situs.closedDates.length < SITUS_LIMITS.closedDates) {
                      patch({ closedDates: [...situs.closedDates, day].sort() })
                    }
                    setCalOpen(false)
                    calRef.current?.focus()
                  }}
                />
              </Suspense>
            </div>
          ) : null}
          {fields.closedDates ? <FieldError>{fields.closedDates}</FieldError> : null}
        </Field>

        <Field data-invalid={fields.cutoff ? true : undefined}>
          <FieldLabel htmlFor="situs-cutoff">Batas kirim hari ini</FieldLabel>
          <Select items={CUTOFF_TIMES} value={situs.cutoff ?? ""} onValueChange={(v) => patch({ cutoff: v ? String(v) : null })}>
            <SelectTrigger id="situs-cutoff" aria-invalid={fields.cutoff ? true : undefined} className="w-full sm:w-56 tabular-nums">
              <SelectValue />
            </SelectTrigger>
            <SelectContent><SelectGroup>{CUTOFF_TIMES.map((t) => <SelectItem key={t.value || "none"} value={t.value}>{t.label}</SelectItem>)}</SelectGroup></SelectContent>
          </Select>
          {fields.cutoff ? <FieldError>{fields.cutoff}</FieldError> : <FieldDescription>Paket yang diantar sebelum jam ini berangkat hari ini ({situs.zone}).</FieldDescription>}
        </Field>

        <Field data-invalid={fields.landmark ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="situs-landmark">Patokan lokasi</FieldLabel>
            <span className="text-xs text-muted-foreground tabular-nums">{(situs.landmark ?? "").length}/{SITUS_LIMITS.landmark}</span>
          </div>
          <Input
            id="situs-landmark"
            value={situs.landmark ?? ""}
            maxLength={SITUS_LIMITS.landmark}
            placeholder="Contoh: Sebelah apotek, parkir motor di depan"
            onChange={(e) => patch({ landmark: e.target.value || null })}
            aria-invalid={fields.landmark ? true : undefined}
          />
          {fields.landmark ? <FieldError>{fields.landmark}</FieldError> : null}
        </Field>

        <Field data-invalid={fields.mapsLink ? true : undefined}>
          <FieldLabel htmlFor="situs-maps">Google Maps atau Profil Bisnis (opsional)</FieldLabel>
          <Input
            id="situs-maps"
            type="url"
            inputMode="url"
            value={situs.mapsLink ?? ""}
            placeholder="https://maps.app.goo.gl/..."
            onChange={(e) => patch({ mapsLink: e.target.value || null })}
            aria-invalid={fields.mapsLink ? true : undefined}
          />
          {fields.mapsLink ? <FieldError>{fields.mapsLink}</FieldError> : <FieldDescription>Boleh kosong: Petunjuk Arah tetap mencari alamat gerai Anda. Jika diisi, tempel tautan Bagikan dari Google Maps; tombol Lihat Ulasan ikut tampil.</FieldDescription>}
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
          <p className="text-xs text-muted-foreground">Nama gerai, WhatsApp, alamat lengkap, dan logo diatur di Profil Gerai.</p>
          <LinkButton variant="outline" to="/pengaturan/profil">Buka Profil Gerai</LinkButton>
        </div>
      </div>
    </SectionCard>
  )
}

/** Says where the list comes from; once the owner changed it, one press brings the automatic one back. */
function AutoNote({ auto, text, onReset }: { auto: boolean; text: string; onReset: () => void }) {
  return auto ? (
    <p className="rounded-lg bg-brand-tint px-3 py-2 text-xs text-slate-800">{text}</p>
  ) : (
    <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onReset}>Pakai Isi Otomatis</Button>
  )
}

export function LayananSection({ situs, fields, patch, packing, facts }: SectionProps & { packing: Array<{ name: string; priceIdr: number }>; facts: SitusFacts }) {
  const services = situsServices(situs, facts)
  const keys = Object.keys(SITUS_SERVICES) as SitusService[]
  const toggleService = (k: SitusService, on: boolean) => {
    const next = on ? [...new Set([...services, k])] : services.filter((x) => x !== k)
    patch({ services: keys.filter((x) => next.includes(x)) })
  }
  return (
    <SectionCard icon={SparklesIcon} fold={{ invalid: Object.keys(fields).some((k) => k.startsWith("services")), filled: services.length > 0 }} title="Layanan" description="Centang layanan yang memang tersedia di gerai Anda.">
      <div className="flex flex-col gap-5">
        <AutoNote auto={situs.services === null} text="Terisi otomatis dari data gerai Anda. Centang atau lepas bila berbeda." onReset={() => patch({ services: null })} />
        <div className="grid gap-1 @sm:grid-cols-2">
          {keys.map((k) => (
            <CheckboxField key={k} id={`svc-${k}`} checked={services.includes(k)} onCheckedChange={(on) => toggleService(k, on)}>
              {SITUS_SERVICES[k]}
            </CheckboxField>
          ))}
        </div>
        {fields.services ? <FieldError>{fields.services}</FieldError> : null}

        <div className="divide-y divide-slate-100 border-t border-slate-100">
          <ToggleRow
            id="situs-couriers"
            title="Tampilkan logo ekspedisi"
            description="Menampilkan kurir yang sedang aktif di gerai Anda."
            checked={situs.showCouriers}
            onCheckedChange={(v) => patch({ showCouriers: v })}
          >
            <div className="mt-2"><LinkButton variant="outline" size="sm" to="/pengaturan/ekspedisi">Atur Ekspedisi Aktif</LinkButton></div>
          </ToggleRow>
          <ToggleRow
            id="situs-packing"
            title="Tampilkan harga packing"
            description="Menampilkan item packing aktif dari menu Packing & Biaya."
            checked={situs.showPacking}
            onCheckedChange={(v) => patch({ showPacking: v })}
          >
            <div className="mt-2 flex flex-col gap-2">
              {packing.length > 0 ? (
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700 tabular-nums">
                  {packing.map((p) => <li key={p.name}>{p.name}: <span className="font-semibold">{rp(p.priceIdr)}</span></li>)}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Belum ada item packing aktif.</p>
              )}
              <div><LinkButton variant="outline" size="sm" to="/pengaturan/packing">Atur Packing &amp; Biaya</LinkButton></div>
            </div>
          </ToggleRow>
        </div>
      </div>
    </SectionCard>
  )
}

export function InfoFaqSection({ situs, fields, patch, facts }: SectionProps & { facts: SitusFacts }) {
  // Editing one automatic question keeps the others: the whole list becomes the owner's.
  const faq = situsFaq(situs, facts)
  const [calOpen, setCalOpen] = useState(false)
  // After a delete the focus leaves the row: a second Enter must not remove the next question.
  const addRef = useRef<HTMLButtonElement>(null)
  const calRef = useRef<HTMLButtonElement>(null)
  // One question open at a time; one with a refused field stays open.
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const [now] = useState(() => Date.now())
  const today = localNow(situs.zone, now).date
  const maxDay = addYears(today, 1)
  const notice = situs.notice ?? { text: "", until: null }

  const setFaq = (i: number, p: Partial<{ q: string; a: string }>) => patch({ faq: faq.map((x, j) => (j === i ? { ...x, ...p } : x)) })
  const addFaq = (q = "") => {
    if (faq.length >= SITUS_LIMITS.faq) return
    patch({ faq: [...faq, { q, a: "" }] })
    setOpenFaq(faq.length)
  }

  return (
    <SectionCard icon={HelpCircleIcon} fold={{ invalid: Object.keys(fields).some((k) => k.startsWith("notice") || k.startsWith("faq")), filled: faq.length > 0 || situs.notice !== null }} title="Info & Tanya Jawab" description="Pengumuman sementara dan jawaban singkat atas pertanyaan yang sering muncul.">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <Field data-invalid={fields["notice.text"] ? true : undefined}>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="situs-notice">Pengumuman sementara</FieldLabel>
              <span className="text-xs text-muted-foreground tabular-nums">{notice.text.length}/{SITUS_LIMITS.notice}</span>
            </div>
            <Textarea
              id="situs-notice"
              rows={2}
              className="min-h-20"
              maxLength={SITUS_LIMITS.notice}
              value={notice.text}
              placeholder="Contoh: Libur Lebaran tanggal 31 Maret – 2 April"
              onChange={(e) => {
                const text = e.target.value
                patch({ notice: text || notice.until ? { text, until: notice.until } : null })
              }}
              aria-invalid={fields["notice.text"] ? true : undefined}
            />
            {fields["notice.text"] ? <FieldError>{fields["notice.text"]}</FieldError> : <FieldDescription>Muncul sebagai pita kuning di atas situs sampai tanggal berakhir.</FieldDescription>}
          </Field>

          <Field data-invalid={fields["notice.until"] ? true : undefined}>
            <FieldLabel>Tampil sampai</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                ref={calRef}
                aria-label={notice.until ? `Tampil sampai ${fmtDate(notice.until)}` : undefined}
                aria-expanded={calOpen}
                aria-invalid={fields["notice.until"] ? true : undefined}
                onClick={() => setCalOpen((o) => !o)}
              >
                <CalendarIcon aria-hidden /> {notice.until ? fmtDate(notice.until) : "Pilih tanggal berakhir"}
              </Button>
              {notice.until ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => patch({ notice: notice.text ? { text: notice.text, until: null } : null })}>
                  Hapus tanggal
                </Button>
              ) : null}
            </div>
            {calOpen ? (
              <div className="w-fit rounded-xl border border-slate-200 bg-white p-3">
                <Suspense fallback={<p className="text-xs text-muted-foreground">Memuat kalender…</p>}>
                  <DayCalendar
                    value={notice.until}
                    min={today}
                    max={maxDay}
                    today={today}
                    onPick={(day) => {
                      patch({ notice: { text: notice.text, until: day } })
                      setCalOpen(false)
                      calRef.current?.focus()
                    }}
                  />
                </Suspense>
              </div>
            ) : null}
            {fields["notice.until"] ? <FieldError>{fields["notice.until"]}</FieldError> : null}
          </Field>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-900">Tanya jawab ({faq.length}/{SITUS_LIMITS.faq})</span>
            <Button type="button" variant="outline" size="sm" className="aria-disabled:opacity-50" ref={addRef} aria-disabled={faq.length >= SITUS_LIMITS.faq || undefined} onClick={() => addFaq("")}>
              <MessageSquareTextIcon aria-hidden /> Tambah Pertanyaan
            </Button>
          </div>
          <AutoNote auto={situs.faq === null} text="Terisi otomatis. Ubah atau hapus bila jawabannya berbeda di gerai Anda." onReset={() => patch({ faq: null })} />
          {faq.length < SITUS_LIMITS.faq ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Pilih contoh pertanyaan untuk langsung diisi jawabannya:</span>
              <div className="flex flex-wrap gap-1.5">
                {FAQ_EXAMPLES.filter((q) => !faq.some((f) => f.q === q)).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => addFaq(q)}
                    className="min-h-11 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 transition-colors hover:border-primary/40 hover:bg-brand-tint hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-8"
                  >
                    + {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {faq.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {faq.map((item, i) => {
                const open = openFaq === i || Boolean(fields[`faq.${i}.q`] || fields[`faq.${i}.a`])
                return (
                <li key={i} className="rounded-xl bg-slate-50">
                  <h3>
                    <button type="button" aria-expanded={open} aria-controls={`faq-isi-${i}`} onClick={() => setOpenFaq(open ? null : i)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left outline-none transition-colors hover:bg-brand-tint focus-visible:ring-3 focus-visible:ring-ring/50">
                      <span className="min-w-0 flex-1 text-sm font-medium text-slate-900">{item.q || `Pertanyaan ${i + 1}`}</span>
                      {item.q && item.a ? null : <span className="shrink-0 text-xs font-medium text-warn">Belum lengkap</span>}
                      <ChevronDownIcon aria-hidden className={cn("size-4 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
                    </button>
                  </h3>
                  {open ? (
                  <div id={`faq-isi-${i}`} className="flex flex-col gap-3 px-3.5 pt-1 pb-3.5">
                  <Field data-invalid={fields[`faq.${i}.q`] ? true : undefined}>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor={`faq-q-${i}`}>Pertanyaan</FieldLabel>
                      <span className="text-xs text-muted-foreground tabular-nums">{item.q.length}/{SITUS_LIMITS.question}</span>
                    </div>
                    <Input id={`faq-q-${i}`} maxLength={SITUS_LIMITS.question} value={item.q} onChange={(e) => setFaq(i, { q: e.target.value })} aria-invalid={fields[`faq.${i}.q`] ? true : undefined} />
                    {fields[`faq.${i}.q`] ? <FieldError>{fields[`faq.${i}.q`]}</FieldError> : null}
                  </Field>
                  <Field data-invalid={fields[`faq.${i}.a`] ? true : undefined}>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor={`faq-a-${i}`}>Jawaban</FieldLabel>
                      <span className="text-xs text-muted-foreground tabular-nums">{item.a.length}/{SITUS_LIMITS.answer}</span>
                    </div>
                    <Textarea id={`faq-a-${i}`} rows={2} className="min-h-20" maxLength={SITUS_LIMITS.answer} value={item.a} placeholder="Tulis jawaban singkat dan jujur…" onChange={(e) => setFaq(i, { a: e.target.value })} aria-invalid={fields[`faq.${i}.a`] ? true : undefined} />
                    {fields[`faq.${i}.a`] ? <FieldError>{fields[`faq.${i}.a`]}</FieldError> : null}
                  </Field>
                  <div className="flex justify-end">
                    <Button type="button" variant="ghost" size="sm" className="text-danger hover:bg-danger-bg hover:text-danger" aria-label={`Hapus pertanyaan ${i + 1}`} onClick={() => { setOpenFaq(null); patch({ faq: faq.filter((_, j) => j !== i) }); addRef.current?.focus() }}>
                      <Trash2Icon aria-hidden /> Hapus
                    </Button>
                  </div>
                  </div>
                  ) : null}
                </li>
                )
              })}
            </ul>
          ) : null}
          {fields.faq ? <FieldError>{fields.faq}</FieldError> : null}
        </div>
      </div>
    </SectionCard>
  )
}

export function SosialSection({ situs, fields, patch }: SectionProps) {
  return (
    <SectionCard icon={Share2Icon} fold={{ invalid: Object.keys(fields).some((k) => k.startsWith("instagram") || k.startsWith("tiktok")), filled: Boolean(situs.instagram || situs.tiktok) }} title="Sosial" description="Opsional. Tampilkan akun media sosial gerai di bawah informasi lokasi.">
      <div className="grid gap-4 @sm:grid-cols-2">
        <Field data-invalid={fields.instagram ? true : undefined}>
          <FieldLabel htmlFor="situs-ig">Instagram</FieldLabel>
          <Input id="situs-ig" value={situs.instagram ?? ""} placeholder="@geraianda" autoCapitalize="none" spellCheck={false} onChange={(e) => patch({ instagram: e.target.value || null })} aria-invalid={fields.instagram ? true : undefined} />
          {fields.instagram ? <FieldError>{fields.instagram}</FieldError> : null}
        </Field>
        <Field data-invalid={fields.tiktok ? true : undefined}>
          <FieldLabel htmlFor="situs-tt">TikTok</FieldLabel>
          <Input id="situs-tt" value={situs.tiktok ?? ""} placeholder="@geraianda" autoCapitalize="none" spellCheck={false} onChange={(e) => patch({ tiktok: e.target.value || null })} aria-invalid={fields.tiktok ? true : undefined} />
          {fields.tiktok ? <FieldError>{fields.tiktok}</FieldError> : null}
        </Field>
      </div>
    </SectionCard>
  )
}

/** The gerai on the public map of GeraiExpress (DEC-416); on until switched off. */
export function DirectorySection({ situs, patch }: Pick<SectionProps, "situs" | "patch">) {
  return (
    <SectionCard icon={MapPinnedIcon} title="Gerai Terdekat" description="Peta di geraimitra.com tempat pelanggan mencari gerai.">
      <ToggleRow
        id="situs-listed"
        title="Tampilkan gerai saya"
        description="Yang tampil: nama gerai, alamat, dan tautan ke situs Anda. Nomor WhatsApp tidak ditampilkan."
        checked={situs.listed}
        onCheckedChange={(v) => patch({ listed: v })}
      />
    </SectionCard>
  )
}

export function BookingSection({
  situs,
  patch,
  blocked,
  unblocking,
  unblockErr,
  onUnblock,
}: Pick<SectionProps, "situs" | "patch"> & {
  blocked: BlockedNumber[]
  unblocking: string | null
  unblockErr: string | null
  onUnblock: (id: string) => void
}) {
  return (
    <SectionCard icon={ShieldBanIcon} fold={{ invalid: false, filled: false }} title="Kirim dari Rumah" description="Atur penerimaan kode QR dari pelanggan dan daftar nomor yang diblokir.">
      <div className="flex flex-col gap-5">
        <ToggleRow
          id="situs-booking"
          title="Terima Kirim dari Rumah"
          description="Pelanggan mengisi alamat sendiri dan membawa kode QR ke gerai. Siapa pun bisa mengisinya, jadi nyalakan hanya jika Anda memakainya."
          checked={situs.booking}
          onCheckedChange={(v) => patch({ booking: v })}
        />

        <div className="rounded-xl bg-slate-50 p-3.5 text-sm">
          <p className="font-medium text-slate-900">Batas otomatis agar tidak disalahgunakan</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
            <li>Nomor baru boleh punya maksimal {BOOKING_LIMITS.newNumber} kode QR aktif sekaligus.</li>
            <li>Pelanggan yang sudah pernah kirim di gerai ini boleh sampai {BOOKING_LIMITS.knownNumber} kode aktif.</li>
            <li>Nomor yang membiarkan {BOOKING_LIMITS.missedCount} kode hangus dalam {BOOKING_LIMITS.missedDays} hari dibatasi {BOOKING_LIMITS.afterMissed} kode aktif.</li>
            <li>Satu gerai menerima maksimal {BOOKING_LIMITS.newNumbersPerGerai} nomor baru yang masih aktif.</li>
            <li>Nomor yang ditandai spam di Kiriman tidak bisa memesan online selama {BOOKING_LIMITS.blockedDays} hari, tetapi tetap bisa datang ke loket.</li>
          </ul>
        </div>

        <div className="flex flex-col gap-2.5 border-t border-slate-100 pt-4">
          <p className="text-sm font-medium text-slate-900">Nomor diblokir ({blocked.length})</p>
          {unblockErr ? <FormAlert>{unblockErr}</FormAlert> : null}
          {blocked.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada nomor yang diblokir.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {blocked.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-mono font-medium text-slate-900">{b.phone}</p>
                    <p className="text-xs text-muted-foreground">Sampai {fmtUntil(b.until)}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" disabled={unblocking === b.id} onClick={() => onUnblock(b.id)}>
                    {unblocking === b.id ? "Membuka…" : "Buka Blokir"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SectionCard>
  )
}
