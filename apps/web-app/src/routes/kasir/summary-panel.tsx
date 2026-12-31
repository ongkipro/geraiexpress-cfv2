import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { PrinterIcon } from "lucide-react"
import { Button } from "../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../components/ui/field"
import { Input } from "../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group"
import { CheckboxField, KeyValueList, KeyValueRow, Panel } from "../../components/admin/page"
import { CourierLogo } from "../../components/admin/courier-logo"
import { FormAlert } from "../../components/auth/auth-card"
import { BalanceAdvice, type BalanceInfo } from "../../components/balance-advice"
import type { Contact } from "../kiriman/detail"
import { StepTitle, money, rp, type QuoteCard, type QuoteRequest } from "./quote-panel"
import { SummaryCheck } from "./issued-panel"
import { contentReady, type Method, type Recipient } from "./types"

export function SummaryPanel({
  card,
  sel,
  frozen,
  sender,
  recipient,
  areaLabel,
  content,
  gram,
  ack,
  setAck,
  cod,
  due,
  owner,
  showMargin,
  sig,
  offer,
  balance,
  pending,
  alreadyPaid,
  method,
  setMethod,
  cash,
  setCash,
  cashNum,
  errors,
  locked,
  bar,
  message,
  disabled,
  primary,
  submit,
}: {
  card: QuoteCard | null
  sel: { req: QuoteRequest; card: QuoteCard } | null
  frozen: { slug: string; sig: string; card: QuoteCard; paid: boolean; sent: boolean } | null
  sender: Contact | null
  recipient: Recipient | null
  areaLabel: string | null | undefined
  content: string
  gram: number
  ack: boolean
  setAck: (v: boolean) => void
  cod: boolean
  due: number
  owner: boolean
  /** `Laba pemilik`: one switch hides cost and profit in the courier list and here. */
  showMargin: boolean
  sig: string
  offer: QuoteCard | null | undefined
  balance: BalanceInfo | null | undefined
  pending: boolean
  alreadyPaid: boolean
  method: Method
  setMethod: (v: Method) => void
  cash: string
  setCash: (v: string) => void
  cashNum: number
  errors: Record<string, string>
  locked: boolean
  bar: boolean
  message: ReactNode
  disabled: boolean
  primary: string
  submit: () => void
}) {
  return (
    <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4">
      <Panel className="flex flex-col gap-4 transition-colors focus-within:border-primary/50 lg:max-h-[calc(100dvh-6.5rem)] lg:scroll-pb-32 lg:overflow-y-auto" aria-labelledby="ringkasan-judul">
        <StepTitle n={5} id="ringkasan-judul" title="Ringkasan & Pembayaran" done={!!card && ack} action={frozen ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 tabular-nums">INV {frozen.slug.toUpperCase()}</span> : null} />

        {/* Compact live checklist so operator immediately sees what is filled */}
        {/* Desk only: on phones steps 1–3 sit right above, so the checklist would repeat them. */}
        <ul className="hidden flex-col gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs lg:flex">
          <SummaryCheck
            done={!!sender}
            label="Pengirim"
            value={sender ? (sender.display_brand_name ?? sender.true_name ?? "Terpilih") : "Belum dipilih"}
          />
          <SummaryCheck
            done={!!recipient}
            label="Penerima"
            value={recipient ? `${recipient.name ?? "Terpilih"}${recipient.subdistrict_name ? ` · ${recipient.subdistrict_name}` : ""}` : areaLabel ? `Cek tarif · ${areaLabel}` : "Belum dipilih"}
          />
          <SummaryCheck
            done={contentReady(content)}
            label="Paket"
            value={`${(gram / 1000).toLocaleString("id-ID")} kg${content.trim() ? ` · ${content.trim()}` : " · isi belum diisi"}`}
          />
        </ul>

        {card && sel ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3 rounded-lg border border-slate-200/80 bg-white p-2.5">
              <CourierLogo code={card.courierCode ?? card.serviceCode} name={card.courierName || card.name} decorative />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="block truncate text-sm font-semibold text-slate-900">{card.name}</span>
                {areaLabel ? (
                  <span className="block truncate text-xs text-muted-foreground">ke {areaLabel}</span>
                ) : null}
                <span className="block text-xs font-medium text-slate-700 tabular-nums">
                  Berat tagih {(card.billedWeightGram / 1000).toLocaleString("id-ID")} kg{card.eta ? ` · ${card.eta}` : ""}
                </span>
              </span>
            </div>

            <KeyValueList className="flex flex-col gap-1.5 text-sm tabular-nums">
              <KeyValueRow label="Ongkir publish" className="gap-3 py-0" labelClassName="text-sm" valueClassName="text-slate-800">{rp(card.publishShippingIdr)}</KeyValueRow>
              {sel.req.packingIdr ? <KeyValueRow label="Packing" className="gap-3 py-0" labelClassName="text-sm" valueClassName="text-slate-800">{rp(sel.req.packingIdr)}</KeyValueRow> : null}
              {sel.req.serviceFeeIdr ? <KeyValueRow label="Biaya layanan loket" className="gap-3 py-0" labelClassName="text-sm" valueClassName="text-slate-800">{rp(sel.req.serviceFeeIdr)}</KeyValueRow> : null}
              {cod ? (
                <>
                  <KeyValueRow label="Biaya COD" className="gap-3 py-0" labelClassName="text-sm" valueClassName="text-slate-800">{rp(card.codFeeIdr)}</KeyValueRow>
                  <KeyValueRow label="Ditagih kurir ke penerima" className="gap-3 py-0" labelClassName="text-sm" valueClassName="text-slate-800">{rp(card.codCollectionTotalIdr)}</KeyValueRow>
                  {sel.req.mode !== "dfod" ? <KeyValueRow label="Estimasi cair ke pengirim" className="gap-3 py-0" labelClassName="text-sm" valueClassName="text-slate-800">{rp(card.senderCodPayableIdr)}</KeyValueRow> : null}
                </>
              ) : null}
              {/* DEC-365: the amount to collect is the one marked figure of the counter; on phones the bar below carries the mark. */}
              <div className="mt-1.5 flex items-baseline justify-between gap-3 rounded-lg bg-slate-100 px-3 py-2.5 text-slate-950">
                <dt className="text-sm font-semibold">Bayar di loket</dt>
                <dd className={`text-2xl font-bold ${due > 0 && !alreadyPaid ? "lg:gx-stabilo" : ""}`}>{rp(due)}</dd>
              </div>
            </KeyValueList>

            {showMargin && card.providerNetShippingIdr !== undefined ? (
              <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs tabular-nums">
                <div><dt className="text-muted-foreground">Modal Mengantar</dt><dd className="text-sm font-medium text-slate-800">{rp(card.providerNetShippingIdr)}</dd></div>
                <div><dt className="text-muted-foreground">Estimasi laba</dt><dd className="text-sm font-semibold text-safe">{rp(card.estimatedProfitIdr ?? 0)}</dd></div>
              </dl>
            ) : null}

            {cod || sel.req.declaredValueIdr ? null : <p data-goods-value-note className="rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn">Nilai barang belum diisi. Penggantian bila hilang bisa ditolak atau tidak sesuai.</p>}

            {cod ? null : <BalanceAdvice key={`${sig}:${offer?.serviceCode ?? ""}`} owner={owner} sufficient={offer?.balanceSufficient} balance={balance} debitIdr={offer?.providerNetShippingIdr} />}

            <fieldset disabled={pending} className="m-0 flex min-w-0 flex-col gap-3.5 border-t border-slate-100 p-0 pt-3.5">
              {alreadyPaid ? (
                <FormAlert tone="safe" filled>Pembayaran sudah tercatat lunas di INV {frozen!.slug.toUpperCase()}. Tekan tombol di bawah untuk menerbitkan resi.</FormAlert>
              ) : due > 0 ? (
                <div className="flex flex-col gap-2.5">
                  <span className="text-xs font-medium text-slate-700">Cara bayar</span>
                  <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as Method)} variant="outline" aria-label="Cara bayar" className="grid w-full grid-cols-2 gap-1.5">
                    <ToggleGroupItem value="qris" className="w-full">QRIS gerai</ToggleGroupItem>
                    <ToggleGroupItem value="tunai" className="w-full">Tunai</ToggleGroupItem>
                    <ToggleGroupItem value="transfer" className="w-full">Transfer</ToggleGroupItem>
                    <ToggleGroupItem value="later" className="w-full">Bayar nanti</ToggleGroupItem>
                  </ToggleGroup>
                  {method === "tunai" ? (
                    <Field data-invalid={errors.cashReceivedIdr ? true : undefined}>
                      <FieldLabel htmlFor="uang">Uang diterima</FieldLabel>
                      <Input id="uang" inputMode="numeric" value={cash} onChange={(e) => setCash(money(e.target.value))} className="tabular-nums" />
                      <div className="flex flex-wrap gap-1.5">
                        {[due, Math.ceil(due / 10000) * 10000, Math.ceil(due / 50000) * 50000, 100000].filter((v, i, a) => v >= due && a.indexOf(v) === i).slice(0, 3).map((v) => (
                          <button key={v} type="button" onClick={() => setCash(v.toLocaleString("id-ID"))} className="h-11 rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-700 tabular-nums transition-colors hover:border-primary/40 hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong md:h-9 md:text-xs">
                            {v === due ? "Uang pas" : rp(v)}
                          </button>
                        ))}
                      </div>
                      {cashNum >= due ? <p className="text-sm font-medium text-safe tabular-nums">Kembalian {rp(cashNum - due)}</p> : <p className="text-xs text-muted-foreground">Masukkan uang diterima atau tekan Uang pas untuk melanjutkan.</p>}
                      {errors.cashReceivedIdr ? <FieldError>{errors.cashReceivedIdr}</FieldError> : null}
                    </Field>
                  ) : null}
                  {method === "qris" || method === "transfer" ? <p className="text-xs text-muted-foreground">Pastikan dana sudah masuk ke rekening/QRIS gerai sebelum menandai lunas.</p> : null}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Tidak ada yang dibayar di loket.</p>
              )}
              {frozen ? <p className="text-xs text-muted-foreground tabular-nums">INV {frozen.slug.toUpperCase()}{frozen.paid ? " · pembayaran tercatat" : frozen.sent ? " · diproses" : " · draf"} · <Link to="/kiriman/$slug" params={{ slug: frozen.slug }} className="font-medium text-primary underline-offset-4 hover:underline">Buka halaman kiriman</Link></p> : null}
              {locked ? <FormAlert tone="warn" filled>Ongkir berubah setelah INV {frozen!.slug.toUpperCase()} dibayar atau dipakai kode QR. Lanjutkan di halaman kiriman.</FormAlert> : null}
            </fieldset>
            {/* Desk: the declaration and the button stay at the foot of the card while the rest of it scrolls (DEC-370). */}
            <fieldset data-pay-foot disabled={pending} className="m-0 flex min-w-0 flex-col gap-2 lg:sticky lg:-bottom-5 lg:z-10 p-0 lg:-mx-5 lg:-mb-5 lg:rounded-b-xl lg:bg-card lg:px-5 lg:pb-5 lg:before:pointer-events-none lg:before:absolute lg:before:inset-x-0 lg:before:-top-3.5 lg:before:h-3.5 lg:before:bg-linear-to-t lg:before:from-card lg:before:to-transparent">
              <CheckboxField checked={ack} onCheckedChange={setAck}>
                {sel.req.dangerousGoods ? "Isi paket bukan barang terlarang" : "Isi paket bukan barang terlarang atau berbahaya"}
              </CheckboxField>
              {errors.prohibitedAck ? <p role="alert" className="text-xs text-danger">{errors.prohibitedAck}</p> : null}
              {bar ? null : message}
              <Button className="hidden w-full lg:inline-flex" size="lg" onClick={submit} disabled={disabled}>
                <PrinterIcon aria-hidden /> {pending ? "Memproses…" : primary}
              </Button>
            </fieldset>
          </div>
        ) : (
          <>
            {message}
            <p className="text-sm text-muted-foreground">Pilih ekspedisi dulu.</p>
          </>
        )}
      </Panel>
    </aside>
  )
}
