import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { ArrowLeftIcon, CheckIcon, GlobeIcon, ShieldCheckIcon } from "lucide-react"
import { Button } from "../ui/button"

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

/** How the gerai's own site will look, filled in while the applicant types. A picture of the page: only the address is read out. */
function SitePreview({ slug, gerai }: { slug?: string; gerai?: string }) {
  return (
    <figure className="flex flex-col gap-2">
      <div data-auth-preview className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-[0_12px_32px_-16px_rgb(1_38_118/0.35)]">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-gx-tile px-3 py-2">
          <GlobeIcon aria-hidden className="size-3.5 shrink-0 text-slate-500" />
          <p data-auth-slug className="min-w-0 flex-1 truncate font-mono text-xs font-semibold text-slate-900">{slug || "namagerai"}.geraimitra.com</p>
        </div>
        <div aria-hidden className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="line-clamp-1 min-w-0 text-[15px] font-bold text-slate-950 [overflow-wrap:anywhere]">{gerai?.trim() || "Nama gerai Anda"}</span>
            <span className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-white">Kirim Paket</span>
          </div>
          <div className="flex gap-4 border-b border-slate-200 text-xs font-semibold text-slate-600">
            <span className="border-b-2 border-primary pb-1.5 text-primary">Cek Ongkir</span>
            <span>Kirim dari Rumah</span>
            <span>Lacak Paket</span>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2 text-xs text-slate-500">
            <span className="rounded-md border border-slate-300 px-2.5 py-2">Kecamatan tujuan</span>
            <span className="rounded-md border border-slate-300 px-2.5 py-2">Berat</span>
          </div>
        </div>
      </div>
      <figcaption className="text-xs text-slate-600">Pratinjau situs gerai Anda, terisi sambil Anda mengetik.</figcaption>
    </figure>
  )
}

/**
 * Auth shell with three identities (DEC-326; DEC-304: Masuk and Daftar never look alike, no tab switcher):
 * - **Masuk** (default on `app.`, also `/masuk/kode`, `/lupa-sandi`, `/atur-sandi`, `/undangan`, `/daftar/status`): an
 *   open form on white; from 960px a deep-blue brand panel with the counter illustration stands beside it.
 * - **Daftar** (`flow="daftar"`): from 960px a light rail with a live preview of the gerai's site and what to prepare.
 * - **Owner** (`variant="owner"`): one quiet card, no panel.
 * The column hangs from a fixed top offset, never centred: the mark and the title keep their place between pages, steps
 * and error states.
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
  gerai,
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
  /** Mirrored live in the site preview of the register rail. */
  slug?: string
  gerai?: string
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
              <Mark home={home} size="bar" />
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

  if (!isRegister) {
    return (
      <div
        data-auth-stage
        data-auth-mode="masuk"
        className="grid h-dvh w-full overflow-hidden bg-white text-slate-900 min-[960px]:grid-cols-[minmax(440px,5fr)_minmax(0,6fr)]"
      >
        <main data-auth-main className="flex min-h-0 flex-col overflow-y-auto">
          <div data-auth-bar className="flex shrink-0 items-center justify-between gap-4 px-4 pt-1.5 sm:px-8 min-[960px]:pt-5">
            <Mark home={home} size="bar" />
            {home ? <HomeLink home={home} /> : null}
          </div>
          <div data-auth-col className="mx-auto w-full max-w-[400px] shrink-0 px-4 pt-[clamp(12px,7dvh,84px)] pb-4 sm:px-0">
            {card}
          </div>
          <div className="mt-auto shrink-0 px-4 pb-3 min-[960px]:pb-5">
            <LegalLine home={home} year={year} centered />
          </div>
        </main>
        <aside
          data-auth-panel
          aria-label="Tentang GeraiExpress"
          className="hidden min-h-0 flex-col items-center justify-center gap-[4dvh] overflow-hidden bg-brand-deep px-10 py-8 min-[960px]:flex"
        >
          <p className="max-w-[22ch] text-center text-[clamp(1.625rem,2.4vw,2.25rem)] leading-[1.2] font-bold tracking-[-0.02em] text-balance text-white">
            Cek ongkir, cetak resi, dan catat kas di satu loket.
          </p>
          <img
            data-auth-visual
            src="/loket-mitra-3d.webp"
            width={1040}
            height={880}
            alt="Ilustrasi mitra loket GeraiExpress di meja loket dengan printer label dan timbangan digital"
            className="max-h-[58dvh] min-h-0 w-auto max-w-full object-contain"
          />
        </aside>
      </div>
    )
  }

  return (
    <div
      data-auth-stage
      data-auth-mode="daftar"
      className="grid h-dvh w-full overflow-hidden bg-white text-slate-900 min-[960px]:grid-cols-[minmax(360px,440px)_minmax(0,1fr)]"
    >
      <aside
        data-auth-panel
        aria-label="Panduan pendaftaran mitra"
        className="hidden min-h-0 grid-rows-[auto_1fr_auto] gap-4 overflow-hidden border-r border-slate-200/80 bg-brand-tint/60 px-7 py-5 min-[960px]:grid xl:px-9"
      >
        <div className="flex items-center justify-between gap-4">
          <Mark home={home} size="panel" />
          {home ? <HomeLink home={home} /> : null}
        </div>
        <div className="flex min-h-0 flex-col gap-[clamp(14px,3dvh,28px)] pt-[clamp(4px,3dvh,32px)]">
          <h2 className="text-xl leading-snug font-bold tracking-[-0.02em] text-balance text-slate-950 xl:text-2xl">
            Buka loket multi&#8209;ekspedisi di toko Anda
          </h2>
          <SitePreview slug={slug} gerai={gerai} />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-slate-900">Siapkan sebelum mulai</p>
            <ul className="flex list-disc flex-col gap-1 pl-4 text-[13px] leading-snug text-slate-700 marker:text-primary">
              {PREP_ITEMS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-slate-900">Yang Anda dapatkan</p>
            <ul className="flex flex-col gap-1">
              {BENEFIT_ITEMS.map((item) => (
                <li key={item} className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-2 text-[13px] leading-snug text-slate-700">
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
        <div data-auth-bar className="flex shrink-0 items-center justify-between gap-4 border-b border-primary/15 bg-brand-tint/60 px-4 py-0.5 sm:px-8 min-[960px]:hidden">
          <Mark home={home} size="bar" />
          {home ? <HomeLink home={home} /> : null}
        </div>
        <div data-auth-col className="mx-auto w-full max-w-[468px] shrink-0 px-4 pt-3 pb-3 sm:pt-[clamp(12px,4dvh,56px)] min-[960px]:px-8">
          {card}
        </div>
      </main>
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
