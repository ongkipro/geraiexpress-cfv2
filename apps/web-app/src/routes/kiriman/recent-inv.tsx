import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"

/** Amber note for a parcel that may already have an INV. Opens in a new tab: the form on screen is not saved yet. */
export function RecentInvNote({ slug, children }: { slug: string | null; children?: ReactNode }) {
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-1 text-sm text-warn">
      {slug ? (
        <>
          <span>Sudah ada</span>
          <Link to="/kiriman/$slug" params={{ slug }} target="_blank" className="-my-3 inline-flex min-h-11 items-center font-semibold underline underline-offset-4 tabular-nums md:my-0 md:min-h-0">INV {slug.toUpperCase()}</Link>
          <span>untuk penerima ini dalam 24 jam terakhir.</span>
        </>
      ) : null}
      {children}
    </p>
  )
}
