import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { flushSync } from "react-dom"
import { CheckCircle2, ChevronDown, Loader2, MapPin, Search, X } from "lucide-react"
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, useComboboxAnchor } from "./ui/combobox"
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { InputGroupAddon } from "./ui/input-group"
import { api, ApiError } from "../lib/api"
import { useIsMobile } from "../hooks/use-mobile"

// Mengantar area search (KV-cached server side, TASK-206). The value is only set by choosing a row from the results.
export interface Area {
  id: string
  label: string
  postalCode: string | null
  subdistrict?: string | null
  district?: string | null
  city?: string | null
  province?: string | null
  /** The search that returned this area; the server looks the id up in the same search (registration). */
  q?: string
}

const ACRONYMS = new Set(["DKI", "DI", "DIY", "NTB", "NTT", "NAD"])
export function formatPlace(raw: string | null | undefined): string {
  const s = (raw ?? "").trim()
  if (!s || s !== s.toUpperCase()) return s
  return s
    .split(/\s+/)
    .map((w) => (ACRONYMS.has(w.replace(/[^A-Z]/g, "")) ? w : w.toLowerCase().replace(/(^|[-/(])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())))
    .join(" ")
}

function splitLabel(a: Area): { primary: string; secondary: string } {
  if (a.subdistrict && a.district) {
    return {
      primary: `${formatPlace(a.subdistrict)}, ${formatPlace(a.district)}`,
      secondary: [formatPlace(a.city), formatPlace(a.province)].filter(Boolean).join(", "),
    }
  }
  const parts = a.label.split(",").map((p) => formatPlace(p)).filter(Boolean)
  if (parts.length >= 3) return { primary: parts.slice(0, 2).join(", "), secondary: parts.slice(2).join(", ") }
  return { primary: formatPlace(a.label), secondary: "" }
}

/** Extract district/subdistrict metadata even when an Area only carries a comma-separated `label`. */
function partsOf(a: Area): { subdistrict: string; district: string; city: string; province: string } {
  if (a.subdistrict || a.district) {
    return {
      subdistrict: formatPlace(a.subdistrict),
      district: formatPlace(a.district),
      city: formatPlace(a.city),
      province: formatPlace(a.province),
    }
  }
  const p = a.label.split(",").map((x) => formatPlace(x)).filter(Boolean)
  if (p.length >= 4) return { subdistrict: p[0]!, district: p[1]!, city: p[2]!, province: p.slice(3).join(", ") }
  if (p.length === 3) return { subdistrict: p[0]!, district: p[1]!, city: p[2]!, province: "" }
  if (p.length === 2) return { subdistrict: p[0]!, district: p[1]!, city: "", province: "" }
  return { subdistrict: p[0] ?? "", district: p[0] ?? "", city: "", province: "" }
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ")

interface DistrictGroup {
  key: string
  district: string
  city: string
  province: string
  items: Area[]
}

function groupByDistrict(items: Area[]): DistrictGroup[] {
  const map = new Map<string, DistrictGroup>()
  for (const a of items) {
    const p = partsOf(a)
    const district = p.district || p.subdistrict
    const key = `${norm(district)}|${norm(p.city)}|${norm(p.province)}`
    let g = map.get(key)
    if (!g) {
      g = { key, district, city: p.city, province: p.province, items: [] }
      map.set(key, g)
    }
    if (!g.items.some((x) => x.id === a.id)) g.items.push(a)
  }
  return [...map.values()]
}

/** One line of the one-field search: a closed kecamatan, or one kelurahan (`head`: the first under its kecamatan). */
export type AreaLine = { kind: "kec"; g: DistrictGroup } | { kind: "kel"; a: Area; head: DistrictGroup | null }

/**
 * The provider answers with loose kelurahan. Here they stand under their kecamatan: the kecamatan that carries the typed
 * name first, then kecamatan of a typed city, then kelurahan that merely share the name. A single match is open; with
 * namesakes (three Sukodono in three kabupaten) each is one closed line until it is chosen (`opened`).
 */
export function areaLines(items: Area[], query: string, opened: ReadonlySet<string>): AreaLine[] {
  const q = norm(query)
  const tokens = q.split(" ").filter(Boolean)
  const rank = (g: DistrictGroup) => (norm(g.district) === q ? 0 : tokens.every((t) => norm(`${g.district} ${g.city} ${g.province}`).includes(t)) ? 1 : 2)
  const groups = groupByDistrict(items).map((g) => ({ g, r: rank(g) })).sort((a, b) => a.r - b.r)
  const onlyExact = groups.filter((x) => x.r === 0).length === 1
  return groups.flatMap(({ g, r }): AreaLine[] => {
    const open = groups.length === 1 || g.items.length === 1 || r === 2 || (r === 0 && onlyExact) || opened.has(g.key)
    return open ? g.items.map((a, i) => ({ kind: "kel", a, head: i === 0 ? g : null })) : [{ kind: "kec", g }]
  })
}

/** What the field shows once chosen; the kelurahan stands under it. */
function kecamatanText(a: Area): string {
  const p = partsOf(a)
  return p.district ? [`Kec. ${p.district}`, p.city].filter(Boolean).join(", ") : formatPlace(a.label)
}

/** The search text without what the field itself adds (`Kec. `, commas), so editing a chosen area still finds it. */
const areaQuery = (s: string) => s.replace(/^\s*kec(amatan|\.)\s*/i, "").replace(/,/g, " ").replace(/\s+/g, " ").trim()

/**
 * One async search field on the shadcn Combobox (Base UI, TASK-716): role=combobox + listbox/option semantics,
 * ↑/↓ highlight, Enter picks, Esc closes, all from the primitive. The caller owns the query, the results and what a
 * pick means; the combobox itself never holds a selected value (`value={null}`), and only typing changes the query,
 * so closing never rewrites or clears the text the operator typed.
 *
 * Phones (DEC-260, TASK-724): no layer at all. The results render in the page flow directly under the field (Base UI
 * `inline`), and on focus the field scrolls to just below the header so the results sit above the keyboard. The hint,
 * loading and not-found lines stay the field's own help text. Desktop keeps the anchored popup.
 */
function SearchCombo<T>({
  id,
  inputRef,
  items,
  open,
  onOpenChange,
  query,
  onType,
  onPick,
  itemKey,
  itemText,
  listLabel,
  placeholder,
  describedBy,
  invalid,
  start,
  end,
  onEmptyBackspace,
  back,
  openOnFocus = false,
  before,
  children,
}: {
  id: string
  inputRef: RefObject<HTMLInputElement | null>
  items: T[]
  open: boolean
  onOpenChange: (open: boolean) => void
  query: string
  onType: (q: string) => void
  /** Return `true` to keep the search open (a pick that drills into a narrower list, TASK-722). */
  onPick: (item: T) => boolean | void
  itemKey: (item: T) => string
  itemText: (item: T) => string
  listLabel: string
  placeholder?: string
  describedBy?: string
  invalid?: boolean
  start?: ReactNode
  end?: ReactNode
  /** Backspace in the empty field (leaves a drilled-in list). */
  onEmptyBackspace?: () => void
  /** A way back out of a drilled-in list inside the open list itself, for screen readers and keyboards (TASK-722). */
  back?: { label: string; onClick: () => void }
  /** Desktop too: focusing the field shows its list (a short choice list such as the kelurahan of one kecamatan). */
  openOnFocus?: boolean
  /** A heading above an item (its kecamatan); not an option, so arrows and Enter pass it by. */
  before?: (item: T) => ReactNode
  children: (item: T) => ReactNode
}) {
  // The popup lines up with the whole field (icons included), not only the bare <input>.
  const anchor = useComboboxAnchor()
  const wrap = useRef<HTMLDivElement>(null)
  // A drill-in pick keeps the list open: the close Base UI sends with that pick is ignored (either order).
  const stay = useRef(false)
  const phone = useIsMobile()
  const shown = open && items.length > 0
  // Once the keyboard has opened (iOS scrolls on its own first), bring the field just below the sticky header.
  const lift = useRef(0)
  const frame = useRef(0)
  function settle() {
    window.clearTimeout(lift.current)
    cancelAnimationFrame(frame.current)
  }
  useEffect(() => settle, [])
  function bringUp() {
    settle()
    // Instant, not smooth: a running scroll animation could not be cancelled by a focus move (codex R4).
    lift.current = window.setTimeout(() => anchor.current?.scrollIntoView({ block: "start" }), 250)
  }
  /** After each typed character: Base UI may reset the nearest scroll container (the sheet or page, when a short list
   *  does not scroll) as the results change; put the field back on the next frame, before the operator sees a jump. */
  function hold() {
    settle()
    frame.current = requestAnimationFrame(() => anchor.current?.scrollIntoView({ block: "start" }))
  }
  const list = (
    <>
      {/* Desktop only: there Base UI hides the chip from assistive tech while the popup is open. The phone list is
          inline, nothing is hidden, and the chip itself is the way back. */}
      {back && !phone ? (
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={back.onClick} className="sr-only focus:not-sr-only focus:m-2 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring">
          {back.label}
        </button>
      ) : null}
      {/* Phones: the list keeps its own (short) scroll box. Base UI resets the nearest scroll container to the top as the
          query changes; without one that would be the page or the contact sheet, pulling the field out of view. */}
      <ComboboxList aria-label={listLabel} className={phone ? "max-h-[min(22rem,45dvh)]" : undefined}>
        {(item: T) => (
          <Fragment key={itemKey(item)}>
            {before?.(item)}
            <ComboboxItem value={item} className="justify-between pr-2">
              {children(item)}
            </ComboboxItem>
          </Fragment>
        )}
      </ComboboxList>
    </>
  )
  return (
    <Combobox
      items={items}
      filter={null}
      value={null}
      inline={phone}
      onValueChange={(v) => {
        if (v == null) return
        if (onPick(v as T) === true) {
          stay.current = true
          queueMicrotask(() => (stay.current = false))
          return
        }
        // A final pick on a phone also drops the keyboard: the next step is usually a different field.
        if (phone) inputRef.current?.blur()
      }}
      inputValue={query}
      onInputValueChange={(v, d) => {
        if (d.reason !== "input-change") return
        onType(v)
        if (phone) hold()
      }}
      open={shown}
      onOpenChange={(o) => {
        if (!o && stay.current) return
        onOpenChange(o)
      }}
      itemToStringLabel={(v) => itemText(v as T)}
      autoHighlight
    >
      {/* While no popup is mounted Base UI has nothing to dismiss: drop the open intent when focus leaves, or results
          arriving after a Tab would open under a field the operator already left. On phones the in-flow list is inside
          this wrapper, so focus moving into it is not "leaving". */}
      <div
        ref={wrap}
        className="contents"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !(e.relatedTarget as HTMLElement | null)?.closest?.("[data-slot=combobox-content]")) {
            // Leaving the field cancels a pending lift, so the next field the operator tapped is not scrolled away (R3).
            settle()
            if (phone || !shown) onOpenChange(false)
          }
        }}
      >
        <div
          ref={anchor}
          className={phone ? "scroll-mt-20" : undefined}
          onFocus={
            phone
              ? () => {
                  bringUp()
                  // Coming back to a field that still holds a search shows its results again (the old sheet did too).
                  if (items.length > 0) onOpenChange(true)
                }
              : openOnFocus
                ? () => {
                    if (items.length > 0) onOpenChange(true)
                  }
                : undefined
          }
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !query && onEmptyBackspace) {
              // The key leaves the drilled-in list; it must not also delete a letter of the restored search.
              e.preventDefault()
              onEmptyBackspace()
            } else if (e.key === "Escape" && phone && shown && !e.nativeEvent.isComposing) {
              // Inline mode has no dismiss handler of its own: the key closes only the list and stops here, so a contact
              // sheet around the field stays open with what was typed (codex R1).
              e.preventDefault()
              e.stopPropagation()
              onOpenChange(false)
            } else if (e.key === "Escape" && !shown) onOpenChange(false)
          }}
          // The inline list has no popup to open: ↓ brings back results closed by Escape (the desktop contract). Capture
          // phase: the primitive handles the key on the input first.
          onKeyDownCapture={(e) => {
            if (e.key === "ArrowDown" && phone && !shown && items.length > 0) {
              onOpenChange(true)
              // The list mounts on the next render; replay the key then so ↓ also highlights the first result.
              requestAnimationFrame(() => inputRef.current?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })))
            }
          }}
        >
          <ComboboxInput
            ref={inputRef}
            id={id}
            showTrigger={false}
            placeholder={placeholder}
            autoComplete="off"
            aria-describedby={describedBy}
            aria-invalid={invalid ? true : undefined}
            // Inline mode reports "expanded" whenever the root is inline; say whether the in-flow list is there.
            {...(phone ? { "aria-expanded": shown } : {})}
          >
            {start ? <InputGroupAddon align="inline-start">{start}</InputGroupAddon> : null}
            {end ? <InputGroupAddon align="inline-end">{end}</InputGroupAddon> : null}
          </ComboboxInput>
        </div>
        {phone ? (
          shown ? (
            <div data-search-inline className="mt-1.5 rounded-lg border border-border bg-popover text-popover-foreground">
              {list}
            </div>
          ) : null
        ) : (
          <ComboboxContent anchor={anchor}>{list}</ComboboxContent>
        )}
      </div>
    </Combobox>
  )
}

