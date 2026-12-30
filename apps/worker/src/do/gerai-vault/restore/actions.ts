// The steps of a point-in-time restore inside the vault (docs/runbooks/backups-and-restore.md): hold, snapshot, restart,
// repair, release. Each step checks the hold itself; the hold, `pitr` and the fences are members of the class.
import { BACKUP_FORMAT, checksumOf, gunzipJson, type BackupSummary, type TenantBackup } from "../backup"
import { BackupDamaged, ContentMoved, readBackup } from "../backup/stream"
import { TENANT_MIGRATIONS, TENANT_SCHEMA_VERSION } from "@gx/db/tenant"
import { applyTenantMigrations, readSchemaState, tableExists } from "../core/migrate"
import { readConnection } from "../connection"
import { publicClient } from "../../../mengantar/factory"
import type { OrderItem } from "@gx/mengantar-sdk"
import { recordCodOutcome } from "../contacts"
import { phoneHmac } from "../../../admin/monitor"
import { latestQuote, outcomeOf, recordOutcome } from "../dispatch"
import { dailyStatsOf } from "../../../analytics/queries"
import { resolveCustom, wibDay } from "@gx/domain/period"
import { mergeSnapshot, SnapshotDiff, type MergeReport } from "./merge"
import { moveRestore, readRestore, restoreSnapshotKey } from "./state"
import { codOutcomeOf, readShipment, setTimer, type ShipmentRow } from "../status"
import type { VaultHost } from "../core/host"
import { codOf, findIssued, fencePaidBatch, recordRefused } from "../dispatch/read-back"
import type { UnresolvedInv } from "../types"
import { liveChecksum } from "../backup/actions"

const HOUR = 3600_000
/** Orders read back from Mengantar in one repair call of a restore (one request each; the operator calls again). */
const READ_BACK_PER_CALL = 40

/** Step 1: every feature call, timer and webhook is refused from here on. A running key rotation must finish first. */
export async function enterHold(host: VaultHost, tenantId: string, restoreId: string): Promise<{ ok: true } | { ok: false; code: "TENANT_MISMATCH" | "KEY_ROTATING" }> {
  if (host.tenantId() !== tenantId) return { ok: false, code: "TENANT_MISMATCH" }
  if (host.holdId() !== restoreId) {
    // Brings a healthy object to the current schema first, so the snapshot has the tables the repair reads.
    await host.onHold(tenantId).catch(() => false)
    host.refusal(tenantId)
    if (tableExists(host.storage, "mengantar_connections") && readConnection(host.storage.sql)?.rotation_state === "in_flight") return { ok: false, code: "KEY_ROTATING" }
  }
  host.putHold(restoreId)
  host.holdChecked = true
  return { ok: true }
}

/** Step 2: a full export under the restore's own key, read back from R2 and compared before it counts. */
export async function holdSnapshot(host: VaultHost, tenantId: string, restoreId: string, now: number): Promise<{ ok: true; value: BackupSummary & { alarmAt: number | null } } | { ok: false; code: "NOT_HELD" | "WORK_RUNNING" | "STATE_CHANGED" | "SNAPSHOT_UNVERIFIED"; detail?: string }> {
  if (host.tenantId() !== tenantId || host.holdId() !== restoreId) return { ok: false, code: "NOT_HELD" }
  // A late `hold` call must never write the rolled-back data over the snapshot. The restart itself ends this call.
  if (!["holding", "held", "undone"].includes((await readRestore(host.env.DB, restoreId))?.state ?? "")) return { ok: false, code: "STATE_CHANGED" }
  if (tableExists(host.storage, "dispatch_journal")) await host.adoptInterrupted(now)
  const running = host.unfinishedWork(now)
  if (running.length) return { ok: false, code: "WORK_RUNNING", detail: running.join(",") }
  const summary = await host.writeExport(tenantId, restoreSnapshotKey(tenantId, restoreId), now).catch((err: unknown) => {
    if (err instanceof ContentMoved) return null
    throw err
  })
  if (!summary) return { ok: false, code: "WORK_RUNNING", detail: "writes" }
  if (!(await host.verifyExport(tenantId, summary.key, summary.checksum))) return { ok: false, code: "SNAPSHOT_UNVERIFIED" }
  return { ok: true, value: { ...summary, alarmAt: await host.storage.getAlarm() } }
}

