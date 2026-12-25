import { useCallback, useEffect, useRef, useState } from "react"
import { FileVideoIcon, ImageIcon, PaperclipIcon, RotateCwIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "../../components/ui/button"
import { ApiError } from "../../lib/api"
import { needsPreparing, prepareImage } from "../../lib/prepare-image"
import { attachmentError, attachmentKind, MAX_ATTACHMENTS } from "./model"
import { errorMessage, uploadAttachment } from "./queries"

interface Item {
  key: string
  name: string
  kind: "photo" | "video"
  preparing: boolean
  /** The checked file; null until it passed the check, so only a failed upload can be tried again. */
  file: File | null
  progress: number
  url: string | null
  error: string | null
  /** Mengantar's upload limit: no new attempt before this moment (a refused attempt counts too). */
  retryAt: number | null
  ctrl: AbortController
}

const ACCEPT = ".jpg,.jpeg,.png,.webp,.heic,.heif,.mp4,.mov,image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime"

/** Upload queue of one form (create or reply): each file goes to Mengantar on pick, with progress, retry and remove. */
export function useAttachments() {
  const [items, setItems] = useState<Item[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const ref = useRef(items)
  useEffect(() => {
    ref.current = items
  }, [items])
  useEffect(() => () => ref.current.forEach((i) => i.ctrl.abort()), [])
  const patch = useCallback((key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x))), [])
  const upload = useCallback(
    (key: string, file: File, ctrl: AbortController) =>
      uploadAttachment(file, (progress) => patch(key, { progress }), ctrl.signal).then(
        (r) => patch(key, { url: r.url, progress: 100 }),
        (e: unknown) => {
          if (ctrl.signal.aborted) return
          const at = e instanceof ApiError ? Number((e.body as ApiError["body"] & { retryAt?: number }).retryAt) : NaN
          patch(key, { error: errorMessage(e, "Lampiran gagal diunggah."), retryAt: Number.isFinite(at) ? at : null })
        },
      ),
    [patch],
  )
  const add = useCallback((files: FileList | File[]) => {
    const list = Array.from(files)
    const room = MAX_ATTACHMENTS - ref.current.length
    setNotice(list.length > room ? `Maksimal ${MAX_ATTACHMENTS} lampiran per pesan.` : null)
    const next: Item[] = []
    for (const file of list.slice(0, Math.max(0, room))) {
      const item: Item = { key: crypto.randomUUID(), name: file.name, kind: attachmentKind(file.name) ?? "photo", preparing: needsPreparing(file), file: null, progress: 0, url: null, error: null, retryAt: null, ctrl: new AbortController() }
      next.push(item)
      void prepareImage(file).then((ready) => {
        if (item.ctrl.signal.aborted) return
        const error = attachmentError(ready)
        patch(item.key, { preparing: false, name: ready.name, error, file: error ? null : ready })
        if (!error) void upload(item.key, ready, item.ctrl)
      })
    }
    setItems((xs) => [...xs, ...next])
  }, [patch, upload])
  const retry = useCallback((key: string) => {
    const file = ref.current.find((x) => x.key === key && x.error)?.file
    if (!file) return
    const ctrl = new AbortController()
    patch(key, { error: null, retryAt: null, progress: 0, ctrl })
    void upload(key, file, ctrl)
  }, [patch, upload])
  const remove = useCallback((key: string) => {
    ref.current.find((x) => x.key === key)?.ctrl.abort()
    setItems((xs) => xs.filter((x) => x.key !== key))
    setNotice(null)
  }, [])
  const clear = useCallback(() => {
    ref.current.forEach((x) => x.ctrl.abort())
    setItems([])
    setNotice(null)
  }, [])
  return {
    items,
    notice,
    add,
    retry,
    remove,
    clear,
    urls: items.filter((x) => x.url).map((x) => x.url!),
    uploading: items.some((x) => !x.url && !x.error),
    failed: items.some((x) => x.error),
  }
}

export type Attachments = ReturnType<typeof useAttachments>

/** `📎 Lampiran n/9` button + hidden file input. */
export function AttachButton({ a, disabled, compact = false, id }: { a: Attachments; disabled?: boolean; compact?: boolean; id: string }) {
  const input = useRef<HTMLInputElement>(null)
  const full = a.items.length >= MAX_ATTACHMENTS
  return (
    <>
      <input
        ref={input}
        id={id}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          if (e.target.files?.length) a.add(e.target.files)
          e.target.value = ""
        }}
      />
      <Button
        type="button"
        variant="outline"
        size={compact ? "icon" : "default"}
        disabled={disabled || full}
        aria-label={compact ? `Tambah lampiran, ${a.items.length} dari ${MAX_ATTACHMENTS}` : undefined}
        onClick={() => input.current?.click()}
      >
        <PaperclipIcon aria-hidden />
        {compact ? null : <span className="tabular-nums">Lampiran {a.items.length}/{MAX_ATTACHMENTS}</span>}
      </Button>
    </>
  )
}

/** The picked files: name, progress bar while uploading, error, remove. */
export function AttachmentList({ a, className }: { a: Attachments; className?: string }) {
  if (!a.items.length && !a.notice) return null
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {a.items.length ? (
        <ul aria-label="Lampiran" className="flex flex-wrap gap-1.5">
          {a.items.map((x) => {
            const Icon = x.kind === "video" ? FileVideoIcon : ImageIcon
            return (
              <li key={x.key} className={cn("relative flex h-11 max-w-[15rem] items-center gap-1.5 overflow-hidden rounded-lg border bg-white pr-1 pl-2.5 text-sm md:h-9", x.error ? "border-danger/60" : "border-slate-200")}>
                <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate" title={x.name}>{x.name}</span>
                <span className={cn("shrink-0 text-xs tabular-nums", x.error ? "text-danger" : "text-muted-foreground")}>
                  {x.error ? "Gagal" : x.url ? "Siap" : x.preparing ? "Mengecilkan foto…" : `${x.progress}%`}
                </span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Hapus lampiran ${x.name}`} onClick={() => a.remove(x.key)}>
                  <XIcon aria-hidden />
                </Button>
                {!x.url && !x.error ? (
                  <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-100">
                    <span className="block h-full bg-primary transition-[width]" style={{ width: `${x.progress}%` }} />
                  </span>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {a.items.filter((x) => x.error).map((x) => (
        <div key={x.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p role="alert" className="min-w-0 text-xs break-words text-danger">{x.name}: {x.error}</p>
          {x.file ? <RetryButton key={x.retryAt} at={x.retryAt} name={x.name} onClick={() => a.retry(x.key)} /> : null}
        </div>
      ))}
      {a.notice ? <p role="status" className="text-xs text-warn">{a.notice}</p> : null}
    </div>
  )
}

/** `Coba lagi` for one failed upload; disabled until Mengantar accepts a new one. */
function RetryButton({ at, name, onClick }: { at: number | null; name: string; onClick: () => void }) {
  const [ready, setReady] = useState(() => at === null || at <= Date.now())
  useEffect(() => {
    if (ready || at === null) return
    const t = setTimeout(() => setReady(true), Math.max(0, at - Date.now()))
    return () => clearTimeout(t)
  }, [ready, at])
  return (
    <Button type="button" variant="outline" size="sm" disabled={!ready} aria-label={`Coba lagi unggah ${name}`} onClick={onClick}>
      <RotateCwIcon aria-hidden /> Coba lagi
    </Button>
  )
}

export const ATTACH_HINT = "Foto besar dikecilkan otomatis. Video ≤ 10 MB (MP4, MOV) · maks. 9"
