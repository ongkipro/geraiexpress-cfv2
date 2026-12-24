/** Mengantar's photo limit, also a good size for evidence kept by the gerai. */
export const IMAGE_MAX = 2_097_152
const LONGEST = [2560, 2048, 1600, 1280, 960]
const QUALITY = [0.85, 0.7, 0.55]

const isImage = (f: { name: string; type: string }) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name)

/** An image that is too large, or whose name is not JPG/PNG. A video and a valid small photo are left alone. */
export const needsPreparing = (f: { name: string; type: string; size: number }): boolean => isImage(f) && (f.size > IMAGE_MAX || !/\.(jpe?g|png)$/i.test(f.name))

export const jpgName = (name: string) => `${name.replace(/\.[^.]*$/, "") || "foto"}.jpg`

/** Sizes and qualities to try, best first; an image is never enlarged. */
export function encodeSteps(width: number, height: number): Array<{ width: number; height: number; quality: number }> {
  const longest = Math.max(width, height)
  const edges = [...new Set(LONGEST.map((e) => Math.min(e, longest)))]
  return edges.flatMap((e) => QUALITY.map((quality) => ({ width: Math.max(1, Math.round((width * e) / longest)), height: Math.max(1, Math.round((height * e) / longest)), quality })))
}

async function shrink(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
    try {
      const canvas = document.createElement("canvas")
      for (const s of encodeSteps(bitmap.width, bitmap.height)) {
        if (canvas.width !== s.width || canvas.height !== s.height) {
          canvas.width = s.width
          canvas.height = s.height
          const ctx = canvas.getContext("2d")
          if (!ctx) return file
          // JPEG has no transparency: a transparent PNG gets a white ground instead of black.
          ctx.fillStyle = "#fff"
          ctx.fillRect(0, 0, s.width, s.height)
          ctx.drawImage(bitmap, 0, 0, s.width, s.height)
        }
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", s.quality))
        if (blob && blob.size > 0 && blob.size <= IMAGE_MAX) return new File([blob], jpgName(file.name), { type: "image/jpeg" })
      }
      return file
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}

// One at a time: decoding several phone photos together can exhaust a phone's memory.
let last: Promise<unknown> = Promise.resolve()

/**
 * A photo ready to upload: under 2 MB and JPG. Never throws; a file the browser cannot decode comes back unchanged, so
 * the usual check names the problem. Re-encoding also drops the photo's location data.
 */
export function prepareImage(file: File): Promise<File> {
  if (!needsPreparing(file)) return Promise.resolve(file)
  const run = last.then(() => shrink(file))
  last = run
  return run
}
