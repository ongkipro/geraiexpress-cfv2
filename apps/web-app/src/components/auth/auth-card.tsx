import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { ArrowLeftIcon, CheckIcon, ShieldCheckIcon } from "lucide-react"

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

const PREP_ITEMS = [
  "Nomor WhatsApp aktif gerai",
  "Alamat & kecamatan titik jemput kurir",
  "Email aktif untuk akun Mengantar & kode verifikasi",
] as const

const BENEFIT_ITEMS = [
  "Rp 0 biaya pendaftaran & pemakaian aplikasi kasir",
  "Situs gerai gratis & 9 ekspedisi jaringan Mengantar",
  "Saldo & dana COD tetap dipegang di akun Mengantar Anda",
] as const

const LEGAL_LINK_CLS = "transition-colors hover:text-primary hover:underline active:text-brand-deep"

function Mark({ home, size }: { home: string | null; size: "bar" | "panel" }) {
  const body = (
    <>
      <img src="/logo.svg" alt="" width={46} height={27} className={size === "panel" ? "h-7 w-auto" : "h-6 w-auto"} />
      <span className="flex flex-col leading-none">
        <span className={`font-bold tracking-[-0.01em] text-gx-navy ${size === "panel" ? "text-[17px]" : "text-[15px]"}`}>GeraiExpress</span>
        <span className="mt-0.5 text-xs font-medium text-slate-500">by Mengantar</span>
      </span>
    </>
  )
  const cls = "inline-flex min-h-11 items-center gap-2 rounded-xs focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
  // The brand mark stands alone: the way back is the separate `← Beranda` link, never an arrow on the logo.
  return home ? (
    <a href={home} data-auth-mark className={cls} aria-label="GeraiExpress">{body}</a>
  ) : (
    <div data-auth-mark className={cls} aria-label="GeraiExpress" role="img">{body}</div>
  )
}

function HomeLink({ home }: { home: string }) {
  return (
    <a href={home} data-auth-home className="inline-flex min-h-11 items-center gap-1.5 rounded-xs text-sm font-semibold text-slate-600 transition-colors hover:text-primary active:text-brand-deep focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      <ArrowLeftIcon aria-hidden className="size-4" />
      Beranda
    </a>
  )
}

function LegalLine({ home, year, centered = false }: { home: string | null; year: number; centered?: boolean }) {
  if (!home && centered) return null
  return (
    <p className={`text-xs text-slate-500 ${centered ? "text-center" : ""}`}>
      {home ? (
        <>
          © {year} GeraiExpress · <a href={`${home}/ketentuan`} className={LEGAL_LINK_CLS}>Ketentuan Layanan</a> ·{" "}
          <a href={`${home}/privasi`} className={LEGAL_LINK_CLS}>Kebijakan Privasi</a>
        </>
      ) : (
        "Konsol internal GeraiExpress"
      )}
    </p>
  )
}

/**
 * Auth shell with two distinct identities (DEC-282, Round 3b — no tab switcher; Masuk and Daftar are two linked pages):
 * - **Masuk** (default, also serves `/masuk/kode`, `/lupa-sandi`, `/atur-sandi`, `/undangan`, `/daftar/status`, and
 *   `owner` routes): quiet centered single-column utility card on a neutral canvas. No side panel, no illustration,
 *   no sales pitch, no animation delay.
 * - **Daftar** (`flow="daftar"` and `variant="app"`): guided 2-column onboarding stage. Left rail (`min-[960px]`)
 *   holds the brand, estimated time, live `namagerai.geraimitra.com` pill, 3D illustration, preparation checklist, and
 *   truthful benefits; right column is an open white form stage. Below 960px a brand-tinted top band separates it
 *   visually from Masuk.
 */
