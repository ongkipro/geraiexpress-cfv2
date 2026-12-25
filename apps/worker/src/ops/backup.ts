// Ops endpoints for backups (TASK-603, owner host, Bearer OPS_TOKEN): `POST /internal/ops/backup-export` runs the
// daily export now (drill / before a release; repeat until `complete` and nothing in `failed`),
// `POST /internal/ops/backup-restore` restores one backup into an EMPTY scratch object and returns both checksums. A
// scratch object is never routed by any host. `POST /internal/ops/media-copy`
// runs one batch of the daily copy to the second bucket; `POST /internal/ops/media-restore` copies missing files back.
import { timingSafeEqualStr } from "../crypto"
import { exportAll, restoreInto } from "../cron/backup"
import { copyToBackup, restoreFromBackup, type CopyReport } from "../cron/media-backup"
import { fail, ok } from "../http/envelope"

export async function authorized(request: Request, env: Env): Promise<boolean> {
  const auth = request.headers.get("authorization") ?? ""
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : ""
  return !!token && !!env.OPS_TOKEN && (await timingSafeEqualStr(token, env.OPS_TOKEN))
}

const copyAnswer = (r: CopyReport | null) => (r ? ok(r) : fail(409, "BACKUP_BUCKET_MISSING", "Bucket cadangan belum terpasang di lingkungan ini."))

/** `prefix` is one original key, `t/<tenant>/…` or `t/` for everything; existing files are left as they are. */
async function mediaRestore(env: Env, prefix: string): Promise<Response> {
  // The slash after the tenant is required, so one gerai's prefix never matches another id that starts the same.
  if (!/^t\/([A-Za-z0-9_-]+\/[A-Za-z0-9._/-]*)?$/.test(prefix)) return fail(422, "INVALID_PREFIX", "Awalan harus t/<id gerai>/ atau kunci berkas lengkap.")
  let r: CopyReport | null
  try {
    r = await restoreFromBackup(env, prefix)
  } catch {
    return fail(503, "BACKUP_BUCKET_UNREACHABLE", "Bucket cadangan tidak bisa dibuka. Pastikan bucket sudah dibuat, lalu coba lagi.")
  }
  if (r && r.complete && r.copied + r.existing === 0) return fail(404, "NOT_IN_BACKUP", "Tidak ada berkas dengan awalan itu di bucket cadangan.")
  return copyAnswer(r)
}

export async function handleBackupOps(request: Request, env: Env, path: string): Promise<Response> {
  if (!(await authorized(request, env))) return fail(401, "UNAUTHORIZED", "Akses ditolak.")
  if (path === "/internal/ops/backup-export") return ok(await exportAll(env, Date.now()))
  if (path === "/internal/ops/media-copy") return copyAnswer(await copyToBackup(env, Date.now()))
  const b = (await request.json().catch(() => ({}))) as { key?: unknown; target?: unknown; prefix?: unknown }
  if (path === "/internal/ops/media-restore") return mediaRestore(env, typeof b.prefix === "string" ? b.prefix : "")
  const key = typeof b.key === "string" ? b.key : ""
  const target = typeof b.target === "string" ? b.target : ""
  // Scratch names are namespaced so they can never equal a real tenant id (UUID or seeded ids).
  if (!/^drill-[a-z0-9-]{3,80}$/.test(target)) return fail(422, "INVALID_TARGET", "Target harus diawali drill- (huruf kecil, angka, tanda hubung).")
  try {
    return ok(await restoreInto(env, key, target))
  } catch (e) {
    return fail(409, "RESTORE_REFUSED", `Pemulihan ditolak: ${e instanceof Error ? e.message : "alasan tidak diketahui"}.`)
  }
}
