import { useEffect, useRef, useState } from "react"
import { qrSvg } from "@gx/thermal-print"
import { CheckIcon, DownloadIcon, PrinterIcon, ScissorsIcon } from "lucide-react"
import { Button } from "../components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../components/ui/field"
import { Input } from "../components/ui/input"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../components/ui/sheet"
import { Skeleton } from "../components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group"
import { api } from "../lib/api"
import {
  code128Svg,
  connectBluetooth,
  deviceDensity,
  fetchPrint,
  fetchRollPreview,
  FORMAT_LABEL,
  FORMAT_SUB,
  PAPER_HINT,
  PrintError,
  printPdf,
  printRollHtml,
  setDeviceDensity,
  type Format,
  type RollPreviewLine,
} from "./print"

// Print drawer (visual 04 §5): the saved paper in one line (`Ganti kertas` opens the four choices), one large `Cetak`, the
// other ways to print, then the live preview for both 100 mm PDFs and 58 mm rolls; density toggle for the
// roll, and a duplicate-print guard (`Cetak Ulang Label (sudah dicetak n×)` + reason).
const FORMATS: Format[] = ["label_10x15_with_stub", "label_10x10", "label_10x15", "roll_58mm"]

const svgDataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

export function RollPaperPreview({ lines, density, bare = false }: { lines: RollPreviewLine[]; density: "normal" | "tebal"; bare?: boolean }) {
  // Container-query font sizing (`100cqi / 20.6`) keeps all 32 monospace columns strictly inside the 58 mm paper at
  // any card width (sidebar 308px, PrintDrawer, Zoom modal, or 390px phone) — zero horizontal overflow.
  const paper = (
    <div
      aria-label="Pratinjau label 58 mm"
      className={`mx-auto w-full max-w-[272px] overflow-hidden rounded-sm border border-slate-200 bg-white px-2.5 py-3 text-slate-950 shadow-sm ${density === "tebal" ? "font-semibold" : ""}`}
    >
      <div className="[container-type:inline-size] w-full overflow-hidden">
        {/* Exactly 32 columns wide and centred on the paper: bars, rules and centred text share one edge. */}
        <div className="mx-auto w-[32ch] max-w-full font-mono text-[clamp(7.5px,calc(100cqi/20.6),11px)] leading-[1.38]">
          {lines.map((line, i) => {
            if ("cut" in line) {
              return (
                <div key={i} className="my-2 flex items-center gap-1.5 border-t border-dashed border-slate-400 pt-1 text-[10px] text-slate-500">
                  <ScissorsIcon className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">Potong kertas di sini</span>
                </div>
              )
            }
            if ("barcode" in line) {
              const svg = code128Svg(line.barcode)
              return (
                <div key={i} className="my-1.5 flex flex-col items-center py-0.5" aria-label={`Barcode ${line.barcode}`}>
                  {svg ? (
                    <img src={svgDataUri(svg)} alt={`Barcode ${line.barcode}`} className="h-9 w-full object-fill" />
                  ) : null}
                </div>
              )
            }
            if ("qr" in line) {
              return (
                <div key={i} className="my-2 flex flex-col items-center gap-1 text-[10px] text-slate-600">
                  <img
                    src={svgDataUri(qrSvg(line.qr, { title: "QR Lacak Situs Gerai" }))}
                    alt={`QR lacak ${line.qr}`}
                    className="size-20 rounded border border-slate-200 bg-white"
                  />
                  <span className="font-sans text-[10px] text-slate-600">Pindai QR lacak di situs gerai</span>
                </div>
              )
            }
            const isCutMarker = line.text.includes("Potong di sini")
            if (isCutMarker) {
              return (
                <div key={i} className="my-2 flex items-center gap-1.5 border-y border-dashed border-slate-400 py-1 text-[10px] font-medium text-slate-600">
                  <ScissorsIcon className="size-3 shrink-0" aria-hidden />
                  <span className="mx-auto truncate">Potong di sini — bukti pengirim</span>
                </div>
              )
            }
            return (
              <div
                key={i}
                className={`overflow-hidden whitespace-pre ${line.invert ? "my-0.5 bg-slate-950 text-white" : ""} ${line.bold ? "font-bold" : ""}`}
              >
                {line.text || "\u00a0"}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
  if (bare) return paper
  return <div className="rounded-xl border border-slate-200 bg-slate-100/90 p-3">{paper}</div>
}

/** `defaultOpen`: right after issue the sheet is already open; `notice` is what the counter must still see behind it. */
export function PrintDrawer({ slug, printCount, firstPrintedAt, onPrinted, defaultOpen = false, notice }: { slug: string; printCount: number; firstPrintedAt: number | null; onPrinted: () => void; defaultOpen?: boolean; notice?: string }) {
  const [open, setOpen] = useState(defaultOpen)
  const [format, setFormat] = useState<Format>("label_10x15_with_stub")
  const [choosing, setChoosing] = useState(false)
  const paperRef = useRef<HTMLButtonElement>(null)
  const [density, setDensity] = useState<"normal" | "tebal">(deviceDensity)
  const [reason, setReason] = useState("")
  const [pdfPreview, setPdfPreview] = useState<{ key: string; url: string | null }>({ key: "", url: null })
  const [rollPreview, setRollPreview] = useState<{ key: string; lines: RollPreviewLine[] }>({ key: "", lines: [] })
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  // An auto-opened sheet waits for the outlet's saved format, so a quick `Cetak` never uses the built-in default.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    api<{ format: Format }>("/print/settings").then((s) => setFormat(s.format)).catch(() => undefined).finally(() => setReady(true))
  }, [])

  const pdfKey = open && ready && format !== "roll_58mm" ? `${slug}:${format}` : ""
  const rollKey = open && ready && format === "roll_58mm" ? `${slug}:roll_58mm` : ""
  const previewUrl = pdfKey && pdfPreview.key === pdfKey ? pdfPreview.url : null
  const rollLines = rollKey && rollPreview.key === rollKey ? rollPreview.lines : null
  const previewLoading = Boolean((pdfKey && pdfPreview.key !== pdfKey && !error) || (rollKey && rollPreview.key !== rollKey && !error))

  useEffect(() => {
    if (!pdfKey) return
    let alive = true
    fetchPrint({ slugs: [slug], format, preview: true, as: "svg" })
      .then(async ({ blob }) => {
        const svg = await blob.text()
        if (!alive) return
        setError(null)
        setPdfPreview({ key: pdfKey, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` })
      })
      .catch((e) => {
        if (!alive) return
        setPdfPreview({ key: pdfKey, url: null })
        setError(e instanceof PrintError ? e.message : "Pratinjau gagal dimuat.")
      })
    return () => {
      alive = false
    }
  }, [pdfKey, format, slug])

  useEffect(() => {
    if (!rollKey) return
    let alive = true
    fetchRollPreview(slug)
      .then((lines) => {
        if (!alive) return
        setError(null)
        setRollPreview({ key: rollKey, lines })
      })
      .catch((e) => {
        if (!alive) return
        setRollPreview({ key: rollKey, lines: [] })
        setError(e instanceof PrintError ? e.message : "Pratinjau 58 mm gagal dimuat.")
      })
    return () => {
      alive = false
    }
  }, [rollKey, slug])

  const reprint = printCount > 0
  const time = firstPrintedAt ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(firstPrintedAt) : ""

  async function go(mode: "auto" | "pdf" | "download") {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      if (format === "roll_58mm" && mode === "auto") {
        // Connect first: the print is recorded (print_count) only when the printer is really there.
        const write = await connectBluetooth()
        if (!write) {
          setError("Printer Bluetooth tidak tersedia. Gunakan Cetak lewat Sistem.")
          return
        }
        const { blob } = await fetchPrint({ slugs: [slug], format, reason: reprint ? reason : undefined, density })
        // Counted from here on, also when the printer stops halfway: the next try needs the field for its reason.
        onPrinted()
        await write(new Uint8Array(await blob.arrayBuffer()))
        return
      } else if (format === "roll_58mm") {
        // USB printers and browsers without Bluetooth: the same 58 mm roll through the system print dialog.
        printRollHtml(await fetchRollPreview(slug, { reason: reprint ? reason : undefined }), density, `Label INV ${slug.toUpperCase()}`)
      } else {
        const { blob } = await fetchPrint({ slugs: [slug], format, reason: reprint ? reason : undefined, density })
        if (mode === "download") {
          const url = URL.createObjectURL(blob)
          const a = document.createElement("a")
          a.href = url
          a.download = `label-${slug}.pdf`
          a.click()
          setTimeout(() => URL.revokeObjectURL(url), 10_000)
        } else if (mode === "pdf") {
          const url = URL.createObjectURL(blob)
          const tab = window.open(url, "_blank")
          if (tab) tab.opener = null
          else printPdf(blob)
          setTimeout(() => URL.revokeObjectURL(url), 60_000)
        } else {
          printPdf(blob)
        }
      }
      onPrinted()
    } catch (e) {
      // The label was counted without this page knowing: the answer of an earlier press got lost.
      if (e instanceof PrintError && e.code === "REPRINT_REASON_REQUIRED") onPrinted()
      setError(e instanceof PrintError ? e.message : "Gagal mencetak. Coba lagi.")
    } finally {
      setPending(false)
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setError(null)
      setReason("")
      setChoosing(false)
    }
  }

  const reasonInvalid = reprint && reason.trim().length < 3
  return (
    <>
      {/* Phones: full width in the page's commit bar; a long reprint label wraps instead of running off the screen. */}
      <Button size="lg" variant={reprint ? "outline" : "default"} className={`max-md:h-auto max-md:min-h-11 max-md:w-full max-md:whitespace-normal ${reprint ? "border-warn text-warn" : ""}`} onClick={() => setOpen(true)}>
        <PrinterIcon aria-hidden /> {reprint ? <span>Cetak Ulang<span className="max-md:sr-only"> Label</span> (<span className="max-md:sr-only">sudah dicetak </span>{`${printCount}×${time ? ` · ${time}` : ""}`})</span> : "Cetak Label"}
      </Button>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="overflow-y-auto data-[side=right]:w-[92vw] data-[side=right]:sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Pratinjau & Atur Cetak</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-3 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            {notice ? <p className="rounded-lg bg-brand-tint px-3 py-2 text-base font-semibold text-primary tabular-nums">{notice}</p> : null}
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 leading-snug">
                <span className="block font-semibold text-slate-950">{FORMAT_LABEL[format]}</span>
                <span className="block text-sm text-muted-foreground md:text-xs">{PAPER_HINT[format]}</span>
              </p>
              <Button ref={paperRef} variant="ghost" className="text-primary" aria-expanded={choosing} aria-controls={choosing ? "pilih-kertas" : undefined} disabled={!ready} onClick={() => setChoosing((v) => !v)}>Ganti kertas</Button>
            </div>
            {choosing ? (
              <div id="pilih-kertas" role="radiogroup" aria-label="Format label" className="grid grid-cols-2 gap-2">
                {FORMATS.map((f) => {
                  const active = format === f
                  return (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        setFormat(f)
                        setChoosing(false)
                        // The chosen card goes away with the focus on it.
                        paperRef.current?.focus()
                      }}
                      className={`flex min-h-11 flex-col items-start gap-0.5 rounded-xl border px-3 py-2 text-left transition-colors ${active ? "border-primary bg-brand-tint text-primary ring-1 ring-primary/25" : "border-slate-200 bg-white text-slate-700 hover:border-primary/40 hover:bg-brand-tint/60"}`}
                    >
                      <span className="flex w-full items-start justify-between gap-1.5 text-sm font-semibold leading-snug">
                        <span>{FORMAT_LABEL[f]}</span>
                        {active ? <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden /> : null}
                      </span>
                      <span className="text-xs leading-snug text-muted-foreground">{FORMAT_SUB[f]}</span>
                    </button>
                  )
                })}
              </div>
            ) : null}
            {format === "roll_58mm" ? (
              <ToggleGroup
                value={[density]}
                onValueChange={(v) => {
                  const d = v[0] as "normal" | "tebal" | undefined
                  if (!d) return
                  setDensity(d)
                  setDeviceDensity(d)
                }}
                variant="outline"
                aria-label="Ketebalan tinta"
                className="self-start bg-white"
              >
                <ToggleGroupItem value="normal" className="h-11 px-3 text-sm md:h-8 md:px-2.5 md:text-xs">Normal</ToggleGroupItem>
                <ToggleGroupItem value="tebal" className="h-11 px-3 text-sm md:h-8 md:px-2.5 md:text-xs">Tebal</ToggleGroupItem>
              </ToggleGroup>
            ) : null}

            {reprint ? (
              <Field data-invalid={error && !reason ? true : undefined}>
                <FieldLabel htmlFor="alasan-ulang">Alasan cetak ulang (dicatat)</FieldLabel>
                <Input id="alasan-ulang" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Contoh: label sobek atau kertas macet" />
                <FieldDescription>Minimal 3 huruf.</FieldDescription>
              </Field>
            ) : null}

            {error ? <FieldError>{error}</FieldError> : null}

            <Button size="lg" className="w-full md:h-11" onClick={() => go("auto")} disabled={!ready || pending || reasonInvalid}>
              <PrinterIcon aria-hidden /> {pending ? "Menyiapkan…" : format === "roll_58mm" ? (reprint ? "Cetak Ulang Bluetooth" : "Cetak Bluetooth") : reprint ? "Cetak Ulang" : "Cetak"}
            </Button>
            <div className="-mt-2 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="flex-1" onClick={() => go("pdf")} disabled={!ready || pending || reasonInvalid}>{format === "roll_58mm" ? "Cetak lewat Sistem" : "Buka PDF"}</Button>
              {format !== "roll_58mm" ? (
                <Button variant="outline" size="sm" className="flex-1" onClick={() => go("download")} disabled={!ready || pending || reasonInvalid}><DownloadIcon aria-hidden /> Unduh PDF</Button>
              ) : null}
            </div>

            {previewLoading ? (
              <Skeleton className="h-[max(20rem,54vh)] w-full rounded-xl" aria-label="Memuat pratinjau label" />
            ) : format === "roll_58mm" && rollLines && rollLines.length > 0 ? (
              <RollPaperPreview lines={rollLines} density={density} />
            ) : previewUrl ? (
              <div className="rounded-xl border border-slate-200 bg-slate-100/90 p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Pratinjau</span>
                  <span>Cetak dengan skala 100%, tanpa margin</span>
                </div>
                <img
                  title="Pratinjau label"
                  alt={`Pratinjau ${FORMAT_LABEL[format]}`}
                  src={previewUrl}
                  className="mx-auto block h-auto w-full max-w-[356px] rounded-sm md:max-h-[max(20rem,calc(100dvh-20rem))] md:w-auto bg-white shadow-sm ring-1 ring-slate-300/80"
                />
              </div>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
