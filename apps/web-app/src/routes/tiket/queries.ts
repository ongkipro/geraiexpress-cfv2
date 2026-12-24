import { useEffect, useState } from "react"
import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { api, ApiError } from "../../lib/api"
import { joinDraft, listQuery, type ShipmentTickets, type TicketDetail, type TicketList, type TicketRow, type TicketTab, type TypeFilter, type UploadedAttachment } from "./model"

// No browser polling (DEC-275 §3): the server syncs on read at most every 5 minutes; the client keeps answers for 60 s
// and refreshes on `Perbarui`, a reply, a new ticket, or (the list only) a return to the tab after 5 minutes.
const STALE = 60_000

export const tiketKeys = {
  all: ["tiket"] as const,
  list: (f: { tab?: TicketTab; type?: TypeFilter; q?: string; page?: number }) => ["tiket", "list", f] as const,
  detail: (id: string) => ["tiket", "detail", id] as const,
  shipment: (slug: string) => ["tiket", "shipment", slug] as const,
}

export function useTicketList(f: { tab?: TicketTab; type?: TypeFilter; q?: string; page?: number }) {
  return useQuery({
    queryKey: tiketKeys.list(f),
    queryFn: () => api<TicketList>(`/tickets?${listQuery(f)}`),
    // Coming back to the tab re-reads the mirror once the answer is 5 minutes old (the server gate decides any upstream walk).
    // `key_missing` is re-asked at once (the key may have just been saved; the server makes no upstream call then).
    staleTime: (q) => (q.state.data?.syncState === "key_missing" ? 0 : 5 * 60_000),
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  })
}

export function useTicketDetail(id: string | null) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: tiketKeys.detail(id ?? ""),
    enabled: Boolean(id),
    staleTime: STALE,
    // Opening a ticket sets its `seen_at` on the server: clear the unread dot of the rows already on screen.
    queryFn: async () => {
      const d = await api<TicketDetail>(`/tickets/${encodeURIComponent(id!)}`)
      patchRow(qc, d.ticket.ticketId, { ...d.ticket, unread: false })
      return d
    },
  })
}

export function useShipmentTickets(slug: string | null) {
  return useQuery({
    queryKey: tiketKeys.shipment(slug ?? ""),
    enabled: Boolean(slug),
    staleTime: STALE,
    queryFn: () => api<ShipmentTickets>(`/shipments/${encodeURIComponent(slug!)}/tickets`),
  })
}

/** Replaces one row in every cached list (header changes after a reply, unread cleared after opening). */
export function patchRow(qc: QueryClient, ticketId: string, row: Partial<TicketRow>) {
  qc.setQueriesData<TicketList>({ queryKey: ["tiket", "list"] }, (old) =>
    old ? { ...old, items: old.items.map((r) => (r.ticketId === ticketId ? { ...r, ...row } : r)) } : old,
  )
}

/** After a reply or a new ticket: lists and the INV's ticket block re-read the mirror (no upstream call by itself). */
export function invalidateLists(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["tiket", "list"] })
  void qc.invalidateQueries({ queryKey: ["tiket", "shipment"] })
}

/** Re-render on a slow clock for relative times ("3 menit lalu"); never a network call. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

/**
 * `POST /api/app/tickets/attachments` (multipart `file`) with upload progress — `fetch` has no upload progress, so
 * this one call uses XHR. Resolves with the Mengantar URL; rejects with an ApiError carrying the Indonesian message.
 */
export function uploadAttachment(file: File, onProgress: (pct: number) => void, signal: AbortSignal): Promise<UploadedAttachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", "/api/app/tickets/attachments")
    xhr.withCredentials = true
    xhr.responseType = "json"
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)))
    }
    xhr.onload = () => {
      const j = xhr.response as { ok: true; data: UploadedAttachment } | { ok: false; error: ApiError["body"] } | null
      if (j && j.ok) {
        onProgress(100)
        resolve(j.data)
      } else reject(new ApiError(xhr.status, j && !j.ok ? j.error : { code: "BAD_RESPONSE", message: "Lampiran gagal diunggah. Coba lagi.", field_errors: {} }))
    }
    xhr.onerror = () => reject(new ApiError(0, { code: "NETWORK", message: "Koneksi terputus saat mengunggah lampiran.", field_errors: {} }))
    xhr.onabort = () => reject(new ApiError(0, { code: "ABORTED", message: "Unggahan dibatalkan.", field_errors: {} }))
    signal.addEventListener("abort", () => xhr.abort(), { once: true })
    const body = new FormData()
    body.append("file", file, file.name)
    xhr.send(body)
  })
}

// Unsent reply drafts (`draftKey`), this browser tab only.
export function readDraft(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}

export function writeDraft(key: string, text: string) {
  try {
    if (text.trim()) sessionStorage.setItem(key, text)
    else sessionStorage.removeItem(key)
  } catch {
    // Storage full or blocked: the draft just is not kept.
  }
}

const DRAFT_EVENT = "gx:tiket-draft"
/** Adds a message to a ticket's draft from outside its reply field; a field already open on that ticket takes it over. */
export function appendDraft(key: string, message: string) {
  writeDraft(key, joinDraft(readDraft(key), message))
  window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail: { key, message } }))
}
/** Calls `f` with the message `appendDraft` added to this ticket (not the stored draft: storage may be blocked); returns the unsubscribe. */
export function onDraftAppended(key: string, f: (message: string) => void): () => void {
  const on = (e: Event) => {
    const d = (e as CustomEvent<{ key: string; message: string }>).detail
    if (d.key === key) f(d.message)
  }
  window.addEventListener(DRAFT_EVENT, on)
  return () => window.removeEventListener(DRAFT_EVENT, on)
}

/** Tickets whose create answer carried a late-claim `warning` in this session (spec 04 §4.5). */
export const lateClaims = new Set<string>()

export const errorMessage = (e: unknown, fallback: string) => (e instanceof ApiError ? e.body.message : fallback)
