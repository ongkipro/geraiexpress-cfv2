import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import { useEffect, useMemo, useState } from "react"
import { ActivityIcon, BellIcon, GlobeIcon, CalculatorIcon, ChevronDownIcon, ContactIcon, HomeIcon, LayersIcon, MenuIcon, PackageIcon, PlusIcon, QrCodeIcon, SearchIcon, SettingsIcon, TicketIcon, TriangleAlertIcon, TruckIcon, WalletIcon } from "lucide-react"
import { AdminShell, linkTo, ShellBrand, SidebarStatusCard, type Crumb, type ShellCommand, type ShellNavGroup, type ShellNavItem } from "../components/admin/shell"
import { FORMAT_LABEL, type Format } from "../print/print"
import { CalloutAlert } from "../components/admin/page"
import { Button } from "../components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../components/ui/sheet"
import { useSidebar } from "../components/ui/sidebar"
import { normalizeSlug } from "@gx/domain/slug"
import { api } from "../lib/api"
import { courierLabel, statusLabel } from "../lib/status"
import { isBooking, type ListResp } from "../routes/kiriman/index/types"
import { COUNTER_STATUS_EVENT, TENANT_LOGO_EVENT, useWorkspace } from "./workspace"
import { AnchorButton, LinkButton } from "../components/admin/link-button"
import { OperationalStatusIcon, opsNeedsAttention, useOpsStatus } from "../components/admin/operational-status"
import { loadGeraiOps, opsCacheKey } from "../routes/status/page"
import { MengantarAccountGate, MengantarAccountReminder, useAccountGate } from "./mengantar-account"
import { brandOrigin } from "../lib/brand-origin"
import { HelpMenu, SupportMenuItem } from "./help-menu"
import { KeyboardShortcuts, NotificationsBell } from "./topbar-panels"

// Gerai workspace shell (visual 07 §1, DEC-213/225, DEC-236, DEC-239, DEC-241, DEC-276): the shared AdminShell — menus
// in three groups (Keuangan owner only), `Pindai QR` as the sidebar quick action, counter status at the sidebar foot;
// topbar = breadcrumb, ⌘K, `+ Buat` menu, operational status, the notifications pop-over and the account chip; `?`
// opens the keyboard cheat sheet. Phones keep the four-item header and the 5-item bottom bar (visual 11 §2), whose
// `+` opens the `+ Buat` list as a bottom sheet and `Menu` the same sidebar Sheet.
//
// DEC-241 taxonomy: a top-level menu is a job (create, check, operate, administer); its sub-tree lists the screens of
// that job, including the specialist tabs of a page (`/kiriman?tab=pickup`). Pengaturan stays one entry — its ten
// pages have their own left rail. `Shift Loket` is deferred to post-launch (TASK-704): no menu, command or status row.
type NavChild = { to: string; label: string; onReselect?: () => void }
type NavDef = { key: string; menu: string; to: string; label: string; icon: typeof HomeIcon; children?: NavChild[]; defaultOpen?: boolean }
const NAV: NavDef[] = [
  { key: "dashboard", menu: "dashboard", to: "/", label: "Beranda", icon: HomeIcon },
  {
    key: "buat-pengiriman",
    menu: "buat-pengiriman",
    to: "/kasir",
    label: "Buat Kiriman",
    icon: PackageIcon,
    // DEC-243: the four counter tools (this tree + Cek Ongkir & Resi) are always visible on load.
    defaultOpen: true,
    children: [
      // Chosen again while a shipment is half filled: the next customer starts on a blank form.
      { to: "/kasir", label: "Kiriman Satuan", onReselect: () => window.dispatchEvent(new Event("gx:kasir-reset")) },
      { to: "/kasir/multi", label: "Paket Massal" },
    ],
  },
  {
    // Same audience as Buat Kiriman (owner and Kasir), so it follows that menu key instead of a new server key.
    key: "cek",
    menu: "buat-pengiriman",
    to: "/kasir/cek-cepat",
    label: "Cek Ongkir & Resi",
    // A calculator, not the topbar's search glass (DEC-243).
    icon: CalculatorIcon,
    defaultOpen: true,
    children: [
      { to: "/kasir/cek-cepat", label: "Cek Ongkir" },
      { to: "/kasir/cek-resi", label: "Cek Resi" },
    ],
  },
  {
    key: "kiriman",
    menu: "kiriman",
    to: "/kiriman",
    label: "Kiriman",
    icon: TruckIcon,
    children: [
      { to: "/kiriman", label: "Daftar Kiriman" },
      { to: "/kiriman?tab=pickup", label: "Pickup & Surat Jalan" },
      { to: "/kiriman/cetak-massal", label: "Cetak Resi Massal" },
      { to: "/kiriman/massal", label: "Riwayat Massal" },
      { to: "/kiriman?tab=retur", label: "Meja Retur" },
      { to: "/kiriman?tab=kendala", label: "Kendala & Klaim" },
    ],
  },
  // DEC-275: Mengantar tickets and claims, gated by the `kiriman` menu key (owner and Kasir), badge = `Perlu Dibalas`.
  { key: "tiket", menu: "kiriman", to: "/tiket", label: "Tiket", icon: TicketIcon },
  { key: "kontak", menu: "kontak", to: "/kontak/pengirim", label: "Kontak", icon: ContactIcon, children: [{ to: "/kontak/pengirim", label: "Data Pengirim" }, { to: "/kontak/penerima", label: "Data Penerima" }] },
  {
    key: "keuangan",
    menu: "keuangan",
    to: "/keuangan",
    label: "Keuangan",
    icon: WalletIcon,
    children: [
      { to: "/keuangan", label: "Ringkasan & Saldo" },
      { to: "/keuangan?tab=mutasi", label: "Mutasi Mengantar" },
      { to: "/keuangan?tab=laba", label: "Laba per Kiriman" },
      { to: "/keuangan?tab=aktivitas", label: "Aktivitas Anggota" },
      { to: "/keuangan?tab=cadangan", label: "Cadangan Retur" },
      { to: "/keuangan?tab=selisih", label: "Selisih" },
    ],
  },
  { key: "pengaturan", menu: "pengaturan", to: "/pengaturan", label: "Pengaturan", icon: SettingsIcon },
]

