import { prepareImage } from "../../lib/prepare-image"
import { attachmentError } from "./model"

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }

/** Reads the wanted evidence photos (positions from 1) as `bukti-1.jpg` …, ready to upload. */
export async function readEvidence(links: string[], wanted: number[], signal: AbortSignal): Promise<{ ready: File[]; missing: number[]; unusable: number }> {
  const out = { ready: [] as File[], missing: [] as number[], unusable: 0 }
  for (const n of wanted) {
    if (signal.aborted) break
    try {
      const res = await fetch(links[n - 1]!, { credentials: "same-origin", signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error("evidence not readable")
      const blob = await res.blob()
      const file = await prepareImage(new File([blob], `bukti-${n}.${EXT[blob.type] ?? "bin"}`, { type: blob.type }))
      if (attachmentError(file)) out.unusable++
      else out.ready.push(file)
    } catch {
      out.missing.push(n)
    }
  }
  return out
}
