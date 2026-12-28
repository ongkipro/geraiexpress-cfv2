import { Link } from "@tanstack/react-router"
import { ChartColumnIcon, ChevronRightIcon, CircleCheckIcon, CircleDashedIcon, ClipboardCheckIcon, ListChecksIcon, type LucideIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { LinkButton } from "../../components/admin/link-button"
import { SectionCard, StatusBadge, TrendBadge, type Trend } from "../../components/admin/page"
import { linkTo } from "../../components/admin/shell"
import { KYC_LABEL } from "../../lib/status"
import { type FirstShipment, GROUP_DOT, GROUP_TEXT, GROUP_TILE, METHOD, nf, type WorkGroup, figureLink, type Shortcut, type RailItem, type MobilePrimaryItem } from "./types"

export function PaymentBadge({ payment, method }: { payment: string; method: string | null }) {
  if (payment === "paid") {
    const m = method ? METHOD[method] ?? method : null
    return <StatusBadge tone="safe">{m ? `Lunas · ${m}` : "Lunas"}</StatusBadge>
  }
  if (payment === "unpaid") return <StatusBadge tone="warn">Belum dibayar</StatusBadge>
  return <StatusBadge tone="muted">Tanpa tagihan</StatusBadge>
}

/** `Perlu dikerjakan` (action queue): urgent first, priority counts, bordered one-tap cards, clear all-clear banner. */
export function WorkCard({ groups }: { groups: WorkGroup[] }) {
  const open = groups.map((g) => ({ ...g, items: g.items.filter((x) => x.n > 0) }))
  const total = open.reduce((a, g) => a + g.items.length, 0)
  const counts = open.map((g) => ({ title: g.title, tone: g.tone, n: g.items.reduce((a, x) => a + x.n, 0) }))
  return (
    <SectionCard
      id="kerja"
      icon={ListChecksIcon}
      title="Perlu dikerjakan"
      description={total ? `${nf.format(total)} antrean terbuka · urut dari yang mendesak` : undefined}
      action={
        total > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" aria-hidden="true">
            {counts.filter((c) => c.n > 0).map((c) => (
              <span
                key={c.title}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${GROUP_TILE[c.tone]}`}
              >
                <span className={`size-1.5 rounded-full ${GROUP_DOT[c.tone]}`} />
                {nf.format(c.n)} {c.title === "Menunggu orang lain" ? "menunggu" : c.title.toLowerCase()}
              </span>
            ))}
          </div>
        ) : undefined
      }
    >
      {total === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-safe/20 bg-safe-bg/60 px-4 py-3.5">
          <p className="flex items-center gap-2 text-sm font-medium text-safe">
            <CircleCheckIcon aria-hidden className="size-4 shrink-0" /> Semua beres. Mulai kiriman baru dari + Buat.
          </p>
          <LinkButton variant="outline" size="sm" to="/kasir" className="bg-white">Buat Kiriman</LinkButton>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-3 lg:gap-4">
          {open.map((g, i) => {
            const groupTotal = g.items.reduce((a, x) => a + x.n, 0)
            const urgentActive = g.tone === "danger" && groupTotal > 0
            return (
              <section
                key={g.title}
                aria-labelledby={`kerja-${i}`}
                className={`flex flex-col gap-2 rounded-xl border p-3 ${urgentActive ? "border-danger/25 bg-danger-bg/35" : "border-slate-200/80 bg-slate-50/50"}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 id={`kerja-${i}`} className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900">
                    <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-lg ${GROUP_TILE[g.tone]}`}><g.icon className="size-4" /></span>
                    <span className="truncate">{g.title}</span>
                  </h3>
                  {groupTotal > 0 ? (
                    <span aria-hidden className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${GROUP_TILE[g.tone]}`}>{nf.format(groupTotal)}</span>
                  ) : null}
                </div>
                {g.items.length === 0 ? (
                  <p className="flex min-h-11 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white/70 px-3 text-sm text-muted-foreground md:min-h-10">Tidak ada</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {g.items.map((x) => (
                      <li key={x.label}>
                        <Link
                          {...(linkTo(x.to) as { to: string })}
                          className={`group flex min-h-11 items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-10 ${urgentActive ? "border-danger/20 hover:border-danger/45 hover:bg-danger-bg/40" : "border-slate-200/90 hover:border-primary/40 hover:bg-brand-tint/35"}`}
                        >
                          <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${GROUP_DOT[g.tone]}`} />
                          <span className="min-w-0 flex-1 font-medium text-slate-800">{x.label}</span>
                          <span className={`shrink-0 text-base font-bold tabular-nums ${GROUP_TEXT[g.tone]}`}>{nf.format(x.n)}</span>
                          <span
                            aria-hidden
                            className={`inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-0.5 text-xs font-medium transition-colors duration-150 ${urgentActive ? "bg-danger-bg text-danger group-hover:bg-danger group-hover:text-white" : "bg-slate-100 text-slate-700 group-hover:bg-primary group-hover:text-white"}`}
                          >
                            Buka
                            <ChevronRightIcon className="size-3.5 transition-transform duration-150 motion-safe:group-hover:translate-x-0.5" />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </SectionCard>
  )
}

/** `Persiapan kiriman pertama`: owner only, gone once the first resi is issued. Finished steps are plain text. */
export function FirstShipmentCard({ data }: { data: FirstShipment }) {
  return (
    <SectionCard
      id="persiapan"
      icon={ClipboardCheckIcon}
      title="Persiapan kiriman pertama"
      flush
      footer={data.kycStatus && data.kycStatus !== "verified" ? (
        <p className="text-xs text-muted-foreground">Verifikasi akun Mengantar: {KYC_LABEL[data.kycStatus]}. Ikuti petunjuk di Mengantar bila diminta.</p>
      ) : undefined}
    >
      <ul className="divide-y divide-slate-100">
        {data.steps.map((x) => {
          const body = (
            <>
              {x.done ? <CircleCheckIcon aria-hidden className="size-5 shrink-0 text-safe" /> : <CircleDashedIcon aria-hidden className={`size-5 shrink-0 ${x.done === null ? "text-slate-400" : "text-warn"}`} />}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{x.label}</span>
                <span className="block text-xs text-muted-foreground">{x.detail}</span>
                <span className="sr-only">{x.done ? "Selesai" : x.done === null ? "Tidak ditandai otomatis" : "Belum selesai"}</span>
              </span>
            </>
          )
          const row = "flex min-h-14 items-center gap-3 px-4 py-2.5 md:px-5"
          return (
            <li key={x.id}>
              {x.done ? <div className={row}>{body}</div> : (
                <Link {...(linkTo(x.to) as { to: string })} className={`${row} group transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none`}>
                  {body}
                  <span className="hidden shrink-0 text-sm font-medium text-primary md:inline">{x.ctaLabel}</span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-slate-300 group-hover:text-muted-foreground" />
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </SectionCard>
  )
}

/** Two-tier summary strip (zero `data-slot="card"` nodes): primary hero metrics above, calm secondary metrics below. */
export function Figures({ label, primary, children }: { label: string; primary?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={label} className="@container">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {primary ? (
          <div className="grid grid-cols-1 gap-px border-b border-slate-200 bg-slate-200 @[600px]:grid-cols-2">
            {primary}
          </div>
        ) : null}
        <div className={`grid grid-cols-2 gap-px bg-slate-200 @[880px]:auto-cols-fr @[880px]:grid-flow-col @[880px]:grid-cols-none [&>*:last-child:nth-child(odd)]:col-span-2 @[880px]:[&>*:last-child:nth-child(odd)]:col-span-1 ${primary ? "bg-slate-200/80" : ""}`}>
          {children}
        </div>
      </div>
    </section>
  )
}

export function Figure({
  label,
  value,
  trend,
  footer,
  to,
  warn,
  icon: Icon,
  tier = "secondary",
  unavailable = false,
}: {
  label: string
  value: string
  trend?: Trend | null
  footer?: string
  to?: string
  warn?: boolean
  icon?: LucideIcon
  tier?: "primary" | "secondary"
  /** Non-numeric state ("Belum sinkron", "Menunggu") stays compact so it never stretches the KPI strip. */
  unavailable?: boolean
}) {
  const isPrimary = tier === "primary"
  const body = (
    <>
      {Icon ? (
        <span aria-hidden className={`mb-2 grid place-items-center rounded-lg ${isPrimary ? "size-8" : "size-7"} ${warn ? "bg-warn-bg text-warn" : unavailable ? "bg-slate-200/70 text-slate-500" : "bg-brand-tint text-primary"}`}>
          <Icon className="size-4" />
        </span>
      ) : null}
      <span className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium ${isPrimary ? "text-slate-700" : "text-muted-foreground"}`}>
        <span className="min-w-0">{label}</span>
        {trend ? <TrendBadge trend={trend} /> : null}
        {to ? <ChevronRightIcon aria-hidden className="ml-auto size-3.5 shrink-0 text-slate-400 transition-[color,transform] duration-150 group-hover/fig:text-primary motion-safe:group-hover/fig:translate-x-0.5" /> : null}
      </span>
      <span
        className={`mt-1 block tracking-[-0.02em] break-words tabular-nums ${
          unavailable
            ? "inline-flex items-center gap-1.5 text-sm leading-8 font-semibold text-muted-foreground"
            : isPrimary
              ? `text-[28px] leading-tight font-bold ${warn ? "text-warn" : "text-slate-950"}`
              : `text-2xl leading-tight font-bold ${warn ? "text-warn" : "text-slate-950"}`
        }`}
      >
        {unavailable ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-slate-400" /> : null}
        {value}
      </span>
      {footer ? <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{footer}</span> : null}
    </>
  )
  const surface = isPrimary ? "bg-white px-5 py-4" : "bg-slate-50/60 px-4 py-3.5"
  return to ? (
    <div className={isPrimary ? "bg-white" : "bg-slate-50/60"}>
      <Link
        {...(figureLink(to) as { to: string })}
        className={`group/fig block h-full min-w-0 ${surface} transition-colors duration-150 active:duration-0 ${isPrimary ? "hover:bg-brand-tint/35 active:bg-brand-tint/55" : "hover:bg-white active:bg-slate-100/80"} focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none`}
      >
        {body}
      </Link>
    </div>
  ) : (
    <div className={`h-full min-w-0 ${surface}`}>{body}</div>
  )
}

/** Grafik pengiriman — rendered directly on phones too so operators do not need an extra tap. */
export function ChartCard({ description, children }: { description: string; children: ReactNode }) {
  return (
    <SectionCard
      id="grafik"
      icon={ChartColumnIcon}
      title="Grafik pengiriman"
      description={description}
    >
      <div id="grafik">{children}</div>
    </SectionCard>
  )
}

export function MobileHero({ greeting, tenant, stats, footer, title = "Beranda" }: { greeting: string; tenant: string; stats?: Array<{ label: string; value: string }>; footer: ReactNode; title?: string }) {
  return (
    <section aria-labelledby="hero-title" className="flex flex-col gap-2.5">
      <div>
        <p className="truncate text-xs text-muted-foreground">{greeting} · {tenant}</p>
        <h1 id="hero-title" className="mt-0.5 text-xl leading-tight font-semibold tracking-[-0.02em] text-slate-950">{title}</h1>
      </div>
      {stats?.length ? (
        <dl className="grid grid-cols-3 divide-x divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {stats.map((x, i) => (
            <div key={x.label} className="min-w-0 px-2.5 py-2.5">
              <dt className="truncate text-xs text-muted-foreground">{x.label}</dt>
              <dd className={`mt-0.5 truncate tabular-nums ${i === 0 ? "text-base font-bold text-slate-950" : "text-sm font-semibold text-slate-900"}`}>{x.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {footer ? <div className="w-full text-foreground">{footer}</div> : null}
    </section>
  )
}

export function Shortcuts({ items }: { items: Shortcut[] }) {
  return (
    <nav aria-label="Pintasan" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-8 md:gap-x-2 md:gap-y-3 md:overflow-visible md:px-0 md:pb-0">
      {items.map((x) => (
        <Link
          key={x.label}
          {...(linkTo(x.to) as { to: string })}
          className="group inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors active:bg-slate-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-auto md:min-h-11 md:flex-col md:justify-start md:gap-1.5 md:border-0 md:bg-transparent md:px-0 md:text-center md:whitespace-normal md:active:bg-transparent"
        >
          <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-lg bg-brand-tint text-primary transition-colors group-active:bg-brand-tint-strong md:size-12 md:rounded-xl"><x.icon className="size-3.5 md:size-5" /></span>
          <span className="leading-tight font-medium text-slate-700">{x.label}</span>
        </Link>
      ))}
    </nav>
  )
}

/** The three queues as chips inside a framed card (one list below, switched in place — no overlay, DEC-260). */
export function MobileWork({ groups }: { groups: WorkGroup[] }) {
  const open = groups.map((g) => ({ ...g, items: g.items.filter((x) => x.n > 0) }))
  const firstOpen = Math.max(0, open.findIndex((g) => g.items.length > 0))
  const [pick, setPick] = useState<number | null>(null)
  const sel = pick ?? firstOpen
  const total = open.reduce((a, g) => a + g.items.length, 0)
  const urgentCount = open[0]?.tone === "danger" ? open[0].items.reduce((a, it) => a + it.n, 0) : 0
  const g = open[sel]!
  return (
    <section aria-labelledby="kerja-m" className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="kerja-m" className="flex items-center gap-2 text-sm font-semibold text-slate-950">
          <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-tint text-primary"><ListChecksIcon className="size-4" /></span>
          Perlu dikerjakan
        </h2>
        {total > 0 ? (
          <span
            aria-hidden
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${urgentCount > 0 ? "bg-danger-bg text-danger" : "bg-brand-tint text-primary"}`}
          >
            {urgentCount > 0 ? `${nf.format(urgentCount)} mendesak` : `${nf.format(total)} antrean`}
          </span>
        ) : null}
      </div>
      {total === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-safe/20 bg-safe-bg/60 px-3 py-2.5">
          <p className="flex items-center gap-2 text-sm font-medium text-safe">
            <CircleCheckIcon aria-hidden className="size-4 shrink-0" /> Semua beres. Mulai kiriman baru dari + Buat.
          </p>
          <LinkButton variant="outline" size="sm" to="/kasir" className="h-11 bg-white">Buat Kiriman</LinkButton>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Jenis antrean" className="flex gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {open.map((x, i) => {
              const n = x.items.reduce((a, it) => a + it.n, 0)
              const on = i === sel
              return (
                <button key={x.title} type="button" aria-pressed={on} onClick={() => setPick(i)} className={`flex h-11 min-w-0 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${on ? "border-primary bg-primary text-white" : "border-slate-200 bg-slate-50/70 text-slate-700 active:bg-slate-100"}`}>
                  <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${on ? "bg-white" : GROUP_DOT[x.tone]}`} />
                  {x.title === "Menunggu orang lain" ? (
                    <>
                      Menunggu<span className="sr-only"> orang lain</span>
                    </>
                  ) : (
                    x.title
                  )}
                  <span className={`rounded-full px-1.5 py-0.5 text-xs leading-none tabular-nums ${on ? "bg-white/20" : GROUP_TILE[x.tone]}`}>{nf.format(n)}</span>
                </button>
              )
            })}
          </div>
          {g.items.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5 text-center text-sm text-muted-foreground">Tidak ada</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {g.items.map((x) => (
                <li key={x.label}>
                  <Link {...(linkTo(x.to) as { to: string })} className={`flex min-h-14 items-center gap-2.5 rounded-lg border px-3 py-2 transition-colors active:bg-slate-100/80 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${g.tone === "danger" ? "border-danger/25 bg-danger-bg/30" : "border-slate-200 bg-slate-50/50"}`}>
                    <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg ${GROUP_TILE[g.tone]}`}><g.icon className="size-4" /></span>
                    <span className="min-w-0 flex-1 text-sm font-medium text-slate-900">{x.label}</span>
                    <span className={`text-base font-bold tabular-nums ${GROUP_TEXT[g.tone]}`}>{nf.format(x.n)}</span>
                    <span aria-hidden className={`inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-1 text-xs font-medium ${g.tone === "danger" ? "bg-danger-bg text-danger" : "bg-white text-slate-700 border border-slate-200/80"}`}>
                      Buka
                      <ChevronRightIcon className="size-3.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

/** Two-tier phone summary: 2-column primary clickable cards above a swipeable secondary rail (zero data-slot="card"). */
export function FigureRail({ label, primary, items }: { label: string; primary?: MobilePrimaryItem[]; items: RailItem[] }) {
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-950">{label}</h2>
        <span aria-hidden className="text-xs text-muted-foreground">Ketuk untuk rincian</span>
      </div>
      {primary?.length ? (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200">
          {primary.map((x) => {
            const inner = (
              <>
                <span aria-hidden className="flex items-center justify-between gap-2">
                  <span className={`grid size-7 place-items-center rounded-lg ${x.warn ? "bg-warn-bg text-warn" : "bg-brand-tint text-primary"}`}><x.icon className="size-3.5" /></span>
                  {x.to ? <ChevronRightIcon className="size-3.5 text-slate-400" /> : null}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-1 text-xs font-medium text-slate-700">
                  <span className="truncate">{x.label}</span>
                  {x.trend ? <TrendBadge trend={x.trend} /> : null}
                </span>
                <span className={`mt-0.5 block truncate text-xl leading-tight font-bold tracking-[-0.02em] tabular-nums ${x.warn ? "text-warn" : "text-slate-950"}`}>{x.value}</span>
                {x.footer ? <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums">{x.footer}</span> : null}
              </>
            )
            const cls = "block h-full min-h-[104px] min-w-0 bg-white p-3"
            return x.to ? (
              <Link key={x.label} {...(figureLink(x.to) as { to: string })} className={`${cls} active:bg-brand-tint/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none`}>
                {inner}
              </Link>
            ) : (
              <div key={x.label} className={cls}>{inner}</div>
            )
          })}
        </div>
      ) : null}
      <ul className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto scroll-px-4 px-4 pb-0.5 [scrollbar-width:none]">
        {items.map((x) => {
          const body = (
            <>
              <span aria-hidden className="flex items-center justify-between gap-2">
                <span className={`grid size-7 place-items-center rounded-lg ${x.warn ? "bg-warn-bg text-warn" : x.unavailable ? "bg-slate-200/70 text-slate-500" : "bg-brand-tint text-primary"}`}><x.icon className="size-3.5" /></span>
                {x.to ? <ChevronRightIcon className="size-3.5 text-slate-400" /> : null}
              </span>
              <span className="mt-2 block text-xs text-muted-foreground">{x.label}</span>
              <span className={`mt-0.5 block leading-tight tabular-nums ${x.unavailable ? "inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground" : `truncate text-lg font-bold ${x.warn ? "text-warn" : "text-slate-950"}`}`}>
                {x.unavailable ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-slate-400" /> : null}
                {x.value}
              </span>
            </>
          )
          const cls = `block h-full min-h-[88px] w-40 rounded-xl border p-3 ${x.primary ? "border-primary/30 bg-white" : x.unavailable ? "border-slate-200 bg-slate-50/80" : "border-slate-200 bg-slate-50/60"}`
          return (
            <li key={x.label} className="shrink-0 snap-start">
              {x.to ? <Link {...(figureLink(x.to) as { to: string })} className={`${cls} active:bg-white focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none`}>{body}</Link> : <div className={cls}>{body}</div>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
