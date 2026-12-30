import { ReceiptTextIcon } from "lucide-react"
import type { ReactNode } from "react"
import { SectionCard } from "../../../components/admin/page"
import { billedGram } from "../../../lib/billed-weight"
import { courierLabel } from "../../../lib/status"
import { rp } from "../../kasir/quote-panel"
import type { Detail } from "./types"

export function Summary({ d, owner }: { d: Detail; owner: boolean }) {
  const s = d.shipment
  const cod = s.cod_fee_mode !== "none"
  // Marked while it still has to be collected.
  const toCollect = s.counter_payment_status === "unpaid" && s.counter_due_idr > 0 && s.dispatch_state !== "cancelled" && s.provider_status !== "cancelled"
  return (
    <SectionCard id="ringkasan" icon={ReceiptTextIcon} title="Ringkasan">
      <dl className="flex flex-col gap-2 text-base md:text-sm tabular-nums">
        <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Ekspedisi</dt><dd>{courierLabel(s.courier_code)}{d.quote?.service_code && d.quote.service_code.toLowerCase() !== s.courier_code.toLowerCase() ? ` · ${d.quote.service_code}` : ""}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Berat ditagih</dt><dd>{((d.quote ? billedGram(d.quote) : 0) / 1000).toLocaleString("id-ID")} kg</dd></div>
        {Number(s.item_quantity ?? 1) > 1 ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Jumlah barang</dt><dd>{String(s.item_quantity)}</dd></div> : null}
        {d.quote && Number(d.quote.declared_value_idr ?? 0) > 0 ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Nilai barang</dt><dd>{rp(Number(d.quote.declared_value_idr))}</dd></div> : null}
        {d.quote && Number(d.quote.is_dangerous_goods ?? 0) === 1 ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Barang berbahaya</dt><dd>Ya (DG)</dd></div> : null}
        {s.delivery_instruction ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Instruksi kurir</dt><dd className="text-right">{String(s.delivery_instruction)}</dd></div> : null}
        <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">{cod ? "Ongkir (masuk COD)" : "Ongkir"}</dt><dd>{rp(s.publish_shipping_idr)}</dd></div>
        {s.packing_addon_idr ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Packing</dt><dd>{rp(s.packing_addon_idr)}</dd></div> : null}
        {s.counter_service_fee_idr ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Biaya layanan loket</dt><dd>{rp(s.counter_service_fee_idr)}</dd></div> : null}
        {s.promo_discount_idr ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Promo</dt><dd>−{rp(s.promo_discount_idr)}</dd></div> : null}
        {cod ? (
          <>
            {d.quote && d.quote.cod_fee_idr != null ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Biaya COD</dt><dd>{rp(d.quote.cod_fee_idr)}</dd></div> : null}
            <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Ditagih kurir ke penerima</dt><dd>{rp(s.cod_collection_total_idr)}</dd></div>
            {s.cod_fee_mode !== "dfod" ? <div className="flex justify-between gap-3"><dt className="text-xs text-muted-foreground">Cair ke pengirim</dt><dd>{rp(s.sender_cod_payable_idr)}</dd></div> : null}
          </>
        ) : null}
        <div className="mt-1 flex items-baseline justify-between gap-3 rounded-lg bg-slate-100 px-3 py-2.5 text-slate-950">
          <dt className="text-sm font-semibold">Bayar di loket</dt>
          <dd className={`text-lg font-bold tabular-nums md:text-xl ${toCollect ? "gx-stabilo" : ""}`}>{rp(s.counter_due_idr)}</dd>
        </div>
        {owner && typeof s.estimated_profit_idr === "number" ? <div className="flex justify-between gap-3 text-muted-foreground"><dt>Estimasi laba</dt><dd>{rp(s.estimated_profit_idr)}</dd></div> : null}
      </dl>
    </SectionCard>
  )
}


/** One row of the issued-shipment facts: caption over value at the left, the row's action at the right. */
export function Fact({ caption, action, children }: { caption: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2">
      <div className="min-w-[min(12rem,100%)] flex-1">
        <p className="text-xs text-muted-foreground">{caption}</p>
        <div className="text-base font-medium md:text-sm [&_span.font-mono]:whitespace-nowrap">{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
