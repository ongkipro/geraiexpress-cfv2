import { useRef, useState } from "react"
import { CalendarIcon, CheckIcon, ChevronDownIcon } from "lucide-react"
import { id as idLocale } from "react-day-picker/locale"
import type { DateRange } from "react-day-picker"
import { PRESETS, rangeLabel, resolveCustom, resolvePreset, wibDay, type Period, type Preset } from "@gx/domain/period"
import { Button } from "../ui/button"
import { Calendar } from "../ui/calendar"
import { Field, FieldError, FieldLabel } from "../ui/field"
import { Input } from "../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../ui/select"
import { sanitizeDateDmy } from "../../lib/input"
import { useIsMobile, useIsTablet } from "../../hooks/use-mobile"

// `PeriodFilter` (DEC-221, visual 08 §1): WIB presets apply at once; a custom range needs `Terapkan`. Desktop =
// popover with preset list + two-month calendar (one month on tablets, where enlarged text left no room for two). Phone (DEC-265, TASK-737) = the shadcn `Select` of the seven presets
// (each with its dates) plus `Tanggal tertentu…`, which unfolds a one-month range `Calendar` in place with `Terapkan`
// (no second layer, no platform date input). No future days, max 180 days. The caller owns URL state (`?periode=` or `?dari=&sampai=`).
const toDate = (day: string) => new Date(`${day}T00:00:00`)
const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
// Two months show the previous and the current month (future days are disabled).
const prevMonthStart = (day: string) => {
  const d = toDate(day)
  return new Date(d.getFullYear(), d.getMonth() - 1, 1)
}
const toInput = (day: string) => day.split("-").reverse().join("/")
const fromInput = (s: string) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim())
  return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : null
}

export function triggerLabel(p: Period): string {
  const preset = PRESETS.find((x) => x.id === p.preset)
  return preset ? `${preset.label} · ${rangeLabel(p)}` : rangeLabel(p)
}

// A press on a finished range starts a new one (the library would move the nearer end instead, which reads as a jump).
const nextRange = (r: DateRange | undefined, d: Date): DateRange => (!r?.from || r.to ? { from: d, to: undefined } : d < r.from ? { from: d, to: r.from } : { from: r.from, to: d })

/** `Semua waktu` for lists that can run without a period; while active, `value` only seeds the calendar. */
type AllTime = { active: boolean; onPick: () => void }
const ALL_TIME = "Semua waktu"

export function PeriodFilter({ value, onChange, allTime }: { value: Period; onChange: (p: Period) => void; allTime?: AllTime }) {
  const mobile = useIsMobile()
  const tablet = useIsTablet()
  const [open, setOpen] = useState(false)
  const preset = PRESETS.find((x) => x.id === value.preset)
  const aria = allTime?.active ? `Periode: ${ALL_TIME}` : `Periode: ${preset ? `${preset.label}, ` : ""}${rangeLabel(value, true)}`
  const trigger = (onClick?: () => void) => (
    <Button type="button" variant="outline" aria-label={aria} onClick={onClick} className="h-11 max-w-full min-w-0 shrink justify-between gap-2 px-3 text-base font-medium md:h-9 md:text-sm">
      <CalendarIcon aria-hidden /> <span className="truncate tabular-nums">{allTime?.active ? ALL_TIME : triggerLabel(value)}</span> <ChevronDownIcon aria-hidden />
    </Button>
  )
  const pick = (p: Period) => {
    onChange(p)
    setOpen(false)
  }
  if (mobile) return <PhonePeriod value={value} onChange={onChange} label={aria} allTime={allTime} />
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger()} />
      <PopoverContent align="end" className="w-auto max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl p-0">
        <Body value={value} allTime={allTime ? { active: allTime.active, onPick: () => { allTime.onPick(); setOpen(false) } } : undefined} onPick={pick} onCancel={() => setOpen(false)} months={tablet ? 1 : 2} />
      </PopoverContent>
    </Popover>
  )
}

