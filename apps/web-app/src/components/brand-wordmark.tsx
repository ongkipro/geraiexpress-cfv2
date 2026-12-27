import { WORDMARK_COLORS, WORDMARK_PATHS, WORDMARK_VIEWBOX } from "@gx/domain/brand"

export function BrandWordmark({
  tone = "light",
  className,
}: {
  tone?: "light" | "dark" | "responsive-dark-mobile"
  className?: string
}) {
  if (tone === "responsive-dark-mobile") {
    return (
      <svg viewBox={WORDMARK_VIEWBOX} aria-hidden="true" className={className}>
        <path className="fill-[#012676] max-sm:fill-white" d={WORDMARK_PATHS.gerai} />
        <path className="fill-[#0B4FE3] max-sm:fill-white" d={WORDMARK_PATHS.express} />
        <path fill={WORDMARK_COLORS.light.dot} d={WORDMARK_PATHS.dot} />
      </svg>
    )
  }
  const c = WORDMARK_COLORS[tone]
  return (
    <svg viewBox={WORDMARK_VIEWBOX} aria-hidden="true" className={className}>
      <path fill={c.gerai} d={WORDMARK_PATHS.gerai} />
      <path fill={c.express} d={WORDMARK_PATHS.express} />
      <path fill={c.dot} d={WORDMARK_PATHS.dot} />
    </svg>
  )
}
