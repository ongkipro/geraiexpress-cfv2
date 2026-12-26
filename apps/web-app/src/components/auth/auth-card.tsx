import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { CheckIcon, ShieldCheckIcon } from "lucide-react"
import { Button } from "../ui/button"
import { AwningEdge, DaftarArt, DoorStrip, MasukArt, type DaftarScene, type MasukScene } from "./auth-art"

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

function Mark({ home }: { home: string | null }) {
  const body = (
    <>
      <img src="/logo.svg" alt="" width={46} height={27} className="h-6 w-auto min-[960px]:h-7" />
      <span className="flex flex-col leading-none">
        <span className={"text-[15px] font-bold tracking-[-0.01em] text-gx-navy min-[960px]:text-[17px]"}>GeraiExpress</span>
        <span className="mt-0.5 text-xs font-medium text-slate-500">by Mengantar</span>
      </span>
    </>
  )
  const cls = "inline-flex min-h-11 items-center gap-2 rounded-xs focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
  // The mark is the way to the brand site (no separate `Beranda` link beside it).
  return home ? (
    <a href={home} data-auth-mark className={cls} aria-label="GeraiExpress, ke halaman utama">{body}</a>
  ) : (
    <div data-auth-mark className={cls} aria-label="GeraiExpress" role="img">{body}</div>
  )
}