function PhonePeriod({ value, onChange, label, allTime }: { value: Period; onChange: (p: Period) => void; label: string; allTime?: AllTime }) {
  // Read again when the list opens: the page may have been open since yesterday.
  const [now, setNow] = useState(() => Date.now())
  const today = wibDay(now)
  const rangeOf = (p: Period): DateRange => ({ from: toDate(p.from), to: toDate(p.to) })
  // The calendar is a draft: open only while dates are being chosen, closed again by `Terapkan` (owner 2026-12-09:
  // it stayed open under the field after applying and stacked with the list).
  const [custom, setCustom] = useState(false)
  // Terapkan unmounts the calendar it sits in: focus moves to the field, whose name reads the applied period.
  const fieldRef = useRef<HTMLButtonElement>(null)
  const [range, setRange] = useState<DateRange | undefined>(rangeOf(value))
  // Controlled: Back to an older range shows that range's month, not the one last browsed.
  const [month, setMonth] = useState(toDate(value.to))
  const [error, setError] = useState<string | null>(null)
  // Any change of the applied period (a preset, `Terapkan`, Back, a link) resets the draft to it.
  const keyOf = (p: Period) => p.preset ?? `${p.from}_${p.to}`
  const all = allTime?.active === true
  const applied = all ? "all" : keyOf(value)
  const [seen, setSeen] = useState(applied)
  if (applied !== seen) {
    setSeen(applied)
    setCustom(false)
    setRange(rangeOf(value))
    setMonth(toDate(value.to))
    setError(null)
  }
  const pickDay = (d: Date) => {
    setError(null)
    setRange((r) => nextRange(r, d))
  }
  const from = range?.from ? toDay(range.from) : null
  const to = range?.to ? toDay(range.to) : from
  function applyRange() {
    if (!from || !to) return
    const r = resolveCustom(from, to, now)
    if (!r.ok) return setError(r.message)
    setError(null)
    // The draft becomes what was applied (one tapped day is a one-day range), also when that is the range already
    // applied: then nothing navigates and the list keeps its page.
    setRange(rangeOf(r.period))
    setMonth(toDate(r.period.to))
    fieldRef.current?.focus()
    setCustom(false)
    if (keyOf(r.period) !== applied) onChange(r.period)
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <Select
        // An applied custom range is `applied`, not `custom`, so choosing `Tanggal tertentu…` again reopens the calendar.
        value={custom ? "custom" : all ? "all" : (value.preset ?? "applied")}
        // The list and the calendar are never open together: opening the list closes the draft.
        onOpenChange={(o) => {
          if (!o) return
          setNow(Date.now())
          setCustom(false)
          setRange(rangeOf(value))
          setMonth(toDate(value.to))
          setError(null)
        }}
        onValueChange={(v) => {
          setError(null)
          if (v === "custom") return setCustom(true)
          if (!v || v === "applied") return
          setCustom(false)
          // Back to the preset that is still applied: only the draft closes (no navigation, the list keeps its page).
          if (v === (all ? "all" : value.preset)) {
            setRange(rangeOf(value))
            setMonth(toDate(value.to))
            return
          }
          if (v === "all") return allTime?.onPick()
          onChange(resolvePreset(v as Preset, now))
        }}
      >
        {/* While a draft is open over a preset the field shows `Tanggal tertentu…`: its name says the same. */}
        <SelectTrigger ref={fieldRef} aria-label={custom ? "Periode: Tanggal tertentu, belum diterapkan" : label} className="w-full font-medium whitespace-normal tabular-nums data-[size=default]:h-auto data-[size=default]:min-h-11 *:data-[slot=select-value]:line-clamp-none">
          <CalendarIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <SelectValue className="min-w-0 text-left">
            {(v: string) => {
              const p = PRESETS.find((x) => x.id === v)
              return p ? `${p.label} · ${rangeLabel(p.id === value.preset ? value : resolvePreset(p.id, now))}` : v === "custom" ? "Tanggal tertentu…" : v === "all" ? ALL_TIME : rangeLabel(value)
            }}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {allTime ? <SelectItem value="all">{ALL_TIME}</SelectItem> : null}
            {PRESETS.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {/* The dates drop under the name when both do not fit one line (360 px, large text, a range across years). */}
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2">
                  <span>{p.label}</span>
                  <span className="text-sm font-normal text-muted-foreground tabular-nums">{rangeLabel(resolvePreset(p.id, now))}</span>
                </span>
              </SelectItem>
            ))}
            <SelectItem value="custom">Tanggal tertentu…</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      {custom ? (
        // In place under the field (DEC-260: no second layer): one month, 44 px days, `Terapkan` like the desktop popover.
        // `onSelect` makes the highlight ours (without it the library keeps its own range). `today` is the WIB day (the
        // device may be in another zone). A day is 2.75rem but never wider than a seventh of the screen less the page
        // padding; the block is one card with a hairline edge and no side padding, so that seven 44 px days still fit a
        // 360 px phone at `Ukuran Teks` 125%. (Not a container query: a size container has no intrinsic width and the header row shrinks it.)
        <div data-period-range className="flex flex-col overflow-hidden rounded-xl border bg-card">
          <Calendar mode="range" locale={idLocale} weekStartsOn={1} selected={range} onSelect={(_r, d, m) => { if (!m.disabled) pickDay(d) }} month={month} onMonthChange={setMonth} today={toDate(today)} disabled={{ after: toDate(today) }} className="w-full p-0 [--cell-size:min(2.75rem,calc((100vw-2rem-2px)/7))]" />
          <div className="flex items-center justify-between gap-2 border-t p-3">
            <p aria-live="polite" className="min-w-0 text-sm text-muted-foreground tabular-nums">{!from || !to ? "Pilih tanggal awal" : range?.to ? rangeLabel({ from, to }) : `${rangeLabel({ from, to })} · pilih tanggal akhir`}</p>
            <Button type="button" className="h-11 shrink-0 px-4 text-base" disabled={!from} onClick={applyRange}>Terapkan</Button>
          </div>
          {error ? <div className="px-3 pb-3"><FieldError>{error}</FieldError></div> : null}
        </div>
      ) : null}
    </div>
  )
}

