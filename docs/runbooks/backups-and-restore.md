# Runbook — Backups and restore (TASK-603, ADR-0006 §7)

Four layers:

| Layer | What | Window | Restore |
|---|---|---|---|
| D1 Time Travel | control plane (`DB`) | 30 days (Workers Paid) | `wrangler d1 time-travel restore <db> --timestamp=<ISO> --env <env>` (owner approval) |
| DO point-in-time recovery | each `GeraiVaultDO` SQLite | 30 days | in-object `await getBookmarkForTime(t)` → `await onNextSessionRestoreBookmark(b)` (returns an undo bookmark — record it) → `ctx.abort()`. Not supported in local development; no RPC exposes it yet (adding one is an R4 change with owner approval, used only after the R2 path is ruled out) |
| Daily R2 export | each provisioned tenant object | 35 days (`t/<tenant>/backup/<WIB day>.json.gz`) | `POST /internal/ops/backup-restore` into an empty scratch object, checksum compared |
| Second R2 bucket | daily copy of uploaded media and of the exports above | media: no expiry yet (owner decision open); exports: 35 days | `POST /internal/ops/media-restore` copies missing files back to their original key, never over an existing one |

**What these layers do not give you:**

- **No return to service for a real gerai.** Every restore path in the code accepts only an empty `drill-*` object that
  no host routes to. A damaged gerai's rows can be recovered and checked there, but putting them back into the live
  object needs new code (the R4 change above), reviewed and deployed during the incident.
- **No protection for media of the last day.** The daily export holds SQL tables only; logos, QRIS images, claim
  evidence, return photos and manifest signatures are files. A file lost before the next copy is gone.
- **No copy outside the Cloudflare account.** Both buckets are in one account. Losing the account loses both, and an
  account admin can remove the lock. D1 Time Travel and Durable Object point-in-time recovery do not depend on R2.
- **Nothing of this until the bucket exists.** In an environment without the second bucket, media and exports still exist
  once; `Sistem & Audit › Kesehatan & Relay` then shows `Cadangan Media & Ekspor` as `Perlu dicek`.

## Daily export

- Cron `0 19 * * *` (02:00 WIB) → `exportAll`: every `active`/`suspended` tenant whose schema is `ok` exports itself
  (`exportBackup` RPC): gzip JSON of every table + DDL, R2 metadata `checksum` (SHA-256 of sorted content).
- Idempotent per WIB day; files older than 35 days are deleted by the next export.
- Any failure → one owner alert `tenant_backup_failed` (30-min dedupe) and a `tenant.object` event `backup_partial`.
- No complete run (every gerai exported) for 26 h, for example because the cron did not fire → `tenant_backup_stale`.

## Second copy of media and exports

- Buckets: `geraiexpress-media-<env>` (binding `BUCKET`) → `geraiexpress-media-backup-<env>` (binding `MEDIA_BACKUP`),
  private, Standard storage. `t/<tenant>/<purpose>/…` is stored as `media/t/…`, `t/<tenant>/backup/…` as `exports/t/…`.
- From 02:30 WIB, after the export job, the `*/5` cron copies what is missing: at most 500 files or 4 minutes per tick,
  every tick until one run finds nothing missing, then not again until the next day. R2 checks each file's MD5 on write.
- The Worker has no code that deletes from the second bucket, and every write there is create-only (`If-None-Match: *`).
- A file or a listing that fails → `media_copy_failed` (30-min dedupe), retried on the next tick; the other files go on.
  No complete copy for 26 h → `media_copy_stale`, also when the binding or the bucket is missing. The rest of the app does
  not depend on this bucket.
- Run it now (one batch; repeat until `complete` is `true`):
  `curl -X POST -H "authorization: Bearer $OPS_TOKEN" https://owner.<apex>/internal/ops/media-copy`

### Create the bucket (once per environment, before the first deploy with the binding)

Creating the production bucket needs the owner's approval. Order matters: the deploy scripts pass
`--no-experimental-provision`, so a deploy with a missing bucket fails instead of creating one without a location or lock.
For the same reason never run a bare `wrangler deploy --env <env>`. The failure comes after the D1 control migrations step;
the previous Worker keeps serving. Create the bucket, then run the same deploy again.

