import { Link } from "@tanstack/react-router"
import { HistoryIcon, PackageCheckIcon, PackageIcon, PlusIcon, TruckIcon, Undo2Icon } from "lucide-react"
import { CourierLogo } from "../../../components/admin/courier-logo"
import { DataTableShell } from "../../../components/admin/data-table"
import { LinkButton } from "../../../components/admin/link-button"
import { MetricCard, MetricGrid, SectionCard, StatusBadge } from "../../../components/admin/page"
import { DEFAULT_PAGE_SIZE, PageNav } from "../../../components/admin/pagination"
import { courierLabel, eventLabel, statusLabel } from "../../../lib/status"
import { EmptyState, ErrorState, LoadingState } from "../../../shell/states"
import { rp } from "../../kasir/quote-panel"
import { type HistoryResp, type HistorySummary, day, when, statusTone, METHOD_LABEL } from "./types"

export function PaymentPill({ status, method }: { status: string; method: string | null }) {
  if (status === "paid") return <StatusBadge tone="safe">{method ? `Lunas · ${METHOD_LABEL[method] ?? method}` : "Lunas"}</StatusBadge>
  if (status === "unpaid") return <StatusBadge tone="warn">Belum dibayar</StatusBadge>
  if (status === "voided") return <StatusBadge tone="muted">Dibatalkan</StatusBadge>
  return <StatusBadge tone="muted">Tanpa tagihan</StatusBadge>
}

/** The parcels without a card of their own are named here, so the cards add up to the total. */
const totalNote = (s: HistorySummary) =>
  [
    s.last_shipment_at ? `Terakhir ${day(s.last_shipment_at)}` : "Belum pernah kirim",
    s.cancelled ? `${s.cancelled} dibatalkan` : null,
    s.lost ? `${s.lost} hilang` : null,
    s.failed ? `${s.failed} gagal terbit` : null,
  ].filter(Boolean).join(" · ")

