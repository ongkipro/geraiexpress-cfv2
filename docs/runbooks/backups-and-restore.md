# Runbook — Backups and restore (TASK-603, ADR-0006 §7)

Four layers:

| Layer | What | Window | Restore |
|---|---|---|---|
| D1 Time Travel | control plane (`DB`) | 30 days (Workers Paid) | `wrangler d1 time-travel restore <db> --timestamp=<ISO> --env <env>` (owner approval) |
| DO point-in-time recovery | each `GeraiVaultDO` SQLite | 30 days | in place, through `POST /internal/ops/tenant-restore` ("Restore a real gerai" below). Not supported in local development. **Off in production** until the staging drill below has passed |
| Daily R2 export | each provisioned tenant object | 35 days (`t/<tenant>/backup/<WIB day>.json.gz`) | `POST /internal/ops/backup-restore` into an empty scratch object, checksum compared |
| Second R2 bucket | daily copy of uploaded media and of the exports above | media: no expiry yet (owner decision open); exports: 35 days | `POST /internal/ops/media-restore` copies missing files back to their original key, never over an existing one |

**What these layers do not give you:**

- **No proven return to service yet.** The code for it exists and its local tests pass with a stand-in for point-in-time
  recovery. Real recovery works only on Cloudflare, so nothing below is proven until the staging drill is recorded.
- **Nothing older than 30 days goes back into a live gerai.** Daily exports on days 31 to 35 can only be opened in an
  empty `drill-*` object and read there.
- **No protection for media of the last day.** The daily export holds SQL tables only; logos, QRIS images, claim
  evidence, return photos and manifest signatures are files. A file lost before the next copy is gone.
- **No copy outside the Cloudflare account.** Both buckets are in one account. Losing the account loses both, and an
  account admin can remove the lock. D1 Time Travel and Durable Object point-in-time recovery do not depend on R2.
- **Nothing of this until the bucket exists.** In an environment without the second bucket, media and exports still exist
  once; `Sistem & Audit › Kesehatan & Relay` then shows `Cadangan Media & Ekspor` as `Perlu dicek`.

## Daily export

- Cron `*/5` from 02:00 to 06:00 WIB → `exportIfDue`: every `active`/`suspended` tenant exports itself (`exportBackup`
  RPC), four at once. A run starts no new gerai after 4 minutes; the next tick goes on, starting at another gerai. Once a
  run finds every gerai done, the day is over. Outside these hours: `POST /internal/ops/backup-export`, repeated until
  `complete` is `true` and `failed` is empty.
- One file per WIB day. It is read back from R2 against its checksum before the gerai counts as exported and before files
  older than 35 days are deleted.
- A gerai that fails or does not answer within 8 minutes stops no other: `tenant.object` `backup_failed` names it with the
  reason, the run ends as `backup_partial`, the owner gets one alert `tenant_backup_failed` (30-min dedupe), and the next
  tick tries it again.
- **Format 2** (`gx-tenant-backup/2`, `do/gerai-vault/backup/stream.ts`): gzip of JSON lines (header with DDL, tables and
  rows, last line with SHA-256 and counts), read in pieces of about 1 MB and uploaded in parts of 5 MB. A write by the gerai between two
  pieces starts the file over, at most five times, so a file is always one moment. An upload that breaks off leaves no
  object. **Format 1** (one JSON of all tables) is no longer written; its files and snapshots stay restorable.
- Size: format 1 ran out of 128 MB between 4,000 and 6,000 parcels. Format 2 took a heap of 24 MB for 50,000 parcels and
  22 s of CPU for 100,000 on a development machine, against the default limit of 30 s per call. The `backup_ok` event has
  `largestBytes` (about 1.6 MB per 1,000 parcels): near 150 MB, raise `limits.cpu_ms`. Measure again:
  `node --max-old-space-size=128 scripts/backup/measure-export.mjs <1|2> <parcels>`.
