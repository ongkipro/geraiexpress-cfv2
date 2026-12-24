// A queue step that threw: log why, then retry. No alert here: every message only points at stored state, and what a
// lost one leaves behind is already watched or repaired (webhook inbox sweep, next finance cron, hostname poll, the
// Paket Massal screen's nudge), so a retry is not news. `attempts` past the consumer's `max_retries` = message dropped.
import { emit } from "@gx/telemetry"

export function retryFailed(env: Pick<Env, "GX_ENV">, queue: string, msg: Pick<Message, "attempts" | "retry">, delaySeconds: number, error: unknown): void {
  emit("queue.message", { queue }, { attempts: msg.attempts, error }, { env: env.GX_ENV, severity: "error" })
  msg.retry({ delaySeconds })
}
