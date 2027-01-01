/** Field errors after row `i` is removed: its own go with it, those of later rows (`items.<n>.…`) follow their row up. */
export function withoutRow(fields: Record<string, string>, i: number): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, text] of Object.entries(fields)) {
    const m = /^items\.(\d+)\.(.+)$/.exec(key)
    const row = Number(m?.[1])
    if (!m || row < i) out[key] = text
    else if (row > i) out[`items.${row - 1}.${m[2]}`] = text
  }
  return out
}
