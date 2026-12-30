import type { ReactNode, Ref } from "react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { CheckIcon, CircleAlertIcon, CircleCheckIcon, InfoIcon, ShieldCheckIcon, TriangleAlertIcon } from "lucide-react"
import { Button } from "../ui/button"
import { BrandWordmark } from "../brand-wordmark"
import { AwningEdge, DaftarArt, DaftarStrip, dayPart, DoorStrip, MasukArt, type DaftarScene, type MasukScene } from "./auth-art"

/**
 * The brand site for an `app.` host (`app.geraiexpress.com` → `geraiexpress.com`, `app-staging.` → `staging.`,
 * `app.geraiexpress.localhost:55190` → `geraiexpress.localhost:55190`); null on `owner.`, where the mark stays static.
 */
export function brandHome(loc: Pick<Location, "protocol" | "host"> = window.location): string | null {
  const h = loc.host
  if (h.startsWith("app-staging.")) return `${loc.protocol}//staging.${h.slice("app-staging.".length)}`
  if (h.startsWith("app.")) return `${loc.protocol}//${h.slice("app.".length)}`
  return null
}

/** Good enough to move the picture; the forms and the server do the real check. */
export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim())

const LEGAL_LINK_CLS = "transition-colors hover:text-primary hover:underline active:text-brand-deep"

function Mark({ home, onDarkMobile = false }: { home: string | null; onDarkMobile?: boolean }) {
  const body = (
    <span className="flex flex-col items-start justify-center gap-0.5 leading-none">
      <BrandWordmark
        tone={onDarkMobile ? "responsive-dark-mobile" : "light"}
        className="block h-[21px] w-auto shrink-0 min-[960px]:h-[24px]"
      />
      <span className="sr-only">GeraiExpress</span>
      <span className={`pl-px text-xs font-semibold leading-none text-slate-500 ${onDarkMobile ? "max-sm:text-blue-200" : "max-sm:text-slate-600"}`}>
        by Mengantar
      </span>
    </span>
  )
  const cls = `inline-flex min-h-11 shrink-0 items-center rounded-xs focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none min-[960px]:min-h-9 ${onDarkMobile ? "max-sm:focus-visible:ring-white/80" : ""}`
  // The mark is the way to the brand site (no separate `Beranda` link beside it).
  return home ? (
    <a href={home} data-auth-mark className={cls} aria-label="GeraiExpress, by Mengantar, ke halaman utama">{body}</a>
  ) : (
    <div data-auth-mark className={cls} aria-label="GeraiExpress, by Mengantar" role="img">{body}</div>
  )
}

function LegalLine({ home, year, align = "center" }: { home: string | null; year: number; align?: "center" | "left" }) {
  if (!home) return null
  return (
    <p className={`${align === "left" ? "text-left" : "text-center"} text-xs text-slate-500`}>
      © {year} GeraiExpress · <a href={`${home}/ketentuan`} className={LEGAL_LINK_CLS}>Ketentuan Layanan</a> ·{" "}
      <a href={`${home}/privasi`} className={LEGAL_LINK_CLS}>Kebijakan Privasi</a>
    </p>
  )
}

/**
 * Auth shell with three identities (DEC-326, DEC-327; DEC-304: Masuk and Daftar never look alike, no tab switcher):
 * - **Masuk** (default on `app.`, also `/masuk/kode`, `/lupa-sandi`, `/atur-sandi`, `/undangan`, `/daftar/status`): from
 *   960px the form is on the right and the gerai with its shutter on the left (`MasukArt`).
 * - **Daftar** (`flow="daftar"`): from 960px the form is on the left and the gerai being built on the right (`DaftarArt`).
 * - **Owner** (`variant="owner"`): one quiet card, no picture.
 * Below 960px the page stands under an awning (with `<DoorStrip>` on Masuk when height ≥ 730px and `<DaftarStrip>` on
 * Daftar when height ≥ 890px). Where the form stands (DEC-333):
 * - On `app.`, the active task sits centred between the top bar/awning and the grounded footer band (`[data-auth-foot]`,
 *   carrying navigation/help links, optional verified step note, and `LegalLine`). Per-flow/per-step `rem`-based `pt`
 *   formulas keep Masuk's title fixed across pages and errors and keep each Daftar step's title steady while typing.
 * - On the console (`variant="owner"`), one quiet card centred by its own height (`m-auto`).
 */
