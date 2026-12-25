// Custom-domain lifecycle (TASK-505, spec 11 §5–7, DEC-228). D1 `tenant_hostnames` is the single source; Cloudflare
// for SaaS is driven from here only. Order: owner request → row `pending` → Queue `gx-hostnames` creates the custom
// hostname (≤ 15 issuances/min) BEFORE the owner saves the CNAME → poll every 10 min (+ `Periksa Lagi`) → when
// Cloudflare says active+ssl active, the HMAC probe proves the host reaches this deployment → `active`, routing_version
// bump, canonical host switches. Daily: reaper (7 days pending/failed/moved, gone at Cloudflare) and quota snapshot
// (alert ≥ 80 %). The owner hears about a domain that stops pointing here and about every reaper release.
import { emit } from "@gx/telemetry"
import { hostCache, platformHostOf } from "../host/lookup"
import { normalizeHost, probeSignature } from "../host/classify"
import { AppError } from "../http/envelope"
import { hit } from "../auth/throttle"
import { vaultFor } from "../do/gerai-vault/stub"
import { sendAlert } from "../telemetry/alerts"
import { retryFailed } from "../telemetry/queue"
import { hmacSha256Hex } from "../crypto"
import { CfError, saasClient, type CfHostname, type SaasClient } from "./cloudflare"
import { dnsClient, hasTxt, mayPointHere, type DnsClient } from "./dns"

export const CNAME_TARGET = (env: Pick<Env, "TENANT_ZONE">) => `cname.${env.TENANT_ZONE}`
const DAY_MS = 86_400_000
export const REAP_AFTER_MS = 7 * DAY_MS
/** Time of day (UTC) of the daily cron that runs `reapHosts`: `0 19 * * *`, 02.00 WIB. */
const REAPER_RUN_MS = 19 * 3600_000
export const POLL_EVERY_MS = 10 * 60_000
export const ISSUE_PER_MINUTE = 15
export const QUOTA_ALERT_BPS = 8000
const PROBE_ALERT_AFTER = 3

export type HostMessage = { kind: "create"; hostname: string } | { kind: "refresh"; hostname: string }
export type ProbeFetch = (url: string) => Promise<Response>
type Env2 = Env

export type DomainRow = {
  hostname: string
  tenant_id: string
  role: "primary" | "redirect"
  state: "pending" | "active" | "failed" | "moved" | "suspended" | "purged"
  cf_custom_hostname_id: string | null
  cf_status: string | null
  cf_ssl_status: string | null
  verification_errors_json: string | null
  dns_branch: "subdomain" | "root_primary" | "www_primary" | null
  ssl_method: "http" | "txt" | null
  dns_records_json: string | null
  created_at: number
  state_changed_at: number | null
  activated_at: number | null
  last_checked_at: number | null
  probe_ok_at: number | null
  probe_failures: number
}
/**
 * TXT record that shows the domain is this gerai's, kept in `dns_records_json.owner_proof`. Reaching this deployment
 * proves nothing about who asked: every gerai has the same CNAME target. Asked only when the name was last held by
 * another gerai (`held`) or may already lead here at the request (`dns`), where a stranger could take it over.
 */
type OwnerProof = { name: string; value: string; reason: "held" | "dns"; verified_at: number | null }
const proofOf = (row: { dns_records_json: string | null }) => (row.dns_records_json ? ((JSON.parse(row.dns_records_json) as { owner_proof?: OwnerProof | null }).owner_proof ?? null) : null)
const unproven = (row: { dns_records_json: string | null }) => {
  const p = proofOf(row)
  return p !== null && p.verified_at === null
}

const COLS = "hostname, tenant_id, role, state, cf_custom_hostname_id, cf_status, cf_ssl_status, verification_errors_json, dns_branch, ssl_method, dns_records_json, created_at, state_changed_at, activated_at, last_checked_at, probe_ok_at, probe_failures"

// Registrable second-level suffixes common for Indonesian shops (a root under these has three labels).
const SECOND_LEVEL = new Set(["co.id", "my.id", "web.id", "biz.id", "or.id", "ac.id", "sch.id", "net.id", "ponpes.id", "desa.id", "co.uk", "com.sg", "com.my", "com.au"])
const isRoot = (h: string) => {
  const labels = h.split(".")
  return labels.length === 2 || (labels.length === 3 && SECOND_LEVEL.has(labels.slice(1).join(".")))
}

