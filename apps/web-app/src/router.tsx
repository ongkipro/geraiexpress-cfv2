import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react"
import { createRootRoute, createRoute, createRouter, Link, Outlet, redirect, type ErrorComponentProps } from "@tanstack/react-router"
import { api, ApiError } from "./lib/api"
import { isChunkLoadError, recoverFromChunkError } from "./lib/chunk-recovery"
import { installFailureReports, reportCrash } from "./lib/report-failure"
import { forgetArrivingName, takeArrivingName } from "./lib/arriving-name"
import { takeLinkToken } from "./lib/link-token"
import { signedInGoesHome } from "./lib/signed-in-home"
import { AppShell } from "./shell/app-shell"
import { ErrorState, Forbidden } from "./shell/states"
import { useWorkspace, WorkspaceContext, type Workspace } from "./shell/workspace"
import { Skeleton } from "./components/ui/skeleton"
import { MasukPage } from "./routes/masuk/page"
import { PengaturanIndexPage, SettingsShell } from "./routes/pengaturan/index/shared"

// Route-level code splitting with intent preloading: hovering a menu item loads its JS chunk before click so route
// transitions never flash a fallback skeleton on fast connections. Failed imports clear their cached promise so
// transient network glitches recover cleanly, and stale chunks after a new deploy auto-reload once on render.
type LazyPageComponent = (() => ReactNode) & { preload: () => Promise<void> }
function makeLazyLoader<K extends string>(loader: () => Promise<Record<K, ComponentType>>, key: K) {
  let promise: Promise<{ default: ComponentType }> | null = null
  let loaded: ComponentType | null = null
  const load = (recoverOnStale: boolean): Promise<{ default: ComponentType }> => {
    if (!promise) {
      promise = loader()
        .then((m) => ({ default: (loaded = m[key]) }))
        .catch((err) => {
          promise = null
          if (recoverOnStale && isChunkLoadError(err) && recoverFromChunkError()) {
            return new Promise<never>(() => {})
          }
          throw err
        })
    }
    return promise
  }
  return {
    Comp: lazy<ComponentType>(() => load(true)),
    // Intent preload (hover/route loader) must never blow up the current screen on a stale chunk or transient blip;
    // actual navigation renders `Comp`, which retries or reloads cleanly into the new bundle.
    preload: () => load(false).then(() => undefined, () => undefined),
    loaded: () => loaded,
  }
}

function lazyPage<K extends string>(loader: () => Promise<Record<K, ComponentType>>, key: K): LazyPageComponent {
  const { Comp, preload, loaded } = makeLazyLoader(loader, key)
  const LazyRoute = function LazyRoute() {
    // A chunk the route loader already fetched renders at once: through `Suspense` its fallback would stay for 300 ms
    // (React's reveal throttle). Chosen once per mount, so a page never remounts when its chunk arrives.
    const [Ready] = useState(loaded)
    if (Ready) return <Ready />
    return (
      <Suspense fallback={<div className="flex flex-col gap-3" aria-busy="true" aria-label="Memuat halaman"><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>}>
        <Comp />
      </Suspense>
    )
  } as LazyPageComponent
  LazyRoute.preload = preload
  return LazyRoute
}

/** Lazy page rendered inside SettingsShell's scoped Suspense (keeps the left rail mounted while only the body loads). */
function lazySettingsPage<K extends string>(loader: () => Promise<Record<K, ComponentType>>, key: K): LazyPageComponent {
  const { Comp, preload } = makeLazyLoader(loader, key)
  const LazyRoute = function LazySettingsRoute() {
    return <Comp />
  } as LazyPageComponent
  LazyRoute.preload = preload
  return LazyRoute
}

