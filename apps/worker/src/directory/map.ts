// Simplified inline SVG map of Indonesia, pale neighbor context, projection, region classifier, and proximity pin
// clustering (TASK-911).
// Map geometry source: Natural Earth 1:50m Admin 0 Countries (ne_50m_admin_0_countries.geojson; ISO_A3 = IDN plus
// unlabeled pale context shapes for PNG, MYS, BRN, TLS, SGP), Public Domain
// (https://www.naturalearthdata.com/about/terms-of-use/), simplified via Ramer-Douglas-Peucker in equirectangular
// projection (lon 94.3..143.6, lat -11.9..7.4 -> viewBox 0 0 960 388) into 7 archipelago groups (133 islands).
import type { ListedGerai } from "./index"

export const MAP_W = 960
export const MAP_H = 388
/** Valid Indonesian archipelago coordinate envelope (rejects foreign/unprojected coordinates). */
export const MAP_BOUNDS = { minLon: 94.4, maxLon: 141.8, minLat: -11.8, maxLat: 6.8 } as const
/** Projection viewBox extent (includes breathing margin for fading neighbor silhouettes). */
export const MAP_VIEW_BOUNDS = { minLon: 94.3, maxLon: 143.6, minLat: -11.9, maxLat: 7.4 } as const

export type IndonesiaRegion = "sumatra" | "jawa" | "kalimantan" | "bali-nusa" | "sulawesi" | "maluku" | "papua"

