import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { flushSync } from "react-dom"
import { CheckCircle2, Loader2, MapPin, Search, X } from "lucide-react"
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

/** One row of the kecamatan search. `pin`: the one kelurahan of it that the typed name or kode pos means. */
export type DistrictHit = DistrictGroup & { pin: Area | null }

/**
 * The provider answers with loose kelurahan; the field lists their kecamatan once each: the one that carries the typed
 * name first, then those of a typed city, then those where only a kelurahan or the kode pos matches. Of the last kind,
 * a single match is `pin`: choosing the row fills the kelurahan too.
 */
export function districtHits(items: Area[], query: string): DistrictHit[] {
  const q = norm(query.replace(/,/g, " "))
  const tokens = q.split(" ").filter(Boolean)
  const has = (hay: string) => tokens.every((t) => hay.includes(t))
  return groupByDistrict(items)
    .map((g) => {
      const r = norm(g.district) === q ? 0 : has(norm(`${g.district} ${g.city} ${g.province}`)) ? 1 : 2
      if (r < 2) return { ...g, pin: null, r }
      const exact = g.items.filter((a) => norm(partsOf(a).subdistrict) === q)
      const near = exact.length ? exact : g.items.filter((a) => has(`${norm(a.label)} ${a.postalCode ?? ""}`))
      return { ...g, pin: near.length === 1 ? near[0]! : null, r }
    })
    .sort((a, b) => a.r - b.r)
    .map(({ r: _r, ...h }) => h)
}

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
  openOnFocus = false,
  children,
}: {
  id: string
  inputRef: RefObject<HTMLInputElement | null>
  items: T[]
  open: boolean
  onOpenChange: (open: boolean) => void
  query: string
  onType: (q: string) => void
  onPick: (item: T) => void
  itemKey: (item: T) => string
  itemText: (item: T) => string
  listLabel: string
  placeholder?: string
  describedBy?: string
  invalid?: boolean
  start?: ReactNode
  end?: ReactNode
  /** Desktop too: focusing the field shows its list (a short choice list such as the kelurahan of one kecamatan). */
  openOnFocus?: boolean
  children: (item: T) => ReactNode
}) {
  // The popup lines up with the whole field (icons included), not only the bare <input>.
  const anchor = useComboboxAnchor()
  const wrap = useRef<HTMLDivElement>(null)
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
      {/* Phones: the list keeps its own (short) scroll box. Base UI resets the nearest scroll container to the top as the
          query changes; without one that would be the page or the contact sheet, pulling the field out of view. */}
      <ComboboxList aria-label={listLabel} className={phone ? "max-h-[min(22rem,45dvh)]" : undefined}>
        {(item: T) => (
          <ComboboxItem key={itemKey(item)} value={item} className="justify-between pr-2">
            {children(item)}
          </ComboboxItem>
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
        onPick(v as T)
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
      onOpenChange={onOpenChange}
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
            if (e.key === "Escape" && phone && shown && !e.nativeEvent.isComposing) {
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

/**
 * The one area input of every form (DEC-369): `Kecamatan` first; once it is chosen `Kelurahan / desa` appears, opens on
 * the kelurahan of that kecamatan, and the kode pos comes with the choice. A typed kelurahan name or kode pos that means
 * one kelurahan fills both fields in one press. A kecamatan alone is never a value: couriers price and route by
 * kelurahan. A new kecamatan drops the kelurahan and the kode pos.
 */
export function AreaPicker({
  label,
  value,
  onChange,
  postalCode,
  onPostalCodeChange,
  error,
  postalError,
  endpoint = "/areas",
  optional = false,
  suggest,
  suggestText = "",
}: {
  label: string
  value: Area | null
  onChange: (a: Area | null) => void
  /** Forms that store a kode pos of their own pass both: it can then be changed. Elsewhere it is only shown. */
  postalCode?: string
  onPostalCodeChange?: (zip: string) => void
  error?: string
  postalError?: string
  endpoint?: string
  optional?: boolean
  /** Areas that matched `suggestText` (a row of a file): one kecamatan is filled in, several are offered as buttons. */
  suggest?: Area[]
  suggestText?: string
}) {
  const hints = useMemo(() => districtHits(suggest ?? [], suggestText), [suggest, suggestText])
  const [district, setDistrict] = useState<District | null>(() => (value ? districtOf(value) : hints.length === 1 ? hints[0]! : null))
  const [kecQuery, setKecQuery] = useState("")
  const [kelQuery, setKelQuery] = useState("")
  const [prevValueId, setPrevValueId] = useState<string | null>(value?.id ?? null)
  const [open, setOpen] = useState(false)
  const [kelOpen, setKelOpen] = useState(false)
  // The kode pos input stays once shown (typed into, asked for, or a saved code without an area) until the area changes.
  const [editPostal, setEditPostal] = useState(!value && !!postalCode)
  const [kecRes, setKecRes] = useState<{ q: string; items: Area[]; err: string | null }>({ q: "", items: [], err: null })
  const [kecRetry, setKecRetry] = useState(0)
  const [pool, setPool] = useState<{ key: string; fetchedKey: string; items: Area[]; err: string | null }>({ key: "", fetchedKey: "", items: [], err: null })
  const [kelRemote, setKelRemote] = useState<{ q: string; items: Area[]; err: string | null }>({ q: "", items: [], err: null })

  const inputRef = useRef<HTMLInputElement>(null)
  const kelRef = useRef<HTMLInputElement>(null)
  const posRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const kelId = useId()
  const posId = useId()

  const valueId = value?.id ?? null
  if (valueId !== prevValueId) {
    // Changed from outside (a recipient was picked, `Batal` restored the form); edits in here set `prevValueId` first.
    setPrevValueId(valueId)
    setKelQuery("")
    setEditPostal(false)
    setDistrict(value ? districtOf(value) : null)
    if (!value) {
      setKecQuery("")
      setOpen(false)
    }
  }

  // ---- 1. Kecamatan, by its name, a kelurahan or a kode pos ----
  const kecTrim = kecQuery.trim()
  const searching = !district && kecTrim.length >= 3
  const kecLoading = searching && kecRes.q !== kecTrim
  const kecSearched = searching && kecRes.q === kecTrim
  const kecFetchError = kecSearched ? kecRes.err : null
  const kecHits = useMemo(() => (searching && kecRes.q === kecTrim ? districtHits(kecRes.items, kecTrim) : []), [searching, kecRes, kecTrim])

  useEffect(() => {
    if (!searching) return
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
  }, [searching, kecTrim, endpoint, kecRetry])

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
  const poolLoading = districtQuery.length >= 3 && pool.fetchedKey !== districtKey
  useEffect(() => {
    if (!districtKey || districtQuery.length < 3) return
    let alive = true
    api<{ items: Area[] }>(`${endpoint}?q=${encodeURIComponent(districtQuery)}`)
      .then((r) => {
        if (!alive) return
        const merged = r.items.filter(inDistrict).map((a) => ({ ...a, q: districtQuery }))
        setPool((cur) => {
          const seen = new Map<string, Area>()
          for (const a of cur.key === districtKey ? cur.items : []) seen.set(a.id, a)
          for (const a of merged) seen.set(a.id, a)
          return { key: districtKey, fetchedKey: districtKey, items: [...seen.values()], err: null }
        })
      })
      .catch((err) => {
        if (!alive) return
        setPool((cur) => ({ key: districtKey, fetchedKey: districtKey, items: cur.key === districtKey ? cur.items : [], err: err instanceof ApiError ? err.body.message : "Daftar kelurahan gagal dimuat. Periksa koneksi lalu ketik ulang." }))
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `inDistrict` reads `district`, already covered by `districtKey`
  }, [districtKey, districtQuery, endpoint])

  // ---- 3. Narrow the kelurahan list; ask the server when the list has no match ----
  const kelTrim = kelQuery.trim()
  const poolItems = useMemo(() => (districtKey && pool.key === districtKey ? pool.items : []), [pool, districtKey])
  const localKel = useMemo(() => {
    const tokens = norm(kelTrim).split(" ").filter(Boolean)
    return poolItems.filter((a) => {
      const hay = `${norm(partsOf(a).subdistrict)} ${norm(a.label)} ${a.postalCode ?? ""}`
      return tokens.every((tk) => hay.includes(tk))
    })
  }, [poolItems, kelTrim])
  const needRemoteKel = !!district && kelTrim.length >= 3 && localKel.length === 0
  const remoteKelQuery = district ? `${kelTrim} ${district.district}`.trim() : kelTrim
  // Results belong to one endpoint + kecamatan identity + query: a namesake kecamatan never inherits them.
  const remoteKelKey = `${endpoint}|${districtKey}|${remoteKelQuery}`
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

  const kelOptions = localKel.length > 0 ? localKel : needRemoteKel && kelRemote.q === remoteKelKey ? kelRemote.items : []
  const kelFetchError = !district ? null : needRemoteKel ? (kelRemote.q === remoteKelKey ? kelRemote.err : null) : pool.fetchedKey === districtKey && poolItems.length === 0 ? pool.err : null
  const kelLoading = (poolLoading && poolItems.length === 0) || (needRemoteKel && kelRemote.q !== remoteKelKey)

  // ---- Choices ----
  function pickArea(a: Area) {
    setDistrict(districtOf(a))
    setKelQuery("")
    setPrevValueId(a.id)
    setEditPostal(false)
    onChange(a)
    onPostalCodeChange?.(a.postalCode ?? "")
    setOpen(false)
    setKelOpen(false)
  }
  function pickDistrict(h: DistrictHit) {
    if (h.pin) return pickArea(h.pin)
    setDistrict({ district: h.district, city: h.city, province: h.province })
    setPool({ key: h.key, fetchedKey: "", items: h.items, err: null })
    setKelQuery("")
    setOpen(false)
    setKelOpen(true)
    queueMicrotask(() => kelRef.current?.focus())
  }
  /** The chosen area no longer holds once either field is typed in. */
  function dropValue() {
    setPrevValueId(null)
    setEditPostal(false)
    if (value) {
      onChange(null)
      onPostalCodeChange?.("")
    }
  }
  function typeKec(q: string) {
    if (district || value) {
      dropValue()
      setDistrict(null)
      setKelQuery("")
    }
    setKecQuery(q)
    setOpen(true)
  }
  function typeKel(q: string) {
    if (value) dropValue()
    setKelQuery(q)
    setKelOpen(true)
  }
  function clearKec() {
    typeKec("")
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
  /** Show the kode pos input and put the caret in it (the button that opened it is gone). */
  function openPostal() {
    flushSync(() => setEditPostal(true))
    posRef.current?.focus()
  }

  // The kode pos is text once an area fills it; an input only when there is none, it is being changed, it differs from
  // the area's own code (a kept override), or it failed. A saved area without its own code shows the saved code as text.
  const editable = !!onPostalCodeChange
  const postalInput = editable && (editPostal || !!postalError || (value ? !postalCode || (!!value.postalCode && postalCode !== value.postalCode) : false))
  const zip = editable ? postalCode : (value?.postalCode ?? poolItems.find((a) => a.id === valueId)?.postalCode)
  const kecText = district ? [`Kec. ${district.district}`, district.city].filter(Boolean).join(", ") : kecQuery
  const kecError = kecFetchError ?? (error && !district ? error : null)
  const kelError = kelFetchError ?? (error && district ? error : null)
  const kelName = (a: Area) => partsOf(a).subdistrict || formatPlace(a.label)

  return (
    <div className="@container flex flex-col gap-3.5">
      <div className="grid items-start gap-[inherit] @[30rem]:grid-cols-2">
        <Field data-invalid={kecError ? true : undefined} className={district ? undefined : "@[30rem]:col-span-2"}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <SearchCombo
            id={id}
            inputRef={inputRef}
            items={district ? [] : kecHits}
            open={open}
            onOpenChange={setOpen}
            query={kecText}
            onType={typeKec}
            onPick={pickDistrict}
            itemKey={(h) => h.key}
            itemText={(h) => `Kec. ${h.district}`}
            listLabel="Hasil pencarian kecamatan"
            placeholder="Ketik nama kecamatan"
            describedBy={`${id}-help`}
            invalid={!!kecError}
            start={<Search aria-hidden className="size-4" />}
            end={
              kecLoading ? (
                <Spinner />
              ) : district || kecQuery ? (
                <FieldIconButton label={district ? "Ganti kecamatan" : "Hapus pencarian kecamatan"} onClick={clearKec}>
                  <X className="size-4" />
                </FieldIconButton>
              ) : null
            }
          >
            {(h) => <AreaRow primary={h.pin ? `${kelName(h.pin)}, Kec. ${h.district}` : `Kec. ${h.district}`} secondary={placeOf(h)} trailing={h.pin ? postal(h.pin.postalCode) : null} />}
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
          ) : (
            <FieldDescription id={`${id}-help`}>
              {district
                ? district.province || "Kecamatan terpilih."
                : kecLoading
                  ? "Mencari kecamatan…"
                  : kecSearched && kecHits.length === 0
                    ? "Tidak ditemukan. Coba ejaan lain atau kode pos."
                    : kecTrim && !kecSearched
                      ? "Ketik minimal 3 huruf."
                      : "Bisa juga ketik kelurahan atau kode pos."}
            </FieldDescription>
          )}
          {!district && !kecTrim && hints.length > 0 ? (
            <div role="group" aria-label="Kecamatan yang mirip" className="flex flex-wrap gap-2">
              {hints.map((h) => (
                <button key={h.key} type="button" onClick={() => pickDistrict(h)} className="min-h-11 rounded-lg bg-brand-tint px-3 py-1.5 text-left text-sm font-medium text-primary transition-colors hover:bg-brand-tint-strong focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:min-h-9">
                  {h.pin ? `${kelName(h.pin)}, ` : ""}Kec. {h.district}{h.city ? `, ${h.city}` : ""}
                </button>
              ))}
            </div>
          ) : null}
        </Field>
        {district ? (
          <Field data-invalid={kelError ? true : undefined}>
            <FieldLabel htmlFor={kelId}>Kelurahan / desa</FieldLabel>
            <SearchCombo
              id={kelId}
              inputRef={kelRef}
              items={kelOptions}
              open={kelOpen}
              onOpenChange={setKelOpen}
              query={value ? kelName(value) : kelQuery}
              onType={typeKel}
              onPick={pickArea}
              itemKey={(a) => a.id}
              itemText={kelName}
              listLabel={`Kelurahan di Kec. ${district.district}`}
              placeholder="Pilih kelurahan"
              describedBy={`${kelId}-help`}
              invalid={!!kelError}
              openOnFocus
              start={<MapPin aria-hidden className="size-4" />}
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
              {(a) => <AreaRow pin={false} primary={kelName(a)} trailing={postal(a.postalCode)} />}
            </SearchCombo>
            {kelError ? (
              <FieldError id={`${kelId}-help`}>{kelError}</FieldError>
            ) : value ? (
              <p id={`${kelId}-help`} className="flex items-center gap-x-1.5 text-sm leading-5 text-safe">
                <CheckCircle2 aria-hidden className="size-4 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
                  <span className="whitespace-nowrap tabular-nums">{zip ? `Kode pos ${zip}` : "Kelurahan terpilih"}</span>
                  {editable && !postalInput ? (
                    <>
                      <span aria-hidden>·</span>
                      <button type="button" onClick={openPostal} className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-2 md:min-h-0">
                        Ubah kode pos
                      </button>
                    </>
                  ) : null}
                </span>
              </p>
            ) : (
              <FieldDescription id={`${kelId}-help`}>{kelLoading ? "Memuat kelurahan…" : kelOptions.length === 0 ? "Kelurahan tidak ditemukan. Coba ejaan lain." : "Kode pos terisi otomatis."}</FieldDescription>
            )}
          </Field>
        ) : null}
      </div>
      {optional && editable && !district && !postalInput ? (
        // Optional addresses (a sender) may keep only a kode pos (the API accepts it without an area).
        <button type="button" onClick={openPostal} className="-mt-1 min-h-11 self-start text-sm font-medium text-primary underline underline-offset-2 md:min-h-0">
          Isi kode pos saja
        </button>
      ) : null}
      {postalInput && (value || optional) ? (
        <Field data-invalid={postalError ? true : undefined} className="max-w-40">
          <FieldLabel htmlFor={posId}>Kode pos</FieldLabel>
          <Input
            ref={posRef}
            id={posId}
            inputMode="numeric"
            maxLength={5}
            value={postalCode ?? ""}
            onChange={(e) => {
              setEditPostal(true)
              onPostalCodeChange?.(e.target.value.replace(/\D/g, "").slice(0, 5))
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

type District = Pick<DistrictGroup, "district" | "city" | "province">
const districtOf = (a: Area): District | null => {
  const p = partsOf(a)
  return p.district ? { district: p.district, city: p.city, province: p.province } : null
}
const placeOf = (p: { city: string; province: string }) => [p.city, p.province].filter(Boolean).join(", ")