```sh
pnpm exec wrangler r2 bucket create geraiexpress-media-backup-<env> --location apac
pnpm exec wrangler r2 bucket lock add geraiexpress-media-backup-<env> media-35d media/ --retention-days 35
pnpm exec wrangler r2 bucket lock add geraiexpress-media-backup-<env> exports-35d exports/ --retention-days 35
pnpm exec wrangler r2 bucket lifecycle add geraiexpress-media-backup-<env> exports-expire-35d exports/ --expire-days 35
pnpm exec wrangler r2 bucket lock list geraiexpress-media-backup-<env>
pnpm exec wrangler r2 bucket lifecycle list geraiexpress-media-backup-<env>
```

A lock blocks deletion and overwriting for 35 days from the copy and wins over a lifecycle rule
(https://developers.cloudflare.com/r2/buckets/bucket-locks/). A request to delete someone's photo can therefore take up to
35 days from the copy date in this bucket, and needs a manual delete there. Leave public access (`r2.dev`, custom domain)
off: the bucket holds photos and signatures.

### Restore lost files

1. `curl -X POST -H "authorization: Bearer $OPS_TOKEN" https://owner.<apex>/internal/ops/media-restore \
   -d '{"prefix":"t/<tenant>/"}'` — `prefix` is one full original key, one gerai (`t/<tenant>/`) or everything (`t/`).
2. Answer: `{ copied, existing, failed, complete }`. Repeat while `complete` is `false`. `existing` files were left as they
   are: a damaged file that still exists is not replaced; check it by hand first.
3. A file that was deleted on purpose (a deletion request) comes back too while its copy still exists. Delete it again after a
   restore of a whole gerai or of everything.
4. `404 NOT_IN_BACKUP`: nothing with that prefix was ever copied. A lost daily export comes back the same way; then use the
   restore drill below.

Staging check after the first deploy: upload a test photo, run `media-copy`, save the file's SHA-256, delete the original
(`wrangler r2 object delete geraiexpress-media-staging/<key> --remote`), run `media-restore`, compare the SHA-256, and run
`media-copy` again (`copied` must be 0).

## Restore drill (before the first production release, then quarterly)

1. Pick a tenant and a day: `t/<tenant>/backup/<YYYY-MM-DD>.json.gz` (R2 `geraiexpress-media-<env>`).
2. `curl -X POST -H "authorization: Bearer $OPS_TOKEN" https://owner.<apex>/internal/ops/backup-restore \
   -d '{"key":"t/<tenant>/backup/<day>.json.gz","target":"drill-<tenant>-<yyyymmdd>"}'`
   → `{ rows, sourceChecksum, restoredChecksum }`; they must be equal. The target must be a fresh name (an object that
   has tables is refused); the scratch object keeps the source tenant identity, is never routed by any host, and is
   only reachable through the ops token.
3. D1: `wrangler d1 time-travel info geraiexpress-control-<env> --timestamp=<ISO> --env <env>` and, into a scratch
   database, `wrangler d1 export geraiexpress-control-<env> --remote --env <env> --output d1.sql` +
   `wrangler d1 execute <scratch-db> --remote --file d1.sql` to prove a restorable copy (both default to `--local`
   without `--remote`).
4. Record RPO/RTO in `BUILD-LOG.md`.

## Local drill tools

- `node scripts/backup/d1-local-dump.mjs <local D1 .sqlite> <out.sql>` then `wrangler d1 execute DB --local --persist-to <scratch dir> --file <out.sql>`.
- Evidence of the first drill: `docs/evidence/TASK-603/drill.md`.

## Targets

- RPO, control plane: D1 ≤ 1 minute (Time Travel).
- RPO, tenant objects: ≤ 24 h (daily export, kept 35 days). Point-in-time recovery could reach ≤ 1 minute inside 30 days,
  but only once an RPC exposes it.
- RPO, uploaded media: about 24 h (the next copy starts at 02:30 WIB), once the second bucket exists.
- RTO: control plane ≤ 30 minutes. One tenant ≤ 15 minutes **to a verified scratch copy only**; there is no RTO for
  returning a real gerai to service until the restore RPC exists.
