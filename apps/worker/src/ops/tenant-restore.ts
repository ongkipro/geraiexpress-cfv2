// POST /internal/ops/tenant-restore (owner host): returns a real gerai to an earlier moment with Durable Object
// point-in-time recovery. Runbook: docs/runbooks/backups-and-restore.md. Data recovery only: no step creates, pays or
// cancels a shipment at Mengantar.
//
//   hold → restore → repair (repeat until nothing is unresolved) → release
//                  ↘ undo → release, or restore again
//
// Refused everywhere unless `TENANT_RESTORE = "on"` (production: off). `status` needs OPS_TOKEN; every other action also
// needs a fresh TOTP code of a Super Admin, a reason and the slug typed twice. Never a gerai role, API key or MCP client.
import { emit } from "@gx/telemetry"
import { auditStatement, confirmOpsCall, requireReason } from "../api/owner"
import type { FinanceMessage } from "../cron/finance"
import { syncDirectory } from "../directory"
import { moveRestore, openRestore, readRestore, restoreSnapshotKey, type RestoreRow, type RestoreState } from "../do/gerai-vault/restore/state"
import { vaultFor } from "../do/gerai-vault/stub"
import { hostCache } from "../host/lookup"
import { AppError, fail, fromError, ok } from "../http/envelope"
import { authorized } from "./backup"

/** Point-in-time recovery reaches back 30 days (Cloudflare docs, sqlite-storage-api). */
const WINDOW_MS = 30 * 86_400_000
/** Host lookups are cached for 30 s per isolate and a provider call ends within 15 s: older requests have drained. */
const SETTLE_MS = 60_000

const ACTIONS = ["hold", "restore", "undo", "repair", "release", "status"] as const
type Action = (typeof ACTIONS)[number]
type Tenant = { id: string; slug: string; status: string; created_at: number }

const REFUSED: Record<string, string> = {
  RESTORE_DISABLED: "Pemulihan gerai tidak diaktifkan di lingkungan ini.",
  TENANT_MISMATCH: "Data gerai tidak cocok dengan pemulihan ini.",
  NOT_PROVISIONED: "Data gerai ini belum pernah dibuat, jadi tidak ada yang bisa dipulihkan. Gerai tidak ditahan.",
  KEY_ROTATING: "Kunci Mengantar gerai ini sedang diganti. Tunggu sampai selesai, lalu ulangi.",
  NOT_HELD: "Gerai belum ditahan oleh pemulihan ini. Ulangi langkah hold.",
  WORK_RUNNING: "Masih ada proses gerai yang berjalan. Tunggu dua menit, lalu ulangi.",
  SNAPSHOT_UNVERIFIED: "Salinan sebelum pemulihan tidak lolos pemeriksaan. Pemulihan tidak dilanjutkan.",
  SNAPSHOT_STALE: "Data gerai berubah setelah salinan dibuat. Ulangi langkah hold untuk membuat salinan baru.",
  STATE_CHANGED: "Pemulihan ini sedang diproses oleh permintaan lain. Periksa statusnya dulu.",
  NOT_READY: "Data hasil pemulihan belum memakai struktur terbaru. Batalkan dengan undo atau pasang versi terbaru dulu.",
  UNRESOLVED: "Masih ada INV yang belum cocok dengan Mengantar. Ulangi langkah repair.",
  NOT_REPAIRED: "Data hasil pemulihan belum diperbaiki. Jalankan langkah repair dulu.",
}
const refuse = (code: string, detail?: string) => new AppError(409, code, REFUSED[code] ?? "Langkah ini ditolak.", detail ? { detail } : {})

export async function handleTenantRestore(request: Request, env: Env): Promise<Response> {
  if (!(await authorized(request, env))) return fail(401, "UNAUTHORIZED", "Akses ditolak.")
  if (env.TENANT_RESTORE !== "on") return fail(403, "RESTORE_DISABLED", REFUSED.RESTORE_DISABLED!)
  try {
    const raw: unknown = await request.json().catch(() => null)
    return ok(await run(env, raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}))
  } catch (err) {
    if (!(err instanceof AppError)) console.error("TENANT_RESTORE_ERROR", err instanceof Error ? err.stack : err)
    return fromError(err)
  }
}

