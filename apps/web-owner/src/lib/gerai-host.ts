/**
 * A gerai's platform address as the Worker serves it (`host/lookup.ts`): `<slug>.geraimitra.com` in production,
 * `<slug>-stg.geraimitra.com` on staging. The console reads the environment from its own host (`*.localhost` in local dev).
 */
export const geraiHost = (slug: string): string => {
  const h = window.location.hostname
  return `${slug}${h.startsWith("owner-staging.") ? "-stg" : ""}.${h.endsWith(".localhost") ? "geraimitra.localhost" : "geraimitra.com"}`
}
