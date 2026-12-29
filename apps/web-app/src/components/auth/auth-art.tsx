import { useId, type CSSProperties, type ReactNode } from "react"
import { TOKOH } from "../admin/tokoh"
import { WORDMARK_PATHS, WORDMARK_VIEWBOX } from "@gx/domain/brand"

/**
 * `Buka loket` (DEC-327): the picture beside the sign-in and register forms is the gerai itself, and the form drives it.
 * - Masuk: the shutter rises with what is filled in, until the owner behind the counter is in view.
 * - Daftar: the gerai is built from a sketch; each answer adds its part (sign, awning, pickup point, courier van).
 * It only moves in answer to the person at the form, once per change, and not at all under reduced motion.
 */

export interface MasukScene {
  /** 0 = nothing given yet, 1 = email given, 2 = ready to send, 3 = being sent. */
  open: 0 | 1 | 2 | 3
  /** The last try was refused: the shutter comes down again. */
  refused?: boolean
}

export interface DaftarScene {
  step: 1 | 2 | 3
  name?: string
  slug?: string
  contact?: boolean
  email?: boolean
  place?: string
  pickup?: boolean
  account?: boolean
}

const NAVY = "#012676"
const BLUE = "#2e47ba"
const SKY = "#00a6ff"
const CARTON = "#e9b872"
const EASE = "transition-[transform,opacity] duration-700 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none"

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** A part of the gerai that settles into place once its answer is in; before that only the sketch line shows. */
function Part({ on, from = "translateY(-14px)", children, part }: { on: boolean; from?: string; children: ReactNode; part: string }) {
  return (
    <g data-part={part} data-on={on} className={EASE} style={{ opacity: on ? 1 : 0, transform: on ? "none" : from }}>
      {children}
    </g>
  )
}

const STRIPES = Array.from({ length: 10 }, (_, i) => i)
const stripe = (i: number) => `M${30 + i * 58} 108h58v44a29 22 0 0 1-58 0z`

function Awning() {
  return (
    <g>
      {STRIPES.map((i) => (
        <path key={i} d={stripe(i)} fill={i % 2 ? "#fff" : BLUE} />
      ))}
      <path d="M30 108h580v7H30z" fill={NAVY} fillOpacity=".25" />
    </g>
  )
}

function Parcel({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect x={x} y={y - h} width={w} height={h} rx="3" fill={CARTON} />
      <rect x={x + w / 2 - 5} y={y - h} width="10" height={Math.min(18, h * 0.45)} fill="#f6dcb0" />
    </g>
  )
}

/** Shelves, the shopkeeper (DEC-342), the counter with printer and scale. */
function Interior({ pose = "rest" }: { pose?: "rest" | "point" | "refuse" }) {
  return (
    <>
      <rect x="72" y="140" width="496" height="420" fill="#fff0d4" />
      <path d="M72 300h496v9H72zM72 420h496v9H72z" fill="#e3c391" />
      <Parcel x={88} y={300} w={52} h={40} />
      <Parcel x={146} y={300} w={36} h={58} />
      <Parcel x={92} y={420} w={74} h={52} />
      <Parcel x={448} y={300} w={44} h={52} />
      <Parcel x={498} y={300} w={58} h={36} />
      <Parcel x={476} y={420} w={70} h={62} />
      <image href={TOKOH[`p-${pose}`]} x="125" y="196" width="391" height="374" />
      <g>
        <rect x="88" y="502" width="74" height="46" rx="8" fill={NAVY} />
        <path d="M100 484h50v26h-50z" fill="#fff" />
        <path d="M108 492h20M108 499h32" stroke={NAVY} strokeWidth="3" strokeLinecap="round" />
        <rect x="96" y="508" width="58" height="5" rx="2.5" fill="#fff" fillOpacity=".4" />
        <circle cx="150" cy="534" r="4" fill={SKY} />
      </g>
      <g>
        <rect x="484" y="518" width="70" height="8" rx="4" fill="#8b97b8" />
        <path d="M494 526h50l6 22h-62z" fill="#dce2f7" />
        <rect x="506" y="531" width="26" height="10" rx="2" fill={NAVY} />
      </g>
      <rect x="52" y="546" width="536" height="16" rx="4" fill="#fff" />
      <rect x="64" y="562" width="512" height="66" fill={BLUE} />
      <rect x="64" y="562" width="512" height="6" fill={NAVY} fillOpacity=".35" />
    </>
  )
}

