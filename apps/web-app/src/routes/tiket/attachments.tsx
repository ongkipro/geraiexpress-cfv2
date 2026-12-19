import { useCallback, useEffect, useRef, useState } from "react"
import { FileVideoIcon, ImageIcon, PaperclipIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "../../components/ui/button"
import { attachmentError, attachmentKind, MAX_ATTACHMENTS } from "./model"
import { errorMessage, uploadAttachment } from "./queries"

interface Item {
  key: string
  name: string
  kind: "photo" | "video"
  progress: number
  url: string | null
  error: string | null
  ctrl: AbortController
}

const ACCEPT = ".jpg,.jpeg,.png,.mp4,.mov,image/jpeg,image/png,video/mp4,video/quicktime"

/** Upload queue of one form (create or reply): each file goes to Mengantar on pick, with progress and remove. */
export function useAttachments() {
  const [items, setItems] = useState<Item[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const ref = useRef(items)
  useEffect(() => {
    ref.current = items
  }, [items])
  useEffect(() => () => ref.current.forEach((i) => i.ctrl.abort()), [])
  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)))
  const add = useCallback((files: FileList | File[]) => {
    const list = Array.from(files)
    const room = MAX_ATTACHMENTS - ref.current.length
    setNotice(list.length > room ? `Maksimal ${MAX_ATTACHMENTS} lampiran per pesan.` : null)
    const next: Item[] = []
    for (const file of list.slice(0, Math.max(0, room))) {
      const err = attachmentError(file)
      const item: Item = { key: crypto.randomUUID(), name: file.name, kind: attachmentKind(file.name) ?? "photo", progress: 0, url: null, error: err, ctrl: new AbortController() }
      next.push(item)
      if (err) continue
      uploadAttachment(file, (progress) => patch(item.key, { progress }), item.ctrl.signal).then(
        (r) => patch(item.key, { url: r.url, progress: 100 }),
        (e: unknown) => {
          if (!item.ctrl.signal.aborted) patch(item.key, { error: errorMessage(e, "Lampiran gagal diunggah.") })
        },
      )
    }
    setItems((xs) => [...xs, ...next])
  }, [])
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
                  {x.error ? "Gagal" : x.url ? "Siap" : `${x.progress}%`}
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
        <p key={x.key} role="alert" className="text-xs text-danger">{x.name}: {x.error}</p>
      ))}
      {a.notice ? <p role="status" className="text-xs text-warn">{a.notice}</p> : null}
    </div>
  )
}

export const ATTACH_HINT = "Foto ≤ 2 MB (JPG, PNG) · Video ≤ 10 MB (MP4, MOV) · maks. 9"
