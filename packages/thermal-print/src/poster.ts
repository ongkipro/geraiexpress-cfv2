// Counter QR poster (visual 06 §4, visual 08 §2.3): one A4 or A5 page with the outlet name, a large QR of the mini-site
// and its address. White-label: the platform name is never printed.
import { drawQr, urlLines } from "./label"
import { PdfPage, renderSvg, textWidthMm, wrapMm } from "./pdf"

export type PosterSize = "A4" | "A5"
export const POSTER_SIZE_MM: Record<PosterSize, { w: number; h: number }> = { A4: { w: 210, h: 297 }, A5: { w: 148, h: 210 } }

export function posterPage(o: { outletName: string; host: string; size: PosterSize }): PdfPage {
  const { w, h } = POSTER_SIZE_MM[o.size]
  const p = new PdfPage(w, h)
  const k = w / 210 // laid out on A4, scaled for A5
  const cx = w / 2
  const maxW = 174 * k
  const line = (y: number, size: number, text: string, font: "R" | "B" = "R") => p.text(cx, y * k, size * k, text, { font, align: "center" })

  // Outlet name: at most two lines, shrunk until every word fits.
  let pt = 42
  let name = wrapMm(o.outletName, maxW, pt * k, "B", 99)
  while (pt > 14 && (name.length > 2 || name.some((l) => textWidthMm(l, pt * k, "B") > maxW))) name = wrapMm(o.outletName, maxW, --pt * k, "B", 99)
  name.slice(0, 2).forEach((l, i) => line((name.length > 1 ? 34 : 42) + i * 16, pt, l, "B"))

  line(68, 25, "Kirim & lacak paket dari HP Anda")
  const qr = 112 * k // leaves the 4-module quiet zone free above and below
  drawQr(p, `https://${o.host}`, cx - qr / 2, 86 * k, qr)
  line(226, 25, "Pindai dengan kamera HP", "B")
  line(238, 17, "Cek ongkir · Isi data kiriman · Lacak paket")
  urlLines(o.host, maxW, 20 * k).forEach((l, i) => line(258 + i * 9, 20, l))
  return p
}

export const posterSvg = (o: Parameters<typeof posterPage>[0]): string => renderSvg(posterPage(o))