/** Normalises and validates an owner-entered domain; returns the hostnames to create and the DNS branch. */
export function planDomain(env: { TENANT_ZONE: string; PLATFORM_APEX: string }, raw: unknown, rootChoice: unknown): { hosts: Array<{ hostname: string; role: "primary" | "redirect" }>; branch: DomainRow["dns_branch"] } {
  const input = typeof raw === "string" ? raw.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "") : ""
  const h = normalizeHost(input)
  const fail = (m: string) => {
    throw new AppError(422, "INVALID_DOMAIN", m, { hostname: m })
  }
  if (!h || !h.includes(".")) return fail("Tulis domain lengkap, misalnya kirim.tokoanda.id.")
  if (h.startsWith("xn--") || h.includes(".xn--")) return fail("Domain dengan huruf non-Latin belum didukung.")
  // The previous tenant zone stays reserved too (DEC-234: `gerai.cc` → `geraimitra.com`).
  for (const zone of [env.TENANT_ZONE, env.PLATFORM_APEX, "geraimitra.com", "gerai.cc", "geraiexpress.com"]) if (h === zone || h.endsWith(`.${zone}`)) return fail("Domain ini milik GeraiExpress. Pakai domain toko Anda sendiri.")
  const www = h.startsWith("www.") ? h.slice(4) : null
  if (www && isRoot(www)) {
    // `www.tokoanda.id` entered: www is the site; the root forwards at the registrar.
    return { hosts: [{ hostname: h, role: "primary" }], branch: "www_primary" }
  }
  if (isRoot(h)) {
    if (rootChoice === "www_primary") return { hosts: [{ hostname: `www.${h}`, role: "primary" }], branch: "www_primary" }
    return { hosts: [{ hostname: h, role: "primary" }, { hostname: `www.${h}`, role: "redirect" }], branch: "root_primary" }
  }
  return { hosts: [{ hostname: h, role: "primary" }], branch: "subdomain" }
}

export async function domainRows(env: Env, tenantId: string): Promise<DomainRow[]> {
  return (await env.DB.prepare(`SELECT ${COLS} FROM tenant_hostnames WHERE tenant_id = ? AND kind = 'custom' AND state != 'purged' ORDER BY role, hostname`).bind(tenantId).all<DomainRow>()).results
}

/** Step 1: the owner's request. One custom domain per Pro gerai (root + www count as one). */
export async function requestDomain(env: Env2, tenantId: string, raw: unknown, rootChoice: unknown, now: number, dns: DnsClient = dnsClient(env)): Promise<DomainRow[]> {
  if (env.GX_ENV === "staging") {
    throw new AppError(403, "CUSTOM_DOMAIN_DISABLED_IN_STAGING", "Domain sendiri tidak diaktifkan di lingkungan staging. Gunakan alamat bawaan *-stg.geraimitra.com.")
  }
  const t = await env.DB.prepare("SELECT custom_domain_enabled, status FROM tenants WHERE id = ?").bind(tenantId).first<{ custom_domain_enabled: number; status: string }>()
  if (!t || t.status !== "active") throw new AppError(409, "TENANT_NOT_ACTIVE", "Gerai belum aktif.")
  if (t.custom_domain_enabled !== 1) throw new AppError(403, "PRO_REQUIRED", "Domain sendiri tersedia untuk gerai Pro. Hubungi tim GeraiExpress untuk mengaktifkan.")
  if ((await domainRows(env, tenantId)).length) throw new AppError(409, "DOMAIN_LIMIT", "Gerai ini sudah punya domain sendiri. Hapus dulu domain lama untuk menggantinya.")
  const plan = planDomain(env, raw, rootChoice)
  const snap = await env.DB.prepare("SELECT used, hard_cap FROM custom_hostname_quota WHERE id = 1").first<{ used: number; hard_cap: number | null }>()
  if (snap?.hard_cap && snap.used + plan.hosts.length > snap.hard_cap) throw new AppError(503, "QUOTA_FULL", "Pendaftaran domain sedang ditutup sementara. Coba lagi nanti.")
  let reason: OwnerProof["reason"] | null = null
  for (const x of plan.hosts) {
    const owner = await env.DB.prepare("SELECT tenant_id, state, dns_records_json FROM tenant_hostnames WHERE hostname = ?").bind(x.hostname).first<{ tenant_id: string; state: string; dns_records_json: string | null }>()
    if (owner && owner.state !== "purged") throw new AppError(409, "DOMAIN_TAKEN", owner.tenant_id === tenantId ? "Domain ini sudah terdaftar di gerai Anda." : "Domain ini sudah dipakai gerai lain.", { hostname: "Domain ini sudah dipakai." })
    // A proof still owed is not lost by removing the domain and adding it again.
    if (owner) reason ??= owner.tenant_id !== tenantId ? "held" : unproven(owner) ? proofOf(owner)!.reason : null
  }
  if (!reason && (await Promise.all(plan.hosts.map((x) => mayPointHere(dns, x.hostname)))).includes(true)) reason = "dns"
  // One record for root + www: whoever can write it at the primary name controls both.
  const primary = plan.hosts[0]!.hostname
  const proof: OwnerProof | null = reason && { name: `_geraiexpress.${primary}`, value: `geraiexpress-verify=${await hmacSha256Hex(env.PROBE_SECRET, `owner-proof:${tenantId}:${primary}`)}`, reason, verified_at: null }
  // A purged row of the same name is reused (PK); everything else inserts. Every row written carries this request's
  // id: if a concurrent request took any of the names, or gave this gerai another domain (0 rows written), only OUR
  // rows are undone (root + www never split, and a concurrent winner's rows are never touched).
  const requestId = crypto.randomUUID()
  const res = await env.DB.batch(
    plan.hosts.map((x) =>
      env.DB.prepare(
        `INSERT INTO tenant_hostnames (hostname, tenant_id, kind, role, state, dns_branch, ssl_method, created_at, state_changed_at, probe_failures, request_id, dns_records_json)
         SELECT ?1, ?2, 'custom', ?3, 'pending', ?4, 'http', ?5, ?5, 0, ?6, ?7
         WHERE NOT EXISTS (SELECT 1 FROM tenant_hostnames WHERE tenant_id = ?2 AND kind = 'custom' AND state != 'purged' AND request_id IS NOT ?6)
         ON CONFLICT(hostname) DO UPDATE SET tenant_id = excluded.tenant_id, kind = 'custom', role = excluded.role, state = 'pending', dns_branch = excluded.dns_branch, request_id = excluded.request_id,
           ssl_method = 'http', cf_custom_hostname_id = NULL, cf_status = NULL, cf_ssl_status = NULL, verification_errors_json = NULL, dns_records_json = excluded.dns_records_json,
           created_at = excluded.created_at, state_changed_at = excluded.created_at, activated_at = NULL, last_checked_at = NULL, probe_ok_at = NULL, probe_failures = 0, deleted_at = NULL
         WHERE tenant_hostnames.state = 'purged' AND (tenant_hostnames.tenant_id = excluded.tenant_id OR excluded.dns_records_json IS NOT NULL)`, // held by another gerai since the check above: no proof, no name
      ).bind(x.hostname, tenantId, x.role, plan.branch, now, requestId, proof && JSON.stringify({ ownership: null, ssl: [], owner_proof: proof })),
    ),
  )
  if (res.some((r) => (r.meta.changes ?? 0) !== 1)) {
    // Undo only rows this request wrote.
    await env.DB.batch(plan.hosts.map((x) => env.DB.prepare("UPDATE tenant_hostnames SET state = 'purged', deleted_at = ?1 WHERE hostname = ?2 AND request_id = ?3 AND state = 'pending' AND cf_custom_hostname_id IS NULL").bind(now, x.hostname, requestId)))
    throw new AppError(409, "DOMAIN_TAKEN", "Domain ini baru saja didaftarkan. Muat ulang halaman.", { hostname: "Domain ini sudah dipakai." })
  }
  await env.HOSTNAME_QUEUE.sendBatch(plan.hosts.map((x) => ({ body: { kind: "create", hostname: x.hostname } satisfies HostMessage })))
  emit("hostname.lifecycle", { state: "requested" }, { hosts: plan.hosts.length }, { env: env.GX_ENV })
  return domainRows(env, tenantId)
}

