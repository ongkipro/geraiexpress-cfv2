// Second copy of R2 media and gerai exports (owner decision 2026-12-25): objects of `BUCKET` that are missing in
// `MEDIA_BACKUP` are copied there once a day. `t/<tenant>/…` media goes to `media/t/…`, the daily exports to
// `exports/t/…`, so exports can expire on their own (docs/runbooks/backups-and-restore.md). This module never deletes
// from the backup bucket and never overwrites an object in either bucket. A missing binding or bucket never throws into
// a request: the ops view and the alerts say so.
import { emit } from "@gx/telemetry"
import { sendAlert } from "../../telemetry/alerts"
import { BACKUP_MAX_AGE_MS, MEDIA_COPY_LAST_OK } from "../../telemetry/checks"
import { wibDay } from "@gx/domain/period"
import { BACKUP_KEEP_DAYS } from "../../do/gerai-vault/backup"

/** Copies per run: at most three R2 calls each, far below the 10,000 subrequests of one invocation. */
export const COPY_BATCH = 500
/** Shorter than the five-minute cron, so two scheduled runs do not overlap. */
const RUN_MS = 4 * 60_000
const DAY = 86_400_000
/** 02:30 WIB: the exports start at 02:00 WIB. One written after the day's last copy is copied the next day. */
const START_MS = 19.5 * 3600_000

export interface CopyReport { copied: number; existing: number; failed: number; complete: boolean }
interface Budget { left: number; until: number }

/** The generated type assumes every binding exists; an environment deployed without it must keep working. */
const backupBucket = (env: Env) => env.MEDIA_BACKUP as R2Bucket | undefined
const exportDay = (key: string) => /^t\/[^/]+\/backup\/(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(key)?.[1] ?? null
/** Gerai data, not media: exports have their own expiring copy; a pre-restore snapshot must not outlive its 35 days. */
const isGeraiData = (key: string) => /^t\/[^/]+\/(?:backup|restore)\//.test(key)
const newBudget = (limit: number): Budget => ({ left: limit, until: Date.now() + RUN_MS })
const newReport = (): CopyReport => ({ copied: 0, existing: 0, failed: 0, complete: true })

async function* walk(bucket: R2Bucket, prefix: string): AsyncGenerator<string> {
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix, cursor })
    for (const o of page.objects) yield o.key
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
}

/** True when stored, false when there was nothing to do (source gone, or the target key already exists). */
async function copyOne(from: R2Bucket, source: string, to: R2Bucket, target: string): Promise<boolean> {
  const obj = await from.get(source)
  if (!obj) return false
  try {
    const put = await to.put(target, obj.body, {
      // Create only: an existing object is never replaced, also when two runs meet.
      onlyIf: new Headers({ "If-None-Match": "*" }),
      httpMetadata: obj.httpMetadata,
      customMetadata: obj.customMetadata,
      // R2 refuses the write when the bytes do not match the source.
      ...(obj.checksums.md5 ? { md5: obj.checksums.md5 } : {}),
    })
    return put !== null
  } catch (e) {
    // A bucket lock is checked before `If-None-Match`: an existing locked key fails with an error instead of null.
    if (await to.head(target)) return false
    throw e
  }
}

/**
 * Copies objects under `from/<fromBase><prefix>` that are missing at `to/<toBase><prefix>`. Both listings are in key
 * order, so they are merged page by page and nothing but the current pages is held in memory.
 * lazy: every run lists both buckets from the start (one list call per 1,000 objects); store a cursor when a listing
 * alone no longer fits one run (millions of objects).
 */
async function copyMissing(from: R2Bucket, fromBase: string, to: R2Bucket, toBase: string, prefix: string, wanted: (key: string) => boolean, budget: Budget, report: CopyReport): Promise<void> {
  const present = walk(to, toBase + prefix)
  let next = await present.next()
  for await (const source of walk(from, fromBase + prefix)) {
    const key = source.slice(fromBase.length)
    if (!wanted(key)) continue
    while (!next.done && next.value.slice(toBase.length) < key) next = await present.next()
    if (!next.done && next.value.slice(toBase.length) === key) {
      report.existing++
      continue
    }
    if (budget.left <= 0 || Date.now() >= budget.until) {
      report.complete = false
      return
    }
    budget.left--
    try {
      if (await copyOne(from, source, to, toBase + key)) report.copied++
    } catch {
      // One bad object never stops the others; the run stays incomplete and is tried again.
      report.failed++
      report.complete = false
    }
  }
}

