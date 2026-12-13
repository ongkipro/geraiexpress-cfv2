import { lazy, Suspense, type ComponentProps } from "react"
import { Skeleton } from "../ui/skeleton"
import type { AdminBarChart } from "./bar-chart"

// Recharts is ~100 KB gzip and only the dashboard draws a chart, so it loads in its own chunk (TASK-747): the
// sign-in screen, Kasir and Kiriman no longer download it. A skeleton of the same height holds the space meanwhile.
const Chart = lazy(() => import("./bar-chart").then((m) => ({ default: m.AdminBarChart })))

export function LazyBarChart(props: ComponentProps<typeof AdminBarChart>) {
  return (
    <Suspense fallback={<Skeleton className="w-full" style={{ height: props.height ?? 240 }} aria-label="Memuat grafik" />}>
      <Chart {...props} />
    </Suspense>
  )
}
