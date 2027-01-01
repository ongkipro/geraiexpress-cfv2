import { Link } from "@tanstack/react-router"
import { AlertTriangleIcon, CheckIcon, ClockIcon, CopyIcon, ExternalLinkIcon, HistoryIcon, MapPinIcon, MessageCircleIcon, ReceiptIcon, RefreshCwIcon, RotateCcwIcon, SendIcon, UserIcon } from "lucide-react"
import { useState } from "react"
import { EventIcon, TIMELINE_ROW } from "../../../components/admin/event-icon"
import { AnchorButton, LinkButton } from "../../../components/admin/link-button"
import { Panel, SectionCard, StatusBadge, StickyActionBar } from "../../../components/admin/page"
import { ReasonForm } from "../../../components/admin/reason-form"
import { FormAlert } from "../../../components/auth/auth-card"
import { BalanceAdvice } from "../../../components/balance-advice"
import { PRESET_LABEL, type MaskPreset } from "../../../components/masking/preset-picker"
import { Button } from "../../../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import { shareProofUrl } from "../../../lib/share-proof"
import { STATUS_LABEL, courierCancelledText, courierLabel, eventLabel, isPickupFailed, statusLabel } from "../../../lib/status"
import { PrintDrawer } from "../../../print/drawer"
import { ProofButton } from "../../../print/proof"
import { useWorkspace } from "../../../shell/workspace"
import { rp } from "../../kasir/quote-panel"
import { ShipmentTicketsCard } from "../../tiket/shipment-section"
import { PayDialog, type PayMethod } from "../pay-dialog"
import { COND_LABEL } from "../retur/condition"
import { CancelSection } from "./cancel"
import { ReleaseSection } from "./release"
import { CodPayout, VoidPayout } from "./cod-payout"
import { ShipmentProgress, SimulateStatus, DeliveryProofs } from "./progress"
import { Summary, Fact } from "./summary"
import { SupportLink } from "./support-link"
import { type Detail, STATE_LABEL, UNSETTLED, refusedByCourier, pastCancel, kendalaBucket, METHOD_NAME, EVENT_SOURCE, fmtWib, statusTone, newKey, rereadAnswer, type Act } from "./types"

