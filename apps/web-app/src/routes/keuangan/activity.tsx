import { BanIcon, PrinterIcon, UsersIcon } from "lucide-react"
import { useState } from "react"
import { DataTableShell } from "../../components/admin/data-table"
import { SectionCard } from "../../components/admin/page"
import { PageNav } from "../../components/admin/pagination"
import { EmptyState, ErrorState, LoadingState } from "../../shell/states"
import { rp } from "../kasir/quote-panel"
import { type Paged, type Sum, type Person, type Void, type Activity, type Access, when, usePeriodData, type ListProps, fade, InvLink } from "./types"

const METHODS = [["tunai", "Tunai"], ["qris", "QRIS"], ["transfer", "Transfer"], ["deposit", "Deposit"]] as const
const METHOD_LABEL: Record<string, string> = Object.fromEntries(METHODS)
const ROLE_LABEL = { gerai_admin: "Pemilik", cashier: "Kasir" }

/** Who recorded what (TASK-1225): records in this app, listed by name — no ranking and no netting. */
export function ActivityView({ qs, page, onPage, periodLabel }: ListProps) {
  const { data: d, stale, error, load } = usePeriodData<Activity>(`/finance/activity?${qs}&page=${page}`, "Aktivitas anggota tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat aktivitas anggota" rows={5} />
  const sum = (x: Sum) => (x.count ? <span>{rp(x.idr)}<span className="block text-xs text-muted-foreground">{x.count} kali</span></span> : <span className="text-muted-foreground">—</span>)
  const count = (n: number) => (n ? n.toLocaleString("id-ID") : <span className="text-muted-foreground">—</span>)
  // Deposit is no longer a payment method; it shows only where old receipts still carry it.
  const methods = METHODS.filter(([m]) => m !== "deposit" || d.people.some((p) => p.paid.deposit.count))
  const who = (p: Person) => (
    <span className="font-medium">
      {p.name}
      {p.role ? <span className="block text-xs font-normal text-muted-foreground">{ROLE_LABEL[p.role]}</span> : null}
    </span>
  )
  const whoTable = (p: Person) => {
    const hasExtra = Boolean(p.payouts.count || p.payoutVoids.count || p.voids.count || p.cancelled)
    return (
      <>
        {who(p)}
        {hasExtra ? (
          <div className="mt-1 flex flex-col gap-0.5 text-xs font-normal text-muted-foreground tabular-nums lg:hidden">
            {p.payouts.count || p.payoutVoids.count ? (
              <span>
                <span>COD dibayar ke pengirim</span>
                {p.payouts.count ? `: ${rp(p.payouts.idr)}` : ""}
                {p.payoutVoids.count ? <> · <span>{p.payoutVoids.count} kali dibatalkan</span></> : null}
              </span>
            ) : null}
            {p.voids.count ? <span>Bayar dibatalkan: {rp(p.voids.idr)}</span> : null}
            {p.cancelled ? <span>{p.cancelled} INV dibatalkan</span> : null}
          </div>
        ) : null}
      </>
    )
  }
  const paysOut = d.people.some((p) => p.payouts.count || p.payoutVoids.count)
  const what = (v: Void) => (v.kind === "cancel" ? "INV dibatalkan" : v.kind === "void_sender_payout" ? "Pencairan COD dibatalkan" : `Pembayaran${v.method ? ` ${METHOD_LABEL[v.method] ?? ""}` : ""} dibatalkan`)
  return (
    <div className={`flex min-w-0 flex-col gap-4 md:gap-5 ${fade(stale)}`} aria-busy={stale}>
      <SectionCard id="aktivitas" icon={UsersIcon} title="Aktivitas Anggota" description="Yang tercatat di aplikasi menurut orang yang mencatat, bukan bukti uang di laci. Pembayaran belum dikurangi pembatalan." flush>
        <DataTableShell
          bare
          caption="Aktivitas per anggota"
          rows={d.people}
          rowKey={(p) => p.key}
          empty={<EmptyState icon={UsersIcon} title="Belum ada aktivitas" body={`Tidak ada INV, pembayaran, pencairan COD, atau pembatalan yang tercatat pada ${periodLabel}.`} />}
          columns={[
            { key: "nama", header: "Nama", cell: whoTable, wrap: true },
            { key: "inv", header: "INV dibuat", align: "right", cell: (p) => count(p.inv) },
            ...methods.map(([m, label]) => ({ key: m, header: label, align: "right" as const, cell: (p: Person) => sum(p.paid[m]) })),
            ...(paysOut ? [{ key: "cair", header: "COD dibayar ke pengirim", align: "right" as const, wide: true, cell: (p: Person) => <>{sum(p.payouts)}{p.payoutVoids.count ? <span className="block text-xs text-muted-foreground">{p.payoutVoids.count} kali dibatalkan</span> : null}</> }] : []),
            { key: "void", header: "Bayar dibatalkan", align: "right", wide: true, cell: (p) => sum(p.voids) },
            { key: "batal", header: "INV dibatalkan", align: "right", wide: true, cell: (p) => count(p.cancelled) },
          ]}
          mobile={(p) => (
            <div className="flex flex-col gap-2 text-base">
              {who(p)}
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
                {[
                  ["INV dibuat", p.inv ? p.inv.toLocaleString("id-ID") : null],
                  ...methods.map(([m, label]) => [`${label} tercatat`, p.paid[m].count ? `${rp(p.paid[m].idr)} · ${p.paid[m].count} kali` : null]),
                  ["COD dibayar ke pengirim", p.payouts.count ? `${rp(p.payouts.idr)} · ${p.payouts.count} kali` : null],
                  ["Pencairan COD dibatalkan", p.payoutVoids.count ? `${rp(p.payoutVoids.idr)} · ${p.payoutVoids.count} kali` : null],
                  ["Bayar dibatalkan", p.voids.count ? `${rp(p.voids.idr)} · ${p.voids.count} kali` : null],
                  ["INV dibatalkan", p.cancelled ? p.cancelled.toLocaleString("id-ID") : null],
                ].map(([label, value]) => (value ? <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div> : null))}
              </dl>
            </div>
          )}
        />
      </SectionCard>
      {d.voids.total ? (
        <SectionCard id="pembatalan" icon={BanIcon} title="Daftar pembatalan" description="Pembayaran, pencairan COD, dan INV yang dibatalkan di aplikasi, terbaru di atas" flush>
          <DataTableShell
            bare
            caption="Daftar pembatalan"
            rows={d.voids.items}
            rowKey={(v) => v.id}
            footer={<PageNav page={d.voids.page} totalPages={d.voids.totalPages} total={d.voids.total} pageSize={d.voids.pageSize} onPageChange={onPage} itemLabel="pembatalan" loading={stale} />}
            columns={[
              { key: "waktu", header: "Waktu", cell: (v) => <span className="tabular-nums">{when(v.at)}</span> },
              { key: "inv", header: "INV", cell: (v) => <InvLink slug={v.slug} /> },
              { key: "jenis", header: "Jenis", wrap: true, cell: what },
              {
                key: "oleh",
                header: "Oleh",
                wrap: true,
                cell: (v) => (
                  <>
                    <span>{v.name}</span>
                    {v.reason ? <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">{v.reason}</span> : null}
                  </>
                ),
              },
              { key: "alasan", header: "Alasan", wide: true, cell: (v) => v.reason ?? "—", wrap: true },
              { key: "jumlah", header: "Jumlah", align: "right", cell: (v) => (v.amount_idr === null ? "—" : rp(v.amount_idr)) },
            ]}
            mobile={(v) => (
              <div className="flex flex-col gap-1 text-base">
                <span className="flex items-center justify-between gap-2"><InvLink slug={v.slug} phone /><span className="text-muted-foreground tabular-nums">{when(v.at)}</span></span>
                <span className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{what(v)}</span>{v.amount_idr === null ? null : <span className="tabular-nums">{rp(v.amount_idr)}</span>}</span>
                <span className="break-words text-muted-foreground">{v.name}{v.reason ? ` · ${v.reason}` : ""}</span>
              </div>
            )}
          />
        </SectionCard>
      ) : null}
      <AccessLog key={qs} qs={qs} />
    </div>
  )
}

const ACCESS_LABEL: Record<Access["action"], string> = { "label.reprint": "Cetak ulang label", "label.proof_reprint": "Cetak ulang bukti bayar", true_sender_reveal: "Buka data pengirim" }

/** Reprints and opened sender identities (IAM-05). Its own page number: `?page=` belongs to the cancellation list. */
export function AccessLog({ qs }: { qs: string }) {
  const [page, setPage] = useState(1)
  const { data: d, stale, error, load } = usePeriodData<Paged<Access>>(`/finance/access-log?${qs}&page=${page}`, "Riwayat cetak ulang tidak dapat dimuat.")
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!d) return <LoadingState label="Memuat riwayat cetak ulang" rows={2} />
  return (
    <div className={fade(stale)} aria-busy={stale}>
      <SectionCard id="cetak-ulang" icon={PrinterIcon} title="Cetak Ulang & Buka Data Pengirim" description="Siapa yang mencetak ulang atau membuka data pengirim yang disamarkan, terbaru di atas" flush>
        <DataTableShell
          bare
          caption="Cetak ulang dan buka data pengirim"
          rows={d.items}
          rowKey={(x) => x.id}
          empty={<EmptyState icon={PrinterIcon} title="Belum ada catatan" body="Belum ada cetak ulang atau pembukaan data pengirim pada periode ini." />}
          footer={d.totalPages > 1 ? <PageNav page={d.page} totalPages={d.totalPages} total={d.total} pageSize={d.pageSize} onPageChange={setPage} itemLabel="catatan" loading={stale} /> : null}
          columns={[
            { key: "waktu", header: "Waktu", cell: (x) => <span className="tabular-nums">{when(x.at)}</span> },
            {
              key: "anggota",
              header: "Anggota",
              wrap: true,
              cell: (x) => (
                <>
                  <span>{x.name}</span>
                  {x.reason ? <span className="mt-0.5 block text-xs text-muted-foreground lg:hidden">{x.reason}</span> : null}
                </>
              ),
            },
            { key: "kiriman", header: "Kiriman", cell: (x) => <InvLink slug={x.slug} /> },
            { key: "tindakan", header: "Tindakan", wrap: true, cell: (x) => ACCESS_LABEL[x.action] },
            { key: "alasan", header: "Alasan", wide: true, cell: (x) => x.reason ?? "-", wrap: true },
          ]}
          mobile={(x) => (
            <div className="flex flex-col gap-1 text-base">
              <span className="flex items-center justify-between gap-2"><InvLink slug={x.slug} phone /><span className="text-muted-foreground tabular-nums">{when(x.at)}</span></span>
              <span className="font-medium">{ACCESS_LABEL[x.action]}</span>
              <span className="break-words text-muted-foreground">{x.name} · {x.reason ?? "-"}</span>
            </div>
          )}
        />
      </SectionCard>
    </div>
  )
}
