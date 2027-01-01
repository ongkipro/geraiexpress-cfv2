import { forwardRef, Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps, type ForwardedRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react"
import { Link, useLinkProps, useLocation, useNavigate } from "@tanstack/react-router"
import { normalizeSlug } from "@gx/domain/slug"
import { ArrowUpRightIcon, ChevronDownIcon, ChevronRightIcon, CornerDownLeftIcon, GlobeIcon, BookOpenIcon, Loader2Icon, LogOutIcon, Maximize2Icon, Minimize2Icon, SearchIcon, UserIcon, XIcon } from "lucide-react"
import { applyShellWide, applyTextSize, SHELL_WIDE_EVENT, storedShellWide, storedTextSize, syncShellWideDom, TEXT_SIZE_EVENT, TEXT_SIZES, type TextSize } from "../../shell/workspace"
import { BrandWordmark } from "../brand-wordmark"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "../ui/breadcrumb"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar"
import { TooltipProvider } from "../ui/tooltip"
import { Toaster } from "../ui/sonner"
import { cn } from "cn"
import { useIsMobile } from "../../hooks/use-mobile"
import { useKeyboardFlag } from "../../hooks/use-visual-viewport"
import { useShellScrollKeys } from "../../hooks/use-shell-scroll-keys"

// Unified admin shell (DEC-236, DEC-239 — AdsBookCMS / TokoPhi / dashboard-01 surface model). White 256px sidebar
// (48/56px icon rail; a Sheet below 768px) with the brand, an optional quick-action row, grouped menus and a compact
// status card; a white 64px topbar with trigger + breadcrumb (navigation only — the page owns its h1), a ⌘K command
// pill, page actions and the account chip (profile, text size, help, Keluar) on the right; content on a #F6F7F9 canvas.

export interface ShellNavItem {
  key: string
  to: string
  label: string
  icon: typeof UserIcon
  active: boolean
  /** Numeric badge (count) or a node (e.g. a warning icon); both carry their own accessible label. */
  badge?: { content: ReactNode; label: string } | null
  children?: Array<{ to: string; label: string; active: boolean; onReselect?: () => void }>
  /** DEC-243: start expanded on every load (primary counter tools), still collapsible by the chevron. */
  defaultOpen?: boolean
}

/**
 * Menu targets may carry a query (`/kiriman?tab=pickup`, DEC-241 sub-trees over tabbed pages). TanStack `Link`
 * wants `{ to, search }`, so split once here; every shell link (tree, breadcrumb, ⌘K) goes through it.
 */
export function linkTo(target: string): { to: string; search?: Record<string, string> } {
  const [to, qs] = target.split("?", 2)
  return qs ? { to: to!, search: Object.fromEntries(new URLSearchParams(qs)) } : { to: to! }
}

/**
 * Shell link: a router link whose `aria-current` is ours. TanStack `Link` marks `/kiriman` active on
 * `/kiriman?tab=retur` (prefix path + subset search) and stamps `aria-current="page"` after every prop, which would
 * announce two current pages in a sub-tree; the shell computes the current entry itself (query-aware, DEC-241).
 * `search` passes the router's own values on: from a string, `terbit=1` would come back as `terbit="1"`.
 */
export const NavLink = forwardRef<HTMLAnchorElement, Omit<ComponentProps<"a">, "href" | "target"> & { target: string; search?: Record<string, unknown> }>(function NavLink({ target, "aria-current": current, ...rest }, ref) {
  const props = useLinkProps({ ...(linkTo(target) as { to: string }), ...rest }, ref as ForwardedRef<Element>)
  return <a {...props} aria-current={current} data-status={undefined} />
})

export interface ShellNavGroup {
  label: string
  items: ShellNavItem[]
}

export interface Crumb {
  label: string
  to?: string
}

/** One ⌘K command: a page to open (or an action). `keywords` widen matching (e.g. "resi awb"). */
export interface ShellCommand {
  label: string
  description?: string
  group: string
  to: string
  keywords?: string
  icon?: typeof UserIcon
  /** Colour of the icon tile: blue for menus, green for money, violet for records found by the search. */
  tone?: "primary" | "safe" | "violet"
  /** Short state at the right end of the row. */
  note?: string
}

export function AdminShell({
  brand,
  navLabel,
  groups,
  quickActions,
  sidebarStatus,
  user,
  crumbs,
  commands,
  searchPlaceholder = "Cari menu, INV, resi, atau HP…",
  find,
  toolbar,
  children,
  bottomBar,
}: {
  brand: ReactNode
  navLabel: string
  groups: ShellNavGroup[]
  /** dashboard-01 `NavMain` quick-create row under the brand (hidden on the icon rail). */
  quickActions?: ReactNode
  /** Compact operational status card at the sidebar foot. */
  sidebarStatus?: ReactNode
  user: NavUserProps
  crumbs: Crumb[]
  commands: ShellCommand[]
  searchPlaceholder?: string
  /** Records that match what is typed (Gerai: shipments), listed after the menus. */
  find?: (q: string) => Promise<ShellCommand[]>
  toolbar?: ReactNode
  children: ReactNode
  /** Optional phone bottom bar (Gerai navigation, DEC-276); the main area reserves its height plus the safe area. */
  bottomBar?: ReactNode
}) {
  const phone = useIsMobile()
  useKeyboardFlag(phone)
  const pane = useRef<HTMLDivElement>(null)
  useShellScrollKeys(pane)
  const [searchOpen, setSearchOpen] = useState(false)
  // One search session (query and active row) shared by the desktop dialog and the phone page, so crossing 768 px keeps
  // it; one way to close. Phones: the page behind keeps its state (hidden, not unmounted) and its scroll position.
  const pageScroll = useRef(0)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchBar = useRef<HTMLButtonElement>(null)
  const phoneSearch = searchOpen && phone
  const search = useCommandSearch(commands, find, () => closeSearch(false))
  function openSearch() {
    pageScroll.current = window.scrollY
    setSearchOpen(true)
  }
  /**
   * `cancel`: Batal / Esc / ⌘K — back to the page as it was (scroll, and focus on whichever Cari button is visible),
   * also when the width crossed 768 px while searching (codex R2). Otherwise a navigation took over.
   */
  function closeSearch(cancel: boolean) {
    setSearchOpen(false)
    search.reset()
    if (cancel) {
      requestAnimationFrame(() => {
        window.scrollTo(0, pageScroll.current)
        const visible = [searchBar.current, searchButton.current].find((b) => b && b.offsetParent !== null)
        visible?.focus({ preventScroll: true })
      })
    }
  }
  // Switching between the dialog and the phone page starts at the first row, which each view shows at its top, so Enter
  // never opens a row the new view has not scrolled to (codex R6). The query stays.
  const [seenPhone, setSeenPhone] = useState(phone)
  if (phone !== seenPhone) {
    setSeenPhone(phone)
    search.setCursor(0)
  }
  // Any navigation (a header link, the account menu, a result) ends the search so the new page is never hidden.
  const href = useLocation({ select: (l) => l.href })
  const [seenHref, setSeenHref] = useState(href)
  if (href !== seenHref) {
    setSeenHref(href)
    if (searchOpen) {
      setSearchOpen(false)
      search.reset()
    }
  }
  const [wide, setWide] = useState<boolean>(storedShellWide)
  const updateWide = (next: boolean) => {
    setWide(next)
    applyShellWide(next)
  }
  useEffect(() => syncShellWideDom(wide), [wide])
  // iOS keeps `position: fixed` bars on the layout viewport, so with the on-screen keyboard open the bottom navigation
  // and a page's commit bar float over the form in the middle of the screen (owner, iPhone, 2026-12-09). `data-kb`
  // marks "keyboard open" (the visual viewport is much shorter than the window); `index.css` hides those bars then.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const sync = () => root.toggleAttribute("data-kb", window.innerHeight - vv.height * vv.scale > 150)
    sync()
    vv.addEventListener("resize", sync)
    return () => {
      vv.removeEventListener("resize", sync)
      root.removeAttribute("data-kb")
    }
  }, [])
  useEffect(() => {
    const onSync = (e: Event) => {
      const next = Boolean((e as CustomEvent<boolean>).detail)
      setWide(next)
    }
    window.addEventListener(SHELL_WIDE_EVENT, onSync)
    return () => window.removeEventListener(SHELL_WIDE_EVENT, onSync)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key?.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        // Another dialog owns the screen (and the focus): the shortcut waits until it closes (codex R4).
        if (!searchOpen && document.querySelector('[role="dialog"],[role="alertdialog"]')) return
        if (searchOpen) closeSearch(true)
        else openSearch()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  })
  return (
    <TooltipProvider>
      <SidebarProvider
        // Visual 07 §1.2: 768–1023 px starts on the 56 px icon rail; the trigger and Ctrl+B still open it.
        // lazy: read once on load — a window resized across 1024 px keeps its state until the next load.
        defaultOpen={window.matchMedia("(min-width: 1024px)").matches}
        className="flex-col bg-sidebar"
        // A link opened while the phone search is up (header, account menu, sidebar) ends it — also one to the page
        // already open, which changes no URL (codex R2). React events reach here from portalled menus too.
        onClickCapture={(e) => {
          const t = e.target as HTMLElement
          if (phoneSearch && t.closest("a[href]:not([target=_blank])") && !t.closest("[data-phone-search]")) closeSearch(false)
        }}
      >
        {/* DEC-277 inset shell (volum-admin) in the colours of DEC-365: the sidebar on the blue rail, the page one rounded
            panel in the paler canvas; page content keeps `--shell-max-w` (1440 px default, none in SSR wide mode).
            DEC-368: from 768 px the frame, sidebar and topbar never move; only `data-shell-scroll` scrolls. Phones keep
            the document scroll (the browser bars fold away and iOS keeps its own scrolling) under the sticky topbar. */}
        <div data-admin-shell data-shell-frame className="flex w-full flex-1 bg-sidebar md:h-dvh md:flex-none md:overflow-hidden">
          <Sidebar collapsible="icon" variant="inset" mobileDescription={navLabel}>
            <SidebarHeader className="gap-1.5 px-3 pt-[5px] pb-0.5 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:pb-2">
              {brand}
              {quickActions ? <div className="group-data-[collapsible=icon]:hidden">{quickActions}</div> : null}
            </SidebarHeader>
            <SidebarContent className="px-1 group-data-[collapsible=icon]:px-0 [scrollbar-color:rgb(203_213_225)_transparent]! [&::-webkit-scrollbar-thumb]:bg-slate-300!">
              <SidebarNav label={navLabel} groups={groups} href={href} />
            </SidebarContent>
            {sidebarStatus ? <SidebarFooter className="px-3 py-2 group-data-[collapsible=icon]:hidden">{sidebarStatus}</SidebarFooter> : null}
          </Sidebar>
          <SidebarInset className="min-w-0 border-sidebar-border bg-canvas md:overflow-hidden md:border md:shadow-none">
            {/* From 1024 px the search is a field where the header itself is 44rem or wider. Large text beside the open
                sidebar leaves less: the header then stays as on a tablet, with the search as an icon button. */}
            <header className="@container sticky top-(--vv-top,0px) z-30 h-14 w-full shrink-0 border-b border-slate-200 bg-white/95 backdrop-blur md:static md:rounded-t-xl md:bg-white">
              <div
                data-shell-topbar-inner
                className="flex h-full w-full items-center gap-2 px-2 md:px-4 lg:@[44rem]:grid lg:@[44rem]:grid-cols-[minmax(max-content,1fr)_minmax(0,340px)_max-content] lg:@[44rem]:gap-3 xl:px-4"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <SidebarTrigger className="size-11 rounded-lg text-slate-500 hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong md:size-9" />
                  <span aria-hidden className="hidden h-4 w-px shrink-0 bg-slate-200 md:block" />
                  <SiteBreadcrumb crumbs={crumbs} />
                </div>
                <button
                  type="button"
                  ref={searchBar}
                  data-shell-search
                  onClick={openSearch}
                  className="group hidden h-9 w-full items-center overflow-hidden gap-2.5 rounded-lg border border-slate-200/90 bg-slate-50/80 px-3 text-left text-sm text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors hover:border-primary/40 hover:bg-brand-tint/60 hover:text-primary active:bg-brand-tint focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none lg:@[44rem]:flex"
                >
                  <SearchIcon aria-hidden className="size-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate">{searchPlaceholder}</span>
                  <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-xs font-medium text-slate-500">{shortcutLabel()}</kbd>
                </button>
                <div className="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-1 md:gap-1.5 lg:@[44rem]:ml-0">
                  <button
                    ref={searchButton}
                    type="button"
                    onClick={() => (phoneSearch ? closeSearch(true) : openSearch())}
                    aria-label={searchPlaceholder.replace(/…$/, "")}
                    aria-expanded={phone ? phoneSearch : undefined}
                    aria-controls={phoneSearch ? "phone-search" : undefined}
                    className="grid size-11 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:size-9 lg:@[44rem]:hidden"
                  >
                    <SearchIcon aria-hidden className="size-[18px]" />
                  </button>
                  {toolbar}
                  {/* Visible only above 1440 px where centered vs wide mode actually changes width; also in AccountMenu. */}
                  <button
                    type="button"
                    data-shell-wide-toggle
                    aria-pressed={wide}
                    aria-label="Mode lebar penuh"
                    title={wide ? "Kembali ke lebar standar (1440px)" : "Aktifkan mode lebar penuh"}
                    onClick={() => updateWide(!wide)}
                    className={cn(
                      "hidden size-9 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none min-[1441px]:inline-flex",
                      wide ? "bg-brand-tint text-primary hover:bg-brand-tint-strong/70 active:bg-brand-tint-strong" : "text-slate-500 hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong",
                    )}
                  >
                    {wide ? <Minimize2Icon aria-hidden className="size-4" /> : <Maximize2Icon aria-hidden className="size-4" />}
                  </button>
                  <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-slate-200/80 sm:block" />
                  <AccountMenu {...user} wide={wide} onWideChange={updateWide} />
                </div>
              </div>
            </header>
            {phoneSearch ? <PhoneSearch search={search} placeholder={searchPlaceholder} onCancel={() => closeSearch(true)} /> : null}
            <div ref={pane} data-shell-scroll className="relative flex min-w-0 flex-1 flex-col md:min-h-0 md:overflow-y-auto md:overscroll-contain" hidden={phoneSearch}>
            <main className={cn("mx-auto w-full max-w-(--shell-max-w) min-w-0 flex-1 px-4 pt-5 pb-8 md:px-6 md:pt-6 xl:px-8", bottomBar && "pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8")}>{children}</main>
            </div>
            {phoneSearch ? null : bottomBar}
          </SidebarInset>
        </div>
      </SidebarProvider>
      <CommandPalette open={searchOpen && !phone} onOpenChange={(o) => (o ? openSearch() : closeSearch(true))} search={search} placeholder={searchPlaceholder} />
      <Toaster position="bottom-center" />
    </TooltipProvider>
  )
}