export interface RegionBox {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface RegionGeometry {
  readonly id: IndonesiaRegion
  readonly label: string
  readonly d: string
  readonly box: RegionBox
}

/** Pale unlabeled neighbor landmass context (Papua New Guinea, Malaysia, Brunei, Timor-Leste, Singapore). */
export const NEIGHBORS_D =
  "M610 312l-1 4l-1-1ZM599 340l-2-6h3l1-3h-4l-1-2l5-6l12-4h16l7-3l7 2l-8 6l-29 11ZM579 337l8-3l-3 4ZM188 122l-3 1l-3-1l3-2ZM909 332v-44l-2-4l2-8v-75l4 1l33 14l12 2l4 3v89h-4l2 4l-10 2h-12l-2-3l-3 1h2l3 3h6l6 2l6 6l-1 4l-14 7l-8-3l-12 1l-4-1l-5 1ZM960 319l-5-2h5ZM113 19l1-4l2-1l2 3l8 2l2 4h4v6l-2 4l3 2l2-3l6-2l5 3l6-10l3 1l5 7l11 9l7 15l-2 18l2 5v12l7 7l8 17l1 7l-3-1l-2-4v4h-6l-4 2l-3-4l-12-7l-28-20l1-3l-1-5l-11-14l1-1l-3-7v-6l-5-19v-8ZM453 65l-9-3l-11-1l-10 2l-3-2l-4 3l-2 6v9l-2 9h-4l-3 3v5l2 2l-8 6l1 5l-6 11h-12l-6 4l-12-4l-1-3h-9l-6 3l-2 6l-5 2h-14l-11 3l-15-13l-4-6l1-4l5 5l10 1l17 7l-4-4l4-10v-7l4 1v-5l3-4l28-8l17-21l2-6l3 1l3 5l6 5l4-8l-2-6l6-4l1 11h4l-3-11h4l4-4v-2l-2-1l-1-3l4-4l3 2l2-2l5-10l13-18l1 4l-1 4l7-7l2 1l1 5l7 4v9l-3 2l10-3l2 4l-4 1l1 2l7-2l5 4l13 5v3l-2 2l-9 3l-8-1l-2 4l7 6v3l-10 2l-6-2ZM193 94l-2-1l1-2ZM117 42l-2 1l1-4l2 1ZM108 19l1 2l-3 2l-2-3ZM445 5l-1 1l-1-3l4-2v3ZM333 100h-2l1-7ZM459 65h-4l1-2ZM406 50l3 11h-4l-1-4v-7ZM404 50l-6 4l2 6l-4 8l-6-5l-5-7l7-1l11-7Z"

export const REGIONS: readonly RegionGeometry[] = [
  {
    id: "sumatra",
    label: "Sumatra",
    box: { x: 18, y: 30, w: 257, h: 237 },
    d: "M62 119.5l8.5 9.5l-2 8.5l-2.5-0.5l-1.5-5l-4-2.5l-2-4.5l-4.5-5h3.5l2-2ZM94.5 184.5h-1.5l-5-3.5l-4-8l1-4.5l4-1.5l1 1l6.5 13.5l0.5 2ZM228.5 182.5l6.5 16l9 2l-2.5 1.5l-2 5l1.5 3.5l-13-5l-2-3.5l0.5-3l-3-6.5l-4.5-2l-4 1l-4-1.5l1-2.5l3.5-2.5v-3l2-1.5l2.5-1l2 4l1-1.5l-0.5-2.5l3.5-0.5ZM273 74.5l-2.5 1l-2-1l3-2.5l-3-0.5l-1.5-3l4.5-4.5l3 4.5ZM271 209l-1 3l-2 1.5l-4-2.5l-0.5 1.5l-4 1l-1-6l2-7l3-1l7.5 3.5l1.5 2.5ZM42.5 43.5l7-1l13.5 1.5l7.5 6.5l1.5 4.5l5 5l-0.5 4.5l1.5 2l7 3.5l2 3l19 12l15 20l7.5 4.5l-1.5-6l2-1l2.5 1l5 5l3 6l6 1.5l5 4l2.5 3.5l1.5 5.5l3 3l3.5 1.5l5.5 1l3.5 2.5l0.5 2l-1 1.5l-9 4l7-1.5l8.5-4.5l2.5 0.5l4 4l2 5l-6.5 4.5l-0.5 3.5l2 2l-1.5 2.5l2 3.5l3.5 2.5l9.5 3.5l3-0.5l3 16l1 2l5.5 3.5l-0.5 2.5l-3.5 4v3.5l6.5-4.5h8l3.5 2.5l9 12l0.5 2.5l-3 4l-1 4l1.5 4.5l-2 6.5l1 17l-2.5 16h-2.5l-5.5-5l-5 4l-8.5-5l0.5 7.5l-1.5 0.5l-15-16.5l-25-19l-8-11l-11-8.5l-4-7.5l-4.5-4l-4.5-7l-1-6.5l-7-12.5l-3.5-9.5l-8.5-10.5l-4-7l-10-6.5l-7-23l-4-7l-10-7l-7.5-3l-2-10l-4-2.5l-8-12l-3.5-3l-6.5-2l-17-17l-7.5-12.5l0.5-5.5l3.5-1.5l4.5 0.5l9.5 6.5ZM144.5 107l1 2.5l-1 3.5l-4.5 1l-1.5-6l4.5-2ZM158.5 129l-1 0.5l-2-2.5l-1-3.5l0.5-3l2 1l1.5 2.5ZM159.5 119.5v2.5l-4-2.5l-4-1l-1-2l8.5 2ZM170 134l-10.5-2.5l0.5-4.5l0.5-1l9 5.5ZM172.5 131.5h-1.5l-4-3l-3.5-1l0.5-2l5.5 2ZM175 138l-3-0.5l1-3h1l1 2ZM178 135.5l-2-2.5l1-1.5l2 2.5ZM189.5 125l1 1l1-0.5l-1.5 3.5l-2-0.5l-0.5-1.5ZM200.5 124.5l1.5 3l-2 4.5l-1.5-0.5v-1.5l-1.5-0.5l1-0.5l-0.5-1.5l-3.5 1l-0.5-1.5l2.5-2ZM204 152.5h0.5l1-1l3 3l-2 1l-4-2.5l-2.5 0.5l-2.5-1l2-4l2 0.5ZM198 155.5l2.5 2.5l-2 3l-1.5-0.5l-1 1.5l-2-4l1-1.5l1 0.5ZM184 156l-3 0.5l-2.5-0.5l1.5-2.5l3.5 1l1 0.5ZM157 259h-1.5l-3.5-3l2-1l3 1.5l1 1ZM119.5 213l0.5 2.5l-2.5-2v-2l-2.5-2.5v-4l1-0.5l4 4.5ZM115 204l-1.5 1.5h-2l-0.5-6l4 3ZM108 196l-4.5-2l-1.5-2l0.5-2.5l2.5 0.5ZM81 159.5l-1 1l-2-1l2.5-6l-2-4.5h1.5l2.5 5ZM42 101.5l-12.5-6l-2-3.5l2-2l1.5 0.5l10 7.5ZM177.5 127.5l0.5 1.5l-2.5-2l1.5-1ZM185.5 132.5v0.5l-1.5-1v-1ZM193.5 132l-1 0.5l-1.5-2.5l2.5 1ZM202.5 147.5l-2-0.5l-2-3ZM233.5 85.5v1l-1.5-0.5l-0.5-1.5l1.5-0.5ZM223 91l-1-0.5v-3.5l2.5 2ZM256.5 207h-1v-1h1.5ZM245 209l-1.5 0.5l-1-2l1-0.5l2 1ZM59 107l-4.5-3l4 0.5ZM20.5 32h-1.5l-1-1.5h2.5Z",
  },
  {
    id: "jawa",
    label: "Jawa",
    box: { x: 211, y: 264, w: 203, h: 61 },
    d: "M254.5 269.5l6 4l12.5 1.5l4 4l3 6.5l12 1.5l4-1.5l6 2l12 1l3-3l2.5-5.5l2.5-2h2.5l4 5l7-0.5l11 5l8.5 0.5l2.5 6l2.5 1.5v5l4.5 2l9.5 1.5l11-2l6.5 3.5l-0.5 12l4 6v1.5l-26-9.5l-11 2.5l-23-2.5l-17.5-3l-11-5l-15-4l-10.5-0.5l-5.5 2.5l-10.5-1.5l-12-5l-16.5-2l-0.5-2.5l2-4l-6.5-2.5l-7-1.5l-11-0.5v-2l2-1.5l0.5 2l2 0.5l3-6l2.5-0.5l2-7l4-4l14.5 4l3.5-2l0.5-2ZM380.5 291.5h-3.5l-3.5 2.5h-7l-7-1.5l-0.5-1.5l2.5-3.5l4-0.5h17.5l2 1.5ZM410.5 289l-3-0.5l0.5-2h3l2.5 2ZM391.5 292v1h-1l-1-1.5l1.5-0.5ZM358.5 265.5v1l-2-0.5l-0.5-0.5l2-1.5ZM213.5 282.5h-1.5l-1.5-0.5l3-2Z",
  },
  {
    id: "kalimantan",
    label: "Kalimantan",
    box: { x: 282, y: 61, w: 199, h: 172 },
    d: "M298.5 108l-2 2.5l2 2.5l0.5 3.5l16.5 15l11.5-4l14 1l5-2.5l2.5-6l5.5-2.5h9l1.5 2.5l12 4l5-4l9.5-1.5l2.5 1l6.5-10.5l-1-5.5l7.5-5.5l-2-2l1-5.5l2.5-2.5h4l2-8.5v-10l2.5-5l3.5-3l3 1l4-1.5l3.5 1l2-1l11.5 0.5l9 3.5l-2 2l6 7.5l-2.5 1l-2.5-1.5l-1 2h-8l6 4v4.5l5 2.5l0.5 2.5l-1.5 0.5l2.5 0.5l-1 1.5l3 1.5l5.5 8.5l-0.5 2l-5 4l5.5 6.5l11 8l6.5 6.5l-1.5 2l-7 1.5l-6.5-1.5l-5.5-4.5l1 4.5l-4.5 3l-4.5 10l-1 11.5l2 9l-6.5 3l-6 6l-2.5-1l-1-2.5v5.5l-9 9h3l0.5 3l-0.5 2.5l-2.5 2l4.5 1l0.5 2l-0.5 4l-4.5 1v1l1.5-0.5l-1 6.5l-2 1.5l-1-0.5l1.5 3.5l-4 4.5l-2 5l-24.5 11.5l-1-1l-2-15l-1.5 2.5l-2-1v-4l-2.5 2.5l-3-2l-2 2.5l-5 1l-1.5-0.5l-0.5-4.5l-5 1l-6-6.5l-1.5 5.5l-4 2.5l-3 1.5l-6.5-1.5l-8 4.5l-1-10l-2.5-3l-1 1.5l-5-1l-8.5 3l-2-1.5l1-2l-3.5 2.5l-2.5-2.5l-6.5 1.5l-3-19.5l-2.5-3l1.5-6.5l-1-5l-4-5.5l-10-4l2-3.5l-4-3l-1-2l1.5-7.5l1.5-1l-6.5-6.5l-0.5-11l1-4.5l3.5-2.5l-2.5 0.5l1-5.5l6-8.5ZM300 172.5l-4.5 2l-1-1l1-5h2.5l2.5 1l0.5 1.5ZM428.5 226.5l-4 4l-1.5-9l2-5.5l3-2ZM284 90.5l-1 1l-1-0.5l2-2.5ZM285.5 181.5l-2.5 0.5l-0.5-1.5l3-0.5ZM454.5 65l5-0.5l0.5 3l-3.5 1l-2.5-2.5ZM455 83l-0.5 0.5l-1.5-1.5l-0.5-2l3 0.5ZM431 218.5l-1 3.5l-1-2l2-3Z",
  },
  {
    id: "bali-nusa",
    label: "Bali & Nusa Tenggara",
    box: { x: 393, y: 311, w: 208, h: 57 },
    d: "M435 322l-2.5 4l1.5 1.5l-7 0.5l-7-2.5l4-1l-0.5-6l7-5l6 3ZM412 312.5l5 5.5l-7.5 4l-3.5 4.5h-1l1-3l-2-2.5l-4-3l-4.5-1l-3-4l1-1l8.5 1.5l4-2.5ZM589.5 312.5l0.5 1l9-0.5l1 0.5l0.5 2.5l-15 2l1-4.5ZM554.5 322l-22 5.5l-1-1.5h-3.5l-1.5 2l-6 0.5l-9.5-3l-8-0.5l-4.5 2l-2-3.5l1.5-5.5l1.5 0.5l8-3.5l5-0.5l16 6.5l10-2.5l7 3.5l2.5-0.5l2-3l6-3l1.5-1.5l-3.5-0.5l2-2h1l2 4.5l-4 3.5l1 1.5ZM500.5 337l4.5 3l1 2.5l4.5 0.5l5 6l1 1.5l-2.5 3.5l-5 1.5l-5.5-1.5l-4.5-5l-6.5-3.5l-10-1.5l-2.5-4l6.5-3l10 0.5l3-1.5ZM466 316l2 0.5l5.5-1.5l2 3l0.5-1.5l3.5-1l4 7.5l-2.5 1.5h-5l1.5 2l-6.5 0.5l-2-1v-3l-4 3.5l-22 5l-5-1.5l1-9.5l6-3.5l8 1l4.5 6h3.5l5-2.5l-8-5l-1.5-4l3.5-1l4 0.5ZM596.5 328.5v2.5l4-0.5l-0.5 3l-3 0.5l2 6l-2 3l-10.5 10l-4.5 0.5l-6.5 3l-4-0.5l-0.5-2l2-2.5l-2.5-2.5l2-7l6.5-5.5l1.5 1.5h4l2.5-4.5ZM558 368h-2.5l0.5-3l4-1l6-4.5l1 3.5ZM584 316l-3 4.5h-1.5l-1-2h-1.5l1.5-2.5l2 1l2.5-3.5l1.5 0.5ZM577 315l-3 0.5l-4.5 5.5l-6-0.5l4.5-4.5l-1.5-1l4 0.5l3.5-2ZM565 316.5l-0.5 1h-5v-1l3.5-2l2.5 0.5ZM490 324.5h-1.5v-3l1-3.5l2.5 2l-2.5 3ZM482.5 314.5l-1-1l1.5-1l0.5 1ZM415 325l-0.5 1l-2-2l1.5-1ZM453 317l-1.5-0.5v-3l3.5-1ZM567 356l-2 0.5v-1.5l3-2.5l0.5 1l-1.5 1ZM537 361.5l-3.5-0.5l3.5-2.5l2.5 0.5l-0.5 1.5ZM558.5 320.5l-0.5 1h-1.5l2.5-3l3 0.5l-2.5 0.5Z",
  },
  {
    id: "sulawesi",
    label: "Sulawesi",
    box: { x: 477, y: 57, w: 158, h: 235 },
    d: "M562.5 240.5v5l-1.5-2l-1 0.5l-1.5 8l3.5 2l0.5 2l-4 1.5l-3.5 5.5l-3-0.5l-1-3.5l3.5-5.5l1.5-12l2-3.5l2.5-1ZM552 254.5l-1.5 2.5l-3.5-1l-1.5 1l-0.5-1.5l2-5l-0.5-6l6.5-3l1 6.5l-2.5 4ZM597 183h4.5v1.5l2.5 0.5v1.5l-6 1.5l-3.5-1l-8 2l-1.5-3l1.5-4l5-0.5ZM595.5 129l-9 10.5l-13 3l-9.5-0.5l-5-3l-22.5 1l-6.5-1.5l-10 1.5l-8.5-2l-4.5 1.5l-3 4l-3.5 9l1 7.5l3.5 6l5.5 3.5l3 7l7 0.5l2.5-1.5l2.5-4.5l5.5-5.5l3.5 2h4.5l6-3.5h11.5l-1-2l6.5-2l4.5 2l1 2.5l-1.5 4.5h-2.5l-3.5-2.5l-3 0.5l-12.5 13l-8 3l-4 4l-5-1.5l-0.5 1l-0.5 1.5l4.5 4l4 2l6 10l4 3l2 6l-1.5 1.5l-1 7l6 5.5l2.5 4l3-0.5l0.5 6.5l-3-1v1.5l-12 2.5l-1.5 6l-8.5-1.5l-2-3.5l2.5-10l-6-3.5l-8-8l3-7v-8.5l-3.5-2l-4.5 0.5l-7.5 5.5l3.5 15.5l-1.5 7.5l1 10.5l-2.5 10.5l3 9l-2.5-1l-7 1l-4.5 2l-3-1.5l-3.5-3.5l-0.5-2.5l4.5-16l0.5-9.5l-2.5-6.5l-0.5-4l-2-1l-7 1.5l-2.5-3l-1-5l0.5-4.5l-1-4l6-5l1.5-6.5l2.5-4.5v-10.5l4-10l4-4.5l2.5 3.5l-2.5-15.5l3-2.5l-1.5-4l2.5-4l6.5-10.5l1-0.5l2 2.5h3.5l5.5-8l4-1.5l6.5 2l3.5 3.5l16.5 1l7.5 3.5l4.5-2l17 1.5l11.5-7.5l1.5-3l3.5-1.5l3.5-4.5h3l2.5 3.5ZM633 67.5l-2 0.5v-1l2-4l-1.5-1.5l0.5-4l2 1l1 4ZM610.5 79.5l-0.5 1l-2-1.5l-1-5.5l1.5 1.5ZM540 258l-1 0.5l-3.5-4l1.5-3.5l0.5-0.5l2.5 2ZM563 172.5l0.5 4l2-2.5l2-0.5l2 2l-0.5 2.5l-3 1l-2-1.5l-2 4l-0.5-1.5l1-1l-0.5-4l-5.5 5.5l-1.5-3l2-5ZM537 157l0.5 1l-0.5 1l-4.5 0.5l2-2.5ZM510.5 275.5l-0.5 3l-1-5.5l0.5-8l1.5 4ZM570.5 183l-2-0.5v-3l0.5-0.5l2 2.5ZM563.5 231.5l-2 2.5l-1-0.5l-1.5-1.5l-0.5-2l1-1h3.5ZM575.5 188v1h-1l-0.5-2.5ZM562 185.5l-1.5 1.5l0.5-2.5h0.5ZM579.5 269l-0.5 1l-1-2v-1ZM571 254.5v2.5l-1-0.5l-0.5-2ZM515.5 292h-2.5v-2l2.5 1ZM631.5 71v0.5l-2-4l2 2.5ZM634 73l-1.5-1.5l1.5 0.5ZM605.5 95.5l-0.5-2l0.5-1l1 0.5Z",
  },
  {
    id: "maluku",
    label: "Maluku",
    box: { x: 605, y: 97, w: 185, h: 220 },
    d: "M665 107.5l-3 0.5l-1.5-5.5l2-3.5l5.5-2.5l1.5 2.5l-1 5ZM659 182l-11.5 1.5l-3-1.5v-1.5l1-2.5l4-2.5l5 2ZM618.5 198l-1.5-0.5l-2.5-7l1.5-2l1 0.5v3.5l1.5 4ZM618 184.5l5.5 1l-7 2l-9.5 0.5l-1-0.5l-0.5-1.5l2.5-1ZM721 309.5h-4l0.5-6l2-4.5l7.5-7l2 1.5l-2 1.5l1 3.5l-1 3.5ZM633 303v1.5l-4.5 1l-2 3l-8.5-1l-4.5 2l3.5-6.5l4.5 0.5l7.5-2.5ZM651 131.5l3 0.5l1.5-4l4-2.5l1-5l9-3.5l0.5 9.5l-8 4.5l-0.5 3l6.5 3.5l1.5 4l4 3l-8.5-3.5l-9-1.5l-2 3.5l2 11l5 9.5l3.5 3h-3l-4.5-3.5l-3-5.5l-4-4l0.5-10.5l-3.5-6.5l1.5-5l-3.5-5.5l4-14.5l5.5-5.5l2.5-1.5l-3 7.5l2.5 2.5v7.5l-7 6.5l-0.5 1.5ZM690.5 206.5l4.5 2l7.5 0.5l4 2.5l1.5 5.5l2 0.5l2 3l-1 6l-15.5-8l-3.5-3h-6.5l0.5 2.5h-1l-10-2.5v-1.5h-2l-4.5 4h-2l-7.5-6l-4.5 7l-0.5-5.5l6-7l15.5-1l3.5 2l6-2.5ZM634 211l3.5 1.5l4 6l-0.5 3.5l-5.5 2.5l-5 1l-2.5-1l-7-4l-2.5-3l-0.5-5l1-1.5l2.5 1l6.5-1.5ZM787.5 263.5l-0.5 12l-1.5 1l-4-0.5l-5.5-5.5l3-1l0.5-3.5l-2.5-2.5h2.5l3.5-5.5h1ZM783.5 278.5l-4 8l-2.5 1l-2-1.5v-7l2-0.5l-1.5-0.5v-5ZM641.5 158.5l-2.5 0.5v-4.5h3.5l-1 0.5l0.5 1.5ZM648 155l2 3l-1.5 3l1 1.5h3l1.5 2.5l-2.5 1.5l-2.5-2.5l-3 1v-3.5l-3.5-2.5l0.5-3.5l2.5 1.5ZM752 267.5l-1.5 1.5l2-6l1.5-1l2.5-6.5l0.5 1l-1 4.5l-3 3ZM750 266.5l-1.5 2l-1-1v-3.5l-1-2.5h1l1 1ZM661.5 222.5l-1.5 1.5l-1.5-1l-2.5 1.5l-1-1.5l1.5-2l6-1.5ZM712 316l-1.5 0.5l4.5-5l3 0.5l-5 2.5ZM692 308.5l-1 2h-1.5l-2.5-2.5l0.5-2.5l4 0.5ZM653 311.5l5 1l0.5 0.5l-2 1.5l-4-1l-0.5-1.5ZM787 280.5h-1l-0.5-1.5l1-0.5ZM644 133l-1.5 0.5v-1.5l1-0.5ZM764.5 234l1 1l-5.5-2.5v-1ZM686.5 152.5l-3.5-2.5l-1.5-2l5 3.5ZM645.5 149v0.5l-1-1l0.5-2.5ZM645 136h-1v-2h1.5ZM642.5 164.5l-2.5-0.5l1-3l1 0.5ZM670.5 220l-0.5 1h-1.5l-1-1.5ZM667 221l-3 1l1-2.5ZM734 293.5l-0.5 1l-4-2.5l3-0.5ZM669.5 293l-1 0.5l-2-1.5l2-1ZM645 302l-1.5 0.5l0.5-2.5h2ZM789 278l-0.5-0.5l2-1.5ZM786 284.5l-0.5-1l2-1.5ZM656 208l-1 1.5l-2-0.5ZM648.5 215.5l0.5 1l-2.5-1.5l1-1Z",
  },
  {
    id: "papua",
    label: "Papua",
    box: { x: 690, y: 149, w: 219, h: 183 },
    d: "M800 162l10 1.5l9.5 7.5l-4.5 2l-4.5-0.5l-1.5-1l-2-6l-2 1l-4-2.5ZM802 181l14 1l13.5 3l-13 2l-14.5-4.5ZM711 149l9 3l1.5 2.5l-2.5 2l-4.5-0.5l-7-5.5l2.5 4l2.5 1v1.5l-2.5 0.5l-1.5-3l-2.5 1.5l-1-2l-5-1l2-3ZM714.5 175h-3l-1-1l-2-6l4-1.5l3 0.5l0.5 1ZM861.5 315l-5 2.5h-12.5l3.5-9.5l5-7l4-2.5l9.5-1l4 6l-3.5 7.5ZM909 201v75.5l-2.5 8l2.5 3v44.5l-19-18.5l2-5.5l-3.5 3.5l-10.5 2l-2-2l-0.5-2.5l-1.5 2.5l-5.5 3l-1-2l4.5-11l-6.5-7l8.5-1l-6.5-1.5l-5-4l5.5-1.5l-8.5-10l-3-8l1.5-2.5l-3-0.5l2.5-2.5l-5 0.5l-0.5-5l-15-10.5l-1.5 1l-11.5-3.5l-12.5-5.5l-15-2l-9-5l-1-2l0.5-2.5l3.5-0.5h-12.5l-2-3l-3.5 0.5l-5.5-7v-4.5l3-4l-3 1l-0.5 5.5l-3 1l0.5 2l-2.5 4.5v3l-3 3.5h-6.5l-3-7.5l2-3l-2.5-5l-7.5-6.5l-6-1l-1.5-2.5l5-2.5l9.5 2.5l6-6l3.5-1l9.5 3.5l1.5-3.5l2.5-1v-2h-2l2.5-4l-4 2l-14.5 1.5l-13-0.5l-5.5-5l-1.5-9l-12.5-3l-5 1l-1-1.5l4-4.5l1-6l11-3l6-5l5.5-2l9 1l12 6.5h9.5l2.5 2.5l-0.5 3l3.5 7l-3 7.5l2 11.5l5 10.5l0.5-5l1.5-1.5l1.5 2l1 6.5h3l1.5 6.5l6.5 2.5l4.5-0.5l7.5-7l3-5.5l4-3l3-6l13.5-3.5l2-1.5l-1-3.5l13-7.5l16.5 6.5l3.5 2.5l19 8.5l16 2l2.5 3ZM868.5 317.5l-6-0.5l-0.5-1l2-2.5l2.5-0.5ZM792 171h-2l-1-1.5l1.5-2l2 2ZM702 183l1.5 2v3.5l-3.5 1.5l-7-1.5l-3-2ZM780.5 191.5l-0.5 0.5l-0.5-1l1-1.5l0.5 0.5ZM713 164.5l-1.5 1.5l-8.5 1.5l1.5-2ZM707.5 159.5l-3.5-1l3-1.5l1.5 1Z",
  },
]

export const REGION_LABEL: Record<IndonesiaRegion, string> = Object.fromEntries(
  REGIONS.map((r) => [r.id, r.label]),
) as Record<IndonesiaRegion, string>

/**
 * Equirectangular projection centered on Indonesia (lat0 ≈ -2.5°, cos(lat0) ≈ 0.999 -> true compass proportions).
 * Returns null for non-finite coordinates or points outside Indonesia's archipelago bounding box.
 */
export function projectIndonesia(lat: number, lng: number): { x: number; y: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < MAP_BOUNDS.minLat || lat > MAP_BOUNDS.maxLat || lng < MAP_BOUNDS.minLon || lng > MAP_BOUNDS.maxLon) return null
  const x = ((lng - MAP_VIEW_BOUNDS.minLon) / (MAP_VIEW_BOUNDS.maxLon - MAP_VIEW_BOUNDS.minLon)) * MAP_W
  const y = ((MAP_VIEW_BOUNDS.maxLat - lat) / (MAP_VIEW_BOUNDS.maxLat - MAP_VIEW_BOUNDS.minLat)) * MAP_H
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }
}

