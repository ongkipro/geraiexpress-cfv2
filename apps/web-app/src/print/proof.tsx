import { useEffect, useState } from "react"
import { ReceiptTextIcon } from "lucide-react"
import { Button } from "../components/ui/button"
import { api } from "../lib/api"
import { connectBluetooth, deviceDensity, fetchPrint, fetchRollPreview, PrintError, printPdf, printRollHtml, type Format } from "./print"

/**
 * `Cetak Ulang Bukti` (visual 05 §4): the sender's stub (100×50 mm) or 58 mm receipt alone after a later payment. No
 * parcel label comes out and `print_count` stays as it is, so no reason is asked.
 */
export function ProofButton({ slug }: { slug: string }) {
  const [format, setFormat] = useState<Format>("label_10x15_with_stub")
  // Like the print sheet: a quick press never prints in the built-in default instead of the gerai's saved format.
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    api<{ format: Format }>("/print/settings").then((s) => setFormat(s.format)).catch(() => undefined).finally(() => setReady(true))
  }, [])
  async function print() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      if (format === "roll_58mm") {
        const write = await connectBluetooth()
        // Without Bluetooth (USB printer, iPhone, chooser closed) the same receipt goes to the system print dialog.
        if (write) await write(new Uint8Array(await (await fetchPrint({ slugs: [slug], format, part: "proof", density: deviceDensity() })).blob.arrayBuffer()))
        else printRollHtml(await fetchRollPreview(slug, { part: "proof" }), deviceDensity(), `Bukti INV ${slug.toUpperCase()}`)
      } else printPdf((await fetchPrint({ slugs: [slug], format, part: "proof" })).blob)
    } catch (e) {
      setError(e instanceof PrintError ? e.message : "Gagal mencetak bukti. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" variant="outline" size="sm" onClick={print} disabled={pending || !ready}>
        <ReceiptTextIcon aria-hidden /> {pending ? "Menyiapkan…" : "Cetak Ulang Bukti"}
      </Button>
      {error ? <p role="alert" className="max-w-52 text-right text-sm text-danger md:text-xs">{error}</p> : null}
    </div>
  )
}
