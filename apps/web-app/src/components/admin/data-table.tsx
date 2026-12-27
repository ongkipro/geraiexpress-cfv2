import { Fragment, type ReactNode } from "react"
import { cn } from "cn"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table"

// DataTableShell (DEC-236): one table vocabulary for both consoles. Desktop/tablet (≥ 768px) renders a shadcn `Table`
// with a muted 44px header; phones render the same rows as a stacked list (one accessible tree per viewport: the
// other is `hidden`, so assistive tech reads only the visible one). Numbers right-aligned with tabular figures.
export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: "left" | "right"
  /** Hide this column below `lg` (priority columns on tablets). */
  wide?: boolean
  /**
   * Free-text column (names, addresses, notes): wraps inside a bounded width so it cannot push the money and action
   * columns out of the card. Every other column stays on one line (volum-admin: nowrap cells, bounded text columns).
   */
  wrap?: boolean
  className?: string
}

export function bareEdgePadding<T>(index: number, columns: ReadonlyArray<Pick<Column<T>, "wide">>): string {
  const firstMdIdx = columns.findIndex((c) => !c.wide)
  const firstMd = firstMdIdx === -1 ? 0 : firstMdIdx
  let lastMd = columns.length - 1
  for (let i = columns.length - 1; i >= 0; i--) {
    if (!columns[i]?.wide) {
      lastMd = i
      break
    }
  }
  const firstLg = 0
  const lastLg = columns.length - 1
  const left =
    index === firstMd && index === firstLg
      ? "pl-5"
      : index === firstMd
        ? "md:pl-5 lg:pl-3"
        : index === firstLg
          ? "lg:pl-5"
          : ""
  const right =
    index === lastMd && index === lastLg
      ? "pr-5"
      : index === lastMd
        ? "md:pr-5 lg:pr-3"
        : index === lastLg
          ? "lg:pr-5"
          : ""
  return cn(left, right)
}

export function DataTableShell<T>({
  columns,
  rows,
  rowKey,
  caption,
  empty,
  mobile,
  toolbar,
  footer,
  className,
  bare,
  expanded,
  rowClassName,
}: {
  columns: Array<Column<T>>
  rows: T[]
  rowKey: (row: T) => string
  /** Accessible name of the table (visually hidden). */
  caption: string
  empty?: ReactNode
  /** Phone rendering of one row; defaults to label/value pairs of every column. */
  mobile?: (row: T) => ReactNode
  toolbar?: ReactNode
  footer?: ReactNode
  className?: string
  /** Inside a flush SectionCard: no own border/radius — the card is the frame. */
  bare?: boolean
  /** Content opened in place under one row; null for a closed row. */
  expanded?: (row: T) => ReactNode
  /** Optional class override for a highlighted/selected row (e.g. open side preview). */
  rowClassName?: (row: T) => string | undefined
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      {toolbar ? <div className={cn("flex flex-wrap items-center gap-2", bare && "px-4 pt-3 md:px-5")}>{toolbar}</div> : null}
      {rows.length === 0 ? (
        (empty ?? null)
      ) : (
        <>
          <div className={cn("hidden overflow-hidden md:block", !bare && "rounded-xl border border-slate-200 bg-white")}>
            <Table>
              <caption className="sr-only">{caption}</caption>
              <TableHeader>
                <TableRow className="border-slate-200/80 hover:bg-transparent">
                  {columns.map((c, i) => (
                    <TableHead key={c.key} className={cn(c.align === "right" && "text-right", c.wide && "hidden lg:table-cell", bare && bareEdgePadding(i, columns), c.className)}>
                      {c.header}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const more = expanded?.(r)
                  return (
                  <Fragment key={rowKey(r)}>
                  <TableRow className={cn("hover:bg-slate-50/80", rowClassName?.(r))}>
                    {columns.map((c, i) => (
                      <TableCell key={c.key} className={cn(c.align === "right" && "text-right tabular-nums", c.wide && "hidden lg:table-cell", c.wrap && "max-w-72 min-w-36 break-words whitespace-normal", bare && bareEdgePadding(i, columns), c.className)}>
                        {c.cell(r)}
                      </TableCell>
                    ))}
                  </TableRow>
                  {more ? <TableRow className="bg-slate-50/50 hover:bg-slate-50/50"><TableCell colSpan={columns.length} className="p-0 whitespace-normal">{more}</TableCell></TableRow> : null}
                  </Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <ul className={cn("flex flex-col divide-y divide-slate-100 md:hidden", !bare && "rounded-xl border border-slate-200 bg-white")} aria-label={caption}>
            {rows.map((r) => (
              <li key={rowKey(r)} className="px-4 py-3">
                {mobile ? (
                  mobile(r)
                ) : (
                  <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                    {columns.map((c) => (
                      <div key={c.key} className="contents">
                        <dt className="text-xs text-muted-foreground">{c.header}</dt>
                        <dd className={cn("min-w-0 break-words", c.align === "right" && "tabular-nums")}>{c.cell(r)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {expanded?.(r)}
              </li>
            ))}
          </ul>
        </>
      )}
      {footer ? <div className={cn("flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground", bare && "px-4 pb-4 md:px-5")}>{footer}</div> : null}
    </div>
  )
}