/** What the restore's snapshot has and this object has not, only when the snapshot's content still has `checksum`. */
async function readSnapshot(host: VaultHost, tenantId: string, restoreId: string, checksum: string): Promise<SnapshotDiff | null> {
  const obj = await host.env.BUCKET.get(restoreSnapshotKey(tenantId, restoreId))
  if (!obj) return null
  const diff = new SnapshotDiff(host.storage.sql)
  if (checksum.startsWith("v2:")) {
    const b = await readBackup(obj.body, { row: (table, columns, cells) => diff.add(table, columns, cells) }).catch((err: unknown) => {
      if (err instanceof BackupDamaged) return null
      throw err
    })
    return b?.tenantId === tenantId && b.checksum === checksum ? diff : null
  }
  const b = await gunzipJson<TenantBackup>(await obj.arrayBuffer()).catch(() => null)
  if (b?.format !== BACKUP_FORMAT || b.tenantId !== tenantId || (await checksumOf(b.tables)) !== checksum) return null
  for (const [table, t] of Object.entries(b.tables)) for (const r of t.rows) diff.add(table, t.columns, r)
  return diff
}

/**
 * Step 3 (and its undo): schedules the bookmark and restarts this object, so a successful call never returns: the
 * caller's RPC fails and it goes on with `finishRestart`. Everything needed to undo is in D1 before the restart.
 */
export async function restartInto(host: VaultHost, tenantId: string, restoreId: string, to: { at: number } | { undo: string }, checksum: string, now: number): Promise<{ ok: false; code: "RESTORE_DISABLED" | "NOT_HELD" | "WORK_RUNNING" | "SNAPSHOT_STALE" | "STATE_CHANGED"; detail?: string }> {
  if (host.env.TENANT_RESTORE !== "on") return { ok: false, code: "RESTORE_DISABLED" }
  const bound = host.tenantId()
  // A restore point before the gerai existed leaves an object without identity: it can still be undone.
  if (host.holdId() !== restoreId || (bound !== tenantId && !(bound === null && "undo" in to))) return { ok: false, code: "NOT_HELD" }
  const running = host.unfinishedWork(now)
  if (running.length) return { ok: false, code: "WORK_RUNNING", detail: running.join(",") }
  const storage = host.storage
  // What is about to be replaced must be exactly what the snapshot holds.
  if ("at" in to && (await liveChecksum(host, checksum)) !== checksum) return { ok: false, code: "SNAPSHOT_STALE" }
  const bookmark = "at" in to ? await host.pitr.at(to.at) : to.undo
  const nonce = crypto.randomUUID()
  storage.kv.put("restore_marker", { nonce, boot: host.bootId })
  await storage.sync()
  const db = host.env.DB
  if ("at" in to) {
    // The bookmark of this moment already undoes the restore: the object is on hold, so nothing follows it.
    const before = await host.pitr.current()
    if (!(await moveRestore(db, restoreId, ["held", "undone"], "restoring", { target_at: to.at, undo_bookmark: before, marker: nonce, last_error: null }))) return { ok: false, code: "STATE_CHANGED" }
  } else if (!(await moveRestore(db, restoreId, ["restored", "repaired"], "undoing", { marker: nonce, last_error: null }))) return { ok: false, code: "STATE_CHANGED" }
  const undo = await host.pitr.onNextStart(bookmark)
  // The exact undo bookmark replaces the one above; when D1 cannot be written now, that one holds the same data.
  if ("at" in to) await moveRestore(db, restoreId, ["restoring"], "restoring", { undo_bookmark: undo }).catch(() => false)
  host.pitr.restart()
  return { ok: false, code: "STATE_CHANGED" }
}

