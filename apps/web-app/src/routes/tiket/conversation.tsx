import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Link, useRouter } from "@tanstack/react-router"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeftIcon, CheckIcon, CopyIcon, ExternalLinkIcon, LockIcon, MessageSquareTextIcon, SendHorizontalIcon } from "lucide-react"
import { cn } from "cn"
import { toast } from "sonner"
import { CalloutAlert, StatusBadge } from "../../components/admin/page"
import { Button, buttonVariants } from "../../components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "../../components/ui/dropdown-menu"
import { Skeleton } from "../../components/ui/skeleton"
import { Textarea } from "../../components/ui/textarea"
import { useVisualViewport } from "../../hooks/use-visual-viewport"
import { useWorkspace } from "../../shell/workspace"
import { api, ApiError } from "../../lib/api"
import { sellerWebUrl } from "../../lib/mengantar-web"
import { courierLabel } from "../../lib/status"
import { AttachButton, AttachmentList, useAttachments } from "./attachments"
import { attachmentChips, claimDeadlines, filedLate, claimLabel, claimTone, draftKey, insertSnippet, isClaim, isUncertainReply, joinDraft, LATE_CLAIM, MESSAGE_MAX, messageError, messageTime, priorityLabel, progressLabel, REPLY_MIN, REPLY_TEMPLATES, replyNotice, senderLabel, shownStatus, subjectOf, TYPE_LABEL, type TicketDetail, type TicketRow } from "./model"
import { errorMessage, invalidateLists, lateClaims, onDraftAppended, patchRow, readDraft, tiketKeys, useNow, useTicketDetail, writeDraft } from "./queries"

const UNCERTAIN = "Balasan belum pasti terkirim — periksa percakapan"
const NOTICE = { banding: "Klaim ditolak. Balas dengan alasan dan bukti baru untuk mengajukan banding.", ditutup: "Tiket sudah ditutup. Anda masih bisa membalas." }

/**
 * One ticket's conversation (visual 06 §5.1–5.3): header, messages read live from Mengantar, reply composer.
 * `pane` = desktop split pane / tablet sheet (scrolls inside its box); `page` = phone route (composer pinned above the
 * keyboard, Back to the list).
 */
export function Conversation({ id, variant, owner }: { id: string; variant: "pane" | "page"; owner: boolean }) {
  const q = useTicketDetail(id)
  const now = useNow(60_000)
  const page = variant === "page"
  if (q.isPending) return <ConversationSkeleton page={page} />
  if (q.isError || !q.data) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {page ? <BackLink /> : null}
        <CalloutAlert title="Tiket tidak dapat dimuat" tone="destructive" action={<Button variant="outline" size="sm" onClick={() => void q.refetch()}>Coba lagi</Button>}>
          {errorMessage(q.error, "Periksa koneksi lalu coba lagi.")}
        </CalloutAlert>
      </div>
    )
  }
  return <Thread key={id} d={q.data} page={page} owner={owner} now={now} refetching={q.isFetching} />
}

function BackLink() {
  return (
    <Link to="/tiket" search={(prev: Record<string, unknown>) => prev as never} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-slate-900">
      <ArrowLeftIcon aria-hidden className="size-4" /> Semua tiket
    </Link>
  )
}

function ConversationSkeleton({ page }: { page: boolean }) {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Memuat percakapan">
      {page ? <BackLink /> : null}
      <Skeleton className="h-6 w-2/5" />
      <Skeleton className="h-4 w-3/5" />
      <Skeleton className="mt-4 h-16 w-3/4" />
      <Skeleton className="ml-auto h-12 w-2/3" />
      <Skeleton className="h-16 w-3/4" />
    </div>
  )
}

/** Copies one number; the icon and its name say `Tersalin` for two seconds. */
function CopyNumber({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      toast.error("Tidak bisa menyalin otomatis. Blok nomornya lalu salin.")
    }
  }
  return (
    <span className="inline-flex items-center">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} title={label} onClick={() => void copy()}>
        {copied ? <CheckIcon aria-hidden className="text-safe" /> : <CopyIcon aria-hidden />}
      </Button>
      <span role="status" className="text-xs font-normal text-safe">{copied ? "Tersalin" : ""}</span>
    </span>
  )
}

