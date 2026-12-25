import { useId, useState, type ReactNode } from "react"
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
  /** Optional target digit count shown beside the label when `otp` is true (defaults to `maxLength ?? 6`). */
  otpLength?: number
  /** A link on the label row, right (`Lupa kata sandi?`). It comes after the input in Tab order. */
  aside?: ReactNode
  /** Start here. Only with a mouse or trackpad: on a phone it would open the keyboard over the page. */
  autoFocus?: boolean
}) {
  const id = useId()
  const helpId = props.error || props.hint ? `${id}-help` : undefined
  const isPassword = props.type === "password"
  const otpLen = props.otpLength ?? props.maxLength ?? 6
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
      autoFocus={props.autoFocus && matchMedia("(pointer: fine)").matches}
      maxLength={props.maxLength}
      spellCheck={props.otp ? false : undefined}
      autoCorrect={props.otp ? "off" : undefined}
      data-otp={props.otp ? "" : undefined}
      aria-invalid={props.error ? true : undefined}
      aria-describedby={[props.suffix ? `${id}-suffix` : null, helpId].filter(Boolean).join(" ") || undefined}
      className={
        isPassword
          ? "pr-28"
          : props.suffix
            ? "pr-36"
            : props.otp
              ? "h-12 pl-[calc(0.625rem+0.4em)] text-center font-mono text-xl font-semibold tracking-[0.4em] tabular-nums placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 md:h-10"
              : undefined
      }
    />
  )
  return (
    <Field data-invalid={props.error ? true : undefined} className={props.aside ? "relative" : undefined}>
      {props.otp ? (
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
          <span
            aria-hidden
            className={`text-xs tabular-nums ${props.value.length === otpLen ? "font-semibold text-safe" : "text-slate-500"}`}
          >
            {props.value.length}/{otpLen}
          </span>
        </div>
      ) : (
        <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      )}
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
              className="group absolute inset-y-0 right-0 flex min-h-11 min-w-11 items-center justify-end rounded-r-lg pr-1.5 pl-2 focus-visible:outline-2 focus-visible:outline-ring md:min-h-9"
            >
              <span className="rounded-md bg-gx-tile px-2.5 py-1 text-xs font-semibold text-slate-700 group-hover:bg-slate-200 group-hover:text-slate-950">{shown ? "Sembunyikan" : "Lihat"}</span>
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
      {props.aside ? (
        // 44px on phones, reaching up over the gap above the label so it never covers the input.
        <div className="absolute -top-5 right-0 w-auto! text-sm font-medium [&_a]:inline-flex [&_a]:h-11 [&_a]:items-end [&_a]:pb-1 [&_a]:text-primary [&_a]:underline-offset-4 [&_a]:hover:underline">{props.aside}</div>
      ) : null}
      {props.hint && !props.error ? <FieldDescription id={helpId}>{props.hint}</FieldDescription> : null}
      {props.error ? <FieldError id={helpId}>{props.error}</FieldError> : null}
    </Field>
  )
}
