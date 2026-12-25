// Finance sync fan-out (TASK-401, spec 09 §4): the 15-minute Cron enqueues one `gx-mengantar-finance-sync` message per
// active connected gerai; the consumer runs that tenant's bounded sync inside its object (serialized there). Once a
// day (02:00 WIB cron) the same fan-out asks for the pending-row rescan.
import { emit } from "@gx/telemetry"
import { resumeBulk } from "../../bulk/service"
import { healRejectedKey } from "../../do/gerai-vault/credentials/rotation"
import { vaultFor } from "../../do/gerai-vault/stub"
import { retryFailed } from "../../telemetry/queue"

export type FinanceMessage = { tenant_id: string; trigger: "cron" | "pending_rescan"; /** Continuations of one capped pending rescan. */ step?: number }

export async function enqueueFinanceSync(env: Env, trigger: FinanceMessage["trigger"], page = 500): Promise<number> {
  // Every connected gerai, a page at a time: no gerai is left out when there are more than one page of them.
  let sent = 0
  for (let after = ""; ; ) {
    const rows = await env.DB.prepare(
      `SELECT t.id FROM tenants t JOIN tenant_onboarding o ON o.tenant_id = t.id
       WHERE t.status = 'active' AND o.onboarding_state IN ('connected','byok_connected') AND t.id > ?1 ORDER BY t.id LIMIT ?2`,
    )
      .bind(after, page)
      .all<{ id: string }>()
    const msgs = rows.results.map((r) => ({ body: { tenant_id: r.id, trigger } satisfies FinanceMessage }))
    for (let i = 0; i < msgs.length; i += 100) await env.FINANCE_SYNC_QUEUE.sendBatch(msgs.slice(i, i + 100))
    sent += msgs.length
    if (rows.results.length < page) return sent
    after = rows.results[rows.results.length - 1]!.id
  }
}

export async function consumeFinanceBatch(batch: MessageBatch<FinanceMessage>, env: Env): Promise<void> {
  for (const msg of batch.messages) {
    const m = msg.body
    if (!m || typeof m.tenant_id !== "string" || (m.trigger !== "cron" && m.trigger !== "pending_rescan")) {
      msg.ack()
      continue
    }
    const note = (outcome: "ok" | "error" | "refused", attrs: Record<string, unknown>) =>
      emit("finance.sync", { outcome }, { tenantId: m.tenant_id, trigger: m.trigger, ...attrs }, { env: env.GX_ENV, severity: outcome === "ok" ? "info" : "warn" })
    // The same 15-minute visit moves a Paket Massal whose queue step was lost; a failure there never costs the sync.
    if (m.trigger === "cron") await resumeBulk(env, m.tenant_id).catch(() => undefined)
    try {
      const r = await vaultFor(env, m.tenant_id).financeSync(m.tenant_id, m.trigger)
      if (r.ok) note(r.value.error ? "error" : "ok", { pages: r.value.pages, newRows: r.value.newRows, error: r.value.error })
      else note("refused", { code: r.refused ?? r.error?.code })
      // A stale seller key (`403 "Not allowed"`): read the current one back (rate-limited, never regenerate).
      if (r.ok && r.value.keyRejected) await healRejectedKey(env, m.tenant_id, Date.now()).catch(() => undefined)
      if (!r.ok && r.refused === "TENANT_NOT_READY") msg.retry({ delaySeconds: 120 })
      // A daily rescan that hit a provider error is retried (the next one is a day away).
      else if (r.ok && m.trigger === "pending_rescan" && r.value.error && r.value.error !== "NO_KEY") msg.retry({ delaySeconds: 300 })
      // More changes than one run reads: continue the same pass in 2 minutes with a new message (bounded by `step`,
      // so it never spends the queue's retry budget meant for errors).
      else if (r.ok && m.trigger === "pending_rescan" && r.value.capped && (m.step ?? 0) < 20) {
        await env.FINANCE_SYNC_QUEUE.send({ tenant_id: m.tenant_id, trigger: "pending_rescan", step: (m.step ?? 0) + 1 } satisfies FinanceMessage, { delaySeconds: 120 })
        msg.ack()
      }
      else msg.ack()
    } catch (e) {
      retryFailed(env, batch.queue, msg, 60, e)
    }
  }
}