/** Kiriman tabs that are views of the list (Daftar Kiriman); the other tabs are their own sub-tree entries. */
const LIST_TABS = new Set(["semua", "belum-dibayar", "draf-qr", "menunggu-saldo"])

/**
 * Query-aware sub-tree matching (TokoPhi `activeChild`): a child with `?tab=x` is active only on that tab; a plain
 * child is active on its path when no sibling claims the current tab. Detail pages fall back to their section.
 */
export function activeChild(children: NavChild[], path: string, tab: string | undefined): string | null {
  const exact = children.find((c) => c.to.includes("?") && c.to === `${path}?tab=${tab}`)
  if (exact) return exact.to
  const plain = children.find((c) => !c.to.includes("?") && c.to === path)
  if (plain && (path !== "/kiriman" || !tab || LIST_TABS.has(tab))) return plain.to
  // The manifest screen of a pickup batch belongs to Pickup & Surat Jalan.
  if (path.startsWith("/kiriman/pickup/")) return children.find((c) => c.to === "/kiriman?tab=pickup")?.to ?? null
  const prefix = children.filter((c) => !c.to.includes("?") && c.to !== "/kasir" && path.startsWith(`${c.to}/`)).sort((a, b) => b.to.length - a.to.length)[0]
  return prefix?.to ?? null
}

/** Which top-level menu owns the path (`/kasir/cek-*` belongs to Cek Ongkir & Resi, not Buat Kiriman). */
export function sectionOf(path: string): string | null {
  if (path === "/") return "dashboard"
  if (/^\/kasir\/cek-(cepat|resi)/.test(path)) return "cek"
  if (path.startsWith("/kasir")) return "buat-pengiriman"
  if (path.startsWith("/kiriman")) return "kiriman"
  if (path === "/tiket" || path.startsWith("/tiket/")) return "tiket"
  if (path.startsWith("/kontak")) return "kontak"
  if (path.startsWith("/keuangan")) return "keuangan"
  if (path.startsWith("/pengaturan")) return "pengaturan"
  return null
}

const SECTIONS: Array<[RegExp, Crumb[]]> = [
  [/^\/$/, [{ label: "Beranda" }]],
  [/^\/kasir\/multi/, [{ label: "Buat Kiriman", to: "/kasir" }, { label: "Paket Massal" }]],
  [/^\/kasir\/cek-cepat/, [{ label: "Cek Ongkir & Resi", to: "/kasir/cek-cepat" }, { label: "Cek Ongkir" }]],
  [/^\/kasir\/cek-resi/, [{ label: "Cek Ongkir & Resi", to: "/kasir/cek-cepat" }, { label: "Cek Resi" }]],
  [/^\/kasir\/shift/, [{ label: "Shift Loket" }]],
  [/^\/kasir$/, [{ label: "Buat Kiriman", to: "/kasir" }, { label: "Kiriman Satuan" }]],
  [/^\/kasir/, [{ label: "Buat Kiriman" }]],
  [/^\/kiriman\/massal\/.+/, [{ label: "Kiriman", to: "/kiriman" }, { label: "Riwayat Massal", to: "/kiriman/massal" }, { label: "Detail Paket Massal" }]],
  [/^\/kiriman\/massal/, [{ label: "Kiriman", to: "/kiriman" }, { label: "Riwayat Massal" }]],
  [/^\/kiriman\/cetak-massal/, [{ label: "Kiriman", to: "/kiriman" }, { label: "Cetak Resi Massal" }]],
  [/^\/kiriman\/pickup/, [{ label: "Kiriman", to: "/kiriman" }, { label: "Pickup & Surat Jalan", to: "/kiriman?tab=pickup" }, { label: "Surat Jalan" }]],
  [/^\/kiriman\/[a-z0-9]{7}$/i, [{ label: "Kiriman", to: "/kiriman" }, { label: "Detail Kiriman" }]],
  [/^\/kiriman/, [{ label: "Kiriman" }]],
  [/^\/tiket\/.+/, [{ label: "Tiket", to: "/tiket" }, { label: "Percakapan" }]],
  [/^\/tiket/, [{ label: "Tiket" }]],
  [/^\/kontak\/pengirim\/.+/, [{ label: "Kontak", to: "/kontak/pengirim" }, { label: "Data Pengirim", to: "/kontak/pengirim" }, { label: "Riwayat Pengirim" }]],
  [/^\/kontak\/penerima\/.+/, [{ label: "Kontak", to: "/kontak/pengirim" }, { label: "Data Penerima", to: "/kontak/penerima" }, { label: "Riwayat Penerima" }]],
  [/^\/kontak\/pengirim/, [{ label: "Kontak", to: "/kontak/pengirim" }, { label: "Data Pengirim" }]],
  [/^\/kontak\/penerima/, [{ label: "Kontak", to: "/kontak/pengirim" }, { label: "Data Penerima" }]],
  [/^\/keuangan/, [{ label: "Keuangan" }]],
  [/^\/pengaturan\/.+/, [{ label: "Pengaturan", to: "/pengaturan" }, { label: "Detail Pengaturan" }]],
  [/^\/pengaturan/, [{ label: "Pengaturan" }]],
  [/^\/notifikasi/, [{ label: "Notifikasi" }]],
  [/^\/akun/, [{ label: "Akun Saya" }]],
  [/^\/bantuan/, [{ label: "Bantuan" }]],
  [/^\/status/, [{ label: "Status Operasional" }]],
]

