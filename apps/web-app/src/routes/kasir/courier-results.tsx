import { volumetricMathText } from "@gx/domain/weight"
import { cn } from "cn"
import { EyeIcon, EyeOffIcon, RefreshCwIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { CourierLogo } from "../../components/admin/courier-logo"
import { Panel } from "../../components/admin/page"
import { FormAlert } from "../../components/auth/auth-card"
import type { Area } from "../../components/area-picker"
import { Button } from "../../components/ui/button"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { ErrorState, LoadingState } from "../../shell/states"
import { StepTitle } from "./package-fields"
import { PickedStamp } from "./picked-stamp"
import { type QuoteCard, type QuoteRequest, rp, pickupNote, courierRule, serviceOf, cardWeightAdvisory, type QuoteForm } from "./quote-model"

const COLS = "@3xl:grid-cols-[minmax(0,10.5rem)_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,7.5rem)_5.5rem]"
const COLS_MARGIN = "@3xl:grid-cols-[minmax(0,9.5rem)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,7.25rem)_minmax(0,8.25rem)_5.25rem]"
// The button column is fixed: header and rows are separate grids, so `auto` would shift the header off its columns.
const COLS_CHOOSE = "@3xl:grid-cols-[minmax(0,10rem)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,12.5rem)_6.5rem]"
const COLS_CHOOSE_MARGIN = "@3xl:grid-cols-[minmax(0,9.5rem)_minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,7.5rem)_minmax(0,8.5rem)_6.5rem]"

/**
 * `4. Pilihan Ekspedisi`: a compact horizontal control bar (title, destination, Reguler/Cargo tabs, `Cek Ongkir` /
 * `Hitung Ulang`, owner margin toggle) above a cheapest-first courier table when the panel itself is ≥ 48rem wide
 * (container query: the `/kasir` column beside the summary is narrower than the viewport), stacked rows below that.
 * `select` is the POS mode — each row is a radio (`aria-checked`, arrows move and select); otherwise each row is a list
 * item with the `onChoose` button.
 */
export function CourierResults({
  f,
  n,
  select,
  onChoose,
  chooseLabel,
  footer,
}: {
  f: QuoteForm
  n: number
  select?: { selected: string | null; onSelect: (req: QuoteRequest, card: QuoteCard) => void }
  onChoose?: (req: QuoteRequest, card: QuoteCard, form: { area: Area | null; packingName: string; serviceFee: boolean }) => Promise<void> | void
  chooseLabel?: string
  footer?: ReactNode
}) {
  const [choosing, setChoosing] = useState<string | null>(null)
  const { data, req, stale, cards, notServed, counts, owner } = f
  // Rows show the request they were quoted for: while a switch to COD re-quotes, the Non-COD rows must not read `Rp 0`.
  const mode = req?.mode ?? f.mode
  // Packing and the counter fee are part of the price (Non-COD: paid at the counter with the shipping; COD: paid by the
  // sender at the counter), so the operator quotes what the customer actually pays (TASK-743).
  const extras = [req?.packingIdr ? `packing ${rp(req.packingIdr)}` : null, req?.serviceFeeIdr ? `biaya layanan loket ${rp(req.serviceFeeIdr)}` : null].filter(Boolean).join(" dan ")
  const margin = owner && f.showMargin
  const cols = onChoose ? (margin ? COLS_CHOOSE_MARGIN : COLS_CHOOSE) : margin ? COLS_MARGIN : COLS
  return (
    <Panel className="@container flex flex-col gap-4 transition-colors focus-within:border-primary/50" aria-labelledby="pilih-ekspedisi">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <StepTitle n={n} title="Pilihan Ekspedisi" id="pilih-ekspedisi" done={!!select?.selected} />
            {f.area?.label ? (
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-600">
                <span className="shrink-0 text-muted-foreground">Tujuan:</span>
                <span className="truncate font-medium text-slate-900">{f.area.label}</span>
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {owner && data ? (
              <Button type="button" variant="ghost" size="sm" onClick={f.toggleMargin} aria-pressed={f.showMargin} aria-label={f.showMargin ? "Sembunyikan modal" : "Lihat modal & margin"} className="text-muted-foreground">
                {f.showMargin ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />} Laba pemilik
              </Button>
            ) : null}
            {/* Rates come by themselves once the request is complete; the button only skips the wait or refreshes, so it
                is not offered while something is still missing (the panel says what). */}
            {f.ready ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void f.submit()} disabled={f.loading}>
                {data ? <RefreshCwIcon aria-hidden /> : null}
                {f.loading ? "Menghitung…" : data ? "Hitung Ulang" : "Cek Ongkir"}
              </Button>
            ) : null}
          </div>
        </div>
        {data ? (
          <ToggleGroup value={[f.tab]} onValueChange={(v) => v[0] && f.setTab(v[0] as typeof f.tab)} variant="outline" spacing={0} aria-label="Kategori layanan" className="grid w-full grid-cols-2 sm:inline-grid sm:w-auto">
            <ToggleGroupItem value="regular" className="gap-1.5 px-3">Reguler <span className="text-xs opacity-80 tabular-nums">({counts.regular})</span></ToggleGroupItem>
            <ToggleGroupItem value="cargo" className="gap-1.5 px-3">Kargo ≥ 5 kg <span className="text-xs opacity-80 tabular-nums">({counts.cargo})</span></ToggleGroupItem>
          </ToggleGroup>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
          {f.posFailed ? <ErrorState message="Biaya loket gagal dimuat." onRetry={f.retryPos} /> : f.error && f.ready ? <ErrorState message={f.error} onRetry={() => void f.submit()} /> : !data ? (
            f.missing.length || Object.keys(f.errors).length ? (
              <div className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-sm text-muted-foreground">
                {f.missing.length ? <p data-quote-missing className="font-medium text-slate-700">Perlu dilengkapi: {f.missing.join(", ")}.</p> : <p>{Object.values(f.errors)[0]}</p>}
              </div>
            ) : <LoadingState label="Menghitung ongkir semua ekspedisi" rows={4} />
          ) : (
            <>
              {stale ? (
                <FormAlert tone="warn" role="status" filled>
                  {f.ready ? "Data paket berubah — ongkir dihitung ulang otomatis. Pilih ekspedisi lagi setelah tarif baru tampil." : `Data paket berubah. Lengkapi ${f.missing.join(", ")} — ongkir dihitung ulang otomatis.`}
                </FormAlert>
              ) : null}
              {extras && cards.some((c) => c.available) ? (
                <p data-quote-extras className="text-xs text-muted-foreground">{mode === "none" ? `Harga sudah termasuk ${extras}.` : `Pengirim membayar ${extras} di loket.`}</p>
              ) : null}
              {cards.length === 0 ? <p className="text-sm text-muted-foreground">Tidak ada layanan pada kategori ini.</p> : (
                <>
                  <div aria-hidden className={cn("hidden gap-3 border-b border-slate-200 px-3 pb-2 text-xs font-medium text-muted-foreground @3xl:grid", cols)}>
                    <span>Ekspedisi</span>
                    <span>Layanan</span>
                    <span>Estimasi & berat tagih</span>
                    <span className="text-right">{mode === "none" ? "Bayar di loket" : "Tagih penerima"}</span>
                    {margin ? <span className="text-right">Modal & laba</span> : null}
                    <span className="text-right">Aksi</span>
                  </div>
                  <div
                    role={select ? "radiogroup" : "list"}
                    aria-label={select ? "Pilih ekspedisi" : "Daftar ekspedisi"}
                    className={cn("flex flex-col gap-1.5", f.loading && "opacity-60")}
                    onKeyDown={(e) => {
                      if (!select || !req || stale || f.loading || !["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key)) return
                      e.preventDefault()
                      // WAI-ARIA radio group: arrows move from the FOCUSED row (wrapping) and select it.
                      const ok = cards.filter((x) => x.available)
                      const focusedCode = (document.activeElement as HTMLElement | null)?.id?.replace(/^kurir-/, "")
                      const at = ok.findIndex((x) => x.serviceCode === focusedCode)
                      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1
                      const next = ok[at < 0 ? (step > 0 ? 0 : ok.length - 1) : (at + step + ok.length) % ok.length]
                      if (next) {
                        select.onSelect(req, next)
                        document.getElementById(`kurir-${next.serviceCode}`)?.focus()
                      }
                    }}
                  >
                    {cards.map((c) => {
                      // Sol R1-5: rows act only on a settled, current quote (never while a refresh is loading).
                      const selectable = !!select && c.available && !!req && !stale && !f.loading
                      const checked = select?.selected === c.serviceCode
                      // One tab stop per group: the selected row when it is in THIS category, else the first available.
                      const tabStop = cards.find((x) => x.available && x.serviceCode === select?.selected)?.serviceCode ?? cards.find((x) => x.available)?.serviceCode
                      const { termurah, tercepat, cairTerbesar } = data.medals
                      const medals = [termurah === c.serviceCode && "Termurah", tercepat === c.serviceCode && "Tercepat", cairTerbesar === c.serviceCode && "Cair terbesar"].filter((x): x is string => !!x)
                      // DEC-372: every price stands on the marker; once a courier is chosen the other prices step back.
                      const price = cn("gx-stabilo text-base font-bold text-slate-950", select?.selected && !checked && "gx-stabilo-thin")
                      // The text of the chosen stacked row leaves the second column to the stamp.
                      const beside = checked ? "col-span-1 @max-[18rem]:col-span-2" : "col-span-2"
                      const rule = courierRule(c.serviceCode, mode !== "none")
                      const advisory = cardWeightAdvisory(c)
                      return (
                        <div
                          key={c.serviceCode}
                          id={`kurir-${c.serviceCode}`}
                          role={select ? "radio" : "listitem"}
                          aria-checked={select ? checked : undefined}
                          aria-label={select ? `${c.name}${c.available ? `, ${rp(mode === "none" ? c.counterDueIdr : c.codCollectionTotalIdr)}, ${c.eta ?? ""}${c.dropOffOnly ? ", antar ke agen" : ""}` : ", tidak tersedia"}` : undefined}
                          aria-describedby={select ? [`kurir-${c.serviceCode}-info`, advisory ? `kurir-${c.serviceCode}-advisory` : null].filter(Boolean).join(" ") : undefined}
                          aria-disabled={select && !selectable ? true : undefined}
                          tabIndex={selectable ? (tabStop === c.serviceCode ? 0 : -1) : undefined}
                          onClick={selectable ? () => select!.onSelect(req!, c) : undefined}
                          onKeyDown={selectable ? (e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), select!.onSelect(req!, c)) : undefined}
                          className={cn(
                            // Stacked rows are tighter (TASK-730): ten couriers are one short scroll on a phone.
                            "grid grid-cols-[minmax(min(11rem,58%),1fr)_minmax(0,auto)] items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 @3xl:min-h-14 @3xl:gap-y-1.5 @3xl:py-2.5",
                            cols,
                            selectable && "cursor-pointer hover:border-primary/40 hover:bg-row-hover",
                            checked ? "border-primary bg-brand-tint shadow-[inset_0_0_0_1px_var(--color-primary)] hover:border-primary hover:bg-brand-tint" : "border-slate-200 bg-white",
                            !c.available && "bg-slate-50/60",
                          )}
                        >
                          {/* Ekspedisi. The name is printed beside it: the logo is decorative (cargo/ECO share their courier's logo). */}
                          <span className="flex min-w-0 items-center gap-2.5">
                            <CourierLogo code={c.courierCode ?? c.serviceCode} name={c.courierName || c.name} decorative className={cn(!c.available && "opacity-50")} />
                            <span className={cn("min-w-0 text-sm font-medium wrap-anywhere text-slate-900", !c.available && "text-muted-foreground")}>
                              {c.courierName || c.name}
                              {/* Stacked rows: the service joins the name line, one line less per row (TASK-729). */}
                              <span className="font-normal text-slate-600 @3xl:hidden"> · {serviceOf(c)}</span>
                            </span>
                          </span>
                          {/* Layanan, its badges and the courier rule; on phones the price sits at the row end. */}
                          <span className={cn("flex min-w-0 flex-col gap-1 @3xl:col-span-1", beside)}>
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-800">
                              <span className="hidden min-w-0 break-words @3xl:inline">{serviceOf(c)}</span>
                              {c.available ? medals.map((x) => <span key={x} className="rounded-full bg-safe-bg px-1.5 py-px text-xs font-semibold text-safe">{x}</span>) : null}
                              {c.available && c.dropOffOnly ? <span className="rounded-full bg-slate-100 px-1.5 py-px text-xs font-medium text-slate-600">Antar ke agen</span> : null}
                              {c.available && c.minipack ? <span className="rounded-full bg-slate-100 px-1.5 py-px text-xs font-medium text-slate-600">Minipack</span> : null}
                            </span>
                            {c.available && rule ? <span className="w-fit rounded-md bg-warn-bg px-1.5 py-0.5 text-xs text-warn">{rule}</span> : null}
                            {c.available && c.minipack ? <span className="w-fit rounded-md bg-warn-bg px-1.5 py-0.5 text-xs text-warn">Maks. 0,3 kg, lebih berat dibatalkan Lion</span> : null}
                            {advisory ? <span id={`kurir-${c.serviceCode}-advisory`} data-weight-advisory className="w-fit rounded-md bg-warn-bg px-1.5 py-0.5 text-xs text-warn">{advisory}</span> : null}
                          </span>
                          {/* Rules and refusal reasons wrap (never truncated) and describe the radio for assistive tech. */}
                          {/* Stacked rows: the estimate and `Buat Kiriman` share one line, so the button never widens the price column
                              (and squeezes the courier name); in the table both are cells again (`contents`, button last). */}
                          <span className={cn("flex min-w-0 items-center justify-between gap-3 @3xl:contents", beside)}>
                            <span id={`kurir-${c.serviceCode}-info`} className={cn("min-w-0 text-xs text-muted-foreground tabular-nums", c.available ? "@3xl:col-span-1" : "@3xl:col-span-3")}>
                              {c.available ? [c.eta ?? "—", `tagih ${(c.billedWeightGram / 1000).toLocaleString("id-ID")} kg`, c.dropOffOnly ? null : pickupNote(c.nextPickupAt, c.courierCode ?? c.serviceCode)].filter(Boolean).join(" · ") : c.unavailableReason}
                              {/* PR-05: how the size becomes weight for this service, from the quoted request (never the edited fields). */}
                              {c.available && req?.lengthCm && req.widthCm && req.heightCm ? <span className="block">{volumetricMathText({ lengthCm: req.lengthCm, widthCm: req.widthCm, heightCm: req.heightCm }, c.volumetricDivisor)}</span> : null}
                            </span>
                            {!select && onChoose && c.available && req && !stale ? (
                              <Button type="button" size="sm" variant="outline" aria-label={`${chooseLabel ?? "Pilih"} ${c.courierName || c.name} ${serviceOf(c)}`} className="shrink-0 @3xl:order-last @3xl:justify-self-end" disabled={choosing !== null || f.loading} onClick={async () => { setChoosing(c.serviceCode); try { await onChoose(req, c, { area: f.area, packingName: f.packing, serviceFee: f.serviceFee }) } finally { setChoosing(null) } }}>
                                {choosing === c.serviceCode ? "Memproses…" : (chooseLabel ?? "Pilih")}
                              </Button>
                            ) : null}
                          </span>
                          {/* Under 18rem of panel (a phone at 125% text) the price takes its own row instead of squeezing the name. */}
                          {c.available ? (
                            <span className="col-start-2 row-start-1 flex flex-col items-end text-right tabular-nums @max-[18rem]:col-span-2 @max-[18rem]:col-start-1 @max-[18rem]:row-start-auto @max-[18rem]:items-start @max-[18rem]:text-left @3xl:col-start-auto @3xl:row-start-auto">
                              {mode === "none" ? (
                                <span data-price className={price}>{rp(c.counterDueIdr)}</span>
                              ) : (
                                <>
                                  <span data-price className={price}>{rp(c.codCollectionTotalIdr)}</span>
                                  {/* Two unbreakable halves: on a phone the price column yields to the courier name instead of crushing it. */}
                                  <span className="flex flex-wrap justify-end gap-x-1 text-xs text-muted-foreground"><span className="whitespace-nowrap">ongkir {rp(c.publishShippingIdr)}</span><span className="whitespace-nowrap">+ COD {rp(c.codFeeIdr)}</span></span>
                                  {mode !== "dfod" ? <span className="text-xs text-muted-foreground">cair {rp(c.senderCodPayableIdr)}</span> : null}
                                </>
                              )}
                            </span>
                          ) : null}
                          {margin && c.available ? (
                            <span className={cn("text-xs text-muted-foreground tabular-nums @3xl:col-span-1 @3xl:text-right", beside)}>
                              {c.providerNetShippingIdr !== undefined ? (
                                <>
                                  Modal {rp(c.providerNetShippingIdr)}{typeof c.observedBps === "number" ? ` · ${(c.observedBps / 100).toLocaleString("id-ID")}%` : ""}
                                  <span className="@3xl:hidden"> · </span>
                                  <span className="font-medium whitespace-nowrap text-safe @3xl:block">Laba {rp(c.estimatedProfitIdr ?? 0)}</span>
                                </>
                              ) : null}
                            </span>
                          ) : margin ? <span className="hidden @3xl:block" /> : null}
                          {select ? (
                            c.available ? (
                              checked ? (
                                // DEC-403: the stamp stands under the price, in the space the stacked row has there; in the table it takes the cell of `Pilih`.
                                <PickedStamp className={cn("col-start-2 row-start-2 w-[5.25rem] self-center justify-self-end @max-[18rem]:col-start-1 @max-[18rem]:row-start-auto @max-[18rem]:justify-self-start @3xl:col-start-auto @3xl:row-span-1 @3xl:row-start-auto", margin ? "row-span-3" : "row-span-2")} />
                              ) : (
                                <span aria-hidden className={cn("hidden h-8 items-center justify-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 @3xl:inline-flex @3xl:justify-self-end", !selectable && "opacity-50")}>Pilih</span>
                              )
                            ) : null
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
              {notServed?.length ? <p data-not-served className="text-xs text-muted-foreground">Tidak melayani rute ini: {notServed.join(", ")}.</p> : null}
            </>
          )}
          {footer}
      </div>
    </Panel>
  )
}