export function IssuedView({ d, owner, reload, openPrint = false }: { d: Detail; owner: boolean; reload: () => Promise<Detail | null>; openPrint?: boolean }) {
  const s = d.shipment
  const w = useWorkspace()
  const [msg, setMsg] = useState<{ tone: "safe" | "danger" | "info"; text: string } | null>(null)
  const [pending, setPending] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [payErr, setPayErr] = useState<string | null>(null)
  const [payKey, setPayKey] = useState(newKey)
  // The payment was recorded or voided, whether its answer arrived or not: that attempt is over. Its dialog must not come
  // back after a void, and its key must never be sent again, also when the dialog was closed before the re-read came.
  const [seenPay, setSeenPay] = useState(s.counter_payment_status)
  if (seenPay !== s.counter_payment_status) {
    setSeenPay(s.counter_payment_status)
    setPayOpen(false)
    setPayErr(null)
    setPayKey(newKey())
  }

  const act: Act = async (fn, okText) => {
    if (pending) return false
    setPending(true)
    setMsg(null)
    try {
      await fn()
      if (okText) setMsg({ tone: "safe", text: okText })
      return true
    } catch (err) {
      setMsg({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal. Coba lagi." })
      return false
    } finally {
      setPending(false)
      reload()
    }
  }
  /** Reads the issue back. Only a resi is good news; another state is explained by the panel the re-read brings, the same one says so here. */
  const reconcile = () =>
    act(async () => {
      const r = await api<{ state: string }>(`/shipments/${s.slug}/reconcile`, { body: {} })
      if (r.state === "issued") setMsg({ tone: "safe", text: "Pemeriksaan selesai: resi sudah terbit." })
      else if (r.state === s.dispatch_state) setMsg({ tone: "info", text: "Sudah diperiksa ke Mengantar, statusnya belum pasti. Coba lagi beberapa saat lagi." })
    })
  async function reread() {
    if (pending) return
    setPending(true)
    setMsg(null)
    const now = await reload()
    setPending(false)
    const text = rereadAnswer(d, now)
    if (text) setMsg({ tone: now ? "info" : "danger", text })
  }
  async function syncNow() {
    if (syncing) return
    setSyncing(true)
    setMsg(null)
    try {
      const r = await api<{ synced: boolean; changed: boolean; status: string; eventsAdded: number; note?: string }>(`/shipments/${s.slug}/sync`, { body: {} })
      if (!r.synced) setMsg({ tone: "danger", text: r.note ?? "Sinkronisasi status ke Mengantar belum berhasil." })
      else if (r.changed || r.eventsAdded > 0) setMsg({ tone: "safe", text: `Status disinkronkan dari Mengantar: ${statusLabel(r.status)} (${r.eventsAdded} kabar baru).` })
      else setMsg({ tone: "safe", text: r.note ?? `Status terbaru di Mengantar: ${statusLabel(r.status)}.` })
    } catch (err) {
      setMsg({ tone: "danger", text: err instanceof ApiError ? err.body.message : "Gagal menyinkronkan status dari Mengantar." })
    } finally {
      setSyncing(false)
      reload()
    }
  }
  async function confirmPay(method: PayMethod, cashReceivedIdr: number | undefined) {
    if (pending) return
    setPending(true)
    setPayErr(null)
    setMsg(null)
    try {
      const res = await fetch(`/api/app/shipments/${s.slug}/payment`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "idempotency-key": payKey },
        body: JSON.stringify({ method, cashReceivedIdr }),
      })
      const j = (await res.json().catch(() => null)) as { ok: boolean; error?: { message: string } } | null
      if (!j?.ok) {
        setPayErr(j?.error?.message ?? "Pembayaran gagal dicatat.")
        return
      }
      setPayOpen(false)
      setPayKey(newKey())
      setMsg({ tone: "safe", text: `INV ${s.slug.toUpperCase()} ditandai lunas (${METHOD_NAME[method] ?? method}).` })
    } catch {
      setPayErr("Koneksi terputus saat mencatat pembayaran.")
    } finally {
      setPending(false)
      reload()
    }
  }
  function copyAwb() {
    if (!s.awb_number) return
    navigator.clipboard?.writeText(s.awb_number)?.then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      },
      () => undefined,
    )
  }

  let printedSenderName: string | null = null
  let printedSenderPhone: string | null = null
  if (s.mask_snapshot_json) {
    try {
      const snap = JSON.parse(s.mask_snapshot_json) as { sender?: { name?: string; phone?: string } }
      printedSenderName = snap.sender?.name ?? null
      printedSenderPhone = snap.sender?.phone ?? null
    } catch {
      // ignore invalid JSON
    }
  }
  const isRts = s.status.startsWith("rts_") || s.status === "provider_returned"
  const bucket = kendalaBucket(s)
  const events = d.events ?? []
  // The courier cancelled an INV we issued: no label (the server's own rule, which reads the courier's status: after
  // Meja Retur the shown one is the return's), and a next step per state. Once the parcel left the desk, also when it
  // came back, the server never cancels it.
  const courierCancelled = s.dispatch_state === "issued" && s.provider_status === "cancelled"
  const closedElsewhere = ["rts_in_transit", "provider_returned"].includes(s.status) && !!s.return_closed_elsewhere_at
  const leftDesk = courierCancelled && (s.custody_stage ?? "none") !== "none"
  const cancelNotice = d.cancel_refused
    ? "Mengantar tidak bisa menghapus kiriman ini. Buat Tiket untuk menanyakannya."
    : leftDesk
    ? s.custody_stage !== "handed_to_courier"
      ? null
      : "Ekspedisi membatalkan kiriman ini setelah paket diserahkan. Minta paket kembali ke kurir dan tanyakan ongkirnya ke Mengantar lewat Buat Tiket. Saat paket tiba, pindai di Meja Retur."
    : courierCancelled && s.counter_payment_status === "paid"
      ? owner
        ? "Ekspedisi membatalkan kiriman ini. Batalkan pembayaran dan kembalikan uang pelanggan, lalu tekan Batalkan Kiriman."
        : "Ekspedisi membatalkan kiriman ini. Minta pemilik gerai membatalkan pembayaran lebih dulu."
      : d.courier_cancelled
        ? courierCancelledText(owner && s.cod_fee_mode === "none")
        : null
  const ret = d.return_intake ?? null
  const counterPayment = (
    <Fact
      caption="Pembayaran loket"
      action={s.counter_payment_status === "unpaid" ? (s.provider_status === "cancelled" ? null :
        <Button type="button" variant="outline" size="sm" onClick={() => { setPayErr(null); setPayOpen(true) }}>
          Tandai Lunas
        </Button>
      ) : s.dispatch_state === "issued" && s.counter_payment_status === "paid" && (courierCancelled || Number(s.print_count ?? 0) > 0) ? <ProofButton slug={s.slug} /> : null}
    >
      <StatusBadge tone={s.counter_payment_status === "paid" ? "safe" : s.counter_payment_status === "unpaid" ? "warn" : "muted"}>
        {s.counter_payment_status === "paid"
          ? `Lunas${s.counter_payment_method ? ` · ${METHOD_NAME[String(s.counter_payment_method)] ?? String(s.counter_payment_method)}` : ""}`
          : s.counter_payment_status === "unpaid"
            ? "Belum dibayar"
            : "Tanpa tagihan loket"}
      </StatusBadge>
    </Fact>
  )

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:gap-5 lg:@min-[42rem]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-4 md:gap-5">
        <Panel className="flex flex-col gap-4">
          {s.dispatch_state === "issued" ? (
            <>
              <div className="flex justify-end">
                <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={syncing ? "Menyinkronkan…" : "Sinkronkan Status"} onClick={syncNow} disabled={syncing}>
                  <RefreshCwIcon aria-hidden className={syncing ? "animate-spin" : ""} /> {syncing ? "Menyinkronkan…" : <>Sinkronkan<span className="max-md:hidden"> Status</span></>}
                </Button>
              </div>
              {cancelNotice ? (
                <FormAlert tone="warn" role="status" filled>{cancelNotice}</FormAlert>
              ) : (
                <ShipmentProgress pickup={d.pickup} returnElsewhere={d.return_elsewhere || closedElsewhere} returnFinished={d.return_finished} dispatchState={s.dispatch_state} status={s.status} events={events} createdAt={s.created_at ? Number(s.created_at) : null} courier={courierLabel(s.courier_code)} />
              )}
              {/* Owner 2026-12-09 (iPhone): the facts are one list of rows — caption and value at the left edge, the
                  row's one action at the right edge, hairlines between — instead of loose wrapped lines. */}
              <div className="divide-y rounded-lg border px-3">
                <Fact
                  caption={`Resi · ${courierLabel(s.courier_code)}`}
                  action={s.awb_number ? (
                    <Button type="button" variant="outline" size="sm" onClick={copyAwb}>
                      {copied ? <><CheckIcon aria-hidden /> Tersalin</> : <><CopyIcon aria-hidden /> Salin Resi</>}
                    </Button>
                  ) : null}
                >
                  <strong className="font-mono break-all tabular-nums">{s.awb_number}</strong>
                  {s.sorting_code ? <span className="block text-sm font-normal text-muted-foreground md:text-xs">Kode sortir {String(s.sorting_code)}</span> : null}
                </Fact>
                {counterPayment}
                {s.pickup_batch_id ? (
                  <SuratJalan
                    slug={s.slug}
                    batch={s.pickup_batch_id}
                    canUndo={owner && s.custody_stage === "handed_to_courier" && s.provider_status === "ready_for_pickup"}
                    onUndone={() => {
                      setMsg({ tone: "safe", text: "Serah terima paket ini dibatalkan. Paket bisa dipindai lagi ke Surat Jalan baru." })
                      reload()
                    }}
                  />
                ) : null}
                {s.provider_status === "delivered" ? <DeliveryProofs slug={s.slug} /> : null}
                {s.awb_number && s.status !== "cancelled" ? (
                  <Fact
                    caption="Bukti untuk pengirim"
                    action={
                      <AnchorButton variant="outline" size="sm" href={shareProofUrl({ slug: s.slug, courierCode: s.courier_code, awb: s.awb_number, dueIdr: s.counter_due_idr, paymentStatus: s.counter_payment_status, preset: s.mask_preset, senderPhone: d.sender?.true_phone ?? null, miniSiteHost: w.tenant.miniSiteHost })} target="_blank" rel="noopener noreferrer">
                        <MessageCircleIcon aria-hidden /> Kirim Bukti via WA
                      </AnchorButton>
                    }
                  >
                    {d.sender?.true_phone ? "Ke nomor pengirim" : "Lewat WhatsApp"}
                  </Fact>
                ) : null}
                {s.mask_preset && s.mask_preset !== "standar_gerai" ? <Reveal slug={s.slug} preset={s.mask_preset} /> : null}
              </div>
              {isRts || bucket ? (
                <div className="flex flex-wrap items-center gap-2">
                  {isRts ? (
                    <LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "retur" } as never}>
                      <RotateCcwIcon aria-hidden data-icon="inline-start" /> Buka Meja Retur
                    </LinkButton>
                  ) : null}
                  {bucket ? (
                    <LinkButton variant="outline" size="sm" to="/kiriman" search={{ tab: "kendala", bucket } as never}>
                      <AlertTriangleIcon aria-hidden data-icon="inline-start" /> Buka Kendala &amp; Klaim
                    </LinkButton>
                  ) : null}
                </div>
              ) : null}
              {/* DEC-260 (TASK-725): on phones `Cetak Label` is the page's one commit bar at the bottom (over the bottom
                  navigation, like the /kasir bar); on desktop it stays in place. */}
              {courierCancelled ? null : (
                <StickyActionBar mode="responsive" className="block max-md:block">
                  <PrintDrawer slug={s.slug} printCount={Number(s.print_count ?? 0)} firstPrintedAt={(s.first_printed_at as number | null) ?? null} onPrinted={reload} defaultOpen={openPrint && !s.print_count} />
                </StickyActionBar>
              )}
              {["buyer_bears_fee", "sender_bears_fee", "cod_all_in"].includes(s.cod_fee_mode) ? <CodPayout d={d} owner={owner} reload={reload} /> : null}
              {owner && w.hints.sandboxTools ? <SimulateStatus slug={s.slug} reload={reload} /> : null}
            </>
          ) : s.dispatch_state === "provider_unpaid_hold" ? (
            <>
              {s.provider_status === "cancelled" ? (
                // Nothing to pay at Mengantar any more: only our own cancel is left.
                <FormAlert tone="warn" role="status" filled>{courierCancelledText(false)}</FormAlert>
              ) : (
                <div className="flex flex-col gap-3 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
                  <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><AlertTriangleIcon aria-hidden className="size-4 shrink-0" /> {d.cause === "balance" ? STATE_LABEL.provider_unpaid_hold : d.cause === "awb_pending" ? "Menunggu nomor resi" : STATE_LABEL.reconciliation_needed}</p>
                  {/* `balance` is only ever the cause of a Non-COD INV (`noResi`), so the pay button is always right below. */}
                  <p className="text-base md:text-sm">{d.cause !== "balance" ? <>{d.cause_message} Label belum bisa dicetak.</> : owner ? "Resi belum terbit. Pastikan saldo cukup, lalu tekan tombol di bawah." : "Resi belum terbit karena menunggu saldo Mengantar. Beri tahu pemilik gerai."}</p>
                  {d.cause === "balance" ? <BalanceAdvice held owner={owner} sufficient={d.preflight?.balance_sufficient} balance={d.preflight} debitIdr={d.preflight?.estimated_debit_idr} /> : null}
                  {/* A COD order has nothing to pay: the next automatic check moves it on. */}
                  {s.cod_fee_mode !== "none" ? <div><Button variant="outline" onClick={reread} disabled={pending}><RefreshCwIcon aria-hidden className={pending ? "animate-spin" : ""} /> {pending ? "Memuat…" : "Muat Ulang Status"}</Button></div> : <div><Button className="h-auto min-h-11 py-2 whitespace-normal md:min-h-9" onClick={() => act(() => api(`/shipments/${s.slug}/pay-unpaid`, { body: {} }), "Pembayaran ke Mengantar berhasil dan resi diterbitkan.")} disabled={pending}>{pending ? "Memproses…" : d.cause === "balance" ? "Bayar ke Mengantar & Terbitkan Resi" : "Periksa Lagi ke Mengantar"}</Button></div>}
                  <SupportLink inv={s.slug} />
                </div>
              )}
              <div className="divide-y rounded-lg border px-3">{counterPayment}</div>
            </>
          ) : s.dispatch_state === "cancel_in_flight" ? (
            <div className="flex flex-col gap-3 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><ClockIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.cancel_in_flight}</p>
              <p className="text-base md:text-sm">Pembatalan sedang diproses di Mengantar. <strong>Jangan serahkan paket ini ke kurir dulu.</strong> Tunggu sebentar, lalu muat ulang.</p>
              <div>
                <Button variant="outline" onClick={reread} disabled={pending}><RefreshCwIcon aria-hidden className={pending ? "animate-spin" : ""} /> {pending ? "Memuat…" : "Muat Ulang Status"}</Button>
              </div>
            </div>
          ) : s.dispatch_state === "cancel_unknown" ? (
            // No separate check here: Mengantar's answer is read only by the cancellation itself (`CancelSection` below).
            <div className="flex flex-col gap-2 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><AlertTriangleIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.cancel_unknown}</p>
              <p className="text-base md:text-sm">Mengantar belum memastikan apakah kiriman ini sudah batal. <strong>Jangan serahkan paket ini ke kurir dulu.</strong></p>
            </div>
          ) : s.dispatch_state === "reconciliation_needed" ? (
            <div className="flex flex-col gap-3 rounded-lg border border-warn/35 bg-warn-bg/45 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn md:text-base"><ClockIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.reconciliation_needed}</p>
              <p className="text-base md:text-sm text-muted-foreground">Status kiriman di Mengantar perlu dipastikan ulang agar tidak terjadi pengiriman ganda.</p>
              <div>
                <Button onClick={reconcile} disabled={pending}>
                  <RefreshCwIcon aria-hidden className={pending ? "animate-spin" : ""} /> {pending ? "Memeriksa…" : "Periksa Status ke Mengantar"}
                </Button>
              </div>
              {owner && d.release_opens_at != null ? <ReleaseSection d={d} reload={reload} onDone={(text) => setMsg({ tone: "safe", text })} /> : null}
            </div>
          ) : refusedByCourier(s) ? (
            <div className="flex flex-col gap-2 rounded-lg border border-danger/35 bg-danger-bg/50 p-3.5">
              <p className="flex items-center gap-2 text-sm font-semibold text-danger md:text-base"><AlertTriangleIcon aria-hidden className="size-4 shrink-0" /> {STATE_LABEL.failed}</p>
              <p className="text-base md:text-sm">{s.dispatch_error ?? "Kurir menolak kiriman ini. Batalkan INV ini, lalu buat kiriman baru dengan kurir lain."}</p>
              <SupportLink inv={s.slug} />
            </div>
          ) : (
            <ShipmentProgress dispatchState={s.dispatch_state} status={s.status} events={events} createdAt={s.created_at ? Number(s.created_at) : null} courier={courierLabel(s.courier_code)} />
          )}
          {msg ? (
            // An answer that settled nothing yet is not a success.
            <FormAlert tone={msg.tone !== "safe" ? msg.tone : UNSETTLED.includes(s.dispatch_state) || refusedByCourier(s) ? "info" : "safe"}>{msg.text}</FormAlert>
          ) : null}
          {s.dispatch_state !== "cancelled" && s.dispatch_state !== "cancel_in_flight" ? <CancelSection s={s} owner={owner} receipts={d.receipts} pending={pending} act={act} leftDesk={pastCancel(s)} /> : null}
        </Panel>

        <div className="@container"><div className="grid gap-4 @[30rem]:grid-cols-2">
          <SectionCard
            id="info-pengirim"
            icon={SendIcon} title="Pengirim"
            inlineAction
            action={
              d.sender ? (
                <Link to="/kontak/pengirim/$id" params={{ id: d.sender.id }} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline max-md:min-h-11 max-md:text-sm">
                  Riwayat <ExternalLinkIcon aria-hidden className="size-3" />
                </Link>
              ) : null
            }
          >
            {d.sender ? (
              <div className="flex flex-col gap-1 text-sm">
                <p className="flex items-center gap-1.5 font-semibold text-slate-950">
                  <UserIcon aria-hidden className="size-4 text-muted-foreground" />
                  {d.sender.display_brand_name ?? d.sender.true_name}
                </p>
                {d.sender.display_brand_name ? <p className="text-xs text-muted-foreground">Pengirim asli: {d.sender.true_name}</p> : null}
                <p className="text-muted-foreground tabular-nums">{d.sender.true_phone}</p>
                {d.sender.true_area_label ? <p className="text-xs text-muted-foreground">{d.sender.true_area_label}</p> : null}
              </div>
            ) : (
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-semibold text-slate-950">{printedSenderName ?? "Pengirim disamarkan"}</p>
                {printedSenderPhone ? <p className="text-muted-foreground tabular-nums">{printedSenderPhone}</p> : null}
              </div>
            )}
          </SectionCard>

          <SectionCard
            id="info-penerima"
            icon={MapPinIcon} title="Penerima"
            inlineAction
            action={
              d.recipient ? (
                <Link to="/kontak/penerima/$id" params={{ id: d.recipient.id }} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline max-md:min-h-11 max-md:text-sm">
                  Riwayat <ExternalLinkIcon aria-hidden className="size-3" />
                </Link>
              ) : null
            }
          >
            {d.recipient ? (
              <div className="flex flex-col gap-1 text-sm">
                <p className="flex items-center gap-1.5 font-semibold text-slate-950">
                  <UserIcon aria-hidden className="size-4 text-muted-foreground" />
                  {d.recipient.name}
                </p>
                <p className="text-muted-foreground tabular-nums">{d.recipient.phone}</p>
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <MapPinIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    {d.recipient.street_address}
                    {d.recipient.subdistrict_name ? `, ${d.recipient.subdistrict_name}` : ""}
                    {d.recipient.postal_code ? ` ${d.recipient.postal_code}` : ""}
                  </span>
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Data penerima belum tercatat.</p>
            )}
          </SectionCard>
        </div></div>

        {ret ? (
          <SectionCard id="retur" icon={RotateCcwIcon} title="Retur">
            <div className="flex flex-col gap-1 text-base md:text-sm tabular-nums">
              <p>Diterima {fmtWib(ret.intake_at)} WIB · Kondisi {COND_LABEL[ret.condition] ?? ret.condition}</p>
              {ret.note ? <p className="break-words text-muted-foreground">Catatan: {ret.note}</p> : null}
              {ret.has_photo ? <a href={`/api/app/returns/${s.slug}/foto`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 w-fit items-center font-medium text-primary underline-offset-4 hover:underline md:min-h-6">Lihat foto paket</a> : null}
              {ret.handback_at ? <p className="break-words">Diserahkan {fmtWib(ret.handback_at)} WIB · {ret.handback_method === "code" ? "dengan Kode Ambil" : `tanpa kode, alasan: ${ret.handback_reason ?? "—"}`}</p> : null}
            </div>
          </SectionCard>
        ) : closedElsewhere ? (
          <SectionCard id="retur" icon={RotateCcwIcon} title="Retur">
            <p className="text-base md:text-sm tabular-nums">Ditutup {fmtWib(Number(s.return_closed_elsewhere_at))} WIB: diterima di alamat retur lain. Jika paketnya tetap tiba di gerai, pindai di Meja Retur.</p>
          </SectionCard>
        ) : null}

        <SectionCard
          id="checkpoint-pengiriman"
          icon={HistoryIcon} title="Riwayat Proses"
          description={s.last_polled_at ? `Sinkron terakhir ${fmtWib(Number(s.last_polled_at))} WIB` : undefined}
        >
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {s.dispatch_state === "cancelled" ? "Kiriman dibatalkan sebelum ada kabar dari ekspedisi." : <>Belum ada kabar dari ekspedisi.{s.dispatch_state === "issued" ? <> Klik <strong>Sinkronkan Status</strong> untuk menarik status terbaru dari Mengantar.</> : null}</>}
            </p>
          ) : (
            <ol className="flex flex-col">
              {events.map((ev, idx) => {
                // Local custody events store their status key as the text: show its label, never the key (AGENTS.md §2).
                const known = (t: string | null) => (t ? STATUS_LABEL[t] ?? t : null)
                // The badge names this event (PICKUP FAILED is "Penjemputan gagal", not the summary "Siap dijemput").
                const event = eventLabel(ev.raw_category, ev.mapped_status)
                const title = known(ev.status_text) || event || known(ev.raw_category) || "Pembaruan status"
                return (
                <li key={`${ev.event_at}-${idx}`} className={TIMELINE_ROW}>
                  <EventIcon category={ev.raw_category} status={ev.mapped_status ?? ev.status_text} latest={idx === 0} />
                  <div className="flex min-w-0 flex-col gap-0.5 pt-0.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">
                      {title}
                    </span>
                    {/* History-only categories (no mapped status) still get their Indonesian name, in a neutral tone. */}
                    {event && event !== title ? (
                      <StatusBadge tone={isPickupFailed(ev.raw_category) ? "warn" : ev.mapped_status ? statusTone("issued", ev.mapped_status) : "muted"}>{event}</StatusBadge>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {fmtWib(ev.event_at)} WIB · {EVENT_SOURCE[ev.source] ?? ev.source}
                  </p>
                  </div>
                </li>
                )
              })}
            </ol>
          )}
        </SectionCard>
      </div>

      <div className="flex flex-col gap-4 md:gap-5">
        <Summary d={d} owner={owner} />
        {/* DEC-275: Mengantar tickets need a resi (courier and resi come from this INV on the server). */}
        {s.dispatch_state === "issued" && s.awb_number ? <ShipmentTicketsCard slug={s.slug} courier={s.courier_code} trackingId={s.awb_number} /> : null}
        {d.receipts.length > 0 ? (
          <SectionCard id="riwayat-bayar" icon={ReceiptIcon} title="Riwayat Pembayaran Loket">
            <ul className="divide-y divide-slate-100 text-sm">
              {d.receipts.map((rc) => {
                const isVoid = rc.event === "void_payment" || rc.event === "void"
                const isPayout = rc.event === "sender_cod_payout"
                const isVoidPayout = rc.event === "void_sender_payout"
                const methodLabel = METHOD_NAME[rc.method] ?? rc.method
                const title = isVoid
                  ? "Pembayaran dibatalkan"
                  : isPayout
                    ? `Pencairan COD · ${methodLabel}`
                    : isVoidPayout
                      ? "Batal Pencairan COD"
                      : `Lunas · ${methodLabel}`
                const tone = isVoid || isVoidPayout ? "text-danger" : isPayout ? "text-primary" : "text-safe"
                const prefix = isVoid || isPayout ? "-" : ""
                return (
                  <li key={rc.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 tabular-nums">
                    <div>
                      <span className="font-medium">{title}</span>
                      <span className="block text-xs text-muted-foreground">{fmtWib(rc.created_at)} WIB</span>
                    </div>
                    <span className={`font-semibold ${tone}`}>
                      {prefix}{rp(rc.amount_idr)}
                    </span>
                    {owner && isPayout && !d.receipts.some((x) => x.voids_receipt_id === rc.id) ? <VoidPayout slug={s.slug} receiptId={rc.id} reload={reload} /> : null}
                  </li>
                )
              })}
            </ul>
          </SectionCard>
        ) : null}
      </div>

      <PayDialog open={payOpen && s.counter_payment_status === "unpaid" && s.provider_status !== "cancelled"} slug={s.slug} dueIdr={s.counter_due_idr} busy={pending} error={payErr} onClose={() => setPayOpen(false)} onConfirm={(method, cashIdr) => void confirmPay(method, cashIdr)} />
    </div>
  )
}

function Reveal({ slug, preset }: { slug: string; preset: MaskPreset }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [who, setWho] = useState<{ name: string; phone: string; brand: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  if (who) return <Fact caption="Pengirim asli"><strong>{who.name}</strong> · {who.phone}{who.brand ? ` (toko ${who.brand})` : ""}</Fact>
  if (!open) return <Fact caption="Label" action={<Button variant="outline" size="sm" onClick={() => setOpen(true)}>Lihat Pengirim Asli</Button>}>{PRESET_LABEL[preset]}</Fact>
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending) return
        setPending(true)
        setError(null)
        try {
          setWho(await api(`/shipments/${slug}/reveal-sender`, { body: { reason } }))
        } catch (err) {
          setError(err instanceof ApiError ? err.body.message : "Gagal.")
        } finally {
          setPending(false)
        }
      }}
      className="flex flex-col gap-2 py-3"
      noValidate
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="alasan-buka">Alasan membuka data pengirim asli (dicatat)</FieldLabel>
        <Input id="alasan-buka" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        {error ? <FieldError>{error}</FieldError> : <FieldDescription>Minimal 5 karakter.</FieldDescription>}
      </Field>
      <div className="flex gap-2"><Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Membuka…" : "Buka"}</Button><Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>Batal</Button></div>
    </form>
  )
}

/** The handover of this INV. `Paket Masih di Gerai` (owner, spec 04 §1.8): signed for, but the courier left it here. */
function SuratJalan({ slug, batch, canUndo, onUndone }: { slug: string; batch: string; canUndo: boolean; onUndone: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Fact caption="Surat Jalan" action={canUndo && !open ? <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Paket Masih di Gerai</Button> : null}>
        <Link to="/kiriman/pickup/$batch" params={{ batch }} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline md:min-h-6">Lihat bukti serah terima</Link>
      </Fact>
      {canUndo && open ? (
        <ReasonForm
          title="Paket masih di gerai"
          label="Alasan paket masih di gerai (dicatat)"
          hint="Hanya serah terima paket ini yang dibatalkan; paketnya kembali ke antrean Pickup. Status dan jadwal jemput di Mengantar tidak berubah."
          submitLabel="Ya, Batalkan Serah Terima"
          onSubmit={(reason) => api(`/shipments/${slug}/still-here`, { body: { reason } }).then(onUndone)}
          onCancel={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}
