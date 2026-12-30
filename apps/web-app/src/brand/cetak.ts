// `/cetak.js` for the public cashier simulation (DEC-377): the sample paper is drawn by the renderer that prints real
// labels and by the same `rollLines`, so the page cannot drift from what a gerai gets. Built by `vite.brand.config.ts`.
import { code128Modules, labelSvg, qrSvg, rollLines, type LabelData } from "@gx/thermal-print"

const dataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

function barsSvg(text: string): string {
  let x = 0
  let d = ""
  code128Modules(text).forEach((w, i) => {
    if (i % 2 === 0) d += `M${x} 0h${w}v40h-${w}z`
    x += w
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x} 40" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${d}"/></svg>`
}

function picture(className: string, svg: string): HTMLElement {
  const img = document.createElement("img")
  img.className = className
  img.alt = ""
  img.src = dataUri(svg)
  return img
}

/** Fills the 100 mm label image and the 58 mm roll. Typed text only ever becomes an image or a text node. */
function cetak(d: LabelData, label: HTMLImageElement, roll: HTMLElement): void {
  label.src = dataUri(labelSvg(d, "label_10x15_with_stub"))
  roll.replaceChildren(
    ...rollLines(d).flatMap((line): HTMLElement[] => {
      if ("cut" in line) return []
      if ("barcode" in line) return [picture("r-bar", barsSvg(line.barcode))]
      if ("qr" in line) return [picture("r-qr", qrSvg(line.qr))]
      const row = document.createElement("div")
      row.textContent = line.text || " "
      row.className = `${line.bold ? "r-b" : ""}${line.invert ? " r-inv" : ""}`
      return [row]
    }),
  )
}

;(window as unknown as { gxCetak: typeof cetak }).gxCetak = cetak
