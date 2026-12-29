import { UserPlusIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "../../../components/ui/button"
import { Input } from "../../../components/ui/input"
import { api, ApiError } from "../../../lib/api"
import type { Contact } from "./types"

const rememberRows = (list: string, n: number) => {
  try {
    sessionStorage.setItem(`gx:rows:${list}`, String(n))
  } catch {
    /* no cache */
  }
}
const rememberedRows = (list: string) => {
  try {
    return Math.max(1, Number(sessionStorage.getItem(`gx:rows:${list}`)) || 1)
  } catch {
    return 1
  }
}

/** `limit`: how many recent/matching contacts to list (the POS cards show 4, DEC-251A). */
export function PartyPicker({
  kind,
  value,
  onPick,
  onCreateNew,
  disabled = false,
  limit = 6,
  autoFocus = false,
}: {
  kind: "senders" | "recipients"
  value: Contact | null
  onPick: (c: Contact) => void
  /** Opens the quick-create popup prefilled with the current search query when no contact matches. */
  onCreateNew?: (query: string) => void
  disabled?: boolean
  limit?: number
  autoFocus?: boolean
}) {
  const [q, setQ] = useState("")
  const key = `${kind}:${limit}:${q}`
  const [res, setRes] = useState<{ key: string; items: Contact[]; err: string | null }>({ key: "", items: [], err: null })
  const items = res.items
  const loading = res.key !== key
  const err = res.key === key ? res.err : null
  useEffect(() => {
    let alive = true
    const t = setTimeout(() => {
      api<{ items: Contact[] }>(`/contacts/${kind}?q=${encodeURIComponent(q)}`)
        .then((r) => {
          if (!alive) return
          setRes({ key, items: r.items.slice(0, limit), err: null })
          // Remembered per tab so the next load of this page reserves the same rows (no jump when they arrive).
          if (!q) rememberRows(`${kind}:${limit}`, Math.min(r.items.length, limit))
        })
        .catch((e) => {
          if (!alive) return
          setRes({ key, items: [], err: e instanceof ApiError ? e.body.message : "Daftar kontak gagal dimuat." })
        })
    }, 200)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q, kind, limit, key])
  const label = kind === "senders" ? "Pengirim" : "Penerima"
  const trimmedQ = q.trim()
  const shortQ = trimmedQ.length > 26 ? `${trimmedQ.slice(0, 26)}…` : trimmedQ
  // Enter takes the one row that answers what is typed now, never a row of the search before it.
  const only = trimmedQ && !loading && !err && items.length === 1 ? items[0]! : null
  return (
    <div className="flex flex-col gap-2">
      <Input aria-label={`Cari ${label.toLowerCase()}`} placeholder={`Cari nama atau nomor HP`} value={q} onChange={(e) => setQ(e.target.value)} type="search" autoFocus={autoFocus} onKeyDown={(e) => {
        if (e.key !== "Enter" || !only || disabled) return
        e.preventDefault()
        onPick(only)
      }} />
      {/* TASK-729: the list is suggestions, not a choice already made — say which list it is. */}
      {/* Titled by the query the shown rows answer (not the one being typed); the list is by last update, so "terbaru". */}
      {/* Present while loading too: a title that appears with the rows pushed the cards below it mid-click (TASK-730). */}
      {items.length || (loading && !err) ? <p className="-mb-1 text-xs font-medium text-muted-foreground">{res.key.slice(`${kind}:${limit}:`.length).trim() ? "Hasil pencarian" : "Kontak terbaru"} · pilih satu</p> : null}
      <ul className="flex flex-col divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label={`Pilihan ${label.toLowerCase()}`}>
        {items.map((c) => (
          <li key={c.id}>
            <button type="button" aria-pressed={value?.id === c.id} onClick={() => onPick(c)} className={`group/contact grid min-h-11 w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-base transition-colors md:text-sm ${value?.id === c.id ? "bg-brand-tint font-medium text-primary" : "hover:bg-brand-tint active:bg-brand-tint-strong"}`}>
              {/* Marks one entry of the list; for a sender in the colour of the WA status its line also says in words. */}
              <span aria-hidden className={`size-2 rounded-full transition-transform group-hover/contact:scale-150 motion-reduce:transition-none ${kind === "recipients" ? "bg-primary" : c.wa_verified_at ? "bg-safe" : "bg-warn-fill"}`} />
              <span className="truncate font-medium text-slate-900 group-hover/contact:text-primary">{c.display_brand_name ?? c.true_name ?? c.name}</span>
              {/* One line (the loading row reserves its height): the area name and the WA status give way, never the phone
                  number or the postcode. No `truncate` here: its nowrap drops the space in front of `·`. */}
              <span className="col-start-2 flex min-w-0 text-xs whitespace-pre text-muted-foreground tabular-nums">
                <span className="shrink-0">{c.true_phone ?? c.phone}</span>
                {c.subdistrict_name ? <span className="overflow-hidden text-ellipsis">{` · ${c.subdistrict_name}`}</span> : null}
                {c.subdistrict_name && c.postal_code ? <span className="shrink-0">{` ${c.postal_code}`}</span> : null}
                {kind === "senders" ? <span className="overflow-hidden text-ellipsis">{c.wa_verified_at ? " · WA terverifikasi" : " · WA belum diverifikasi"}</span> : null}
              </span>
            </button>
          </li>
        ))}
        {err ? (
          <li className="px-3 py-2.5 text-base md:text-sm text-danger">{err}</li>
        ) : loading ? (
          // As tall as the rows about to replace it (a contact row is name + phone line; the count is the one this tab
          // saw last, 1 on a first visit), so they arrive without moving the page under the operator's finger.
          // lazy: a list that changed size since, or turned empty, still moves once; upgrade = cache the rows themselves.
          // Only while no row is shown: a search keeps the previous rows up, so nothing is reserved under them.
          <li style={{ ["--rows" as string]: items.length ? 1 : rememberedRows(`${kind}:${limit}`) }} className="flex min-h-[calc(var(--rows)*3.625rem+(var(--rows)-1)*1px)] items-start px-3 py-4 text-base text-muted-foreground md:min-h-[calc(var(--rows)*3.375rem+(var(--rows)-1)*1px)] md:text-sm">Memuat {label.toLowerCase()}…</li>
        ) : items.length === 0 ? (
          <li className="flex flex-col gap-2 bg-slate-50/75 px-3.5 py-3">
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium text-slate-800">
                {trimmedQ
                  ? `Data ${label.toLowerCase()} “${shortQ}” belum tercatat di gerai.`
                  : `Belum ada data ${label.toLowerCase()} tersimpan.`}
              </p>
              {onCreateNew ? null : <p className="text-xs text-muted-foreground">Tambahkan dulu di menu Kontak.</p>}
            </div>
            {onCreateNew ? (
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                onClick={() => onCreateNew(trimmedQ)}
                className="w-full justify-center"
              >
                <UserPlusIcon aria-hidden />
                {trimmedQ ? `Daftarkan “${shortQ}” Sekarang` : `Daftarkan ${label} Pertama`}
              </Button>
            ) : null}
          </li>
        ) : null}
      </ul>
    </div>
  )
}
