import type { ChangeEvent } from "react"
import { id as idLocale } from "react-day-picker/locale"
import type { DateRange, DropdownProps } from "react-day-picker"
import { Calendar } from "../ui/calendar"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../ui/select"

// The shared Calendar unfolded in place under its field (DEC-260, DEC-265: no second layer, no platform date input).
// Days are `YYYY-MM-DD` keys. Load this module lazily: it brings react-day-picker with it.
const toDate = (day: string) => new Date(`${day}T00:00:00`)
const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
// 44 px days on a phone (inside a card on a padded page), 36 px on a desk.
const SIZE = "bg-transparent p-0 max-md:w-full [--cell-size:min(2.75rem,calc((100vw-4rem-2px)/7))] md:[--cell-size:2.25rem]"

/** Month and year choice as the shared Select instead of the platform list that DayPicker draws. */
function PartSelect({ options = [], value, onChange, disabled, "aria-label": label }: DropdownProps) {
  const items = options.map((o) => ({ value: String(o.value), label: o.label, disabled: o.disabled }))
  return (
    <Select items={items} value={String(value)} disabled={disabled} onValueChange={(v) => onChange?.({ target: { value: String(v) } } as ChangeEvent<HTMLSelectElement>)}>
      {/* `relative`: the month arrows lie over the whole caption row, so the fields must paint above them. */}
      <SelectTrigger aria-label={label} className="relative min-w-20 tabular-nums"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((o) => <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** One day, with month and year choice, between `min` and `max` (both included). */
export function DayCalendar({ value, min, max, today = max, onPick }: { value: string | null; min: string; max: string; today?: string; onPick: (day: string) => void }) {
  return (
    <Calendar
      mode="single"
      autoFocus
      locale={idLocale}
      weekStartsOn={1}
      captionLayout="dropdown"
      components={{ Dropdown: PartSelect }}
      startMonth={toDate(min)}
      endMonth={toDate(max)}
      defaultMonth={toDate(value ?? today)}
      selected={value ? toDate(value) : undefined}
      today={toDate(today)}
      disabled={[{ before: toDate(min) }, { after: toDate(max) }]}
      // The pressed day, also when it is the selected one (the library would clear that).
      onSelect={(_d, day) => onPick(toDay(day))}
      className={SIZE}
    />
  )
}

/** A range of days up to `max`. The caller keeps the draft; a press on a finished range starts a new one. */
export function RangeCalendar({ from, to, max, onChange }: { from: string | null; to: string | null; max: string; onChange: (from: string, to: string | null) => void }) {
  const range: DateRange | undefined = from ? { from: toDate(from), to: to ? toDate(to) : undefined } : undefined
  return (
    <Calendar
      mode="range"
      autoFocus
      locale={idLocale}
      weekStartsOn={1}
      defaultMonth={toDate(to ?? from ?? max)}
      selected={range}
      today={toDate(max)}
      disabled={{ after: toDate(max) }}
      onSelect={(_r, pressed, m) => {
        if (m.disabled) return
        const day = toDay(pressed)
        if (!from || to) onChange(day, null)
        else if (day < from) onChange(day, from)
        else onChange(from, day)
      }}
      className={SIZE}
    />
  )
}