/** The menu can be taller than the window: the current entry stays in sight, and only the menu scrolls for it. */
function SidebarNav({ label, groups, href }: { label: string; groups: ShellNavGroup[]; href: string }) {
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const show = () => {
      const box = nav.current?.parentElement
      const at = nav.current?.querySelector('[aria-current="page"]')
      if (!box || !at) return
      const b = box.getBoundingClientRect()
      const a = at.getBoundingClientRect()
      if (a.top < b.top) box.scrollTop -= b.top - a.top + 8
      else if (a.bottom > b.bottom) box.scrollTop += a.bottom - b.bottom + 8
    }
    show()
    // Again when a submenu that opened for this page has its full height.
    const t = window.setTimeout(show, 250)
    return () => window.clearTimeout(t)
  }, [href])
  return (
    <nav ref={nav} aria-label={label}>
      {groups.map((g) => (
        <SidebarGroup key={g.label} className="py-1">
          <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
          <SidebarMenu className="gap-0.5 group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:pl-[calc(0.5rem+1px)]">
            {g.items.map((n) => (
              <NavItem key={n.key} item={n} />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </nav>
  )
}

/** Work waits behind this tile: the count itself has no room on the icon rail. */
const RailDot = () => <span aria-hidden className="absolute top-1.5 right-1.5 hidden size-2 rounded-full bg-primary ring-2 ring-sidebar group-data-active/menu-button:bg-white group-data-active/menu-button:ring-primary group-data-[collapsible=icon]:block group-data-[collapsible=icon]:opacity-100!" />

function NavItem({ item: n }: { item: ShellNavItem }) {
  const { isMobile, setOpenMobile, state } = useSidebar()
  const close = () => isMobile && setOpenMobile(false)
  // DEC-237: a menu with children is a collapsible tree (sidebar-07); it opens when the section is active and the
  // chevron toggles it without navigating. Without children: a plain link.
  const [open, setOpen] = useState(n.defaultOpen ?? n.active)
  // Entering the section opens the tree (state adjusted during render, not in an effect).
  const [wasActive, setWasActive] = useState(n.active)
  if (n.active !== wasActive) {
    setWasActive(n.active)
    if (n.active) setOpen(true)
  }
  const self = n.active && !n.children?.some((c) => c.active)
  const button = (
    <SidebarMenuButton
      isActive={n.active}
      tooltip={n.label}
      className="relative data-active:bg-primary data-active:text-white data-active:hover:bg-brand-deep data-active:hover:text-white data-active:active:bg-brand-deep data-active:active:text-white"
      render={<NavLink target={n.to} aria-current={self ? "page" : undefined} onClick={close} />}
    >
      {n.badge ? <RailDot /> : null}
      <n.icon aria-hidden />
      <span>{n.label}</span>
    </SidebarMenuButton>
  )
  if (!n.children?.length) {
    return (
      <SidebarMenuItem>
        {button}
        {n.badge ? <SidebarMenuBadge className="peer-data-active/menu-button:text-white" aria-label={n.badge.label}>{n.badge.content}</SidebarMenuBadge> : null}
      </SidebarMenuItem>
    )
  }
  // Collapsed tablet/desktop icon rail (volum-admin): open child routes in a right-side submenu flyout on click
  // so sub-views remain reachable in one tap without expanding the 74px rail.
  if (state === "collapsed" && !isMobile) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                isActive={n.active}
                tooltip={n.label}
                aria-label={n.badge ? `${n.label} (${n.badge.label})` : n.label}
                className="relative overflow-visible data-active:bg-primary data-active:text-white data-active:hover:bg-brand-deep data-active:hover:text-white data-active:active:bg-brand-deep data-active:active:text-white"
              />
            }
          >
            {n.badge ? <RailDot /> : null}
            <n.icon aria-hidden />
            <span className="sr-only">{n.label}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8} className="min-w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                <span>{n.label}</span>
                {n.badge ? <span className="rounded-full bg-brand-tint px-1.5 py-0.5 text-xs font-semibold text-primary tabular-nums">{n.badge.content}</span> : null}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {n.children.map((c) => (
                <DropdownMenuItem
                  key={c.to}
                  render={<NavLink target={c.to} aria-current={c.active ? "page" : undefined} onClick={() => { if (c.active) c.onReselect?.() }} />}
                  className={cn(c.active && "bg-brand-tint font-medium text-primary")}
                >
                  <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", c.active ? "bg-primary" : "bg-slate-300")} />
                  <span>{c.label}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    )
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<SidebarMenuItem />}>
      {button}
      {n.badge ? <SidebarMenuBadge className="right-10 peer-data-active/menu-button:text-white md:right-7" aria-label={n.badge.label}>{n.badge.content}</SidebarMenuBadge> : null}
      <CollapsibleTrigger
        render={
          <SidebarMenuAction className="top-0! right-0 w-11 text-slate-400 peer-data-active/menu-button:text-white peer-data-active/menu-button:hover:bg-white/20 peer-data-active/menu-button:hover:text-white data-panel-open:rotate-90 md:top-1! md:right-1 md:w-7" aria-label={`${open ? "Tutup" : "Buka"} submenu ${n.label}`}>
            <ChevronRightIcon aria-hidden />
          </SidebarMenuAction>
        }
      />
      <CollapsibleContent>
        <SidebarMenuSub className="mr-0 gap-0.5 py-1">
          {n.children.map((c) => (
            <SidebarMenuSubItem key={c.to}>
              <SidebarMenuSubButton isActive={c.active} className="group/sub" render={<NavLink target={c.to} aria-current={c.active ? "page" : undefined} onClick={() => { close(); if (c.active) c.onReselect?.() }} />}>
                <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full transition-colors", c.active ? "bg-primary" : "bg-slate-300 group-hover/sub:bg-slate-400")} />
                <span>{c.label}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** `⌘K` on Apple devices, `Ctrl K` elsewhere (the shortcut accepts both). */
function shortcutLabel() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘K" : "Ctrl K"
}

/** Section → page breadcrumb (navigation, not a title): muted parents, the current page darker, 14px. */
function SiteBreadcrumb({ crumbs }: { crumbs: Crumb[] }) {
  const last = crumbs.at(-1)
  return (
    <Breadcrumb className="min-w-0 shrink" aria-label="Lokasi halaman">
      <BreadcrumbList className="flex-nowrap gap-1 text-sm sm:gap-1.5">
        {/* Item and separator are sibling <li>s (DEC-243): a separator nested inside an item is invalid HTML. */}
        {crumbs.slice(0, -1).map((c) => (
          <Fragment key={c.label}>
            <BreadcrumbItem className="hidden min-w-0 shrink whitespace-nowrap 2xl:inline-flex [&>*]:truncate">
              {c.to ? <BreadcrumbLink className="text-muted-foreground hover:text-slate-900 active:text-slate-950" render={<NavLink target={c.to} />}>{c.label}</BreadcrumbLink> : <span className="text-muted-foreground">{c.label}</span>}
            </BreadcrumbItem>
            <BreadcrumbSeparator className="hidden 2xl:inline-flex" />
          </Fragment>
        ))}
        {/* The page name keeps its width; parents show from 2xl only (below it they shrank to a letter; the sidebar marks the section). */}
        {last ? (
          <BreadcrumbItem className="min-w-0 md:shrink-0">
            <BreadcrumbPage className="min-w-0 font-medium break-words text-slate-900 max-md:line-clamp-2 max-md:leading-tight md:whitespace-nowrap">{last.label}</BreadcrumbPage>
          </BreadcrumbItem>
        ) : null}
      </BreadcrumbList>
    </Breadcrumb>
  )
}

// The last menus opened from the search. Menu addresses only, never what was typed: counters share a computer.
const RECENT_KEY = "gx_search_recent"
function readRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 3) : []
  } catch {
    return []
  }
}
function saveRecent(to: string): string[] {
  const next = [to, ...readRecent().filter((x) => x !== to)].slice(0, 3)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // Private mode: the list lasts until the page closes.
  }
  return next
}

/** Filter as you type; a tracking-looking query adds `Lacak … di Cek Resi`. Shared by the dialog and the phone page. */
function useCommandSearch(commands: ShellCommand[], find: ((q: string) => Promise<ShellCommand[]>) | undefined, onDone: () => void) {
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const [cursor, setCursor] = useState(0)
  const [recent, setRecent] = useState<string[]>(readRecent)
  const term = q.trim()
  const asks = Boolean(find) && term.length >= 3
  const [found, setFound] = useState<{ q: string; items: ShellCommand[] }>({ q: "", items: [] })
  const finding = asks && found.q !== term
  useEffect(() => {
    if (!asks || !find) return
    let alive = true
    const t = setTimeout(() => {
      // A failed look-up leaves the menus and `Lacak … di Cek Resi`, which reports the error itself.
      find(term).catch(() => []).then((items) => { if (alive) setFound({ q: term, items }) })
    }, 250)
    return () => {
      clearTimeout(t)
      alive = false
    }
  }, [asks, find, term])
  const results = useMemo(() => {
    const raw = q.trim()
    const t = raw.toLowerCase()
    const matched = t ? commands.filter((c) => `${c.label} ${c.description ?? ""} ${c.keywords ?? ""} ${c.group}`.toLowerCase().includes(t)) : [...recent.flatMap((to) => commands.find((c) => c.to === to) ?? []).map((c) => ({ ...c, group: "Terakhir dibuka" })), ...commands]
    const records = asks && found.q === raw ? found.items : []
    const hasTrack = commands.some((c) => c.to === "/kasir/cek-resi")
    const looksLikeTracking = raw.length >= 4 && !/\s{2,}/.test(raw) && (/\d/.test(raw) || /^inv\s+\S+/i.test(raw))
    // An INV number opens its Detail Kiriman directly (Stripe-style ID jump); Cek Resi stays as the next choice.
    const slug = hasTrack ? normalizeSlug(raw) : null
    const open: ShellCommand[] = slug ? [{ label: `Buka INV ${slug.toUpperCase()}`, description: "Detail Kiriman", group: "Lacak Cepat", to: `/kiriman/${slug}`, icon: ArrowUpRightIcon }] : []
    if (hasTrack && (looksLikeTracking || slug)) {
      return [
        ...open,
        ...matched,
        ...records.filter((r) => r.to !== open[0]?.to),
        { label: `Lacak “${raw}” di Cek Resi`, description: "Cari nomor INV, resi kurir, atau HP penerima", group: "Lacak Cepat", to: `/kasir/cek-resi?q=${encodeURIComponent(raw)}`, icon: SearchIcon },
      ]
    }
    return [...matched, ...records]
  }, [q, commands, recent, asks, found])
  const reset = () => {
    setQ("")
    setCursor(0)
  }
  const go = (c: ShellCommand | undefined) => {
    if (!c) return
    if (commands.some((x) => x.to === c.to)) setRecent(saveRecent(c.to))
    reset()
    onDone()
    void navigate(linkTo(c.to) as { to: string })
  }
  const inputProps = {
    value: q,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      setQ(e.target.value)
      setCursor(0)
      // The first row is active again: bring it back into view, or Enter could open a row hidden above (codex R5).
      document.getElementById("cmdk-0")?.scrollIntoView({ block: "nearest" })
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        // Only the arrows scroll the list (the active row stays in view); a hover never moves rows under the pointer.
        const next = e.key === "ArrowDown" ? Math.min(cursor + 1, results.length - 1) : Math.max(cursor - 1, 0)
        setCursor(next)
        document.getElementById(`cmdk-${next}`)?.scrollIntoView({ block: "nearest" })
      } else if (e.key === "Enter") {
        e.preventDefault()
        go(results[cursor])
      }
    },
    role: "combobox" as const,
    "aria-expanded": true,
    "aria-controls": "cmdk-list",
    "aria-activedescendant": results[cursor] ? `cmdk-${cursor}` : undefined,
    "aria-label": "Cari menu atau tugas",
    "aria-autocomplete": "list" as const,
  }
  return { results, finding, cursor, setCursor, go, reset, inputProps, clear: () => { reset(); document.querySelector<HTMLInputElement>("[data-search-input]")?.focus() }, typed: q !== "" }
}

type CommandSearch = ReturnType<typeof useCommandSearch>
const SEARCH_TILE = { primary: "bg-brand-tint text-primary", safe: "bg-safe-bg text-safe", violet: "bg-violet-bg text-violet" }
const SEARCH_TILE_ON = { primary: "bg-primary text-white", safe: "bg-safe text-white", violet: "bg-violet text-white" }

function CommandResults({ search, className }: { search: CommandSearch; className?: string }) {
  const { results, finding, cursor, setCursor, go } = search
  const groups = [...new Set(results.map((r) => r.group))]
  let index = -1
  return (
    <div className={className}>
      <p role="status" className={results.length === 0 ? "px-3 py-10 text-center text-sm text-muted-foreground" : "sr-only"}>
        {finding ? "Mencari…" : results.length === 0 ? "Tidak ada yang cocok." : `${results.length} hasil`}
      </p>
      <div id="cmdk-list" role="listbox" aria-label="Hasil">
      {groups.map((g) => (
        <div key={g} role="group" aria-label={g} className="mb-1">
          <p className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted-foreground">{g}</p>
          {results
            .filter((r) => r.group === g)
            .map((c) => {
              index++
              const i = index
              const Icon = c.icon
              return (
                <div
                  key={`${c.group}-${c.to}-${c.label}`}
                  id={`cmdk-${i}`}
                  role="option"
                  aria-selected={i === cursor}
                  onMouseMove={() => setCursor(i)}
                  onClick={() => go(c)}
                  className={cn("flex min-h-11 scroll-mt-36 scroll-mb-4 md:scroll-m-0 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 active:bg-brand-tint-strong", i === cursor && "bg-brand-tint")}
                >
                  {Icon ? <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-lg transition-colors", i === cursor ? SEARCH_TILE_ON[c.tone ?? "primary"] : SEARCH_TILE[c.tone ?? "primary"])}><Icon className="size-4" /></span> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium break-words text-slate-900 md:truncate md:text-sm">{c.label}</span>
                    {c.description ? <span className="block text-sm break-words text-muted-foreground md:truncate md:text-xs">{c.description}</span> : null}
                  </span>
                  {c.note ? <span className="shrink-0 text-xs text-muted-foreground">{c.note}</span> : null}
                  {i === cursor ? <CornerDownLeftIcon aria-hidden className="size-3.5 text-slate-400 max-md:hidden" /> : null}
                </div>
              )
            })}
        </div>
      ))}
      </div>
    </div>
  )
}

/** Desktop ⌘K palette (AdsBookCMS pattern on base-nova Dialog): arrows + Enter, Esc closes. */
function CommandPalette({ open, onOpenChange, search, placeholder }: { open: boolean; onOpenChange: (o: boolean) => void; search: CommandSearch; placeholder: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[10vh] flex h-[min(36rem,76dvh)] translate-y-0 flex-col gap-0 overflow-hidden rounded-xl p-0 shadow-2xl sm:max-w-2xl sm:pb-0" showCloseButton={false}>
        <DialogTitle className="sr-only">Cari menu</DialogTitle>
        <DialogDescription className="sr-only">Ketik nama menu atau tugas, lalu tekan Enter.</DialogDescription>
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200/70 px-4">
          {search.finding ? <Loader2Icon aria-hidden className="size-5 shrink-0 animate-spin text-primary" /> : <SearchIcon aria-hidden className="size-5 shrink-0 text-primary" />}
          <input autoFocus data-search-input {...search.inputProps} placeholder={placeholder} className="h-14 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground" />
          {search.typed ? (
            <button type="button" aria-label="Hapus pencarian" onClick={search.clear} className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-brand-tint hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
              <XIcon aria-hidden className="size-4" />
            </button>
          ) : null}
        </div>
        <CommandResults search={search} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2" />
        <div className="flex items-center justify-between border-t border-slate-200/70 bg-slate-50 px-4 py-2.5 text-xs text-muted-foreground">
          <span>↑↓ pilih · Enter buka</span>
          <span>Esc tutup</span>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Phones (DEC-260, TASK-727): search is a page, not a layer. It takes the place of the page content under the header —
 * the document scrolls as usual, nothing is `fixed`, so iOS cannot scroll a page behind it. The field sticks under the
 * header, and both follow the visual viewport while the keyboard is open; `Batal` (or Esc) brings the page back where it was.
 */
function PhoneSearch({ search, placeholder, onCancel }: { search: CommandSearch; placeholder: string; onCancel: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    ref.current?.focus({ preventScroll: true })
    // iOS does not shrink the layout viewport for the keyboard: it pans the visual viewport instead, which carries a
    // `sticky` header and this field off the top of the screen (owner, iPhone, 2026-12-09). `--vv-top` moves both down
    // by the pan so they stay at the top of what is visible.
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const sync = () => root.style.setProperty("--vv-top", `${Math.max(0, Math.round(vv.offsetTop))}px`)
    sync()
    vv.addEventListener("scroll", sync)
    vv.addEventListener("resize", sync)
    return () => {
      vv.removeEventListener("scroll", sync)
      vv.removeEventListener("resize", sync)
      root.style.removeProperty("--vv-top")
    }
  }, [])
  return (
    <section
      id="phone-search"
      aria-label="Cari menu"
      data-phone-search
      className="w-full min-w-0 flex-1 pb-8"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          onCancel()
        }
      }}
    >
      <div className="sticky top-[calc(3.5rem+var(--vv-top,0px))] z-20 flex items-center gap-2 border-b border-slate-200/80 bg-white px-3 py-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={ref}
            data-search-input
            type="search"
            enterKeyHint="go"
            {...search.inputProps}
            placeholder={placeholder}
            className="gx-field h-11 w-full rounded-lg pr-3 pl-9 text-base outline-none placeholder:text-muted-foreground"
          />
        </div>
        <Button type="button" variant="ghost" className="h-11 shrink-0 px-3 text-base" onClick={onCancel}>
          Batal
        </Button>
      </div>
      <CommandResults search={search} className="px-2 pt-1" />
    </section>
  )
}