function Header({ t, d, owner, page, late }: { t: TicketRow; d: TicketDetail; owner: boolean; page: boolean; late: boolean }) {
  const claim = isClaim(t.type)
  const deadlines = claim ? claimDeadlines(t.type, d.deadlines) : []
  const prio = t.type === "order" ? priorityLabel(t.priority) : null
  const progress = t.isPrioritized ? progressLabel(t.priorityProgress) : null
  const Heading = page ? "h1" : "h2"
  return (
    <div className="flex flex-col gap-1.5 border-b border-slate-100 px-4 pt-3 pb-3 md:px-5">
      {page ? <BackLink /> : null}
      <div className="flex flex-wrap items-center gap-x-1">
        <Heading className="min-w-0 text-base font-semibold break-words text-slate-950 tabular-nums md:text-lg">
          {t.ticketId} <span className="font-normal text-muted-foreground">· {TYPE_LABEL[t.type] ?? "Tiket"}</span>
        </Heading>
        <CopyNumber label="Salin nomor tiket" value={t.ticketId} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        <StatusBadge tone={shownStatus(t).tone}>{shownStatus(t).label}</StatusBadge>
        {t.type === "order" ? <span>{subjectOf(t)}</span> : null}
        {claim && t.claimResult ? <StatusBadge tone={claimTone(t.claimResult)}>{claimLabel(t.claimResult)}</StatusBadge> : null}
        {prio && t.priority !== "Medium" ? <StatusBadge tone={t.priority === "Urgent" ? "danger" : "warn"}>{prio}</StatusBadge> : null}
        {progress ? <span>· Diprioritaskan: {progress}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 text-sm text-slate-700 tabular-nums">
        {t.slug ? (
          <Link to="/kiriman/$slug" params={{ slug: t.slug }} className="inline-flex min-h-11 items-center gap-1 font-medium text-primary hover:underline md:min-h-0">
            INV {t.slug.toUpperCase()}
          </Link>
        ) : (
          <span className="text-muted-foreground">Bukan kiriman GeraiExpress</span>
        )}
        <span aria-hidden>·</span>
        <span>{courierLabel(t.courier)}</span>
        {t.trackingId ? (
          <>
            <span aria-hidden>·</span>
            <span className="inline-flex min-w-0 items-center gap-x-1">
              <span className="min-w-0 break-all">{t.trackingId}</span>
              <CopyNumber label="Salin resi" value={t.trackingId} />
            </span>
          </>
        ) : null}
      </div>
      {claim ? (
        <p className="flex flex-wrap gap-x-3 text-sm tabular-nums">
          {typeof d.packageReceived !== "boolean" ? null : <span>{d.packageReceived ? "Paket: sudah diterima" : "Paket: belum diterima"}</span>}
          {deadlines.map((x) => <span key={x.label}>{x.label}: {x.date}</span>)}
          {late ? <span className="font-medium text-danger">Diajukan lewat batas</span> : null}
          {/* Owner only: the server strips the amount for a Kasir; an absent field is simply not shown. */}
          {owner && typeof t.claimAmountIdr === "number" ? <span>Nilai klaim Rp {t.claimAmountIdr.toLocaleString("id-ID")}</span> : null}
        </p>
      ) : null}
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        Menutup atau memprioritaskan tiket dilakukan di dashboard Mengantar.
        {owner ? (
          <a href={sellerWebUrl(d.environment)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 font-medium text-primary underline-offset-4 hover:underline md:min-h-0">
            Buka Mengantar <ExternalLinkIcon aria-hidden className="size-3" />
          </a>
        ) : null}
      </p>
    </div>
  )
}

function Thread({ d, page, owner, now, refetching }: { d: TicketDetail; page: boolean; owner: boolean; now: number; refetching: boolean }) {
  const t = d.ticket
  const end = useRef<HTMLLIElement>(null)
  const scroller = useRef<HTMLOListElement>(null)
  // Newest message in view on open and after a reply (the pane scrolls inside itself; the phone page scrolls the window).
  useLayoutEffect(() => {
    if (page) end.current?.scrollIntoView({ block: "end" })
    else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [d.messages.length, page])
  const late = isClaim(t.type) && (lateClaims.has(t.ticketId) || filedLate(t, d.deadlines))
  const locked = t.isForceClosed || !d.canReply
  return (
    <div className={cn("flex min-h-0 flex-col", !page && "h-full")}>
      <Header t={t} d={d} owner={owner} page={page} late={late} />
      {late ? (
        <div className="px-4 pt-3 md:px-5">
          <CalloutAlert title={LATE_CLAIM} />
        </div>
      ) : null}
      <ol ref={scroller} aria-label="Percakapan" aria-busy={refetching} className={cn("flex flex-col gap-3 px-4 py-4 md:px-5", !page && "min-h-0 flex-1 overflow-y-auto")}>
        {d.messages.length === 0 ? <li className="py-6 text-center text-sm text-muted-foreground">Belum ada pesan.</li> : null}
        {d.messages.map((m, i) => (
          <Bubble key={i} from={m.from} who={senderLabel(m.from, m.senderName, m.author)} when={messageTime(m.createdAt, now)} attachments={m.attachments ?? []}>
            {m.message}
          </Bubble>
        ))}
        {t.status === "Replied" ? <Handled t={t} /> : null}
        {/* Phones: the newest message and its action stop above the pinned composer, not under it. */}
        <li ref={end} aria-hidden className={cn("h-px", page && "scroll-mb-44")} />
      </ol>
      {locked ? (
        <p role="status" className={cn("flex items-center gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 text-sm text-muted-foreground md:px-5", page && "mb-2 rounded-lg border")}>
          <LockIcon aria-hidden className="size-4 shrink-0" />
          {t.isForceClosed ? "Tiket ditutup karena klaim disetujui penuh." : "Tiket ini tidak bisa dibalas lagi."}
        </p>
      ) : (
        <Composer ticket={t} page={page} notice={replyNotice(t, locked)} />
      )}
    </div>
  )
}

/** `Tidak Perlu Dibalas` and its undo (spec 04 §4.4): kept here only, and a newer answer brings the ticket back. */
function Handled({ t }: { t: TicketRow }) {
  const qc = useQueryClient()
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function mark() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const r = await api<{ ticket: TicketRow }>(`/tickets/${encodeURIComponent(t.ticketId)}/handled`, { body: { handled: !t.handled, answerAt: t.lastReplyAt ?? t.updatedAt } })
      qc.setQueryData<TicketDetail>(tiketKeys.detail(t.ticketId), (old) => (old ? { ...old, ticket: { ...old.ticket, handled: r.ticket.handled } } : old))
      patchRow(qc, t.ticketId, { handled: r.ticket.handled })
      invalidateLists(qc)
      // The sidebar `Perlu Dibalas` badge comes with the workspace. The router scrolls to the top once it has re-read it;
      // on a phone that would push the undo out of sight.
      const y = window.scrollY
      const off = router.subscribe("onRendered", (e) => {
        off()
        if (!e.hrefChanged) window.scrollTo(0, y)
      })
      void router.invalidate()
    } catch (e) {
      setError(errorMessage(e, "Gagal menyimpan. Coba lagi."))
      // An answer that came meanwhile: show it before it can be put away.
      if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: tiketKeys.detail(t.ticketId) })
    } finally {
      setPending(false)
    }
  }
  return (
    <li className="flex flex-col items-center gap-1.5 pt-1 text-center">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void mark()}>
        {pending ? "Menyimpan…" : t.handled ? "Kembalikan ke Perlu Dibalas" : "Tidak Perlu Dibalas"}
      </Button>
      <span className="text-xs text-muted-foreground">Hanya di GeraiExpress. Status di Mengantar tidak berubah.</span>
      {error ? <span role="alert" className="text-sm font-medium text-danger">{error}</span> : null}
    </li>
  )
}