const SETTINGS_TITLE: Record<string, string> = {
  profil: "Profil Gerai",
  "mini-site": "Situs Gerai",
  "data-usaha": "Data Usaha",
  ekspedisi: "Ekspedisi Aktif",
  printer: "Printer & Struk",
  "label-privasi": "Label & Privasi",
  packing: "Packing & Biaya",
  anggota: "Anggota",
  mengantar: "Mengantar",
  "api-mcp": "API & MCP",
}

/** Breadcrumb; on tabbed sections (Kiriman, Keuangan) the active sub-tree entry is the second crumb. */
function crumbsOf(path: string, tab: string | undefined): Crumb[] {
  const found = SECTIONS.find(([re]) => re.test(path))?.[1] ?? [{ label: "GeraiExpress" }]
  const sub = /^\/pengaturan\/([a-z-]+)/.exec(path)?.[1]
  if (sub && SETTINGS_TITLE[sub]) return [found[0]!, { label: SETTINGS_TITLE[sub]! }]
  const tabbed = NAV.find((n) => (path === "/kiriman" || path === "/keuangan") && n.to === path)
  if (tabbed?.children) {
    const c = tabbed.children.find((x) => x.to === activeChild(tabbed.children!, path, tab))
    if (c) return [{ label: tabbed.label, to: tabbed.to }, { label: c.label }]
  }
  return found
}

/** `+ Buat` is primary only on Beranda, /kasir and the Kiriman list (not Pickup/Kendala/Retur stations), outline elsewhere (visual 11 §2). */
const STATION_TABS = new Set(["pickup", "kendala", "retur"])
const primaryCta = (path: string, tab?: string) =>
  path === "/" || path === "/kasir" || (path === "/kiriman" && (!tab || !STATION_TABS.has(tab)))

/**
 * `+ Buat` (DEC-276): every create flow, each an existing route, projected by the same server menu keys as the sidebar
 * (Cek Ongkir follows `buat-pengiriman`, Buat Tiket `kiriman`, as their sidebar entries do). `/kontak` redirects to
 * Data Pengirim without its query, so Tambah Kontak opens that page directly.
 */
type CreateEntry = { to: string; label: string; menu: string; icon: typeof HomeIcon }
const CREATE: CreateEntry[] = [
  { to: "/kasir", label: "Kiriman Satuan", menu: "buat-pengiriman", icon: PackageIcon },
  { to: "/kasir/multi", label: "Paket Massal", menu: "buat-pengiriman", icon: LayersIcon },
  { to: "/kasir/cek-cepat", label: "Cek Ongkir", menu: "buat-pengiriman", icon: CalculatorIcon },
  { to: "/tiket?buat=1", label: "Buat Tiket", menu: "kiriman", icon: TicketIcon },
  { to: "/kontak/pengirim?tambah=1", label: "Tambah Kontak", menu: "kontak", icon: ContactIcon },
]
export const createEntriesFor = (menus: string[]) => CREATE.filter((e) => menus.includes(e.menu))

/** Kiriman Satuan chosen on /kasir changes no URL: like the sidebar entry, the next customer starts on a blank form. */
const onCreatePick = (e: CreateEntry, path: string) => {
  if (e.to === "/kasir" && path === "/kasir") window.dispatchEvent(new Event("gx:kasir-reset"))
}

