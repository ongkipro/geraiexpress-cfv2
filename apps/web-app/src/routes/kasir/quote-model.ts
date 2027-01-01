import { pickupCutoff } from "@gx/domain/pickup"
import { isWeightInBounds, weightAdvisoryMessage, type VolumetricDivisor } from "@gx/domain/weight"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react"
import type { Area } from "../../components/area-picker"
import type { BalanceInfo } from "../../components/balance-advice"
import { api, ApiError } from "../../lib/api"
import { wholeCm } from "../../lib/input"
import { usePosConfig } from "../../lib/pos-config"
import { pickupTime } from "../../lib/utils"
import { isOwner, useWorkspace } from "../../shell/workspace"

export type Mode = "none" | "buyer_bears_fee" | "sender_bears_fee" | "cod_all_in" | "dfod"
export interface QuoteCard {
  serviceCode: string
  courierName: string
  courierCode?: string
  name: string
  serviceClass: "regular" | "cargo"
  /** Before the courier's rounding: only the weight advisory compares with it. */
  billableWeightGram: number
  /** The weight the price is made of; every `tagih` on screen shows this one. */
  billedWeightGram: number
  volumetricDivisor: VolumetricDivisor
  advisoryMaxWeightGram?: number | null
  weightAdvisory?: string | null
  eta: string | null
  dropOffOnly: boolean
  /** The pickup slot an issue now would get (ms); null for `Antar ke agen`. */
  nextPickupAt?: number | null
  minipack?: boolean
  available: boolean
  unavailableReason: string | null
  /** Not sold on this route: never a row of its own (DEC-396). */
  notServed?: "absent" | "refused"
  publishShippingIdr: number
  codFeeIdr: number
  counterDueIdr: number
  codCollectionTotalIdr: number
  senderCodPayableIdr: number
  providerNetShippingIdr?: number
  observedBps?: number | null
  estimatedProfitIdr?: number
  /** Non-COD: does the Mengantar balance cover this card? `null`/absent = no claim (spec 09 §3.1). */
  balanceSufficient?: boolean | null
}
export interface QuoteRequest {
  destinationAreaId: string
  mode: Mode
  weightGram: number
  lengthCm?: number
  widthCm?: number
  heightCm?: number
  codGoodsIdr?: number
  packingIdr?: number
  serviceFeeIdr?: number
  /** Non-COD goods value sent to Mengantar as `goodsValue` (DEC-238). */
  declaredValueIdr?: number
  /** Dangerous goods: only SiCepat (HALU) and iDexpress carry it (DEC-238). */
  dangerousGoods?: boolean
}
/** Prefill for the quote form (QR pre-booking, `Buat Kiriman dari Tarif Ini`). */
export interface QuoteInitial { area: Area; gram: number; codGoodsIdr: number; mode?: Mode; declaredValueIdr?: number; dangerousGoods?: boolean; dims?: { l: number; w: number; h: number } | null; packingName?: string; serviceFee?: boolean }
/** What the form holds beside the request itself. */
export interface QuoteExtras { area: Area | null; packingName: string; serviceFee: boolean }

/** The quote form as address parameters (`Buat Kiriman` handoff, reload and Back on `Cek Ongkir`). */
export function quoteSearch(req: QuoteRequest, form: QuoteExtras): Record<string, string | number> {
  // Numbers stay numbers: the router writes a numeric string as `"250"`, quotes included.
  const search: Record<string, string | number> = { tujuan: req.destinationAreaId, wilayah: form.area?.label ?? "", berat: req.weightGram, mode: req.mode, biaya: form.serviceFee ? 1 : 0 }
  if (form.packingName) search.packing = form.packingName
  if (req.codGoodsIdr) search.cod = req.codGoodsIdr
  if (req.declaredValueIdr) search.nilai = req.declaredValueIdr
  if (req.dangerousGoods) search.dg = 1
  if (req.lengthCm && req.widthCm && req.heightCm) search.dim = `${req.lengthCm}x${req.widthCm}x${req.heightCm}`
  return search
}