- **Rolling back** to a Worker from before format 2: it cannot open files of format 2. Do not do it while a restore is open.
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
   only reachable through the ops token. A file of format 2 is checked completely before its first row is written. A drill
   that was cut off may be repeated with the same target.
3. D1: `wrangler d1 time-travel info geraiexpress-control-<env> --timestamp=<ISO> --env <env>` and, into a scratch
   database, `wrangler d1 export geraiexpress-control-<env> --remote --env <env> --output d1.sql` +
   `wrangler d1 execute <scratch-db> --remote --file d1.sql` to prove a restorable copy (both default to `--local`
   without `--remote`).
4. Record RPO/RTO in `BUILD-LOG.md`.

## Local drill tools

- `node scripts/backup/d1-local-dump.mjs <local D1 .sqlite> <out.sql>` then `wrangler d1 execute DB --local --persist-to <scratch dir> --file <out.sql>`.
- Evidence of the first drill: `docs/evidence/TASK-603/drill.md`.

## Restore a real gerai

`POST https://owner.<apex>/internal/ops/tenant-restore` (`apps/worker/src/ops/tenant-restore.ts`). It rolls one gerai's
object back to a moment in the last 30 days, then puts back what the gerai did with the outside world after that moment.
It never creates, pays or cancels an order at Mengantar.

**Who.** The holder of `OPS_TOKEN` together with an active Super Admin: every action except `status` needs `admin` (the
email), a fresh TOTP `code`, a `reason` and the slug typed twice. A code works once, so wait for the next one (30 s)
between steps. No gerai role, API key or MCP client can reach it.

**Switch.** The var `TENANT_RESTORE` must be `on`; any other value refuses with `RESTORE_DISABLED`. It is `off` in
`env.production`. Turning it on there is a production change that needs the owner's approval, for one restore at a time,
and only after the drill below has passed. Keep it `on` until the gerai is released: the restart removes the hold inside
the object, which asks D1 for it at every start. When D1 does not answer then, a gerai is refused (`TENANT_NOT_READY`,
until the next answer) where the switch is `on`, and served where it is `off`, because no restart into older data can
happen there. So while it is `on`, a D1 outage can also refuse other gerai for a moment.

```sh
# OPS_TOKEN comes from the environment; it is never typed on the command line.
gx_restore() { curl -sS -X POST -H "authorization: Bearer $OPS_TOKEN" -H "content-type: application/json" \
  "https://owner-staging.geraiexpress.com/internal/ops/tenant-restore" -d "$1"; }
gx_restore '{"action":"status","slug":"<slug>"}'
gx_restore '{"action":"hold","slug":"<slug>","confirmSlug":"<slug>","admin":"<email>","code":"<TOTP>","reason":"<why>"}'
```

| Step | Extra fields | What it does | State after |
|---|---|---|---|
| `hold` | none | Refuses with `NOT_PROVISIONED`, before anything is suspended, when the gerai has no data yet. Suspends the gerai, stops its object (requests, alarm, webhooks, queues, outbox), writes `t/<tenant>/restore/<id>.json.gz` and reads it back against its checksum. `WORK_RUNNING` with `writes`: the data kept changing meanwhile. Repeat it when it answers `WORK_RUNNING`, `KEY_ROTATING` or `SNAPSHOT_STALE`; every repeat is in the audit log with its own admin and reason (`repeat`, `from`) | `held` |
| `restore` | `at`: ISO time with offset, such as `2026-12-25T09:30:00+07:00` (Cloudflare calls the moment approximate, so choose one clearly before the damage) | At the earliest 60 s after the hold. Refuses while a provider call runs or when the data no longer equals the snapshot. Saves the undo bookmark in D1, then restarts the object | `restored` |
| `repair` | optional `accept`: list of INV | Copies back provider calls, receipts, new INVs, scans, the current Mengantar connection and the audit log; raises the versions of the D1 copies and removes the COD risk row of a phone that no contact has any more; reads up to 40 orders back per call. Repeat until `unresolved` is empty | `restored`, then `repaired` |
| `undo` | none | Before release only: returns to the moment before the restore; `matchesSnapshot` must be `true` | `undone` |
| `release` | none | Lifts the hold, gives the gerai its earlier status and queues a finance sync. Refuses while anything is unresolved, or when the data is neither the snapshot nor a repaired restore | `released` |