async function run(env: Env, b: Record<string, unknown>) {
  const action = ACTIONS.find((a) => a === b.action)
  if (!action) throw new AppError(422, "INVALID_ACTION", `Pilih salah satu: ${ACTIONS.join(", ")}.`)
  const t = await env.DB.prepare("SELECT id, slug, status, created_at FROM tenants WHERE slug = ? AND status IN ('active','suspended')").bind(typeof b.slug === "string" ? b.slug : "").first<Tenant>()
  if (!t) throw new AppError(404, "TENANT_NOT_FOUND", "Gerai tidak ditemukan.")
  if (action === "status") return status(env, t)

  if (b.confirmSlug !== t.slug) throw new AppError(422, "SLUG_NOT_CONFIRMED", "Ketik ulang slug gerai di confirmSlug.", { confirmSlug: "Harus sama persis dengan slug gerai." })
  const reason = requireReason(b.reason)
  const now = Date.now()
  const at = action === "restore" ? targetTime(b.at, t, now) : null
  const accept = Array.isArray(b.accept) ? b.accept.filter((s): s is string => typeof s === "string") : []
  // Last, so a mistyped request does not use up the code.
  const actorId = await confirmOpsCall(env, b.admin, b.code, now)
  const audit = (a: Action | "restore_done" | "undo_done", metadata: Record<string, unknown>) =>
    auditStatement(env, { actorId, action: `tenant.restore.${a}`, targetType: "tenant", targetId: t.id, tenantId: t.id, reason, metadata, now: Date.now() })

  const row = await openRestore(env.DB, t.id)
  if (action === "hold") return hold(env, t, row, { actorId, reason, now, audit })
  if (!row) throw new AppError(409, "NO_RESTORE", "Belum ada pemulihan yang berjalan untuk gerai ini. Mulai dengan langkah hold.")
  // A restart whose answer was lost is finished first, whatever was asked: nothing may build on an unknown state.
  if (row.state === "restoring" || row.state === "undoing") return finish(env, t, row.id, audit)

  const vault = vaultFor(env, t.id)
  switch (action) {
    case "restore": {
      expectState(row, ["held", "undone"])
      if (!row.hold_at || !row.snapshot_checksum) throw refuse("NOT_HELD")
      if (at! >= row.created_at) throw new AppError(422, "INVALID_TIME", "Waktu tujuan harus sebelum gerai ditahan.", { at: "Pilih waktu sebelum langkah hold." })
      const wait = row.hold_at + SETTLE_MS - now
      if (wait > 0) throw new AppError(409, "HOLD_SETTLING", `Tunggu ${Math.ceil(wait / 1000)} detik lagi agar permintaan lama selesai.`, {}, { "retry-after": String(Math.ceil(wait / 1000)) })
      await audit("restore", { restoreId: row.id, at }).run()
      return restart(env, t, row.id, () => vault.restartInto(t.id, row.id, { at: at! }, row.snapshot_checksum!), audit)
    }
    case "undo": {
      expectState(row, ["restored", "repaired"])
      if (!row.undo_bookmark) throw refuse("STATE_CHANGED")
      await audit("undo", { restoreId: row.id }).run()
      return restart(env, t, row.id, () => vault.restartInto(t.id, row.id, { undo: row.undo_bookmark! }, row.snapshot_checksum!), audit)
    }
    case "repair": {
      expectState(row, ["restored", "repaired"])
      const r = await vault.repairRestore(t.id, row.id, { checksum: row.snapshot_checksum!, targetAt: row.target_at!, accept, actorId, reason })
      if (!r.ok) throw refuse(r.code)
      await env.DB.batch([audit("repair", { restoreId: row.id, unresolved: r.value.unresolved.length, accept })])
      const to: RestoreState = r.value.unresolved.length ? "restored" : "repaired"
      if (!(await moveRestore(env.DB, row.id, ["restored", "repaired"], to))) throw refuse("STATE_CHANGED")
      return { state: to, ...r.value }
    }
    case "release":
      return release(env, t, row, now, audit)
  }
}

type Audit = (a: Action | "restore_done" | "undo_done", metadata: Record<string, unknown>) => D1PreparedStatement

function expectState(row: RestoreRow, allowed: RestoreState[]): void {
  if (!allowed.includes(row.state)) throw new AppError(409, "WRONG_STEP", `Pemulihan ini berada di langkah "${row.state}", jadi permintaan ini belum bisa dijalankan.`)
}