export function AuthCard({
  title,
  description,
  children,
  corner,
  footNote,
  progress,
  flow,
  variant = "app",
  open = 0,
  refused,
  build,
  framedSheet = false,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
  /** Secondary links anchored in the column footer band (`Daftar Sekarang`, `Sudah punya akun? Masuk`, `Keluar`, …). */
  corner?: ReactNode
  /** One short verified fact shown beside/above legal links in the column footer band (Daftar steps). */
  footNote?: ReactNode
  /** Above the title (the `WizardBar` of the register flow). */
  progress?: ReactNode
  /** Which app flow this page belongs to. DEC-282: Masuk and Daftar are two pages linked under the form, never tabs. */
  flow?: "masuk" | "daftar"
  /** `owner` = the internal console: static mark, Super Admin pill, console reassurance. */
  variant?: "app" | "owner"
  /** Masuk pages: how far the shutter of the picture is up. */
  open?: MasukScene["open"]
  refused?: boolean
  /** Register pages: which parts of the gerai in the picture are built. */
  build?: DaftarScene
  /** DEC-339 ("Lembar Selesai"): closes the white sheet snugly under the last button on tall phones (< 640 px, ≥ 700 px). */
  framedSheet?: boolean
}) {
  const home = variant === "owner" ? null : brandHome()
  const isOwner = variant === "owner"
  const isRegister = flow === "daftar" && !isOwner
  const isFramedSheet = Boolean(framedSheet && !isRegister && !isOwner)
  const regStep = isRegister ? (build?.step ?? 1) : null
  const year = new Date().getFullYear()
  const part = dayPart(new Date().getHours())
  const footLinkCls =
    "text-sm leading-snug text-slate-600 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:font-semibold [&_a]:text-primary [&_a]:transition-colors [&_a]:hover:text-brand-deep [&_a]:hover:underline [&_a]:active:opacity-80 min-[960px]:[&_a]:min-h-7 [&_button]:min-h-11 min-[960px]:[&_button]:min-h-8"
  const formRulesCls =
    "[&_[data-slot=input]:not([data-otp])]:h-11 md:[&_[data-slot=input]:not([data-otp])]:h-10 max-sm:[&_[data-slot=input]:not([data-otp])]:rounded-xl max-sm:[&_[data-slot=input]:not([data-otp])]:px-3.5 max-sm:[&_[data-slot=button]]:rounded-xl [&_[data-slot=button][type=submit]]:bg-primary [&_[data-slot=button][type=submit]]:md:h-10 [&_[data-slot=button][type=submit]:hover]:bg-brand-deep [&_[data-slot=button][type=submit]:active]:bg-brand-deep" +
    (!isRegister
      ? " max-sm:[@media(min-height:700px)]:[&_[data-slot=input]:not([data-otp])]:h-12 max-sm:[@media(min-height:700px)]:[&_[data-slot=button][type=submit]]:h-12"
      : "")
  const step2CompactCls =
    regStep === 2
      ? "[&_[data-slot=field]]:gap-1 [&_[data-slot=field-description]]:leading-tight [@media(max-height:780px)]:md:[&_[data-slot=input]:not([data-otp])]:h-9"
      : ""

  const card = (
    <section
      data-auth-card
      className={`flex flex-col ${isRegister ? (regStep === 2 ? "gap-2 sm:gap-2.5" : "gap-2.5 sm:gap-3") : "gap-4"} ${isOwner ? "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.04)] sm:p-6" : ""} ${formRulesCls} ${step2CompactCls}`}
    >
      {progress}
      <div className="flex flex-col gap-1">
        <h1 className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-slate-950 sm:text-2xl">{title}</h1>
        {description ? <p className="text-sm leading-snug text-slate-600">{description}</p> : null}
      </div>
      {children}
      {isOwner && corner ? <div className={`-mt-0.5 border-t border-slate-200 pt-3 ${footLinkCls}`}>{corner}</div> : null}
    </section>
  )

  if (isOwner) {
    return (
      <div data-auth-stage data-auth-mode="masuk" className="grid h-dvh w-full overflow-hidden bg-gx-tile text-slate-900">
        <main data-auth-main className="flex min-h-0 flex-col overflow-y-auto px-4 py-3 sm:px-6">
          <div data-auth-col className="m-auto flex w-full max-w-[432px] shrink-0 flex-col gap-3">
            <div data-auth-bar className="flex shrink-0 items-center justify-between gap-4 px-1">
              <Mark home={home} />
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">Super Admin</span>
            </div>
            {card}
            <p data-auth-reassurance className="flex items-center justify-center gap-1.5 px-2 text-center text-xs text-slate-600">
              <ShieldCheckIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
              <span>Konsol internal GeraiExpress · Verifikasi dua langkah TOTP.</span>
            </p>
          </div>
        </main>
      </div>
    )
  }

  // Per-flow / per-step `pt` formulas (DEC-333) for ≥ 640 px so desktop/tablet stay vertically centred without jumping.
  // Below 640 px (concept "Lembar Loket"), forms anchor from the top of the rising white sheet so inputs stay above the
  // virtual keyboard and `h1` never shifts across steps.
  const colPosCls = isRegister
    ? !progress
      ? "sm:my-auto sm:py-3 max-sm:pt-5 max-sm:pb-4"
      : regStep === 1
        ? "max-sm:pt-5 max-sm:pb-3 max-sm:[@media(max-height:560px)]:pt-3 sm:pb-2.5 min-[960px]:pt-[max(0.75rem,min(calc((100dvh-39rem)/2),calc(100dvh-41.5rem)))] sm:max-[959px]:pt-[max(0.75rem,min(calc((100dvh-48rem)/2),calc(100dvh-50.5rem)))]"
        : regStep === 2
          ? "max-sm:pt-4 max-sm:pb-2.5 max-sm:[@media(max-height:560px)]:pt-2.5 sm:pb-2 min-[960px]:pt-[max(0.75rem,min(calc((100dvh-42rem)/2),calc(100dvh-44.25rem)))] sm:max-[959px]:pt-[max(0.75rem,min(calc((100dvh-50.5rem)/2),calc(100dvh-52.5rem)))]"
          : "max-sm:pt-5 max-sm:pb-3 max-sm:[@media(max-height:560px)]:pt-3 sm:pb-2.5 min-[960px]:pt-[max(0.75rem,min(calc((100dvh-32.5rem)/2),calc(100dvh-41rem)))] sm:max-[959px]:pt-[max(0.75rem,min(calc((100dvh-41.5rem)/2),calc(100dvh-49.5rem)))]"
    : "max-sm:pt-5 max-sm:pb-4 max-sm:[@media(max-height:560px)]:pt-3.5 max-sm:[@media(max-height:560px)]:pb-3 sm:pb-2.5 min-[960px]:pt-[max(0.75rem,min(calc((100dvh-29.5rem)/2),calc(100dvh-38rem)))] sm:max-[959px]:pt-[max(0.75rem,min(calc((100dvh-40.5rem)/2),calc(100dvh-49rem)))]"

  const hasFootTop = Boolean(corner || footNote)
  const footPadCls =
    regStep === 2
      ? "max-sm:[@media(max-height:760px)]:py-1.5"
      : ""

  const mobileMainCls = isRegister
    ? "max-sm:bg-brand-tint max-sm:[background-image:linear-gradient(rgb(46_71_186/.07)_1px,transparent_1px),linear-gradient(90deg,rgb(46_71_186/.07)_1px,transparent_1px)] max-sm:[background-size:24px_24px]"
    : "max-sm:bg-gx-navy"
  const mobileSheetCls = isRegister
    ? "max-sm:max-w-none max-sm:flex-1 max-sm:rounded-t-[24px] max-sm:border-t max-sm:border-primary/15 max-sm:bg-white max-sm:px-5 max-sm:shadow-[0_-2px_16px_rgba(46,71,186,0.06)]"
    : "max-sm:max-w-none max-sm:flex-1 max-sm:rounded-t-[24px] max-sm:bg-white max-sm:px-5 max-sm:shadow-[0_-4px_24px_rgba(1,38,118,0.18)]"

  return (
    <div
      data-auth-stage
      data-auth-mode={isRegister ? "daftar" : "masuk"}
      data-auth-sheet={isFramedSheet ? "framed" : undefined}
      className={`grid h-dvh w-full overflow-hidden bg-white text-slate-900 ${isRegister ? "min-[960px]:grid-cols-[minmax(460px,5fr)_minmax(0,6fr)]" : "min-[960px]:grid-cols-[minmax(0,6fr)_minmax(440px,5fr)]"}`}
    >
      <main data-auth-main className={`flex min-h-0 flex-col overflow-y-auto ${mobileMainCls} ${isRegister ? "" : "min-[960px]:order-2"}`}>
        <div
          data-auth-bar
          className={`flex shrink-0 items-center px-4 pt-1 sm:px-8 min-[960px]:pt-3 max-sm:justify-between max-sm:gap-2 max-sm:px-5 max-sm:pt-3 max-sm:pb-3.5 max-sm:[@media(max-height:560px)]:py-1.5 ${isRegister ? "sm:max-[959px]:bg-brand-tint max-sm:bg-transparent" : "sm:max-[959px]:bg-brand-tint-strong max-sm:bg-gx-navy"}`}
        >
          <Mark home={home} onDarkMobile={!isRegister} />
          {isRegister ? (
            <span
              data-mobile-canopy-cue
              aria-hidden
              className="inline-flex max-w-[44%] min-w-0 shrink items-center gap-1.5 rounded-full border border-primary/15 bg-white/90 px-2.5 py-1 text-xs font-semibold text-gx-navy sm:hidden [@media(max-height:560px)]:hidden"
            >
              <span className={`size-2 shrink-0 rounded-full ${build?.name?.trim() ? "bg-safe" : "bg-primary"}`} />
              <span className="truncate">{build?.name?.trim() || "Daftar Gerai"}</span>
            </span>
          ) : (
            <span
              data-mobile-canopy-cue
              aria-hidden
              className="inline-flex min-w-0 shrink items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-xs font-medium text-blue-100 sm:hidden [@media(max-height:560px)]:hidden"
            >
              <span
                className={`size-2 shrink-0 rounded-full transition-colors duration-300 motion-reduce:transition-none ${
                  refused ? "bg-rose-400" : open >= 2 ? "bg-emerald-400" : open === 1 ? "bg-sky-300" : "bg-blue-200/70"
                }`}
              />
              <span className="truncate">Selamat {part}</span>
            </span>
          )}
        </div>
        <AwningEdge painted={isRegister ? (build?.step ?? 1) / 3 : 1} />
        {isRegister ? <DaftarStrip {...(build ?? { step: 1 })} /> : <DoorStrip open={open} refused={refused} />}
        <div
          data-auth-col
          className={`mx-auto w-full shrink-0 px-4 ${isRegister ? "max-w-[496px] min-[960px]:px-6" : "max-w-[400px] sm:px-0"} ${mobileSheetCls} ${colPosCls}`}
        >
          {card}
        </div>
        <div
          data-auth-foot
          className={`mt-auto shrink-0 border-t border-slate-200/70 bg-gx-tile px-4 py-2 sm:px-8 min-[960px]:py-2.5 [@media(max-height:760px)]:min-[960px]:py-2 max-sm:mt-0 max-sm:border-t max-sm:border-slate-100 max-sm:bg-white max-sm:px-5 max-sm:pt-2.5 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] ${footPadCls}`}
        >
          <div className="mx-auto flex w-full flex-col gap-0.5 sm:gap-1">
            {hasFootTop ? (
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-4">
                {corner ? <div className={`${footLinkCls} ${footNote ? "" : "sm:flex-1"}`}>{corner}</div> : null}
                {footNote ? (
                  <p data-auth-note className="text-xs leading-snug text-slate-600 max-sm:inline-flex max-sm:items-center max-sm:gap-1.5">
                    <ShieldCheckIcon aria-hidden className="hidden size-3.5 shrink-0 text-primary max-sm:block" />
                    <span>{footNote}</span>
                  </p>
                ) : null}
              </div>
            ) : null}
            <LegalLine home={home} year={year} align={corner || footNote ? "left" : "center"} />
          </div>
        </div>
      </main>
      <aside data-auth-panel aria-label={isRegister ? "Gerai Anda" : "Loket"} className="hidden min-h-0 overflow-hidden min-[960px]:block">
        {isRegister ? <DaftarArt {...(build ?? { step: 1 })} /> : <MasukArt open={open} refused={refused} />}
      </aside>
    </div>
  )
}