function Body({ value, onPick, onCancel, months, allTime }: { allTime?: AllTime; value: Period; onPick: (p: Period) => void; onCancel: () => void; months: 1 | 2 }) {
  const [now] = useState(() => Date.now())
  const today = wibDay(now)
  const [range, setRange] = useState<DateRange | undefined>({ from: toDate(value.from), to: toDate(value.to) })
  const [dari, setDari] = useState(toInput(value.from))
  const [sampai, setSampai] = useState(toInput(value.to))
  const [error, setError] = useState<string | null>(null)
  const choosePreset = (id: Preset) => onPick(resolvePreset(id, now))
  const pickDay = (d: Date) => {
    const r = nextRange(range, d)
    setRange(r)
    setError(null)
    setDari(toInput(toDay(r.from!)))
    setSampai(toInput(toDay(r.to ?? r.from!)))
  }
  /** Typed dates move the marked range with them. */
  const typed = (a: string, b: string) => {
    setDari(a)
    setSampai(b)
    setError(null)
    const [x, y] = [fromInput(a), fromInput(b)]
    if (x && y && x <= y) setRange({ from: toDate(x), to: toDate(y) })
  }
  const apply = () => {
    const a = fromInput(dari)
    const b = fromInput(sampai)
    if (!a || !b) return setError("Tanggal tidak valid")
    const r = resolveCustom(a, b, now)
    if (!r.ok) return setError(r.message)
    onPick(r.period)
  }
  const presetRow = (key: string, label: string, active: boolean, onClick: () => void) => (
    <button key={key} type="button" aria-pressed={active} onClick={onClick} className={`flex h-9 items-center justify-between gap-2 rounded-lg px-3 text-left text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${active ? "bg-primary font-medium text-white" : "text-slate-700 hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong"}`}>
      {label}
      {active ? <CheckIcon aria-hidden className="size-4" /> : null}
    </button>
  )
  const presetList = (
    <div className="flex w-44 shrink-0 flex-col gap-0.5 bg-slate-50 p-2">
      <p className="px-3 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">Periode (WIB)</p>
      {allTime ? presetRow("all", ALL_TIME, allTime.active, allTime.onPick) : null}
      {PRESETS.map((p) => presetRow(p.id, p.label, !allTime?.active && value.preset === p.id, () => choosePreset(p.id)))}
    </div>
  )
  const field = (id: string, label: string, v: string, set: (v: string) => void) => (
    <Field className="w-30 gap-1">
      <FieldLabel htmlFor={id} className="text-xs text-muted-foreground">{label}</FieldLabel>
      <Input id={id} value={v} inputMode="numeric" maxLength={10} placeholder="dd/mm/yyyy" className="tabular-nums" onChange={(e) => set(sanitizeDateDmy(e.target.value))} />
    </Field>
  )
  const custom = (
    // 36 px days (fixed: the shared Calendar stretches `w-full` cells to the column), only the days of each month, and
    // room for six weeks, so the footer stands still while months change.
    <div className="flex min-w-0 flex-col">
      <Calendar mode="range" numberOfMonths={months} showOutsideDays={false} locale={idLocale} weekStartsOn={1} selected={range} onSelect={(_r, d, m) => { if (!m.disabled) pickDay(d) }} defaultMonth={months === 1 ? toDate(value.to) : prevMonthStart(value.to)} today={toDate(today)} disabled={{ after: toDate(today) }} className="min-h-[21rem] p-4 [--cell-size:2.25rem] [&_.rdp-day]:size-(--cell-size) [&_.rdp-day]:flex-none [&_.rdp-day_button]:text-sm [&_.rdp-month]:w-auto [&_.rdp-months]:gap-6 [&_.rdp-week]:mt-1 [&_.rdp-weekday]:w-(--cell-size) [&_.rdp-weekday]:flex-none [&_.rdp-weekday]:text-xs" />
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-200/70 px-4 py-3">
        <div className="flex items-end gap-2">
          {field("periode-dari", "Dari", dari, (v) => typed(v, sampai))}
          {field("periode-sampai", "Sampai", sampai, (v) => typed(dari, v))}
          <p aria-live="polite" className="flex h-9 items-center text-sm whitespace-nowrap text-muted-foreground tabular-nums">{range?.from && !range.to ? "Pilih tanggal akhir" : null}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" onClick={onCancel}>Batal</Button>
          <Button onClick={apply}>Terapkan</Button>
        </div>
      </div>
      {error ? <div className="px-4 pb-3"><FieldError>{error}</FieldError></div> : null}
    </div>
  )
  return (
    <div className="flex">
      {presetList}
      {custom}
    </div>
  )
}