function recordsOf(cf: CfHostname, proof: OwnerProof | null): string {
  return JSON.stringify({ ownership: cf.ownership_verification ?? null, ssl: (cf.ssl.validation_records ?? []).map((r) => ({ txt_name: r.txt_name ?? null, txt_value: r.txt_value ?? null, http_url: r.http_url ?? null })), ...(proof ? { owner_proof: proof } : {}) })
}
function errorsOf(cf: CfHostname): string | null {
  const e = [...(cf.verification_errors ?? []), ...(cf.ssl.validation_errors ?? []).map((x) => x.message)].filter(Boolean)
  return e.length ? JSON.stringify(e.slice(0, 5)) : null
}

/**
 * Only the registration that was read: while Cloudflare is asked, the name can be purged and registered again, by any
 * gerai. Bound by `...of(row)` after `from - 1` other values.
 */
const sameRow = (from: number) => `hostname = ?${from} AND tenant_id = ?${from + 1} AND created_at = ?${from + 2} AND cf_custom_hostname_id IS ?${from + 3}`
const of = (row: DomainRow) => [row.hostname, row.tenant_id, row.created_at, row.cf_custom_hostname_id] as const

/** Queue step 2: create at Cloudflare (idempotent: a row that already has an id only refreshes). */
export async function createAtCloudflare(env: Env2, hostname: string, now: number, saas: SaasClient = saasClient(env)): Promise<"created" | "skipped" | "throttled"> {
  if (env.GX_ENV === "staging") return "skipped"
  const row = await env.DB.prepare(`SELECT ${COLS} FROM tenant_hostnames WHERE hostname = ? AND kind = 'custom'`).bind(hostname).first<DomainRow>()
  if (!row || row.state !== "pending" || row.cf_custom_hostname_id) return "skipped"
  const slot = await hit(env.DB, "cf-saas-issue", ISSUE_PER_MINUTE, 60_000, now)
  if (!slot.allowed) return "throttled"
  let cf: CfHostname
  try {
    cf = await saas.create(hostname, row.ssl_method ?? "http").catch(async (e: unknown) => {
      // 1406 = duplicate. When it is in our own zone, an earlier create worked and only its reply was lost: D1 gives a
      // name to one gerai at a time, so that hostname is this row's. A failed lookup is retried by the queue.
      const own = e instanceof CfError && e.codes.includes(1406) ? await saas.find(hostname) : null
      if (own && own.status !== "deleted" && own.status !== "pending_deletion") return own
      throw e
    })
  } catch (e) {
    // Refused (also a duplicate held by another account): record it and let the owner see the remedy instead of
    // retrying forever. Never over a row that a concurrent delivery of the same message already completed.
    if (e instanceof CfError && e.status >= 400 && e.status < 500 && e.status !== 429) {
      await env.DB.prepare(`UPDATE tenant_hostnames SET state = 'failed', state_changed_at = ?1, verification_errors_json = ?2, last_checked_at = ?1 WHERE ${sameRow(3)} AND state = 'pending'`).bind(now, JSON.stringify([e.message.slice(0, 200)]), ...of(row)).run()
      emit("hostname.lifecycle", { state: "create_failed" }, { status: e.status }, { env: env.GX_ENV, severity: "warn" })
      return "skipped"
    }
    throw e
  }
  // Conditional: a concurrent delivery may have stored an id first, or the owner removed the domain. An id that no row
  // holds is deleted at once (each one is billed until deleted); the same id found by both deliveries is kept.
  const res = await env.DB.prepare(`UPDATE tenant_hostnames SET cf_custom_hostname_id = ?1, cf_status = ?2, cf_ssl_status = ?3, dns_records_json = ?4, verification_errors_json = ?5, last_checked_at = ?6 WHERE ${sameRow(7)} AND state = 'pending'`)
    .bind(cf.id, cf.status, cf.ssl.status, recordsOf(cf, proofOf(row)), errorsOf(cf), now, ...of(row))
    .run()
  if (!res.meta.changes) {
    if ((await reread(env, hostname))?.cf_custom_hostname_id !== cf.id) await saas.remove(cf.id)
    return "skipped"
  }
  emit("hostname.lifecycle", { state: "created" }, {}, { env: env.GX_ENV })
  return "created"
}

