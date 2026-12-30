import { CheckIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { CheckboxField } from "../../components/admin/page"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { WeightInput } from "../../components/weight-input"
import { sanitizeCm } from "../../lib/input"
import { type Mode, type Kind, money, rp, KINDS, COD_FEE_MODES, type QuoteForm } from "./quote-model"

/** A numbered step heading; a finished step shows a green check instead of its number (DEC-280). */
export function StepTitle({ n, title, id, action, done = false }: { n: number; title: string; id?: string; action?: ReactNode; done?: boolean }) {
  return (
    <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
      <h2 id={id} className="flex items-center lg:scroll-mt-4 gap-2 text-sm font-semibold text-slate-950 md:text-base">
        <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold text-white transition-colors ${done ? "bg-safe" : "bg-primary"}`}>{done ? <CheckIcon className="size-3.5" strokeWidth={3} /> : n}</span>
        {title}
      </h2>
      {action}
    </div>
  )
}

/**
 * `3. Detail Paket`: the shipment kind (with its one-line meaning), weight, the caller's contents fields, the goods value
 * (Non-COD) or COD price and fee, then the options in `+ Ukuran P×L×T, Packing & Opsi Lain`, opened by itself
 * whenever one of them holds a value (a QR draft or a Cek Ongkir handoff).
 */
export function PackageFields({ f, children, extra, extraFilled = false }: { f: QuoteForm; children?: ReactNode; extra?: ReactNode; extraFilled?: boolean }) {
  const { pos } = f
  const hasOptionError = !!f.errors.dims
  const filled = !!(f.dims.l || f.dims.w || f.dims.h || f.packing || f.dg || (f.feeAllowed && pos?.serviceFeeIdr && !f.serviceFee) || extraFilled || hasOptionError)
  // Opens by itself while an option holds a value or error; once the operator toggles it, their choice wins.
  const [openChoice, setOpen] = useState<boolean | null>(null)
  const open = hasOptionError ? true : (openChoice ?? filled)
  const options = (
    <div className="grid gap-4 @lg:grid-cols-2">
      <Field data-invalid={f.errors.dims ? true : undefined}>
        <FieldLabel>Ukuran P × L × T (cm, opsional)</FieldLabel>
        <div className="grid grid-cols-3 gap-1.5">
          {(["l", "w", "h"] as const).map((k, i) => (
            <Input key={k} aria-label={["Panjang", "Lebar", "Tinggi"][i]} placeholder={["P", "L", "T"][i]} inputMode="decimal" maxLength={5} value={f.dims[k]} onChange={(e) => f.setDims({ ...f.dims, [k]: sanitizeCm(e.target.value) })} className="tabular-nums" />
          ))}
        </div>
        {f.errors.dims ? <FieldError>{f.errors.dims}</FieldError> : null}
      </Field>
      {pos && pos.packingItems.length ? (
        <Field>
          <PackingChoice items={pos.packingItems} value={f.packing} onChange={f.setPacking} />
        </Field>
      ) : null}
      <div className="flex flex-col gap-1 @lg:col-span-2">
        <CheckboxField checked={f.dg} onCheckedChange={f.setDg}>
          Barang berbahaya (DG) <span className="text-xs text-muted-foreground">· baterai, cairan, parfum — hanya SiCepat & iDexpress</span>
        </CheckboxField>
        {pos?.serviceFeeIdr && f.feeAllowed ? (
          <CheckboxField checked={f.serviceFee} onCheckedChange={f.setServiceFee}>
            Biaya layanan loket {rp(pos.serviceFeeIdr)}
          </CheckboxField>
        ) : null}
      </div>
      {extra ? <div className="@lg:col-span-2">{extra}</div> : null}
    </div>
  )
  return (
    <div className="flex flex-col gap-4">
      {/* Labelled like every field, so in Cek Ongkir it stands level with Kecamatan beside it. */}
      <Field>
        <FieldLabel id="jenis-kiriman">Jenis kiriman</FieldLabel>
        <ToggleGroup value={[f.kind]} onValueChange={(v) => v[0] && f.setKind(v[0] as Kind)} variant="outline" spacing={0} aria-labelledby="jenis-kiriman" className="grid w-full grid-cols-[0.8fr_1fr_1fr] sm:grid-cols-3">
          {KINDS.map((k) => (
            <ToggleGroupItem key={k.id} value={k.id} className="h-auto min-h-11 w-full px-1.5 py-1.5 text-center leading-tight whitespace-normal md:min-h-9">{k.label}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FieldDescription data-kind-hint>{KINDS.find((k) => k.id === f.kind)!.hint}</FieldDescription>
        {f.kind === "cod_shipping" ? <p data-goods-value-note className="rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn">Nilai barang tidak tercatat di Mengantar untuk COD Ongkir. Bila paket hilang, penggantian bisa hanya sebesar ongkir. Untuk barang berharga, pilih Non-COD dan isi Nilai barang.</p> : null}
      </Field>
      <WeightInput gram={f.gram} onChange={f.setGram} error={f.errors.weightGram} />
      {children}
      {/* Outside the options: Anteraja, Pos and SPX refuse a Non-COD parcel without it (TASK-743). */}
      {f.kind === "non_cod" ? (
        <Field data-invalid={f.errors.declaredValueIdr ? true : undefined}>
          <FieldLabel htmlFor="nilai-barang">Nilai barang</FieldLabel>
          <Input id="nilai-barang" inputMode="numeric" value={f.declared} onChange={(e) => f.setDeclared(money(e.target.value))} className="tabular-nums sm:max-w-xs" placeholder="0" />
          <FieldDescription>Isi sesuai harga barang: dasar penggantian bila hilang atau rusak, tanpa biaya tambahan. Wajib untuk Anteraja, Pos, SPX (Rp 1.000–Rp 10.000.000).</FieldDescription>
          {f.errors.declaredValueIdr ? <FieldError>{f.errors.declaredValueIdr}</FieldError> : null}
        </Field>
      ) : null}
      {f.kind === "cod_goods" ? (
        <div className="grid gap-4">
          <Field data-invalid={f.errors.codGoodsIdr ? true : undefined}>
            <FieldLabel htmlFor="harga-barang">Harga barang (COD)</FieldLabel>
            <Input id="harga-barang" inputMode="numeric" value={f.goods} onChange={(e) => f.setGoods(money(e.target.value))} className="tabular-nums" placeholder="Minimal Rp 10.000" />
            {f.errors.codGoodsIdr ? <FieldError>{f.errors.codGoodsIdr}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel>Biaya COD</FieldLabel>
            <ToggleGroup value={[f.feeMode]} onValueChange={(v) => v[0] && f.setFeeMode(v[0] as Mode)} variant="outline" spacing={0} aria-label="Biaya COD" className="grid w-full grid-cols-1 gap-1.5 sm:grid-cols-3 sm:gap-0">
              {COD_FEE_MODES.map((m) => (
                <ToggleGroupItem key={m.id} value={m.id} className="w-full px-2 text-center whitespace-normal max-sm:rounded-lg! max-sm:border-l! max-sm:aria-pressed:shadow-[inset_0_0_0_1px_var(--color-primary)]!">{m.label}</ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        </div>
      ) : null}
      <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} className="group rounded-lg border border-slate-200">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-sm font-medium text-slate-700 hover:text-slate-950 md:min-h-9 [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="group-open:hidden">+</span>
          <span aria-hidden className="hidden group-open:inline">−</span>
          Ukuran P×L×T, Packing & Opsi Lain
        </summary>
        <div className="border-t border-slate-200 p-3">{options}</div>
      </details>
    </div>
  )
}

/**
 * Packing choice (DEC-260 §1.3): up to six options (with `Tanpa packing`) are chips with the price on the chip — all
 * visible, one tap, no popup; a longer catalogue is the shadcn `Select` (DEC-265).
 */
export function PackingChoice({ items, value, onChange }: { items: Array<{ name: string; priceIdr: number }>; value: string; onChange: (v: string) => void }) {
  const options = [{ name: "", label: "Tanpa packing", price: "" }, ...items.map((i) => ({ name: i.name, label: i.name, price: `+${rp(i.priceIdr)}` }))]
  if (options.length > 6) {
    const list = options.map((o) => ({ value: o.name, label: o.price ? `${o.label} (${o.price})` : o.label, name: o.label, price: o.price }))
    return (
      <>
        <FieldLabel htmlFor="packing">Packing (opsional)</FieldLabel>
          <Select items={list} value={value} onValueChange={(v) => onChange(v ?? "")}>
            <SelectTrigger id="packing" className="w-full">
              <SelectValue className="block min-w-0 truncate" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {/* A long name wraps; the price keeps its place at the right and is never cut. */}
                {list.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    <span className="min-w-0 whitespace-normal wrap-anywhere">{o.name}</span>
                    {o.price ? <span className="ml-auto shrink-0 tabular-nums">{o.price}</span> : null}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
      </>
    )
  }
  return (
    <>
      <FieldLabel id="packing-label">Packing (opsional)</FieldLabel>
      <ToggleGroup
        aria-labelledby="packing-label"
        // Toggle values are namespaced (`p:` + name), so `Tanpa packing` ("") is a non-empty `p:` and no catalogue name
        // can collide with it.
        value={[`p:${value}`]}
        // A chip cannot be switched off into "nothing chosen": tapping the chosen one keeps it.
        onValueChange={(v) => {
          const next = v[0] as string | undefined
          if (next !== undefined) onChange(next.slice(2))
        }}
        variant="outline"
        spacing={2}
        className="w-full flex-wrap"
      >
        {options.map((o) => (
          // A long name (up to 40 characters) wraps inside the chip instead of running past the screen edge.
          <ToggleGroupItem key={o.name} value={`p:${o.name}`} className="h-auto min-h-11 max-w-full min-w-0 flex-wrap gap-x-1.5 px-3 py-1.5 text-left whitespace-normal md:min-h-9">
            <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
            {/* Inherits the chip colour, so the price stays readable on the chosen (filled) chip. */}
            {o.price ? <span className="text-xs font-semibold whitespace-nowrap tabular-nums">{o.price}</span> : null}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </>
  )
}
