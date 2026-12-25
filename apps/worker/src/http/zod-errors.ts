// Zod issues in plain Indonesian for `/api/v1` and MCP (spec 08 §1.3). Zod's own locales stay too technical to show.
import type { z } from "zod"
import type { FieldErrors } from "./envelope"

const num = (n: unknown) => Number(n).toLocaleString("id-ID")

/** Per-parse error map: `schema.safeParse(x, { error: zodMessage })`. A schema's own message still wins. */
export const zodMessage: z.core.$ZodErrorMap = (i) => {
  if (i.input === undefined && (i.code === "invalid_type" || i.code === "invalid_value" || i.code === "invalid_union")) return "Wajib diisi."
  if (i.code === "too_small") return i.origin === "string" && i.minimum === 1 ? "Wajib diisi." : `Minimal ${num(i.minimum)}.`
  if (i.code === "too_big") return `Maksimal ${num(i.maximum)}.`
  if (i.code === "invalid_value") return `Pilih salah satu: ${i.values.map(String).join(", ")}.`
  if (i.code === "unrecognized_keys") return "Kolom ini tidak dikenal."
  return "Format tidak sesuai."
}

/** Field → message. An unknown key is reported under its own name; `root` names a problem with the whole value. */
export function zodFieldErrors(error: z.ZodError, root: string): FieldErrors {
  const out: FieldErrors = {}
  for (const i of error.issues) {
    const paths = i.code === "unrecognized_keys" ? i.keys.map((k) => [...i.path, k]) : [i.path]
    for (const p of paths) out[p.join(".") || root] ??= i.message
  }
  return out
}