/** Probe step 5: `https://<host>/.well-known/geraiexpress-probe/<nonce>` must answer our own HMAC. */
export async function probeHost(env: Pick<Env, "PROBE_SECRET">, hostname: string, probeFetch: ProbeFetch): Promise<boolean> {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("")
  try {
    const res = await probeFetch(`https://${hostname}/.well-known/geraiexpress-probe/${nonce}`)
    if (res.status !== 200) return false
    const body = (await res.text()).trim()
    return body === (await probeSignature(env.PROBE_SECRET, hostname, nonce))
  } catch {
    return false
  }
}

/** Poll one host (cron + `Periksa Lagi`); `restart` sends the same-method PATCH first (spec 11 §5 step 4). */
export async function refreshHost(env: Env2, hostname: string, now: number, opts: { restart?: boolean; method?: "http" | "txt"; probeFetch: ProbeFetch; saas?: SaasClient; dns?: DnsClient; /** Only while this gerai holds the name. */ tenantId?: string }): Promise<DomainRow | null> {
  const saas = opts.saas ?? saasClient(env)
  const row = await env.DB.prepare(`SELECT ${COLS} FROM tenant_hostnames WHERE hostname = ? AND kind = 'custom'`).bind(hostname).first<DomainRow>()
  if (!row || row.state === "purged" || (opts.tenantId && row.tenant_id !== opts.tenantId)) return null
  if (!row.cf_custom_hostname_id) {
    if (row.state === "pending") await env.HOSTNAME_QUEUE.send({ kind: "create", hostname } satisfies HostMessage)
    return row
  }
  let cf: CfHostname | null
  if (opts.restart || opts.method) {
    const method = opts.method ?? row.ssl_method ?? "http"
    cf = await saas.patch(row.cf_custom_hostname_id, method).catch((e: unknown) => {
      if (e instanceof CfError && e.status === 404) return null
      throw e
    })
    if (cf && opts.method) await env.DB.prepare(`UPDATE tenant_hostnames SET ssl_method = ?1 WHERE ${sameRow(2)}`).bind(method, ...of(row)).run()
  } else cf = await saas.get(row.cf_custom_hostname_id)
  if (!cf) {
    // Gone at Cloudflare (deleted after 7 days moved, or by hand): the row stops routing and the next reaper run
    // purges it. A row already `moved` keeps its clock and its routing version, however often it is polled.
    if (row.state === "moved") await env.DB.prepare(`UPDATE tenant_hostnames SET cf_status = 'deleted', last_checked_at = ?1 WHERE ${sameRow(2)} AND state = 'moved'`).bind(now, ...of(row)).run()
    else await setState(env, row, "moved", now, { cf_status: "deleted" })
    return tellMoved(env, hostname, now)
  }
  const proof = proofOf(row)
  if (proof?.verified_at === null && (await hasTxt(opts.dns ?? dnsClient(env), proof.name, proof.value))) proof.verified_at = now
  // A proof that a check running beside this one found stays found, also when this one still read "no record".
  const found = "json_extract(dns_records_json, '$.owner_proof.verified_at')"
  const stored = await env.DB.prepare(`UPDATE tenant_hostnames SET cf_status = ?1, cf_ssl_status = ?2, dns_records_json = CASE WHEN ${found} IS NULL THEN ?3 ELSE json_set(?3, '$.owner_proof.verified_at', ${found}) END, verification_errors_json = ?4, last_checked_at = ?5 WHERE ${sameRow(6)} AND state != 'purged'`)
    .bind(cf.status, cf.ssl.status, recordsOf(cf, proof), errorsOf(cf), now, ...of(row))
    .run()
  // Purged, perhaps registered again since: nothing of this answer belongs to that row.
  if (!stored.meta.changes) return null
  if (cf.status === "moved" && row.state === "active") {
    await setState(env, row, "moved", now)
    return tellMoved(env, hostname, now)
  }
  const cfReady = (cf.status === "active" || cf.status === "active_redeploying") && cf.ssl.status === "active"
  // The probe is answered only for pending/active hosts: a recovered `moved`/`failed` host goes back to pending first.
  if (cfReady && (row.state === "failed" || row.state === "moved")) {
    if (!(await setState(env, row, "pending", now))) return tellMoved(env, hostname, now)
    row.state = "pending"
  }
  // Without the proof the host stays pending: it answers with a neutral 404 and the owner sees which record is missing.
  if (cfReady && (row.state === "active" || (row.state === "pending" && proof?.verified_at !== null))) {
    const ok = await probeHost(env, hostname, opts.probeFetch)
    if (ok) {
      // The forms of a new domain stay closed until an operator adds it to the Turnstile widget (runbook 2.1), so the
      // first activation of a primary host says so; a recovery or the www redirect needs nothing.
      if (row.state !== "active") {
        if (!(await setState(env, row, "active", now, { activated_at: now }))) return tellMoved(env, hostname, now)
        if (row.role === "primary" && row.activated_at === null)
          await sendAlert(env, { key: `hostname_active.${hostKey(hostname)}`, severity: "warn", text: `Domain ${hostname} aktif. Tambahkan ke widget Turnstile (runbook 2.1).` }, now)
      }
      await env.DB.prepare(`UPDATE tenant_hostnames SET probe_ok_at = ?1, probe_failures = 0 WHERE ${sameRow(2)}`).bind(now, ...of(row)).run()
    } else {
      const fails = row.probe_failures + 1
      await env.DB.prepare(`UPDATE tenant_hostnames SET probe_failures = ?1 WHERE ${sameRow(2)}`).bind(fails, ...of(row)).run()
      emit("hostname.lifecycle", { state: "probe_failed" }, { failures: fails }, { env: env.GX_ENV, severity: "warn" })
      // The probe of a suspended gerai is refused by design: nothing for the operator to look at.
      if (row.state === "active" && fails >= PROBE_ALERT_AFTER && !(await env.DB.prepare("SELECT 1 FROM tenants WHERE id = ? AND status = 'suspended'").bind(row.tenant_id).first())) {
        await sendAlert(env, { key: `hostname_probe.${hostKey(hostname)}`, severity: "warn", text: `Domain gerai ${hostname} gagal pemeriksaan ${fails} kali berturut-turut. Periksa DNS atau status Cloudflare.` }, now)
      }
    }
  }
  return tellMoved(env, hostname, now)
}