export interface NavUserProps {
  name: string
  email: string
  role: string
  /** Extra status line (e.g. TOTP active on Super Admin). */
  status?: ReactNode
  onLogout: () => void
  profileTo?: string
  /** The name of the page behind `profileTo`. */
  profileLabel?: string
  helpHref?: string
  /** A row after `Panduan`, mounted only while the menu is open. */
  helpExtra?: ReactNode
  /** DEC-244: public pages opened in a new tab (Gerai: `Halaman Publik Gerai`). The console has none (DEC-246). */
  externalLinks?: Array<{ label: string; sublabel?: string; href: string; icon?: typeof UserIcon }>
  /**
   * Phones only (DEC-260): the header keeps four items (menu, title, search, avatar), so page links that sit as icons in
   * the desktop header (notifications, operational status) move into this menu; `attention` puts a dot on the avatar.
   */
  phoneLinks?: Array<{ label: string; to: string; icon: typeof UserIcon; badge?: string | null; badgeLabel?: string }>
  attention?: boolean
  /** Breakpoint from which the chip shows name + role (DEC-243/244: the console's busier right track waits for 2xl). */
  labelFrom?: "xl" | "2xl"
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?"

/** Top-right account chip (AdsBookCMS / TokoPhi): avatar + name/role; menu with profile, text size, wide mode, help and Keluar. */
export function AccountMenu({ name, email, role, status, onLogout, profileTo, profileLabel = "Profil Saya", helpHref, helpExtra, externalLinks, phoneLinks, attention = false, labelFrom = "xl", wide = false, onWideChange }: NavUserProps & { wide?: boolean; onWideChange?: (wide: boolean) => void }) {
  const [textSize, setTextSize] = useState<TextSize>(storedTextSize)
  useEffect(() => applyTextSize(textSize), [textSize])
  useEffect(() => {
    const onSync = (e: Event) => {
      const next = (e as CustomEvent<TextSize>).detail
      if (next && next !== textSize) setTextSize(next)
    }
    window.addEventListener(TEXT_SIZE_EVENT, onSync)
    return () => window.removeEventListener(TEXT_SIZE_EVENT, onSync)
  }, [textSize])
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn("flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent py-0.5 pr-1 pl-1 text-slate-600 transition-colors hover:border-primary/40 hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none data-popup-open:border-primary/40 data-popup-open:bg-brand-tint md:min-h-9 md:min-w-0", labelFrom === "2xl" ? "2xl:pr-2" : "xl:pr-2")}
      >
        <span aria-hidden className="relative grid size-8 place-items-center rounded-full bg-slate-900 text-xs font-semibold text-white md:size-7">
          {initials(name)}
          {attention ? <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-warn ring-2 ring-white md:hidden" /> : null}
        </span>
        {/* The accessible name; the attention part only where the dot shows (phones, DEC-260). */}
        <span className="sr-only">Menu akun</span>
        {attention ? <span className="sr-only md:hidden">, ada yang perlu dilihat</span> : null}
        {/* Name + role only at normal text size: with Ukuran Teks enlarged (root rem 18/20 px) the labelled chip no
            longer fits beside the fixed-width search (Sol R2 DEC-243), so the chip stays avatar-only. */}
        <span aria-hidden className={cn("hidden min-w-0 flex-col text-left leading-tight in-data-text:hidden!", labelFrom === "2xl" ? "2xl:flex" : "xl:flex")}>
          <span className="max-w-32 truncate text-xs font-semibold text-slate-900">{name}</span>
          <span className="text-xs text-slate-500">{role}</span>
        </span>
        <ChevronDownIcon aria-hidden className={cn("hidden size-3.5 text-slate-400 in-data-text:hidden!", labelFrom === "2xl" ? "2xl:block" : "xl:block")} />
      </DropdownMenuTrigger>
      {/* Phones: 20 px icons beside the 16 px labels, so each icon sits on the centre of its first text line. */}
      <DropdownMenuContent align="end" sideOffset={8} className="w-72 max-md:[&_[role^=menuitem]>svg]:size-5">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5 py-2">
            <span className="truncate text-sm font-semibold text-slate-900">{name}</span>
            <span className="truncate text-xs text-muted-foreground">{email}</span>
            {/* `Pemilik · Gerai Berkah Jaya`: the role is the stronger word, the gerai name follows in muted text. */}
            <span className="text-xs text-muted-foreground">
              <span className="font-semibold text-slate-700">{role.split(" · ")[0]}</span>
              {role.includes(" · ") ? ` · ${role.split(" · ").slice(1).join(" · ")}` : null}
              {status ? <> · {status}</> : null}
            </span>
          </DropdownMenuLabel>
          {/* First: whoever is stuck looks here (DEC-402). */}
          {helpHref ? (
            <DropdownMenuItem render={<a href={helpHref} target="_blank" rel="noopener noreferrer" />}>
              <BookOpenIcon aria-hidden /> <span className="flex-1">Panduan</span>
              <ArrowUpRightIcon aria-hidden className="size-3.5! text-muted-foreground" />
              <span className="sr-only">(buka di tab baru)</span>
            </DropdownMenuItem>
          ) : null}
          {helpExtra}
          {externalLinks?.map((l) => {
            const Icon = l.icon ?? GlobeIcon
            return (
              <DropdownMenuItem key={l.href} render={<a href={l.href} target="_blank" rel="noreferrer" />} className="items-start">
                <Icon aria-hidden className="mt-0.5" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{l.label}</span>
                  {l.sublabel ? <span className="truncate text-xs text-muted-foreground">{l.sublabel}</span> : null}
                </span>
                <ArrowUpRightIcon aria-hidden className="mt-1 size-3.5! text-muted-foreground" />
                <span className="sr-only">(buka di tab baru)</span>
              </DropdownMenuItem>
            )
          })}
          {phoneLinks?.map((l) => (
            <DropdownMenuItem key={l.to} render={<Link to={l.to} />} className="md:hidden">
              <l.icon aria-hidden /> <span className="flex-1">{l.label}</span>
              {l.badge ? (
                <span className="rounded-full bg-warn px-1.5 text-xs font-semibold text-white tabular-nums">
                  <span aria-hidden>{l.badge}</span>
                  <span className="sr-only">, {l.badgeLabel ?? l.badge}</span>
                </span>
              ) : null}
            </DropdownMenuItem>
          ))}
          {profileTo ? (
            <DropdownMenuItem render={<Link to={profileTo} />}>
              <UserIcon aria-hidden /> {profileLabel}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs">Ukuran Teks</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={textSize} onValueChange={(v) => setTextSize(v as TextSize)}>
            {TEXT_SIZES.map((t) => (
              <DropdownMenuRadioItem key={t.id} value={t.id}>
                {t.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {onWideChange ? (
          <>
            <DropdownMenuSeparator className="hidden min-[1441px]:block" />
            <DropdownMenuGroup className="hidden min-[1441px]:block">
              <DropdownMenuLabel className="text-xs">Lebar Tampilan</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={wide ? "lebar" : "standar"} onValueChange={(v) => onWideChange(v === "lebar")}>
                <DropdownMenuRadioItem value="standar">Standar (1440px)</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="lebar">Lebar Penuh</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onLogout}>
          <LogOutIcon aria-hidden /> Keluar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Sidebar brand: wordmark + subtitle for the platform console; rounded-xl mark + name for white-label gerai workspaces. */
export function ShellBrand({
  title,
  subtitle,
  mark,
  logoSrc,
  squareLogo = false,
  wordmark = false,
  collapsedLogoSrc,
}: {
  title: string
  subtitle: ReactNode
  mark: string
  logoSrc?: string
  squareLogo?: boolean
  /** Platform console: renders the canonical outlined GeraiExpress wordmark when expanded and the square lettermark on the icon rail. */
  wordmark?: boolean
  collapsedLogoSrc?: string
}) {
  if (wordmark) {
    return (
      <div className="flex h-12 items-center gap-2.5 px-1 group-data-[collapsible=icon]:pr-0 group-data-[collapsible=icon]:pl-[calc(0.5rem+1px)]">
        <img
          src={collapsedLogoSrc ?? "/favicon.svg"}
          alt=""
          aria-hidden
          className="hidden size-10 shrink-0 rounded-xl group-data-[collapsible=icon]:block"
        />
        <div className="flex min-w-0 flex-col gap-0.5 leading-tight group-data-[collapsible=icon]:hidden">
          <BrandWordmark tone="light" className="block h-[19px] w-auto self-start" />
          <span className="sr-only">{title}</span>
          <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="flex h-12 items-center gap-2.5 px-1 group-data-[collapsible=icon]:pr-0 group-data-[collapsible=icon]:pl-[calc(0.5rem+1px)]">
      {/* Gerai workspace: the tenant's own 1:1 uploaded icon/logo or initial monogram (white-label, DEC-202). */}
      {logoSrc ? (
        squareLogo ? (
          <img src={logoSrc} alt="" aria-hidden className="size-9 shrink-0 rounded-xl border border-slate-200/80 bg-white object-cover group-data-[collapsible=icon]:size-10" />
        ) : (
          <img src={logoSrc} alt="" aria-hidden className="h-7 w-auto shrink-0 group-data-[collapsible=icon]:h-5" />
        )
      ) : (
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground group-data-[collapsible=icon]:size-10">
          {mark}
        </span>
      )}
      <div className="flex min-w-0 flex-col leading-tight group-data-[collapsible=icon]:hidden">
        <span className="truncate text-sm font-semibold tracking-tight text-slate-950">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
      </div>
    </div>
  )
}

/** Compact status card for the sidebar foot: label/value rows with a status dot each. */
export function SidebarStatusCard({ title, rows, link }: { title: string; rows: Array<{ label: string; value: ReactNode; tone: "safe" | "warn" | "muted" }>; link?: { to: string; label: string } }) {
  const { isMobile, setOpenMobile } = useSidebar()
  return (
    <div className="border-t border-sidebar-border px-2 pt-3">
      <div className={cn("flex items-center justify-between gap-2 md:mb-1.5", !link && "mb-1.5")}>
        <p className="text-xs font-medium text-muted-foreground">{title}</p>
        {link ? (
          <Link to={link.to} onClick={() => isMobile && setOpenMobile(false)} className="inline-flex min-h-11 items-center text-xs font-medium text-primary underline-offset-4 transition-colors hover:underline active:opacity-80 md:min-h-6">
            {link.label}
          </Link>
        ) : null}
      </div>
      {/* The phone sheet keeps the title and `Lihat status`: the rows covered the last menus (DEC-373). */}
      <ul className={cn("flex flex-col gap-1", link && "max-md:hidden")}>
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">{r.label}</span>
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-700">
              <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", r.tone === "safe" ? "bg-safe" : r.tone === "warn" ? "bg-warn" : "bg-slate-400")} />
              <span className="truncate">{r.value}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