/** Deep routes own the bottom of the phone screen (commit / reply bar) or are one Back from their list: no bottom bar. */
const DEEP_ROUTES: RegExp[] = [
  /^\/kasir$/, // Kiriman Satuan checkout bar
  /^\/kasir\/(multi|shift)/, // Paket Massal commit bar
  /^\/kiriman\/[a-z0-9]{7}$/i, // Detail Kiriman pay / print bar
  /^\/kiriman\/cetak-massal/, // bulk print bar
  /^\/kiriman\/(pickup|retur)\//, // manifest screens
  /^\/tiket\/.+/, // phone conversation page, reply composer pinned to the bottom (visual 06 §5.3)
]
export const isDeepRoute = (path: string) => DEEP_ROUTES.some((re) => re.test(path))

async function logout() {
  await api("/auth/logout", { body: {} }).catch(() => undefined)
  // The registration draft holds phone numbers and an address: it never outlives the session (TASK-739).
  sessionStorage.removeItem("gx-daftar-draft")
  sessionStorage.removeItem("gx-mengantar-nudge")
  // Unsent ticket replies stay with the member who wrote them (a shared counter PC hands over in the same tab).
  // Literals of `DRAFT_PREFIX` (routes/tiket/model.ts) and `BULK_PREFIX` (kasir/multi/draft.ts), not imported: the shell entry stays free of those chunks.
  for (const k of Object.keys(sessionStorage)) if (k.startsWith("tiket-draft:") || k.startsWith("massal-draft:")) sessionStorage.removeItem(k)
  window.location.assign("/masuk")
}

/** Sidebar groups (DEC-239/241): Utama · Operasional · Administrasi; visibility follows the server's `w.menus`. */
const GROUPS: Array<{ label: string; keys: string[] }> = [
  { label: "Utama", keys: ["dashboard", "buat-pengiriman", "cek"] },
  { label: "Operasional", keys: ["kiriman", "tiket", "kontak"] },
  { label: "Administrasi", keys: ["keuangan", "pengaturan"] },
]

/** ⌘K commands: every menu and sub-tree screen the role sees, plus the counter tasks operators type for. */
export function commandsFor(menus: string[], owner = false, api = false): ShellCommand[] {
  const out: ShellCommand[] = []
  for (const n of NAV) {
    if (!menus.includes(n.menu)) continue
    const group = GROUPS.find((g) => g.keys.includes(n.key))?.label ?? "Menu"
    if (n.children) for (const c of n.children) out.push({ label: c.label, description: n.label, group, to: c.to, icon: n.icon })
    else out.push({ label: n.label, group, to: n.to, icon: n.icon })
  }
  if (menus.includes("kiriman")) for (const [tab, label] of [["belum-dibayar", "Belum Dibayar"], ["draf-qr", "Draf QR"], ["menunggu-saldo", "Menunggu Saldo"]]) out.push({ label: label!, description: "Kiriman", group: "Operasional", to: `/kiriman?tab=${tab}`, icon: TruckIcon })
  // The `+ Buat` entries that are no menu of their own: Buat Tiket, Tambah Kontak.
  for (const e of createEntriesFor(menus)) if (!out.some((c) => c.to === e.to)) out.push({ label: e.label, group: "Tugas", to: e.to, icon: e.icon })
  const settingsItems: Array<[string, string, boolean]> = [
    ["profil", "Profil Gerai", true],
    ["mini-site", "Situs Gerai & Domain", true],
    ["data-usaha", "Data Usaha & NPWP", true],
    ["ekspedisi", "Ekspedisi Aktif", true],
    ["printer", "Printer & Struk", false],
    ["label-privasi", "Label & Privasi", true],
    ["packing", "Packing & Biaya", true],
    ["anggota", "Anggota & Kasir", true],
    ["mengantar", "Koneksi & Webhook Mengantar", true],
    ...(api ? [["api-mcp", "API & MCP", true] satisfies [string, string, boolean]] : []),
  ]
  if (menus.includes("pengaturan")) {
    for (const [slug, label, ownerOnlyItem] of settingsItems) {
      if (ownerOnlyItem && !owner) continue
      out.push({ label, description: "Pengaturan", group: "Pengaturan", to: `/pengaturan/${slug}`, icon: SettingsIcon })
    }
  }
  out.push(
    { label: "Lacak INV, resi, atau HP", description: "Cek Resi", group: "Tugas", to: "/kasir/cek-resi", keywords: "cari resi awb inv lacak", icon: SearchIcon },
    { label: "Notifikasi", group: "Tugas", to: "/notifikasi", icon: BellIcon },
    { label: "Akun Saya", description: "Profil, kata sandi & sesi", group: "Tugas", to: "/akun", keywords: "profil password sandi sesi ukuran teks", icon: SettingsIcon },
    { label: "Bantuan", description: "Hubungi kami & panduan", group: "Tugas", to: "/bantuan", keywords: "panduan bantuan kontak cs", icon: GlobeIcon },
    ...(owner ? [{ label: "Status Operasional", description: "Kesehatan & kesiapan gerai", group: "Tugas", to: "/status", keywords: "status kesehatan health periksa ulang webhook sinkron", icon: ActivityIcon }] : []),
  )
  return out
}