const reread = (env: Env, hostname: string) => env.DB.prepare(`SELECT ${COLS} FROM tenant_hostnames WHERE hostname = ?`).bind(hostname).first<DomainRow>()

/** Alert key part of a host: `sendAlert` takes 1–80 chars of [a-z0-9_.-]. */
const hostKey = (hostname: string) => hostname.slice(0, 60).replace(/[^a-z0-9.-]/g, "-")
const dateWib = (ms: number) => new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(ms)

/** The reaper run that releases this host if nothing changes; null when none will (active or suspended). */
export function releaseAt(row: Pick<DomainRow, "state" | "cf_status" | "state_changed_at" | "created_at">, now: number = Date.now()): number | null {
  if (row.state !== "pending" && row.state !== "failed" && row.state !== "moved") return null
  const gone = row.state === "moved" && row.cf_status === "deleted"
  const due = Math.max(now, gone ? now : (row.state_changed_at ?? row.created_at) + REAP_AFTER_MS)
  return Math.ceil((due - REAPER_RUN_MS) / DAY_MS) * DAY_MS + REAPER_RUN_MS
}

/** A host gone at Cloudflare cannot be restored by its DNS record any more, so it gets no such deadline. */
function movedText(row: Pick<DomainRow, "hostname" | "state" | "cf_status" | "state_changed_at" | "created_at">, now: number): { title: string; body: string } {
  const date = dateWib(releaseAt(row, now)!)
  return {
    title: `Domain ${row.hostname} tidak lagi mengarah ke GeraiExpress`,
    body: row.cf_status === "deleted" ? `Domain dilepas otomatis pada ${date}. Daftarkan lagi bila masih dipakai.` : `Pasang kembali record DNS sebelum ${date}, atau domain dilepas otomatis.`,
  }
}

/** One owner notification per `key`; the vault ignores a key it already has, so callers may repeat it. */
async function tellOwner(env: Env, tenantId: string, n: { key: string; title: string; body: string | null }, now: number): Promise<void> {
  const r = await vaultFor(env, tenantId).addNotification(tenantId, { kind: "system", audience: "owner", title: n.title, body: n.body, link: "/pengaturan/mini-site", dedupeKey: n.key }, now)
  if (!r.ok) emit("hostname.lifecycle", { state: "notify_refused" }, { reason: r.refused }, { env: env.GX_ENV, severity: "warn" })
}

