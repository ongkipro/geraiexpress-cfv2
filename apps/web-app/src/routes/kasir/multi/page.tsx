import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { DownloadIcon, PlusIcon, Trash2Icon, UploadIcon, UserPlusIcon } from "lucide-react"
import { AreaPicker } from "../../../components/area-picker"
import { Button } from "../../../components/ui/button"
import { Field, FieldError, FieldLabel } from "../../../components/ui/field"
import { Input } from "../../../components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "../../../components/ui/toggle-group"
import { api, ApiError } from "../../../lib/api"
import { sanitizeDigits, sanitizePhone } from "../../../lib/input"
import { addressRoom, LABEL_INPUT_MAX, nameRoom } from "../../../lib/label-room"
import { LabelRoomNote } from "../../../components/label-room-note"
import { LoadingState, PageTitle } from "../../../shell/states"
import { PresetPicker, type MaskPreset } from "../../../components/masking/preset-picker"
import { rp, StepTitle } from "../quote-panel"
import { PartyPicker, type Contact } from "../../kiriman/detail"
import { SenderForm } from "../../kontak/pengirim"
import { ContactDialog } from "../../kontak/shared"
import { SectionCard, StickyActionBar } from "../../../components/admin/page"
import { FormAlert } from "../../../components/auth/auth-card"
import { CourierLogo } from "../../../components/admin/courier-logo"
import { PickupChip } from "../pickup-chip"
import { bulkKey, readBulkDraft, writeBulkDraft, type Cells } from "./draft"
import { usePosConfig } from "../../../lib/pos-config"
import { readXlsxToCsv, XLSX_MIME, XlsxError } from "../../../lib/xlsx-reader"
import { isOwner, useWorkspace } from "../../../shell/workspace"
import { cn } from "cn"

// `/kasir/multi` Paket Massal setup (visual 07, spec 03 §1.3): sender → courier + COD mode → rows by hand or CSV
// upload (≤ 200 rows, 1 MB). The server parses and validates every row; checking continues on the batch page.
// DEC-251: pickup chip in the header, courier cards (Reguler / Cargo tabs; cargo is Non-COD only, `service_class` from
// `GET /bulk/services`), and `.xlsx` read in the browser into the same CSV the endpoint already accepts.
interface Service { code: string; name: string; cargo: boolean; cod: boolean; minGoodsIdr: number | null; maxGoodsIdr: number | null }
let nextRowId = 1
const makeRow = (): Cells => ({ id: `r${nextRowId++}`, name: "", phone: "", street: "", area: null, weightGram: "1000", codIdr: "", declaredIdr: "", content: "" })
const MODES = [
  { id: "none", label: "Non-COD" },
  { id: "buyer_bears_fee", label: "COD · dibayar penerima" },
  { id: "sender_bears_fee", label: "COD · dipotong pengirim" },
]

