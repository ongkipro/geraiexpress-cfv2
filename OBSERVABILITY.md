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

Run: `pnpm probes --env <local|staging|production> [--port 8787]` (exit 1 on any failure). A failure posts one alert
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

**Operator checks (TASK-602):** `apps/worker/src/telemetry/checks.ts` evaluates every row of the table below on the `*/5` cron from D1 and each tenant object's read-only `healthSnapshot` (≤ 200 tenants per tick); Public API outcomes are counted per tenant/minute in D1 `public_api_events` (no key or URL) and `IP_NOT_ALLOWED` alerts at once. Alert keys: `issue_reconciliation_rate`, `issue_failed_streak`, `webhook_inbox_age`, `finance_sync_age`, `bulk_batch_stuck`, `public_api_ip_not_allowed`, `partner_api_ip_not_allowed`, `partner_api_deactivated`, `partner_api_redirect`, `seller_key_rejected.*`, `seller_deactivated.*`, `public_api_auth_spike`, `public_api_issue_volume_spike`, `relay_down`, `discount_overdue`, `discount_selisih`, `mengantar_base_discount_changed` (daily, Mengantar's public base discount moved), `email_failure_rate`, `email_bounce_rate`, `hostname_quota`, `hostname_probe.*`, `hostname_active.*` and `hostname_purged.*` (a gerai domain to add to or remove from the Turnstile widget, runbook 2.1), `hostname_moved.*`, `area_search_key_missing` (`MENGANTAR_PUBLIC_READ_KEY` unset or a placeholder), `tenant_recovery`, `tenant_backup_failed`, `tenant_backup_stale`, `media_copy_failed`, `media_copy_stale`, `tenant_object_unreachable`. `issue_failed_streak` names the gerai slug and its newest refusal (journal reason, redacted; TASK-748), and every known issue outcome emits `shipment.issue` with the provider reason and `latencyMs` as attributes. `public_api_auth_spike` and `public_api_issue_volume_spike` list every gerai over the limit in one message (first three by slug with their numbers); a gerai that joins within the 30 minutes is in the next one. Drill: `POST /internal/ops/alert-drill` (OPS_TOKEN) sends one `[DRILL]` message per key (`drill.` prefix, never suppresses a real alert).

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

`probe` is a platform-owned synthetic tenant (reserved slug, no real data) that exists only to prove tenant routing: `/robots.txt` is answered only after the D1 host lookup (`/healthz` answers before it). Staging uses the same probes on the staging
hosts of spec 07 §7.

## Operator decisions and signals

| Decision | Signal (bounded labels; no tenant id, phone or token in metric labels) | Alert |
|---|---|---|
| Are counters able to issue shipments? | `shipment.issue` outcome rate (`issued`, `unpaid_hold`, `reconciliation_needed`, `failed`) and p95 latency, per courier | `reconciliation_needed` > 2 % of issues over 30 min, or any `failed` streak ≥ 5 → owner on-call |
| Are provider statuses fresh? | webhook inbox age (oldest `received` row), applied events per minute, polling floor lag per tenant bucket | oldest `received` > 15 min → alert; a refused partner delivery → `partner_webhook_rejected` (nothing is stored for it; check the secret, `docs/runbooks/production-zones.md` §1.1) |
| Is money in sync? | finance sync last success age, `Selisih Sync` and `quote_drift` counts, `provider_status_conflict` count | last sync > 60 min for any active tenant |
| Does every Paket Massal finish? | batches `checking` or `dispatching` without a settled row for 45 min (`healthSnapshot.stuckBatches`), after the 15-minute visit had two chances to queue the lost step again (spec 03 §1.3) | any such batch of an active gerai (`bulk_batch_stuck`, names the gerai; ends when the batch moves, finishes or is cancelled). `Kondisi per Gerai` shows the count |
| Is a seller key being misused? | `401/403` per tenant on Public API, issue volume vs 7-day baseline, any `403 IP_NOT_ALLOWED` on Public API (DEC-232) | any Public API `IP_NOT_ALLOWED`; issue volume > 3× baseline in 1 h; a scheduled finance sync answered `403 "Not allowed"` that the Partner key read-back did not repair (unchanged key, terminal refusal, or BYOK) → `seller_key_rejected.<tenant>` (spec 10 §4.3, at most one read-back per tenant per 6 h) |
| Is the Partner relay usable? | relay `/healthz`, Partner call outcome by route, `409 relay_duplicate`, `403 IP_NOT_ALLOWED`, `403 PARTNER_DEACTIVATED` | any 3xx on a Partner route (alert key `partner_api_redirect`: `MENGANTAR_PARTNER_ORIGIN` no longer names the serving host, spec 10 §5); any `UNAUTHORIZED` or `INVALID_TIMESTAMP` (`partner_api_unauthorized`), `IP_NOT_ALLOWED`, `PARTNER_DEACTIVATED` (alert key `partner_api_deactivated`, sent from `mengantar/factory.ts`), or relay down 5 min |
| Are discounts applied at Mengantar? | rules by `verification_state` (`belum_diterapkan`, `sesuai`, `selisih`) and age (DEC-230) | `belum_diterapkan` older than 2 × `apply_sla_minutes` (default 2 h) becomes `selisih`; each verifier run sends at most one `discount_selisih` for all connected, active gerai with a new gap (never an extra promo or an own account) → Super Admin |
| Can people sign up and log in? | `email_outbox` sent/failed/expired counts, delivery latency, OTP verify success rate | failed or expired > 5 % per hour; bounce > 5 % per day (spec 12 §7) |
| Is someone guessing sign-in codes? | `auth.code` outcomes (`sent`, `not_eligible`, `limited`, `wrong`, `locked`, `verified`; no address, no code); wrong tries per hour and per day from D1 `login_codes` | 30 wrong tries in 60 min or 150 in 24 h over all addresses (`login_code_guessing`); right codes do not count. One address stops at 10 a day, so 30 an hour is at least three addresses at their limit and 150 a day is a slow campaign over at least 15. The limits per address already hold (spec 05 §2.1); look at the request source in Cloudflare |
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

After user-visible downtime, data loss, or a manual rollback, add a short blameless note to `BUILD-LOG.md`: impact,
cause, fix, and the check that now catches it.