/** Geographic island-group classification matching the Natural Earth polygon grouping above. */
export function regionOfCoords(lat: number, lng: number): IndonesiaRegion {
  if (lng < 105.1 && lat > -6.0) return "sumatra"
  if (lng < 108.5 && lat > -4.2) return "sumatra"
  if (lng >= 105.0 && lat >= -8.9 && lat <= -5.5 && (lng <= 114.65 || (lat >= -7.5 && lng <= 116.2))) return "jawa"
  if (lng >= 108.5 && lng <= 119.1 && lat >= -4.5 && lat <= 5.0) return "kalimantan"
  if (lng >= 114.4 && lng <= 125.4 && lat >= -11.8 && lat <= -7.8) return "bali-nusa"
  if (
    (lng >= 118.5 && lng <= 125.6 && lat >= -7.6 && lat <= 4.6) ||
    (lng >= 125.0 && lng <= 127.6 && lat >= 2.6 && lat <= 5.6)
  ) {
    return "sulawesi"
  }
  if (lng >= 125.4 && lng <= 135.0 && lat >= -8.8 && lat <= 3.0) {
    return lng >= 129.6 && lat >= -2.3 && lat <= 0.3 ? "papua" : "maluku"
  }
  return "papua"
}

const CITY_REGION: ReadonlyArray<[RegExp, IndonesiaRegion]> = [
  [/\b(aceh|sabang|lhokseumawe|langsa|medan|binjai|deli serdang|pematang|tebing tinggi|padang|bukittinggi|pekanbaru|dumai|batam|tanjung pinang|bintan|jambi|palembang|prabumulih|lubuklinggau|bengkulu|lampung|metro|pangkal pinang|bangka|belitung|nias)\b/i, "sumatra"],
  [/\b(jakarta|seribu|bogor|depok|tangerang|bekasi|bandung|cimahi|cirebon|sukabumi|tasikmalaya|garut|karawang|purwakarta|subang|indramayu|majalengka|kuningan|sumedang|cianjur|banjar|ciamis|serang|cilegon|lebak|pandeglang|semarang|surakarta|solo|salatiga|magelang|pekalongan|tegal|banyumas|purwokerto|cilacap|kebumen|klaten|sragen|boyolali|karanganyar|wonogiri|sukoharjo|kudus|jepara|pati|rembang|blora|demak|kendal|brebes|pemalang|batang|temanggung|wonosobo|purworejo|banjarnegara|purbalingga|grobogan|yogyakarta|sleman|bantul|kulon progo|gunung\s*kidul|surabaya|malang|batu|sidoarjo|gresik|mojokerto|pasuruan|probolinggo|kediri|blitar|madiun|jember|banyuwangi|jombang|lamongan|tuban|bojonegoro|nganjuk|tulungagung|trenggalek|ponorogo|ngawi|magetan|pacitan|lumajang|bondowoso|situbondo|bangkalan|sampang|pamekasan|sumenep|madura)\b/i, "jawa"],
  [/\b(pontianak|singkawang|ketapang|sambas|sintang|palangka raya|kotawaringin|banjarmasin|banjarbaru|martapura|barito|balikpapan|samarinda|bontang|kutai|berau|tarakan|bulungan|nunukan|kalimantan)\b/i, "kalimantan"],
  [/\b(denpasar|badung|gianyar|tabanan|buleleng|klungkung|bangli|karangasem|jembrana|bali|mataram|lombok|bima|sumbawa|dompu|kupang|ende|maumere|sikka|manggarai|labuan bajo|flores|sumba|alor|rote|timor|belu|ngada)\b/i, "bali-nusa"],
  [/\b(makassar|gowa|maros|parepare|palopo|bone|bulukumba|palu|donggala|poso|kendari|baubau|kolaka|konawe|manado|bitung|tomohon|kotamobagu|minahasa|gorontalo|mamuju|majene|polewali|sulawesi)\b/i, "sulawesi"],
  [/\b(ambon|tual|maluku|seram|buru|ternate|tidore|halmahera|morotai|bacan|sanana|tobelo|soasiu)\b/i, "maluku"],
  [/\b(jayapura|merauke|mimika|timika|nabire|biak|wamena|jayawijaya|sorong|manokwari|fakfak|kaimana|raja ampat|papua)\b/i, "papua"],
]

