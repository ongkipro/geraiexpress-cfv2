import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useLocation } from "@tanstack/react-router"
import { AlertCircleIcon, ArrowDownRightIcon, ArrowUpRightIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, InboxIcon, MinusIcon, type LucideIcon } from "lucide-react"
import { cn } from "cn"
import { SESSION_ENDED } from "../../lib/return-path"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert"
import { Badge } from "../ui/badge"
import { Button } from "../ui/button"
import { Checkbox } from "../ui/checkbox"
import { RadioGroup, RadioGroupItem } from "../ui/radio-group"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty"
import { Skeleton } from "../ui/skeleton"
import { LinkButton } from "./link-button"
import { linkTo, NavLink } from "./shell"
import { TOKOH, type Who } from "./tokoh"
import { Switch } from "../ui/switch"

// Shared admin kit (DEC-236, DEC-239): one page vocabulary for Gerai Admin (`app.`) and Super Admin (`owner.`), built
// only on the copied base-nova primitives and the desk size contract (`design/admin-contract.json`: 14px body, 12px
// labels, 24px figures — AdsBookCMS / TokoPhi / dashboard-01). Both SPAs import these.

export type Tone = "primary" | "safe" | "warn" | "danger" | "violet"
/** The solid tile behind a white icon (DEC-365). The colour says what the thing is: blue work, green money in hand or done,
 *  amber waiting, red urgent, violet returns and others' turn. The words beside it say the same. */
export const TILE: Record<Tone, string> = {
  primary: "bg-primary text-white",
  safe: "bg-safe text-white",
  warn: "bg-warn-fill text-white",
  danger: "bg-danger text-white",
  violet: "bg-violet text-white",
}

/** The pale surface of a figure card, in the colour of its tile. */
export const TINT: Record<Tone, string> = { primary: "bg-brand-tint", safe: "bg-safe-bg", warn: "bg-warn-bg", danger: "bg-danger-bg", violet: "bg-violet-bg" }

/**
 * Page heading row — the page's only `h1` (the topbar breadcrumb is navigation, never a second title): 24px title,
 * one muted line, actions on the right (they wrap under the title on phones).
 */
