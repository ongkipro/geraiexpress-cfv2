import { useCallback, useEffect, useRef, useState } from "react"
import { CalendarClockIcon, TruckIcon } from "lucide-react"
import { cn } from "cn"
import { Skeleton } from "../../../components/ui/skeleton"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../../components/ui/select"
import { Switch } from "../../../components/ui/switch"
import { api, ApiError } from "../../../lib/api"
import { ChoiceGroup, EmptyState, SectionCard } from "../../../components/admin/page"
import { Button } from "../../../components/ui/button"
import { CourierLogo } from "../../../components/admin/courier-logo"
import { ErrorState } from "../../../shell/states"
import { useWorkspace } from "../../../shell/workspace"
import { readSettingsCache, SettingsLayout, writeSettingsCache } from "../index/shared"
import { toast } from "sonner"
import { rp } from "../../kasir/quote-panel"

// Pengaturan › Ekspedisi Aktif (TASK-206, DEC-223, visual 08 §2): one full-row switch per courier that saves at once
// with a short confirmation, plus the pickup mode where the courier offers a choice.
type PickupMode = "scheduled_pickup" | "drop_off_only"
interface CourierRow {
  courierCode: string
  name: string
  enabled: boolean
  pickupMode: PickupMode
  pickupOptions: PickupMode[]
  services: Array<{ serviceCode: string; name: string; serviceClass: "regular" | "cargo"; cod: boolean; discount: { assignedBps: number; observedBps: number | null; flatDiscountIdr?: number | null; offered?: boolean | null; state: "belum_diterapkan" | "sesuai" | "selisih" } | null }>
  note: string | null
}

/**
 * Discount line for the gerai owner (TASK-739): what the gerai's own Mengantar account gets now, the partner target,
 * and a plain status. A lower account discount is "menunggu penyesuaian", never an error: the partner rate is applied
 * by Mengantar's team, and costs always use the lower of the two.
 */
export function discountText(d: { assignedBps: number; observedBps: number | null; offered?: boolean | null; state: string }): { text: string; done: boolean } {
  // Nothing to wait for: the courier does not serve the pickup point.
  if (d.offered === false) return { text: "tidak dilayani di titik jemput Anda", done: true }
  const target = `target mitra ${pct(d.assignedBps)}`
  if (d.state === "sesuai") return { text: `diskon ${pct(d.observedBps ?? d.assignedBps)} · sesuai`, done: true }
  if (d.observedBps === null) return { text: `${target} · menunggu penyesuaian`, done: false }
  // A promo can put the account above the target: nothing to wait for.
  if (d.observedBps >= d.assignedBps) return { text: `diskon akun ${pct(d.observedBps)} · ${target}`, done: true }
  return { text: `diskon akun ${pct(d.observedBps)} · ${target} · menunggu penyesuaian`, done: false }
}
const pct = (bps: number) => `${(bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`

const HOURS = [{ value: "", label: "Secepatnya" }, ...Array.from({ length: 9 }, (_, i) => ({ value: String(10 + i), label: `${10 + i}.00 WIB` }))]

/** `Jam jemput utama`: saves at once, like the switches below it. */
function PickupHour({ value, onSaved }: { value: number | null; onSaved: (hour: number | null) => void }) {
  const [saving, setSaving] = useState(false)
  async function save(v: string) {
    const hour = v ? Number(v) : null
    if (hour === value) return
    setSaving(true)
    try {
      onSaved((await api<{ pickupHour: number | null }>("/settings/pickup-hour", { body: { hour } })).pickupHour)
      toast.success(hour === null ? "Jam jemput utama: secepatnya" : `Jam jemput utama: ${hour}.00 WIB`)
    } catch (e) {
      toast.error(e instanceof ApiError && e.status ? e.body.message : "Gagal menyimpan. Coba lagi.")
    } finally {
      setSaving(false)
    }
  }
  return (
    <SectionCard icon={CalendarClockIcon} title="Jam jemput utama" description="Dipakai bila kiriman dibuat minimal 2 jam sebelumnya. Bila tidak, dipakai jadwal terdekat berikutnya. Kurir belum tentu datang tepat pada jam itu.">
      <Select items={HOURS} value={value === null ? "" : String(value)} onValueChange={(v) => void save(v ?? "")} disabled={saving}>
        <SelectTrigger aria-label="Jam jemput utama" className="w-full tabular-nums sm:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {HOURS.map((h) => <SelectItem key={h.value || "secepatnya"} value={h.value} className="tabular-nums">{h.label}</SelectItem>)}
          </SelectGroup>
        </SelectContent>
      </Select>
    </SectionCard>
  )
}

const MODE_LABEL: Record<PickupMode, string> = { scheduled_pickup: "Dijemput kurir", drop_off_only: "Antar ke agen" }

