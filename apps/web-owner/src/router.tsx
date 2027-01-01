import { useEffect } from "react"
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, Outlet, redirect, type ErrorComponentProps } from "@tanstack/react-router"
import { isReqFilter, type ReqFilter } from "./lib/discount"
import { isDirStatus, type DirStatus } from "./lib/directory"
import { auditFilters, type AuditFilters } from "./lib/period"
import { isChunkLoadError, recoverFromChunkError } from "@shared/lib/chunk-recovery"
import { api, ApiError } from "./lib/api"
import { NOT_SAVED, takeDraft } from "./lib/step-up"
import { toast } from "@shared/components/ui/sonner"
import { ErrorState } from "@shared/components/admin/page"
import { OwnerMasukPage } from "./routes/masuk/page"
import { ConsoleShell } from "./shell/console-shell"
import type { FailureKind } from "./lib/action-labels"

// Route-level code splitting (TASK-747): each console page is its own chunk, so the sign-in screen does not download
// Recharts or the tariff editor. The router preloads a chunk on link intent; a stale chunk after a deploy reaches
// `PageError`, which reloads into the new bundle.
const GeraiPage = lazyRouteComponent(() => import("./routes/gerai/index"), "GeraiPage")
const PengajuanPage = lazyRouteComponent(() => import("./routes/gerai/pengajuan"), "PengajuanPage")
const GeraiDetailPage = lazyRouteComponent(() => import("./routes/gerai/detail"), "GeraiDetailPage")
const RingkasanPage = lazyRouteComponent(() => import("./routes/index/page"), "RingkasanPage")
const PengawasanPage = lazyRouteComponent(() => import("./routes/pengawasan/page"), "PengawasanPage")
const SistemPage = lazyRouteComponent(() => import("./routes/sistem/page"), "SistemPage")
const TarifPage = lazyRouteComponent(() => import("./routes/tarif/index"), "TarifPage")
const DashboardGeraiPage = lazyRouteComponent(() => import("./routes/gerai/dashboard"), "DashboardGeraiPage")
const TarifGeraiPage = lazyRouteComponent(() => import("./routes/tarif/gerai"), "TarifGeraiPage")
const OwnerAkunPage = lazyRouteComponent(() => import("./routes/akun/page"), "OwnerAkunPage")
const TotpPage = lazyRouteComponent(() => import("./routes/totp/page"), "TotpPage")

export interface OwnerMe {
  user: { id: string; name: string; email: string }
  aal: "aal2"
  totpRecentUntil: number
  sessionExpiresAt: number
}

const rootRoute = createRootRoute({ component: Outlet, notFoundComponent: NotFound })

function NotFound() {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-3 text-center">
        <h1 className="text-[28px] leading-tight font-semibold">Halaman tidak ditemukan</h1>
        <p className="text-base md:text-sm text-muted-foreground">Alamat yang Anda buka tidak tersedia.</p>
        <Link to="/" className="mt-1 inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground hover:bg-primary/90 md:h-9 md:text-sm">
          Kembali ke Ringkasan
        </Link>
      </div>
    </main>
  )
}

async function loadMe({ location }: { location: { href: string } }) {
  try {
    const me = await api<OwnerMe>("/auth/me")
    const summary = await api<{ pending: number }>("/gerai/summary").catch(() => ({ pending: 0 }))
    return { me, pending: summary.pending }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      const state = location.href === "/" ? {} : { kembali: location.href }
      if (err.body.code === "TOTP_REQUIRED") throw redirect({ to: "/totp", search: { mode: "required" }, state })
      if (err.body.code === "TOTP_ENROL_REQUIRED") throw redirect({ to: "/totp", search: { mode: "enrol" }, state })
      throw redirect({ to: "/masuk", state })
    }
    throw err
  }
}