export function PageHeader({ title, description, children, inlineActions, className, pinned }: { title: string; description?: ReactNode; children?: ReactNode; inlineActions?: boolean; className?: string; /** From 768 px the title and its controls stay on top while the page scrolls under them. */ pinned?: boolean }) {
  return (
    <div className={cn("mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-3 [.flex-col>&]:mb-0", inlineActions && "max-md:items-center", pinned && "md:sticky md:top-0 md:z-30 md:-mx-6 md:-my-3 md:bg-canvas md:px-6 md:py-3 xl:-mx-8 xl:px-8", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h1 className="text-xl leading-tight font-semibold tracking-[-0.02em] text-slate-950 md:text-2xl">{title}</h1>
        {description ? <p className="max-w-[65ch] text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {/* Phones: full-row actions by default (e.g. PeriodFilter); `inlineActions` keeps compact buttons beside `h1`. */}
      {children ? <div className={cn("flex shrink-0 flex-wrap items-center gap-2", !inlineActions && "max-md:w-full")}>{children}</div> : null}
    </div>
  )
}

/**
 * One titled region (replaces hand-rolled `rounded-lg border` sections): Card with a bordered header, optional
 * description and action, then content. `flush` removes the content padding for tables that bleed to the edge.
 */
export function SectionCard({
  title,
  description,
  action,
  inlineAction,
  children,
  footer,
  flush,
  className,
  id,
  icon: Icon,
  tone = "primary",
  fold,
}: {
  /** Phones: the header opens and closes the section. `invalid` (a refused field inside) opens it; `filled` says so on a closed one. */
  fold?: { invalid: boolean; filled: boolean }
  icon?: LucideIcon
  /** Colour of the icon tile; blue unless the section is about something with a colour of its own. */
  tone?: Tone
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  /** Keep a compact action (badge or short button) on the title row at 390px instead of wrapping beneath description. */
  inlineAction?: boolean
  children: ReactNode
  footer?: ReactNode
  flush?: boolean
  className?: string
  id?: string
}) {
  const headingId = id ? `${id}-judul` : undefined
  const [open, setOpen] = useState(false)
  if (fold?.invalid && !open) setOpen(true)
  const folded = fold !== undefined && !open
  // A closed optional card is its header alone.
  const hasBody = children !== null && children !== undefined && children !== false
  return (
    <Card className={cn("min-w-0 gap-0 py-0", className)} aria-labelledby={headingId} role="region">
      <CardHeader className={cn("bg-brand-tint py-3 md:py-3.5", hasBody && "border-b border-slate-200/70", folded && "max-md:grid-rows-1 max-md:gap-0 max-md:border-b-0", fold && "relative max-md:pr-12", inlineAction && "has-data-[slot=card-action]:grid-cols-[1fr_auto]", inlineAction && !description && "items-center")}>
        <CardTitle>
          <h2 id={headingId} className={cn("text-sm font-semibold text-slate-950 md:text-base", Icon && "flex items-center gap-2.5")}>
            {Icon ? <span aria-hidden className={cn("grid size-7 shrink-0 place-items-center rounded-lg", TILE[tone])}><Icon className="size-4" /></span> : null}
            {title}
          </h2>
        </CardTitle>
        {description ? <CardDescription className={cn(folded && "max-md:hidden")}>{description}</CardDescription> : null}
        {fold ? (
          <button type="button" aria-expanded={open} aria-label={typeof title === "string" ? title : undefined} aria-description={folded && fold.filled ? "Terisi" : undefined} onClick={() => setOpen((v) => !v)} className="absolute inset-0 flex min-h-11 items-center justify-end gap-2 rounded-t-[inherit] px-4 text-xs font-medium text-safe outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset md:hidden">
            {folded && fold.filled ? <><span aria-hidden className="size-1.5 rounded-full bg-current" />Terisi</> : null}
            <ChevronDownIcon aria-hidden className={cn("size-4 text-slate-500 transition-transform", open && "rotate-180")} />
          </button>
        ) : null}
        {action ? <CardAction className={inlineAction ? cn("col-start-2 row-start-1 mt-0 justify-self-end", description ? "row-span-2" : "-my-2 self-center sm:@[25rem]/card-header:row-span-1") : undefined}>{action}</CardAction> : null}
      </CardHeader>
      {hasBody ? <CardContent className={cn("py-4 md:py-5", flush && "px-0 py-0 md:py-0", folded && "max-md:hidden")}>{children}</CardContent> : null}
      {footer ? <CardFooter>{footer}</CardFooter> : null}
    </Card>
  )
}

export type Trend = { value: number; label: string; goodWhen?: "up" | "down" }

/**
 * KPI tile (TokoPhi `kpi-tile` rhythm): header row = solid icon tile + 12px label, delta pill on the right; 24px bold
 * tabular figure; one 12px caption. Padding 16/20px, 12px between groups, 4px inside a group. No gradient; the delta
 * pill pairs a glyph with a word (never colour alone). `to` makes the whole tile a link.
 */
export function MetricCard({
  label,
  value,
  trend,
  footer,
  fullFooter,
  to,
  tone,
  icon: Icon,
  priority,
  unavailable,
  className,
}: {
  label: string
  value: ReactNode
  trend?: Trend | null
  footer?: ReactNode
  /** Never cut the caption: its last words are a figure shown nowhere else. */
  fullFooter?: boolean
  to?: string
  /** Colour of the icon tile. `warn` also colours the figure and the card: it waits for the operator. */
  tone?: Tone
  icon?: typeof ArrowUpRightIcon
  priority?: "primary" | "secondary"
  unavailable?: boolean
  className?: string
}) {
  const isPrimary = priority === "primary"
  const isSecondary = priority === "secondary"
  const body = (
    <Card
      data-metric
      className={cn(
        "h-full gap-0 p-4 md:p-5",
        unavailable ? isSecondary && "bg-slate-50" : TINT[tone ?? "primary"],
        to && "transition-colors duration-150 group-active/metric:duration-0",
        to && (tone === "warn" ? "group-hover/metric:border-warn/40 group-active/metric:border-warn/60" : "group-hover/metric:border-primary/40 group-active/metric:border-primary/60"),
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs font-medium", isPrimary ? "text-slate-700" : "text-muted-foreground")}>
          {/* DEC-281: on a linked card the tile answers hover (CSS only, no motion under reduced-motion). */}
          {Icon ? <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-lg", isPrimary ? "size-8" : "size-7", unavailable ? "bg-slate-200 text-slate-500" : TILE[tone ?? "primary"], to && "transition-transform duration-150 motion-safe:group-hover/metric:scale-105")}><Icon className="size-4" /></span> : null}
          {/* A label wraps instead of ending in "…" (DEC-260); it drops under the icon only when its longest word does not fit. */}
          <span className="min-w-0 flex-1 basis-[min-content]">{label}</span>
        </span>
        {trend ? <TrendBadge trend={trend} /> : to ? <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-slate-400 transition-[color,transform] duration-150 group-hover/metric:text-primary motion-safe:group-hover/metric:translate-x-0.5" /> : null}
      </div>
      <div
        className={cn(
          "mt-3 tracking-[-0.02em] break-words tabular-nums",
          unavailable
            ? "inline-flex items-center gap-1.5 text-sm leading-8 font-semibold text-muted-foreground"
            : isPrimary
              ? "text-2xl leading-tight font-bold text-slate-950 sm:text-[28px]"
              : "text-xl leading-tight font-bold text-slate-950 sm:text-2xl",
          tone === "warn" && !unavailable && "text-warn",
        )}
      >
        {unavailable ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-slate-400" /> : null}
        {value}
      </div>
      {footer ? <div className={cn("mt-1.5 text-xs text-muted-foreground tabular-nums", !fullFooter && "line-clamp-2")}>{footer}</div> : null}
    </Card>
  )
  return to ? (
    <Link {...(linkTo(to) as { to: string })} data-metric-link className="group/metric block rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  )
}

export function TrendBadge({ trend }: { trend: Trend }) {
  const up = trend.value > 0
  const flat = trend.value === 0
  const good = flat ? null : (trend.goodWhen ?? "up") === "up" ? up : !up
  const Icon = flat ? MinusIcon : up ? ArrowUpRightIcon : ArrowDownRightIcon
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
        good === true ? "bg-safe-bg text-safe" : good === false ? "bg-danger-bg text-danger" : "bg-slate-100 text-muted-foreground",
      )}
      title={trend.label}
      aria-label={`${trend.value > 0 ? "naik" : trend.value < 0 ? "turun" : "tetap"} ${Math.abs(trend.value)}% ${trend.label}`}
    >
      <Icon aria-hidden className="size-3" />
      {trend.value > 0 ? "+" : ""}
      {trend.value.toLocaleString("id-ID")}%
    </span>
  )
}

/**
 * DEC-277 segmented stat strip (volum-admin): MetricCards share one bordered panel split by 1 px rules (the panel's
 * grey shows through a 1 px gap). 2 columns on phones (an odd 3rd tile spans full width), one below 19rem (enlarged text), `cols` on wide screens
 * (four columns by the strip's own width in rem, so enlarged text keeps amounts whole).
 */
export function MetricGrid({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 }) {
  return <div className="@container"><div className={cn("grid grid-cols-2 gap-px overflow-hidden @max-[19rem]:grid-cols-1 rounded-xl border border-slate-200 bg-slate-200 [&_[data-metric]]:rounded-none [&_[data-metric]]:border-0 [&_[data-metric-link]]:rounded-none [&_[data-metric-link]]:focus-visible:ring-inset", cols === 4 ? "@[54rem]:grid-cols-4" : "lg:grid-cols-3 [&>*:last-child:nth-child(odd)]:col-span-2 @max-[19rem]:[&>*:last-child:nth-child(odd)]:col-span-1 lg:[&>*:last-child:nth-child(odd)]:col-span-1")}>{children}</div></div>
}

const DOT = { safe: "bg-safe", warn: "bg-warn", danger: "bg-danger", muted: "bg-muted-foreground", primary: "bg-primary", violet: "bg-violet" } as const
export type StatusTone = keyof typeof DOT

const CHIP: Record<StatusTone, string> = {
  safe: "bg-safe-bg text-safe",
  warn: "bg-warn-bg text-warn",
  danger: "bg-danger-bg text-danger",
  muted: "bg-slate-100 text-slate-600",
  primary: "bg-brand-tint text-primary",
  violet: "bg-violet-bg text-violet",
}

/** Status = dot + Indonesian label (never colour alone) on a tinted chip (DEC-278: monday/ClickUp status colours; every
 *  pair ≥ 4.5:1). */
export function StatusBadge({ tone, children, className }: { tone: StatusTone; children: ReactNode; className?: string }) {
  return (
    <Badge variant="outline" className={cn("gap-1.5 border-transparent font-medium", CHIP[tone], className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} aria-hidden />
      {children}
    </Badge>
  )
}

/** Page-level condition (banner): Alert with title, description and an optional action. Amber: every one of them asks the
 *  operator for something; red for what failed. Not for toasts. */
export function CalloutAlert({ title, children, action, tone = "default" }: { title: ReactNode; children?: ReactNode; action?: ReactNode; tone?: "default" | "destructive" }) {
  return (
    <Alert variant={tone} className={cn("border-transparent text-slate-900", tone === "destructive" ? "bg-danger-bg *:[svg]:text-danger" : "bg-warn-bg *:[svg]:text-warn")}>
      <AlertCircleIcon aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      {children ? <AlertDescription className="text-slate-700">{children}</AlertDescription> : null}
      {action ? <AlertAction>{action}</AlertAction> : null}
    </Alert>
  )
}

export function LoadingState({ label = "Memuat…", rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-6 w-1/3" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}

/** The way back in after `SESSION_ENDED`. A link, never a redirect: what was typed stays until the operator leaves. */
export function SignInLink({ size, className }: { size?: "sm"; className?: string }) {
  const kembali = useLocation({ select: (l) => l.href })
  return <LinkButton to="/masuk" state={{ kembali }} size={size} className={className}>Masuk</LinkButton>
}

export function ErrorState({ message, onRetry, pending }: { message: string; onRetry?: () => void; pending?: boolean }) {
  return (
    <Alert variant="destructive">
      <AlertCircleIcon aria-hidden />
      <AlertTitle>{message}</AlertTitle>
      {message === SESSION_ENDED ? (
        <AlertDescription>
          <SignInLink className="mt-2" />
        </AlertDescription>
      ) : onRetry ? (
        <AlertDescription>
          <Button variant="outline" onClick={onRetry} disabled={pending} className="mt-2">
            {pending ? "Memuat…" : "Coba lagi"}
          </Button>
        </AlertDescription>
      ) : null}
    </Alert>
  )
}

/** DEC-281: an empty state leads with a meaning icon on a tinted tile (green when "nothing to do" is good news); it
 *  settles in with a short fade/zoom, none under reduced motion. `who` puts a shopkeeper or the courier there instead
 *  (DEC-342): first-use and "all done" states only, never a search without results and never a cashier form. */
export function EmptyState({ title, body, action, icon: Icon = InboxIcon, tone = "primary", who }: { title: string; who?: Who; body?: string; action?: ReactNode; icon?: LucideIcon; tone?: "primary" | "safe" }) {
  return (
    <Empty className="border-0 py-10">
      <EmptyHeader>
        {who ? <img src={TOKOH[who]} alt="" width={350} height={335} className="mb-1 h-36 w-auto rounded-3xl bg-primary/10 px-3 pt-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-300" /> : <span aria-hidden className={cn("mb-1 grid size-12 place-items-center rounded-xl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-90 motion-safe:duration-300", tone === "safe" ? "bg-safe-bg text-safe" : "bg-brand-tint text-primary")}>
          <Icon className="size-6" strokeWidth={1.75} />
        </span>}
        <EmptyTitle>{title}</EmptyTitle>
        {body ? <EmptyDescription>{body}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  )
}

const PART: Record<StatusTone, string> = { safe: "bg-safe", warn: "bg-warn-fill", danger: "bg-danger", violet: "bg-violet", primary: "bg-primary", muted: "bg-slate-300" }
/** One amount split into coloured parts (DEC-365), for the eye only: each part's figure is written beside it, with the same
 *  dot. What is left of `total` stays grey. */
export function SplitBar({ parts, total, className }: { parts: Array<{ value: number; tone: StatusTone }>; total: number; className?: string }) {
  return (
    <span aria-hidden className={cn("flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-200", className)}>
      {parts.map((p) => p.value > 0 ? <span key={p.tone} className={cn("min-w-1 shrink-0", PART[p.tone])} style={{ width: `${Math.min(100, (p.value / Math.max(1, total)) * 100)}%` }} /> : null)}
    </span>
  )
}
/** The dot that ties a written figure to its part of a `SplitBar`. */
export const PartDot = ({ tone }: { tone: StatusTone }) => <span aria-hidden className={cn("mr-1.5 inline-block size-2 rounded-full align-[0.05em]", PART[tone])} />

/** Proportional bar for a share of a total (e.g. order sources); value text is always shown beside it. */
export function ShareBar({ label, value, total, suffix }: { label: string; value: number; total: number; suffix?: string }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 tabular-nums">{suffix ?? `${pct}%`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/**
 * Checkbox with its label as a full ≥ 44px row (comfort `labelTarget`): base-nova `Checkbox` keeps a native input
 * underneath, so `getByLabel(...)`/`.check()` and form semantics behave like the native control it replaces.
 */
export function CheckboxField({
  checked,
  onCheckedChange,
  children,
  disabled,
  id,
  align = "center",
  className,
  errorId,
}: {
  checked: boolean
  onCheckedChange: (v: boolean) => void
  /** Id of the shown error text; marks the box invalid. */
  errorId?: string
  children: ReactNode
  disabled?: boolean
  id?: string
  align?: "center" | "start"
  className?: string
}) {
  return (
    <label htmlFor={id} className={cn("flex min-h-11 cursor-pointer gap-2.5 text-base md:text-sm has-disabled:cursor-not-allowed has-disabled:opacity-60 md:min-h-9 md:text-sm", align === "start" ? "items-start py-1.5" : "items-center", className)}>
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} disabled={disabled} aria-invalid={errorId ? true : undefined} aria-describedby={errorId} className={cn("size-6 md:size-[18px]", align === "start" && "mt-0.5")} />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  )
}

export interface Choice<V extends string> {
  value: V
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}

/**
 * Single choice from 2–7 options as selectable option cards (DEC-236 replaces hand-rolled `role="radio"` pills):
 * base-nova `RadioGroup` (arrow-key navigation, one tab stop, `role="radio"` named by its label), each option a full
 * ≥ 44px row with a visible radio dot, so the whole card is the hit area.
 */
export function ChoiceGroup<V extends string>({
  label,
  value,
  onValueChange,
  choices,
  layout = "row",
  className,
}: {
  label: string
  value: V | null
  onValueChange: (v: V) => void
  choices: Array<Choice<V>>
  /** `segmented`: a compact pill switcher (2–3 short options); the radio dot is visually hidden, the pill shows state. */
  layout?: "row" | "column" | "grid" | "segmented"
  className?: string
}) {
  const seg = layout === "segmented"
  return (
    <RadioGroup
      aria-label={label}
      value={value ?? ""}
      onValueChange={(v) => onValueChange(v as V)}
      className={cn(
        layout === "row" ? "flex flex-wrap gap-2" : layout === "grid" ? "grid grid-cols-[repeat(auto-fit,minmax(min(13rem,100%),1fr))] gap-2" : seg ? "inline-flex w-auto gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5" : "flex flex-col gap-2",
        className,
      )}
    >
      {choices.map((c) => (
        <label
          key={c.value}
          className={cn(
            seg
              ? "relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-slate-600 transition-colors hover:text-slate-950 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-data-checked:bg-white has-data-checked:text-primary has-data-checked:shadow-[0_1px_2px_rgba(15,23,42,0.08)] has-data-disabled:cursor-not-allowed has-data-disabled:opacity-60 md:min-h-8"
              : "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base md:text-sm transition-colors hover:border-primary/40 hover:bg-brand-tint/60 has-data-checked:border-primary has-data-checked:bg-brand-tint has-data-checked:text-primary has-data-disabled:cursor-not-allowed has-data-disabled:opacity-60 md:min-h-9 md:text-sm",
            !seg && c.description && "items-start",
          )}
        >
          <RadioGroupItem value={c.value} disabled={c.disabled} className={seg ? "absolute inset-0 aspect-auto size-auto rounded-md border-0 opacity-0 after:hidden" : c.description ? "mt-0.5" : undefined} />
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{c.label}</span>
            {c.description ? <span className="text-xs text-muted-foreground">{c.description}</span> : null}
          </span>
        </label>
      ))}
    </RadioGroup>
  )
}

/**
 * Settings switch row (TokoPhi `ToggleRow`): title + one helper line on the left, Switch on the right. The whole row is
 * the hit area (a `<label>`), while the switch is named by the title only and described by the helper line.
 */
export function ToggleRow({ id, title, description, checked, onCheckedChange, disabled, className, children }: { id: string; title: ReactNode; description?: ReactNode; checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean; className?: string; children?: ReactNode }) {
  return (
    <div className={cn("py-3 first:pt-0 last:pb-0", className)}>
      <label className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-4", disabled && "cursor-not-allowed")}>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span id={`${id}-t`} className={cn("text-sm font-medium text-slate-900", disabled && "text-muted-foreground")}>{title}</span>
          {description ? <span id={`${id}-d`} className="text-xs text-muted-foreground">{description}</span> : null}
        </span>
        <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} aria-labelledby={`${id}-t`} aria-describedby={description ? `${id}-d` : undefined} />
      </label>
      {children}
    </div>
  )
}

/** Read-only value with a copy action (URLs, endpoints): mono text in a muted well + an outline `Salin` button. */
export function CopyField({ label, value, action, copyLabel = "Salin" }: { label: string; value: string; action?: ReactNode; copyLabel?: string }) {
  const [copied, setCopied] = useState(false)
  const id = `cf-${label.replace(/\W+/g, "-").toLowerCase()}`
  return (
    <div className="@container flex min-w-0 flex-col gap-1.5">
      <span id={id} className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-col gap-2 sm:@[22rem]:flex-row sm:@[22rem]:items-center">
        <code aria-labelledby={id} className="flex min-h-9 min-w-0 flex-1 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs break-all text-slate-800">{value}</code>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(value)
                ?.then(() => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 2000)
                })
                .catch(() => undefined)
            }}
          >
            {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
            {copied ? "Tersalin" : copyLabel}
          </Button>
          {action}
        </div>
      </div>
    </div>
  )
}

/**
 * A plain card surface for a region whose heading lives inside it (forms, step panels, read-only blocks): the shared
 * Card primitive with comfort padding. Use SectionCard when the region has a title row of its own.
 */
export function Panel({ as = "section", className, children, ...rest }: { as?: "section" | "div" | "form" | "li" | "details" | "dl"; className?: string; children: ReactNode } & Record<string, unknown>) {
  const Tag = as as "section"
  return (
    <Tag data-slot="card" className={cn("min-w-0 rounded-xl border border-slate-200 bg-card p-4 text-sm text-card-foreground md:p-5", className)} {...rest}>
      {children}
    </Tag>
  )
}

/** A card list with row dividers (DEC-236): replaces hand-rolled `ul.divide-y.rounded-lg.border.bg-card`. */
export function ItemList({ className, children, ...rest }: { className?: string; children: ReactNode } & Record<string, unknown>) {
  return (
    <ul data-slot="card" className={cn("min-w-0 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-card text-sm text-card-foreground", className)} {...rest}>
      {children}
    </ul>
  )
}

export type TabStripItem = {
  id: string
  label: ReactNode
  badge?: { count: ReactNode; tone?: "danger" | "warn" | "primary" | "muted" } | null
} & ({ to: string; search?: Record<string, unknown>; onClick?: never } | { to?: never; onClick: () => void })

const TAB_BADGE: Record<"danger" | "warn" | "primary" | "muted", string> = {
  danger: "bg-danger-bg text-danger",
  warn: "bg-warn-bg text-warn",
  primary: "bg-brand-tint text-primary",
  muted: "bg-slate-100 text-slate-600",
}

/**
 * Shared route-backed (`to`) or state-backed (`onClick`) tab strip (DEC-278 brand-blue active text, phone horizontal
 * scroll centering `[aria-current=page],[aria-pressed=true]`, and `explicitUndefined` for query-param base routes).
 */
export function TabStrip({
  items,
  activeId,
  ariaLabel,
  className,
}: {
  items: ReadonlyArray<TabStripItem>
  activeId: string
  ariaLabel: string
  className?: string
}) {
  const strip = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = strip.current
    const active = nav?.querySelector<HTMLElement>("[aria-current=page],[aria-pressed=true]")
    if (!nav || !active) return
    const n = nav.getBoundingClientRect()
    const a = active.getBoundingClientRect()
    nav.scrollLeft += a.left + a.width / 2 - (n.left + n.width / 2)
  }, [activeId])
  return (
    <nav ref={strip} aria-label={ariaLabel} className={cn("-mx-4 overflow-x-auto px-4 scroll-fade-x [scrollbar-width:none] lg:mx-0 lg:px-0", className)}>
      <ul className="flex w-max gap-0.5 rounded-lg bg-slate-200/70 p-1 lg:w-fit lg:max-w-full lg:flex-wrap">
        {items.map((t) => {
          const active = t.id === activeId
          const itemClass = cn(
            "flex h-11 cursor-pointer items-center gap-1.5 rounded-md px-3 text-base whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:h-8 md:text-sm",
            active ? "bg-white font-medium text-primary shadow-[0_1px_2px_rgba(15,23,42,0.08)]" : "text-slate-600 hover:bg-white/60 hover:text-slate-950 active:text-slate-950",
          )
          const content = (
            <>
              {t.label}
              {t.badge ? (
                <span className={cn("rounded-full px-1.5 text-xs font-semibold tabular-nums", TAB_BADGE[t.badge.tone ?? "danger"])}>
                  {t.badge.count}
                </span>
              ) : null}
            </>
          )
          return (
            <li key={t.id}>
              {"to" in t && typeof t.to === "string" ? (
                <NavLink target={t.to} {...(t.search ? { search: t.search } : {})} aria-current={active ? "page" : undefined} className={itemClass}>
                  {content}
                </NavLink>
              ) : (
                <button type="button" aria-pressed={active} onClick={t.onClick} className={itemClass}>
                  {content}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/**
 * Phones only: compact KPI strip so four tiles do not push lists a screen down.
 * Desktop keeps `MetricCard` / `MetricGrid` inside `hidden md:block`.
 */
export function MetricStrip({ items }: { items: Array<{ label: string; value: ReactNode; tone?: "warn"; to?: string }> }) {
  return (
    <dl className="grid auto-cols-fr grid-flow-col divide-x divide-slate-100 rounded-xl border border-slate-200 bg-white md:hidden">
      {items.map((m) => (
        <div key={m.label} className="relative flex min-h-11 min-w-0 flex-col-reverse justify-end gap-0.5 px-1.5 py-2 text-center">
          <dt className="text-xs leading-tight text-muted-foreground">{m.label}</dt>
          <dd className={`text-lg leading-tight font-bold tabular-nums ${m.tone === "warn" ? "text-warn" : "text-slate-950"}`}>
            {m.to ? (
              // The link covers the whole cell (over 44 px high).
              <Link {...(linkTo(m.to) as { to: string })} className="outline-none after:absolute after:inset-0 after:rounded-lg active:after:bg-brand-tint/50 focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
                <span className="sr-only">{m.label}: </span>
                {m.value}
              </Link>
            ) : (
              m.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Shared toggleable filter chip (DEC-278 brand-blue active tint, >= 44px phone height).
 */
export function FilterChip({
  active,
  pill,
  size = "sm",
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant"> & { active: boolean; pill?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      aria-pressed={active}
      className={cn(
        "max-md:min-h-11",
        pill && "rounded-full",
        active
          ? "border-primary bg-brand-tint font-medium text-primary hover:bg-brand-tint-strong/60 hover:text-primary"
          : "border-slate-200 bg-white text-slate-700",
        className,
      )}
      {...props}
    />
  )
}

/**
 * Shared semantic key-value list (`<dl>`) for summaries, side peeks, and detail records.
 */
export function KeyValueList({ className, children, ...rest }: React.ComponentProps<"dl">) {
  return (
    <dl className={cn("min-w-0", className)} {...rest}>
      {children}
    </dl>
  )
}

export function KeyValueRow({
  label,
  children,
  layout = "between",
  className,
  labelClassName,
  valueClassName,
}: {
  label: ReactNode
  children: ReactNode
  layout?: "between" | "grid"
  className?: string
  labelClassName?: string
  valueClassName?: string
}) {
  return (
    <div
      className={cn(
        layout === "grid" ? "grid gap-1 py-2.5 sm:grid-cols-[200px_1fr]" : "flex justify-between gap-4 py-2.5",
        className,
      )}
    >
      <dt className={cn("text-xs text-muted-foreground", layout === "grid" ? "sm:text-sm" : "shrink-0", labelClassName)}>{label}</dt>
      <dd className={cn("min-w-0 break-words", layout === "grid" ? "text-sm" : "text-right", valueClassName)}>{children}</dd>
    </div>
  )
}

/**
 * Shared bottom commit/action bar (`data-commit-bar`) with iOS safe-area padding.
 * `phone` = fixed below `md` (`md:hidden`); `compact` = fixed below `lg` (`lg:hidden`, e.g. POS tablet);
 * `responsive` = fixed below `md`, inline on `md+`; `always` = fixed on phone, sticky card on `md+`.
 */
export function StickyActionBar({
  mode = "responsive",
  className,
  children,
}: {
  mode?: "phone" | "compact" | "responsive" | "always"
  className?: string
  children: ReactNode
}) {
  return (
    <div
      data-commit-bar
      className={cn(
        mode === "phone" &&
          "fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-slate-200/80 bg-card/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xs md:hidden",
        mode === "compact" &&
          "fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-slate-200/80 bg-card/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xs lg:hidden",
        mode === "responsive" &&
          "flex flex-wrap items-center gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-slate-200/80 max-md:bg-card/95 max-md:px-3 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:backdrop-blur-xs",
        mode === "always" &&
          "fixed inset-x-0 bottom-0 z-30 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/80 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-1px_2px_rgba(15,23,42,0.04)] backdrop-blur-xs md:sticky md:bottom-4 md:rounded-xl md:border md:border-slate-200 md:px-4 md:pb-3",
        className,
      )}
    >
      {children}
    </div>
  )
}