/** Shipments for the ⌘K search: INV, resi, name or phone, newest first. */
async function findShipments(q: string): Promise<ShellCommand[]> {
  const inv = normalizeSlug(q)
  const r = await api<ListResp>(`/shipments?tab=semua&periode=90d&limit=6&q=${encodeURIComponent(inv ?? q)}`)
  // A booking not saved at the counter yet has no page of its own.
  return r.items.filter((s) => !isBooking(s)).map((s) => ({
    label: s.recipient ?? `INV ${s.slug.toUpperCase()}`,
    description: [`INV ${s.slug.toUpperCase()}`, courierLabel(s.courier_code), s.awb_number].filter(Boolean).join(" · "),
    group: "Kiriman",
    to: `/kiriman/${s.slug}`,
    icon: PackageIcon,
    tone: "violet",
    note: statusLabel(s.status),
  }))
}

/** Sidebar foot: the counter's own state — label format and the Mengantar connection (DEC-241: no shift row). */
function CounterStatus({ owner }: { owner: boolean }) {
  const [format, setFormat] = useState<Format | null>(null)
  const [hook, setHook] = useState<{ sellerId: string | null; onboardingState: string | null; webhookState: string | null; partnerWebhook?: boolean } | null>(null)
  useEffect(() => {
    let gen = 0
    const load = () => {
      const mine = ++gen
      api<{ format: Format }>("/print/settings")
        .then((s) => { if (mine === gen) setFormat(s.format) })
        .catch(() => { if (mine === gen) setFormat(null) })
      if (owner) api<{ sellerId: string | null; onboardingState: string | null; webhookState: string | null; partnerWebhook?: boolean }>("/settings/mengantar")
        .then((h) => { if (mine === gen) setHook(h) })
        .catch(() => { if (mine === gen) setHook(null) })
    }
    load()
    // Saving the label format (or a settings page) refreshes this block.
    window.addEventListener(COUNTER_STATUS_EVENT, load)
    return () => {
      gen++
      window.removeEventListener(COUNTER_STATUS_EVENT, load)
    }
  }, [owner])
  const connected = Boolean(hook && (hook.onboardingState === "connected" || hook.onboardingState === "byok_connected"))
  // The row states the connection, which is what this card knows. The webhook is optional (Pengaturan › Mengantar),
  // so its absence is not a warning; only a rejected or paused webhook is.
  const mengantar = !hook ? { value: "—", tone: "muted" as const } : !connected ? { value: "Belum terhubung", tone: "warn" as const } : !hook.partnerWebhook && (hook.webhookState === "secret_mismatch" || hook.webhookState === "paused") ? { value: "Webhook perlu dicek", tone: "warn" as const } : { value: "Terhubung", tone: "safe" as const }
  return (
    <SidebarStatusCard
      title="Status loket"
      link={owner ? { to: "/status", label: "Lihat status" } : undefined}
      rows={[
        { label: "Label", value: format ? FORMAT_LABEL[format] : "—", tone: format ? "safe" : "muted" },
        ...(owner ? [{ label: "Mengantar", ...mengantar }] : []),
      ]}
    />
  )
}