/** The way back: nothing without a destination. */
export function quoteInitial(search: Record<string, unknown>): QuoteInitial | undefined {
  const q = (k: string) => (search[k] === undefined ? undefined : String(search[k]))
  const id = q("tujuan")
  if (!id) return undefined
  const d = (q("dim") ?? "").split("x").map(Number)
  return {
    area: { id, label: q("wilayah") ?? "", postalCode: null },
    gram: Number(q("berat")) || 1000,
    codGoodsIdr: Number(q("cod")) || 0,
    mode: (q("mode") as Mode | undefined) ?? "none",
    declaredValueIdr: Number(q("nilai")) || 0,
    dangerousGoods: q("dg") === "1",
    // A malformed link (`?dim=10x20`) carries no dimensions rather than NaN ones.
    dims: d.length === 3 && d.every((n) => Number.isFinite(n) && n > 0) ? { l: d[0]!, w: d[1]!, h: d[2]! } : null,
    packingName: q("packing") ?? "",
    serviceFee: q("biaya") !== "0",
  }
}
export interface QuoteResponse { cards: QuoteCard[]; balance?: BalanceInfo | null; medals: { termurah: string | null; tercepat: string | null; cairTerbesar: string | null } }
export type Kind = "non_cod" | "cod_goods" | "cod_shipping"

/** `Rp 12.500`; negatives as `-Rp 2.500`; never `Rp -0`. */
export const rp = (n: number) => (n < 0 ? `-Rp ${(-n).toLocaleString("id-ID")}` : `Rp ${(n === 0 ? 0 : n).toLocaleString("id-ID")}`)
const WIB_MS = 7 * 3_600_000
/**
 * `jemput Sen, 7 Des 10.00 WIB` when the next pickup is not today (WIB). Today it is silent, unless the courier's
 * published same-day cut-off has passed; nothing for a parcel without a pickup.
 */
export function pickupNote(at: number | null | undefined, courier: string, now = Date.now()): string | null {
  if (!at) return null
  if (Math.floor((at + WIB_MS) / 86_400_000) === Math.floor((now + WIB_MS) / 86_400_000)) {
    const cutoff = pickupCutoff(courier, [{ issuedAt: now, slotAt: at }], now)
    return cutoff?.late ? `lewat batas ${cutoff.hour}.00 WIB, mungkin tidak dijemput hari ini` : null
  }
  return `jemput ${pickupTime(at)}`
}
export const KINDS: Array<{ id: Kind; label: string; hint: string }> = [
  { id: "non_cod", label: "Non-COD", hint: "Ongkir dibayar di loket." },
  { id: "cod_goods", label: "COD Barang", hint: "Penerima bayar harga barang + ongkir ke kurir." },
  { id: "cod_shipping", label: "COD Ongkir", hint: "Penerima hanya membayar ongkir saat paket tiba." },
]
export const COD_FEE_MODES: Array<{ id: Mode; label: string }> = [
  { id: "buyer_bears_fee", label: "Dibayar penerima" },
  { id: "sender_bears_fee", label: "Dipotong pengirim" },
  { id: "cod_all_in", label: "COD all-in" },
]

const kindOf = (m: Mode | undefined, cod: number): Kind => (m === "dfod" ? "cod_shipping" : (m && m !== "none") || cod ? "cod_goods" : "non_cod")
export const money = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 9)
  return d ? Number(d).toLocaleString("id-ID") : ""
}
/** What a row is compared by: the total the `Termurah` medal uses (`medals`, pricing/quote/engine.ts). */
export const priceOf = (mode: Mode, c: Pick<QuoteCard, "counterDueIdr" | "publishShippingIdr" | "codFeeIdr" | "codCollectionTotalIdr">) =>
  mode === "none" ? c.counterDueIdr : mode === "cod_all_in" ? c.publishShippingIdr + c.codFeeIdr : c.codCollectionTotalIdr
/** Auto-quote waits this long after the last edit (typing a weight never fires one request per digit). */
export const AUTO_QUOTE_MS = 500