// The three counter pages are lazy too: sign-in, sign-up and the customer display must not download the counter. The
// route loader fetches the chunk next to `GET /workspace`, so a signed-in operator does not wait for it separately.
const DashboardPage = lazyPage(() => import("./routes/index/page"), "DashboardPage")
const KasirPage = lazyPage(() => import("./routes/kasir/index"), "KasirPage")
const KirimanPage = lazyPage(() => import("./routes/kiriman/index/page"), "KirimanPage")
const AturSandiPage = lazyPage(() => import("./routes/atur-sandi/page"), "AturSandiPage")
const MasukKodePage = lazyPage(() => import("./routes/masuk/kode/page"), "MasukKodePage")
const LupaSandiPage = lazyPage(() => import("./routes/lupa-sandi/page"), "LupaSandiPage")
const UndanganPage = lazyPage(() => import("./routes/undangan/page"), "UndanganPage")
const DaftarPage = lazyPage(() => import("./routes/daftar/page"), "DaftarPage")
const DaftarStatusPage = lazyPage(() => import("./routes/daftar/status"), "DaftarStatusPage")
const PengaturanMengantarPage = lazySettingsPage(() => import("./routes/pengaturan/mengantar/page"), "PengaturanMengantarPage")
const PengaturanEkspedisiPage = lazySettingsPage(() => import("./routes/pengaturan/ekspedisi/page"), "PengaturanEkspedisiPage")
const NotifikasiPage = lazyPage(() => import("./routes/notifikasi/page"), "NotifikasiPage")
const PengirimPage = lazyPage(() => import("./routes/kontak/pengirim"), "PengirimPage")
const PenerimaPage = lazyPage(() => import("./routes/kontak/penerima"), "PenerimaPage")
const PengirimDetailPage = lazyPage(() => import("./routes/kontak/detail"), "PengirimDetailPage")
const PenerimaDetailPage = lazyPage(() => import("./routes/kontak/detail"), "PenerimaDetailPage")
const CekCepatPage = lazyPage(() => import("./routes/kasir/cek-cepat"), "CekCepatPage")
const ShiftPage = lazyPage(() => import("./routes/kasir/shift"), "ShiftPage")
const PaketMassalPage = lazyPage(() => import("./routes/kasir/multi/page"), "PaketMassalPage")
const CekResiPage = lazyPage(() => import("./routes/kasir/cek-resi/page"), "CekResiPage")
const RiwayatMassalPage = lazyPage(() => import("./routes/kiriman/massal/history"), "RiwayatMassalPage")
const BatchPage = lazyPage(() => import("./routes/kiriman/massal/batch"), "BatchPage")
const ManifestPage = lazyPage(() => import("./routes/kiriman/pickup/page"), "ManifestPage")
const KeuanganPage = lazyPage(() => import("./routes/keuangan/page"), "KeuanganPage")
const StatusPage = lazyPage(() => import("./routes/status/page"), "StatusPage")
const ProfilGeraiPage = lazySettingsPage(() => import("./routes/pengaturan/profil/page"), "ProfilGeraiPage")
const DataUsahaPage = lazySettingsPage(() => import("./routes/pengaturan/data-usaha/page"), "DataUsahaPage")
const PrinterPage = lazySettingsPage(() => import("./routes/pengaturan/printer/page"), "PrinterPage")
const PackingPage = lazySettingsPage(() => import("./routes/pengaturan/packing/page"), "PackingPage")
const AnggotaPage = lazySettingsPage(() => import("./routes/pengaturan/anggota/page"), "AnggotaPage")
const ApiMcpPage = lazySettingsPage(() => import("./routes/pengaturan/api-mcp/page"), "ApiMcpPage")
const MiniSitePage = lazySettingsPage(() => import("./routes/pengaturan/mini-site/page"), "MiniSitePage")
const AkunPage = lazyPage(() => import("./routes/akun/page"), "AkunPage")
const BantuanPage = lazyPage(() => import("./routes/bantuan/page"), "BantuanPage")
const KirimanDetailPage = lazyPage(() => import("./routes/kiriman/detail"), "KirimanDetailPage")
const LabelPrivasiPage = lazySettingsPage(() => import("./routes/pengaturan/label-privasi/page"), "LabelPrivasiPage")
const CetakMassalPage = lazyPage(() => import("./routes/kiriman/cetak-massal/page"), "CetakMassalPage")
const LayarPelangganPage = lazyPage(() => import("./routes/kasir/layar-pelanggan"), "LayarPelangganPage")
// TASK-745: one chunk for the list and the conversation (both routes render the same workstation).
const TiketPage = lazyPage(() => import("./routes/tiket/page"), "TiketPage")

