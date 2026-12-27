// The GeraiExpress wordmark (DEC-328): sourced from `@gx/domain/brand` so the landing page, SPAs, standalone SVGs,
// email header PNG, and GE lettermark favicons never drift.
// The symbol is written once per page; the colours come from the element that uses it.
import { WORDMARK_PATHS, WORDMARK_RATIO, WORDMARK_VIEWBOX } from "@gx/domain/brand"

const [VX, VY, VW, VH] = WORDMARK_VIEWBOX.split(" ")

export const WORDMARK_SYMBOL = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="gx-wm" viewBox="${WORDMARK_VIEWBOX}"><path style="fill:var(--wm-a,#012676)" d="${WORDMARK_PATHS.gerai}"/><path style="fill:var(--wm-b,#0060fe)" d="${WORDMARK_PATHS.express}"/><path fill="#00a6ff" d="${WORDMARK_PATHS.dot}"/></symbol></svg>`

export { WORDMARK_RATIO }
export const wordmark = (h: number) =>
  `<svg class="wm" viewBox="${WORDMARK_VIEWBOX}" width="${Math.round(h * WORDMARK_RATIO)}" height="${h}" aria-hidden="true"><use href="#gx-wm" x="${VX}" y="${VY}" width="${VW}" height="${VH}"/></svg>`