/** Mengantar courier rules worth seeing before choosing (check-shipping-fee v2.0.0 limits; DEC-238). */
const RULES: Record<string, { cod?: string; any?: string }> = {
  pos: { cod: "COD: terkirim ≥ 82%, maks. Rp 2.000.000", any: "jemput butuh titik koordinat" },
  anteraja: { cod: "COD maks. Rp 2.000.000", any: "selalu dijemput · maks. 50 kg" },
  Sap: { cod: "COD maks. Rp 2.000.000" },
  spx: { any: "maks. 50 kg" },
  lion: { cod: "COD min. Rp 10.000" },
  JTEco: { any: "ekonomis darat & laut · tanpa kargo/DG" },
}
export const courierRule = (code: string, cod: boolean) => {
  const r = RULES[code]
  return [cod ? r?.cod : null, r?.any].filter(Boolean).join(" · ")
}
/**
 * `JNE REG` → `REG` (the courier column already shows the courier). When the catalog name IS the courier name
 * (`J&T Express`), the service class names the row instead of repeating the courier.
 */
export const serviceOf = (c: QuoteCard) => {
  const rest = c.courierName && c.name.startsWith(c.courierName) ? c.name.slice(c.courierName.length).replace(/^[\s·–-]+/, "") : c.name
  return rest || (c.serviceClass === "cargo" ? "Kargo" : "Reguler")
}

/** Non-blocking help-centre weight advisory for an available card (FACTS-11). */
export const cardWeightAdvisory = (c: Pick<QuoteCard, "available" | "billableWeightGram" | "advisoryMaxWeightGram" | "weightAdvisory">): string | null =>
  !c.available ? null : c.weightAdvisory !== undefined ? c.weightAdvisory : weightAdvisoryMessage(c.billableWeightGram, c.advisoryMaxWeightGram ?? null)

/** Step heading inside a POS card: numbered dot + 14/16px title. */

export interface QuoteHooks {
  /** Run the quote automatically once the request is complete (`Buat Kiriman`, `Cek Ongkir Cepat`). */
  auto: boolean
  onQuoted?: (req: QuoteRequest, cards: QuoteCard[]) => void
  /** The form no longer matches the last quoted request (edited, re-quoting, or the quote failed). */
  onStale?: () => void
  /** Customer-display labels (TASK-701): the destination area label and the packing item's name. */
  onForm?: (f: { areaLabel: string | null; packingName: string }) => void
}

/**
 * The quote request and its lifecycle. A selection is valid only while the form equals the last quoted request; an
 * answer to a superseded request never publishes (Sol R2-A). Auto-quote fires `AUTO_QUOTE_MS` after the last edit
 * once the destination is a Mengantar area id, the weight is at least 10 g and (COD Barang) the goods price is at least
 * Rp10.000. A request that was already quoted or attempted is never sent again by the timer, so switching the
 * Reguler/Cargo tab or the owner's margin view costs no request; `Hitung Ulang` always re-sends.
 */
