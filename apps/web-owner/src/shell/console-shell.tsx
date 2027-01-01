import { Outlet, useRouterState } from "@tanstack/react-router"
import { ActivityIcon, LayoutDashboardIcon, ShieldCheckIcon, StoreIcon, TagIcon, UserCogIcon } from "lucide-react"
import { AdminShell, ShellBrand, SidebarStatusCard, type Crumb, type ShellCommand, type ShellNavGroup, type ShellNavItem } from "@shared/components/admin/shell"
import { StatusBadge } from "@shared/components/admin/page"
import { OperationalStatusIcon, useOpsStatus } from "@shared/components/admin/operational-status"
import { loadOwnerOps, OWNER_OPS_KEY } from "../lib/ops-status"
import { api } from "../lib/api"

// Super Admin shell (visual 07 §2, DEC-209, DEC-236, DEC-239, DEC-241): the same AdminShell as Gerai Admin — 5 menus in
// three groups, each with a sub-tree mirroring its page tabs (`?tab=`), breadcrumb + ⌘K + environment/TOTP pills +
// account chip in the topbar, environment card at the sidebar foot. No "+ Kiriman Baru": Super Admin never creates or
// pays shipments.
type NavChild = { to: string; label: string }
const NAV: Array<{ to: string; label: string; icon: typeof StoreIcon; children?: NavChild[] }> = [
  { to: "/", label: "Ringkasan", icon: LayoutDashboardIcon },
  {
    to: "/gerai",
    label: "Gerai",
    icon: StoreIcon,
    children: [
      { to: "/gerai", label: "Direktori Gerai" },
      { to: "/gerai?tab=pengajuan", label: "Perlu Ditinjau" },
      { to: "/gerai?tab=domain", label: "Domain Mitra" },
    ],
  },
  {
    to: "/tarif",
    label: "Diskon Ongkir",
    icon: TagIcon,
    children: [
      { to: "/tarif", label: "Diskon per Gerai" },
      { to: "/tarif?tab=permintaan", label: "Permintaan" },
      { to: "/tarif?tab=kebijakan", label: "Aturan Diskon" },
    ],
  },
  {
    to: "/pengawasan",
    label: "Pengawasan",
    icon: ActivityIcon,
    children: [
      { to: "/pengawasan", label: "Kiriman & Sinkronisasi" },
      { to: "/pengawasan?tab=tombol", label: "Tombol Bermasalah" },
      { to: "/pengawasan?tab=risiko", label: "Radar Risiko COD" },
    ],
  },
  {
    to: "/sistem",
    label: "Sistem & Audit",
    icon: ShieldCheckIcon,
    children: [
      { to: "/sistem", label: "Kesehatan & Relay" },
      { to: "/sistem?tab=mengantar", label: "Integrasi Mengantar" },
      { to: "/sistem?tab=audit", label: "Log Audit" },
      { to: "/sistem?tab=admin", label: "Akses Admin" },
      { to: "/sistem?tab=profil", label: "Profil Perusahaan" },
    ],
  },
]

