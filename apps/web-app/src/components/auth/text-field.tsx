import { useId, useState } from "react"
import { Field, FieldDescription, FieldError, FieldLabel } from "../ui/field"
import { Input } from "../ui/input"

export function TextField(props: {
  label: string
  name: string
  type?: string
  value: string
  onChange: (v: string) => void
  autoComplete?: string
  inputMode?: "text" | "email" | "tel" | "numeric" | "decimal"
  placeholder?: string
  error?: string
  hint?: string
  required?: boolean
  maxLength?: number
  /** Fixed text inside the input frame on the right (`.geraimitra.com`). */
  suffix?: string
  /** A one-time code: monospace, spaced and centred. */
  otp?: boolean
}) {
  const id = useId()
  const helpId = props.error || props.hint ? `${id}-help` : undefined
  const isPassword = props.type === "password"
  // DEC-248: a password field carries an inline `Lihat` / `Sembunyikan` text toggle.
  const [shown, setShown] = useState(false)
  const input = (
    <Input
      id={id}
      name={props.name}
      type={isPassword && shown ? "text" : (props.type ?? "text")}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      autoComplete={props.autoComplete}
      inputMode={props.inputMode}
      placeholder={props.placeholder}
      required={props.required}
      maxLength={props.maxLength}
      aria-invalid={props.error ? true : undefined}
      aria-describedby={[props.suffix ? `${id}-suffix` : null, helpId].filter(Boolean).join(" ") || undefined}
      className={isPassword ? "pr-28" : props.suffix ? "pr-36" : props.otp ? "text-center font-mono text-lg tracking-[0.25em] md:text-lg" : undefined}
    />
  )
  return (
    <Field data-invalid={props.error ? true : undefined}>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      {isPassword || props.suffix ? (
        <div className="relative">
          {input}
          {isPassword ? (
            // DEC-250: a subtle pill inside a full-height hit area (44px on phones), never a bare text link.
            <button
              type="button"
              aria-pressed={shown}
              aria-controls={id}
              onClick={() => setShown((v) => !v)}
              className="group absolute inset-y-0 right-0 flex min-w-11 items-center justify-end rounded-r-lg pr-1.5 pl-2 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="rounded-md bg-gx-tile px-2.5 py-1 text-xs font-semibold text-slate-600 group-hover:bg-slate-200 group-hover:text-slate-900">{shown ? "Sembunyikan" : "Lihat"}</span>
            </button>
          ) : (
            <span id={`${id}-suffix`} className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-base text-slate-500 md:text-sm">
              {props.suffix}
            </span>
          )}
        </div>
      ) : (
        input
      )}
      {props.hint && !props.error ? <FieldDescription id={helpId}>{props.hint}</FieldDescription> : null}
      {props.error ? <FieldError id={helpId}>{props.error}</FieldError> : null}
    </Field>
  )
}