/** `Kembali` beside the action of a register step: one row, the way back always next to the way on. */
export function WizardActions({ onBack, disabled, children }: { onBack: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <div data-wizard-actions className="flex gap-2 [&>[type=submit]]:min-w-0 [&>[type=submit]]:flex-1">
      <Button type="button" variant="outline" size="lg" className="md:h-10" onClick={onBack} disabled={disabled}>
        Kembali
      </Button>
      {children}
    </div>
  )
}

/**
 * The register stepper (DEC-282, supersedes the DEC-250 thin segments): numbered discs with the step names on screen
 * (benchmark: Shopee Seller names its steps), a done step shows a check. Each item's text stays
 * `n · Name` for assistive technology; `Langkah n / N` is read once.
 */
// TASK-739: the account (email + OTP) comes last; an applicant who is already signed in skips it (two steps).
export function WizardBar({ current, steps = ["Gerai", "Titik Jemput", "Akun"] }: { current: 1 | 2 | 3; steps?: string[] }) {
  return (
    <div data-wizard>
      <span className="sr-only">Langkah {current} / {steps.length}</span>
      <ol aria-label="Tahap pendaftaran" className="grid max-sm:gap-1.5 max-sm:px-1" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => {
          const n = i + 1
          const done = n < current
          const on = n === current
          return (
            <li
              key={s}
              aria-current={on ? "step" : undefined}
              data-on={n <= current}
              // Phones: sleek segmented top bar + compact inline disc/label. From 640 px: classic disc on top with line.
              className={`relative flex min-w-0 flex-col items-center gap-1 text-center text-xs leading-tight font-semibold max-sm:gap-1.5 sm:after:absolute sm:after:top-3 sm:after:left-[calc(50%+18px)] sm:after:right-[calc(-50%+18px)] sm:after:h-0.5 sm:after:rounded-full sm:last:after:hidden ${done ? "text-slate-700 sm:after:bg-primary" : on ? "text-primary sm:after:bg-slate-200" : "text-slate-500 sm:after:bg-slate-200"}`}
            >
              <span
                aria-hidden
                className={`h-1 w-full rounded-full transition-colors duration-200 motion-reduce:transition-none sm:hidden ${done || on ? "bg-primary" : "bg-slate-200"}`}
              />
              <span className="flex max-w-full items-center justify-center gap-1 sm:flex-col sm:gap-1">
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums transition-colors duration-200 motion-reduce:transition-none max-sm:size-4 max-sm:ring-0 max-[359px]:sr-only ${done ? "bg-primary text-white" : on ? "bg-primary text-white ring-4 ring-primary/15" : "bg-slate-100 text-slate-500"}`}
                >
                  {done ? (
                    <>
                      <CheckIcon aria-hidden strokeWidth={3} className="size-3.5 max-sm:size-2.5" />
                      <span className="sr-only">{n}</span>
                    </>
                  ) : (
                    n
                  )}
                </span>
                <span className="sr-only"> · </span>
                <span className="max-w-full max-sm:truncate">{s}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** DEC-282: the way from Daftar to Masuk sits under the form (no tab switcher above the card). App routes only. */
export function SignInLink() {
  return (
    <span data-auth-help>
      Sudah punya akun? <Link to="/masuk">Masuk</Link>
    </span>
  )
}

const ALERT = {
  danger: { Icon: CircleAlertIcon, ink: "text-danger", tint: "bg-danger-bg" },
  warn: { Icon: TriangleAlertIcon, ink: "text-warn", tint: "bg-warn-bg" },
  safe: { Icon: CircleCheckIcon, ink: "text-safe", tint: "bg-safe-bg" },
  info: { Icon: InfoIcon, ink: "text-primary", tint: "bg-brand-tint" },
} as const

/**
 * The one way a page says what an action answered: an icon and words in the tone's colour, so neither rests on colour
 * alone. `filled` puts dark words on the tint, for a notice that stands on its own instead of beside its button.
 */
export function FormAlert({ tone = "danger", filled = false, role = tone === "danger" || tone === "warn" ? "alert" : "status", className, children, ref }: { tone?: keyof typeof ALERT; filled?: boolean; role?: "alert" | "status"; className?: string; children: ReactNode; ref?: Ref<HTMLParagraphElement> }) {
  const { Icon, ink, tint } = ALERT[tone]
  return (
    <p ref={ref} role={role} className={cn("gx-appear flex items-start gap-2 text-base font-medium md:text-sm", filled ? cn("rounded-lg px-3 py-2.5 text-slate-900", tint) : ink, className)}>
      <Icon aria-hidden className={cn("mt-1 size-4 shrink-0 md:mt-0.5", ink)} />
      <span className="min-w-0 flex-1 break-words">{children}</span>
    </p>
  )
}