// Authenticated console layout (aal2 enforced by the API; the loader redirects when it is missing).
const consoleRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "console",
  staleTime: 60_000,
  gcTime: 5 * 60_000,
  loader: loadMe,
  errorComponent: ConsoleError,
  component: function Console() {
    const { me, pending } = consoleRoute.useLoaderData()
    // Back from a TOTP step-up that interrupted a form whose values are not kept.
    useEffect(() => {
      if (takeDraft(NOT_SAVED)) toast.warning("Perubahan tadi belum tersimpan. Silakan isi dan kirim lagi.", { duration: 10_000 })
    }, [])
    return <ConsoleShell environment={import.meta.env.MODE === "production" && location.hostname === "owner.geraiexpress.com" ? "Produksi" : "Sandbox"} userName={me.user.name} userEmail={me.user.email} pending={pending} />
  },
})

function ConsoleError({ error }: ErrorComponentProps) {
  const stale = isChunkLoadError(error)
  useEffect(() => {
    if (stale) recoverFromChunkError()
  }, [stale])
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-[440px] flex-col gap-3">
        <ErrorState
          message={
            stale
              ? "Aplikasi baru saja diperbarui. Muat ulang halaman untuk membuka versi terbaru."
              : "Konsol Super Admin tidak dapat dimuat. Periksa koneksi lalu coba lagi."
          }
          onRetry={() => window.location.reload()}
        />
      </div>
    </main>
  )
}

function PageError({ error, reset }: ErrorComponentProps) {
  const stale = isChunkLoadError(error)
  useEffect(() => {
    if (stale) recoverFromChunkError()
  }, [stale])
  return (
    <div className="mx-auto max-w-lg py-6">
      <ErrorState
        message={
          stale
            ? "Aplikasi baru saja diperbarui. Muat ulang halaman untuk membuka versi terbaru."
            : "Halaman ini gagal dimuat. Periksa koneksi lalu coba lagi."
        }
        onRetry={() => (stale ? window.location.reload() : reset())}
      />
    </div>
  )
}

/** Search words in the address; the router reads typed digits as a number. */
const searchWords = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() || undefined : undefined)
const pageNumber = (v: unknown) => (Number.isSafeInteger(Number(v)) && Number(v) > 1 ? Number(v) : undefined)