/** First call after the restart: the hold goes back in before anything else, then the outcome is read. */
export async function finishRestart(host: VaultHost, tenantId: string, restoreId: string, nonce: string): Promise<{ applied: boolean; provisioned: boolean; schemaVersion: number; alarmAt: number | null; checksum: string }> {
  const storage = host.storage
  host.putHold(restoreId)
  host.holdChecked = true
  // Read before anything here could arm it: what the restore did to the alarm is not documented (staging drill).
  const alarmAt = await storage.getAlarm()
  const marker = storage.kv.get<{ nonce: string; boot: string }>("restore_marker")
  const applied = marker?.nonce !== nonce
  // Still the instance that scheduled the bookmark (its restart did not happen): a bookmark left waiting would roll the
  // gerai back at some later restart, so it restarts now and the caller asks again.
  if (!applied && marker?.boot === host.bootId) host.pitr.restart()
  const provisioned = host.tenantId() === tenantId
  if (applied && provisioned) {
    const s = readSchemaState(storage)
    if (s.state === "ok" && s.version > 0 && s.version < TENANT_SCHEMA_VERSION) applyTenantMigrations(storage, TENANT_MIGRATIONS, TENANT_SCHEMA_VERSION)
  }
  const like = (await readRestore(host.env.DB, restoreId))?.snapshot_checksum ?? null
  return { applied, provisioned, schemaVersion: readSchemaState(storage).version, alarmAt, checksum: await liveChecksum(host, like) }
}

/**
 * Step 4: puts back from the snapshot what the restored data must not forget (`restore/merge.ts`), once, then reads
 * every affected order back from Mengantar, at most `READ_BACK_PER_CALL` a call. Never creates, pays or cancels.
 * `accept`: INV a person has checked at Mengantar and settles by hand.
 */
export async function repairRestore(
  host: VaultHost,
  tenantId: string,
  restoreId: string,
  p: { checksum: string; targetAt: number; accept: string[]; actorId: string; reason: string },
  now: number,
): Promise<{ ok: true; value: { report: MergeReport; unresolved: UnresolvedInv[] } } | { ok: false; code: "NOT_HELD" | "NOT_READY" | "SNAPSHOT_UNVERIFIED" | "WORK_RUNNING" }> {
  const storage = host.storage
  const sql = storage.sql
  if (host.holdId() !== restoreId) return { ok: false, code: "NOT_HELD" }
  const schema = readSchemaState(storage)
  // No identity: the restore point lies before this object was set up. Only an undo helps.
  if (host.tenantId() !== tenantId || schema.state !== "ok" || schema.version !== TENANT_SCHEMA_VERSION) return { ok: false, code: "NOT_READY" }
  if (host.repairing) return { ok: false, code: "WORK_RUNNING" }
  host.repairing = true
  try {
    if (!storage.kv.get("restore_report")) {
      const snapshot = await readSnapshot(host, tenantId, restoreId, p.checksum)
      if (!snapshot) return { ok: false, code: "SNAPSHOT_UNVERIFIED" }
      const index = await indexRows(host, tenantId)
      const risk = await riskVersions(host, tenantId, snapshot)
      const days: string[] = []
      for (let t = p.targetAt; wibDay(t) < wibDay(now); t += 24 * HOUR) days.push(wibDay(t))
      days.push(wibDay(now))
      storage.transactionSync(() => {
        const { report, readBack } = mergeSnapshot(
          sql,
          {
            snapshot,
            index,
            risk,
            daily: days.flatMap((day) => {
              const period = resolveCustom(day, day, now)
              return period.ok ? [{ day, stats: () => dailyStatsOf(sql, period.period) }] : []
            }),
            codOutcomeOf,
            recordCodOutcome: (id, outcome) => void recordCodOutcome(sql, id, outcome, now),
          },
          now,
        )
        storage.kv.put("restore_report", report)
        storage.kv.put("restore_unresolved", readBack.map((slug): UnresolvedInv => ({ slug, why: "NOT_READ_YET" })))
        host.audit(tenantId, now, "system", p.actorId, "tenant.restore_repair", { restoreId, reason: p.reason, copied: report.copied })
      })
    }
    const open = storage.kv.get<UnresolvedInv[]>("restore_unresolved") ?? []
    // Only what was read at least once can be settled by a person.
    const settled = open.filter((u) => u.why !== "NOT_READ_YET" && p.accept.includes(u.slug))
    if (settled.length) host.audit(tenantId, now, "system", p.actorId, "tenant.restore_accept", { restoreId, reason: p.reason, invs: settled })
    const todo = open.filter((u) => !settled.includes(u))
    const key = await host.sellerKey(tenantId)
    const client = key ? publicClient(host.env, key.key, tenantId) : null
    // What stays open goes to the back, so a stubborn INV never keeps the others from being read.
    const left = todo.slice(READ_BACK_PER_CALL)
    for (const u of todo.slice(0, READ_BACK_PER_CALL)) {
      const why = await host.readBackAfterRestore(client, u.slug, now)
      if (why) left.push({ slug: u.slug, why })
    }
    storage.kv.put("restore_unresolved", left)
    return { ok: true, value: { report: storage.kv.get<MergeReport>("restore_report")!, unresolved: left } }
  } finally {
    host.repairing = false
  }
}