/** The rolling shutter; `open` is 0 to 1. */
function Shutter({ open, clip }: { open: number; clip: string }) {
  return (
    <g clipPath={`url(#${clip})`}>
      <g data-shutter={open} className={EASE} style={{ transform: `translateY(${-410 * open}px)`, transitionDuration: "900ms" }}>
        <rect x="72" y="136" width="496" height="410" fill="#dfe5f3" />
        {Array.from({ length: 19 }, (_, i) => (
          <path key={i} d={`M72 ${156 + i * 20}h496`} stroke="#b9c3dd" strokeWidth="2.5" />
        ))}
        <rect x="72" y="530" width="496" height="16" fill="#97a4c6" />
        <rect x="288" y="534" width="64" height="7" rx="3.5" fill={NAVY} />
      </g>
    </g>
  )
}

function OpenPlate({ open }: { open: boolean }) {
  return (
    <g data-plate={open ? "buka" : "tutup"}>
      <path d="M476 160v26M544 160v26" stroke="#5b6788" strokeWidth="2.500" />
      <rect x="456" y="184" width="108" height="40" rx="9" className="transition-[fill] duration-500 motion-reduce:transition-none" fill={open ? "#15803d" : "#475569"} />
      <text x="510" y="211" textAnchor="middle" fill="#fff" fontSize="20" fontWeight="700" letterSpacing="1.500">{open ? "BUKA" : "TUTUP"}</text>
    </g>
  )
}

function Sign({ children }: { children: ReactNode }) {
  return (
    <>
      <rect x="40" y="26" width="560" height="84" rx="16" fill={NAVY} />
      <rect x="48" y="34" width="544" height="68" rx="10" fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="2" />
      {children}
    </>
  )
}

const Ground = ({ fill }: { fill: string }) => <path d="M-2000 628h4640v900h-4640z" fill={fill} />

function Plant({ x }: { x: number }) {
  return (
    <g>
      <path d={`M${x + 22} 590c-26-8-30-42-20-60 14 10 22 32 20 60zM${x + 22} 590c26-8 32-46 20-68-15 12-24 38-20 68z`} fill="#2f8f6b" />
      <path d={`M${x} 588h44l-6 44H${x + 6}z`} fill="#c98f45" />
    </g>
  )
}

/** Sky by the clock of the device: the counter is opened in the morning and closed at night. */
export type DayPart = "pagi" | "siang" | "sore" | "malam"
export const dayPart = (hour: number): DayPart => (hour >= 4 && hour < 11 ? "pagi" : hour >= 11 && hour < 15 ? "siang" : hour >= 15 && hour < 18 ? "sore" : "malam")
const DAY: Record<DayPart, { sky: string; ground: string; hill: string; ink: string; sun: string }> = {
  pagi: { sky: "linear-gradient(#cfe3ff, #fdf1de)", ground: "#b9c6e6", hill: "#c3d6f5", ink: "text-gx-navy", sun: "#ffd27a" },
  siang: { sky: "linear-gradient(#b5d6ff, #e6f1ff)", ground: "#b3c3e8", hill: "#a9caf5", ink: "text-gx-navy", sun: "#fff" },
  sore: { sky: "linear-gradient(#ffdcb8, #ffc2a3)", ground: "#a994b8", hill: "#f2a98f", ink: "text-gx-navy", sun: "#ff8a5c" },
  malam: { sky: "linear-gradient(#0c1a55, #24399a)", ground: "#101f63", hill: "#1a2c80", ink: "text-white", sun: "#f4e8c8" },
}

function Backdrop({ hill, sun }: { hill: string; sun: string }) {
  return (
    <>
      <circle cx="600" cy="-6" r="46" fill={sun} />
      <path d="M-2000 628V470h1880v-70h110v110h70V390h560v90h60v-80h120v110h80v118z" fill={hill} />
      <path d="M600 470h2040v158H600z" fill={hill} />
    </>
  )
}