/** One bounded batch of the daily copy. `null` = no backup bucket is bound. */
export async function copyToBackup(env: Env, now: number, limit = COPY_BATCH): Promise<CopyReport | null> {
  const backup = backupBucket(env)
  if (!backup) return null
  const budget = newBudget(limit)
  const report = newReport()
  // An export that is about to expire in the backup is not copied again (an ended gerai keeps its old exports).
  const oldest = wibDay(now - (BACKUP_KEEP_DAYS - 1) * DAY)
  try {
    await copyMissing(env.BUCKET, "", backup, "exports/", "t/", (k) => (exportDay(k) ?? "") >= oldest, budget, report)
    await copyMissing(env.BUCKET, "", backup, "media/", "t/", (k) => !isGeraiData(k), budget, report)
  } catch {
    // Listing failed: the bucket does not exist or does not answer.
    report.failed++
    report.complete = false
  }
  const outcome = report.failed ? "media_copy_failed" : report.complete ? "media_copy_ok" : "media_copy_partial"
  emit("tenant.object", { outcome }, { copied: report.copied, existing: report.existing, failed: report.failed }, { env: env.GX_ENV, severity: report.failed ? "error" : "info", now })
  if (report.failed) await sendAlert(env, { key: "media_copy_failed", severity: "error", text: `Salinan harian media dan ekspor gagal untuk ${report.failed} berkas atau daftar berkas. Dicoba lagi tiap 5 menit. Periksa bucket cadangan dan log tenant.object.` }, now)
  // count = 1 marks a real complete run; the check that starts the clock writes 0.
  if (report.complete) await env.DB.prepare("INSERT INTO alert_state (alert_key, last_sent_at, count) VALUES (?1, ?2, 1) ON CONFLICT(alert_key) DO UPDATE SET last_sent_at = excluded.last_sent_at, count = 1").bind(MEDIA_COPY_LAST_OK, now).run()
  return report
}

const lastOk = (env: Env) => env.DB.prepare("SELECT last_sent_at, count FROM alert_state WHERE alert_key = ?").bind(MEDIA_COPY_LAST_OK).first<{ last_sent_at: number; count: number }>()

/** Every five minutes: runs a batch until today's copy (from 02:30 WIB) is complete, then only reads the marker. */
export async function copyIfDue(env: Env, now: number, limit = COPY_BATCH): Promise<CopyReport | null> {
  if (!backupBucket(env)) return null
  const last = await lastOk(env)
  const start = Math.floor((now - START_MS) / DAY) * DAY + START_MS
  if (last?.count && last.last_sent_at >= start) return null
  return copyToBackup(env, now, limit)
}

/** Copies missing objects under `prefix` (or one full key) back to their original keys. `null` = no backup bucket. */
export async function restoreFromBackup(env: Env, prefix: string, limit = COPY_BATCH): Promise<CopyReport | null> {
  const backup = backupBucket(env)
  if (!backup) return null
  const budget = newBudget(limit)
  const report = newReport()
  for (const base of ["exports/", "media/"]) await copyMissing(backup, base, env.BUCKET, "", prefix, () => true, budget, report)
  emit("tenant.object", { outcome: "media_restore" }, { copied: report.copied, existing: report.existing, failed: report.failed }, { env: env.GX_ENV, severity: report.failed ? "error" : "info", now: Date.now() })
  return report
}

/** Signal card of `Kesehatan & Relay`. */
export async function mediaCopySignal(env: Env, now: number): Promise<{ state: "healthy" | "degraded" | "unknown"; detail: string; lastAt: number | null }> {
  const backup = backupBucket(env)
  if (!backup) return { state: "degraded", detail: "Bucket cadangan belum terpasang. Media dan ekspor hanya tersimpan di satu bucket.", lastAt: null }
  const [reachable, last, failed] = await Promise.all([
    // A missing key answers null; a missing bucket throws.
    backup.head("media/").then(() => true, () => false),
    lastOk(env),
    env.DB.prepare("SELECT last_sent_at FROM alert_state WHERE alert_key = 'media_copy_failed'").first<{ last_sent_at: number }>(),
  ])
  const lastAt = last?.count ? last.last_sent_at : null
  if (!reachable) return { state: "degraded", detail: "Bucket cadangan tidak bisa dibuka. Pastikan bucket sudah dibuat.", lastAt }
  if (last && now - last.last_sent_at > BACKUP_MAX_AGE_MS) return { state: "degraded", detail: "Belum ada salinan lengkap dalam 26 jam terakhir.", lastAt }
  if (failed && failed.last_sent_at > (lastAt ?? 0)) return { state: "degraded", detail: "Sebagian berkas gagal disalin. Dicoba lagi tiap 5 menit.", lastAt }
  if (!lastAt) return { state: "unknown", detail: "Belum ada salinan yang lengkap.", lastAt }
  return { state: "healthy", detail: "Media dan ekspor sudah disalin ke bucket cadangan.", lastAt }
}