const Spinner = () => <Loader2 aria-hidden className="size-4 animate-spin text-muted-foreground" />

/** Icon button inside the field: 44 px on phones (DEC-239), 32 px on desk; keeps focus in the input. */
function FieldIconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      aria-label={label}
      className="-mr-1 grid size-11 place-items-center rounded-md text-muted-foreground hover:text-foreground md:size-8"
    >
      {children}
    </button>
  )
}

function AreaRow({ primary, secondary, trailing, pin = true }: { primary: string; secondary?: string; trailing?: ReactNode; pin?: boolean }) {
  return (
    <>
      <span className="flex min-w-0 items-start gap-2">
        {pin ? <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : null}
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-foreground">{primary}</span>
          {secondary ? <span className="truncate text-xs text-muted-foreground">{secondary}</span> : null}
        </span>
      </span>
      {trailing}
    </>
  )
}

const postal = (code: string | null | undefined) => (code ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{code}</span> : null)

export function AreaPicker({ label, value, onChange, error, endpoint = "/areas" }: { label: string; value: Area | null; onChange: (a: Area | null) => void; error?: string; endpoint?: string }) {
  const [query, setQuery] = useState(value ? kecamatanText(value) : "")
  const [prevValueId, setPrevValueId] = useState<string | null>(value?.id ?? null)
  const [res, setRes] = useState<{ q: string; items: Area[]; err: string | null }>({ q: "", items: [], err: null })
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()

  // Sync external selection changes (e.g. picking a recipient or clearing destination) into the input box.
  const valueId = value?.id ?? null
  if (valueId !== prevValueId) {
    setPrevValueId(valueId)
    setQuery(value ? kecamatanText(value) : "")
    setOpen(false)
  }

  const trimmed = areaQuery(query)
  const activeSearch = !value && trimmed.length >= 3
  const [opened, setOpened] = useState<{ q: string; keys: ReadonlySet<string> }>({ q: "", keys: new Set() })
  const lines = useMemo(() => (activeSearch && res.q === trimmed ? areaLines(res.items, trimmed, opened.q === trimmed ? opened.keys : new Set()) : []), [activeSearch, res, trimmed, opened])
  const loading = activeSearch && res.q !== trimmed
  const searched = activeSearch && res.q === trimmed
  const fetchError = activeSearch && res.q === trimmed ? res.err : null

  useEffect(() => {
    if (!activeSearch) return
    let alive = true
    const t = setTimeout(() => {
      api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(trimmed)}`)
        .then((r) => {
          if (alive) setRes({ q: trimmed, items: r.items, err: null })
        })
        .catch((err) => {
          if (alive) setRes({ q: trimmed, items: [], err: err instanceof ApiError ? err.body.message : "Pencarian wilayah gagal. Coba lagi." })
        })
    }, 300)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [activeSearch, trimmed, endpoint])

  function choose(a: Area) {
    setPrevValueId(a.id)
    onChange(a)
    setQuery(kecamatanText(a))
    setOpen(false)
  }

  /** A closed kecamatan opens in place and the search goes on in it (`true` keeps the list). */
  function pick(l: AreaLine): boolean | void {
    if (l.kind === "kel") return choose(l.a)
    setOpened((o) => ({ q: trimmed, keys: new Set([...(o.q === trimmed ? o.keys : []), l.g.key]) }))
    return true
  }

  function clear() {
    setPrevValueId(null)
    onChange(null)
    setQuery("")
    setOpen(false)
    inputRef.current?.focus()
  }

  return (
    <Field data-invalid={error || fetchError ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <SearchCombo
        id={id}
        inputRef={inputRef}
        items={value ? [] : lines}
        open={open}
        onOpenChange={setOpen}
        query={query}
        onType={(q) => {
          setQuery(q)
          setOpen(true)
          if (value) {
            setPrevValueId(null)
            onChange(null)
          }
        }}
        onPick={pick}
        itemKey={(l) => (l.kind === "kec" ? `kec:${l.g.key}` : l.a.id)}
        itemText={(l) => (l.kind === "kec" ? `Kec. ${l.g.district}` : kecamatanText(l.a))}
        listLabel="Hasil pencarian wilayah"
        describedBy={`${id}-help`}
        invalid={!!(error || fetchError)}
        placeholder="Kecamatan, kelurahan, atau kode pos"
        start={<Search aria-hidden className="size-4" />}
        before={(l) =>
          l.kind === "kel" && l.head ? (
            <div aria-hidden className="sticky -top-1 z-10 -mx-1 flex min-w-0 items-baseline gap-1.5 bg-brand-tint px-3 py-1.5 text-xs">
              <span className="shrink-0 font-semibold text-slate-950">Kec. {l.head.district}</span>
              <span className="min-w-0 truncate text-slate-600">{placeOf(l.head)}</span>
            </div>
          ) : null
        }
        end={loading ? <Spinner /> : value || query ? <FieldIconButton label="Hapus pilihan wilayah" onClick={clear}><X className="size-4" /></FieldIconButton> : null}
      >
        {(l) => {
          if (l.kind === "kec") return <AreaRow primary={`Kec. ${l.g.district}`} secondary={placeOf(l.g)} trailing={<span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">{l.g.items.length} kelurahan <ChevronDown aria-hidden className="size-3.5" /></span>} />
          const p = partsOf(l.a)
          return (
            <>
              <span className="flex min-w-0 items-center gap-2.5 pl-1.5">
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary/40" />
                <span className="truncate text-foreground">{p.subdistrict || p.district}</span>
                <span className="sr-only">, Kec. {p.district}, {p.city}</span>
              </span>
              {postal(l.a.postalCode)}
            </>
          )
        }}
      </SearchCombo>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : fetchError ? (
        <FieldError>{fetchError}</FieldError>
      ) : value ? (
        <p id={`${id}-help`} className="flex items-start gap-1.5 text-sm leading-5 text-safe">
          <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{chosenHelp(value)}</span>
        </p>
      ) : loading || (searched && lines.length === 0) ? (
        <FieldDescription id={`${id}-help`}>{loading ? "Mencari wilayah…" : "Wilayah tidak ditemukan. Coba ejaan lain atau kode pos."}</FieldDescription>
      ) : (
        <FieldDescription id={`${id}-help`}>{lines.length > 0 ? "Pilih kecamatan atau kelurahan." : "Ketik minimal 3 huruf."}</FieldDescription>
      )}
    </Field>
  )
}

const placeOf = (p: { city: string; province: string }) => [p.city, p.province].filter(Boolean).join(", ")

/** "Kelurahan Tebet Barat · DKI Jakarta · 12810" */
function chosenHelp(a: Area): string {
  const p = partsOf(a)
  return [p.subdistrict && p.subdistrict !== p.district ? `Kelurahan ${p.subdistrict}` : "", p.province, a.postalCode].filter(Boolean).join(" · ") || formatPlace(a.label)
}

/** A search result: a kecamatan with several kelurahan (drills in) or one exact area. */
type AreaHit = { kind: "group"; g: DistrictGroup } | { kind: "area"; a: Area }

/** "Panjunan, Sukodono, Sidoarjo": what the single field shows once an area is chosen. */
function chosenText(a: Area): string {
  return [splitLabel(a).primary, partsOf(a).city].filter(Boolean).join(", ")
}

/**
 * One area field for contact, profile and sign-up forms (TASK-722; replaces the Kecamatan → Kelurahan → Kode pos trio).
 * 1. Typing a kecamatan lists it once per district + city (namesakes such as Sukodono stay distinct); a kode pos or a
 *    kecamatan with a single kelurahan lists exact areas.
 * 2. Picking a kecamatan keeps the search open: the kecamatan becomes a chip inside the field and every kelurahan of it
 *    is listed (typing narrows them). The chip's ✕ or Backspace on an empty field goes back to the kecamatan results.
 * 3. Picking a kelurahan is the choice: the field shows it and the kode pos is filled from it, shown as text; the
 *    kode pos becomes an input only when the area has none, the operator asks to change it, or it failed validation.
 */
export function PreciseAreaPicker({
  label,
  value,
  postalCode,
  onChange,
  onPostalCodeChange,
  error,
  postalError,
  endpoint = "/areas",
  optional = false,
  split = false,
}: {
  label: string
  value: Area | null
  postalCode: string
  onChange: (a: Area | null) => void
  onPostalCodeChange: (zip: string) => void
  error?: string
  postalError?: string
  endpoint?: string
  optional?: boolean
  /**
   * TASK-741 (pickup address): two fields — `label` searches kecamatan only; once one is chosen a `Kelurahan / desa`
   * field lists its kelurahan with kode pos and opens by itself. The kelurahan is always picked by the operator, so a
   * pickup never lands on a whole kecamatan.
   */
  split?: boolean
}) {
  const initParts = value ? partsOf(value) : null
  const [district, setDistrict] = useState<{ district: string; city: string; province: string } | null>(
    initParts?.district ? { district: initParts.district, city: initParts.city, province: initParts.province } : null,
  )
  const [kecQuery, setKecQuery] = useState("")
  const [kelQuery, setKelQuery] = useState("")
  const [prevValueId, setPrevValueId] = useState<string | null>(value?.id ?? null)
  // Phones: the chip is the way back out of a kecamatan (no hidden duplicate there), so it takes keyboard focus.
  const phone = useIsMobile()
  const [open, setOpen] = useState(false)
  // The kode pos input stays once shown (typed into, asked for, or a saved code without an area) until the area changes.
  const [editPostal, setEditPostal] = useState(!value && !!postalCode)
  const posRef = useRef<HTMLInputElement>(null)

  const [kecRes, setKecRes] = useState<{ q: string; items: Area[]; err: string | null }>({ q: "", items: [], err: null })
  const [kecRetry, setKecRetry] = useState(0)
  const [districtPool, setDistrictPool] = useState<{ key: string; fetchedKey: string; items: Area[]; err: string | null }>({ key: "", fetchedKey: "", items: [], err: null })
  const [kelRemote, setKelRemote] = useState<{ q: string; items: Area[]; err: string | null }>({ q: "", items: [], err: null })

  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const posId = useId()

  const valueId = value?.id ?? null
  if (valueId !== prevValueId) {
    setPrevValueId(valueId)
    setKelQuery("")
    setEditPostal(false)
    if (value) {
      const p = partsOf(value)
      setDistrict(p.district ? { district: p.district, city: p.city, province: p.province } : null)
    } else {
      // The parent cleared the area (e.g. `Batal` restores an empty form); in-picker edits clear `prevValueId` first.
      setDistrict(null)
      setKecQuery("")
      setOpen(false)
    }
  }

  const mode: "kec" | "kel" | "chosen" = value ? "chosen" : district ? "kel" : "kec"
  // The kelurahan list is live while choosing one, and (split) also after, so another kelurahan can be picked directly.
  const kelActive = mode === "kel" || (split && mode === "chosen" && !!district)
  const [kelOpen, setKelOpen] = useState(false)
  const kelRef = useRef<HTMLInputElement>(null)
  const kelId = useId()

  // ---- 1. Kecamatan / kelurahan / kode pos search ----
  const kecTrim = kecQuery.trim()
  const activeKecSearch = mode === "kec" && kecTrim.length >= 3
  const kecLoading = activeKecSearch && kecRes.q !== kecTrim
  const kecSearched = activeKecSearch && kecRes.q === kecTrim
  const kecFetchError = kecSearched ? kecRes.err : null
  const kecHits = useMemo<AreaHit[]>(() => {
    if (!activeKecSearch || kecRes.q !== kecTrim) return []
    // A kode pos names exact areas; a name may name a whole kecamatan.
    if (split) return groupByDistrict(kecRes.items).map((g) => ({ kind: "group", g }))
    if (/^\d+$/.test(kecTrim)) return kecRes.items.map((a) => ({ kind: "area", a }))
    return groupByDistrict(kecRes.items).map((g) => (g.items.length === 1 ? { kind: "area", a: g.items[0]! } : { kind: "group", g }))
  }, [activeKecSearch, kecRes, kecTrim, split])

  useEffect(() => {
    if (!activeKecSearch) return
    let alive = true
    const t = setTimeout(() => {
      api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(kecTrim)}`)
        .then((r) => {
          if (alive) setKecRes({ q: kecTrim, items: r.items.map((a) => ({ ...a, q: kecTrim })), err: null })
        })
        .catch((err) => {
          if (alive) setKecRes({ q: kecTrim, items: [], err: err instanceof ApiError ? err.body.message : "Pencarian wilayah gagal. Coba lagi." })
        })
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [activeKecSearch, kecTrim, endpoint, kecRetry])

  // ---- 2. Every kelurahan of the chosen kecamatan ----
  const districtKey = district ? `${norm(district.district)}|${norm(district.city)}|${norm(district.province)}` : ""
  /** A row belongs to the chosen kecamatan only when district, city and province agree (namesakes exist, e.g. Sukodono). */
  const inDistrict = (a: Area) => {
    if (!district) return true
    const p = partsOf(a)
    return (
      norm(p.district) === norm(district.district) &&
      (!district.city || norm(p.city) === norm(district.city)) &&
      (!district.province || norm(p.province) === norm(district.province))
    )
  }
  const districtQuery = district ? [district.district, district.city].filter(Boolean).join(" ").trim() : ""
  const districtLoading = kelActive && districtQuery.length >= 3 && districtPool.fetchedKey !== districtKey
  useEffect(() => {
    if (!kelActive || !districtKey || districtQuery.length < 3) return
    let alive = true
    api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(districtQuery)}`)
      .then((r) => {
        if (!alive) return
        const merged = r.items.filter(inDistrict).map((a) => ({ ...a, q: districtQuery }))
        setDistrictPool((cur) => {
          const seen = new Map<string, Area>()
          for (const a of cur.key === districtKey ? cur.items : []) seen.set(a.id, a)
          for (const a of merged) seen.set(a.id, a)
          return { key: districtKey, fetchedKey: districtKey, items: [...seen.values()], err: null }
        })
      })
      .catch((err) => {
        if (!alive) return
        setDistrictPool((cur) => ({ key: districtKey, fetchedKey: districtKey, items: cur.key === districtKey ? cur.items : [], err: err instanceof ApiError ? err.body.message : "Daftar kelurahan gagal dimuat. Periksa koneksi lalu ketik ulang." }))
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `inDistrict` reads `district`, already covered by `districtKey`
  }, [kelActive, districtKey, districtQuery, endpoint])

  // ---- 3. Narrow the kelurahan list; ask the server when the list has no match ----
  const kelTrim = kelQuery.trim()
  const poolItems = useMemo(() => (district && districtPool.key === districtKey ? districtPool.items : []), [district, districtPool, districtKey])
  const localKelMatches = useMemo(() => {
    if (!kelActive) return []
    if (!kelTrim) return poolItems
    const tokens = norm(kelTrim).split(" ").filter(Boolean)
    return poolItems.filter((a) => {
      const hay = `${norm(partsOf(a).subdistrict)} ${norm(a.label)} ${a.postalCode ?? ""}`
      return tokens.every((tk) => hay.includes(tk))
    })
  }, [kelActive, poolItems, kelTrim])

  const needRemoteKel = kelActive && kelTrim.length >= 3 && localKelMatches.length === 0
  const remoteKelQuery = district ? `${kelTrim} ${district.district}`.trim() : kelTrim
  // Results belong to one endpoint + kecamatan identity + query: a namesake kecamatan never inherits them.
  const remoteKelKey = `${endpoint}|${districtKey}|${remoteKelQuery}`
  const kelRemoteLoading = needRemoteKel && kelRemote.q !== remoteKelKey

  useEffect(() => {
    if (!needRemoteKel) return
    let alive = true
    const t = setTimeout(() => {
      api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(remoteKelQuery)}`)
        .then((r) => {
          if (alive) setKelRemote({ q: remoteKelKey, items: r.items.filter(inDistrict).map((a) => ({ ...a, q: remoteKelQuery })), err: null })
        })
        .catch((err) => {
          if (alive) setKelRemote({ q: remoteKelKey, items: [], err: err instanceof ApiError ? err.body.message : "Pencarian kelurahan gagal. Coba lagi." })
        })
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `inDistrict` reads `district`, already covered by `remoteKelKey`
  }, [needRemoteKel, remoteKelQuery, remoteKelKey, endpoint])

  const kelOptions = useMemo<AreaHit[]>(() => {
    if (!kelActive) return []
    const items = localKelMatches.length > 0 ? localKelMatches : needRemoteKel && kelRemote.q === remoteKelKey ? kelRemote.items : []
    return items.map((a) => ({ kind: "area", a }))
  }, [kelActive, localKelMatches, needRemoteKel, kelRemote, remoteKelKey])
  const kelFetchError =
    !kelActive ? null : needRemoteKel ? (kelRemote.q === remoteKelKey ? kelRemote.err : null) : districtPool.fetchedKey === districtKey && poolItems.length === 0 ? districtPool.err : null
  const kelLoading = (districtLoading && poolItems.length === 0) || kelRemoteLoading

  // ---- Choices ----
  function pickArea(a: Area) {
    const p = partsOf(a)
    setDistrict(p.district ? { district: p.district, city: p.city, province: p.province } : null)
    setKelQuery("")
    setPrevValueId(a.id)
    setEditPostal(false)
    onChange(a)
    onPostalCodeChange(a.postalCode ?? "")
    setOpen(false)
    setKelOpen(false)
  }

  /** Into a kecamatan: the search stays open on its kelurahan list (returns true so the field keeps focus). */
  function enterDistrict(g: DistrictGroup) {
    setDistrict({ district: g.district, city: g.city, province: g.province })
    setDistrictPool({ key: g.key, fetchedKey: "", items: g.items, err: null })
    setKelQuery("")
    setOpen(true)
    queueMicrotask(() => inputRef.current?.focus())
    return true
  }

  /** The chip's ✕ (or Backspace on an empty field): back to the kecamatan results of what was typed. */
  function leaveDistrict() {
    setDistrict(null)
    setKelQuery("")
    setOpen(true)
    inputRef.current?.focus()
  }

  function onType(q: string) {
    setOpen(true)
    if (mode === "chosen") {
      // Typing over a chosen area starts a new search; the old area and its kode pos never survive into it (R1).
      setPrevValueId(null)
      setDistrict(null)
      setKelQuery("")
      setKecQuery(q)
      setEditPostal(false)
      onChange(null)
      onPostalCodeChange("")
    } else if (mode === "kel") setKelQuery(q)
    else setKecQuery(q)
  }

  function clearKelFilter() {
    setKelQuery("")
    setOpen(true)
    inputRef.current?.focus()
  }

  /** Show the kode pos input and put the caret in it (the button that opened it is gone). */
  function openPostal() {
    flushSync(() => setEditPostal(true))
    posRef.current?.focus()
  }

  function clearAll() {
    setDistrict(null)
    setKecQuery("")
    setKelQuery("")
    setPrevValueId(null)
    setEditPostal(false)
    onChange(null)
    onPostalCodeChange("")
    setOpen(false)
    inputRef.current?.focus()
  }

  function retryKec() {
    // Same query again: drop the failed result so the search runs (and shows its spinner) once more.
    setKecRes({ q: "", items: [], err: null })
    setKecRetry((n) => n + 1)
    setOpen(true)
    inputRef.current?.focus()
  }

  const query = mode === "chosen" ? chosenText(value!) : mode === "kel" ? kelQuery : kecQuery
  const loading = mode === "kec" ? kecLoading : mode === "kel" ? kelLoading : false
  const fetchError = mode === "kec" ? kecFetchError : kelFetchError
  const invalid = !!(error || fetchError)
  const status =
    fetchError ??
    (mode === "kel"
      ? kelLoading
        ? "Memuat kelurahan…"
        : "Kelurahan tidak ditemukan. Coba ejaan lain atau kode pos."
      : kecLoading
        ? "Mencari wilayah…"
        : kecSearched
          ? "Wilayah tidak ditemukan. Coba ejaan lain atau kode pos."
          : "Ketik minimal 3 huruf nama kecamatan, kelurahan, atau kode pos.")
  // The kode pos is text once an area fills it; an input only when there is none, it is being changed, it differs from
  // the area's own code (a kept override), or it failed. A saved area without its own code shows the saved code as text.
  const postalInput = editPostal || !!postalError || (value ? !postalCode || (!!value.postalCode && postalCode !== value.postalCode) : false)

  if (split) {
    /** A kecamatan is chosen: its kelurahan field opens on its list (no automatic pick, even for one kelurahan). */
    const chooseDistrict = (g: DistrictGroup) => {
      setDistrict({ district: g.district, city: g.city, province: g.province })
      setDistrictPool({ key: g.key, fetchedKey: "", items: g.items, err: null })
      setKelQuery("")
      setOpen(false)
      setKelOpen(true)
      queueMicrotask(() => kelRef.current?.focus())
    }
    const typeKec = (q: string) => {
      if (district || value) {
        // A new kecamatan search drops the old kecamatan, kelurahan and kode pos together.
        setPrevValueId(null)
        setDistrict(null)
        setKelQuery("")
        setEditPostal(false)
        if (value) {
          onChange(null)
          onPostalCodeChange("")
        }
      }
      setKecQuery(q)
      setOpen(true)
    }
    const typeKel = (q: string) => {
      if (value) {
        setPrevValueId(null)
        setEditPostal(false)
        onChange(null)
        onPostalCodeChange("")
      }
      setKelQuery(q)
      setKelOpen(true)
    }
    const kecText = district ? [`Kec. ${district.district}`, district.city].filter(Boolean).join(", ") : kecQuery
    const kecError = kecFetchError ?? (error && !district ? error : null)
    const areaHelp = district?.province ? `Provinsi ${district.province}` : value ? null : "Pilih kelurahan di bawah."
    const kelError = kelFetchError ?? (error && district ? error : null)
    const kelStatus = kelLoading ? "Memuat kelurahan…" : kelOptions.length === 0 ? "Kelurahan tidak ditemukan. Coba ejaan lain." : null
    return (
      <div className="flex flex-col gap-3.5">
        <Field data-invalid={kecError ? true : undefined}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <SearchCombo<AreaHit>
            id={id}
            inputRef={inputRef}
            items={district ? [] : kecHits}
            open={open}
            onOpenChange={setOpen}
            query={kecText}
            onType={typeKec}
            onPick={(h) => (h.kind === "group" ? chooseDistrict(h.g) : undefined)}
            itemKey={(h) => (h.kind === "group" ? `g:${h.g.key}` : h.a.id)}
            itemText={(h) => (h.kind === "group" ? `Kec. ${h.g.district}` : splitLabel(h.a).primary)}
            listLabel="Hasil pencarian kecamatan"
            placeholder="Ketik nama kecamatan"
            describedBy={kecError || !district || areaHelp ? `${id}-help` : undefined}
            invalid={!!kecError}
            start={<Search aria-hidden className="size-4" />}
            end={
              kecLoading ? (
                <Spinner />
              ) : district || kecQuery ? (
                <FieldIconButton label={district ? "Ganti kecamatan" : "Hapus pencarian kecamatan"} onClick={district ? clearAll : () => typeKec("")}>
                  <X className="size-4" />
                </FieldIconButton>
              ) : null
            }
          >
            {(h) => (h.kind === "group" ? <AreaRow primary={`Kec. ${h.g.district}`} secondary={[h.g.city, h.g.province].filter(Boolean).join(", ")} /> : null)}
          </SearchCombo>
          {kecError ? (
            <FieldError id={`${id}-help`} className="flex flex-wrap items-center gap-x-2">
              <span>{kecError}</span>
              {kecFetchError ? (
                <button type="button" className="min-h-11 font-semibold underline underline-offset-2 md:min-h-0" onClick={retryKec}>
                  Coba lagi
                </button>
              ) : null}
            </FieldError>
          ) : district ? (
            areaHelp ? <FieldDescription id={`${id}-help`}>{areaHelp}</FieldDescription> : null
          ) : (
            <FieldDescription id={`${id}-help`}>
              {kecLoading ? "Mencari kecamatan…" : kecSearched && kecHits.length === 0 ? "Kecamatan tidak ditemukan. Coba ejaan lain." : "Ketik minimal 3 huruf nama kecamatan, lalu pilih dari daftar."}
            </FieldDescription>
          )}
        </Field>
        {district ? (
          <Field data-invalid={kelError ? true : undefined}>
            <FieldLabel htmlFor={kelId}>Kelurahan / desa</FieldLabel>
            <SearchCombo<AreaHit>
              id={kelId}
              inputRef={kelRef}
              items={kelOptions}
              open={kelOpen}
              onOpenChange={setKelOpen}
              query={value ? partsOf(value).subdistrict || formatPlace(value.label) : kelQuery}
              onType={typeKel}
              onPick={(h) => (h.kind === "area" ? pickArea(h.a) : undefined)}
              itemKey={(h) => (h.kind === "group" ? `g:${h.g.key}` : h.a.id)}
              itemText={(h) => (h.kind === "group" ? h.g.district : partsOf(h.a).subdistrict || formatPlace(h.a.label))}
              listLabel={`Kelurahan di Kec. ${district.district}`}
              placeholder="Pilih kelurahan"
              describedBy={`${kelId}-help`}
              invalid={!!kelError}
              openOnFocus
              start={<Search aria-hidden className="size-4" />}
              end={
                kelLoading ? (
                  <Spinner />
                ) : value || kelQuery ? (
                  <FieldIconButton
                    label={value ? "Ganti kelurahan" : "Hapus pencarian kelurahan"}
                    onClick={() => {
                      typeKel("")
                      kelRef.current?.focus()
                    }}
                  >
                    <X className="size-4" />
                  </FieldIconButton>
                ) : null
              }
            >
              {(h) => (h.kind === "area" ? <AreaRow pin={false} primary={partsOf(h.a).subdistrict || formatPlace(h.a.label)} trailing={postal(h.a.postalCode)} /> : null)}
            </SearchCombo>
            {kelError ? (
              <FieldError id={`${kelId}-help`}>{kelError}</FieldError>
            ) : value ? (
              <p id={`${kelId}-help`} className="flex items-center gap-x-1.5 text-sm leading-5 text-safe">
                <CheckCircle2 aria-hidden className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
                  {postalCode ? <span className="whitespace-nowrap tabular-nums">Kode pos {postalCode}</span> : null}
                  {!postalInput ? (
                    <>
                      {postalCode ? <span aria-hidden>·</span> : null}
                      <button type="button" onClick={openPostal} className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2 md:min-h-0">
                        Ubah kode pos
                      </button>
                    </>
                  ) : null}
                </span>
              </p>
            ) : (
              <FieldDescription id={`${kelId}-help`}>{kelStatus ?? "Pilih kelurahan agar kode pos terisi dan kurir menjemput di titik yang tepat."}</FieldDescription>
            )}
          </Field>
        ) : null}
        {postalInput && value ? (
          <Field data-invalid={postalError ? true : undefined} className="max-w-40">
            <FieldLabel htmlFor={posId}>Kode pos</FieldLabel>
            <Input
              ref={posRef}
              id={posId}
              inputMode="numeric"
              maxLength={5}
              value={postalCode}
              onChange={(e) => {
                setEditPostal(true)
                onPostalCodeChange(e.target.value.replace(/\D/g, "").slice(0, 5))
              }}
              placeholder="5 digit"
              className="tabular-nums"
              autoComplete="postal-code"
              aria-invalid={postalError ? true : undefined}
            />
            {postalError ? <FieldError>{postalError}</FieldError> : null}
          </Field>
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <Field data-invalid={invalid ? true : undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <SearchCombo<AreaHit>
          id={id}
          inputRef={inputRef}
          items={mode === "kel" ? kelOptions : mode === "kec" ? kecHits : []}
          open={open}
          onOpenChange={setOpen}
          query={query}
          onType={onType}
          onPick={(h) => (h.kind === "group" ? enterDistrict(h.g) : pickArea(h.a))}
          onEmptyBackspace={mode === "kel" ? leaveDistrict : undefined}
          back={mode === "kel" && district ? { label: `Ganti kecamatan (Kec. ${district.district})`, onClick: leaveDistrict } : undefined}
          itemKey={(h) => (h.kind === "group" ? `g:${h.g.key}` : h.a.id)}
          itemText={(h) => (h.kind === "group" ? `Kec. ${h.g.district}` : splitLabel(h.a).primary)}
          listLabel={mode === "kel" ? "Hasil pencarian kelurahan" : "Hasil pencarian wilayah"}
          placeholder={mode === "kel" ? "Ketik kelurahan…" : "Ketik kecamatan atau kode pos"}
          describedBy={`${id}-help`}
          invalid={invalid}
          start={
            mode === "kel" && district ? (
              <button
                type="button"
                tabIndex={phone ? 0 : -1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={leaveDistrict}
                // While the list is open Base UI hides everything but the input and the list from assistive tech; the
                // field's description names the kecamatan and Backspace leaves it, so this is a pointer shortcut.
                aria-label={`Ganti kecamatan (Kec. ${district.district})`}
                className="-ml-1 flex h-11 max-w-[11rem] shrink-0 items-center md:h-8"
              >
                <span className="flex min-w-0 items-center gap-1 rounded-md bg-muted px-2 py-1 text-sm font-medium text-foreground">
                  <span className="truncate">Kec. {district.district}</span>
                  <X aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                </span>
              </button>
            ) : (
              <Search aria-hidden className="size-4" />
            )
          }
          end={
            loading ? (
              <Spinner />
            ) : mode === "kel" && kelQuery ? (
              // Clears only the kelurahan filter; the chip is the way back to the kecamatan results.
              <FieldIconButton label="Hapus pencarian kelurahan" onClick={clearKelFilter}><X className="size-4" /></FieldIconButton>
            ) : mode === "kec" && query ? (
              // Clears only the typed search: no area is chosen yet, so a separately entered kode pos stays (R2).
              <FieldIconButton label="Hapus pencarian wilayah" onClick={() => onType("")}><X className="size-4" /></FieldIconButton>
            ) : mode === "chosen" ? (
              <FieldIconButton label="Hapus pilihan wilayah" onClick={clearAll}><X className="size-4" /></FieldIconButton>
            ) : null
          }
        >
          {(h) => {
            if (h.kind === "group") {
              return (
                <AreaRow
                  primary={`Kec. ${h.g.district}`}
                  secondary={[h.g.city, h.g.province].filter(Boolean).join(", ")}
                  trailing={<span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{h.g.items.length} kelurahan</span>}
                />
              )
            }
            const p = partsOf(h.a)
            return mode === "kel" ? (
              <AreaRow pin={false} primary={p.subdistrict || formatPlace(h.a.label)} secondary={[p.district ? `Kec. ${p.district}` : "", p.city].filter(Boolean).join(", ")} trailing={postal(h.a.postalCode)} />
            ) : (
              <AreaRow primary={splitLabel(h.a).primary} secondary={splitLabel(h.a).secondary} trailing={postal(h.a.postalCode)} />
            )
          }}
        </SearchCombo>
        {error ? (
          <FieldError id={`${id}-help`} className="flex flex-wrap items-center gap-x-2">
            <span>{error}</span>
            {fetchError && mode === "kec" ? (
              <button type="button" className="min-h-11 font-semibold underline underline-offset-2 md:min-h-0" onClick={retryKec}>
                Coba lagi
              </button>
            ) : null}
          </FieldError>
        ) : fetchError ? (
          <FieldError id={`${id}-help`} className="flex flex-wrap items-center gap-x-2">
            <span>{fetchError}</span>
            {mode === "kec" ? (
              <button type="button" className="min-h-11 font-semibold underline underline-offset-2 md:min-h-0" onClick={retryKec}>
                Coba lagi
              </button>
            ) : null}
          </FieldError>
        ) : mode === "kel" && district ? (
          <FieldDescription id={`${id}-help`}>
            {kelOptions.length === 0 ? status : `Pilih kelurahan di Kec. ${district.district} agar kode pos terisi otomatis.`}
            <span className="sr-only"> Kosongkan kolom lalu tekan Backspace untuk mengganti kecamatan.</span>
          </FieldDescription>
        ) : mode === "chosen" ? (
          // The icon keeps to the first line; text and the button wrap beside it, not under a lone icon.
          <p id={`${id}-help`} className="flex items-start gap-x-1.5 text-sm leading-5 text-safe">
            <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {formatPlace(value!.label)}
              {/* TASK-739: the kode pos and its action get their own line, so a 390 px phone never breaks after "·". */}
              {!postalInput ? (
                <span className="flex flex-wrap items-center gap-x-1">
                  {postalCode ? <span className="whitespace-nowrap tabular-nums">Kode pos {postalCode} ·</span> : null}
                  <button type="button" onClick={openPostal} className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2 md:min-h-0">
                    Ubah kode pos
                  </button>
                </span>
              ) : null}
            </span>
          </p>
        ) : (
          <FieldDescription id={`${id}-help`}>
            {kecLoading
              ? status
              : kecSearched && kecHits.length === 0
                ? "Wilayah tidak ditemukan. Coba ejaan lain atau kode pos."
                : `Ketik kecamatan, kelurahan, atau kode pos${optional ? " (opsional)" : ""}, lalu pilih dari daftar.`}
          </FieldDescription>
        )}
      </Field>
      {optional && !value && !postalInput ? (
        // Optional addresses (a sender) may keep only a kode pos, as before TASK-722 (the API accepts it without an area).
        <button type="button" onClick={openPostal} className="-mt-1 min-h-11 self-start text-sm font-medium text-primary underline underline-offset-2 md:min-h-0">
          Isi kode pos saja
        </button>
      ) : null}
      {postalInput ? (
        <Field data-invalid={postalError ? true : undefined} className="max-w-40">
          <FieldLabel htmlFor={posId}>Kode pos</FieldLabel>
          <Input
            ref={posRef}
            id={posId}
            inputMode="numeric"
            maxLength={5}
            value={postalCode}
            onChange={(e) => {
              setEditPostal(true)
              onPostalCodeChange(e.target.value.replace(/\D/g, "").slice(0, 5))
            }}
            placeholder="5 digit"
            className="tabular-nums"
            autoComplete="postal-code"
            aria-invalid={postalError ? true : undefined}
          />
          {postalError ? <FieldError>{postalError}</FieldError> : null}
        </Field>
      ) : null}
    </div>
  )
}
