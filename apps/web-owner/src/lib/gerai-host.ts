/**
 * A gerai's platform address as the Worker serves it (`host/lookup.ts`): `<slug>.geraimitra.com` in production,
 * `<slug>-stg.geraimitra.com` on staging. The console reads the environment from its own host.
 */
export const geraiHost = (slug: string): string => `${slug}${window.location.hostname.startsWith("owner-staging.") ? "-stg" : ""}.geraimitra.com`