export function MasukArt({ open, refused = false }: MasukScene) {
  const id = useId()
  const part = dayPart(new Date().getHours())
  const d = DAY[part]
  const lift = refused ? 0.3 : [0.14, 0.52, 0.93, 1][open]!
  return (
    <div data-day={part} className="flex h-full min-h-0 flex-col" style={{ background: d.sky }}>
      <div className={`shrink-0 px-10 pt-[clamp(24px,6dvh,64px)] ${d.ink}`}>
        <p className="text-[clamp(1.75rem,2.8vw,2.75rem)] leading-[1.1] font-bold tracking-[-0.02em]">Selamat {part}.</p>
        <p className="mt-1.5 text-lg font-medium">{refused ? "Belum cocok, pintunya turun lagi." : ["Loket Anda menunggu dibuka.", "Pintunya mulai terangkat.", "Tinggal satu langkah lagi.", "Loket dibuka."][open]}</p>
      </div>
      <svg data-auth-visual data-open={open} aria-hidden viewBox="0 -60 640 740" preserveAspectRatio="xMidYMax meet" className="mt-2 min-h-0 w-full flex-1 overflow-visible">
        <clipPath id={id}><path d="M72 136h496v410H72z" /></clipPath>
        <Backdrop hill={d.hill} sun={d.sun} />
        <Ground fill={d.ground} />
        <rect x="40" y="96" width="560" height="532" fill="#fff" />
        <rect x="40" y="96" width="560" height="532" fill={NAVY} fillOpacity={part === "malam" ? 0.18 : 0} />
        <Interior pose={refused ? "refuse" : open >= 2 ? "point" : "rest"} />
        <Shutter open={lift} clip={id} />
        <OpenPlate open={open === 3} />
        <Awning />
        <Sign>
          <svg x="148" y="46" width="344" height="53" viewBox={WORDMARK_VIEWBOX} aria-hidden="true">
            <path fill="#fff" d={WORDMARK_PATHS.gerai} />
            <path fill="#fff" d={WORDMARK_PATHS.express} />
            <path fill="#00a6ff" d={WORDMARK_PATHS.dot} />
          </svg>
        </Sign>
        <Plant x={-14} />
        <Plant x={610} />
      </svg>
    </div>
  )
}

const CAPTION: Record<1 | 2 | 3, [string, string]> = {
  1: ["Gerai Anda mulai berdiri", "Siapkan nomor WhatsApp aktif, alamat titik jemput, dan email yang bisa Anda buka."],
  2: ["Kurir perlu tahu tempatnya", "Alamat ini dipakai kurir saat menjemput paket dari gerai Anda."],
  3: ["Tinggal dibuka", "Rp 0 untuk mendaftar dan memakai aplikasi kasir. Saldo dan dana COD tetap di akun Mengantar Anda."],
}

