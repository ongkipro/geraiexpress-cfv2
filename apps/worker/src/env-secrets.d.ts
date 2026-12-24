// Optional Worker secrets not listed in wrangler.jsonc `secrets.required` so local dev and CI without live Mengantar
// credentials still run in mock mode while staging and production bind them via `wrangler secret put`.
declare namespace Cloudflare {
  interface Env {
    MENGANTAR_PUBLIC_READ_KEY?: string
    MENGANTAR_PARTNER_WEBHOOK_SECRET?: string
    /** Set only while the partner Webhook Secret is being replaced: the old value, removed afterwards. */
    MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS?: string
  }
}

interface Env {
  MENGANTAR_PUBLIC_READ_KEY?: string
  MENGANTAR_PARTNER_WEBHOOK_SECRET?: string
  MENGANTAR_PARTNER_WEBHOOK_SECRET_PREVIOUS?: string
}
