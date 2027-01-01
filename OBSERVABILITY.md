# Observability Contract — GeraiExpress v2 (`geraiexpress-cfv2`)

Updated: 2026-12-25
Status: REQUIRED (staging and production hosts are deployed, `docs/runbooks/production-zones.md` §5.1; every probe below is mandatory)

Probe format:

```text
Probe: <name>|<url>|<expected-status>|<contains-or-TBD>|<max-latency-ms>
```

## Probes (liveness, no provider call — spec 07 §2; only `minisite-probe` reads D1)

```text
Probe: brand-health|https://geraiexpress.com/healthz|200|"ok":true|1000
Probe: app-health|https://app.geraiexpress.com/healthz|200|"ok":true|1000
Probe: owner-health|https://owner.geraiexpress.com/healthz|200|"ok":true|1000
Probe: hooks-health|https://hooks.geraiexpress.com/healthz|200|"ok":true|1000
Probe: minisite-probe|https://probe.geraimitra.com/robots.txt|200|Disallow: /lacak|1500
Probe: relay-health|https://relay.geraiexpress.com/healthz|200|"ok":true|1500
```

Run: `pnpm probes --env <local|staging|production> [--port 8787]` (exit 1 on any failure). A probe whose answer was
right but over its latency limit, or that ran into the time limit, is asked once more and prints a `RETRY` line; the
second answer counts, and a wrong status or body or a refused connection fails at once. A failure posts one alert
to `ALERT_WEBHOOK_URL` (the owner's chat incoming webhook) or prints it with `--alert-dry-run`; `--force-fail <name>`
is the synthetic-breach drill.

**When they run:** at the end of every deploy, every 10 minutes from the external prober (next section, once deployed),
and on a schedule requested for every 30 minutes from GitHub Actions (`.github/workflows/probes-production.yml`). Both
schedules run outside the app Worker, so a dead Worker, route or DNS record is still
noticed. A GitHub run alerts only when two rounds one minute apart both fail; it then repeats on every run until the
probes pass. Its webhook is the repository secret `PROBES_ALERT_WEBHOOK_URL` (owner sets it to the same channel; DEC-253
keeps the name `ALERT_WEBHOOK_URL` out of repository-level secrets). Until it is set, a failure is only a failed GitHub
run and every run shows a warning. GitHub delays or drops scheduled runs under load and disables schedules after 60 days
without repository activity. Expect a few runs per day, not 48: a `*/10` workflow in another public repository of the same
owner ran about 3 times per day (82 runs, 2026-11-25 to 2026-12-24; median gap 7 h, longest 26 h), and its first run came
9.6 h after the workflow was registered. So this is a safety net that can miss an outage of hours, not an uptime monitor;
start a check by hand with `gh workflow run probes-production.yml --ref main`.

**External prober (`infra/prober`, Worker `geraiexpress-prober`):** a small Worker of its own with a `*/10` Cron Trigger.
It bundles the probe lines above and `scripts/probes/probes-lib.mjs`, so it runs the same production probes; a changed
probe line reaches it only after `pnpm deploy:prober`.

- A probe is down when it fails twice, one minute apart. The owner gets one message when it goes down and one when it
  recovers (`probe pulih`), with no repeats in between; probes that change together share a message. A Durable Object
  remembers which failures were delivered. An undelivered message is retried on the next run; in the rare case that the
  object stops between delivery and saving, a message can arrive twice.
- The webhook is the prober's own optional secret `ALERT_WEBHOOK_URL`. Without it, every failed run is only logged
  (`alert.fired` with `outcome: "no_webhook"`) and the run still succeeds. Each probe result is a `probe.check` event in
  the prober's Workers Logs.
- Reaching the app: platform hosts are Custom Domains, which other Workers may fetch
  ([Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)); mini-sites are on a
  Worker route, which needs `global_fetch_strictly_public`
  ([fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/), error 1042 in
  [errors](https://developers.cloudflare.com/workers/observability/errors/)). The flag has no effect in local `workerd`,
  so only the first production run proves this path. Every probe sends `User-Agent: GeraiExpress-Probe/1.0`: a Worker sends
  none by itself, and [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/), on by
  default, challenges such requests.
- **What it cannot detect:** a Cloudflare-wide outage, or a failure of Workers, Cron Triggers or Durable Objects, stops the
  prober together with the app and no message is sent. It runs in the same Cloudflare account, so an account suspension or
  billing stop silences it too. It checks from inside Cloudflare's network, so it does not see a DNS registrar problem or
  an Indonesian ISP that blocks or cannot reach the hosts. An outage that starts and ends between two runs is not seen, and one
  that ends before its alert could be delivered is only in the logs. Nothing watches the prober itself: silence is not proof of
  health. The GitHub workflow stays because it runs outside Cloudflare, late as it may be; in an outage both can alert.

**Operator checks (TASK-602):** `apps/worker/src/telemetry/checks.ts` evaluates every row of the table below on the `*/5` cron from D1 and each tenant object's read-only `healthSnapshot` (≤ 200 tenants per tick); Public API outcomes are counted per tenant/minute in D1 `public_api_events` (no key or URL) and `IP_NOT_ALLOWED` alerts at once. Alert keys: `issue_reconciliation_rate`, `issue_failed_streak`, `webhook_inbox_age`, `finance_sync_age`, `bulk_batch_stuck`, `public_api_ip_not_allowed`, `partner_api_ip_not_allowed`, `partner_api_deactivated`, `partner_api_redirect`, `seller_key_rejected.*`, `seller_deactivated.*`, `public_api_auth_spike`, `public_api_issue_volume_spike`, `relay_down`, `discount_overdue`, `discount_selisih`, `mengantar_base_discount_changed` (daily, Mengantar's public base discount moved), `email_failure_rate`, `email_bounce_rate`, `hostname_quota`, `hostname_probe.*`, `hostname_active.*` and `hostname_purged.*` (a gerai domain to add to or remove from the Turnstile widget, runbook 2.1), `hostname_moved.*`, `area_search_key_missing` (`MENGANTAR_PUBLIC_READ_KEY` unset or a placeholder), `tenant_recovery`, `tenant_backup_failed`, `tenant_backup_stale`, `media_copy_failed`, `media_copy_stale`, `tenant_object_unreachable`, `check_failed` (a check itself threw; the message names the check, the error is only in the `alert.fired` log line). `issue_failed_streak` names the gerai slug and its newest refusal (journal reason, redacted; TASK-748), and every known issue outcome emits `shipment.issue` with the provider reason and `latencyMs` as attributes. `public_api_auth_spike` and `public_api_issue_volume_spike` list every gerai over the limit in one message (first three by slug with their numbers); a gerai that joins within the 30 minutes is in the next one. Drill: `POST /internal/ops/alert-drill` (OPS_TOKEN) sends one `[DRILL]` message per key (`drill.` prefix, never suppresses a real alert).

**Public API outcomes:** `ok`, `timeout`, `error` (5xx or a redirect: Mengantar's fault), `rejected` (any other 4xx:
Mengantar answered and refused the input), `unauthorized`, `forbidden`, `ip_not_allowed`, `rate_limited`. The route label is
the path without the key; a method other than GET stands in front (`POST /order`), because creating, reading and cancelling
an order share one path. The area search with the platform's own key has no gerai and is not counted.

**What the console shows** (`Sistem & Audit › Kesehatan & Relay`): the alerts of the last 7 days from `alert_state`
(`Masih terjadi` = one of `REPEATING_ALERTS` sent within the last 40 minutes; every other alert reports one event); the
Public API outcomes of the last hour and 24 hours, never as Mengantar's official status; the nightly tenant backup
(`backup_last_ok`: `count` 1 = a complete run, 0 = only the clock of the check) and whether an alert receiver is set.
`Kirim Uji Peringatan` sends one real message with key `drill.konsol`, at most once per 30 minutes, audited as
`platform.alert_test`. The outside prober keeps its own state, which the console does not read.

**Events behind the signals:** `finance.sync` (each queued run: `ok`, `error`, `refused`; runs an object starts itself after a mutation are seen through `finance_sync_age`), `webhook.inbox` (receipt: `partner_*`, `gerai_*`; apply: `applied` with `latencyMs` since receipt, `rejected`, `noop`, `apply_refused`; a queue step that throws is `queue.message`), `shipment.issue` and `email.outbox` `sent` (`latencyMs`), `tenant.object` `outbox_failed` (rows an object could not yet write to D1; it retries them). HTTP requests need no event of their own: invocation logs are on (`wrangler.jsonc`). A cron task that throws needs none either: the other `ctx.waitUntil` tasks go on, the first rejection becomes the status of the run in Cloudflare's Cron Trigger Past Events, and workerd logs each rejection with its stack (seen in a local run; Cloudflare's docs do not promise it), so a rejection is never hidden by an empty handler.

**Queue consumers:** a message whose step throws emits `queue.message` (label `queue`; attributes `attempts`, redacted
error) at `error` severity and is retried; `attempts` above the consumer's `max_retries` means Cloudflare dropped it. No
alert and no dead-letter queue: a message only points at stored state, and a lost one is repaired or watched from that
state — webhooks by the inbox alarm and `webhook_inbox_age`, finance by the next cron and `finance_sync_age`, custom domains
by the 10-min poll, Paket Massal when the batch is next read by the screen or the API, or at the 15-min finance visit (a
step without progress for 5 min is queued again), and watched by `bulk_batch_stuck`. A step that only waits (throttled, object not ready)
is retried without an event.

**Alert channel (TASK-110):** the Worker's `*/5` cron runs the operator checks in `apps/worker/src/telemetry/checks.ts`
and sends each alert once per 30 min per key (`alert_state` in D1) to the `ALERT_WEBHOOK_URL` secret; without it the
alert is only an `alert.fired` event in Workers Logs. Telemetry events are structured JSON with bounded labels and
pass `@gx/telemetry` redaction (keys in URL paths, bearer/`gx_live_` keys, phones, emails, OTPs, cookie/token/body
fields). Staging/production channel: owner provides the webhook URL and sets it with `wrangler secret put
ALERT_WEBHOOK_URL --env <env>` (owner-approved action).

**Telegram as the channel:** `ALERT_WEBHOOK_URL` also takes a Telegram bot address. `sendAlert` sees the host
`api.telegram.org` and posts `{chat_id, text}` to [`sendMessage`](https://core.telegram.org/bots/api#making-requests); any
other address gets `{text, key, severity}`.

1. In Telegram, create a bot with `@BotFather` and use it for these alerts only. Its token is a secret.
2. Send the bot one message, or add it to the group that should get the alerts: a bot cannot write first.
3. Read the chat id from `getUpdates` of that bot (`message.chat.id`; a group id is negative).
4. Run `pnpm exec wrangler secret put ALERT_WEBHOOK_URL --env <env>` and paste
   `https://api.telegram.org/bot<token>/sendMessage?chat_id=<chat id>` at its prompt, never on the command line.
5. Check with `Kirim Uji Peringatan` in `Sistem › Kesehatan`. `failed` means a wrong token or chat id, or that step 2 is missing.

The app never logs the address. Workers traces stay off (`observability.traces` in `wrangler.jsonc`): they record the
[full URL of every fetch](https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/), which holds this
token and the Mengantar seller keys, and the URL cannot be left out. Only the app
Worker knows this format: the external prober and the GitHub probes post `{text}` and need an incoming chat webhook.

**`Sudah beres` (TASK-887):** on every 15th minute the same cron reads the console's health signals (`platformHealth`) and keeps
in KV (`health:resolved:v1`) which are open and since when. One that is healthy again is listed for 7 days on Ringkasan and
`Sistem › Kesehatan`. `unknown` neither opens nor resolves a signal. When KV or a signal read fails, that run is skipped with an
`alert.fired` `check_failed` event, and the console only misses the list.

`probe` is a platform-owned synthetic tenant (reserved slug, no real data) that exists only to prove tenant routing: `/robots.txt` is answered only after the D1 host lookup (`/healthz` answers before it). Staging uses the same probes on the staging
hosts of spec 07 §7.

## Operator decisions and signals

| Decision | Signal (bounded labels; no tenant id, phone or token in metric labels) | Alert |
|---|---|---|
| Are counters able to issue shipments? | `shipment.issue` outcome rate (`issued`, `unpaid_hold`, `reconciliation_needed`, `failed`) and p95 latency, per courier | `reconciliation_needed` > 2 % of issues over 30 min, only from 10 issues over all gerai; or any `failed` streak ≥ 5 with the newest within 30 min → owner on-call |
| Are provider statuses fresh? | webhook inbox age (oldest `received` row), applied events per minute, polling floor lag per tenant bucket | oldest `received` > 15 min → alert; a refused partner delivery → `partner_webhook_rejected` (nothing is stored for it; check the secret, `docs/runbooks/production-zones.md` §1.1) |
| Is money in sync? | finance sync last success age, `Selisih Sync` and `quote_drift` counts, `provider_status_conflict` count | last sync > 60 min for any active tenant |
| Does every Paket Massal finish? | batches `checking` or `dispatching` without a settled row for 45 min (`healthSnapshot.stuckBatches`), after the 15-minute visit had two chances to queue the lost step again (spec 03 §1.3) | any such batch of an active gerai (`bulk_batch_stuck`, names the gerai; ends when the batch moves, finishes or is cancelled). `Kondisi per Gerai` shows the count |
| Is a seller key being misused? | `401/403` per tenant on Public API, issue volume vs 7-day baseline, any `403 IP_NOT_ALLOWED` on Public API (DEC-232) | any Public API `IP_NOT_ALLOWED`; `401/403` ≥ 5 times in 1 h for one gerai; issue volume > 3× baseline in 1 h, only from 20 issues in that hour; a scheduled finance sync answered `403 "Not allowed"` that the Partner key read-back did not repair (unchanged key, terminal refusal, or BYOK) → `seller_key_rejected.<tenant>` (spec 10 §4.3, at most one read-back per tenant per 6 h) |
| Is the Partner relay usable? | relay `/healthz`, Partner call outcome by route, `409 relay_duplicate`, `403 IP_NOT_ALLOWED`, `403 PARTNER_DEACTIVATED` | any 3xx on a Partner route (alert key `partner_api_redirect`: `MENGANTAR_PARTNER_ORIGIN` no longer names the serving host, spec 10 §5); any `UNAUTHORIZED` or `INVALID_TIMESTAMP` (`partner_api_unauthorized`), `IP_NOT_ALLOWED`, `PARTNER_DEACTIVATED` (alert key `partner_api_deactivated`, sent from `mengantar/factory.ts`), or relay down 5 min |
| Are discounts applied at Mengantar? | rules by `verification_state` (`belum_diterapkan`, `sesuai`, `selisih`) and age (DEC-230) | `belum_diterapkan` older than 2 × `apply_sla_minutes` (default 2 h) becomes `selisih`; each verifier run sends at most one `discount_selisih` for all connected, active gerai with a new gap (never an extra promo or an own account) → Super Admin |
| Can people sign up and log in? | `email_outbox` sent/failed/expired counts, delivery latency, OTP verify success rate | failed or expired > 5 % per hour, only from 20 finished emails; below that, 3 or more failed or expired and none sent within the hour (both `email_failure_rate`); bounce > 5 % per day, only from 20 sent or bounced emails (spec 12 §7) |
| Is someone guessing sign-in codes? | `auth.code` outcomes (`sent`, `not_eligible`, `limited`, `wrong`, `locked`, `verified`; no address, no code); wrong tries per hour and per day from D1 `login_codes` | 30 wrong tries in 60 min or 150 in 24 h over all addresses (`login_code_guessing`); right codes do not count. One address stops at 10 a day, so 30 an hour is at least three addresses at their limit and 150 a day is a slow campaign over at least 15. The limits per address already hold (spec 05 §2.1); look at the request source in Cloudflare |
| Does every button of the gerai workspace work? | D1 `action_failures`: route or page, cause (`rusak` ours, `layanan` a service behind us, `ditolak` a refusal) and code per gerai and WIB day, 30 days; `Pengawasan` › `Tombol Bermasalah`. No input, INV, user or message | `rusak` at least 3 times today, the newest within 30 min → alert `action_broken` |
| Are custom domains healthy? | hostnames by state, quota `used/allocated`, probe failures (`hostname.lifecycle` events; D1 `custom_hostname_quota`, `tenant_hostnames.probe_failures`) | quota ≥ 80 % (`hostname_quota`, daily 02:00 WIB); an active host fails its probe 3 polls in a row (`hostname_probe.<host>`, 10-min poll); an active host stops pointing here (`hostname_moved.<host>`) |
| Is there a second copy of media and exports? | `tenant.object` `media_copy_ok`/`media_copy_partial`/`media_copy_failed` (counts only), `Cadangan Media & Ekspor` card in `Sistem & Audit` | a file or a listing fails (`media_copy_failed`); no complete copy for 26 h, also without a binding (`media_copy_stale`) |
| Is a tenant object unhealthy? | DO RPC error rate and `overloaded` errors, tenants in `recovery`, daily backup outcome (`tenant.object` `backup_ok`/`backup_partial`/`backup_running` with the largest file size, and `backup_failed` per gerai with its reason), restore of a gerai (`tenant.object` `restore_held`/`restore_applied`/`restore_undone`/`restore_problem`/`restore_released`, and `alarm_held` for each alarm that fired during the hold), rows not yet written to D1 (`tenant.object` `outbox_failed`) | any tenant in `recovery`; an active object that does not answer `healthSnapshot` twice in one tick (`tenant_object_unreachable`); any daily export failure (`tenant_backup_failed`); no complete daily export for 26 h (`tenant_backup_stale`) |

Telemetry is diagnostic and may be sampled; it is never the audit trail (`audit_logs` in D1 and the tenant object are).
Never log credentials, cookies, OTPs, reset links, raw webhook bodies or full phone numbers.

## SLO targets (pilot, revisit after 30 days of data)

| SLI | Target |
|---|---|
| Counter issue success (issued or unpaid_hold) / attempts, excluding provider-declared outages | 99 % per 7 days |
| Webhook-to-status freshness: events applied within 5 min of receipt | 99 % |
| OTP email delivered within 60 s | 95 % |

## Runbook

```text
### app-health / brand-health / owner-health / hooks-health
- Symptom and impact: host down → counters cannot work (app) or statuses stop (hooks).
- Check: probe URL; Cloudflare Workers dashboard errors; `wrangler deployments list`.
- Mitigation: if the last deploy is the cause, roll back.
- Rollback: RELEASE.md Rollback-Command (expand-only migrations → no schema rollback).
- Escalation: owner; Cloudflare status page.

### minisite-probe
- Symptom: tenant routing broken for mini-sites.
- Check: D1 `tenant_hostnames` row for `probe.geraimitra.com`; Worker route `*/*` on `geraimitra.com`; spec 11 §3.
- Mitigation: restore route; bump `routing_version`.

### relay-health / IP_NOT_ALLOWED
- Symptom: Partner onboarding fails; Public API unaffected.
- Check: relay container logs (Coolify); egress IPv4 equals the allowlisted address (spec 10 §6).
- Mitigation: restart container; never auto-retry `api-key/regenerate`.
- Escalation: Mengantar partner contact for allowlist changes.

### webhook inbox stale
- Check: oldest `received` row per tenant; Queue backlog; consumer errors.
- Mitigation: the inbox alarm re-enqueues after 10 min; polling floor keeps statuses moving meanwhile.
```

### Alert keys

One row per key of `ALERT_KEYS`; a test fails when a key has no complete row. Console names are pages of the Super Admin
console. "Owner" means that the step needs the owner's approval (AGENTS.md, WORKFLOW §8).

| Alert key | Check | Mitigation | Escalation |
|---|---|---|---|
| `issue_reconciliation_rate` | `Pengawasan`: which gerai and courier; `shipment.issue` events; Mengantar order list | Nothing by hand on the parcel: the gerai object reads an unknown outcome back and settles it under the same key (ADR-0004). The counter waits for that result and does not make the parcel a second time | Mengantar when its order API answers late or with 5xx |
| `issue_failed_streak` | The refusal in the message; `Kondisi per Gerai`; seller status in the gerai's detail page | By refusal: `Ambil Ulang API Key` for a refused key; the gerai corrects its address or balance | Mengantar for a restricted seller account |
| `webhook_inbox_age` | `Kondisi per Gerai`; `webhook.inbox` and `queue.message` events; backlog of `gx-mengantar-webhooks` | The inbox alarm queues waiting rows again and the polling floor keeps statuses moving; fix a consumer error with a new deploy (Owner) | Cloudflare status when the queue does not deliver |
| `finance_sync_age` | `Kondisi per Gerai`; `finance.sync` events (`error`, `refused`) | The cron queues every connected gerai each 15 min; `Sinkronkan Keuangan Semua Gerai` in `Pengawasan`, or `Sinkron & Periksa Ulang` for one gerai | Mengantar when its finance routes keep failing |
| `bulk_batch_stuck` | `Kondisi per Gerai`; `queue.message` of `gx-bulk`; the gerai's Mengantar connection | The 15-min finance visit queues a lost step again; the gerai opens the batch, or cancels it | Developer when the batch still stands after the connection works |
| `public_api_ip_not_allowed` | Route in the message; `API Mengantar` in `Sistem & Audit` | None in the app: that route may have to go through the relay (spec 10 §6), which is a code change | Mengantar partner contact, then the owner |
| `partner_api_ip_not_allowed` | Egress IPv4 of the relay against the allowlist (spec 10 §6) | Restore the reserved IPv4 (`docs/runbooks/partner-relay-production.md` §1) | Mengantar partner contact for the allowlist |
| `partner_api_unauthorized` | Code in the message: `UNAUTHORIZED` = Partner ID or secret, `INVALID_TIMESTAMP` = clock of the server | Correct the value in `Integrasi Mengantar`, then `Uji Koneksi Partner API` (Owner) | Mengantar partner contact for a new secret |
| `partner_api_deactivated` | `Uji Koneksi Partner API` in `Integrasi Mengantar` | None in the app; connected gerai keep shipping, new registrations wait | Mengantar partner contact at once |
| `partner_api_redirect` | HTTP status in the message; which host Mengantar serves the Partner API from | Set `MENGANTAR_PARTNER_ORIGIN` on the relay to that host (spec 10 §5) (Owner) | Mengantar partner contact |
| `partner_webhook_rejected` | `webhook.inbox` `partner_bad_signature` or `partner_wrong_environment` | Correct `MENGANTAR_PARTNER_WEBHOOK_SECRET` (`docs/runbooks/production-zones.md` §1.1) (Owner); nothing is stored for a refused delivery, polling brings the statuses | Mengantar partner contact to compare the secret and environment |
| `seller_key_rejected.*` | Gerai detail page: seller status and last code | The key was already read back once; `Ambil Ulang API Key` after Mengantar lifts a restriction; a gerai with its own key (BYOK) enters the new one | Mengantar for the seller account |
| `seller_deactivated.*` | Gerai detail page: `Verifikasi Mengantar` | None in the app: new parcels of that gerai are refused. After Mengantar restores the account, `Ambil Ulang API Key` | Mengantar for the seller account |
| `public_api_auth_spike` | Gerai in the message; `API Mengantar`: `401/403` per route | `Ambil Ulang API Key`; `Rotasi Kunci Seller` when the key may be known to others (Owner) | Mengantar when a fresh key is refused too |
| `public_api_issue_volume_spike` | Ask the gerai whether the volume is real (a promotion, a large Paket Massal); its API keys | If it is not: revoke the gerai's API keys, then `Rotasi Kunci Seller` (Owner) | Owner, for suspending the gerai |
| `relay_down` | Relay `/healthz`; container logs in Coolify | Restart the container or redeploy the previous image (`docs/runbooks/partner-relay-production.md` §6) (Owner); counters keep working | Host provider of the relay |
| `area_search_key_missing` | Worker secret `MENGANTAR_PUBLIC_READ_KEY` is set and is not a placeholder | `wrangler secret put MENGANTAR_PUBLIC_READ_KEY --env <env>` (Owner) | Mengantar for a valid key |
| `discount_overdue` | `Tarif › Permintaan`: age per gerai | Ask Mengantar to apply the request, then `Verifikasi Ulang` | Mengantar partner contact |
| `discount_selisih` | `Tarif › Permintaan`: wanted and observed rate | Ask Mengantar to correct it, or take over the observed rate with `Tarik dari Mengantar` | Mengantar partner contact |
| `mengantar_base_discount_changed` | Old and new rate in the message, and in `Tarif › Kebijakan Diskon` | Review `Tarif › Kebijakan Diskon`; no price changes by itself | Owner, for a new policy |
| `email_failure_rate` | `Email` in `Sistem & Audit`: error codes; Email Sending status and DNS records of the domain | The outbox retries until an email expires; correct DNS or the binding (`docs/runbooks/email-deliverability.md`) (Owner). People then ask for a new code | Cloudflare support for Email Sending |
| `email_bounce_rate` | `Email` in `Sistem & Audit`: `E_DELIVERY_FAILED`; one wrong address or many domains | Bounced addresses are suppressed by themselves; correct SPF, DKIM and DMARC when many domains refuse (Owner) | Cloudflare support for sender reputation |
| `login_code_guessing` | `auth.code` events; request source in Cloudflare | The limits per address already hold; add a WAF rule for the source (Owner) | Owner |
| `action_broken` | `Pengawasan` › `Tombol Bermasalah` › `Rusak`: which button or page, which gerai; the same minute in Workers Logs (`APP_API_ERROR`) | Repeat the action on staging; release a fix or go back to the version before | Owner, when counters cannot issue or print |
| `hostname_quota` | `Gerai › Domain Mitra`: used against allocated, domains that are no longer used | The daily reaper releases hosts that stayed unfinished, failed or moved for 7 days; raise the allocation (Owner, billed per host) | Cloudflare for a higher limit |
| `hostname_probe.*` | DNS of the host; its state in `Gerai › Domain Mitra` | The gerai repairs its DNS record; the next 10-min poll checks again. The `geraimitra.com` address keeps working | Cloudflare when DNS is right and the host still fails |
| `hostname_active.*` | The host opens and shows the gerai | Add it to the Turnstile widget (`docs/runbooks/production-zones.md` §2.1) (Owner) | Owner, when the widget's hostname limit is reached |
| `hostname_moved.*` | DNS of the host: where it points now | The gerai points it back, or removes the domain in its settings | Owner, when the gerai says it changed nothing |
| `hostname_purged.*` | The host is gone from `Gerai › Domain Mitra` | Delete it from the Turnstile widget (`docs/runbooks/production-zones.md` §2.1) (Owner) | Owner |
| `tenant_recovery` | D1 `tenant_schema_versions` and `last_error`; that gerai answers 503 | Correct the migration, deploy, then `pnpm do:migrate --env <env>` (Owner). Never roll the Worker back over a tenant migration (WORKFLOW §8) | Developer at once |
| `tenant_backup_failed` | `tenant.object` `backup_failed`: gerai and reason | Tried again every 5 min until 06:00 WIB; after that `POST /internal/ops/backup-export` until `complete` (`docs/runbooks/backups-and-restore.md`) (Owner) | Developer when the same gerai fails again |
| `tenant_backup_stale` | Cron Trigger past events; `tenant.object` `backup_*` | `POST /internal/ops/backup-export` until `complete` and `failed` is empty (Owner) | Cloudflare status when the cron does not fire |
| `media_copy_failed` | `tenant.object` `media_copy_failed`; the second bucket exists and answers | Tried again every 5 min; correct the bucket or its binding (Owner) | Cloudflare status for R2 |
| `media_copy_stale` | `Cadangan Media & Ekspor` in `Sistem & Audit`; binding `MEDIA_BACKUP` | `POST /internal/ops/media-copy` until `complete` (Owner) | Cloudflare status for R2 |
| `tenant_object_unreachable` | Gerai ids in the message; Workers Logs of `GeraiVaultDO` (`overloaded`, exceptions) | The next check reads it again; a fault in the last deploy is fixed forward or rolled back (WORKFLOW §8) (Owner) | Cloudflare status for Durable Objects |
| `check_failed` | Check name in the message; `alert.fired` log line with `check_failed` for the error | Until it is fixed, look by hand at what that check watches (`Kondisi per Gerai`, `Sinyal`); fix the check and deploy (Owner) | Developer |

After user-visible downtime, data loss, or a manual rollback, add a short blameless note to `BUILD-LOG.md`: impact,
cause, fix, and the check that now catches it.