export function DaftarArt({ step, name = "", slug = "", contact = false, email = false, place = "", pickup = false, account = false }: DaftarScene) {
  const id = useId()
  const label = cut(name.trim(), 34)
  const address = <tspan data-auth-slug>{slug || "namagerai"}.geraimitra.com</tspan>
  const line = { fill: "none", stroke: BLUE, strokeOpacity: 0.45, strokeWidth: 2.5, strokeDasharray: "9 8" } as const
  const [title, text] = CAPTION[step]
  const lift = account ? 1 : step === 3 ? 0.9 : pickup ? 0.6 : email ? 0.3 : 0
  return (
    <div
      className="flex h-full min-h-0 flex-col bg-brand-tint"
      style={{ backgroundImage: "linear-gradient(rgb(46 71 186/.07) 1px, transparent 1px), linear-gradient(90deg, rgb(46 71 186/.07) 1px, transparent 1px)", backgroundSize: "28px 28px" } as CSSProperties}
    >
      <div className="shrink-0 px-10 pt-[clamp(20px,5dvh,56px)] text-gx-navy">
        <p className="text-[clamp(1.625rem,2.5vw,2.375rem)] leading-[1.12] font-bold tracking-[-0.02em]">{title}</p>
        <p className="mt-1.5 max-w-[52ch] text-base leading-snug font-medium text-slate-700">{text}</p>
      </div>
      <svg data-auth-preview aria-hidden viewBox="-20 0 680 700" preserveAspectRatio="xMidYMax meet" className="mt-3 min-h-0 w-full flex-1 overflow-visible">
        <clipPath id={id}><path d="M72 136h496v410H72z" /></clipPath>
        <Ground fill="#ced7f1" />
        {/* The sketch: always there, covered as the parts arrive. */}
        <g {...line} className={EASE} style={{ opacity: contact && label ? 0 : 1 }}>
          <rect x="40" y="110" width="560" height="518" />
          <rect x="72" y="150" width="496" height="396" />
          <path d="M52 546h536M64 562h512v66H64zM30 108h580" />
          {STRIPES.map((i) => <path key={i} d={stripe(i)} />)}
          <rect x="40" y="26" width="560" height="84" rx="16" />
        </g>
        {label ? null : (
          <>
            <text x="320" y="72" textAnchor="middle" fill={BLUE} fontSize="30" fontWeight="600">Nama gerai Anda</text>
            <text x="320" y="97" textAnchor="middle" fill={BLUE} fontSize="16" className="font-mono">{address}</text>
          </>
        )}
        <Part part="gerai" on={contact} from="translateY(18px)">
          <rect x="40" y="96" width="560" height="532" fill="#fff" />
          <Interior pose={account ? "point" : "rest"} />
          <Shutter open={lift} clip={id} />
          <OpenPlate open={account} />
        </Part>
        <Part part="titik-jemput" on={contact && Boolean(place)}>
          <path d="M100 160v26M232 160v26" stroke="#5b6788" strokeWidth="2.500" />
          <rect x="82" y="184" width="168" height="40" rx="9" fill="#fff" stroke="#b9c3dd" strokeWidth="2" />
          <path d="M104 194a9 9 0 0 1 9 9c0 6-9 13-9 13s-9-7-9-13a9 9 0 0 1 9-9z" fill="#e5484d" />
          <circle cx="104" cy="203" r="3.200" fill="#fff" />
          <text x="121" y="210" fill={NAVY} fontSize="17" fontWeight="700">{cut(place, 14)}</text>
        </Part>
        <Part part="atap" on={contact}><Awning /></Part>
        <Part part="papan" on={Boolean(label)}>
          <Sign>
            {label ? (
              <>
                <text x="320" y="70" textAnchor="middle" fill="#fff" fontSize={Math.min(34, 900 / label.length)} fontWeight="700" letterSpacing="-.500">{label}</text>
                <text x="320" y="95" textAnchor="middle" fill="#fff" fillOpacity=".85" fontSize="16" className="font-mono">{address}</text>
              </>
            ) : null}
          </Sign>
        </Part>
        <Part part="kurir" on={pickup} from="translateX(420px)">
          <path d="M392 574a12 12 0 0 1 12-12h134v92H392z" fill={SKY} />
          <path d="M538 586h48c6 0 11 3 14 8l20 30c2 3 3 6 3 10v20h-85z" fill="#0b7fd0" />
          <path d="M550 596h34c3 0 5 1 7 4l14 22h-55z" fill="#dff1ff" />
          <Parcel x={430} y={630} w={56} h={42} />
          <path d="M392 646h231v8H392z" fill={NAVY} />
          {[432, 580].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy="656" r="21" fill="#0f1b3d" />
              <circle cx={cx} cy="656" r="9" fill="#c6cfe6" />
            </g>
          ))}
        </Part>
      </svg>
    </div>
  )
}

/** Phones have no room for the scene: the page itself stands under the awning, and on Daftar it is painted step by step. */
export function AwningEdge({ painted = 1 }: { painted?: number }) {
  return (
    <div aria-hidden data-awning={painted} className="relative z-10 hidden h-4 shrink-0 sm:max-[959px]:flex">
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className={`h-full flex-1 rounded-b-full border-x border-b transition-colors duration-500 motion-reduce:transition-none ${(i + 1) / 12 <= painted ? (i % 2 ? "border-primary/25 bg-white" : "border-primary bg-primary") : "border-dashed border-primary/40 bg-brand-tint"}`}
        />
      ))}
    </div>
  )
}

