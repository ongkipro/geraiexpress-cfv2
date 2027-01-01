import { BanknoteIcon, PackageOpenIcon, PrinterIcon, RefreshCwIcon, SendIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { CheckboxField, SectionCard, StickyActionBar } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { BalanceAdvice } from "../../../components/balance-advice"
import { PresetPicker, type MaskPreset } from "../../../components/masking/preset-picker"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { api, ApiError } from "../../../lib/api"
import { useWorkspace } from "../../../shell/workspace"
import { cardWeightAdvisory, money, rp, type QuoteCard } from "../../kasir/quote-panel"
import { CancelSection } from "./cancel"
import { PartyPicker } from "./party-picker"
import { Summary } from "./summary"
import { SupportLink } from "./support-link"
import { type Method, type Contact, type Detail, newKey, rereadAnswer, type Act } from "./types"

export function CheckoutView({ d, owner, reload, onIssue }: { d: Detail; owner: boolean; reload: () => Promise<Detail | null>; onIssue: () => void }) {
  const s = d.shipment
  const [sender, setSender] = useState<Contact | null>(d.sender)
  const [recipient, setRecipient] = useState<Contact | null>(d.recipient)
  const [content, setContent] = useState(s.content_declaration_text ?? "")
  const [ack, setAck] = useState(!!s.prohibited_ack_at)
  const [preset, setPreset] = useState<MaskPreset>(s.mask_preset ?? "standar_gerai")
  const w = useWorkspace()
  const [method, setMethod] = useState<Method>(s.counter_payment_status === "not_required" ? "later" : "qris")
  const [cash, setCash] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(s.dispatch_error)
  const [okMsg, setOkMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  // One key per payment: kept while an answer is unknown, replaced once a payment is recorded or voided.
  const [payKey, setPayKey] = useState(newKey)
  // The quote can run out while the page is open: money is not taken, and the resi not issued, on an expired one.
  const expiresAt = d.quote?.expires_at ?? null
  const skew = d.skew ?? 0
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    if (expiresAt === null) return
    const t = setTimeout(() => setClock(Date.now()), Math.max(0, expiresAt - skew - Date.now()) + 50)
    return () => clearTimeout(t)
  }, [expiresAt, skew])
  const expired = expiresAt !== null && expiresAt < clock + skew
  const due = s.counter_due_idr
  const alreadyPaid = s.counter_payment_status === "paid"
  const needPay = s.counter_payment_status === "unpaid" && method !== "later"
  const cashNum = Number(cash.replace(/\D/g, ""))

  async function submit() {
    if (pending) return
    setPending(true)
    setErrors({})
    setMsg(null)
    setOkMsg(null)
    try {
      await api(`/shipments/${s.slug}/parties`, { body: { senderId: sender?.id, recipientId: recipient?.id, content, prohibitedAck: ack, maskPreset: preset } })
      if (needPay) {
        const res = await fetch(`/api/app/shipments/${s.slug}/payment`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": payKey }, body: JSON.stringify({ method, expectedDueIdr: due, cashReceivedIdr: method === "tunai" ? cashNum : undefined }) })
        const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string; field_errors: Record<string, string> } } | null
        if (!j?.ok) throw new ApiError(res.status, { code: "PAYMENT", message: j?.error?.message ?? "Pembayaran gagal dicatat.", field_errors: j?.error?.field_errors ?? {} })
        setPayKey(newKey())
      }
      await api(`/shipments/${s.slug}/dispatch`, { body: {} })
      onIssue()
      reload()
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setMsg(err.body.message)
      } else setMsg("Gagal memproses. Coba lagi.")
      reload()
    } finally {
      setPending(false)
    }
  }

  const act: Act = async (fn, okText) => {
    if (pending) return false
    setPending(true)
    setErrors({})
    setMsg(null)
    setOkMsg(null)
    try {
      await fn()
      setPayKey(newKey())
      setOkMsg(okText ?? null)
      reload()
      return true
    } catch (err) {
      setMsg(err instanceof ApiError ? err.body.message : "Gagal. Coba lagi.")
      reload()
      return false
    } finally {
      setPending(false)
    }
  }

  async function reread() {
    if (pending) return
    setPending(true)
    setMsg(null)
    setOkMsg(null)
    const now = await reload()
    setPending(false)
    const text = rereadAnswer(d, now)
    if (now) setOkMsg(text)
    else setMsg(text)
  }

  const primary = alreadyPaid ? "Terbitkan Resi & Cetak" : needPay ? `Tandai Lunas & Cetak · ${rp(due)}` : s.counter_payment_status === "unpaid" ? "Simpan & Cetak (belum dibayar)" : "Simpan & Cetak"
  const busy = s.dispatch_state === "issuing_in_flight" || s.dispatch_state === "reconciliation_needed"
  const cashShort = needPay && method === "tunai" && cashNum < due
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:gap-5 lg:@min-[42rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-4 md:gap-5">
        <SectionCard id="pengirim" icon={SendIcon} title="Pengirim">
          <div className="flex flex-col gap-3">
          <PartyPicker kind="senders" value={sender} onPick={setSender} />
          {errors.senderId ? <p role="alert" className="text-base md:text-sm text-danger">{errors.senderId}</p> : null}
          <PresetPicker value={preset} onChange={setPreset} cod={s.cod_fee_mode !== "none"} reseller={sender?.sender_kind === "reseller_dropship"} preview={{ sender: sender?.true_name ?? "Pengirim", brand: sender?.display_brand_name ?? null, outlet: w.tenant.name, recipientPhone: recipient?.phone ?? null }} />
          {errors.maskPreset ? <p role="alert" className="text-base md:text-sm text-danger">{errors.maskPreset}</p> : null}
        </div>
        </SectionCard>
        <SectionCard id="penerima" icon={PackageOpenIcon} title="Penerima & isi paket">
          <div className="flex flex-col gap-3">
          <PartyPicker kind="recipients" value={recipient} onPick={setRecipient} />
          {errors.recipientId ? <p role="alert" className="text-base md:text-sm text-danger">{errors.recipientId}</p> : null}
          <Field data-invalid={errors.content ? true : undefined}>
            <FieldLabel htmlFor="isi">Isi paket</FieldLabel>
            <Input id="isi" value={content} onChange={(e) => setContent(e.target.value)} maxLength={100} placeholder="Contoh: Pakaian" />
            {errors.content ? <FieldError>{errors.content}</FieldError> : null}
          </Field>
          <CheckboxField checked={ack} onCheckedChange={setAck}>
            {Number(d.quote?.is_dangerous_goods ?? 0) === 1 ? "Isi paket bukan barang terlarang" : "Isi paket bukan barang terlarang atau berbahaya"}
          </CheckboxField>
          {errors.prohibitedAck ? <p role="alert" className="text-base md:text-sm text-danger">{errors.prohibitedAck}</p> : null}
        </div>
        </SectionCard>
      </div>
      <div className="flex flex-col gap-4 md:gap-5">
        <Summary d={d} owner={owner} />
        {busy ? null : <RequoteCard s={s} owner={owner} expired={expired} pending={pending} act={act} />}
        <SectionCard id="bayar" icon={BanknoteIcon} title="Pembayaran loket">
          <div className="flex flex-col gap-3">
          {alreadyPaid ? (
            <FormAlert tone="safe" filled>Pembayaran {rp(due)} sudah tercatat lunas. {expired ? "Tidak perlu ditagih lagi: hitung ulang ongkir dulu, lalu terbitkan resi." : "Tekan tombol di bawah untuk menerbitkan resi."}</FormAlert>
          ) : s.counter_payment_status === "not_required" ? (
            <p className="text-base md:text-sm text-muted-foreground">Tidak ada yang dibayar di loket.</p>
          ) : (
            <>
              <ToggleGroup value={[method]} onValueChange={(v) => v[0] && setMethod(v[0] as Method)} variant="outline" aria-label="Cara bayar" className="w-full flex-wrap">
                <ToggleGroupItem value="qris">QRIS gerai</ToggleGroupItem>
                <ToggleGroupItem value="tunai">Tunai</ToggleGroupItem>
                <ToggleGroupItem value="transfer">Transfer</ToggleGroupItem>
                <ToggleGroupItem value="later">Bayar nanti</ToggleGroupItem>
              </ToggleGroup>
              {method === "tunai" ? (
                <Field data-invalid={errors.cashReceivedIdr ? true : undefined}>
                  <FieldLabel htmlFor="uang">Uang diterima</FieldLabel>
                  <Input id="uang" inputMode="numeric" value={cash} onChange={(e) => setCash(money(e.target.value))} className="tabular-nums" />
                  {cashNum >= due ? <p className="text-base md:text-sm font-medium text-safe tabular-nums">Kembalian {rp(cashNum - due)}</p> : <FieldDescription>Masukkan uang diterima minimal {rp(due)}.</FieldDescription>}
                </Field>
              ) : null}
              {method === "qris" || method === "transfer" ? <p className="text-base md:text-sm text-muted-foreground">Pastikan dana sudah masuk ke rekening/QRIS gerai sebelum menandai lunas.</p> : null}
            </>
          )}
          <BalanceAdvice owner={owner} sufficient={d.preflight?.balance_sufficient} balance={d.preflight} debitIdr={d.preflight?.estimated_debit_idr} />
          {msg ? <FormAlert>{msg}</FormAlert> : null}
          {s.dispatch_state === "failed" ? <SupportLink inv={s.slug} /> : null}
          {okMsg ? <FormAlert tone={busy ? "info" : "safe"}>{okMsg}</FormAlert> : null}
          {busy ? <FormAlert tone="warn" role="status">Status penerbitan sedang dipastikan ke Mengantar. Jangan buat ulang kiriman ini.</FormAlert> : null}
          {busy ? <div><Button type="button" variant="outline" onClick={reread} disabled={pending}><RefreshCwIcon aria-hidden className={pending ? "animate-spin" : ""} /> {pending ? "Memuat…" : "Muat Ulang Status"}</Button></div> : null}
          <Button className="hidden md:inline-flex" size="lg" onClick={submit} disabled={pending || busy || cashShort || expired}>
            <PrinterIcon aria-hidden /> {pending ? "Memproses…" : primary}
          </Button>
          {busy ? null : <CancelSection s={s} owner={owner} receipts={d.receipts} pending={pending} act={act} />}
        </div>
        </SectionCard>
      </div>
      <StickyActionBar mode="phone">
        <span className="flex flex-col text-base md:text-sm tabular-nums"><span className="text-muted-foreground">Total</span><strong>{rp(due)}</strong></span>
        <Button className="flex-1" size="lg" onClick={submit} disabled={pending || busy || cashShort || expired}>
          {pending ? "Memproses…" : alreadyPaid ? "Terbitkan & Cetak" : needPay ? "Tandai Lunas & Cetak" : "Simpan & Cetak"}
        </Button>
      </StickyActionBar>
    </div>
  )
}