/** One INV against its order at Mengantar, by reading only. Returns null when nothing is left open. */
export async function readBackAfterRestore(host: VaultHost, client: ReturnType<typeof publicClient> | null, slug: string, now: number): Promise<UnresolvedInv["why"] | null> {
  const sql = host.storage.sql
  const s = readShipment(sql, slug) as (ShipmentRow & { dispatch_state: string; true_recipient_json: string | null; mengantar_batch_object_id: string | null }) | null
  if (!s) return "NO_INV_ROW"
  const journal = sql
    .exec<{ idempotency_key: string; created_at: number; request_json: string | null }>("SELECT idempotency_key, created_at, request_json FROM dispatch_journal WHERE slug = ? AND op = 'create_order' AND state != 'failed' ORDER BY created_at DESC LIMIT 1", slug)
    .toArray()[0]
  // Never reached Mengantar, or every create was refused there.
  if (!s.mengantar_order_code && (!journal || s.dispatch_state === "cancelled")) return null
  if (!client) return "NO_KEY"
  let item: OrderItem | null
  try {
    item = s.mengantar_order_code ? await client.getOrder({ orderId: s.mengantar_order_code }) : await findIssued(client, slug, journal, s.true_recipient_json, now)
  } catch {
    return "READ_FAILED"
  }
  if (!item) {
    // A deleted order is not listed (DEC-284), or answers only the read by its number, marked as deleted: null both ways.
    if (["cancelled", "cancel_unknown"].includes(s.dispatch_state)) return null
    // Mengantar has forgotten the key by now and shows no order: nothing more can be asked. The restore does not wait
    // for it; an INV still unknown stays unknown (Perlu Tindakan) and is never freed here.
    if (!s.mengantar_order_code && now - journal!.created_at >= 24 * HOUR) return null
    return "ORDER_NOT_FOUND"
  }
  if (s.dispatch_state === "cancelled") return /^cancell?ed$/i.test(item.statusCategory ?? item.status ?? "") ? null : "STILL_ACTIVE"
  if (s.awb_number) return item.cnote_no && item.cnote_no !== s.awb_number ? "AWB_DIFFERS" : null
  if (s.dispatch_state === "cancel_unknown") return null
  const out = outcomeOf(item, item.batch_id ?? s.mengantar_batch_object_id, item.batch ?? null, codOf(sql, slug))
  const held = s.dispatch_state === "provider_unpaid_hold"
  // Held and paid, but the AWB is not there yet: the restored gerai keeps reading it, as before the restore.
  if (out.kind === "ambiguous") {
    if (held) host.storage.transactionSync(() => fencePaidBatch(host, slug, s.mengantar_batch_object_id, item, now))
    return held ? null : "ORDER_PENDING"
  }
  host.storage.transactionSync(() => {
    if (out.kind === "rejected") recordRefused(host, slug, journal?.idempotency_key ?? "", out, now)
    else recordOutcome(sql, slug, journal?.idempotency_key ?? "", out, latestQuote(sql, slug)?.cod_fee_idr ?? 0, now)
    if (held) fencePaidBatch(host, slug, s.mengantar_batch_object_id, item, now)
  })
  return null
}

async function indexRows(host: VaultHost, tenantId: string) {
  const out: Array<{ slug: string; awb_number: string | null; courier_code: string | null; status: string; version: number }> = []
  for (let after = ""; ; after = out.at(-1)!.slug) {
    const page = (await host.env.DB.prepare("SELECT slug, awb_number, courier_code, status, version FROM shipment_index WHERE tenant_id = ? AND slug > ? ORDER BY slug LIMIT 5000").bind(tenantId, after).all<(typeof out)[number]>()).results
    out.push(...page)
    if (page.length < 5000) return out
  }
}