const indexRoute = createRoute({ getParentRoute: () => consoleRoute, path: "/", component: RingkasanPage })
const geraiRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: "/gerai",
  validateSearch: (s: Record<string, unknown>): { tab: "pengajuan" | "direktori" | "domain"; status?: DirStatus; sort?: "volume"; q?: string; keputusan?: "ditolak" | "semua"; halaman?: number } => ({
    tab: s.tab === "pengajuan" || s.tab === "domain" ? s.tab : "direktori",
    status: isDirStatus(s.status) ? s.status : undefined,
    sort: s.sort === "volume" ? "volume" : undefined,
    q: searchWords(s.q),
    // `Perlu Ditinjau`: without it, only what waits for a decision.
    keputusan: s.keputusan === "ditolak" || s.keputusan === "semua" ? s.keputusan : undefined,
    // The page of `Direktori Gerai` and `Perlu Ditinjau`: in the address, so `Kembali` returns to it.
    halaman: pageNumber(s.halaman),
  }),
  component: GeraiPage,
})
const pengajuanRoute = createRoute({ getParentRoute: () => consoleRoute, path: "/gerai/pengajuan/$id", component: PengajuanPage })
const geraiDetailRoute = createRoute({ getParentRoute: () => consoleRoute, path: "/gerai/$slug", component: GeraiDetailPage })
const geraiDashboardRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: "/gerai/$slug/dashboard",
  validateSearch: (s: Record<string, unknown>): { periode?: string; dari?: string; sampai?: string } => ({
    periode: typeof s.periode === "string" ? s.periode : undefined,
    dari: typeof s.dari === "string" ? s.dari : undefined,
    sampai: typeof s.sampai === "string" ? s.sampai : undefined,
  }),
  component: DashboardGeraiPage,
})
const tarifRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: "/tarif",
  // `saring` and `halaman` belong to `Diskon per Gerai`, `q` to its search and to that of `Permintaan`, so `Kembali` returns to the same list.
  // `sebab` and `tampil` belong to `Permintaan`: which discounts, grouped by gerai (default) or by service.
  validateSearch: (s: Record<string, unknown>): { tab?: "permintaan" | "kebijakan"; sebab?: ReqFilter; tampil?: "layanan"; q?: string; saring?: "perlu" | "margin" | "sesuai"; halaman?: number } => ({
    tab: s.tab === "permintaan" || s.tab === "kebijakan" ? s.tab : undefined,
    sebab: isReqFilter(s.sebab) ? s.sebab : undefined,
    tampil: s.tampil === "layanan" ? "layanan" : undefined,
    q: searchWords(s.q),
    saring: s.saring === "perlu" || s.saring === "margin" || s.saring === "sesuai" ? s.saring : undefined,
    halaman: pageNumber(s.halaman),
  }),
  component: TarifPage,
})
const tarifGeraiRoute = createRoute({ getParentRoute: () => consoleRoute, path: "/tarif/$tenantId", component: TarifGeraiPage })
const pengawasanRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: "/pengawasan",
  validateSearch: (s: Record<string, unknown>): { tab?: "tombol" | "risiko"; hari?: 1 | 30; jenis?: FailureKind } => ({
    tab: s.tab === "risiko" || s.tab === "tombol" ? s.tab : undefined,
    hari: s.hari === 1 || s.hari === 30 ? s.hari : undefined,
    jenis: s.jenis === "rusak" || s.jenis === "layanan" || s.jenis === "ditolak" ? s.jenis : undefined,
  }),
  component: PengawasanPage,
})
const sistemRoute = createRoute({
  getParentRoute: () => consoleRoute,
  path: "/sistem",
  validateSearch: (s: Record<string, unknown>): { tab?: "mengantar" | "audit" | "admin" | "profil" } & AuditFilters => ({
    tab: s.tab === "mengantar" || s.tab === "audit" || s.tab === "admin" || s.tab === "profil" ? s.tab : undefined,
    // Log Audit filters live in the URL: links open them and the TOTP step-up brings them back.
    ...(s.tab === "audit" ? auditFilters(s) : {}),
  }),
  component: SistemPage,
})
const akunRoute = createRoute({ getParentRoute: () => consoleRoute, path: "/akun", component: OwnerAkunPage })

const masukRoute = createRoute({ getParentRoute: () => rootRoute, path: "/masuk", component: OwnerMasukPage })
const totpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/totp",
  // Where it came from travels in `state.kembali`, never here: the Worker's logs keep URLs, and a page carries search words.
  validateSearch: (s: Record<string, unknown>): { mode: "required" | "enrol" } => ({ mode: s.mode === "enrol" ? "enrol" : "required" }),
  component: TotpPage,
})

export const routeTree = rootRoute.addChildren([
  consoleRoute.addChildren([indexRoute, geraiRoute, pengajuanRoute, geraiDetailRoute, geraiDashboardRoute, tarifRoute, tarifGeraiRoute, pengawasanRoute, sistemRoute, akunRoute]),
  masukRoute,
  totpRoute,
])
export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPreloadStaleTime: 30_000,
  // The page scrolls inside the shell from 768 px (DEC-368); a new page starts at its top there too.
  scrollToTopSelectors: ["[data-shell-scroll]"],
  defaultErrorComponent: PageError,
})

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The page that asked for the sign-in. Read it through `safeReturnPath` only. */
    kembali?: string
    /** `/totp` was asked for by an action on `kembali`, not by a sign-in: that page is then a link back. */
    stepUp?: boolean
  }
  interface Register {
    router: typeof router
  }
}
