import { MapPinIcon } from "lucide-react"
import { Link } from "@tanstack/react-router"
import type { PosOutlet } from "../../lib/pos-config"

/**
 * `Titik Jemput` (DEC-251): the outlet's pickup point the courier comes to, read from `GET /pos-config`. The owner gets
 * a quiet `Ubah` link to Profil Gerai; a Kasir sees it read-only. Nothing renders until the config has loaded.
 */
// Phones: the 44 px target of `Ubah` hangs over both edges (11 px below, less than the 12 px gap to the scan field), so the box is as high as its address. The icon, label and `Ubah` sit on the first line of a wrapped address (top-aligned, owner 2026-12-20).
export function PickupChip({ outlet, owner, loaded, failed = false }: { outlet: PosOutlet | null | undefined; owner: boolean; loaded: boolean; failed?: boolean }) {
  // Rendered while the POS data loads too (TASK-730): a chip that appeared later pushed the whole form down.
  const where = loaded ? [outlet?.streetAddress, outlet?.areaLabel].filter(Boolean).join(" · ") || "belum diisi" : failed ? "gagal dimuat" : "memuat…"
  return (
    <span data-pickup-chip data-loading={loaded || failed ? undefined : ""} className="inline-flex max-w-full min-w-0 items-start gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs leading-4 text-slate-600 md:items-center md:rounded-full md:py-1">
      <MapPinIcon aria-hidden className="mt-px size-3.5 shrink-0 text-primary md:mt-0" />
      <span className="shrink-0 font-medium text-slate-800">Titik Jemput:</span>
      <span className="min-w-0 [overflow-wrap:anywhere] md:truncate">{where}</span>
      {owner ? (
        <Link to="/pengaturan/profil" aria-label="Ubah titik jemput" className="-mt-2.5 -mr-2 -mb-4.5 inline-flex min-h-11 min-w-11 shrink-0 items-start justify-center pt-2.5 font-medium md:my-0 md:items-center md:py-0 text-primary underline-offset-4 hover:underline md:mr-0 md:ml-1 md:min-h-0 md:min-w-0">
          Ubah
        </Link>
      ) : null}
    </span>
  )
}
