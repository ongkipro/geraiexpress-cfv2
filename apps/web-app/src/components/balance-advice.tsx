import { useState } from "react"
import { RefreshCwIcon } from "lucide-react"
import { Button } from "./ui/button"
import { api, ApiError } from "../lib/api"

// Pre-flight against the Mengantar balance (spec 09 §3.1). Advisory only: it never blocks a button. The server sends a
// Kasir the yes/no alone; the figures, the read time and `Cek Saldo` exist for the owner.
export interface BalanceInfo { synced_balance_idr?: number | null; balance_at?: number | null; balance_note?: string | null }

const rp = (n: number) => `${n < 0 ? "-" : ""}Rp ${Math.abs(n).toLocaleString("id-ID")}`
const wib = (o: Intl.DateTimeFormatOptions, ms: number) => new Intl.DateTimeFormat("id-ID", { ...o, timeZone: "Asia/Jakarta" }).format(ms)
/** `14.05 WIB`, with the date in front when it was not today. */
export function readTime(ms: number, now: number = Date.now()): string {
  const day = (t: number) => wib({ day: "numeric", month: "short" }, t)
  return `${day(ms) === day(now) ? "" : `${day(ms)} `}${wib({ hour: "2-digit", minute: "2-digit" }, ms)} WIB`
}
const COD_NOTE = "Kiriman COD tetap bisa dikirim."

/** Owner only: read the balance now. `onRead` gets the answer, so the text beside it changes in place. */
function CheckBalance({ onRead }: { onRead: (b: BalanceInfo) => void }) {
  const [pending, setPending] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  async function check() {
    if (pending) return
    setPending(true)
    setMsg(null)
    try {
      onRead(await api<BalanceInfo>("/balance/refresh", { body: {} }))
    } catch (e) {
      setMsg(e instanceof ApiError ? e.body.message : "Saldo belum bisa dibaca. Coba lagi.")
    } finally {
      setPending(false)
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" className="h-11 md:h-9" onClick={check} disabled={pending}>
        <RefreshCwIcon aria-hidden className={pending ? "animate-spin" : ""} /> {pending ? "Memeriksa…" : "Cek Saldo"}
      </Button>
      {msg ? <span role="alert" className="text-sm text-danger">{msg}</span> : null}
    </span>
  )
}

/**
 * Low-balance advice before issuing. `held`: the INV already waits for balance, so the owner always sees the figures;
 * otherwise nothing is shown while the balance covers the debit or is not known.
 */
export function BalanceAdvice({ owner, sufficient, balance, debitIdr, held = false }: { owner: boolean; sufficient: boolean | null | undefined; balance: BalanceInfo | null | undefined; debitIdr: number | null | undefined; held?: boolean }) {
  const [read, setRead] = useState<BalanceInfo | null>(null)
  if (!owner) {
    if (held || sufficient !== false) return null
    return <p role="status" className="rounded-lg bg-warn-bg px-3 py-2 text-sm font-medium text-warn">Saldo pengiriman gerai sepertinya belum cukup, jadi resi mungkin menunggu saldo. Beri tahu pemilik gerai. {COD_NOTE}</p>
  }
  // The page may have reloaded with a newer reading than the last click here.
  const b = read && (read.balance_at ?? 0) >= (balance?.balance_at ?? 0) ? read : balance
  const idr = b?.synced_balance_idr ?? null
  const need = debitIdr ?? null
  if (!held && !read && sufficient !== false) return null
  // Only a reading that worked just now says "enough": an old figure may predate the charge that emptied the balance.
  const current = b === read ? !read?.balance_note : sufficient === true
  const enough = current && idr !== null && need !== null && idr >= need
  const at = b?.balance_at ? ` (dicek ${readTime(b.balance_at)})` : ""
  return (
    <div role="status" className={`flex flex-col gap-2 rounded-lg border px-3 py-2 text-sm font-medium tabular-nums ${enough ? "border-safe/20 bg-safe-bg text-safe" : "border-warn/25 bg-warn-bg text-warn"}`}>
      <p>
        {idr === null ? "Saldo Mengantar belum diketahui" : `Saldo Mengantar ${rp(idr)}${at}`}
        {need === null ? "." : `, perkiraan potongan ${rp(need)}.`}{" "}
        {enough ? (held ? "Saldo sudah cukup: tekan Bayar ke Mengantar & Terbitkan Resi." : "Saldo sudah cukup.") : held ? "" : `Resi mungkin menunggu saldo. ${COD_NOTE}`}
      </p>
      {b?.balance_note ? <p>{b.balance_note}</p> : null}
      <CheckBalance onRead={setRead} />
    </div>
  )
}