/** ISO time with an explicit offset: a time without one would be read as UTC and miss the moment by seven hours. */
function targetTime(raw: unknown, t: Tenant, now: number): number {
  const at = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(raw) ? Date.parse(raw) : NaN
  if (!Number.isFinite(at)) throw new AppError(422, "INVALID_TIME", "Tulis waktu tujuan lengkap dengan zona, misalnya 2026-12-25T09:30:00+07:00.", { at: "Format waktu tidak dikenal." })
  if (at >= now || at <= now - WINDOW_MS) throw new AppError(422, "INVALID_TIME", "Waktu tujuan harus dalam 30 hari terakhir.", { at: "Di luar 30 hari terakhir." })
  if (at <= t.created_at) throw new AppError(422, "INVALID_TIME", "Waktu tujuan sebelum gerai ini dibuat.", { at: "Sebelum gerai dibuat." })
  return at
}

async function status(env: Env, t: Tenant) {
  const row = (await openRestore(env.DB, t.id)) ?? (await env.DB.prepare("SELECT * FROM tenant_restores WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 1").bind(t.id).first<RestoreRow>())
  return { restore: row, object: await vaultFor(env, t.id).restoreStatus(t.id) }
}

/** Suspends the gerai, stops its object and takes the verified snapshot. Repeating it resumes, or takes a new snapshot. */
async function hold(env: Env, t: Tenant, open: RestoreRow | null, p: { actorId: string; reason: string; now: number; audit: Audit }) {
  const id = open?.id ?? crypto.randomUUID()
  const vault = vaultFor(env, t.id)
  if (open) {
    expectState(open, ["holding", "held", "undone"])
    // Before anything moves: a repeat may replace the snapshot, often by another person and for another reason.
    await p.audit("hold", { restoreId: id, repeat: true, from: open.state }).run()
  } else {
    // Before anything is written: an object without identity can be neither held nor saved.
    if ((await vault.schemaState()).tenantId !== t.id) throw refuse("NOT_PROVISIONED")
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO tenant_restores (id, tenant_id, state, prior_status, reason, requested_by, created_at, updated_at) SELECT ?1, id, 'holding', status, ?2, ?3, ?4, ?4 FROM tenants WHERE id = ?5").bind(id, p.reason, p.actorId, p.now, t.id),
        env.DB.prepare("UPDATE tenants SET status = 'suspended', routing_version = routing_version + 1, updated_at = ?1 WHERE id = ?2").bind(p.now, t.id),
        p.audit("hold", { restoreId: id }),
      ])
    } catch (err) {
      // The unique index allows one open restore per gerai.
      if (await openRestore(env.DB, t.id)) throw refuse("STATE_CHANGED")
      throw err
    }
    hostCache.clear()
  }
  const held = await vault.enterHold(t.id, id)
  if (!held.ok) throw refuse(held.code)
  const holdAt = open?.hold_at ?? Date.now()
  // The key is stored before the file exists: it holds customer data, and the retention finds it only by this row.
  if (!(await moveRestore(env.DB, id, ["holding", "held", "undone"], open?.state ?? "holding", { hold_at: holdAt, snapshot_key: restoreSnapshotKey(t.id, id) }))) throw refuse("STATE_CHANGED")
  const snap = await vault.holdSnapshot(t.id, id)
  if (!snap.ok) throw refuse(snap.code, snap.detail)
  if (!(await moveRestore(env.DB, id, ["holding", "held", "undone"], "held", { snapshot_key: snap.value.key, snapshot_checksum: snap.value.checksum, last_error: null }))) throw refuse("STATE_CHANGED")
  emit("tenant.object", { outcome: "restore_held" }, { tenantId: t.id, rows: snap.value.rows }, { env: env.GX_ENV, severity: "warn" })
  return { restoreId: id, state: "held" as const, snapshot: snap.value, restoreAfter: new Date(holdAt + SETTLE_MS).toISOString() }
}