// Route table for the app SPA. Feature tasks add their routes under src/routes/** and register them here.
export interface Me {
  user: { id: string; name: string; email: string }
  /** `active: false`: the gerai waits for review, or was rejected and is being corrected (no workspace yet). */
  membership: { tenantId: string; tenantName: string; tenantSlug: string; role: "gerai_admin" | "cashier"; active: boolean } | null
  /** The public read-only demo account. */
  demo?: boolean
}

const rootRoute = createRootRoute({ component: Outlet, notFoundComponent: NotFound })

function NotFound() {
  return (
    <main className="flex min-h-svh items-center justify-center p-4">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-3 text-center">
        <h1 className="text-[28px] leading-tight font-semibold">Halaman tidak ditemukan</h1>
        <p className="text-base md:text-sm text-muted-foreground">Alamat yang Anda buka tidak tersedia atau sudah dipindahkan.</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Link to="/" className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground md:h-9 md:text-sm">Kembali ke Beranda</Link>
          <Link to="/masuk" className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-base font-medium text-slate-900 md:h-9 md:text-sm">Halaman Masuk</Link>
        </div>
      </div>
    </main>
  )
}

// Authenticated workspace layout (TASK-301): loads the projected workspace once; 401 → /masuk, no gerai yet →
// /daftar/status. Feature pages render inside the shell.
let lastWorkspace: Workspace | null = null
const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "workspace",
  // Keep workspace projection fresh across menu transitions without refiring GET /workspace on every hover/click.
  staleTime: 60_000,
  gcTime: 5 * 60_000,
  loader: async ({ location }) => {
    try {
      const w = await api<Workspace>("/workspace")
      lastWorkspace = w
      return w
    } catch (err) {
      lastWorkspace = null
      if (err instanceof ApiError && err.status === 401) throw redirect({ to: "/masuk", state: location.href === "/" ? {} : { kembali: location.href } })
      if (err instanceof ApiError && err.status === 403 && err.body.code === "NO_MEMBERSHIP") throw redirect({ to: "/daftar/status" })
      throw err
    }
  },
  errorComponent: WorkspaceError,
  component: function Workspace() {
    const w = workspaceRoute.useLoaderData()
    return (
      <WorkspaceContext.Provider value={w}>
        <AppShell />
      </WorkspaceContext.Provider>
    )
  },
})

function WorkspaceError({ error }: ErrorComponentProps) {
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
              : "Ruang kerja tidak dapat dimuat. Periksa koneksi lalu coba lagi."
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
    else reportCrash(error)
  }, [stale, error])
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

/** Owner-only page guard (the API refuses too; this only avoids a dead screen for a Kasir). */
function ownerOnly(Page: () => ReactNode) {
  return function OwnerOnly() {
    const w = useWorkspace()
    return w.role === "gerai_admin" ? <Page /> : <Forbidden />
  }
}

const indexRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/", loader: DashboardPage.preload, component: DashboardPage })
const notifikasiRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/notifikasi", loader: NotifikasiPage.preload, component: NotifikasiPage })
// Persistent nested layout for Pengaturan: the desktop left rail stays mounted across every sub-page transition.
const pengaturanLayoutRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/pengaturan", component: SettingsShell })
const pengaturanIndexRoute = createRoute({
  getParentRoute: () => pengaturanLayoutRoute,
  path: "/",
  loader: () => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches && lastWorkspace) {
      throw redirect({ to: lastWorkspace.role === "gerai_admin" ? "/pengaturan/profil" : "/pengaturan/printer", replace: true })
    }
  },
  component: PengaturanIndexPage,
})
const profilRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/profil", loader: ProfilGeraiPage.preload, component: ownerOnly(ProfilGeraiPage) })
const miniSiteRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/mini-site", loader: MiniSitePage.preload, component: ownerOnly(MiniSitePage) })
const dataUsahaRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/data-usaha", loader: DataUsahaPage.preload, component: ownerOnly(DataUsahaPage) })
const pengaturanEkspedisiRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/ekspedisi", loader: PengaturanEkspedisiPage.preload, component: ownerOnly(PengaturanEkspedisiPage) })
const printerRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/printer", loader: PrinterPage.preload, component: PrinterPage })
const labelPrivasiRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/label-privasi", loader: LabelPrivasiPage.preload, component: ownerOnly(LabelPrivasiPage) })
const packingRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/packing", loader: PackingPage.preload, component: ownerOnly(PackingPage) })
const anggotaRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/anggota", loader: AnggotaPage.preload, component: ownerOnly(AnggotaPage) })
const pengaturanMengantarRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/mengantar", loader: PengaturanMengantarPage.preload, component: ownerOnly(PengaturanMengantarPage) })
const apiMcpRoute = createRoute({ getParentRoute: () => pengaturanLayoutRoute, path: "/api-mcp", loader: ApiMcpPage.preload, component: ownerOnly(ApiMcpPage) })
const pengaturanRoute = pengaturanLayoutRoute.addChildren([
  pengaturanIndexRoute,
  profilRoute,
  miniSiteRoute,
  dataUsahaRoute,
  pengaturanEkspedisiRoute,
  printerRoute,
  labelPrivasiRoute,
  packingRoute,
  anggotaRoute,
  pengaturanMengantarRoute,
  apiMcpRoute,
])

const kasirRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kasir", loader: KasirPage.preload, component: KasirPage })
const cekCepatRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kasir/cek-cepat", loader: CekCepatPage.preload, component: CekCepatPage })
const cetakMassalRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kiriman/cetak-massal", loader: CetakMassalPage.preload, component: CetakMassalPage })
const kirimanDetailRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kiriman/$slug", loader: KirimanDetailPage.preload, component: KirimanDetailPage })
const shiftRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kasir/shift", loader: ShiftPage.preload, component: ShiftPage })
const multiRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kasir/multi", loader: PaketMassalPage.preload, component: PaketMassalPage })
const cekResiRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kasir/cek-resi", loader: CekResiPage.preload, component: CekResiPage })
const riwayatMassalRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kiriman/massal", loader: RiwayatMassalPage.preload, component: RiwayatMassalPage })
const batchRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kiriman/massal/$batch", loader: BatchPage.preload, component: BatchPage })
const manifestRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kiriman/pickup/$batch", loader: ManifestPage.preload, component: ManifestPage })
const kirimanRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kiriman", loader: KirimanPage.preload, component: KirimanPage })
const kontakIndexRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/kontak",
  beforeLoad: () => {
    throw redirect({ to: "/kontak/pengirim", replace: true })
  },
})
const pengirimDetailRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kontak/pengirim/$id", loader: PengirimDetailPage.preload, component: PengirimDetailPage })
const penerimaDetailRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kontak/penerima/$id", loader: PenerimaDetailPage.preload, component: PenerimaDetailPage })
const pengirimRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kontak/pengirim", loader: PengirimPage.preload, component: PengirimPage })
const penerimaRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/kontak/penerima", loader: PenerimaPage.preload, component: PenerimaPage })
const keuanganRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/keuangan", loader: KeuanganPage.preload, component: ownerOnly(KeuanganPage) })
const akunRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/akun", loader: AkunPage.preload, component: AkunPage })
const bantuanRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/bantuan", loader: BantuanPage.preload, component: BantuanPage })
const statusRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/status", loader: StatusPage.preload, component: ownerOnly(StatusPage) })
// The workstation is the layout and stays mounted while a ticket opens or closes (list scroll, search text); the
// children only carry the URL (`/tiket/:ticketId` = the open conversation).
const tiketLayoutRoute = createRoute({ getParentRoute: () => workspaceRoute, path: "/tiket", loader: TiketPage.preload, component: TiketPage })
const tiketRoute = tiketLayoutRoute.addChildren([
  createRoute({ getParentRoute: () => tiketLayoutRoute, path: "/" }),
  createRoute({ getParentRoute: () => tiketLayoutRoute, path: "$ticketId" }),
])
const featureRoutes = [tiketRoute, manifestRoute, kasirRoute, cekCepatRoute, shiftRoute, multiRoute, cekResiRoute, riwayatMassalRoute, batchRoute, cetakMassalRoute, kirimanDetailRoute, kirimanRoute, kontakIndexRoute, pengirimDetailRoute, penerimaDetailRoute, pengirimRoute, penerimaRoute, keuanganRoute, pengaturanRoute, akunRoute, bantuanRoute, statusRoute] as const