interface Requote { cards: QuoteCard[]; serviceCode: string; paidIdr: number | null }

/**
 * Re-quote an INV that is not issued yet: its quote expired, Mengantar refused it, or the customer wants another courier.
 * A recorded payment is never changed: with one, only a service with the same counter amount can be used directly; any
 * other shows the difference. For a higher one the owner may let the gerai bear it (inline, exact amount, never by
 * itself); otherwise the old payment is voided first.
 */
function RequoteCard({ s, owner, expired, pending, act }: { s: Detail["shipment"]; owner: boolean; expired: boolean; pending: boolean; act: Act }) {
  const [list, setList] = useState<Requote | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const paid = s.counter_payment_status === "paid" ? s.counter_due_idr : null
  const cod = s.cod_fee_mode !== "none"
  const price = (c: QuoteCard) => (cod ? c.codCollectionTotalIdr : c.counterDueIdr)
  const cards = (list?.cards ?? []).filter((c) => c.available).sort((a, b) => price(a) - price(b))
  // The courier this INV uses now is never just missing from the list: it says why.
  const gone = list?.cards.find((c) => c.serviceCode === list.serviceCode && !c.available)
  async function load() {
    setAsking(null)
    try {
      setList(await api<Requote>(`/shipments/${s.slug}/requote`, { body: {} }))
    } catch (err) {
      setList(null)
      throw err
    }
  }
  const use = async (c: QuoteCard, absorbIdr?: number) => {
    const body = { serviceCode: c.serviceCode, counterDueIdr: c.counterDueIdr, codCollectionTotalIdr: c.codCollectionTotalIdr, senderCodPayableIdr: c.senderCodPayableIdr, absorbIdr }
    // Used or refused (the price moved), the list on screen is spent.
    await act(
      () => api(`/shipments/${s.slug}/requote`, { body }),
      absorbIdr ? `Ongkir diperbarui: ${c.name}. Selisih ${rp(absorbIdr)} ditanggung gerai, pelanggan tidak ditagih lagi.` : `Ongkir diperbarui: ${c.name}, bayar di loket ${rp(c.counterDueIdr)}.`,
    )
    setList(null)
  }
  return (
    <SectionCard id="hitung-ulang" icon={RefreshCwIcon} title="Hitung ulang ongkir">
      <div className="flex flex-col gap-3">
        {expired ? (
          <FormAlert tone="warn">Ongkir INV ini sudah kedaluwarsa. Hitung ulang dulu sebelum {paid === null ? "menerima pembayaran" : "menerbitkan resi"}.</FormAlert>
        ) : (
          <p className="text-base text-muted-foreground md:text-sm">{s.dispatch_state === "failed" ? "Bila kurir ini tetap ditolak, pilih ekspedisi lain untuk INV yang sama." : "Ganti ekspedisi atau perbarui ongkir untuk INV yang sama."}</p>
        )}
        <div>
          <Button type="button" variant={expired ? "default" : "outline"} disabled={pending} onClick={() => void act(load)}>
            <RefreshCwIcon aria-hidden /> {pending ? "Memproses…" : "Hitung Ulang Ongkir"}
          </Button>
        </div>
        {list && paid !== null ? (
          <p className="text-base md:text-sm text-muted-foreground">
            Sudah dibayar <strong className="text-foreground tabular-nums">{rp(paid)}</strong>. Ekspedisi dengan tagihan yang sama bisa langsung dipakai tanpa menagih lagi. {cards.some((c) => c.counterDueIdr > paid) ? (owner ? "Bila tagihannya lebih besar, gerai bisa menanggung selisihnya. " : "Bila tagihannya lebih besar, minta pemilik gerai menanggung selisihnya dari halaman ini. ") : ""}Cara lain untuk tagihan yang berbeda: {owner ? "batalkan pembayaran lama dulu (di bagian Pembayaran loket)" : "minta pemilik gerai membatalkan pembayaran lama"}, pakai ekspedisinya, lalu catat pembayaran baru.
          </p>
        ) : null}
        {list && cards.length === 0 ? <p className="text-base md:text-sm text-muted-foreground">Tidak ada ekspedisi yang tersedia untuk kiriman ini. {paid === null ? "Batalkan kiriman ini" : owner ? "Batalkan pembayaran dan kiriman ini" : "Minta pemilik gerai membatalkan pembayaran lama, batalkan kiriman ini"}, lalu buat kiriman baru.</p> : null}
        {gone ? (
          <div className="rounded-lg border bg-slate-50/60 px-3 py-2 text-base md:text-sm">
            <p className="font-medium text-muted-foreground">{gone.name}<span className="font-normal"> · dipakai sekarang</span></p>
            <p className="text-muted-foreground">{gone.unavailableReason}</p>
          </div>
        ) : null}
        {cards.length ? (
          <ul aria-label="Ekspedisi yang tersedia" className="divide-y rounded-lg border">
            {cards.map((c) => {
              const diff = paid === null ? 0 : c.counterDueIdr - paid
              const absorb = owner && diff > 0
              const profit = c.estimatedProfitIdr
              return (
                <li key={c.serviceCode} className="px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 text-base md:text-sm">
                      <p className="font-medium">{c.name}{c.serviceCode === list?.serviceCode ? <span className="font-normal text-muted-foreground"> · dipakai sekarang</span> : null}</p>
                      <p className="text-muted-foreground tabular-nums">Bayar di loket {rp(c.counterDueIdr)}{cod ? ` · ditagih ke penerima ${rp(c.codCollectionTotalIdr)}` : ""}{cod && s.cod_fee_mode !== "dfod" ? ` · cair ke pengirim ${rp(c.senderCodPayableIdr)}` : ""}{c.eta ? ` · ${c.eta}` : ""}</p>
                      {c.minipack ? <p className="text-sm text-warn md:text-xs">Minipack: maks. 0,3 kg, lebih berat dibatalkan Lion</p> : null}
                      {cardWeightAdvisory(c) ? <p data-weight-advisory className="text-sm text-warn md:text-xs">{cardWeightAdvisory(c)}</p> : null}
                      {diff ? <p className="font-medium text-warn tabular-nums">{diff > 0 ? `Kurang ${rp(diff)}` : `Lebih ${rp(-diff)}`} dari yang sudah dibayar</p> : null}
                    </div>
                    {absorb ? (
                      <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={`Tanggung selisih ${c.name}`} aria-expanded={asking === c.serviceCode} disabled={pending} onClick={() => setAsking(asking === c.serviceCode ? null : c.serviceCode)}>Tanggung selisih</Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={`Pakai ${c.name}`} disabled={pending || diff !== 0} onClick={() => void use(c)}>Pakai</Button>
                    )}
                  </div>
                  {absorb && asking === c.serviceCode ? (
                    <div role="group" aria-label={`Gerai tanggung selisih ${c.name}`} className="mt-2 flex flex-col gap-2 border-t pt-3 pb-1 text-base md:text-sm">
                      <p>
                        Pelanggan tidak ditagih lagi dan bukti bayarnya tetap {rp(paid ?? 0)}. Selisih <strong className="whitespace-nowrap tabular-nums">{rp(diff)}</strong> dicatat sebagai promo dari gerai.
                      </p>
                      {profit === undefined ? null : (
                        <p className={`tabular-nums ${profit - diff < 0 ? "font-medium text-danger" : "text-muted-foreground"}`}>
                          Estimasi laba INV ini: <span className="whitespace-nowrap">{rp(profit)}</span> − <span className="whitespace-nowrap">{rp(diff)}</span> = <span className="whitespace-nowrap">{rp(profit - diff)}</span>{profit - diff < 0 ? ". Gerai rugi di INV ini." : "."}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" className="tabular-nums" disabled={pending} onClick={() => void use(c, diff)}>Gerai tanggung selisih {rp(diff)}</Button>
                        <Button type="button" variant="ghost" disabled={pending} onClick={(e) => { e.currentTarget.closest("li")?.querySelector<HTMLElement>("[aria-expanded]")?.focus(); setAsking(null) }}>Tidak jadi</Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
    </SectionCard>
  )
}
