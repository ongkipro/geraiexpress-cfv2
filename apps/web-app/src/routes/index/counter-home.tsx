import { Link } from "@tanstack/react-router"
import { FileClockIcon, PackageIcon, ReceiptIcon, TruckIcon } from "lucide-react"
import { DataTableShell } from "../../components/admin/data-table"
import { LinkButton } from "../../components/admin/link-button"
import { ErrorState, LoadingState, PageHeader, SectionCard, StatusBadge } from "../../components/admin/page"
import { useIsMobile, useIsTablet } from "../../hooks/use-mobile"
import { wibClock } from "../../lib/utils"
import { COUNTER_SHORTCUTS, counterWork, nf, useDashboard } from "./types"
import { WorkCard, Figures, Figure, MobileHero, Shortcuts, MobileWork } from "./work-cards"

export function CounterHome({ name, tenant }: { name: string; tenant: string }) {
  const { data, error, load, loadedAt } = useDashboard({})
  const phone = useIsMobile()
  const tablet = useIsTablet()
  const counterHero = (stats: Array<{ label: string; value: string }>) => (
    <MobileHero
      title="Tugas Loket Hari Ini"
      greeting={`Halo, ${name}`}
      tenant={`${tenant}${loadedAt ? ` · Diperbarui ${wibClock(loadedAt)}` : ""}`}
      stats={stats}
      footer={null}
    />
  )
  const loadingStats = [
    { label: "Kiriman hari ini", value: "…" },
    { label: "Belum dibayar", value: "…" },
    { label: "Siap dijemput", value: "…" },
  ]
  if (error) return <div><PageHeader title="Tugas Loket Hari Ini" /><ErrorState message={error} onRetry={load} /></div>
  if (!data || data.kind !== "counter") {
    if (phone) return <div className="flex flex-col gap-5">{counterHero(loadingStats)}<Shortcuts items={COUNTER_SHORTCUTS} /><LoadingState label="Memuat tugas loket" /></div>
    if (tablet) return <div className="flex flex-col gap-4 md:gap-5">{counterHero(loadingStats)}<Shortcuts items={COUNTER_SHORTCUTS} /><LoadingState label="Memuat tugas loket" /></div>
    return <div><PageHeader title="Tugas Loket Hari Ini" /><LoadingState label="Memuat tugas loket" /></div>
  }
  const d = data.data
  const stats = [
    { label: "Kiriman hari ini", value: `${nf.format(d.today.shipments)} paket` },
    { label: "Belum dibayar", value: `${nf.format(d.today.unpaid)} INV` },
    { label: "Siap dijemput", value: `${nf.format(d.actions.readyForPickup)} paket` },
  ]
  // Counts/slugs only: the cashier projection carries no money (AGENTS §3.4).
  const draftsCard = d.drafts.length ? (
    <SectionCard id="draf" icon={FileClockIcon} title="Draf terakhir" description="INV yang belum diterbitkan" flush>
      <DataTableShell
        bare
        caption="Draf terakhir"
        rows={d.drafts}
        rowKey={(x) => x.slug}
        columns={[
          { key: "inv", header: "INV", cell: (x) => <Link to="/kiriman/$slug" params={{ slug: x.slug }} className="font-medium text-primary tabular-nums underline-offset-4 hover:underline">INV {x.slug.toUpperCase()}</Link> },
          { key: "penerima", header: "Penerima", cell: (x) => x.recipient ?? "Belum ada penerima" },
          { key: "status", header: "Status", cell: () => <StatusBadge tone="muted">Draf</StatusBadge> },
        ]}
        mobile={(x) => (
          <Link to="/kiriman/$slug" params={{ slug: x.slug }} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-primary tabular-nums">INV {x.slug.toUpperCase()}</span>
              <span className="truncate text-muted-foreground">{x.recipient ?? "Belum ada penerima"}</span>
            </span>
            <StatusBadge tone="muted">Draf</StatusBadge>
          </Link>
        )}
      />
    </SectionCard>
  ) : null
  if (phone) {
    return (
      <div className="flex flex-col gap-5">
        {counterHero(stats)}
        <Shortcuts items={COUNTER_SHORTCUTS} />
        <MobileWork groups={counterWork(d.actions)} />
        {draftsCard}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4 md:gap-5">
      {tablet ? (
        <>
          {counterHero(stats)}
          <Shortcuts items={COUNTER_SHORTCUTS} />
        </>
      ) : (
        <PageHeader title="Tugas Loket Hari Ini" description={`Halo, ${name}.${loadedAt ? ` Diperbarui ${wibClock(loadedAt)} WIB.` : ""}`}>
          <LinkButton variant="outline" to="/kasir/cek-resi">Cek Resi</LinkButton>
        </PageHeader>
      )}
      <WorkCard groups={counterWork(d.actions)} />
      {/* Counts only: the cashier projection carries no money (AGENTS §3.4). */}
      <Figures
        label="Angka hari ini"
        primary={
          <>
            <Figure tier="primary" icon={PackageIcon} label="Kiriman hari ini" value={`${nf.format(d.today.shipments)} paket`} footer="Resi yang terbit hari ini (WIB)" to={d.today.shipments ? "/kiriman?terbit=1&periode=hari-ini" : undefined} />
            <Figure tier="primary" icon={ReceiptIcon} label="Belum dibayar hari ini" value={`${nf.format(d.today.unpaid)} INV`} footer="Tagih sebelum resi diserahkan" to={d.today.unpaid ? "/kiriman?tab=belum-dibayar&terbit=1&periode=hari-ini" : undefined} warn={d.today.unpaid > 0} />
          </>
        }
      >
        <Figure icon={TruckIcon} label="Siap dijemput kurir" value={`${nf.format(d.actions.readyForPickup)} paket`} footer="Serahkan lewat Pickup & Surat Jalan" to="/kiriman?tab=pickup" />
      </Figures>
      {draftsCard}
    </div>
  )
}

// ── Phone composition (DEC-278, visual 11 §8): a brand-blue hero, a shortcut grid, the queue behind three chips and a
//    swipeable figure rail; the lower sections (chart behind a button, recent INVs) are shared with desktop.
