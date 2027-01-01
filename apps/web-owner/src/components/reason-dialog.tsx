import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react"
import { cn } from "cn"
import { toast } from "@shared/components/ui/sonner"
import { Button } from "@shared/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@shared/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@shared/components/ui/field"
import { Input } from "@shared/components/ui/input"
import { Textarea } from "@shared/components/ui/textarea"
import { SignInLink } from "@shared/components/admin/page"
import { SESSION_ENDED } from "@shared/lib/return-path"
import { useFocusInvalid } from "@shared/lib/focus-invalid"
import { api, ApiError } from "../lib/api"
import { stepUp, takeDraft, type Values } from "../lib/step-up"

/**
 * Sensitive Super Admin action (DEC-236: shadcn Dialog + Textarea): reason required, TOTP within 15 minutes
 * (server-side `owner_recent`). When the server answers TOTP_RECENT_REQUIRED, the operator is sent to re-confirm TOTP
 * (visual 07 §2) and finds this dialog open again with what they typed; it is never sent by itself. Focus returns to
 * the trigger when the dialog closes.
 */
export function ReasonAction(props: {
  label: string
  confirmLabel: string
  path: string
  extra?: Record<string, unknown>
  variant?: "default" | "outline" | "destructive"
  onDone: (data: unknown) => void
  /** What happens, in operator words; shown in the dialog description. */
  hint?: ReactNode
  /** Who or what the action applies to (gerai name, domain), named in the dialog so it is never confirmed blind. */
  target?: string
  /** Success toast made from the answer, when the answer says more than "it worked". */
  done?: (data: unknown) => string
  /** `sm` beside other small buttons, as in a card header. */
  size?: "default" | "sm"
  /** For an action that sends an unseen value along (`extra`) while the page could not reload: that value may be old. */
  disabled?: boolean
  /** The caller reports the outcome itself in `onDone` (no generic success toast). */
  silent?: boolean
  /** Refused by the API: lets the caller react to a code (e.g. refresh a page whose state went stale). */
  onError?: (code: string) => void
  /** False when the page cannot rebuild the same action after the TOTP round trip (e.g. ticked rows): only say it was not saved. */
  keepDraft?: boolean
  /** The page itself rebuilds the action after the TOTP round trip: what to keep (IDs only), and what it took back, once. */
  draft?: { key: string; values: Values; take: () => Values | null }
  /** One value besides the reason; `parse` returns `undefined` when it is not valid (then `invalid` is shown under it). */
  field?: { name: string; label: string; initial?: string; description?: string; inputMode?: "email" | "numeric"; invalid: string; parse: (raw: string) => string | number | null | undefined }
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [value, setValue] = useState(props.field?.initial ?? "")
  const [valueError, setValueError] = useState<string | null>(null)
  const [formRef, focusInvalid] = useFocusInvalid()
  const [restored, setRestored] = useState(false)
  const id = useId()
  const draftKey = [props.path, props.target ?? "", JSON.stringify(props.extra ?? null)].join("|")

  // Back from the TOTP step-up: the dialog that left opens again. A table row renders its actions twice (table and phone
  // card, one hidden by CSS): only the trigger on screen takes the draft, so focus can return to it.
  const trigger = useRef<HTMLButtonElement>(null)
  const takeOwn = props.draft?.take
  useEffect(() => {
    queueMicrotask(() => {
      if (!trigger.current?.getClientRects().length) return
      const d = takeOwn ? takeOwn() : takeDraft(draftKey)
      if (!d) return
      setReason(d.reason ?? "")
      if (d.value !== undefined) setValue(d.value)
      setRestored(true)
      setOpen(true)
    })
  }, [draftKey, takeOwn])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const parsed = props.field?.parse(value.trim())
    if (props.field && parsed === undefined) {
      setValueError(props.field.invalid)
      setError(null)
      focusInvalid()
      return
    }
    setPending(true)
    setError(null)
    try {
      const data = await api(props.path, { body: { ...props.extra, ...(props.field ? { [props.field.name]: parsed } : {}), reason } })
      setOpen(false)
      setReason("")
      setRestored(false)
      if (!props.silent) toast.success(props.done ? props.done(data) : `Berhasil: ${props.label}.`)
      props.onDone(data)
    } catch (err) {
      if (err instanceof ApiError && err.body.code === "TOTP_RECENT_REQUIRED") {
        if (props.draft) stepUp(window.location.pathname + window.location.search, { key: props.draft.key, values: { ...props.draft.values, reason } })
        else stepUp(window.location.pathname + window.location.search, props.keepDraft === false ? undefined : { key: draftKey, values: { reason, ...(props.field ? { value } : {}) } })
        return
      }
      setError(err instanceof ApiError ? err.body.message : "Terjadi kesalahan. Silakan coba lagi.")
      if (err instanceof ApiError) props.onError?.(err.body.code)
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return
        setOpen(o)
        if (o) setValue(props.field?.initial ?? "")
        else {
          setError(null)
          setValueError(null)
          setRestored(false)
        }
      }}
    >
      <DialogTrigger ref={trigger} disabled={props.disabled} render={<Button variant={props.variant ?? "default"} size={props.size} className={cn("h-auto min-h-11 py-2 text-center whitespace-normal md:py-0", props.size === "sm" ? "md:h-8 md:min-h-8" : "md:h-9 md:min-h-9")} />}>{props.label}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{props.label}</DialogTitle>
            {props.target || props.hint ? (
              <DialogDescription>
                {props.target ? <>Untuk <strong className="font-semibold text-foreground">{props.target}</strong>. </> : null}
                {props.hint}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          {restored ? <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">Tindakan ini <strong>belum dijalankan</strong>. Periksa kembali, lalu tekan {props.confirmLabel}.</p> : null}
          {props.field ? (
            <Field data-invalid={valueError ? true : undefined}>
              <FieldLabel htmlFor={`${id}-nilai`}>{props.field.label}</FieldLabel>
              <Input id={`${id}-nilai`} inputMode={props.field.inputMode} autoComplete="off" value={value} onChange={(e) => { setValue(e.target.value); setValueError(null) }} aria-invalid={valueError ? true : undefined} className="tabular-nums" />
              {valueError ? <FieldError>{valueError}</FieldError> : props.field.description ? <FieldDescription>{props.field.description}</FieldDescription> : null}
            </Field>
          ) : null}
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={id}>Alasan (min. 5 karakter, dicatat di log audit)</FieldLabel>
            <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} aria-invalid={error ? true : undefined} />
            {error ? <FieldError>{error}</FieldError> : null}
            {error === SESSION_ENDED ? <SignInLink size="sm" className="self-start" /> : null}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => { setOpen(false); setError(null); setValueError(null); setRestored(false) }} disabled={pending}>
              Batal
            </Button>
            <Button type="submit" variant={props.variant === "destructive" ? "destructive" : "default"} disabled={pending || props.disabled || reason.trim().length < 5}>
              {pending ? "Memproses…" : props.confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
