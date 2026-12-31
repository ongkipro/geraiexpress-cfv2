// POST /internal/ops/seed-demo (owner host, Bearer OPS_TOKEN).
// Idempotently provisions or refreshes the locked read-only demo account (`demo@geraiexpress.com` / `geraiexpress123`)
// with a complete 45-day shipment history, contacts, analytics, Book 1/Book 2 finance, returns, claims, and mini-site.
import { TENANT_SCHEMA_VERSION } from "@gx/db/tenant"
import { passwordTriesBack } from "../auth/flows"
import { hashPassword } from "../auth/password"
import { timingSafeEqualStr } from "../crypto"
import { DEMO_DEFAULT_PASSWORD, DEMO_EMAIL, DEMO_TENANT_ID, DEMO_TENANT_NAME, DEMO_TENANT_SLUG } from "../demo/constants"
import { vaultFor } from "../do/gerai-vault/stub"
import { emailHash } from "../email/outbox"
import { platformHostOf } from "../host/lookup"
import { fail, ok } from "../http/envelope"
import { providerEnv } from "../lib/sandbox"

export async function handleSeedDemo(request: Request, env: Env): Promise<Response> {
  const auth = request.headers.get("authorization") ?? ""
  const token = auth.replace(/^Bearer\s+/i, "")
  if (!token || !env.OPS_TOKEN || !(await timingSafeEqualStr(token, env.OPS_TOKEN))) {
    return fail(401, "UNAUTHORIZED", "Akses ditolak.")
  }

  const b = (await request.json().catch(() => ({}))) as { password?: unknown }
  const password = typeof b.password === "string" && b.password.length >= 8 ? b.password : DEMO_DEFAULT_PASSWORD
  const now = Date.now()
  const passwordHash = await hashPassword(password, env.AUTH_SESSION_PEPPER)

  const existingUser = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(DEMO_EMAIL).first<{ id: string }>()
  const userId = existingUser?.id ?? "demo-user-001"

  const existingTenant = await env.DB.prepare("SELECT id FROM tenants WHERE slug = ?").bind(DEMO_TENANT_SLUG).first<{ id: string }>()
  if (existingTenant && existingTenant.id !== DEMO_TENANT_ID) {
    return fail(409, "DEMO_SLUG_CONFLICT", "Slug 'demo' dimiliki gerai lain; seeder ditolak.")
  }
  const tenantId = DEMO_TENANT_ID
  const demoEh = await emailHash(env.AUTH_SESSION_PEPPER, DEMO_EMAIL)
  const hostname = platformHostOf(env, DEMO_TENANT_SLUG)
  const environment = providerEnv(env)

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO users (id, email, name, phone, password_hash, status, email_verified_at, password_changed_at, created_at, updated_at)
       VALUES (?1, ?2, 'Rama Pratama', '08xx-xxxx-9900', ?3, 'active', ?4, ?4, ?4, ?4)
       ON CONFLICT(email) DO UPDATE SET name = 'Rama Pratama', phone = '08xx-xxxx-9900', password_hash = ?3, status = 'active', updated_at = ?4`,
    ).bind(userId, DEMO_EMAIL, passwordHash, now),
    env.DB.prepare(
      `INSERT INTO tenants (id, slug, name, contact_whatsapp, status, masking_enabled, masking_daily_quota, tier_code, custom_domain_enabled, owner_user_id, created_at, approved_at, updated_at)
       VALUES (?1, ?2, ?3, '08xx-xxxx-9900', 'active', 1, 50, 'gold', 1, ?4, ?5, ?5, ?5)
       ON CONFLICT(slug) DO UPDATE SET name = ?3, contact_whatsapp = '08xx-xxxx-9900', status = 'active', masking_enabled = 1, masking_daily_quota = 50, tier_code = 'gold', custom_domain_enabled = 1, owner_user_id = ?4, updated_at = ?5`,
    ).bind(tenantId, DEMO_TENANT_SLUG, DEMO_TENANT_NAME, userId, now),
    env.DB.prepare(
      `INSERT INTO tenant_members (tenant_id, user_id, role, status, created_at)
       VALUES (?1, ?2, 'gerai_admin', 'active', ?3)
       ON CONFLICT(tenant_id, user_id) DO UPDATE SET role = 'gerai_admin', status = 'active', revoked_at = NULL`,
    ).bind(tenantId, userId, now),
    env.DB.prepare(
      `INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, created_at, activated_at)
       VALUES (?1, ?2, 'platform_subdomain', 'primary', 'active', ?3, ?3)
       ON CONFLICT(hostname) DO UPDATE SET tenant_id = ?2, state = 'active', activated_at = ?3`,
    ).bind(hostname, tenantId, now),
    env.DB.prepare(
      `INSERT INTO tenant_onboarding (tenant_id, environment, onboarding_state, seller_id, external_user_id, last_error_code, updated_at)
       VALUES (?1, ?2, 'connected', 'demo-seller-001', ?1, NULL, ?3)
       ON CONFLICT(tenant_id) DO UPDATE SET environment = ?2, onboarding_state = 'connected', seller_id = 'demo-seller-001', last_error_code = NULL, updated_at = ?3`,
    ).bind(tenantId, environment, now),
    // Clear only the demo account's own login throttle keys (never wipe other users' throttles) and guarantee zero API keys.
    ...passwordTriesBack(env.DB, demoEh),
    env.DB.prepare("DELETE FROM tenant_api_keys WHERE tenant_id = ?").bind(tenantId),
  ])

  const vault = vaultFor(env, tenantId)
  const migrated = await vault.migrate(tenantId)
  if (!migrated.ok) return fail(500, "SEED_FAILED", "Gagal menyiapkan skema penyimpanan demo.")
  await env.DB.prepare(
    `INSERT INTO tenant_schema_versions (tenant_id, schema_version, state, last_error, updated_at) VALUES (?1, ?2, 'ok', NULL, ?3)
     ON CONFLICT(tenant_id) DO UPDATE SET schema_version = excluded.schema_version, state = 'ok', last_error = NULL, updated_at = excluded.updated_at`,
  )
    .bind(tenantId, TENANT_SCHEMA_VERSION, now)
    .run()
  const seeded = await fillDemo(env, userId, now)
  if (!seeded) return fail(500, "SEED_FAILED", "Gagal mengisi data demo.")

  return ok(
    {
      email: DEMO_EMAIL,
      tenantId,
      slug: DEMO_TENANT_SLUG,
      miniSiteHost: hostname,
      shipments: seeded.shipments.length,
      senders: seeded.senders,
      recipients: seeded.recipients,
    },
    201,
  )
}

/**
 * The demo workspace as of `now`: its vault, its rows in the public tracking index and its discounts. Null when the vault
 * refuses (its schema is behind); nothing in D1 changes then.
 */
async function fillDemo(env: Env, userId: string, now: number) {
  const seeded = await vaultFor(env, DEMO_TENANT_ID).seedDemo(DEMO_TENANT_ID, userId, now, providerEnv(env))
  if (!seeded.ok) return null
  await env.DB.batch([
    env.DB.prepare("DELETE FROM shipment_index WHERE tenant_id = ?").bind(DEMO_TENANT_ID),
    env.DB.prepare(
      `INSERT INTO shipment_index (tenant_id, slug, awb_number, courier_code, status, created_at, updated_at, version)
       SELECT ?1, value ->> 'slug', value ->> 'awbNumber', value ->> 'courierCode', value ->> 'status', value ->> 'createdAt', value ->> 'updatedAt', 1 FROM json_each(?2)`,
    ).bind(DEMO_TENANT_ID, JSON.stringify(seeded.value.shipments)),
    // The same discounts as the seeded shipments (`COURIERS` in seed-vault.ts).
    env.DB.prepare(
      `INSERT INTO tenant_discount_rules (tenant_id, service_code, courier_code, service_class, assigned_bps, effective_from, requested_at, applied_at, verified_at, verification_state, observed_bps, observed_at, updated_at)
       SELECT ?1, service_code, courier_code, service_class, bps, ?2, ?2, ?2, ?2, 'sesuai', bps, ?2, ?2
       FROM (SELECT *, CASE WHEN service_class = 'cargo' THEN 500 WHEN service_code = 'pos' THEN 1000 ELSE 2000 END AS bps FROM courier_service_catalog WHERE is_active = 1)
       WHERE true
       ON CONFLICT(tenant_id, service_code) DO UPDATE SET assigned_bps = excluded.assigned_bps, verification_state = 'sesuai', observed_bps = excluded.observed_bps, observed_at = ?2, updated_at = ?2`,
    ).bind(DEMO_TENANT_ID, now),
  ])
  return seeded.value
}

/** 07.00, 12.00 and 17.00 WIB, so `Hari Ini` in the demo is never empty during counter hours. */
const REFRESH_UTC_HOURS = [0, 5, 10]

/** Hourly cron: fills an existing demo account again. Its sign-in, password and gerai are left alone. */
export async function refreshDemoIfDue(env: Env, now: number): Promise<boolean> {
  if (!REFRESH_UTC_HOURS.includes(new Date(now).getUTCHours())) return false
  const demo = await env.DB.prepare("SELECT owner_user_id AS userId FROM tenants WHERE id = ? AND slug = ?").bind(DEMO_TENANT_ID, DEMO_TENANT_SLUG).first<{ userId: string }>()
  if (!demo) return false
  const filled = await fillDemo(env, demo.userId, now)
  if (!filled) console.error("DEMO_REFRESH_FAILED")
  return filled !== null
}
