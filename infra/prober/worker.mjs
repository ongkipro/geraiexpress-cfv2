// External production prober (OBSERVABILITY.md): every 10 minutes it runs the same probes as `pnpm probes --env
// production`. It sends one alert when a probe goes down and one when it recovers; the Durable Object remembers which
// probes the owner was already told about. It runs on Cloudflare, so it cannot report a Cloudflare-wide outage.
import { DurableObject } from "cloudflare:workers"
import { emit } from "../../packages/telemetry/src/index.ts"
import { alertPayload, parseProbes, postAlert, probeUrlsFor, runProbe } from "../../scripts/probes/probes-lib.mjs"
import observability from "../../OBSERVABILITY.md"

const ENV = "production"
const TARGETS = probeUrlsFor(parseProbes(observability), ENV)

function recoveryPayload(names, stillDown) {
  const rest = stillDown.length ? `. Masih gagal: ${stillDown.join(", ")}` : ""
  return { text: `GeraiExpress [${ENV}] probe pulih: ${names.join(", ")}${rest}`, env: ENV, recovered: names }
}

export class ProberDO extends DurableObject {
  #running

  /** A cron event can be delivered twice: a second call joins the check in progress instead of alerting again. */
  check() {
    this.#running ??= this.#check().finally(() => (this.#running = undefined))
    return this.#running
  }

  async #check() {
    if (TARGETS.length === 0) throw new Error("no probe lines found in OBSERVABILITY.md")
    const first = await this.#round(TARGETS)
    let failed = first.filter((f) => !f.result.ok)
    if (failed.length) {
      // Same rule as probes-production.yml: only a second failure one minute later counts.
      await new Promise((resolve) => setTimeout(resolve, this.env.CONFIRM_DELAY_MS))
      failed = (await this.#round(failed.map((f) => f.probe))).filter((f) => !f.result.ok)
    }

    // `down` holds probes whose failure alert was delivered. A failed delivery is not recorded, so the next run retries.
    let down = ((await this.ctx.storage.get("down")) ?? []).filter((n) => TARGETS.some((p) => p.name === n))
    const newlyDown = failed.filter((f) => !down.includes(f.probe.name))
    if (newlyDown.length && (await this.#alert("probe_down", alertPayload(ENV, newlyDown)))) {
      down = [...down, ...newlyDown.map((f) => f.probe.name)]
      await this.ctx.storage.put("down", down)
    }
    // Recovered means a pass in the first round; a pass only in the second round is still unstable.
    const recovered = down.filter((n) => first.some((f) => f.probe.name === n && f.result.ok))
    const stillDown = down.filter((n) => !recovered.includes(n))
    if (recovered.length && (await this.#alert("probe_recovered", recoveryPayload(recovered, stillDown)))) {
      await this.ctx.storage.put("down", stillDown)
    }
  }

  async #round(probes) {
    const out = []
    for (const probe of probes) {
      const result = await runProbe(probe, { forceFail: this.env.FORCE_FAIL === probe.name })
      const { ok, status, ms, reason } = result
      emit("probe.check", { probe: probe.name, outcome: ok ? "ok" : "failed" }, { status, ms, reason }, { env: ENV, severity: ok ? "info" : "warn" })
      out.push({ probe, result })
    }
    return out
  }

  /** Always logs; true only when the webhook accepted the message. */
  async #alert(alert, payload) {
    const hook = (this.env.ALERT_WEBHOOK_URL ?? "").trim()
    const delivery = hook ? await postAlert(hook, payload) : null
    const outcome = !delivery ? "no_webhook" : delivery.ok ? "sent" : "not_delivered"
    emit("alert.fired", { alert }, { text: payload.text, outcome }, { env: ENV, severity: outcome === "not_delivered" ? "error" : "warn" })
    return outcome === "sent"
  }
}

export default {
  async scheduled(_controller, env) {
    // The object also runs the probes, so they start near Singapore (best-effort hint) and not wherever the cron ran.
    await env.PROBER.get(env.PROBER.idFromName("production"), { locationHint: "apac" }).check()
  },
}