/** The object restarts inside the call, so a failed RPC is the normal outcome: D1 tells whether it was scheduled. */
async function restart(env: Env, t: Tenant, id: string, call: () => Promise<{ ok: false; code: string; detail?: string }>, audit: Audit) {
  const refused = await call().catch(() => null)
  const row = await readRestore(env.DB, id)
  if (row?.state === "restoring" || row?.state === "undoing") return finish(env, t, id, audit)
  throw refused ? refuse(refused.code, refused.detail) : new AppError(502, "RESTART_FAILED", "Pemulihan belum dimulai karena objek gerai tidak menjawab. Periksa status, lalu ulangi.")
}

async function finish(env: Env, t: Tenant, id: string, audit: Audit) {
  const row = (await readRestore(env.DB, id))!
  const undoing = row.state === "undoing"
  let r: Awaited<ReturnType<ReturnType<typeof vaultFor>["finishRestart"]>> | null = null
  for (let i = 0; r === null; i++) {
    try {
      // A stub is broken by the restart of its object: a new one per try.
      r = await vaultFor(env, t.id).finishRestart(t.id, id, row.marker!)
    } catch {
      if (i >= 5) throw new AppError(503, "RESTART_PENDING", "Objek gerai masih dimulai ulang. Kirim permintaan yang sama lagi sebentar lagi.")
      await new Promise((done) => setTimeout(done, 300 * 2 ** i))
    }
  }
  const matchesSnapshot = r.checksum === row.snapshot_checksum
  const to: RestoreState = r.applied ? (undoing ? "undone" : "restored") : undoing ? "restored" : "held"
  const error = !r.applied ? "RESTORE_NOT_APPLIED" : !r.provisioned ? "OBJECT_EMPTY" : undoing && !matchesSnapshot ? "UNDO_DIFFERS_FROM_SNAPSHOT" : null
  await moveRestore(env.DB, id, [row.state], to, { last_error: error })
  await audit(undoing ? "undo_done" : "restore_done", { restoreId: id, state: to, error, schemaVersion: r.schemaVersion, alarmAt: r.alarmAt }).run()
  emit("tenant.object", { outcome: error ? "restore_problem" : undoing ? "restore_undone" : "restore_applied" }, { tenantId: t.id, error, alarmAt: r.alarmAt }, { env: env.GX_ENV, severity: error ? "error" : "warn" })
  return { restoreId: id, state: to, error, schemaVersion: r.schemaVersion, alarmAt: r.alarmAt, matchesSnapshot }
}

async function release(env: Env, t: Tenant, row: RestoreRow, now: number, audit: Audit) {
  // `restored` is left out: only a repaired restore, or data that was never replaced, goes back to work.
  expectState(row, ["holding", "held", "undone", "repaired", "releasing"])
  if (row.state !== "releasing" && !(await moveRestore(env.DB, row.id, [row.state], "releasing"))) throw refuse("STATE_CHANGED")
  const r = await vaultFor(env, t.id).leaveHold(t.id, row.id, row.snapshot_checksum)
  if (!r.ok) {
    // A release that was cut off before it reached the object goes back to a step that can still be undone or repeated.
    await moveRestore(env.DB, row.id, ["releasing"], row.state !== "releasing" ? row.state : row.target_at ? "restored" : "held")
    // Nothing was restored here, so there is nothing to repair: the data moved after the snapshot.
    throw refuse(r.code === "NOT_REPAIRED" && (row.state === "held" || row.state === "undone") ? "SNAPSHOT_STALE" : r.code)
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE tenants SET status = ?1, routing_version = routing_version + 1, updated_at = ?2 WHERE id = ?3").bind(row.prior_status, now, t.id),
    env.DB.prepare("UPDATE tenant_restores SET state = 'released', released_at = ?1, updated_at = ?1 WHERE id = ?2").bind(now, row.id),
    audit("release", { restoreId: row.id, from: row.state, status: row.prior_status }),
  ])
  hostCache.clear()
  // Every invoice changed since the restored mark; the 15-minute sync alone reads only the newest pages.
  if (row.prior_status === "active") await env.FINANCE_SYNC_QUEUE.send({ tenant_id: t.id, trigger: "pending_rescan" } satisfies FinanceMessage).catch(() => undefined)
  await syncDirectory(env, t.id).catch(() => console.error("DIRECTORY_SYNC_FAILED"))
  emit("tenant.object", { outcome: "restore_released" }, { tenantId: t.id }, { env: env.GX_ENV, severity: "warn" })
  return { restoreId: row.id, state: "released" as const, status: row.prior_status }
}