function LegalLine({ home, year }: { home: string | null; year: number }) {
  if (!home) return null
  return (
    <p className="text-center text-xs text-slate-500">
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
 * Below 960px the page stands under an awning. The column stands in the middle of the height that is left (DEC-333): its
 * top offset is half of the viewport height minus the fixed parts and one nominal form height, so it follows the device
 * and never the content. The mark and the title therefore keep their place between pages, steps and error states, and a
 * short screen falls back to the smallest offset. Daftar takes the height of its first step as nominal and never more
 * than its tallest step (Titik jemput) leaves; Masuk never more than the form with a visible human check leaves. So
 * nothing scrolls where it fitted before.
 */
export function AuthCard({
  title,
  description,
  children,
  corner,
  progress,
  flow,
  variant = "app",
  open = 0,
  refused,
  build,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
  /** A quiet line under the form (`Kembali ke Masuk`, `Keluar`, …). */
  corner?: ReactNode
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
}) {
  const home = variant === "owner" ? null : brandHome()
  const isOwner = variant === "owner"
  const isRegister = flow === "daftar" && !isOwner
  const year = new Date().getFullYear()
  const cornerCls =
    "-mt-0.5 border-t border-slate-200 pt-3 text-sm text-slate-600 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:font-semibold [&_a]:text-primary [&_a]:transition-colors [&_a]:hover:text-brand-deep [&_a]:hover:underline [&_a]:active:opacity-80 md:[&_a]:min-h-9 [&_button]:min-h-11"
  const formRulesCls =
    "[&_[data-slot=input]:not([data-otp])]:h-11 md:[&_[data-slot=input]:not([data-otp])]:h-10 [&_[data-slot=button][type=submit]]:bg-primary [&_[data-slot=button][type=submit]]:md:h-10 [&_[data-slot=button][type=submit]:hover]:bg-brand-deep [&_[data-slot=button][type=submit]:active]:bg-brand-deep"

  const card = (
    <section
      data-auth-card
      className={`flex flex-col ${isRegister ? "gap-3 sm:gap-3.5" : "gap-4"} ${isOwner ? "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.04)] sm:p-6" : ""} ${formRulesCls}`}
    >
      {progress}
      <div className="flex flex-col gap-1">
        <h1 className="text-xl leading-tight font-bold tracking-[-0.02em] text-slate-950 sm:text-2xl">{title}</h1>
        {description ? <p className="text-sm leading-snug text-slate-600">{description}</p> : null}
      </div>
      {children}
      {corner ? <div className={cornerCls}>{corner}</div> : null}
    </section>
  )

  if (isOwner) {
    return (
      <div data-auth-stage data-auth-mode="masuk" className="grid h-dvh w-full overflow-hidden bg-gx-tile text-slate-900">
        <main data-auth-main className="flex min-h-0 flex-col overflow-y-auto px-4 pt-[clamp(12px,6dvh,72px)] pb-3 sm:px-6">
          <div data-auth-col className="mx-auto flex w-full max-w-[432px] flex-col gap-3">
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

  return (
    <div
      data-auth-stage
      data-auth-mode={isRegister ? "daftar" : "masuk"}
      className={`grid h-dvh w-full overflow-hidden bg-white text-slate-900 ${isRegister ? "min-[960px]:grid-cols-[minmax(460px,5fr)_minmax(0,6fr)]" : "min-[960px]:grid-cols-[minmax(0,6fr)_minmax(440px,5fr)]"}`}
    >
      <main data-auth-main className={`flex min-h-0 flex-col overflow-y-auto ${isRegister ? "" : "min-[960px]:order-2"}`}>
        <div data-auth-bar className={`flex shrink-0 items-center px-4 pt-1 sm:px-8 min-[960px]:pt-4 ${isRegister ? "max-[959px]:bg-brand-tint" : "max-[959px]:bg-brand-tint-strong"}`}>
          <Mark home={home} />
        </div>
        <AwningEdge painted={isRegister ? (build?.step ?? 1) / 3 : 1} />
        {isRegister ? null : <DoorStrip open={open} refused={refused} />}
        <div
          data-auth-col
          className={`mx-auto w-full shrink-0 px-4 ${isRegister ? "max-w-[468px] pb-1 min-[960px]:px-6 max-sm:pt-[max(10px,min(calc((100dvh-704px)/2),calc(100dvh-827px)))] sm:max-[959px]:pt-[max(0px,min(calc((100dvh-664px)/2),calc(100dvh-759px)))] min-[960px]:pt-[max(0px,min(calc((100dvh-700px)/2),calc(100dvh-795px)))]" : "max-w-[400px] pb-3 sm:px-0 max-[959px]:pt-[max(20px,min(calc((100dvh-730px)/2),calc(100dvh-824px)))] min-[960px]:pt-[max(12px,min(calc((100dvh-588px)/2),calc(100dvh-688px)))]"}`}
        >
          {card}
        </div>
        <div className={`mt-auto shrink-0 px-4 pb-3 ${isRegister ? "hidden min-[960px]:[@media(min-height:840px)]:block" : ""}`}>
          <LegalLine home={home} year={year} />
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
    <div data-wizard className="pb-1">
      <span className="sr-only">Langkah {current} / {steps.length}</span>
      <ol aria-label="Tahap pendaftaran" className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => {
          const n = i + 1
          const done = n < current
          const on = n === current
          return (
            <li
              key={s}
              aria-current={on ? "step" : undefined}
              data-on={n <= current}
              // A classic stepper: disc on top, name under it, a line from this disc to the next (never squeezed by the name).
              className={`relative flex min-w-0 flex-col items-center gap-1 text-center text-xs leading-tight font-semibold after:absolute after:top-3 after:left-[calc(50%+18px)] after:right-[calc(-50%+18px)] after:h-0.5 after:rounded-full last:after:hidden ${done ? "text-slate-700 after:bg-primary" : on ? "text-primary after:bg-slate-200" : "text-slate-500 after:bg-slate-200"}`}
            >
              <span
                className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums transition-colors duration-200 motion-reduce:transition-none ${done ? "bg-primary text-white" : on ? "bg-primary text-white ring-4 ring-primary/15" : "bg-slate-100 text-slate-500"}`}
              >
                {done ? (
                  <>
                    <CheckIcon aria-hidden strokeWidth={3} className="size-3.5" />
                    <span className="sr-only">{n}</span>
                  </>
                ) : (
                  n
                )}
              </span>
              <span className="sr-only"> · </span>
              <span className="max-w-full">{s}</span>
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

// Inline status text with a coloured left rule (no nested box inside the card).
export function FormAlert({ tone = "danger", children }: { tone?: "danger" | "safe" | "warn" | "info"; children: ReactNode }) {
  const cls =
    tone === "safe"
      ? "border-safe text-safe"
      : tone === "warn"
        ? "border-warn text-warn"
        : tone === "info"
          ? "border-primary text-primary"
          : "border-danger text-danger"
  return (
    <p role={tone === "danger" || tone === "warn" ? "alert" : "status"} className={`border-l-4 py-1 pl-3 text-base font-medium md:text-sm ${cls}`}>
      {children}
    </p>
  )
}