export function AuthCard({
  title,
  description,
  children,
  corner,
  progress,
  flow,
  variant = "app",
  slug,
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
  /** `owner` = the internal console: static mark, no `← Beranda`, Super Admin pill, console reassurance. */
  variant?: "app" | "owner"
  /** Mirrors the store address live onto the onboarding rail badge (register routes). */
  slug?: string
}) {
  const home = variant === "owner" ? null : brandHome()
  const isRegister = flow === "daftar" && variant === "app"
  const year = new Date().getFullYear()
  const cornerCls =
    "-mt-0.5 border-t border-slate-200 pt-3 text-sm text-slate-600 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_a]:font-semibold [&_a]:text-primary [&_a]:transition-colors [&_a]:hover:text-brand-deep [&_a]:hover:underline [&_a]:active:opacity-80 md:[&_a]:min-h-9 [&_button]:min-h-11"
  const formRulesCls =
    "[&_[data-slot=input]:not([data-otp])]:h-11 md:[&_[data-slot=input]:not([data-otp])]:h-9 [&_[data-slot=button][type=submit]]:bg-primary [&_[data-slot=button][type=submit]]:md:h-9 [&_[data-slot=button][type=submit]:hover]:bg-brand-deep [&_[data-slot=button][type=submit]:active]:bg-brand-deep"

  if (!isRegister) {
    return (
      <div data-auth-stage data-auth-mode="masuk" className="grid h-dvh w-full overflow-hidden bg-gx-tile text-slate-900">
        <main data-auth-main className="flex min-h-0 flex-col overflow-y-auto px-4 py-3 sm:px-6 min-[960px]:py-5">
          <div data-auth-col className="mx-auto my-auto flex w-full max-w-[432px] flex-col gap-3">
            <div data-auth-bar className="flex shrink-0 items-center justify-between gap-4 px-1">
              <Mark home={home} size="bar" />
              {home ? (
                <HomeLink home={home} />
              ) : (
                <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">
                  Super Admin
                </span>
              )}
            </div>
            <section
              data-auth-card
              className={`flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06),0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 ${formRulesCls}`}
            >
              {progress}
              <div className="flex flex-col gap-1">
                <h1 className="text-xl leading-tight font-bold tracking-[-0.02em] text-slate-950 sm:text-2xl">{title}</h1>
                {description ? <p className="text-sm leading-snug text-slate-600">{description}</p> : null}
              </div>
              {children}
              {corner ? <div className={cornerCls}>{corner}</div> : null}
            </section>
            <p data-auth-reassurance className="flex items-center justify-center gap-1.5 px-2 text-center text-xs text-slate-600">
              <ShieldCheckIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
              <span>
                {variant === "owner"
                  ? "Konsol internal GeraiExpress · Verifikasi dua langkah TOTP."
                  : "Akses loket & pembukuan sesuai peran Pemilik atau Kasir."}
              </span>
            </p>
            <LegalLine home={home} year={year} centered />
          </div>
        </main>
      </div>
    )
  }

  return (
    <div
      data-auth-stage
      data-auth-mode="daftar"
      className="grid h-dvh w-full overflow-hidden bg-white text-slate-900 min-[960px]:grid-cols-[minmax(360px,430px)_minmax(0,1fr)]"
    >
      <aside
        data-auth-panel
        aria-label="Panduan pendaftaran mitra"
        className="hidden min-h-0 grid-rows-[auto_1fr_auto] gap-4 overflow-hidden border-r border-slate-200/80 bg-brand-tint/45 px-7 py-5 min-[960px]:grid xl:px-9 xl:py-6"
      >
        <div className="flex items-center justify-between gap-4">
          <Mark home={home} size="panel" />
          {home ? <HomeLink home={home} /> : null}
        </div>
        <div className="flex min-h-0 flex-col justify-center gap-3.5 xl:gap-4">
          <p className="inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/20 bg-white px-2.5 py-0.5 text-xs font-semibold text-primary">
            Pendaftaran Mitra Gerai · 3 tahap
          </p>
          <h2 className="text-xl leading-snug font-bold tracking-[-0.02em] text-slate-950 xl:text-2xl">
            Buka loket multi&#8209;ekspedisi di toko Anda
          </h2>
          <p
            data-auth-slug
            className="inline-flex w-fit max-w-full items-center gap-2 rounded-full border border-primary/20 bg-white px-3 py-1 font-mono text-xs font-semibold text-slate-900 shadow-[0_1px_2px_rgb(15_23_42/0.06)]"
          >
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{slug || "namagerai"}.geraimitra.com</span>
          </p>
          <img
            data-auth-visual
            src="/loket-mitra-3d.webp"
            width={1040}
            height={880}
            alt="Ilustrasi 3D Raka, mitra loket GeraiExpress, di meja loket dengan printer label thermal dan timbangan digital"
            className="max-h-[17dvh] w-auto self-start object-contain xl:max-h-[20dvh]"
          />
          <div className="rounded-xl border border-slate-200/80 bg-white/85 p-3">
            <p className="text-xs font-semibold text-slate-900">Siapkan sebelum mulai</p>
            <ol className="mt-1.5 flex flex-col gap-1 text-xs leading-snug text-slate-600">
              {PREP_ITEMS.map((item, i) => (
                <li key={item} className="flex items-start gap-2">
                  <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-full bg-brand-tint text-[12px] leading-none font-semibold text-primary tabular-nums">
                    {i + 1}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold text-slate-900">Yang Anda dapatkan</p>
            <ul className="flex flex-col gap-1.5">
              {BENEFIT_ITEMS.map((item) => (
                <li key={item} className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-2 text-xs leading-snug font-medium text-slate-800">
                  <CheckIcon aria-hidden strokeWidth={2.75} className="mt-0.5 size-3.5 text-primary" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <LegalLine home={home} year={year} />
      </aside>
      <main data-auth-main className="flex min-h-0 flex-col overflow-y-auto bg-white">
        <div className="shrink-0 border-b border-primary/15 bg-brand-tint/60 px-4 pt-1 pb-2 min-[960px]:hidden">
          <div data-auth-bar className="flex items-center justify-between gap-4">
            <Mark home={home} size="bar" />
            {home ? <HomeLink home={home} /> : null}
          </div>
          <p className="text-xs font-semibold text-primary">Pendaftaran Mitra Gerai · 3 tahap</p>
        </div>
        <div
          data-auth-col
          className="mx-auto my-auto flex w-full max-w-[468px] flex-col gap-3 px-4 py-2.5 min-[960px]:px-8 min-[960px]:py-5 [@media(min-width:960px)_and_(max-height:820px)]:py-3"
        >
          <section data-auth-card className={`flex flex-col gap-3 sm:gap-3.5 ${formRulesCls}`}>
            {progress}
            <div className="flex flex-col gap-0.5">
              <h1 className="text-xl leading-tight font-bold tracking-[-0.02em] text-slate-950 sm:text-2xl">{title}</h1>
              {description ? <p className="text-sm leading-snug text-slate-600">{description}</p> : null}
            </div>
            {children}
            {corner ? <div className={cornerCls}>{corner}</div> : null}
          </section>
        </div>
      </main>
    </div>
  )
}

/**
 * The register stepper (DEC-282, supersedes the DEC-250 thin segments): numbered discs with the step names on screen
 * (benchmark: Shopee Seller names its steps), a done step shows a check, `Kembali` sits under it. Each item's text stays
 * `n · Name` for assistive technology; `Langkah n / N` is read once.
 */
// TASK-739: the account (email + OTP) comes last; an applicant who is already signed in skips it (two steps).
export function WizardBar({ current, onBack, steps = ["Gerai", "Titik Jemput", "Akun"] }: { current: 1 | 2 | 3; onBack?: () => void; steps?: string[] }) {
  return (
    <div data-wizard className="-mb-0.5 flex flex-col gap-1.5">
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
      {onBack ? (
        <button type="button" onClick={onBack} className="-my-1.5 inline-flex min-h-11 w-fit items-center gap-1 rounded-xs text-sm font-semibold text-slate-600 transition-colors hover:text-primary active:text-brand-deep focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9">
          <ArrowLeftIcon aria-hidden className="size-4" />
          Kembali
        </button>
      ) : null}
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