const DETAIL: Array<[RegExp, Crumb[]]> = [
  [/^\/gerai\/pengajuan\//, [{ label: "Gerai", to: "/gerai" }, { label: "Perlu Ditinjau", to: "/gerai?tab=pengajuan" }, { label: "Detail Pengajuan" }]],
  [/^\/gerai\/[^/]+\/dashboard$/, [{ label: "Gerai", to: "/gerai" }, { label: "Dashboard Gerai" }]],
  [/^\/gerai\/[^/]+$/, [{ label: "Gerai", to: "/gerai" }, { label: "Direktori Gerai", to: "/gerai?tab=direktori" }, { label: "Detail Gerai" }]],
  [/^\/tarif\/[^/]+$/, [{ label: "Diskon Ongkir", to: "/tarif" }, { label: "Diskon per Gerai", to: "/tarif" }, { label: "Atur Diskon" }]],
]

const sectionOf = (path: string) => NAV.find((n) => (n.to === "/" ? path === "/" : path === n.to || path.startsWith(`${n.to}/`)))

/** The sub-tree entry for this URL: `?tab=x` children on their tab, the plain child on the section root otherwise. */
function activeChild(children: NavChild[], path: string, tab: string | undefined): NavChild | undefined {
  return children.find((c) => c.to === `${path}?tab=${tab}`) ?? children.find((c) => c.to === path && !children.some((x) => x.to === `${path}?tab=${tab}`))
}

function crumbsOf(path: string, tab: string | undefined): Crumb[] {
  if (path === "/akun") return [{ label: "Profil & Keamanan Akun" }]
  const detail = DETAIL.find(([re]) => re.test(path))?.[1]
  if (detail) return detail
  const section = sectionOf(path)
  if (!section) return [{ label: "Konsol" }]
  const child = section.children ? activeChild(section.children, path, tab) : undefined
  return child ? [{ label: section.label, to: section.to }, { label: child.label }] : [{ label: section.label }]
}

async function logout() {
  await api("/auth/logout", { body: {} }).catch(() => undefined)
  window.location.assign("/masuk")
}

/** Sidebar groups (DEC-239): Platform · Tata Kelola · Sistem. */
const GROUPS: Array<{ label: string; to: string[] }> = [
  { label: "Platform", to: ["/", "/gerai"] },
  { label: "Tata Kelola", to: ["/tarif", "/pengawasan"] },
  { label: "Sistem", to: ["/sistem"] },
]

const KEYWORDS: Record<string, string> = {
  "/gerai?tab=pengajuan": "approve daftar setujui",
  "/gerai": "cari gerai tenant",
  "/gerai?tab=domain": "custom domain ssl",
  "/tarif": "tarif kurir ekspedisi cashback ongkir",
  "/tarif?tab=permintaan": "tarif selisih kirim mengantar",
  "/tarif?tab=kebijakan": "kebijakan tarif master margin batas cashback",
  "/pengawasan?tab=tombol": "error gagal rusak macet",
  "/pengawasan?tab=risiko": "rts retur risiko",
  "/sistem?tab=mengantar": "mengantar partner api secret relay produksi sandbox",
  "/sistem?tab=audit": "audit log riwayat",
}
const COMMANDS: ShellCommand[] = NAV.flatMap((n): ShellCommand[] => {
  const group = GROUPS.find((g) => g.to.includes(n.to))!.label
  return n.children ? n.children.map((c) => ({ label: c.label, description: n.label, group, to: c.to, icon: n.icon, keywords: KEYWORDS[c.to] })) : [{ label: n.label, group, to: n.to, icon: n.icon }]
}).concat({ label: "Profil & Keamanan Akun", description: "Akun Saya", group: "Akun", to: "/akun", icon: UserCogIcon, keywords: "profil kata sandi password totp autentikator kode pemulihan 2fa sesi email" })

export function ConsoleShell({ environment, userName, userEmail, pending }: { environment: "Produksi" | "Sandbox"; userName: string; userEmail: string; pending: number }) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const rawTab = useRouterState({ select: (s) => (s.location.search as { tab?: unknown }).tab })
  const tab = typeof rawTab === "string" ? rawTab : undefined
  const ops = useOpsStatus(OWNER_OPS_KEY, loadOwnerOps)
  const section = sectionOf(path)
  const item = (n: (typeof NAV)[number]): ShellNavItem => {
    const on = section === n && n.children ? activeChild(n.children, path, tab) : undefined
    return {
      key: n.to,
      to: n.to,
      label: n.label,
      icon: n.icon,
      active: section === n,
      badge: n.to === "/gerai" && pending > 0 ? { content: pending, label: `${pending} pengajuan perlu ditinjau` } : null,
      children: n.children?.map((c) => ({ ...c, active: c === on })),
    }
  }
  const groups: ShellNavGroup[] = GROUPS.map((g) => ({ label: g.label, items: NAV.filter((n) => g.to.includes(n.to)).map(item) }))
  return (
    <AdminShell
      brand={<ShellBrand mark="G" wordmark collapsedLogoSrc="/favicon.svg" title="GeraiExpress" subtitle={`Konsol Platform · ${environment}`} />}
      navLabel="Menu Super Admin"
      groups={groups}
      commands={COMMANDS}
      searchPlaceholder="Cari menu atau halaman konsol…"
      sidebarStatus={
        <SidebarStatusCard
          title="Lingkungan"
          rows={[
            { label: "Mengantar", value: environment, tone: environment === "Produksi" ? "warn" : "muted" },
            { label: "Sesi", value: "TOTP aktif", tone: "safe" },
          ]}
        />
      }
      user={{
        name: userName,
        email: userEmail,
        role: "Super Admin",
        status: "TOTP aktif",
        onLogout: logout,
        profileTo: "/akun",
        labelFrom: "2xl",
        attention: ops?.tone === "problem" || ops?.tone === "setup",
        phoneLinks: [
          {
            to: "/sistem",
            label: "Kesehatan Sistem",
            icon: ShieldCheckIcon,
            badge: ops && ops.count > 0 ? String(ops.count) : undefined,
            badgeLabel: ops?.label,
          },
        ],
      }}
      crumbs={crumbsOf(path, tab)}
      toolbar={
        <>
          {/* The badge waits for xl at every text size so the right track never runs into the search, now that it also
              holds the status icon (DEC-243 Sol R3, DEC-244; measured ≥ 48 px clear at 1280 px / 125 %). Below xl the
              environment stays in the brand subtitle and the sidebar status block. */}
          <StatusBadge tone={environment === "Produksi" ? "warn" : "muted"} className="hidden xl:inline-flex">{environment}</StatusBadge>
          {/* TOTP state also sits in the sidebar status block and the account menu; the topbar repeats it only where
              the right track has room (DEC-243 grid header, Sol R1 #1). */}
          <StatusBadge tone="safe" className="hidden 2xl:inline-flex">
            TOTP aktif
          </StatusBadge>
          {/* DEC-244 / DEC-260: platform health icon on md+; phones see it in AccountMenu phoneLinks so the header keeps 4 items. */}
          <span className="hidden md:contents">
            <OperationalStatusIcon to="/sistem" cacheKey={OWNER_OPS_KEY} load={loadOwnerOps} active={path === "/sistem" && (tab ?? "kesehatan") === "kesehatan"} />
          </span>
        </>
      }
    >
      <Outlet />
    </AdminShell>
  )
}
