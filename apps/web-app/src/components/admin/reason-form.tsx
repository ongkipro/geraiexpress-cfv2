import { useId, useState } from "react"
import { ApiError } from "../../lib/api"
import { Button } from "../ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "../ui/field"
import { Input } from "../ui/input"

/** Inline confirmation that asks for a recorded reason (5–200 characters), instead of a popup. */
export function ReasonForm({ title, label, hint, submitLabel, cancelLabel = "Kembali", autoFocus = true, onSubmit, onCancel }: {
  /** Accessible name of the form. */
  title: string
  label: string
  hint?: string
  submitLabel: string
  cancelLabel?: string
  /** False when the form appears beside a control still in use: focus (and a phone's keyboard) must not jump to it. */
  autoFocus?: boolean
  /** Rejects to keep the form open with the server's message. */
  onSubmit: (reason: string) => Promise<unknown>
  onCancel: () => void
}) {
  const id = useId()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  return (
    <form
      aria-label={title}
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending || reason.trim().length < 5) return
        setPending(true)
        setError(null)
        try {
          await onSubmit(reason.trim())
        } catch (err) {
          setError(err instanceof ApiError ? err.body.message : "Gagal menyimpan. Coba lagi.")
        } finally {
          setPending(false)
        }
      }}
      className="flex w-full flex-col gap-2 py-3"
      noValidate
    >
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Input id={id} autoFocus={autoFocus} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        {error ? <FieldError>{error}</FieldError> : null}
        <FieldDescription>{hint ? `${hint} ` : ""}Alasan minimal 5 karakter.</FieldDescription>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || reason.trim().length < 5}>{pending ? "Menyimpan…" : submitLabel}</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>{cancelLabel}</Button>
      </div>
    </form>
  )
}
