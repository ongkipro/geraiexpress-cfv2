import { useNavigate, useSearch } from "@tanstack/react-router"
import { PageTitle } from "../../shell/states"
import { quoteInitial, QuotePanel, quoteSearch } from "./quote-panel"

// `Cek Ongkir` (PR-09, DEC-225, DEC-237, TASK-743): a standalone tariff calculator — no INV and no draft. A row's
// `Buat Kiriman` opens `Kiriman Satuan` prefilled with this request and the chosen service.
export function CekCepatPage() {
  const navigate = useNavigate()
  const address = useSearch({ strict: false }) as Record<string, unknown>
  return (
    <div>
      <PageTitle title="Cek Ongkir" />
      <QuotePanel
        initial={quoteInitial(address)}
        // The answered request stands in the address, so a reload or Back from a shipment keeps the form.
        onQuoted={(req, form) => void navigate({ to: "/kasir/cek-cepat", search: quoteSearch(req, form) as never, replace: true, resetScroll: false })}
        chooseLabel="Buat Kiriman"
        // The same request travels to Kiriman Satuan, including packing and the counter-fee choice.
        onChoose={(req, card, form) => navigate({ to: "/kasir", search: { ...quoteSearch(req, form), layanan: card.serviceCode } as never })}
      />
    </div>
  )
}