export function PaketMassalPage() {
  const navigate = useNavigate()
  const w = useWorkspace()
  const { pos: cfg, failed: cfgFailed } = usePosConfig()
  // Typed before a reload or a look at another page: the same tab brings it back.
  const key = bulkKey(w.tenant.id, w.user.id)
  const [kept] = useState(() => readBulkDraft(key))
  const [restored, setRestored] = useState(kept !== null)
  const [sender, setSender] = useState<Contact | null>(kept?.sender ?? null)
  const [preset, setPreset] = useState<MaskPreset>(kept?.preset ?? "standar_gerai")
  // As at the counter: another sender starts again from the gerai's default preset.
  const pickSender = (c: Contact | null) => {
    setPreset("standar_gerai")
    setSender(c)
  }
  const [services, setServices] = useState<Service[] | null>(null)
  const [service, setService] = useState(kept?.service ?? "")
  const [tab, setTab] = useState<"regular" | "cargo">(kept?.tab ?? "regular")
  const [mode, setMode] = useState(kept?.mode ?? "none")
  const [rows, setRows] = useState<Cells[]>(() => kept?.rows.map((r) => ({ ...r, id: makeRow().id })) ?? [makeRow()])
  useEffect(() => writeBulkDraft(key, { sender, preset, service, tab, mode, rows }), [key, sender, preset, service, tab, mode, rows])
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [servicesError, setServicesError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [addingSender, setAddingSender] = useState(false)
  const [senderPrefill, setSenderPrefill] = useState("")
  const [senderSheetKey, setSenderSheetKey] = useState(0)
  const senderModalGenRef = useRef(0)
  const openNewSender = (q: string) => {
    senderModalGenRef.current += 1
    setSenderPrefill(q)
    setSenderSheetKey(senderModalGenRef.current)
    setAddingSender(true)
  }
  const closeNewSender = () => {
    senderModalGenRef.current += 1
    setSenderSheetKey(senderModalGenRef.current)
    setAddingSender(false)
    setSenderPrefill("")
  }
  const savedSenderIf = (gen: number, item?: Contact) => {
    if (gen !== senderModalGenRef.current) return
    closeNewSender()
    if (item) pickSender(item)
  }
  function startOver() {
    setRestored(false)
    pickSender(null)
    setRows([makeRow()])
    setErrors({})
    setMsg(null)
  }
  const svcGen = useRef(0)
  // Sol R2-4: the services may arrive after the operator already opened the Cargo tab — the default comes from the tab
  // open at that moment (none when that tab is empty), never a hidden Reguler service.
  const tabRef = useRef(tab)
  useLayoutEffect(() => {
    tabRef.current = tab
  })
  const fetchServices = useCallback(() => {
    const mine = ++svcGen.current
    api<{ items: Service[] }>("/bulk/services").then((r) => {
      if (mine !== svcGen.current) return
      setServicesError(null)
      setServices(r.items)
      const cargo = tabRef.current === "cargo"
      // A restored service may have been switched off since.
      setService((cur) => (r.items.some((s) => s.code === cur) ? cur : (r.items.find((s) => s.cargo === cargo)?.code ?? "")))
    }).catch((e) => {
      if (mine !== svcGen.current) return
      setServicesError(e instanceof ApiError ? e.body.message : "Daftar ekspedisi tidak dapat dimuat.")
    })
  }, [])
  const loadServices = useCallback(() => {
    setServicesError(null)
    fetchServices()
  }, [fetchServices])
  useEffect(() => {
    fetchServices()
    const g = svcGen
    return () => { g.current++ }
  }, [fetchServices])
  const chosen = services?.find((s) => s.code === service)
  // Cargo (and any service without COD) ships Non-COD only: the COD choice is locked to `none`.
  // Sol R1-7: the Cargo tab is Non-COD even before (or without) a card; the chosen service must belong to the open tab.
  const codLock = tab === "cargo" || chosen?.cargo ? "Kargo hanya Non-COD." : chosen && !chosen.cod ? "Layanan ini tidak mendukung COD." : null
  const needsValue = !!chosen?.minGoodsIdr
  const noCod = mode === "none" || !!codLock
  // Only a Non-COD row sends its goods value; on a COD row the COD amount is the value.
  const isCod = (r: Pick<Cells, "codIdr">) => !noCod && Number(r.codIdr) > 0
  const serviceOk = !!chosen && chosen.cargo === (tab === "cargo")
  const codInfo =
    codLock ??
    (mode !== "none"
      ? "Baris tanpa nominal COD dikirim Non-COD."
      : file
        ? "Baris berkas dengan nominal COD tetap dikirim COD, biaya dibayar penerima. Kosongkan kolom COD untuk Non-COD."
        : null)
  const cards = (services ?? []).filter((s) => s.cargo === (tab === "cargo"))
  function choose(s: Service) {
    setService(s.code)
    if (s.cargo || !s.cod) setMode("none")
  }
  function switchTab(t: "regular" | "cargo") {
    setTab(t)
    if (t === "cargo") setMode("none")
    // Keep the chosen service visible: a tab switch picks the first service of that tab unless one is already there;
    // an empty tab (every cargo courier switched off) keeps NO hidden selection from the other tab (Sol R1-7).
    const first = (services ?? []).find((s) => s.cargo === (t === "cargo"))
    if (!first) setService("")
    else if (chosen?.cargo !== (t === "cargo")) choose(first)
  }
  function onCardKey(e: KeyboardEvent<HTMLDivElement>) {
    // WAI-ARIA radio group: arrows move from the focused card (wrapping) and select it.
    if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key) || !cards.length) return
    e.preventDefault()
    const at = cards.findIndex((s) => `layanan-${s.code}` === (document.activeElement as HTMLElement | null)?.id)
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1
    const next = cards[at < 0 ? 0 : (at + step + cards.length) % cards.length]!
    choose(next)
    document.getElementById(`layanan-${next.code}`)?.focus()
  }
  const set = <K extends keyof Cells>(i: number, k: K, v: Cells[K]) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  // Sol R1-4: a new pick replaces the previous file at once (even when it is then rejected), only the latest pick
  // may publish its result, and `Periksa Baris` waits while a file is being read.
  const pickGen = useRef(0)
  const [reading, setReading] = useState(false)
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = "" // picking the same file again (after fixing it) fires `change` again
    if (!f) return
    const mine = ++pickGen.current
    // Sol R2-3: a new pick ends any earlier read's `Membaca berkas…` state at once, even when this file is rejected.
    setReading(false)
    setFile(null)
    setErrors({})
    if (f.size > 1024 * 1024) return setErrors({ file: "Berkas lebih dari 1 MB." })
    const xlsx = /\.xlsx$/i.test(f.name) || f.type === XLSX_MIME
    if (!xlsx && !/\.csv$/i.test(f.name) && f.type !== "text/csv") return setErrors({ file: "Pilih berkas Excel .xlsx atau .csv." })
    setReading(true)
    try {
      const text = xlsx ? await readXlsxToCsv(await f.arrayBuffer()) : await f.text()
      if (mine !== pickGen.current) return
      setFile({ name: f.name, text })
    } catch (err) {
      if (mine !== pickGen.current) return
      // Only the reader's own messages are Indonesian; a failed file read by the browser is not.
      setErrors({ file: err instanceof XlsxError ? err.message : "Berkas tidak dapat dibaca." })
    } finally {
      if (mine === pickGen.current) setReading(false)
    }
  }
  async function submit() {
    if (pending) return
    // The field says how much is too long; it is brought on screen.
    const long = file ? undefined : rows.find((r) => nameRoom(r.name).error || addressRoom(r.street).error)
    if (long) return document.getElementById(`${nameRoom(long.name).error ? "n" : "a"}${long.id}`)?.focus()
    setPending(true)
    setMsg(null)
    setErrors({})
    try {
      const body = {
        senderId: sender?.id,
        serviceCode: service,
        codFeeMode: mode,
        maskPreset: preset,
        ...(file
          ? { csv: file.text, fileName: file.name }
          : {
              rows: rows
                // The picked district travels with its id, so the server does not match its text again.
                .map(({ id: _id, area, ...r }) => ({
                  ...r,
                  codIdr: noCod ? "" : r.codIdr,
                  declaredIdr: isCod(r) ? "" : r.declaredIdr,
                  ...(area ? { areaId: area.id, areaLabel: area.label, areaText: area.label.slice(0, 120), postalCode: area.postalCode ?? "" } : {}),
                }))
                .filter((r) => Object.values(r).some((v) => v && v !== "1000")),
            }),
      }
      const r = await api<{ id: string }>("/bulk", { body })
      writeBulkDraft(key, null)
      await navigate({ to: "/kiriman/massal/$batch", params: { batch: r.id } })
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.body.field_errors ?? {})
        setMsg(e.body.message)
      } else setMsg("Gagal menyimpan. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="pb-24 md:pb-0">
      {/* The pickup chip has its own row: beside the title a loaded address re-wrapped the description and moved the form. */}
      <PageTitle className="[&>div:last-child]:w-full" title="Paket Massal" description="Satu pengirim, maksimal 200 paket.">
        <PickupChip outlet={cfg?.outlet} owner={isOwner(w)} loaded={cfg !== null} failed={cfgFailed} />
      </PageTitle>
      <div className="flex flex-col gap-4 md:gap-5">
        {restored ? (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-tint px-4 py-2 text-base md:text-sm">
            Isian terakhir dikembalikan.
            <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={startOver}>Mulai Baru</Button>
          </div>
        ) : null}
        <SectionCard
          id="pengirim"
          title={<StepTitle n={1} done={!!sender} title="Pengirim" />}
          inlineAction
          action={
            !sender ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openNewSender("")}
                aria-label="Pengirim baru"
                className="border-primary/30 bg-brand-tint font-semibold text-primary shadow-2xs hover:border-primary/45 hover:bg-brand-tint-strong/60 hover:text-primary"
              >
                <UserPlusIcon aria-hidden /> Pengirim Baru
              </Button>
            ) : undefined
          }
        >
          {sender ? (
            <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base md:text-sm"><span className="font-medium">{sender.display_brand_name ?? sender.true_name}</span> <span className="text-muted-foreground tabular-nums">{sender.true_phone}</span></p>
              <Button variant="outline" onClick={() => pickSender(null)}>Ganti</Button>
            </div>
            <div className="mt-4 border-t border-slate-100 pt-4">
              <PresetPicker key={sender.id} value={preset} onChange={setPreset} cod={mode !== "none"} reseller={sender.sender_kind === "reseller_dropship"} preview={{ sender: sender.true_name ?? "Pengirim", brand: sender.display_brand_name ?? null, outlet: w.tenant.name, recipientPhone: null }} />
              {errors.maskPreset ? <div className="mt-2"><FormAlert>{errors.maskPreset}</FormAlert></div> : null}
            </div>
            </>
          ) : (
            <PartyPicker kind="senders" value={sender} onPick={pickSender} onCreateNew={(q) => openNewSender(q)} />
          )}
          {errors.senderId ? <div className="mt-2"><FormAlert>{errors.senderId}</FormAlert></div> : null}
          <ContactDialog
            open={addingSender}
            onOpenChange={(o) => {
              if (!o) closeNewSender()
              else setAddingSender(true)
            }}
            title="Pengirim Baru"
            description="Data tersimpan ke buku kontak dan langsung dipilih untuk paket massal ini."
          >
            {addingSender ? (
              <SenderForm
                key={senderSheetKey}
                sender={null}
                owner={isOwner(w)}
                initialQuery={senderPrefill}
                onSaved={(item) => savedSenderIf(senderSheetKey, item)}
                onCancel={closeNewSender}
              />
            ) : null}
          </ContactDialog>
        </SectionCard>

        <SectionCard id="layanan" title={<StepTitle n={2} done={serviceOk} title="Ekspedisi & COD untuk semua baris" />}>
          <div className="flex flex-col gap-4">
          <ToggleGroup value={[tab]} onValueChange={(v) => v[0] && switchTab(v[0] as typeof tab)} variant="outline" spacing={0} aria-label="Kategori layanan" className="grid w-full grid-cols-1 gap-1.5 sm:inline-flex sm:w-auto sm:gap-0">
            <ToggleGroupItem value="regular" className="max-sm:h-auto max-sm:min-h-11 max-sm:rounded-lg! max-sm:border-l! max-sm:aria-pressed:shadow-[inset_0_0_0_1px_var(--color-primary)]!">Reguler</ToggleGroupItem>
            <ToggleGroupItem value="cargo" className="whitespace-normal text-center leading-tight max-sm:h-auto max-sm:min-h-11 max-sm:rounded-lg! max-sm:border-l! max-sm:aria-pressed:shadow-[inset_0_0_0_1px_var(--color-primary)]!">Kargo ≥ 5 kg (Non-COD)</ToggleGroupItem>
          </ToggleGroup>
          {servicesError ? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-danger">
              <span>{servicesError}</span>
              <Button type="button" variant="outline" size="sm" onClick={loadServices}>Coba Lagi</Button>
            </div>
          ) : services === null ? (
            <LoadingState label="Memuat ekspedisi" rows={2} />
          ) : cards.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-base text-muted-foreground md:text-sm">Tidak ada layanan pada kategori ini.</p>
          ) : (
            <div role="radiogroup" aria-label="Ekspedisi untuk semua baris" className="grid grid-cols-[repeat(auto-fit,minmax(min(10.5rem,100%),1fr))] gap-2.5" onKeyDown={onCardKey}>
              {cards.map((s) => {
                const checked = s.code === service
                // One tab stop: the chosen card when it is in this tab, else the first card.
                const tabStop = cards.some((x) => x.code === service) ? checked : s === cards[0]
                return (
                  <div
                    key={s.code}
                    id={`layanan-${s.code}`}
                    role="radio"
                    aria-checked={checked}
                    tabIndex={tabStop ? 0 : -1}
                    onClick={() => choose(s)}
                    onKeyDown={(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), choose(s))}
                    className={cn(
                      "flex min-h-11 cursor-pointer flex-col items-start gap-2 rounded-lg border p-3 transition-colors max-sm:flex-row max-sm:items-center max-sm:gap-3 max-sm:py-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      checked ? "border-primary bg-brand-tint/70" : "border-slate-200 bg-white hover:border-primary/40 hover:bg-brand-tint/50",
                    )}
                  >
                    <span className="flex w-full items-center justify-between gap-2 max-sm:contents">
                      <CourierLogo code={s.code} name={s.name} decorative />
                      <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full border max-sm:order-last max-sm:ml-auto", checked ? "border-primary" : "border-slate-300")}>
                        {checked ? <span className="size-2 rounded-full bg-primary" /> : null}
                      </span>
                    </span>
                    <span className="text-base font-medium text-slate-900 md:text-sm">{s.name}</span>
                  </div>
                )
              })}
            </div>
          )}
          {errors.serviceCode ? <p role="alert" className="text-base md:text-sm text-danger">{errors.serviceCode}</p> : null}
          <ToggleGroup value={[mode]} onValueChange={(v) => v[0] && setMode(v[0])} variant="outline" aria-label="Mode COD" aria-describedby={codInfo ? "mode-cod-info" : undefined} className="grid w-full grid-cols-1 gap-1.5 sm:inline-flex sm:w-auto sm:max-w-full sm:flex-wrap sm:gap-0">
            {MODES.map((m) => <ToggleGroupItem key={m.id} value={m.id} disabled={!!codLock && m.id !== "none"} className="max-md:h-auto max-md:min-h-11 max-md:max-w-full max-md:shrink max-md:whitespace-normal max-sm:rounded-lg! max-sm:border-l! max-sm:aria-pressed:shadow-[inset_0_0_0_1px_var(--color-primary)]!">{m.label}</ToggleGroupItem>)}
          </ToggleGroup>
          {codInfo ? <p id="mode-cod-info" className={cn("text-base md:text-sm", codLock ? "font-medium text-slate-900" : mode === "none" ? "font-medium text-warn" : "text-muted-foreground")}>{codInfo}</p> : null}
        </div>
        </SectionCard>

        <SectionCard id="baris" title={<StepTitle n={3} done={Boolean(file) || rows.some((r) => r.name.trim())} title="Daftar paket" />}>
          <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-base font-medium focus-within:ring-2 focus-within:ring-ring md:h-9 md:text-sm">
              <UploadIcon aria-hidden className="size-4" /> Unggah Excel/CSV
              <input type="file" accept={`.csv,.xlsx,text/csv,${XLSX_MIME}`} className="sr-only" onChange={pick} />
            </label>
            <a href="/api/app/bulk/template.csv" className="inline-flex h-11 items-center gap-2 px-2 text-base md:text-sm text-primary underline-offset-4 hover:underline"><DownloadIcon aria-hidden className="size-4" /> Unduh Template</a>
          </div>
          {errors.file ? <p role="alert" className="text-base md:text-sm text-danger">{errors.file}</p> : <p className="text-base md:text-sm text-muted-foreground">Excel atau CSV, maksimal 1 MB. Hanya sheet pertama yang dibaca.</p>}
          {file ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-tint px-3 py-1.5">
              <p className="text-base md:text-sm">Berkas <span className="font-medium">{file.name}</span> siap diperiksa.</p>
              <Button variant="ghost" onClick={() => setFile(null)}>Pakai isian manual</Button>
            </div>
          ) : (
            <ol className="@container flex flex-col divide-y border-y">
              {rows.map((r, i) => {
                const room = addressRoom(r.street)
                const nameSpace = nameRoom(r.name)
                return (
                <li key={r.id} className="grid gap-3 py-4 @[30rem]:grid-cols-2 @[44rem]:grid-cols-12">
                  <div className="flex items-center justify-between gap-2 @[30rem]:col-span-2 @[44rem]:col-span-12">
                    <p className="text-base md:text-sm font-medium">Baris {i + 1}</p>
                    <Button variant="ghost" aria-label={`Hapus baris ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><Trash2Icon aria-hidden /> Hapus</Button>
                  </div>
                  <Field className="@[44rem]:col-span-6"><FieldLabel htmlFor={`n${r.id}`}>Nama penerima</FieldLabel><Input id={`n${r.id}`} maxLength={LABEL_INPUT_MAX} value={r.name} onChange={(e) => set(i, "name", e.target.value)} aria-invalid={nameSpace.error ? true : undefined} aria-describedby={`nr${r.id}`} /><LabelRoomNote id={`nr${r.id}`} room={nameSpace} /></Field>
                  <Field className="@[44rem]:col-span-6"><FieldLabel htmlFor={`p${r.id}`}>No HP</FieldLabel><Input id={`p${r.id}`} type="tel" inputMode="tel" maxLength={20} value={r.phone} onChange={(e) => set(i, "phone", sanitizePhone(e.target.value))} /></Field>
                  <div className="@[30rem]:col-span-2 @[44rem]:col-span-12"><AreaPicker label="Kecamatan tujuan" value={r.area} onChange={(a) => set(i, "area", a)} /></div>
                  <Field className="@[30rem]:col-span-2 @[44rem]:col-span-12"><FieldLabel htmlFor={`a${r.id}`}>Alamat</FieldLabel><Input id={`a${r.id}`} maxLength={LABEL_INPUT_MAX} value={r.street} onChange={(e) => set(i, "street", e.target.value)} aria-invalid={room.error ? true : undefined} aria-describedby={`ar${r.id}`} /><LabelRoomNote id={`ar${r.id}`} room={room} /></Field>
                  <Field className="@[44rem]:col-span-3"><FieldLabel htmlFor={`i${r.id}`}>Isi paket</FieldLabel><Input id={`i${r.id}`} value={r.content} placeholder="Pakaian" maxLength={60} onChange={(e) => set(i, "content", e.target.value)} /></Field>
                  <Field className="@[44rem]:col-span-3"><FieldLabel htmlFor={`b${r.id}`}>Berat (gram)</FieldLabel><Input id={`b${r.id}`} inputMode="numeric" maxLength={6} className="tabular-nums" value={r.weightGram} onChange={(e) => set(i, "weightGram", sanitizeDigits(e.target.value, 6))} /></Field>
                  <Field className="@[44rem]:col-span-3"><FieldLabel htmlFor={`c${r.id}`}>COD (Rp)</FieldLabel><Input id={`c${r.id}`} inputMode="numeric" maxLength={9} className="tabular-nums" disabled={noCod} placeholder={noCod ? "Non-COD" : "0"} value={noCod ? "" : r.codIdr} onChange={(e) => set(i, "codIdr", sanitizeDigits(e.target.value, 9))} /></Field>
                  <Field className="@[44rem]:col-span-3"><FieldLabel htmlFor={`v${r.id}`}>Nilai barang (Rp)</FieldLabel><Input id={`v${r.id}`} inputMode="numeric" maxLength={9} className="tabular-nums" disabled={isCod(r)} value={isCod(r) ? "" : r.declaredIdr} onChange={(e) => set(i, "declaredIdr", sanitizeDigits(e.target.value, 9))} /></Field>
                </li>
                )
              })}
            </ol>
          )}
          {!file ? <div><Button variant="outline" disabled={rows.length >= 200} onClick={() => setRows((rs) => [...rs, makeRow()])}><PlusIcon aria-hidden /> Tambah Baris</Button></div> : null}
          {errors.rows ? <FieldError>{errors.rows}</FieldError> : (
            <p className={cn("text-base md:text-sm", needsValue ? "font-medium text-warn" : "text-muted-foreground")}>
              {needsValue ? `Nilai barang wajib untuk kiriman Non-COD kurir ini (${rp(chosen.minGoodsIdr!)}${chosen.maxGoodsIdr ? ` – ${rp(chosen.maxGoodsIdr)}` : ""}), dasar penggantian bila paket hilang atau rusak.` : "Nilai barang Non-COD menjadi dasar penggantian bila paket hilang atau rusak."}
            </p>
          )}
        </div>
        </SectionCard>

        {msg ? <FormAlert>{msg}</FormAlert> : null}
        {/* Phones: the single primary stays in reach under a long list of rows (DEC-260 §1.5; the bottom nav is off here). */}
        <StickyActionBar mode="responsive" className="flex-wrap">
          <Button size="lg" className="max-md:flex-1" disabled={pending || reading || !sender || !serviceOk} onClick={submit}>{pending ? "Memeriksa…" : reading ? "Membaca berkas…" : "Periksa Baris"}</Button>
          <Link to="/kiriman/massal" className="inline-flex h-11 items-center px-2 text-base md:text-sm text-primary underline-offset-4 hover:underline">Riwayat Massal</Link>
          {!sender ? <span className="text-xs text-muted-foreground max-md:order-first max-md:w-full">Pilih pengirim dulu.</span> : !serviceOk ? <span className="text-xs text-muted-foreground max-md:order-first max-md:w-full">Pilih ekspedisi pada kategori yang aktif.</span> : null}
        </StickyActionBar>
      </div>
    </div>
  )
}