/** D1 risk rows of this gerai by phone: every phone with a COD outcome in the snapshot or in the restored data. */
async function riskVersions(host: VaultHost, tenantId: string, snapshot: SnapshotDiff) {
  const phones = new Set(host.storage.sql.exec<{ phone: string }>("SELECT DISTINCT phone FROM recipient_contacts WHERE risk_version > 0 AND phone != ''").toArray().map((r) => r.phone))
  const t = snapshot.tables.recipient_contacts
  for (const r of t?.rows ?? []) if (Number(r[t!.columns.indexOf("risk_version")]) > 0 && r[t!.columns.indexOf("phone")] !== "") phones.add(String(r[t!.columns.indexOf("phone")]))
  const d1 = new Map((await host.env.DB.prepare("SELECT phone_hmac, version, last_event_at FROM recipient_risk_index WHERE tenant_id = ?").bind(tenantId).all<{ phone_hmac: string; version: number; last_event_at: number }>()).results.map((r) => [r.phone_hmac, r]))
  const out: Parameters<typeof mergeSnapshot>[1]["risk"] = new Map()
  for (const phone of phones) {
    const hmac = await phoneHmac(host.env.AUTH_SESSION_PEPPER, `62${phone.slice(1)}`)
    out.set(phone, { hmac, version: d1.get(hmac)?.version ?? 0, lastEventAt: d1.get(hmac)?.last_event_at ?? 0 })
  }
  return out
}

/**
 * Lifts the hold. Allowed only for data that is known: exactly the snapshot (nothing was restored, or it was undone),
 * or a repaired restore with no INV left open. `checksum` is null only when no snapshot was ever taken.
 */
export async function leaveHold(host: VaultHost, tenantId: string, restoreId: string, checksum: string | null, now: number): Promise<{ ok: true } | { ok: false; code: "TENANT_MISMATCH" | "WORK_RUNNING" | "UNRESOLVED" | "NOT_REPAIRED" }> {
  const storage = host.storage
  const sql = storage.sql
  // Never set up, so never held: nothing was stopped or saved here.
  if (host.tenantId() === null && host.holdId() === null && checksum === null) return { ok: true }
  if (host.tenantId() !== tenantId) return { ok: false, code: "TENANT_MISMATCH" }
  host.holdChecked = true
  // A repeated release: the first one already lifted it.
  if (host.holdId() === null) return { ok: true }
  if (host.holdId() !== restoreId) return { ok: false, code: "TENANT_MISMATCH" }
  if (host.repairing || host.unfinishedWork(now).length) return { ok: false, code: "WORK_RUNNING" }
  const unresolved = storage.kv.get<UnresolvedInv[]>("restore_unresolved")
  if (unresolved?.length) return { ok: false, code: "UNRESOLVED" }
  if (!unresolved && checksum !== null && (await liveChecksum(host, checksum)) !== checksum) return { ok: false, code: "NOT_REPAIRED" }
  storage.transactionSync(() => {
    for (const k of ["restore_hold", "restore_marker", "restore_report", "restore_unresolved"]) storage.kv.delete(k)
    // Nothing ran during the hold: read statuses, invoices and waiting webhooks now instead of at the restored times.
    if (tableExists(storage, "vault_timers")) {
      setTimer(sql, "status_poll", now, "earliest")
      setTimer(sql, "inbox_sweep", now, "earliest")
      if (tableExists(storage, "mengantar_connections") && readConnection(sql)?.rotation_state !== "idle" && readConnection(sql)) setTimer(sql, "key_rotation_check", now, "earliest")
    }
  })
  if (host.refusal(tenantId) === null) host.scheduleFinanceSync(now)
  await host.armOutbox()
  return { ok: true }
}

/** What the ops route shows: no name, phone, address or amount. */
export async function restoreStatus(host: VaultHost, tenantId: string): Promise<{ hold: string | null; schemaVersion: number; alarmAt: number | null; report: MergeReport | null; unresolved: UnresolvedInv[] | null }> {
  if (host.tenantId() !== tenantId) return { hold: null, schemaVersion: 0, alarmAt: null, report: null, unresolved: null }
  const kv = host.storage.kv
  return { hold: host.holdId(), schemaVersion: readSchemaState(host.storage).version, alarmAt: await host.storage.getAlarm(), report: kv.get<MergeReport>("restore_report") ?? null, unresolved: kv.get<UnresolvedInv[]>("restore_unresolved") ?? null }
}