const masukRoute = createRoute({ getParentRoute: () => rootRoute, path: "/masuk", beforeLoad: signedInGoesHome, component: MasukPage })
const masukKodeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/masuk/kode", beforeLoad: signedInGoesHome, component: MasukKodePage })
// TASK-739: registration starts with the gerai and ends with the account (email + OTP), all on `/daftar`; the old
// account-first address keeps working for links already sent.
const daftarAkunRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/daftar-akun",
  beforeLoad: () => {
    throw redirect({ to: "/daftar" })
  },
})
const lupaSandiRoute = createRoute({ getParentRoute: () => rootRoute, path: "/lupa-sandi", component: LupaSandiPage })
const aturSandiRoute = createRoute({ getParentRoute: () => rootRoute, path: "/atur-sandi", component: AturSandiPage })
const daftarRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/daftar",
  // Signed out: the wizard ends with the account step. Signed in without a gerai, or with a rejected application: it
  // ends with the (corrected) application. A member of an active gerai (owner or Kasir) goes to the workspace; one whose
  // gerai is under review or suspended has nothing to fill in: the page sends them to `/daftar/status` once it has read
  // the application (the same read that prefills a rejected one).
  beforeLoad: async ({ preload }) => {
    // The router also runs this ahead of a visit, when a pointer, a finger or the keyboard rests on a link to this
    // page (`defaultPreload: "intent"`). Reading ahead ends no session and drops no name: it only fetches the page,
    // and what it returns is thrown away, because the visit itself asks again.
    if (preload) return { signedIn: false }
    let me = await api<Me>("/auth/me").catch(() => null)
    // The public demo is nobody's gerai: whoever opens Daftar from it wants a gerai of their own, so the demo session
    // ends here and the wizard starts signed out (TASK-833). If ending it fails, the demo workspace stays, as for any member.
    if (me?.demo && (await api("/auth/logout", { body: {} }).then(() => true, () => false))) me = null
    if (me?.membership?.active) {
      // The registration page never opens, so it cannot drop the name from the sign: it would wait in memory for a
      // registration started later in this page load (DEC-329).
      forgetArrivingName()
      throw redirect({ to: "/" })
    }
    return { signedIn: Boolean(me) }
  },
  component: DaftarPage,
})
const daftarStatusRoute = createRoute({ getParentRoute: () => rootRoute, path: "/daftar/status", component: DaftarStatusPage })
const undanganRoute = createRoute({ getParentRoute: () => rootRoute, path: "/undangan", component: UndanganPage })
// TASK-701: the paired customer display needs no sign-in, so it lives outside the workspace shell (spec 03 §5.5).
const layarPelangganRoute = createRoute({ getParentRoute: () => rootRoute, path: "/kasir/layar-pelanggan", component: LayarPelangganPage })

export const routeTree = rootRoute.addChildren([
  workspaceRoute.addChildren([indexRoute, notifikasiRoute, ...featureRoutes]),
  masukRoute,
  masukKodeRoute,
  daftarAkunRoute,
  lupaSandiRoute,
  aturSandiRoute,
  undanganRoute,
  daftarRoute,
  daftarStatusRoute,
  layarPelangganRoute,
])

// Before the router reads the address: the token of an emailed link leaves the address bar and the history, and so
// does the gerai name that arrives from the sign at geraiexpress.com.
if (typeof window !== "undefined") {
  takeLinkToken()
  takeArrivingName()
}

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPreloadStaleTime: 30_000,
  // The page scrolls inside the shell from 768 px (DEC-368); a new page starts at its top there too.
  scrollToTopSelectors: ["[data-shell-scroll]"],
  defaultErrorComponent: PageError,
})

installFailureReports(() => router.state.matches.at(-1)?.fullPath ?? "/")

// DEC-400: `/masuk` and `/daftar` arrive with a search title from the Worker. Past them the tab is the workspace again.
const SEARCH_TITLE_PAGES = new Set(["/masuk", "/daftar"])
router.subscribe("onResolved", ({ toLocation }) => {
  if (!SEARCH_TITLE_PAGES.has(toLocation.pathname) && document.title.endsWith(" - GeraiExpress")) document.title = "GeraiExpress"
})

declare module "@tanstack/react-router" {
  /** The email typed on `/masuk` or `/lupa-sandi`, carried to `/masuk/kode` without showing it in the URL. */
  interface HistoryState {
    loginEmail?: string
    /** The page that asked for the sign-in. Read it through `safeReturnPath` only. */
    kembali?: string
  }
  interface Register {
    router: typeof router
  }
}