/**
 * Rereads the row. While a domain that once worked is `moved`, the owner has one notification per move with the last
 * day to restore the DNS. It runs on every poll, so a failed send is repeated; the fixed key keeps it single.
 */
async function tellMoved(env: Env, hostname: string, now: number): Promise<DomainRow | null> {
  const row = await reread(env, hostname)
  if (row?.state !== "moved" || row.activated_at === null) return row
  try {
    await tellOwner(env, row.tenant_id, { key: `domain-moved:${row.state_changed_at}:${hostname}`, ...movedText(row, now) }, now)
  } catch (e) {
    emit("hostname.lifecycle", { state: "notify_error" }, { error: e }, { env: env.GX_ENV, severity: "warn" })
  }
  return row
}

/** `tenants.updated_at` stays as it is: the reaper counts the 30 days of a suspended gerai from it. */
const bumpRouting = (env: Env, tenantId: string) => env.DB.prepare("UPDATE tenants SET routing_version = routing_version + 1 WHERE id = ? AND changes() = 1").bind(tenantId)

/**
 * Moves the row on from the state it was read in; false when a concurrent poll, removal or purge changed it first, or
 * when the name was registered again since.
 */
async function setState(env: Env, row: DomainRow, state: DomainRow["state"], now: number, extra: { activated_at?: number; cf_status?: string } = {}): Promise<boolean> {
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE tenant_hostnames SET state = ?1, state_changed_at = ?2, last_checked_at = ?2, activated_at = COALESCE(?3, activated_at), cf_status = COALESCE(?4, cf_status) WHERE ${sameRow(6)} AND state = ?5`).bind(state, now, extra.activated_at ?? null, extra.cf_status ?? null, row.state, ...of(row)),
    bumpRouting(env, row.tenant_id),
  ])
  if ((res[0]?.meta.changes ?? 0) !== 1) return false
  hostCache.clear()
  emit("hostname.lifecycle", { state }, {}, { env: env.GX_ENV })
  if (state === "moved" && row.state === "active") {
    const m = movedText({ ...row, state, state_changed_at: now, cf_status: extra.cf_status ?? row.cf_status }, now)
    await sendAlert(env, { key: `hostname_moved.${hostKey(row.hostname)}`, severity: "warn", text: `${m.title}. ${m.body}` }, now)
  }
  return true
}

/**
 * Cron every 10 min: poll pending/failed/active/moved hosts not checked in the last 9 minutes (bounded batch). A host
 * still without a Cloudflare id 10 minutes after its request lost its `create` message (retries spent, or the send
 * failed): `refreshHost` queues it again.
 */
export async function pollHosts(env: Env2, now: number, probeFetch: ProbeFetch, saas: SaasClient = saasClient(env)): Promise<number> {
  const rows = (
    await env.DB.prepare("SELECT hostname FROM tenant_hostnames WHERE kind = 'custom' AND state IN ('pending','active','failed','moved') AND (cf_custom_hostname_id IS NOT NULL OR (state = 'pending' AND created_at <= ?2)) AND COALESCE(last_checked_at, 0) <= ?1 ORDER BY COALESCE(last_checked_at, 0) LIMIT 100")
      .bind(now - POLL_EVERY_MS + 60_000, now - POLL_EVERY_MS)
      .all<{ hostname: string }>()
  ).results
  let n = 0
  for (const r of rows) {
    try {
      await refreshHost(env, r.hostname, now, { probeFetch, saas })
      n++
    } catch (e) {
      emit("hostname.lifecycle", { state: "poll_error" }, { error: e }, { env: env.GX_ENV, severity: "warn" })
    }
  }
  return n
}

/**
 * Purges every custom row of the gerai (root + `www` are one domain). `tell` runs once, with the primary row. The primary
 * goes last: when Cloudflare fails half way it is still there, so the owner or the next reaper run can finish.
 */
export async function purgeDomain(env: Env2, tenantId: string, now: number, saas: SaasClient = saasClient(env), tell?: (row: DomainRow) => Promise<void>): Promise<string[]> {
  const rows = (await domainRows(env, tenantId)).reverse()
  for (const r of rows) await purgeHost(env, r.hostname, now, saas, r.role === "primary" ? tell : undefined, tenantId)
  return rows.map((r) => r.hostname)
}

/**
 * Owner removal or reaper: DELETE at Cloudflare (stops billing), then `purged`. Never relies on Cloudflare's own deletion.
 * `tell` runs between the two: when it throws, the row stays and the next reaper run repeats both. With `tenantId` the
 * name is left alone when another gerai registered it since the caller listed it.
 */
export async function purgeHost(env: Env2, hostname: string, now: number, saas: SaasClient = saasClient(env), tell?: (row: DomainRow) => Promise<void>, tenantId?: string): Promise<void> {
  const row = await env.DB.prepare(`SELECT ${COLS} FROM tenant_hostnames WHERE hostname = ? AND kind = 'custom'`).bind(hostname).first<DomainRow>()
  if (!row || row.state === "purged" || (tenantId && row.tenant_id !== tenantId)) return
  if (row.cf_custom_hostname_id) await saas.remove(row.cf_custom_hostname_id)
  await tell?.(row)
  const [res] = await env.DB.batch([
    env.DB.prepare(`UPDATE tenant_hostnames SET state = 'purged', state_changed_at = ?1, deleted_at = ?1, cf_custom_hostname_id = NULL WHERE ${sameRow(2)} AND state != 'purged'`).bind(now, ...of(row)),
    bumpRouting(env, row.tenant_id),
  ])
  if ((res?.meta.changes ?? 0) !== 1) {
    const cur = await reread(env, hostname)
    // The queue stored a new Cloudflare id in between: delete that one as well.
    if (cur && cur.state !== "purged" && cur.tenant_id === row.tenant_id && cur.created_at === row.created_at) return purgeHost(env, hostname, now, saas, tell, tenantId)
    return
  }
  hostCache.clear()
  emit("hostname.lifecycle", { state: "purged" }, {}, { env: env.GX_ENV })
  // Only a domain that was once active was ever added to the widget.
  if (row.role === "primary" && row.activated_at !== null) {
    await sendAlert(env, { key: `hostname_purged.${hostKey(hostname)}`, severity: "warn", text: `Domain ${hostname} dilepas. Hapus dari widget Turnstile.` }, now)
    // Registered and active again within the 30 minutes is a new activation, not a repeated alert.
    await env.DB.prepare("DELETE FROM alert_state WHERE alert_key = ?").bind(`hostname_active.${hostKey(hostname)}`).run()
  }
}

/**
 * Daily reaper (spec 11 §5 step 7): pending/failed/moved ≥ 7 days, moved and already gone at Cloudflare, or every host
 * of a gerai suspended ≥ 30 days. A stale `www` redirect goes alone: only a stale primary takes the domain with it.
 */
export async function reapHosts(env: Env2, now: number, saas: SaasClient = saasClient(env)): Promise<string[]> {
  const due = async (hostname: string | null) =>
    (
      await env.DB.prepare(
        `SELECT h.hostname, h.tenant_id, h.role, t.slug, (t.status = 'suspended' AND t.updated_at <= ?2) AS frozen
         FROM tenant_hostnames h JOIN tenants t ON t.id = h.tenant_id
         WHERE h.kind = 'custom' AND h.state != 'purged' AND (?3 IS NULL OR h.hostname = ?3) AND (
           (h.state IN ('pending','failed','moved') AND COALESCE(h.state_changed_at, h.created_at) <= ?1)
           OR (h.state = 'moved' AND h.cf_status = 'deleted')
           OR (t.status = 'suspended' AND t.updated_at <= ?2)
         ) ORDER BY h.tenant_id, h.role LIMIT 200`, // the primary row comes before its www
      )
        .bind(now - REAP_AFTER_MS, now - 30 * DAY_MS, hostname)
        .all<{ hostname: string; tenant_id: string; role: DomainRow["role"]; slug: string; frozen: number }>()
    ).results
  const done: string[] = []
  const wholeDomain = new Set<string>()
  for (const { hostname } of await due(null)) {
    try {
      // Asked again: a poll or `Periksa Lagi` can bring a domain back while this run waits for Cloudflare.
      const [r] = await due(hostname)
      if (!r || wholeDomain.has(r.tenant_id)) continue
      if (r.role === "redirect" && !r.frozen) {
        const root = (await domainRows(env, r.tenant_id)).find((d) => d.role === "primary")
        await purgeHost(env, r.hostname, now, saas, (row) =>
          tellOwner(env, r.tenant_id, { key: `domain-purged:${row.created_at}:${r.hostname}`, title: `Alamat ${r.hostname} dilepas karena belum mengarah ke GeraiExpress`, body: root?.state === "active" ? "Domain utama tetap aktif." : null }, now),
          r.tenant_id,
        )
        done.push(r.hostname)
        continue
      }
      wholeDomain.add(r.tenant_id)
      done.push(
        ...(await purgeDomain(env, r.tenant_id, now, saas, (row) => {
          const week = (row.state_changed_at ?? row.created_at) <= now - REAP_AFTER_MS
          const why = r.frozen ? "gerai dibekukan lebih dari 30 hari" : unproven(row) ? "record TXT bukti kepemilikan belum dipasang" : `DNS tidak mengarah ke GeraiExpress${week ? " selama 7 hari" : ""}`
          return tellOwner(env, r.tenant_id, { key: `domain-purged:${row.created_at}:${row.hostname}`, title: `Domain ${row.hostname} dilepas karena ${why}`, body: `Situs gerai kembali memakai ${platformHostOf(env, r.slug)}. Daftarkan lagi bila masih dipakai.` }, now)
        })),
      )
    } catch (e) {
      emit("hostname.lifecycle", { state: "reap_error" }, { error: e }, { env: env.GX_ENV, severity: "warn" })
    }
  }
  return done
}

/** Daily quota snapshot; alert at ≥ 80 % of `allocated` (spec 11 §7). */
export async function checkQuota(env: Env2, now: number, saas: SaasClient = saasClient(env), fetchImpl: typeof fetch = fetch): Promise<{ used: number; allocated: number; alerted: boolean }> {
  const q = await saas.quota()
  await env.DB.prepare(
    "INSERT INTO custom_hostname_quota (id, used, allocated, hard_cap, checked_at) VALUES (1, ?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET used = excluded.used, allocated = excluded.allocated, hard_cap = excluded.hard_cap, checked_at = excluded.checked_at",
  )
    .bind(q.used, q.allocated, q.hard_cap ?? null, now)
    .run()
  const alerted = q.allocated > 0 && q.used * 10_000 >= q.allocated * QUOTA_ALERT_BPS
  if (alerted) await sendAlert(env, { key: "hostname_quota", severity: "warn", text: `Kuota domain gerai ${q.used}/${q.allocated} (≥ 80 %). Tambahan hostname ditagih per unit; periksa reaper atau naikkan kuota.` }, now, fetchImpl)
  return { used: q.used, allocated: q.allocated, alerted }
}

/** Queue consumer `gx-hostnames`: issuance throttled to 15/min (spec 11 §7); a 'refresh' 30 s after create reads DCV records. */
export async function consumeHostnameBatch(batch: MessageBatch<HostMessage>, env: Env2, probeFetch: ProbeFetch): Promise<void> {
  for (const m of batch.messages) {
    try {
      if (m.body.kind === "create") {
        const r = await createAtCloudflare(env, m.body.hostname, Date.now())
        if (r === "throttled") {
          m.retry({ delaySeconds: 60 })
          continue
        }
        if (r === "created") await env.HOSTNAME_QUEUE.send({ kind: "refresh", hostname: m.body.hostname } satisfies HostMessage, { delaySeconds: 30 })
      } else await refreshHost(env, m.body.hostname, Date.now(), { probeFetch })
      m.ack()
    } catch (e) {
      retryFailed(env, batch.queue, m, 60, e)
    }
  }
}

/** The host canonical URLs, QR posters and receipts use: the custom primary only after its probe (step 6). */
export async function primaryHost(env: Pick<Env, "DB" | "TENANT_ZONE" | "GX_ENV">, tenantId: string, slug: string): Promise<string> {
  const r = await env.DB.prepare("SELECT hostname FROM tenant_hostnames WHERE tenant_id = ? AND kind = 'custom' AND role = 'primary' AND state = 'active' AND probe_ok_at IS NOT NULL LIMIT 1").bind(tenantId).first<{ hostname: string }>()
  return r?.hostname ?? platformHostOf(env, slug)
}

/** Indonesian remedy for the owner page (spec 11 §5 remedies). */
export function remedyOf(row: DomainRow, now: number = Date.now()): { code: string; text: string } | null {
  if (row.state === "active") return null
  const errs = (row.verification_errors_json ? (JSON.parse(row.verification_errors_json) as string[]) : []).join(" ").toLowerCase()
  if (row.cf_status === "blocked" || errs.includes("blocked")) return { code: "blocked", text: "Domain ini sedang ditahan di Cloudflare (zone hold). Lepaskan penahanan di akun Cloudflare domain Anda, lalu tekan Periksa Lagi." }
  if (errs.includes("caa")) return { code: "caa", text: "Pengaturan CAA domain Anda menolak penerbit sertifikat. Izinkan Google Trust Services dan Let's Encrypt di record CAA, lalu tekan Periksa Lagi." }
  if (row.state === "failed") return { code: "failed", text: "Domain tidak bisa didaftarkan. Pastikan domain belum dipakai layanan lain, lalu hapus dan tambahkan lagi." }
  if (row.state === "moved") {
    const date = dateWib(releaseAt(row, now)!)
    return row.cf_status === "deleted"
      ? { code: "moved", text: `Domain ini tidak lagi mengarah ke GeraiExpress dan dilepas otomatis pada ${date}. Hapus domain, lalu tambahkan lagi bila masih dipakai.` }
      : { code: "moved", text: `CNAME domain Anda tidak lagi mengarah ke GeraiExpress. Pasang kembali record di bawah sebelum ${date}, lalu tekan Periksa Lagi. Setelah itu domain dilepas otomatis.` }
  }
  if (unproven(row)) return { code: "owner_txt", text: "Pasang semua record di tabel, termasuk TXT _geraiexpress sebagai bukti domain ini milik Anda, lalu tekan Periksa Lagi. Domain belum aktif sebelum bukti itu kami temukan." }
  if (row.ssl_method === "http" && (errs.includes("http") || errs.includes("redirect") || errs.includes("timeout") || errs.includes("dcv"))) return { code: "http_dcv_blocked", text: "Pemeriksaan sertifikat lewat HTTP terhalang (pengalihan atau firewall). Ganti ke verifikasi TXT dan pasang record TXT di bawah." }
  if (row.cf_status === "active" && row.cf_ssl_status === "active") return { code: "probe", text: "Domain sudah aktif di Cloudflare tetapi belum mengarah ke gerai ini. Periksa CNAME, lalu tekan Periksa Lagi." }
  return { code: "dns", text: "Pasang record DNS di bawah di pengelola domain Anda. Perubahan DNS bisa butuh beberapa menit sampai beberapa jam." }
}