export function ContactHistorySection({
  kind,
  id,
  onPageChange,
  history,
  loading,
  error,
  onRetry,
  canSend,
}: {
  kind: "sender" | "recipient"
  id: string
  onPageChange: (p: number) => void
  history: HistoryResp | null
  loading: boolean
  error: string | null
  onRetry: () => void
  /** False for an erased contact: it cannot be used for a new parcel. */
  canSend: boolean
}) {
  const otherKind = kind === "sender" ? "penerima" : "pengirim"
  const otherLabel = kind === "sender" ? "Penerima" : "Pengirim"

  return (
    <div className="flex flex-col gap-5">
      {history ? (
        <MetricGrid>
          <MetricCard icon={PackageIcon} label="Total kiriman" value={history.summary.total.toLocaleString("id-ID")} fullFooter footer={totalNote(history.summary)} />
          <MetricCard icon={TruckIcon} label="Dalam proses" value={history.summary.in_progress.toLocaleString("id-ID")} />
          <MetricCard icon={PackageCheckIcon} tone="safe" label="Terkirim" value={history.summary.delivered.toLocaleString("id-ID")} />
          <MetricCard icon={Undo2Icon} label="Retur" value={history.summary.rts.toLocaleString("id-ID")} tone={history.summary.rts > 0 ? "violet" : undefined} />
        </MetricGrid>
      ) : null}

      <SectionCard
        id={`riwayat-${kind}-${id}`}
        icon={HistoryIcon}
        title={kind === "sender" ? "Riwayat pengiriman aktual" : "Riwayat penerimaan paket"}
        flush
      >
        {error ? (
          <div className="p-4 md:p-5"><ErrorState message={error} onRetry={onRetry} /></div>
        ) : !history ? (
          <div className="p-4 md:p-5"><LoadingState label="Memuat riwayat kiriman" /></div>
        ) : (
          <DataTableShell
            bare
            caption="Riwayat kiriman kontak"
            rows={history.items}
            rowKey={(r) => r.slug}
            empty={
              <EmptyState
                icon={PackageIcon}
                title={kind === "sender" ? "Belum ada riwayat pengiriman" : "Belum ada riwayat penerimaan"}
                body="Kiriman untuk kontak ini akan muncul di sini."
                action={!canSend ? undefined : (
                  <LinkButton variant="outline" to="/kasir" search={(kind === "sender" ? { pengirim: id } : { penerima: id }) as never}>
                    <PlusIcon aria-hidden data-icon="inline-start" /> Buat Kiriman
                  </LinkButton>
                )}
              />
            }
            footer={
              <PageNav
                page={history.page}
                totalPages={history.totalPages}
                total={history.total}
                pageSize={history.pageSize || DEFAULT_PAGE_SIZE}
                onPageChange={onPageChange}
                itemLabel="kiriman"
                loading={loading}
              />
            }
            columns={[
              {
                key: "inv",
                header: "INV & waktu",
                cell: (r) => (
                  <div>
                    <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="-my-3 inline-block py-3 md:my-0 md:py-0 font-semibold text-primary underline-offset-4 hover:underline tabular-nums">
                      INV {r.slug.toUpperCase()}
                    </Link>
                    <span className="block text-xs text-muted-foreground tabular-nums">{when(r.created_at)}</span>
                    {/* Below 56rem of card the other contact has no column of its own. */}
                    <span className="block max-w-36 text-xs whitespace-normal text-muted-foreground @[56rem]:hidden">{otherLabel}: {r.counterparty_name ?? "—"}{r.counterparty_area ? ` (${r.counterparty_area.split(",")[0]})` : ""}</span>
                  </div>
                ),
              },
              {
                key: "kurir",
                header: "Kurir & resi",
                cell: (r) => (
                  <div className="flex items-center gap-2.5">
                    <CourierLogo code={r.courier_code} name={courierLabel(r.courier_code)} decorative className="hidden shrink-0 @[56rem]:inline-flex" />
                    <div className="min-w-0">
                      <span className="font-medium">{courierLabel(r.courier_code)}</span>
                      <span className="block font-mono text-xs text-muted-foreground tabular-nums">{r.awb_number ?? "Resi belum terbit"}</span>
                    </div>
                  </div>
                ),
              },
              {
                key: "lawan",
                header: otherLabel,
                wide: true,
                wrap: true,
                cell: (r) => (
                  <div>
                    {r.counterparty_id ? (
                      <Link
                        to={otherKind === "penerima" ? "/kontak/penerima/$id" : "/kontak/pengirim/$id"}
                        params={{ id: r.counterparty_id }}
                        className="font-medium text-slate-900 underline-offset-4 hover:text-primary hover:underline"
                      >
                        {r.counterparty_name ?? "—"}
                      </Link>
                    ) : (
                      <span className="font-medium">{r.counterparty_name ?? "—"}</span>
                    )}
                    {r.counterparty_area ? <span className="block text-xs text-muted-foreground">{r.counterparty_area.split(",")[0]}</span> : null}
                  </div>
                ),
              },
              {
                key: "checkpoint",
                header: "Status terakhir",
                wrap: true,
                cell: (r) => {
                  const effective = r.dispatch_state === "issued" ? r.status : r.dispatch_state
                  const checkpoint =
                    r.latest_event_text ??
                    eventLabel(r.latest_event_category, r.latest_event_status) ??
                    (r.latest_event_status ? statusLabel(r.latest_event_status) : null)
                  return (
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge tone={statusTone(r.dispatch_state, r.status)}>{statusLabel(effective)}</StatusBadge>
                      {checkpoint ? (
                        <span className="line-clamp-1 max-w-xs text-xs text-muted-foreground">
                          {checkpoint}{r.latest_event_at ? ` · ${when(r.latest_event_at)}` : ""}
                        </span>
                      ) : null}
                    </div>
                  )
                },
              },
              {
                key: "tagihan",
                header: "Tagihan & bayar",
                align: "right",
                cell: (r) => (
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-medium tabular-nums">{rp(r.counter_due_idr)}</span>
                    <PaymentPill status={r.counter_payment_status} method={r.counter_payment_method} />
                  </div>
                ),
              },
            ]}
            mobile={(r) => {
              const effective = r.dispatch_state === "issued" ? r.status : r.dispatch_state
              const checkpoint =
                r.latest_event_text ??
                eventLabel(r.latest_event_category, r.latest_event_status) ??
                (r.latest_event_status ? statusLabel(r.latest_event_status) : null)
              return (
                <div className="flex flex-col gap-1.5 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <Link to="/kiriman/$slug" params={{ slug: r.slug }} className="-my-3 inline-block py-3 md:my-0 md:py-0 font-semibold text-primary underline-offset-4 hover:underline tabular-nums">
                      INV {r.slug.toUpperCase()}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular-nums">{when(r.created_at)}</span>
                  </div>
                  <p className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <CourierLogo code={r.courier_code} name={courierLabel(r.courier_code)} decorative />
                    <span className="font-sans text-sm text-foreground">{courierLabel(r.courier_code)}</span>
                    <span className="min-w-0 wrap-anywhere text-muted-foreground">{r.awb_number ?? "Resi belum terbit"}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">{otherLabel}: {r.counterparty_name ?? "—"}{r.counterparty_area ? ` (${r.counterparty_area.split(",")[0]})` : ""}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone={statusTone(r.dispatch_state, r.status)}>{statusLabel(effective)}</StatusBadge>
                    <PaymentPill status={r.counter_payment_status} method={r.counter_payment_method} />
                    <span className="ml-auto font-medium tabular-nums">{rp(r.counter_due_idr)}</span>
                  </div>
                  {checkpoint ? <p className="text-xs text-muted-foreground">{checkpoint}{r.latest_event_at ? ` · ${when(r.latest_event_at)}` : ""}</p> : null}
                </div>
              )
            }}
          />
        )}
      </SectionCard>
    </div>
  )
}
