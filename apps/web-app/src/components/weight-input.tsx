import { useEffect, useId, useRef, useState } from "react"
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group"
import { Button } from "./ui/button"
import { parseWeight, sanitizeDecimal, weightUnitFix } from "../lib/input"

// DEC-215: integer grams, default 1000, `[ gram ● | kg ]` with live conversion and unit-mistake guards.
const fmtForUnit = (g: number, u: "gram" | "kg") => (u === "gram" ? String(g) : String(g / 1000).replace(".", ","))

export function WeightInput({ gram, onChange, error }: { gram: number; onChange: (g: number) => void; error?: string }) {
  const id = useId()
  const [unit, setUnit] = useState<"gram" | "kg">("gram")
  const [text, setText] = useState(String(gram))
  const lastEmitted = useRef(gram)
  // Sync external gram changes (e.g. QR pre-booking claim or reset) without fighting the operator's in-progress text.
  useEffect(() => {
    if (gram !== lastEmitted.current) {
      lastEmitted.current = gram
      setText(gram > 0 ? fmtForUnit(gram, unit) : "")
    }
  }, [gram, unit])
  const parsed = parseWeight(text, unit)
  const displayNum = unit === "gram" ? parsed : parsed / 1000
  const warn = parsed > 0 ? (unit === "gram" && displayNum < 10 ? "Berat kurang dari 10 gram. Maksudnya kilogram?" : unit === "kg" && displayNum >= 100 ? "Berat 100 kg atau lebih. Maksudnya gram?" : null) : null
  const hint = warn ?? (unit === "kg" && gram > 0 ? `= ${gram.toLocaleString("id-ID")} g` : null)
  const fix = weightUnitFix(text, unit)
  function set(v: string, u = unit) {
    setText(v)
    // Sol R1-2: an empty, non-numeric or zero entry is reported as 0 g, so the form drops its quote and selection
    // instead of keeping the last valid weight behind a field the operator has cleared.
    const next = parseWeight(v, u)
    lastEmitted.current = next
    onChange(next)
  }
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>Berat paket</FieldLabel>
      <div className="flex flex-wrap items-center gap-2">
        <Input id={id} inputMode="decimal" value={text} onChange={(e) => set(sanitizeDecimal(e.target.value))} className="w-24 tabular-nums" aria-describedby={hint && !error ? `${id}-h` : undefined} />
        <ToggleGroup
          value={[unit]}
          onValueChange={(v) => {
            const u = (v[0] ?? unit) as "gram" | "kg"
            setUnit(u)
            setText(gram > 0 ? fmtForUnit(gram, u) : "")
          }}
          aria-label="Satuan berat"
          className="gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
        >
          <ToggleGroupItem value="gram" className="rounded-md border-0 bg-transparent md:h-[30px] text-slate-600 hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.08)]">gram</ToggleGroupItem>
          <ToggleGroupItem value="kg" className="rounded-md border-0 bg-transparent md:h-[30px] text-slate-600 hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-primary aria-pressed:shadow-[0_1px_2px_rgba(15,23,42,0.08)]">kg</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex flex-wrap gap-1" aria-label="Pilihan cepat">
          {[500, 1000, 2000, 5000, 10000].map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={gram === g}
              onClick={() => {
                lastEmitted.current = g
                onChange(g)
                setText(fmtForUnit(g, unit))
              }}
              className={`h-11 rounded-lg border px-2.5 text-base tabular-nums transition-colors md:h-9 md:text-sm ${gram === g ? "border-primary bg-brand-tint font-medium text-primary" : "border-slate-200 bg-white text-slate-600 hover:border-primary/40 hover:bg-brand-tint hover:text-primary"}`}
            >
              {g >= 1000 ? `${g / 1000} kg` : `${g} g`}
            </button>
          ))}
        </div>
      </div>
      {error ? <FieldError>{error}</FieldError> : hint ? <FieldDescription id={`${id}-h`} className={warn ? "text-warn" : undefined}>{hint}</FieldDescription> : null}
      {fix ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit self-start border-warn text-warn"
          onClick={() => {
            setUnit(fix.unit)
            set(fmtForUnit(fix.gram, fix.unit), fix.unit)
          }}
        >
          Ubah ke {fix.unit === "kg" ? `${fmtForUnit(fix.gram, "kg")} kg` : `${fix.gram.toLocaleString("id-ID")} g`}
        </Button>
      ) : null}
    </Field>
  )
}
