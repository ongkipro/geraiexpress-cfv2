import { Link } from "@tanstack/react-router"
import { BookOpenIcon, ExternalLinkIcon, SearchIcon, TicketIcon } from "lucide-react"
import { LinkButton } from "../components/admin/link-button"
import { Button } from "../components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "../components/ui/dropdown-menu"
import { brandOrigin } from "../lib/brand-origin"
import { guideFor } from "../lib/guide-for"
import { supportLink, useSupport } from "../lib/support"
import type { Workspace } from "./workspace"

/** The WhatsApp mark in the colour of its row, as on the public site. */
const WhatsappIcon = () => (
  <svg aria-hidden viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
  </svg>
)

/** Mounted only while its menu is open, so the contact is read on first use and not on every page. */
export function SupportMenuItem({ tenant, className }: { tenant: Workspace["tenant"]; className?: string }) {
  const support = useSupport()
  const { href, ...rest } = supportLink(support, tenant)
  return (
    <DropdownMenuItem className={className} disabled={!support} render={<a href={support ? href : undefined} {...rest} />}>
      <WhatsappIcon /> {support && !support.whatsapp ? "Kirim Email" : "Chat WhatsApp"}
    </DropdownMenuItem>
  )
}

const row = "min-h-11 md:min-h-9"

/** DEC-402: `Panduan` with a book in the topbar from 768 px; the word stays visible, as an icon alone has to be guessed. The first row is the guide of the page that is open; phones use the menu sheet and the account menu. */
export function HelpMenu({ path, tab, tenant }: { path: string; tab?: string; tenant: Workspace["tenant"] }) {
  const guide = guideFor(path, tab)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="hidden rounded-lg px-2 text-slate-700 hover:bg-brand-tint hover:text-primary data-popup-open:bg-brand-tint data-popup-open:text-primary md:inline-flex" />}>
        <BookOpenIcon aria-hidden data-icon="inline-start" /> Panduan
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuItem className={row} render={<a href={`${brandOrigin()}/panduan${guide ? `/${guide}` : ""}`} target="_blank" rel="noopener noreferrer" />}>
            <BookOpenIcon aria-hidden /> <span className="flex-1">{guide ? "Panduan Halaman Ini" : "Panduan Bergambar"}</span>
            <ExternalLinkIcon aria-hidden className="size-3.5! text-muted-foreground" />
          </DropdownMenuItem>
          <DropdownMenuItem className={row} render={<Link to="/bantuan" />}>
            <SearchIcon aria-hidden /> Cari Panduan
          </DropdownMenuItem>
          <SupportMenuItem tenant={tenant} className={row} />
          <DropdownMenuItem className={row} render={<Link to="/tiket" />}>
            <TicketIcon aria-hidden /> Tiket Kendala Paket
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The same word and book in the menu sheet of a phone, where the topbar has no room for it. */
export function GuideSheetLink({ onClick }: { onClick: () => void }) {
  return (
    <LinkButton variant="outline" to="/bantuan" onClick={onClick} className="flex-1 md:hidden">
      <BookOpenIcon aria-hidden /> Panduan
    </LinkButton>
  )
}