/**
 * Service pill label (DEC-240): a courier can hold several regular services (J&T Express + J&T ECO, SAP Express + SAP
 * Lite), so "Reguler" alone is ambiguous. The courier's own regular service is `Reguler`; any other regular service
 * shows its catalog name without the courier prefix (`ECO`, `Lite`); cargo is `Cargo`.
 */
export function serviceLabel(r: Pick<CourierRow, "name" | "courierCode">, s: CourierRow["services"][number]): string {
  if (s.serviceClass === "cargo") return "Kargo"
  if (s.serviceCode === r.courierCode) return "Reguler"
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const short = s.name.replace(new RegExp(`^(${esc(r.name)}|${esc(r.name.split(" ")[0]!)})\\s*`, "i"), "").trim()
  return short && !/^reguler$/i.test(short) ? short : "Reguler"
}

export function PengaturanEkspedisiPage() {
  const w = useWorkspace()
  const cacheKey = `couriers:${w.tenant.id}`
  const [rows, setRows] = useState<CourierRow[] | null>(() => readSettingsCache<CourierRow[]>(cacheKey))
  const [hour, setHour] = useState<number | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [pendingCodes, setPendingCodes] = useState<Set<string>>(() => new Set())
  const gen = useRef(0)

  const load = useCallback(() => {
    const mine = ++gen.current
    api<{ items: CourierRow[]; pickupHour: number | null }>("/settings/couriers")
      .then((d) => {
        if (mine !== gen.current) return
        writeSettingsCache(cacheKey, d.items)
        setError(null)
        setRows(d.items)
        setHour(d.pickupHour)
      })
      .catch((e) => {
        if (mine !== gen.current) return
        if (e instanceof ApiError && e.status === 401) window.location.assign("/masuk")
        else if (!readSettingsCache<CourierRow[]>(cacheKey)) setError(e instanceof ApiError ? e.body.message : "Daftar ekspedisi tidak dapat dimuat.")
      })
  }, [cacheKey])
  useEffect(() => {
    load()
    const g = gen
    return () => { g.current++ }
  }, [load])

  // DEC-236: one toast system (shadcn Sonner in the shell), announced politely to screen readers.
  const show = (text: string, tone: "safe" | "danger" = "safe") => void (tone === "safe" ? toast.success(text) : toast.error(text))

  async function update(row: CourierRow, patch: { enabled?: boolean; pickupMode?: PickupMode }) {
    setPendingCodes((prev) => { const n = new Set(prev); n.add(row.courierCode); return n })
    try {
      const next = await api<CourierRow>(`/settings/couriers/${encodeURIComponent(row.courierCode)}`, { body: patch })
      gen.current++
      setRows((rs) => {
        // The update answer has no discount lines (read-only, owner view): keep the ones already shown.
        const keep = (r: CourierRow): CourierRow => ({ ...next, services: next.services.map((s) => ({ ...s, discount: s.discount ?? r.services.find((x) => x.serviceCode === s.serviceCode)?.discount ?? null })) })
        const updated = rs?.map((r) => (r.courierCode === next.courierCode ? keep(r) : r)) ?? null
        if (updated) writeSettingsCache(cacheKey, updated)
        return updated
      })
      if (patch.enabled !== undefined) show(`${next.name} ${next.enabled ? "diaktifkan" : "dinonaktifkan"}`)
      else show(`${next.name}: ${MODE_LABEL[next.pickupMode].toLowerCase()}`)
    } catch (e) {
      show(e instanceof ApiError ? e.body.message : "Gagal menyimpan. Coba lagi.", "danger")
    } finally {
      setPendingCodes((prev) => { const n = new Set(prev); n.delete(row.courierCode); return n })
    }
  }

  const active = rows?.filter((r) => r.enabled).length ?? 0
  const waiting = rows?.some((r) => r.services.some((s) => s.discount && !discountText(s.discount).done))

  return (
    <SettingsLayout title="Ekspedisi Aktif" description={`Ekspedisi yang tampil di kasir dan situs gerai. Diskon menjadi laba gerai.${waiting ? " Diskon mitra diterapkan bertahap oleh tim Mengantar." : ""}`}>
      {error ? <ErrorState message={error} onRetry={load} /> : null}
      {!rows && !error ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Memuat ekspedisi">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : null}

      {/* Shown once read: a cached list never shows an hour that may be old. */}
      {hour !== undefined ? <PickupHour value={hour} onSaved={(h) => { gen.current++; setHour(h) }} /> : rows && !error ? <Skeleton className="h-32 w-full" /> : null}
      {rows ? (
        <SectionCard icon={TruckIcon} title="Daftar ekspedisi" description={<span className="tabular-nums">{active} dari {rows.length} aktif</span>} flush>
          {rows.length === 0 ? (
            <EmptyState
              icon={TruckIcon}
              title="Belum ada ekspedisi tersedia"
              body="Daftar ekspedisi akan muncul setelah berhasil dimuat."
              action={<Button type="button" variant="outline" onClick={load}>Muat Ulang</Button>}
            />
          ) : (
          // The row follows the width of the list, not of the screen: beside the rail, or with large text, it is narrow.
          <ul className="@container divide-y divide-slate-100">
            {rows.map((r) => {
              const id = `kurir-${r.courierCode}`
              return (
                <li key={r.courierCode} className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 px-4 py-3.5 md:px-5 @[40rem]:grid-cols-[minmax(0,1fr)_auto_auto]", !r.enabled && "bg-slate-50/60")}>
                  <div className="contents @[40rem]:flex @[40rem]:min-w-0 @[40rem]:items-start @[40rem]:gap-3">
                    <div className="flex min-w-0 items-center gap-3 @[40rem]:shrink-0 @[40rem]:items-start">
                      <CourierLogo code={r.courierCode} name={r.name} decorative className={cn(!r.enabled && "opacity-60")} />
                      <span className={cn("truncate text-sm font-semibold text-slate-950 @[40rem]:hidden", !r.enabled && "text-muted-foreground")}>{r.name}</span>
                    </div>
                    <div className="order-1 col-span-2 flex min-w-0 flex-col gap-1.5 @[40rem]:col-span-1 @[40rem]:flex-1">
                      <span className={cn("hidden text-sm font-semibold text-slate-950 @[40rem]:block", !r.enabled && "text-muted-foreground")}>{r.name}</span>
                      <span className="flex flex-wrap gap-1.5">
                        {r.services.map((s) => (
                          <span key={s.serviceCode} className="inline-block rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs leading-5 text-slate-700">
                            <span className="font-medium">{serviceLabel(r, s)}</span>
                            {s.cod ? <span className="text-muted-foreground"> · COD</span> : null}
                            {s.discount ? <span className={cn("tabular-nums", discountText(s.discount).done && s.discount.offered !== false ? "text-safe" : "text-muted-foreground")}> · {discountText(s.discount).text}</span> : null}
                            {typeof s.discount?.flatDiscountIdr === "number" ? <span className="text-muted-foreground tabular-nums"> · tarif flat potong {rp(s.discount.flatDiscountIdr)}</span> : null}
                          </span>
                        ))}
                      </span>
                      {/* `Dijemput kurir` stands beside it when that is the only choice. */}
                      {r.note && r.enabled && !(r.pickupOptions.length === 1 && /selalu dijemput/.test(r.note)) ? <span className="text-xs text-muted-foreground">{r.note}</span> : null}
                    </div>
                  </div>
                  {/* Narrow list: switch on the title row, pickup choice below; from 40rem: one row. */}
                  <div className="order-last col-span-2 flex items-center @[40rem]:order-none @[40rem]:col-span-1 @[40rem]:justify-end">
                    {r.enabled && r.pickupOptions.length > 1 ? (
                      <ChoiceGroup
                        label={`Penjemputan ${r.name}`}
                        layout="segmented"
                        className="w-full sm:w-auto"
                        value={r.pickupMode}
                        onValueChange={(m) => r.pickupMode !== m && update(r, { pickupMode: m })}
                        choices={r.pickupOptions.map((m) => ({ value: m, label: MODE_LABEL[m], disabled: pendingCodes.has(r.courierCode) }))}
                      />
                    ) : r.enabled ? (
                      // In a narrow list this sits on the pickup-choice line of the other rows: same frame, one fixed option.
                      <span className="text-xs text-muted-foreground @max-[40rem]:inline-flex @max-[40rem]:min-h-12.5 @max-[40rem]:items-center md:@max-[40rem]:min-h-9.5 @max-[40rem]:rounded-lg @max-[40rem]:border @max-[40rem]:border-slate-200 @max-[40rem]:bg-slate-100/80 @max-[40rem]:px-3.5 @max-[40rem]:text-sm @max-[40rem]:font-medium @max-[40rem]:text-slate-600">{MODE_LABEL[r.pickupMode]}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Nonaktif</span>
                    )}
                  </div>
                  {/* The label is the ≥ 44 px hit area around the 28 px switch (phones). */}
                  <label htmlFor={id} className="-m-2 flex min-h-11 min-w-11 cursor-pointer items-center justify-center p-2 sm:pt-2">
                    <Switch id={id} checked={r.enabled} disabled={pendingCodes.has(r.courierCode)} onCheckedChange={(v) => update(r, { enabled: v })} aria-label={`Aktifkan ${r.name}`} />
                  </label>
                </li>
              )
            })}
          </ul>
          )}
        </SectionCard>
      ) : null}
    </SettingsLayout>
  )
}
