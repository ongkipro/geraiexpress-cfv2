import { useEffect, useEffectEvent, useState } from "react"

/** A search field whose words live in the address (`q`), so Back and reload keep them. `write` runs 250 ms after the last key. */
export function useSearchWords(q: string | undefined, write: (q: string | undefined) => void): [string, (text: string) => void] {
  const current = q ?? ""
  const [text, setText] = useState(current)
  // `sent` = the words this field wrote last: their arrival must not undo a key typed meanwhile, any other change
  // (Back, a menu link, `Hapus Filter`) replaces the field.
  const [seen, setSeen] = useState({ url: current, sent: current })
  if (seen.url !== current) {
    setSeen({ url: current, sent: current })
    if (seen.sent !== current) setText(current)
  }
  const words = text.trim()
  const send = useEffectEvent(() => {
    setSeen((s) => ({ ...s, sent: words }))
    write(words || undefined)
  })
  useEffect(() => {
    if (words === current) return
    const t = setTimeout(send, 250)
    return () => clearTimeout(t)
  }, [words, current])
  return [text, setText]
}