export function AppShell() {
  const w = useWorkspace()
  const [logoOverride, setLogoOverride] = useState<{ tenantId: string; url: string | null } | null>(null)
  useEffect(() => {
    const onLogo = (ev: Event) => {
      const url = (ev as CustomEvent<string | null>).detail ?? null
      setLogoOverride({ tenantId: w.tenant.id, url })
    }
    window.addEventListener(TENANT_LOGO_EVENT, onLogo)
    return () => window.removeEventListener(TENANT_LOGO_EVENT, onLogo)
  }, [w.tenant.id])
  const brandLogoUrl = logoOverride?.tenantId === w.tenant.id ? logoOverride.url : (w.tenant.logoUrl ?? null)
  const path = useRouterState({ select: (s) => s.location.pathname })
  const tab = useRouterState({ select: (s) => (s.location.search as { tab?: unknown }).tab })
  const tabStr = typeof tab === "string" ? tab : undefined
  // Deep routes: the menu stays in the header Sheet.
  const gate = useAccountGate(w, path)
  // The activation screen has no commit bar of its own: the bottom bar stays.
  const commitFlow = isDeepRoute(path) && !gate.step
  const section = sectionOf(path)
  const item = (n: NavDef): ShellNavItem => ({
    key: n.key,
    to: n.to,
    label: n.label,
    icon: n.icon,
    active: section === n.key,
    defaultOpen: n.defaultOpen,
    badge:
      n.key === "kiriman" && w.badges.kiriman > 0
        ? { content: w.badges.kiriman, label: `${w.badges.kiriman} kiriman perlu tindakan` }
        : n.key === "tiket" && (w.badges.tiket ?? 0) > 0
          ? { content: w.badges.tiket!, label: `${w.badges.tiket} tiket perlu dibalas` }
          : n.key === "pengaturan" && w.hints.mengantarWebhook
          ? { content: <TriangleAlertIcon className="size-4 text-warn" aria-hidden />, label: "Webhook Mengantar perlu diperiksa" }
          : null,
    children: n.children
      ? (() => {
          const on = section === n.key ? activeChild(n.children, path, tabStr) : null
          return n.children.map((c) => ({ ...c, active: c.to === on }))
        })()
      : undefined,
  })
  const groups: ShellNavGroup[] = GROUPS.map((g) => ({ label: g.label, items: NAV.filter((n) => g.keys.includes(n.key) && w.menus.includes(n.menu)).map(item) })).filter((g) => g.items.length)
  const owner = w.role === "gerai_admin"
  const commands = useMemo(() => commandsFor(w.menus, owner, w.hints.api === true), [w.menus, owner, w.hints.api])
  const creates = useMemo(() => createEntriesFor(w.menus), [w.menus])

  // DEC-244: owner only — a Kasir never loads it. One answer for the desktop icon and the phone account menu (DEC-260).
  const ops = useOpsStatus(opsCacheKey(w.tenant.id), loadGeraiOps, owner)
  const unread = w.badges.notifications ? (w.badges.notifications > 9 ? "9+" : String(w.badges.notifications)) : null
  const toolbar = (
    <>
      {/* DEC-260: phones keep four header items (menu, title, search, avatar); scanning lives on /kasir and in the
          sidebar quick actions, notifications and the operational status move into the account menu. */}
      {creates.length ? <CreateMenu entries={creates} primary={primaryCta(path, tabStr)} path={path} /> : null}
      {/* DEC-244: owner only — Kasir never renders it nor calls /status. */}
      {owner ? (
        <span className="hidden md:contents">
          <OperationalStatusIcon to="/status" cacheKey={opsCacheKey(w.tenant.id)} load={loadGeraiOps} active={path === "/status"} status={ops} />
        </span>
      ) : null}
      {/* DEC-276: one-layer pop-over on ≥ 768 px; phones reach notifications from the account menu (DEC-260). */}
      <NotificationsBell unread={w.badges.notifications} />
      <HelpMenu path={path} tab={tabStr} tenant={w.tenant} />
    </>
  )

  return (
    <AdminShell
      brand={
        <ShellBrand
          mark={w.tenant.name.slice(0, 1).toUpperCase()}
          logoSrc={brandLogoUrl ?? undefined}
          squareLogo
          title={w.tenant.name}
          subtitle={w.tenant.miniSiteHost}
        />
      }
      quickActions={!/^\/kiriman\/[a-z0-9]{7}$/i.test(path) ? <SidebarQuickActions path={path} /> : null}
      sidebarStatus={<CounterStatus owner={w.role === "gerai_admin"} />}
      navLabel="Menu utama"
      groups={groups}
      commands={commands}
      find={w.menus.includes("kiriman") ? findShipments : undefined}
      user={{
        name: w.user.name,
        email: w.user.email,
        role: `${w.role === "gerai_admin" ? "Pemilik" : "Kasir"} · ${w.tenant.name}`,
        onLogout: logout,
        phoneLinks: [
          { label: "Notifikasi", to: "/notifikasi", icon: BellIcon, badge: unread, badgeLabel: unread ? `${unread} belum dibaca` : undefined },
          ...(owner
            ? [{ label: "Status Operasional", to: "/status", icon: opsNeedsAttention(ops) ? TriangleAlertIcon : ActivityIcon, badge: opsNeedsAttention(ops) ? String(Math.min(ops!.count, 9)) + (ops!.count > 9 ? "+" : "") : null, badgeLabel: opsNeedsAttention(ops) ? `${ops!.count} perlu ditindaklanjuti` : undefined }]
            : []),
        ],
        attention: Boolean(unread) || opsNeedsAttention(ops),
        profileTo: "/akun",
        profileLabel: "Akun Saya",
        helpHref: `${brandOrigin()}/panduan`,
        helpExtra: <SupportMenuItem tenant={w.tenant} className="md:hidden" />,
        // DEC-244: the gerai's customer-facing mini-site, on every screen size (the topbar pill is gone).
        externalLinks: [{ label: "Halaman Publik Gerai", sublabel: w.tenant.miniSiteHost, href: `https://${w.tenant.miniSiteHost}`, icon: GlobeIcon }],
      }}
      crumbs={crumbsOf(path, tabStr)}
      toolbar={toolbar}
      bottomBar={commitFlow ? undefined : <BottomBar path={path} menus={w.menus} creates={creates} kiriman={w.badges.kiriman} tiket={w.badges.tiket ?? 0} />}
    >
      {w.demo ? (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-brand-tint px-3.5 py-2.5 text-sm text-slate-800 max-sm:py-1.5 max-sm:pr-1.5">
          <div className="min-w-0">
            <span className="font-semibold text-slate-950">Mode Demo (Hanya Baca)</span>
            {/* Phones: one line, so every screen starts 80 px higher (DEC-373). */}
            <span className="mx-1.5 text-slate-400 max-sm:hidden">·</span>
            <span className="text-slate-700 max-sm:hidden">Semua data contoh. Cek ongkir dan pratinjau cetak bisa dicoba.</span>
          </div>
          {/* A page load, not a route change: Daftar ends the demo session, and nothing read as the demo stays in memory. */}
          <AnchorButton variant="outline" size="sm" href="/daftar" className="shrink-0 bg-white">
            Daftar Gerai Gratis
          </AnchorButton>
        </div>
      ) : null}
      {w.hints.mengantarSetup === "byok" && path === "/" ? (
        <div className="mb-5">
          <CalloutAlert title="Hubungkan akun Mengantar gerai" action={<LinkButton size="sm" to="/pengaturan/mengantar">Hubungkan Sekarang</LinkButton>}>
            Email gerai sudah terdaftar di Mengantar. Tempel API Key akun Mengantar Anda agar gerai bisa cek ongkir dan menerbitkan resi.
          </CalloutAlert>
        </div>
      ) : null}
      {w.hints.mengantarSetup === "correct" && path === "/" ? (
        <div className="mb-5">
          <CalloutAlert title="Data akun Mengantar perlu diperbaiki" action={<LinkButton size="sm" to="/pengaturan/mengantar">Perbaiki Data</LinkButton>}>
            Mengantar menolak nomor HP atau email yang didaftarkan. Perbaiki datanya agar gerai bisa menerbitkan resi.
          </CalloutAlert>
        </div>
      ) : null}
      {w.hints.mengantarSetup === "byok" && !w.demo && path !== "/pengaturan/mengantar" ? <MengantarSetupNudge /> : null}
      {w.hints.mengantarWebhook && path === "/" && (w.hints.mengantarWebhook === "secret_mismatch" || w.hints.mengantarWebhook === "paused") ? (
        <div className="mb-5">
          <CalloutAlert
            title={w.hints.mengantarWebhook === "secret_mismatch" ? "Webhook Secret Mengantar tidak cocok" : "Webhook Mengantar sedang dijeda"}
            action={<LinkButton variant="outline" size="sm" to="/pengaturan/mengantar">Periksa Pengaturan</LinkButton>}
          >
            Status kiriman tetap diperbarui otomatis setiap jam. Perbarui konfigurasi webhook di Pengaturan › Mengantar agar kabar kembali real-time.
          </CalloutAlert>
        </div>
      ) : null}
      {gate.postponed && path === "/" ? <MengantarAccountReminder step={gate.postponed} onResume={gate.resume} /> : null}
      {gate.step ? <MengantarAccountGate key={w.tenant.id} w={w} step={gate.step} onLater={gate.later} /> : <Outlet />}
      <KeyboardShortcuts />
    </AdminShell>
  )
}

