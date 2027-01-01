import { lazy, Suspense, useRef, useState } from "react"
import { PanelRightOpenIcon } from "lucide-react"
import { Button } from "../../components/ui/button"

const LazyPeek = lazy(() => import("./peek").then((m) => ({ default: m.KirimanPeek })))

/**
 * DEC-276 side panel outside the Kiriman list (Kendala, Meja Retur): a ≥ 1024 px button that opens the same read-only
 * `KirimanPeek`. Local state, not `?lihat=` — lazy: these station lists keep no URL for the panel (Esc/✕ close it and
 * focus returns to the button); upgrade = lift to the route search like the Kiriman list if sharing is needed.
 */
export function QuickPeek({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Button
        ref={btn}
        type="button"
        variant="ghost"
        size="sm"
        className="hidden h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-primary lg:inline-flex"
        aria-label={`Lihat ringkasan INV ${slug.toUpperCase()}`}
        onClick={() => { setMounted(true); setOpen(true) }}
      >
        <PanelRightOpenIcon aria-hidden className="size-3.5" /> Ringkas
      </Button>
      {mounted ? (
        <Suspense fallback={null}>
          <LazyPeek slug={open ? slug : null} onClose={() => setOpen(false)} returnFocus={() => btn.current} />
        </Suspense>
      ) : null}
    </>
  )
}
