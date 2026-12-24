/** The brand site that belongs to this app host (local, staging or production), for links to `/panduan`. */
export function brandOrigin(): string {
  if (typeof window === "undefined") return "https://geraiexpress.com"
  const { protocol, hostname, port } = window.location
  if (hostname === "app.geraiexpress.localhost") return `${protocol}//geraiexpress.localhost${port ? `:${port}` : ""}`
  if (hostname === "app-staging.geraiexpress.com") return "https://staging.geraiexpress.com"
  return "https://geraiexpress.com"
}