const NUDGE_KEY = "gx-mengantar-nudge"

/** TASK-740: once per tab session, point a new BYOK owner to Pengaturan › Mengantar before their first shipment. */
function MengantarSetupNudge() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(() => sessionStorage.getItem(NUDGE_KEY) !== "1")
  const close = () => {
    sessionStorage.setItem(NUDGE_KEY, "1")
    setOpen(false)
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Satu langkah lagi: hubungkan Mengantar</DialogTitle>
          <DialogDescription>
            Email gerai sudah terdaftar di Mengantar. Tempel API Key akun Mengantar Anda agar gerai bisa cek ongkir dan menerbitkan resi. Panduan langkahnya ada di halaman pengaturan.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Nanti</Button>
          <Button
            onClick={() => {
              close()
              void navigate({ to: "/pengaturan/mengantar" })
            }}
          >
            Hubungkan Sekarang
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SidebarQuickActions({ path }: { path: string }) {
  const navigate = useNavigate()
  const { isMobile, setOpenMobile } = useSidebar()
  const go = (opts: { to: "/kasir"; search: { scan: "1" } }) => {
    if (isMobile) setOpenMobile(false)
    void navigate(opts)
    if (path === "/kasir") window.dispatchEvent(new Event("gx:kasir-scan"))
  }
  return (
    <div className="flex items-center gap-1.5">
      {/* Owner 2026-12-09: no `+ Buat Kiriman` button here; the `Buat Kiriman` menu right below opens Kiriman Satuan. */}
      <Button variant="outline" className="flex-1" onClick={() => go({ to: "/kasir", search: { scan: "1" } })}>
        <QrCodeIcon aria-hidden data-icon="inline-start" /> Pindai QR
      </Button>
    </div>
  )
}

/** `+ Buat ▾` in the topbar (≥ 768 px; phones use the bottom bar `+`). Items 44 px on touch widths, 36 px on desktop. */
function CreateMenu({ entries, primary, path }: { entries: CreateEntry[]; primary: boolean; path: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant={primary ? "default" : "outline"} className="hidden md:inline-flex" />}>
        <PlusIcon aria-hidden data-icon="inline-start" />
        Buat
        <ChevronDownIcon aria-hidden data-icon="inline-end" className="size-3.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-56">
        <DropdownMenuGroup>
          {entries.map((e) => (
            <DropdownMenuItem key={e.to} render={<Link {...(linkTo(e.to) as { to: string })} />} onClick={() => onCreatePick(e, path)} className="min-h-11 md:min-h-9">
              <e.icon aria-hidden /> {e.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Phone bar (visual 11 §2): Beranda · Kiriman · + · Tiket · Menu, labels always shown, every target the full 64 px
 * cell. Entries follow the role's menus; `+` opens the `+ Buat` list as a bottom sheet (one layer, DEC-260) and
 * `Menu` the sidebar Sheet. It steps aside while the on-screen keyboard is up (`data-kb`, set by the AdminShell).
 */
function BottomBar({ path, menus, creates, kiriman, tiket }: { path: string; menus: string[]; creates: CreateEntry[]; kiriman: number; tiket: number }) {
  const { setOpenMobile, openMobile } = useSidebar()
  const [createOpen, setCreateOpen] = useState(false)
  const section = sectionOf(path)
  const cells = [
    menus.includes("dashboard") ? <BottomLink key="beranda" to="/" label="Beranda" icon={HomeIcon} active={section === "dashboard"} /> : null,
    menus.includes("kiriman") ? <BottomLink key="kiriman" to="/kiriman" label="Kiriman" icon={TruckIcon} active={section === "kiriman"} badge={kiriman ? { count: kiriman, label: `${kiriman} perlu tindakan` } : undefined} /> : null,
    creates.length ? (
      <button key="buat" type="button" onClick={() => setCreateOpen(true)} aria-haspopup="dialog" aria-expanded={createOpen} className="group flex flex-col items-center justify-center gap-0.5 text-xs text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
        <span aria-hidden className={`flex size-9 items-center justify-center rounded-full transition-colors motion-reduce:transition-none ${primaryCta(path) ? "bg-primary text-primary-foreground group-hover:bg-primary/90 group-active:bg-primary/80" : "border-2 border-primary bg-card text-primary group-hover:bg-brand-tint/60 group-active:bg-brand-tint"}`}>
          <PlusIcon className="size-5" />
        </span>
        Buat
      </button>
    ) : null,
    menus.includes("kiriman") ? <BottomLink key="tiket" to="/tiket" label="Tiket" icon={TicketIcon} active={section === "tiket"} badge={tiket ? { count: tiket, label: `${tiket} perlu dibalas` } : undefined} /> : null,
    <button key="menu" type="button" onClick={() => setOpenMobile(true)} aria-expanded={openMobile} className={`flex flex-col items-center justify-center gap-0.5 text-xs transition-colors motion-reduce:transition-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${openMobile ? "font-medium text-primary" : "text-muted-foreground hover:text-slate-900 active:text-slate-950"}`}>
      <MenuIcon aria-hidden className="size-5" />
      Menu
    </button>,
  ].filter(Boolean)
  return (
    <>
      <nav aria-label="Navigasi utama" className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/80 bg-white pb-[env(safe-area-inset-bottom)] in-data-kb:hidden md:hidden">
        <div className="grid h-16" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
          {cells}
        </div>
      </nav>
      <Sheet open={createOpen} onOpenChange={setCreateOpen}>
        <SheetContent side="bottom" className="gap-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
          <SheetHeader className="pr-14 pb-2">
            <SheetTitle>Buat baru</SheetTitle>
            <SheetDescription className="sr-only">Pilih yang ingin dibuat.</SheetDescription>
          </SheetHeader>
          <ul className="flex flex-col px-2 pb-3">
            {creates.map((e) => (
              <li key={e.to}>
                <Link {...(linkTo(e.to) as { to: string })} onClick={() => { setCreateOpen(false); onCreatePick(e, path) }} className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-base text-slate-900 hover:bg-muted active:bg-slate-100 focus-visible:bg-muted focus-visible:outline-none">
                  <e.icon aria-hidden className="size-5 text-muted-foreground" />
                  {e.label}
                </Link>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  )
}

function BottomLink({ to, label, icon: Icon, active, badge }: { to: string; label: string; icon: typeof HomeIcon; active: boolean; badge?: { count: number; label: string } }) {
  return (
    <Link to={to} aria-current={active ? "page" : undefined} aria-label={badge ? `${label}, ${badge.label}` : undefined} className={`relative flex flex-col items-center justify-center gap-0.5 text-xs transition-colors motion-reduce:transition-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${active ? "font-medium text-primary" : "text-muted-foreground hover:text-slate-900 active:text-slate-950"}`}>
      <Icon aria-hidden className="size-5" />
      {label}
      {badge ? <span aria-hidden className="absolute top-1.5 right-[24%] grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-xs leading-none font-semibold text-white tabular-nums ring-2 ring-white">{badge.count > 99 ? "99+" : badge.count}</span> : null}
    </Link>
  )
}