From `held` or `undone`, `release` ends the procedure without a restore. `undone` also accepts another `restore`, or
another `hold` for a new snapshot. If an answer is lost, read `status` and send the next step: a restart that was cut off
is finished first, and its result is the answer.

**Reading the repair report.** `unresolved` gives a reason per INV:

| Reason | Meaning and next step |
|---|---|
| `NOT_READ_YET` | not read yet; repeat `repair` |
| `READ_FAILED` | Mengantar did not answer; repeat `repair` |
| `NO_KEY` | the gerai has no usable Mengantar key; solve that first |
| `ORDER_PENDING` | Mengantar has the order without a final answer; repeat later |
| `ORDER_NOT_FOUND` | a create was sent and no order shows; repeat later. After 24 hours it counts as never created. An INV that has its order number was deleted there: a person checks it |
| `STILL_ACTIVE` | cancelled here, active at Mengantar; a person checks it there |
| `AWB_DIFFERS` | the airway bill differs from Mengantar's; a person checks it there |
| `NO_INV_ROW` | a provider call exists without its INV; a person checks it at Mengantar |

`accept` closes an INV by hand after somebody checked it at Mengantar. It works only after `repair` has tried to read the
INV at least once (a failed read counts, so check it at Mengantar first), and is written to the audit log with its
reason. `receiptsToReview` lists INVs whose counter receipt differs between the two copies: the restored receipt stays and a person compares it with the shop. `keptRestored` counts rows per table
that changed after the restore point and stay rolled back (settings, contacts, notifications): the gerai enters those
again. The snapshot still holds them. Pre-bookings from the mini-site are kept. Customer displays are closed: the counter
opens a new one.

**Rules while a gerai is on hold**

- Do not deploy a release that changes the tenant schema: the repair refuses an object on another schema (`NOT_READY`).
- `pnpm do:migrate` skips a gerai with an open restore (`skipped (restore open)`); it is brought to the current schema by the
  restore itself or by its first request after the release. `--dry-run` still reports the schema of such a gerai. A line
  `skipped (refused by the object: …)` means the hold began during the run, or D1 did not answer the object: run it again.
- Do not rewind D1 with Time Travel: the restore row, its undo bookmark and the hold live there.
- The gerai's status cannot be changed in the Super Admin console (`RESTORE_OPEN`).
- Webhooks are refused, and Mengantar may stop repeating them. The release schedules a status and invoice read instead.
- Paket Massal steps wait in the queue as new messages, every 10 minutes, so a batch may go on up to 10 minutes after the
  release.
- `release` that answers `SNAPSHOT_STALE` means the data moved after the snapshot: repeat `hold`, then `release`.
- The snapshot is deleted 35 days after the release. It holds the same customer data as a daily export.
- There is no way past a missing or unverified snapshot. A gerai too damaged to be exported needs a code change.

## Staging drill of a real restore

Use one synthetic gerai made for this drill on staging: never `demo`, never a gerai somebody uses. Run it with staging on
the commit that is meant for production. Production stays `off` until every check below passes and `BUILD-LOG.md` has the
result. Keep `wrangler tail --env staging --format json` running into a file for the whole drill.

**Prepare**

1. Register and approve the gerai, connect it to the Mengantar sandbox, and issue two orders: INV-A (cash) and INV-B.
   Print one label. Open a shift.
2. Wait until `status` shows a non-null `object.alarmAt`. Write down `T0` (`date +%Y-%m-%dT%H:%M:%S%:z`) and that value as
   `alarm(T0)`. Wait two minutes, so nothing before `T0` shares its minute with what follows.