function Bubble({ from, who, when, attachments, children }: { from: string; who: string; when: string; attachments: string[]; children: ReactNode }) {
  if (from === "SYSTEM") {
    return (
      <li className="mx-auto max-w-[90%] text-center text-xs text-muted-foreground">
        <span className="whitespace-pre-line">{children}</span>
        {when ? <span className="tabular-nums"> · {when}</span> : null}
      </li>
    )
  }
  const own = from === "SELLER"
  const chips = attachmentChips(attachments)
  return (
    <li className={cn("flex max-w-[85%] flex-col gap-1 md:max-w-[75%]", own ? "items-end self-end" : "items-start self-start")}>
      <span className="text-xs text-muted-foreground tabular-nums">
        {who}
        {when ? ` · ${when}` : ""}
      </span>
      <div className={cn("rounded-2xl px-3.5 py-2.5 text-base break-words whitespace-pre-line text-slate-900 md:text-sm", own ? "rounded-br-md bg-brand-tint" : "rounded-bl-md border border-slate-200 bg-white")}>{children}</div>
      {chips.length ? (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c, i) => (
            <a key={`${i}-${c.url}`} href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-full border border-slate-200 bg-white px-3 text-sm font-medium text-primary hover:bg-slate-50 md:min-h-8 md:text-xs">
              {c.label} <ExternalLinkIcon aria-hidden className="size-3" />
            </a>
          ))}
        </div>
      ) : null}
    </li>
  )
}