/** The same counter from the shoulders up, under the awning; on phones tall enough to keep the whole form in view. */
export function DoorStrip({ open, refused = false }: MasukScene) {
  const id = useId()
  const part = dayPart(new Date().getHours())
  // Cropped at the chest: the shutter starts at the lower edge of the strip.
  const lift = refused ? 0.42 : [0.4, 0.62, 0.93, 1][open]!
  return (
    <svg data-auth-strip data-open={open} aria-hidden viewBox="-70 166 780 236" preserveAspectRatio="xMidYMid slice" className="-mt-4 hidden h-[88px] w-full shrink-0 sm:h-[180px] sm:max-[959px]:[@media(min-height:730px)]:block" style={{ background: DAY[part].sky }}>
      <clipPath id={id}><path d="M72 136h496v410H72z" /></clipPath>
      <path d="M40 96h560v532H40z" fill="#fff" />
      <Interior pose={refused ? "refuse" : "rest"} />
      <Shutter open={lift} clip={id} />
    </svg>
  )
}

/**
 * Cropped blueprint elevation of the gerai under the awning for Daftar below 960 px when viewport height allows
 * (≥ 890 px). Mirrors `DaftarArt` shapes without duplicating `data-auth-preview` or `data-auth-slug`.
 */
export function DaftarStrip({ step, name = "", slug = "", contact = false, place = "", account = false }: DaftarScene) {
  const label = cut(name.trim(), 28)
  const address = `${slug || "namagerai"}.geraimitra.com`
  const line = { fill: "none", stroke: BLUE, strokeOpacity: 0.45, strokeWidth: 2.5, strokeDasharray: "9 8" } as const
  const hasLabel = Boolean(label)
  const hasPlace = contact && Boolean(place)
  return (
    <svg
      data-daftar-strip
      aria-hidden
      viewBox="-140 16 920 148"
      preserveAspectRatio="xMidYMid slice"
      className="-mt-4 hidden h-[92px] w-full shrink-0 bg-brand-tint sm:h-[144px] sm:max-[959px]:[@media(min-height:890px)]:block"
      style={{
        backgroundImage: "linear-gradient(rgb(46 71 186/.07) 1px, transparent 1px), linear-gradient(90deg, rgb(46 71 186/.07) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
      }}
    >
      {/* Dashed architectural sketch of the gerai signboard */}
      <g {...line} className={EASE} style={{ opacity: hasLabel ? 0 : 1 }}>
        <rect x="40" y="34" width="560" height="82" rx="16" />
        <path d="M72 116v46M568 116v46" />
      </g>
      {hasLabel ? null : (
        <>
          <text x="320" y="74" textAnchor="middle" fill={BLUE} fontSize="28" fontWeight="600">Nama gerai Anda</text>
          <text x="320" y="99" textAnchor="middle" fill={BLUE} fontSize="16" className="font-mono">{address}</text>
        </>
      )}
      <g className={EASE} style={{ opacity: hasLabel ? 1 : 0, transform: hasLabel ? "none" : "translateY(-8px)" }}>
        <rect x="40" y="34" width="560" height="82" rx="16" fill={NAVY} />
        <rect x="48" y="42" width="544" height="66" rx="10" fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="2" />
        {hasLabel ? (
          <>
            <text x="320" y="74" textAnchor="middle" fill="#fff" fontSize={Math.min(30, 820 / label.length)} fontWeight="700" letterSpacing="-.5">{label}</text>
            <text x="320" y="98" textAnchor="middle" fill="#fff" fillOpacity=".85" fontSize="16" className="font-mono">{address}</text>
          </>
        ) : null}
      </g>
      {/* Side status tags mirroring the full panel */}
      {hasPlace ? (
        <g className={EASE}>
          <rect x="40" y="124" width="166" height="30" rx="8" fill="#fff" stroke="#b9c3dd" strokeWidth="2" />
          <path d="M60 132a7 7 0 0 1 7 7c0 5-7 10-7 10s-7-5-7-10a7 7 0 0 1 7-7z" fill="#e5484d" />
          <circle cx="60" cy="139" r="2.5" fill="#fff" />
          <text x="74" y="144" fill={NAVY} fontSize="15" fontWeight="700">{cut(place, 14)}</text>
        </g>
      ) : null}
      {step === 3 ? (
        <g className={EASE}>
          <rect x="492" y="124" width="108" height="30" rx="8" className="transition-[fill] duration-500 motion-reduce:transition-none" fill={account ? "#15803d" : "#475569"} />
          <text x="546" y="144" textAnchor="middle" fill="#fff" fontSize="15" fontWeight="700" letterSpacing="1.2">{account ? "BUKA" : "TUTUP"}</text>
        </g>
      ) : null}
    </svg>
  )
}
