import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { flushSync } from "react-dom"
import { CheckCircle2, Loader2, MapPin, Search, X } from "lucide-react"
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, useComboboxAnchor } from "./ui/combobox"
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field"
import { Input } from "./ui/input"
import { InputGroupAddon } from "./ui/input-group"
import { api, ApiError } from "../lib/api"
import { useIsMobile } from "../hooks/use-mobile"
import { useVisualViewport } from "../hooks/use-visual-viewport"

// Mengantar area search (KV-cached server side, TASK-206). The value is only set by choosing a row from the results.
export interface Area {
  id: string
  label: string
  postalCode: string | null
  subdistrict?: string | null
  district?: string | null
  city?: string | null
  province?: string | null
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

/**
 * One async search field on the shadcn Combobox (Base UI, TASK-716): role=combobox + listbox/option semantics,
 * ↑/↓ highlight, Enter picks, Esc closes, all from the primitive. The caller owns the query, the results and what a
 * pick means; the combobox itself never holds a selected value (`value={null}`), and only typing changes the query,
 * so closing never rewrites or clears the text the operator typed.
 *
 * Phones (TASK-719): focusing the field opens a full-screen search — the same <input> (so the keyboard stays up) is
 * pinned to the top with a back button, the results fill the rest of the screen with the `status` line when there is
 * nothing to pick yet, and the page behind is scroll-locked. Picking, the back button or Escape leaves it.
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
  title,
  placeholder,
  describedBy,
  invalid,
  start,
  end,
  status,
  onRetry,
  onEmptyBackspace,
  back,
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
  /** Heading of the phone search sheet (the field's label). */
  title: string
  placeholder?: string
  describedBy?: string
  invalid?: boolean
  start?: ReactNode
  end?: ReactNode
  /** Shown in the full-screen phone search while there is no result to pick (hint, loading, not found). */
  status?: string
  /** A failed search's retry, offered in the full-screen phone search too (the field's own button is covered there). */
  onRetry?: () => void
  /** Backspace in the empty field (leaves a drilled-in list). */
  onEmptyBackspace?: () => void
  /** A way back out of a drilled-in list inside the open list itself, for screen readers and keyboards (TASK-722). */
  back?: { label: string; onClick: () => void }
  children: (item: T) => ReactNode
}) {
  // The popup lines up with the whole field (icons included), not only the bare <input>.
  const anchor = useComboboxAnchor()
  // A drill-in pick keeps the list open: the close Base UI sends with that pick is ignored (either order).
  const stay = useRef(false)
  const phone = useIsMobile()
  const [immersive, setImmersive] = useState(false)
  // Leaving the phone layout (rotation, resize) ends the search, so it never comes back on its own later.
  if (immersive && !phone) setImmersive(false)
  const full = phone && immersive
  // An attribute, not the inline style: the Dialog's own scroll lock owns `overflow` and may restore it in any order.
  useEffect(() => (full ? lockPage() : undefined), [full])
  // iOS may pan the visual viewport when the keyboard opens; keep the pinned field inside what is visible.
  // Only the vertical offset is followed: tracking a pinch-zoomed width would squeeze the field to a few pixels (R3);
  // when zoomed the operator pans sideways as on any page.
  const vv = useVisualViewport(full)
  const vvTop = vv?.top ?? 0
  // Any focus outside the field and its results (Tab, a script focusing the next field, a focus that went through the
  // popup or through nothing first) ends the search; a tap on a result or a closed keyboard moves no focus and keeps it.
  useEffect(() => {
    if (!full) return
    const onFocusIn = (e: FocusEvent) => {
      const to = e.target as HTMLElement | null
      if (!to || anchor.current?.contains(to) || to.closest("[data-slot=combobox-content]")) return
      setImmersive(false)
      onOpenChange(false)
    }
    document.addEventListener("focusin", onFocusIn)
    return () => document.removeEventListener("focusin", onFocusIn)
  }, [full, anchor, onOpenChange])
  /** Back arrow / screen-reader close: also drop the keyboard. Escape (`blur=false`) keeps focus and the typed text. */
  function leave(blur = true) {
    setImmersive(false)
    onOpenChange(false)
    if (blur) inputRef.current?.blur()
  }
  return (
    <Combobox
      items={items}
      filter={null}
      value={null}
      onValueChange={(v) => {
        if (v == null) return
        if (onPick(v as T) === true) {
          stay.current = true
          queueMicrotask(() => (stay.current = false))
          return
        }
        // A final pick closes the keyboard and the phone search.
        if (full) inputRef.current?.blur()
        setImmersive(false)
      }}
      inputValue={query}
      onInputValueChange={(v, d) => {
        if (d.reason === "input-change") onType(v)
      }}
      open={full || (open && items.length > 0)}
      onOpenChange={(o, d) => {
        if (!o && stay.current) return
        if (!o && full && d.reason !== "escape-key") return
        if (!o && full) leave(false)
        else onOpenChange(o)
      }}
      itemToStringLabel={(v) => itemText(v as T)}
      autoHighlight
    >
      {full ? (
        <>
          {/* Dimmed page behind the sheet; a tap on it closes the search like the `Tutup` button. */}
          <div aria-hidden data-search-backdrop onMouseDown={(e) => e.preventDefault()} onClick={() => leave()} className="fixed inset-0 z-50 touch-none bg-black/40 animate-in fade-in-0 duration-200" />
          <div aria-hidden className="h-11" />
        </>
      ) : null}
      {/* While no popup is mounted Base UI has nothing to dismiss: drop the open intent when focus leaves, or results
          arriving after a Tab would open under a field the operator already left. */}
      <div
        ref={anchor}
        data-search-full={full ? "" : undefined}
        style={full ? { top: `calc(${vvTop}px + max(0.75rem, env(safe-area-inset-top) + 0.5rem))` } : undefined}
        className={full ? "fixed inset-x-0 z-[51] touch-none" : undefined}
        onFocus={() => {
          if (phone) setImmersive(true)
        }}
        onClick={() => {
          // A tap on a field that kept focus (no new focus event) still opens the search.
          if (phone && !immersive) setImmersive(true)
        }}
        onKeyDown={(e) => {
          if (full && e.nativeEvent.isComposing) return
          if (e.key === "Backspace" && !query && onEmptyBackspace) {
            // The key leaves the drilled-in list; it must not also delete a letter of the restored search.
            e.preventDefault()
            onEmptyBackspace()
          } else if (e.key === "Escape" && full) leave(false)
          else if (e.key === "Escape" && !(open && items.length > 0)) onOpenChange(false)
        }}
        onBlur={(e) => {
          // The phone search ends on `focusin` elsewhere (effect above), not on blur.
          if (full) return
          if (!(open && items.length > 0) && !e.currentTarget.contains(e.relatedTarget as Node | null)) onOpenChange(false)
        }}
      >
        {/* The sheet slides up from the bottom. The anchor itself never moves (the popup is placed from it), only this
            inner panel and the popup animate; off the phone search it is `display: contents`. */}
        <div className={full ? "flex flex-col gap-1 rounded-t-2xl border-b border-border bg-popover px-3 pt-1 pb-3 animate-in fade-in-0 slide-in-from-bottom-48 duration-300 ease-out motion-reduce:animate-none" : "contents"}>
          {full ? (
            // Base UI hides everything but the input and the popup from assistive tech while open, so this touch target
            // is presentational; the popup carries the screen-reader close button.
            <div className="flex items-center justify-between gap-2 pl-1">
              <p className="truncate text-base font-semibold text-foreground">{title}</p>
              <button type="button" data-search-back tabIndex={-1} aria-hidden onMouseDown={(e) => e.preventDefault()} onClick={() => leave()} className="-mr-1 h-11 shrink-0 rounded-md px-3 text-base font-semibold text-primary">
                Tutup
              </button>
            </div>
          ) : null}
          <ComboboxInput
            ref={inputRef}
            id={id}
            showTrigger={false}
            placeholder={placeholder}
            autoComplete="off"
            aria-describedby={describedBy}
            aria-invalid={invalid ? true : undefined}
          >
            {start ? <InputGroupAddon align="inline-start">{start}</InputGroupAddon> : null}
            {end ? <InputGroupAddon align="inline-end">{end}</InputGroupAddon> : null}
          </ComboboxInput>
        </div>
      </div>
      <ComboboxContent
        anchor={anchor}
        sideOffset={full ? 0 : 6}
        collisionPadding={full ? 0 : undefined}
        className={full ? "h-(--available-height) max-h-none w-(--anchor-width) max-w-none min-w-0 rounded-none shadow-none ring-0 duration-300 ease-out data-open:zoom-in-100! data-[side=bottom]:slide-in-from-bottom-48! motion-reduce:animate-none" : undefined}
      >
        {full ? (
          <button type="button" onClick={() => leave()} className="sr-only focus:not-sr-only focus:m-2 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring">
            Tutup pencarian
          </button>
        ) : null}
        {back ? (
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={back.onClick} className="sr-only focus:not-sr-only focus:m-2 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring">
            {back.label}
          </button>
        ) : null}
        {full && items.length === 0 && status ? (
          <div className="flex flex-wrap items-center gap-x-2 px-4 py-3">
            <p role="status" className="text-sm text-muted-foreground">{status}</p>
            {onRetry ? (
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onRetry} className="min-h-11 text-sm font-semibold text-primary underline underline-offset-2">
                Coba lagi
              </button>
            ) : null}
          </div>
        ) : null}
        {/* The last results stay reachable above an open keyboard (the popup itself reaches the layout bottom). */}
        <ComboboxList aria-label={listLabel} className={full ? "max-h-full" : undefined} style={full && vv?.below ? { paddingBottom: vv.below } : undefined}>
          {(item: T) => (
            <ComboboxItem key={itemKey(item)} value={item} className="justify-between pr-2">
              {children(item)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

// Page lock for the phone full-screen search, counted so one search closing never unlocks another (CSS in theme.css).
let searchLocks = 0
function lockPage() {
  if (searchLocks++ === 0) document.documentElement.setAttribute("data-search-lock", "")
  return () => {
    if (--searchLocks === 0) document.documentElement.removeAttribute("data-search-lock")
  }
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
  const [query, setQuery] = useState(value ? formatPlace(value.label) : "")
  const [prevValueId, setPrevValueId] = useState<string | null>(value?.id ?? null)
  const [res, setRes] = useState<{ q: string; items: Area[]; err: string | null }>({ q: "", items: [], err: null })
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()

  // Sync external selection changes (e.g. picking a recipient or clearing destination) into the input box.
  const valueId = value?.id ?? null
  if (valueId !== prevValueId) {
    setPrevValueId(valueId)
    setQuery(value ? formatPlace(value.label) : "")
    setOpen(false)
  }

  const trimmed = query.trim()
  const activeSearch = !value && trimmed.length >= 3
  const areas = activeSearch && res.q === trimmed ? res.items : []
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
    setQuery(formatPlace(a.label))
    setOpen(false)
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
        items={value ? [] : areas}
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
        onPick={choose}
        itemKey={(a) => a.id}
        itemText={(a) => formatPlace(a.label)}
        listLabel="Hasil pencarian wilayah"
        title={label}
        describedBy={`${id}-help`}
        invalid={!!(error || fetchError)}
        status={fetchError ?? (loading ? "Mencari wilayah…" : searched ? "Wilayah tidak ditemukan. Coba nama kecamatan atau kode pos lain." : "Ketik minimal 3 huruf nama kecamatan, kelurahan, atau kode pos.")}
        end={loading ? <Spinner /> : value || query ? <FieldIconButton label="Hapus pilihan wilayah" onClick={clear}><X className="size-4" /></FieldIconButton> : null}
      >
        {(a) => {
          const { primary, secondary } = splitLabel(a)
          return <AreaRow primary={primary} secondary={secondary} trailing={postal(a.postalCode)} />
        }}
      </SearchCombo>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : fetchError ? (
        <FieldError>{fetchError}</FieldError>
      ) : (
        <FieldDescription id={`${id}-help`}>
          {value ? `Dipilih: ${formatPlace(value.label)}` : loading ? "Mencari wilayah…" : searched && areas.length === 0 ? "Wilayah tidak ditemukan. Coba nama kecamatan atau kode pos lain." : "Ketik minimal 3 huruf, lalu pilih wilayah dari daftar."}
        </FieldDescription>
      )}
    </Field>
  )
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
}) {
  const initParts = value ? partsOf(value) : null
  const [district, setDistrict] = useState<{ district: string; city: string; province: string } | null>(
    initParts?.district ? { district: initParts.district, city: initParts.city, province: initParts.province } : null,
  )
  const [kecQuery, setKecQuery] = useState("")
  const [kelQuery, setKelQuery] = useState("")
  const [prevValueId, setPrevValueId] = useState<string | null>(value?.id ?? null)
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

  // ---- 1. Kecamatan / kelurahan / kode pos search ----
  const kecTrim = kecQuery.trim()
  const activeKecSearch = mode === "kec" && kecTrim.length >= 3
  const kecLoading = activeKecSearch && kecRes.q !== kecTrim
  const kecSearched = activeKecSearch && kecRes.q === kecTrim
  const kecFetchError = kecSearched ? kecRes.err : null
  const kecHits = useMemo<AreaHit[]>(() => {
    if (!activeKecSearch || kecRes.q !== kecTrim) return []
    // A kode pos names exact areas; a name may name a whole kecamatan.
    if (/^\d+$/.test(kecTrim)) return kecRes.items.map((a) => ({ kind: "area", a }))
    return groupByDistrict(kecRes.items).map((g) => (g.items.length === 1 ? { kind: "area", a: g.items[0]! } : { kind: "group", g }))
  }, [activeKecSearch, kecRes, kecTrim])

  useEffect(() => {
    if (!activeKecSearch) return
    let alive = true
    const t = setTimeout(() => {
      api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(kecTrim)}`)
        .then((r) => {
          if (alive) setKecRes({ q: kecTrim, items: r.items, err: null })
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
  const districtLoading = mode === "kel" && districtQuery.length >= 3 && districtPool.fetchedKey !== districtKey
  useEffect(() => {
    if (mode !== "kel" || !districtKey || districtQuery.length < 3) return
    let alive = true
    api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(districtQuery)}`)
      .then((r) => {
        if (!alive) return
        const merged = r.items.filter(inDistrict)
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
  }, [mode, districtKey, districtQuery, endpoint])

  // ---- 3. Narrow the kelurahan list; ask the server when the list has no match ----
  const kelTrim = kelQuery.trim()
  const poolItems = useMemo(() => (district && districtPool.key === districtKey ? districtPool.items : []), [district, districtPool, districtKey])
  const localKelMatches = useMemo(() => {
    if (mode !== "kel") return []
    if (!kelTrim) return poolItems
    const tokens = norm(kelTrim).split(" ").filter(Boolean)
    return poolItems.filter((a) => {
      const hay = `${norm(partsOf(a).subdistrict)} ${norm(a.label)} ${a.postalCode ?? ""}`
      return tokens.every((tk) => hay.includes(tk))
    })
  }, [mode, poolItems, kelTrim])

  const needRemoteKel = mode === "kel" && kelTrim.length >= 3 && localKelMatches.length === 0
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
          if (alive) setKelRemote({ q: remoteKelKey, items: r.items.filter(inDistrict), err: null })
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
    if (mode !== "kel") return []
    const items = localKelMatches.length > 0 ? localKelMatches : needRemoteKel && kelRemote.q === remoteKelKey ? kelRemote.items : []
    return items.map((a) => ({ kind: "area", a }))
  }, [mode, localKelMatches, needRemoteKel, kelRemote, remoteKelKey])
  const kelFetchError =
    mode !== "kel" ? null : needRemoteKel ? (kelRemote.q === remoteKelKey ? kelRemote.err : null) : districtPool.fetchedKey === districtKey && poolItems.length === 0 ? districtPool.err : null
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
          title={label}
          placeholder={mode === "kel" ? "Pilih atau ketik kelurahan…" : "Ketik kecamatan atau kode pos"}
          describedBy={`${id}-help`}
          invalid={invalid}
          onRetry={mode === "kec" && kecFetchError ? retryKec : undefined}
          status={status}
          start={
            mode === "kel" && district ? (
              <button
                type="button"
                tabIndex={-1}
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
          <FieldError id={`${id}-help`}>{error}</FieldError>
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
            Pilih kelurahan di Kec. {district.district} agar kode pos terisi otomatis.
            <span className="sr-only"> Kosongkan kolom lalu tekan Backspace untuk mengganti kecamatan.</span>
          </FieldDescription>
        ) : mode === "chosen" ? (
          // The icon keeps to the first line; text and the button wrap beside it, not under a lone icon.
          <p id={`${id}-help`} className="flex items-start gap-x-1.5 text-sm text-safe">
            <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              {formatPlace(value!.label)}
              {postalCode && !postalInput ? (
                <>
                  {" · "}
                  <span className="whitespace-nowrap tabular-nums">Kode pos {postalCode}</span>
                </>
              ) : null}
            {!postalInput ? (
              <button type="button" onClick={openPostal} className="ml-1 inline-flex min-h-11 items-center px-1 align-middle font-medium text-primary underline underline-offset-2 md:min-h-0">
                Ubah kode pos
              </button>
            ) : null}
            </span>
          </p>
        ) : (
          // Phones: the search sheet says the same; screen readers keep it.
          <FieldDescription id={`${id}-help`} className={kecSearched && kecHits.length === 0 ? undefined : "max-md:sr-only"}>
            {kecSearched && kecHits.length === 0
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