3. After `T0`: issue INV-C and record its payment; cancel INV-B; save INV-D with `Bayar nanti`, then record its payment; rotate the seller
   key; upload and check a Paket Massal of three rows without issuing it; change one setting (the shop's phone number).
4. Write down the number of orders in the Mengantar sandbox for this gerai, and its `shipment_index` and
   `tenant_daily_stats` rows:
   `wrangler d1 execute geraiexpress-control-staging --remote --env staging --command "SELECT slug, status, awb_number, version FROM shipment_index WHERE tenant_id = '<id>' ORDER BY slug"`.

**First restore, with an alarm waiting**

5. `hold`. Start the RTO clock. Check: the mini-site and workspace answer as suspended; a sandbox webhook is refused.
6. Directly before `restore`, read `status` and note `object.alarmAt` as `alarm(before)`. The case needs a value here: if
   the alarm already fired during the hold it is null, and the case counts as "no alarm waiting" (step 11). The last
   change of step 3 arms an alarm at most five minutes ahead, so take steps 4 to 7 within that time, or `release`,
   change a setting and `hold` again.
7. `restore` with `at` = `T0`. Note `alarmAt` from the answer as `alarm(after)`: it is read before any code can set it.
8. Compare, and write the result down:

   | `alarm(after)` | Meaning |
   |---|---|
   | equals `alarm(T0)` | the alarm is rolled back with the data |
   | equals `alarm(before)` | the alarm is left as it was |
   | null, and the tail shows `alarm_held` after `restore` | the rolled-back alarm was already due and fired at once (only if `alarm(before)` still lay ahead) |
   | null, and no `alarm_held` within five minutes | the restart or the restore removed it |

   The two values must differ, or the first two rows cannot be told apart: then write the case down as undecided.

   If it is not null, wait until that time has passed plus one minute. The tail must show `tenant.object` with
   `alarm_held` for this gerai after `restore_applied`, and no Mengantar call, no outbox delivery and no finance run.
   Any such work during the hold **fails the drill**.
9. `undo`. `matchesSnapshot` must be `true` and `error` null. Note `alarmAt` again.

**Second restore, without an alarm waiting**

10. `status` must show `object.alarmAt` null. If it does not, wait until it has fired as `alarm_held`.
11. `restore` with the same `T0`, and note `alarm(after)`. A value here, or an `alarm_held` in the tail with no
    value, can only come from the restored moment. Repeat the check of step 8. Both cases together
    answer the question that Cloudflare's documentation leaves open.
12. `repair` until `unresolved` is empty. The report must name INV-C and INV-D in `invs`, the create, pay and cancel
    calls in `providerCalls`, and both receipts in `receipts`.
13. `release`. Stop the RTO clock when the workspace opens again.

**Check after the release**

14. No duplicate order: the sandbox shows the same number of orders as in step 4, one per INV. Issue INV-E and check that
    exactly one is added.
15. INV-B is still cancelled. INV-C and INV-D have their airway bill, payment and receipt. The changed phone number is
    back to its old value, as expected.
16. The rotated key works: area search and one estimate succeed, and a sandbox webhook is accepted.
17. The alarm runs again: `status` shows a time in the future, and the tail shows a status read within 15 minutes.
18. D1 equals the object: repeat the query of step 4. Status and airway bill equal the CSV export of `Kiriman`, no version
    is lower than before, and today's `tenant_daily_stats` equals the gerai's Dashboard.
19. The Paket Massal can be issued, and each row gives one INV.
20. Record in `BUILD-LOG.md`: commit, both alarm results, RPO (`T0` minus the newest row found right after the restore) and
    RTO (step 5 to step 13), and every check that failed.

## Targets

- RPO, control plane: D1 ≤ 1 minute (Time Travel).
- RPO, tenant objects: ≤ 24 h (daily export, kept 35 days). Point-in-time recovery aims at ≤ 1 minute inside 30 days;
  the staging drill has to confirm it.
- RPO, uploaded media: about 24 h (the next copy starts at 02:30 WIB), once the second bucket exists.
- RTO: control plane ≤ 30 minutes. One tenant ≤ 15 minutes **to a verified scratch copy**. For returning a real gerai to
  service there is no target until the staging drill has measured one.