function Composer({ ticket, page, notice }: { ticket: TicketRow; page: boolean; notice: keyof typeof NOTICE | null }) {
  const qc = useQueryClient()
  const router = useRouter()
  const w = useWorkspace()
  const dKey = draftKey(w.tenant.id, w.user.id, ticket.ticketId)
  const [text, setText] = useState(() => readDraft(dKey))
  const [error, setError] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  // The unsent reply survives leaving the ticket (sessionStorage: this tab only).
  useEffect(() => writeDraft(dKey, text), [dKey, text])
  // `Buat Tiket` over this open conversation left its unsent message here.
  useEffect(() => onDraftAppended(dKey, (message) => setText((cur) => joinDraft(cur, message))), [dKey])
  const [uncertain, setUncertain] = useState(false)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const a = useAttachments()
  const fieldId = `balas-${ticket.ticketId}`
  const counter = text.trim().length
  const invalid = messageError(text, REPLY_MIN)
  const sendLabel = notice === "banding" ? "Kirim Banding" : "Kirim Balasan"
  const canSend = !invalid && !pending && !a.uploading && !a.failed

  async function send() {
    if (inFlight.current) return
    const err = messageError(text, REPLY_MIN)
    if (err) return setError(err)
    if (a.uploading) return setError("Tunggu lampiran selesai diunggah.")
    if (a.failed) return setError("Coba lagi atau hapus lampiran yang gagal diunggah dulu.")
    inFlight.current = true
    setPending(true)
    setError(null)
    setUncertain(false)
    try {
      const r = await api<{ ticket: TicketRow }>(`/tickets/${encodeURIComponent(ticket.ticketId)}/reply`, { body: { message: text.trim(), attachments: a.urls.length ? a.urls : undefined } })
      setText("")
      writeDraft(dKey, "")
      a.clear()
      patchRow(qc, ticket.ticketId, r.ticket)
      toast.success(notice === "banding" ? "Banding terkirim ke Mengantar." : "Balasan terkirim ke Mengantar.")
      void qc.invalidateQueries({ queryKey: tiketKeys.detail(ticket.ticketId) })
      invalidateLists(qc)
      // The sidebar `Perlu Dibalas` badge comes with the workspace.
      void router.invalidate()
    } catch (e) {
      if (e instanceof ApiError && !isUncertainReply(e.status, e.body.code)) {
        setError(e.body.field_errors?.message ?? e.body.message)
      } else {
        // Never resend on our own: read the conversation again and let the operator see whether it arrived.
        setUncertain(true)
        void qc.invalidateQueries({ queryKey: tiketKeys.detail(ticket.ticketId) })
      }
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  // Phones: the composer is pinned to the bottom and rides above the on-screen keyboard (iOS keeps fixed layers under it).
  const vv = useVisualViewport(page)
  const lift = vv && vv.scale < 1.01 ? vv.below : 0
  const box = useRef<HTMLFormElement>(null)
  // Room for the pinned composer before it is measured, so the first scroll can already clear it.
  const [height, setHeight] = useState(176)
  useEffect(() => {
    if (!page || !box.current) return
    const el = box.current
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [page])

  const form = (
    <form
      ref={box}
      aria-label="Balas tiket"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
      style={page ? { bottom: lift } : undefined}
      className={cn("flex flex-col gap-2 border-t border-slate-200 bg-white px-4 py-3 md:px-5", page && "fixed inset-x-0 z-30 pb-[max(0.75rem,env(safe-area-inset-bottom))]")}
    >
      {notice ? <p className={cn("border-l-4 py-0.5 pl-3 text-sm", notice === "banding" ? "border-warn font-medium text-foreground" : "border-slate-200 text-muted-foreground")}>{NOTICE[notice]}</p> : null}
      {uncertain ? <p role="alert" className="text-sm font-medium text-warn">{UNCERTAIN}</p> : null}
      {error ? <p role="alert" className="text-sm font-medium text-danger">{error}</p> : null}
      <AttachmentList a={a} />
      <div className={cn("flex gap-2", page ? "items-end" : "flex-col")}>
        {page ? <AttachButton a={a} id={`${fieldId}-file`} compact disabled={pending} /> : null}
        <label htmlFor={fieldId} className="sr-only">Tulis balasan</label>
        <Textarea
          ref={area}
          id={fieldId}
          value={text}
          maxLength={MESSAGE_MAX}
          rows={page ? 1 : 3}
          placeholder={`Tulis balasan… (min. ${REPLY_MIN} karakter)`}
          aria-describedby={`${fieldId}-count`}
          aria-invalid={Boolean(error) || undefined}
          disabled={pending}
          className={cn("max-h-40 resize-none", page ? "min-h-11 flex-1" : "min-h-20")}
          onChange={(e) => {
            setText(e.target.value)
            if (error) setError(null)
          }}
          onKeyDown={(e) => {
            // Ctrl/⌘ + Enter sends on desktop; a plain Enter keeps writing a new line.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void send()
            }
          }}
        />
        {page ? (
          <Button type="submit" size="icon" aria-label={sendLabel} disabled={!canSend}>
            <SendHorizontalIcon aria-hidden />
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!page ? <AttachButton a={a} id={`${fieldId}-file`} disabled={pending} /> : null}
          <TemplateMenu
            disabled={pending}
            onPick={(snippet) => {
              const el = area.current
              const r = insertSnippet(text, snippet, el ? el.selectionEnd : text.length)
              if (r.text.length > MESSAGE_MAX) return setError(`Balasan paling banyak ${MESSAGE_MAX.toLocaleString("id-ID")} karakter.`)
              setText(r.text)
              setError(null)
              requestAnimationFrame(() => {
                el?.focus()
                el?.setSelectionRange(r.caret, r.caret)
              })
            }}
          />
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <span id={`${fieldId}-count`} className={cn("text-xs tabular-nums", counter > 0 && counter < REPLY_MIN ? "text-warn" : "text-muted-foreground")}>
            {counter.toLocaleString("id-ID")}/{MESSAGE_MAX.toLocaleString("id-ID")}
            {counter < REPLY_MIN ? ` · min. ${REPLY_MIN} karakter` : ""}
          </span>
          {!page ? (
            <Button type="submit" disabled={!canSend}>
              <SendHorizontalIcon aria-hidden data-icon="inline-start" />
              {pending ? "Mengirim…" : sendLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  )
  // The pinned composer leaves room below the last message.
  return page ? (
    <>
      <div aria-hidden style={{ height: height + 8 }} />
      {form}
    </>
  ) : (
    form
  )
}

/** `Template`: inserts a saved reply at the cursor (docs/research/04 §3). */
function TemplateMenu({ disabled, onPick }: { disabled?: boolean; onPick: (snippet: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} className={buttonVariants({ variant: "outline" })}>
        <MessageSquareTextIcon aria-hidden data-icon="inline-start" />
        Template
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-[min(22rem,calc(100vw-2rem))]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sisipkan balasan</DropdownMenuLabel>
          {REPLY_TEMPLATES.map((t) => (
            <DropdownMenuItem key={t} onClick={() => onPick(t)} className="min-h-11 py-2 whitespace-normal md:min-h-9">
              {t}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