export function useQuoteForm(initial: QuoteInitial | undefined, hooks: QuoteHooks) {
  const w = useWorkspace()
  const owner = isOwner(w)
  const { pos, failed: posFailed, retry: retryPos } = usePosConfig()
  const [kind, setKind] = useState<Kind>(kindOf(initial?.mode, initial?.codGoodsIdr ?? 0))
  // Packing and the counter fee travel with a `Cek Ongkir Cepat` handoff (same request, DEC-237).
  const [feeMode, setFeeMode] = useState<Mode>(initial?.mode && !["none", "dfod"].includes(initial.mode) ? initial.mode : "buyer_bears_fee")
  const [area, setArea] = useState<Area | null>(initial?.area ?? null)
  const [gram, setGram] = useState(initial?.gram ?? 1000)
  const [dims, setDims] = useState(initial?.dims ? { l: String(initial.dims.l), w: String(initial.dims.w), h: String(initial.dims.h) } : { l: "", w: "", h: "" })
  const [goods, setGoods] = useState(initial?.codGoodsIdr ? initial.codGoodsIdr.toLocaleString("id-ID") : "")
  const [declared, setDeclared] = useState(initial?.declaredValueIdr ? initial.declaredValueIdr.toLocaleString("id-ID") : "")
  const [dg, setDg] = useState(initial?.dangerousGoods === true)
  const [tab, setTab] = useState<"regular" | "cargo">("regular")
  // The owner's margin view starts from Printer & Struk › `showCommission` until the owner toggles it on this screen.
  const [marginOverride, setMarginOverride] = useState<boolean | null>(null)
  // Owner defaults from Pengaturan › Packing & Biaya / Printer & Struk (DEC-225): packing catalogue, counter fee.
  const [packing, setPacking] = useState<string>(initial?.packingName ?? "")
  const [serviceFee, setServiceFee] = useState(initial?.serviceFee ?? true)
  const showMargin = marginOverride ?? pos?.showCommission === true
  const toggleMargin = () => setMarginOverride(!showMargin)
  const packingIdr = pos?.packingItems.find((i) => i.name === packing)?.priceIdr ?? 0
  const hooksRef = useRef(hooks)
  useLayoutEffect(() => {
    hooksRef.current = hooks
  })
  useEffect(() => {
    hooksRef.current.onForm?.({ areaLabel: area?.label ?? null, packingName: packing })
  }, [area?.label, packing])
  // Biaya Layanan Loket applies to Non-COD and COD Ongkir only (never COD Barang).
  const feeAllowed = kind !== "cod_goods"
  const serviceFeeIdr = feeAllowed && serviceFee && pos?.serviceFeeIdr ? pos.serviceFeeIdr : 0
  const [data, setData] = useState<QuoteResponse | null>(null)
  const [req, setReq] = useState<QuoteRequest | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const mode: Mode = kind === "non_cod" ? "none" : kind === "cod_shipping" ? "dfod" : feeMode

  // The request the form describes right now; a selection is valid only while it equals the last quoted one.
  const current: QuoteRequest = { destinationAreaId: area?.id ?? "", mode, weightGram: gram }
  const dimL = wholeCm(dims.l)
  const dimW = wholeCm(dims.w)
  const dimH = wholeCm(dims.h)
  // A half-filled size is part of the request and named in `missing`: rates without the volume are never sold for it.
  const sized = !!(dims.l || dims.w || dims.h)
  if (sized) Object.assign(current, { lengthCm: dimL, widthCm: dimW, heightCm: dimH })
  if (kind === "cod_goods") current.codGoodsIdr = Number(goods.replace(/\D/g, ""))
  if (kind === "non_cod" && declared) current.declaredValueIdr = Number(declared.replace(/\D/g, ""))
  if (dg) current.dangerousGoods = true
  if (packingIdr) current.packingIdr = packingIdr
  if (serviceFeeIdr) current.serviceFeeIdr = serviceFeeIdr
  const currentKey = JSON.stringify(current)
  const quotedKey = req ? JSON.stringify(req) : null
  const stale = quotedKey !== null && quotedKey !== currentKey
  // Tell the parent once per edit that the selection no longer matches the form (it drops it).
  useEffect(() => {
    if (stale) hooksRef.current.onStale?.()
  }, [stale, currentKey])

  // Only the latest submit may publish, and only while the form still describes its request.
  const generation = useRef(0)
  const lastSubmit = useRef(0)
  const attempted = useRef<string | null>(null)
  // The auto-quote timer re-reads these when it fires (Sol R1-5), and a manual submit cancels it.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keys = useRef({ current: "", quoted: null as string | null })
  // Editing the form supersedes any quote still in flight; a different request also forgets the attempted key, so
  // going A → B → back to A while A was in flight re-quotes A (its answer was discarded as superseded).
  useEffect(() => {
    generation.current++
    if (attempted.current && attempted.current !== currentKey) attempted.current = null
  }, [currentKey])
  const volumetricGram = dimL > 0 && dimW > 0 && dimH > 0 ? (dimL * dimW * dimH) / 6 : 0
  async function submit(e?: FormEvent) {
    e?.preventDefault()
    // Without the counter settings the fee and the packing would be missing from the price without a word.
    if (!pos) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const mine = ++generation.current
    lastSubmit.current = mine
    setLoading(true)
    setError(null)
    setErrors({})
    hooksRef.current.onStale?.()
    const body = current
    attempted.current = JSON.stringify(body)
    try {
      const r = await api<QuoteResponse>("/quotes", { body })
      // Superseded by an edit or a newer submit: publish nothing.
      if (mine !== generation.current) return
      setData(r)
      setReq(body)
      hooksRef.current.onQuoted?.(body, r.cards)
      // Auto-Cargo: a Non-COD parcel of 5 kg or more (actual or volumetric) opens the Cargo tab when cargo is offered.
      const cargoOffered = r.cards.some((c) => c.serviceClass === "cargo" && c.available)
      setTab(mode === "none" && (gram >= 5000 || volumetricGram >= 5000) && cargoOffered ? "cargo" : "regular")
    } catch (err) {
      if (mine !== generation.current) return
      if (err instanceof ApiError) {
        setErrors(err.body.field_errors)
        setError(Object.keys(err.body.field_errors).length ? null : err.body.message)
      } else setError("Cek ongkir gagal. Coba lagi.")
      setData(null)
      setReq(null)
    } finally {
      if (mine === lastSubmit.current) setLoading(false)
    }
  }

  /** Forget the destination and every result of it (another recipient, `Ganti`): section 4 and 5 go back to empty. */
  function clearQuoteDestination() {
    generation.current++
    attempted.current = null
    setArea(null)
    setData(null)
    setReq(null)
    setErrors({})
    setError(null)
    hooksRef.current.onStale?.()
  }

  // Same 10–100,000 g bounds as the Worker (Sol R1-2): a cleared or out-of-range weight is never quoted.
  // `missing` names each unmet rule so the panel can say what to fix; `ready` also waits for the counter settings (fee, packing).
  const missing = [
    !/^[0-9a-f]{24}$/.test(current.destinationAreaId) ? "tujuan" : null,
    !isWeightInBounds(gram) ? "berat (10 g–100 kg)" : null,
    sized && !(dimL > 0 && dimW > 0 && dimH > 0) ? "ukuran (P, L dan T, atau kosongkan)" : null,
    kind === "cod_goods" && (current.codGoodsIdr ?? 0) < 10_000 ? "harga barang COD (min. Rp 10.000)" : null,
  ].filter((x): x is string => !!x)
  const ready = pos !== null && missing.length === 0
  useLayoutEffect(() => {
    keys.current = { current: currentKey, quoted: quotedKey }
  })
  useEffect(() => {
    if (!hooks.auto || !ready || currentKey === quotedKey || currentKey === attempted.current) return
    const key = currentKey
    timer.current = setTimeout(() => {
      timer.current = null
      // Re-check when it fires: a manual `Cek Ongkir` (or an edit) in the meantime already covers this request.
      if (keys.current.current !== key || keys.current.quoted === key || attempted.current === key) return
      void submit()
    }, AUTO_QUOTE_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hooks.auto, ready, currentKey, quotedKey])

  const inTab = data?.cards.filter((c) => c.serviceClass === tab) ?? []
  // Cheapest first among the available services; the ones that do not qualify (with their reason) at the bottom.
  const cards = inTab.filter((c) => !c.notServed).sort((a, b) => Number(b.available) - Number(a.available) || (a.available && b.available ? priceOf(req?.mode ?? mode, a) - priceOf(req?.mode ?? mode, b) : 0))
  const notServed = inTab.filter((c) => c.notServed === "refused").map((c) => c.name)
  const counts = { regular: data?.cards.filter((c) => c.serviceClass === "regular" && c.available).length ?? 0, cargo: data?.cards.filter((c) => c.serviceClass === "cargo" && c.available).length ?? 0 }

  return {
    owner, pos, posFailed, retryPos, kind, setKind, feeMode, setFeeMode, area, setArea, gram, setGram, dims, setDims, goods, setGoods, declared, setDeclared, dg, setDg,
    tab, setTab, showMargin, toggleMargin, packing, setPacking, serviceFee, setServiceFee, feeAllowed, mode,
    data, req, errors, error, loading, stale, ready, missing, submit, cards, notServed, counts, clearQuoteDestination,
  }
}
export type QuoteForm = ReturnType<typeof useQuoteForm>
