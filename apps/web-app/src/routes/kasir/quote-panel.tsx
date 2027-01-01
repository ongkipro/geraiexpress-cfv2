import type { ReactNode } from "react"
import { Panel } from "../../components/admin/page"
import { AreaPicker } from "../../components/area-picker"
import { CourierResults } from "./courier-results"
import { StepTitle, PackageFields } from "./package-fields"
import { useQuoteForm, type QuoteCard, type QuoteExtras, type QuoteForm, type QuoteInitial, type QuoteRequest } from "./quote-model"

export {
  AUTO_QUOTE_MS,
  cardWeightAdvisory,
  money,
  pickupNote,
  priceOf,
  quoteInitial,
  quoteSearch,
  rp,
  useQuoteForm,
  type Mode,
  type QuoteCard,
  type QuoteExtras,
  type QuoteForm,
  type QuoteHooks,
  type QuoteInitial,
  type QuoteRequest,
} from "./quote-model"
export { PackageFields, StepTitle } from "./package-fields"
export { CourierResults } from "./courier-results"

/** `Cek Ongkir Cepat`: destination + package in one compact form, then the same courier table (no INV, no parties). */
export function QuotePanel({ onChoose, onQuoted, chooseLabel, footer, initial }: { onChoose?: (req: QuoteRequest, card: QuoteCard, form: QuoteExtras) => Promise<void> | void; onQuoted?: (req: QuoteRequest, form: QuoteExtras) => void; chooseLabel?: string; footer?: ReactNode; initial?: QuoteInitial }) {
  const f: QuoteForm = useQuoteForm(initial, { auto: true, onQuoted: (req) => onQuoted?.(req, { area: f.area, packingName: f.packing, serviceFee: f.serviceFee }) })
  return (
    <div className="flex flex-col gap-4">
      <Panel as="form" onSubmit={f.submit} className="@container flex flex-col gap-4" noValidate>
        <StepTitle n={1} title="Tujuan & spesifikasi paket" />
        <div className="grid gap-4 @[46rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] @[46rem]:gap-6">
          {/* The gap of the fields on the right: Kelurahan then stands level with Berat paket. */}
          <div className="min-w-0 [&>div]:gap-4">
            <AreaPicker label="Kecamatan tujuan" value={f.area} onChange={f.setArea} error={f.errors.destinationAreaId} />
          </div>
          <div className="@container min-w-0">
            <PackageFields f={f} />
          </div>
        </div>
      </Panel>
      <CourierResults f={f} n={2} onChoose={onChoose} chooseLabel={chooseLabel} footer={footer} />
    </div>
  )
}