/** Best-effort region for a gerai: uses coordinates when present, otherwise city name (never invents coordinates). */
export function regionOfGerai(g: Pick<ListedGerai, "latitude" | "longitude" | "city">): IndonesiaRegion | null {
  if (g.latitude !== null && g.longitude !== null && projectIndonesia(g.latitude, g.longitude)) {
    return regionOfCoords(g.latitude, g.longitude)
  }
  for (const [re, region] of CITY_REGION) if (re.test(g.city)) return region
  return null
}

export interface MapPin {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly leftPct: number
  readonly topPct: number
  readonly box: RegionBox
  readonly region: IndonesiaRegion
  readonly indices: readonly number[]
  readonly count: number
  readonly city: string
  readonly label: string
}

/**
 * Deterministic proximity clustering in projected SVG units with an agglomerative merge pass so no two rendered
 * overview pins touch or overlap, even at 360px phone widths.
 * Gerai without any position are skipped; one without its own point stands in the middle of its kecamatan (`approx`).
 * Output is ordered west-to-east so initial pin entrance choreography flows smoothly across the archipelago.
 */
export function clusterPins(gerai: readonly ListedGerai[], radius = 72): MapPin[] {
  const preR = radius * 0.45
  const groups: Array<{ sx: number; sy: number; minX: number; minY: number; maxX: number; maxY: number; indices: number[] }> = []

  // Fast O(n) pre-bucketing for tightly co-located gerai
  for (let i = 0; i < gerai.length; i++) {
    const g = gerai[i]!
    if (g.latitude === null || g.longitude === null) continue
    const p = projectIndonesia(g.latitude, g.longitude)
    if (!p) continue
    let best: (typeof groups)[number] | null = null
    let bestDist = preR + 1
    for (const c of groups) {
      const n = c.indices.length
      const d = Math.hypot(c.sx / n - p.x, c.sy / n - p.y)
      if (d <= preR && d < bestDist) {
        best = c
        bestDist = d
      }
    }
    if (best) {
      best.sx += p.x
      best.sy += p.y
      if (p.x < best.minX) best.minX = p.x
      if (p.y < best.minY) best.minY = p.y
      if (p.x > best.maxX) best.maxX = p.x
      if (p.y > best.maxY) best.maxY = p.y
      best.indices.push(i)
    } else {
      groups.push({ sx: p.x, sy: p.y, minX: p.x, minY: p.y, maxX: p.x, maxY: p.y, indices: [i] })
    }
  }

  // Deterministic closest-pair agglomerative merge guaranteeing pairwise distance >= radius
  while (groups.length > 1) {
    let bi = -1
    let bj = -1
    let bestD = Infinity
    for (let i = 0; i < groups.length; i++) {
      const a = groups[i]!
      const ax = a.sx / a.indices.length
      const ay = a.sy / a.indices.length
      for (let j = i + 1; j < groups.length; j++) {
        const b = groups[j]!
        const bx = b.sx / b.indices.length
        const by = b.sy / b.indices.length
        const d = Math.hypot(ax - bx, ay - by)
        if (d < radius && d < bestD) {
          bestD = d
          bi = i
          bj = j
        }
      }
    }
    if (bi < 0) break
    const a = groups[bi]!
    const b = groups[bj]!
    a.sx += b.sx
    a.sy += b.sy
    if (b.minX < a.minX) a.minX = b.minX
    if (b.minY < a.minY) a.minY = b.minY
    if (b.maxX > a.maxX) a.maxX = b.maxX
    if (b.maxY > a.maxY) a.maxY = b.maxY
    a.indices.push(...b.indices)
    groups.splice(bj, 1)
  }

  const pins = groups.map((c) => {
    c.indices.sort((a, b) => a - b)
    const count = c.indices.length
    const x = Math.round((c.sx / count) * 10) / 10
    const y = Math.round((c.sy / count) * 10) / 10
    const first = gerai[c.indices[0]!]!
    const cityCounts = new Map<string, number>()
    for (const idx of c.indices) {
      const k = gerai[idx]!.city
      cityCounts.set(k, (cityCounts.get(k) ?? 0) + 1)
    }
    const dominantCity = [...cityCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "id"))[0]![0]
    const lat = c.indices.reduce((s, idx) => s + gerai[idx]!.latitude!, 0) / count
    const lng = c.indices.reduce((s, idx) => s + gerai[idx]!.longitude!, 0) / count
    const region = regionOfCoords(lat, lng)
    const label =
      count > 1
        ? `${count} gerai di sekitar ${dominantCity}`
        : `${first.name}, ${first.district}, ${first.city}`
    return {
      x,
      y,
      leftPct: Math.round((x / MAP_W) * 10000) / 100,
      topPct: Math.round((y / MAP_H) * 10000) / 100,
      box: {
        x: Math.round(c.minX * 10) / 10,
        y: Math.round(c.minY * 10) / 10,
        w: Math.round((c.maxX - c.minX) * 10) / 10,
        h: Math.round((c.maxY - c.minY) * 10) / 10,
      },
      region,
      indices: c.indices,
      count,
      city: dominantCity,
      label,
    }
  })

  pins.sort((a, b) => a.x - b.x || a.y - b.y)
  return pins.map((p, idx) => ({ id: `p-${idx}`, ...p }))
}
