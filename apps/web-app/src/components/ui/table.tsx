"use client"

import * as React from "react"
import { cn } from "cn"

/**
 * The head stays in view while the page scrolls (DEC-368). A box that scrolls sideways would hold the head inside
 * itself, so only a table that fits its box (`data-fits`) gives up that scroll.
 */
function useFits() {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const box = ref.current
    const table = box?.firstElementChild
    if (!box || !table) return
    const ro = new ResizeObserver(() => box.toggleAttribute("data-fits", table.scrollWidth <= box.clientWidth))
    ro.observe(box)
    ro.observe(table)
    return () => ro.disconnect()
  }, [])
  return ref
}

function Table({ className, ...props }: React.ComponentProps<"table">) {
  const ref = useFits()
  return (
    <div
      ref={ref}
      data-slot="table-container"
      className="group/table relative w-full overflow-x-auto data-fits:overflow-visible"
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("bg-slate-50 group-data-fits/table:sticky group-data-fits/table:top-0 group-data-fits/table:z-20 group-data-fits/table:shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-b [&_tr]:hover:bg-transparent", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-row-hover has-aria-expanded:bg-row-hover data-[state=selected]:bg-brand-tint",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-3 text-left align-middle text-sm font-medium whitespace-nowrap text-slate-600 [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "h-12 px-3 py-2 align-middle text-sm whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
