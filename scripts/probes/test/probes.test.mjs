import { execFileSync } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { alertPayload, parseProbes, postAlert, probeUrlsFor, runProbe, runProbeWarm } from "../probes-lib.mjs"

const PROBES = parseProbes(readFileSync(new URL("../../../OBSERVABILITY.md", import.meta.url), "utf8"))

describe("probes (OBSERVABILITY.md)", () => {
  it("parses all six probe lines of the real OBSERVABILITY.md", () => {
    expect(PROBES.map((p) => p.name)).toEqual(["brand-health", "app-health", "owner-health", "hooks-health", "minisite-probe", "relay-health"])
    expect(PROBES[0]).toEqual({ name: "brand-health", url: "https://geraiexpress.com/healthz", status: 200, contains: '"ok":true', maxMs: 1000 })
  })
  it("maps exact hosts per environment; the relay only in production; unknown env refused", () => {
    expect(probeUrlsFor(PROBES, "local", 8787).map((p) => p.url)).toEqual([
      "http://geraiexpress.localhost:8787/healthz",
      "http://app.geraiexpress.localhost:8787/healthz",
      "http://owner.geraiexpress.localhost:8787/healthz",
      "http://hooks.geraiexpress.localhost:8787/healthz",
      "http://probe.geraimitra.localhost:8787/robots.txt",
    ])
    expect(probeUrlsFor(PROBES, "staging").map((p) => p.url)).toEqual([
      "https://staging.geraiexpress.com/healthz",
      "https://app-staging.geraiexpress.com/healthz",
      "https://owner-staging.geraiexpress.com/healthz",
      "https://hooks-staging.geraiexpress.com/healthz",
      "https://probe-stg.geraimitra.com/robots.txt",
    ])
    expect(probeUrlsFor(PROBES, "production").map((p) => p.url)).toEqual(PROBES.map((p) => p.url))
    expect(() => probeUrlsFor(PROBES, "stg")).toThrow()
  })
  it("fails on status, body, latency and network errors; forced failure for drills", async () => {
    const p = { name: "x", url: "http://x/healthz", status: 200, contains: '"ok":true', maxMs: 1000 }
    const ok = async () => new Response('{"ok":true}', { status: 200 })
    expect((await runProbe(p, { fetchImpl: ok })).ok).toBe(true)
    expect(await runProbe(p, { fetchImpl: async () => new Response("x", { status: 503 }) })).toMatchObject({ ok: false, reason: "status 503, seharusnya 200" })
    expect(await runProbe(p, { fetchImpl: async () => new Response("{}", { status: 200 }) })).toMatchObject({ ok: false, reason: "isi respons tidak sesuai" })
    expect(await runProbe({ ...p, maxMs: -1 }, { fetchImpl: ok })).toMatchObject({ ok: false })
    expect((await runProbe({ ...p, maxMs: -1 }, { fetchImpl: ok })).reason).toMatch(/^latensi/)
    expect((await runProbe(p, { fetchImpl: async () => { throw new Error("ECONNREFUSED") } })).ok).toBe(false)
    expect(await runProbe(p, { fetchImpl: ok, forceFail: true })).toMatchObject({ ok: false, reason: "kegagalan uji (--force-fail)" })
  })
  it("asks a slow or timed-out probe once more; a second slow answer, a wrong status or body and a refused connection fail", async () => {
    const p = { name: "x", url: "http://x/healthz", status: 200, contains: '"ok":true', maxMs: 500 }
    // `answers` are served in order; "slow" answers correctly but after the latency limit.
    const serve = (...answers) => {
      const fetchImpl = async () => {
        const a = answers[fetchImpl.calls++]
        if (a === "slow" || a?.late) await new Promise((r) => setTimeout(r, 600))
        if (a instanceof Error) throw a
        if (a?.late) return a.late
        return a === "slow" || a === "ok" ? new Response('{"ok":true}', { status: 200 }) : a
      }
      fetchImpl.calls = 0
      return fetchImpl
    }
    const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError")

    const warmed = serve("slow", "ok")
    const r = await runProbeWarm(p, { fetchImpl: warmed })
    expect(r).toMatchObject({ ok: true, status: 200 })
    expect(r.firstReason).toMatch(/^latensi \d+ ms > 500 ms$/)
    expect(warmed.calls).toBe(2)

    const afterTimeout = serve(timeout, "ok")
    expect(await runProbeWarm(p, { fetchImpl: afterTimeout })).toMatchObject({ ok: true, firstReason: expect.stringMatching(/^tidak terjangkau/) })
    expect(afterTimeout.calls).toBe(2)

    const stillSlow = serve("slow", "slow", "ok")
    const twice = await runProbeWarm(p, { fetchImpl: stillSlow })
    expect(twice.ok).toBe(false)
    expect(twice.reason).toMatch(/^latensi/)
    expect(twice.firstReason).toMatch(/^latensi/)
    expect(stillSlow.calls).toBe(2)

    // Never asked again: the answer itself is wrong, the host refuses, or it is the drill.
    // A wrong answer that is also slow is still a wrong answer.
    const wrong = [new Response("x", { status: 503 }), new Response("{}", { status: 200 }), new Error("ECONNREFUSED"), { late: new Response("x", { status: 503 }) }, { late: new Response("{}", { status: 200 }) }]
    for (const first of wrong) {
      const once = serve(first, "ok")
      const res = await runProbeWarm(p, { fetchImpl: once })
      expect(res.ok).toBe(false)
      expect(res.firstReason).toBeUndefined()
      expect(once.calls).toBe(1)
    }
    const drill = serve("ok")
    expect(await runProbeWarm(p, { fetchImpl: drill, forceFail: true })).toMatchObject({ ok: false, reason: "kegagalan uji (--force-fail)" })
    expect(drill.calls).toBe(0)
    // A fast first answer is not asked twice.
    const fast = serve("ok", "ok")
    expect((await runProbeWarm(p, { fetchImpl: fast })).firstReason).toBeUndefined()
    expect(fast.calls).toBe(1)
  })
  it("alert payload is Indonesian; delivery failures are reported without the URL", async () => {
    const a = alertPayload("staging", [{ probe: { name: "app-health", url: "u" }, result: { reason: "status 503, seharusnya 200" } }])
    expect(a.text).toBe("GeraiExpress [staging] probe gagal: app-health (status 503, seharusnya 200)")
    expect(await postAlert("https://hook.example/secret", a, async () => new Response("no", { status: 500 }))).toEqual({ ok: false, status: 500 })
    const thrown = await postAlert("not a url", a, async () => { throw new TypeError("Invalid URL: not a url") })
    expect(JSON.stringify(thrown)).not.toContain("not a url")
  })
})

describe("probes-production.yml (scheduled probes)", () => {
  const yml = readFileSync(new URL("../../../.github/workflows/probes-production.yml", import.meta.url), "utf8")
  const code = yml.replace(/^\s*#.*\n/gm, "")

  it("is scheduled, read-only, pinned, and reaches no deploy secret or environment", () => {
    expect(code).toMatch(/^ {2}schedule:\n {4}- cron: "/m)
    expect(code).toMatch(/^permissions:\n {2}contents: read\n\S/m)
    expect(code.match(/permissions:/g)).toHaveLength(1)
    expect(code).toMatch(/^ {4}timeout-minutes: \d+$/m)
    expect(code).not.toMatch(/environment:|CLOUDFLARE|GX_OPS_TOKEN|wrangler/)
    expect(code.match(/secrets\.\w+/g)).toEqual(["secrets.PROBES_ALERT_WEBHOOK_URL"])
    for (const u of code.match(/uses: .+/g)) expect(u).toMatch(/@[0-9a-f]{40} # v/)
  })

  // Runs the real step script with `node` and `sleep` stubbed; `codes` are the exit codes of successive probe rounds.
  function step(codes, hook) {
    const script = code.match(/ {8}run: \|\n((?: {10}.*\n?)+)/)[1].replace(/^ {10}/gm, "")
    const dir = mkdtempSync(join(tmpdir(), "gx-probes-"))
    const stub = (name, body) => {
      writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`)
      chmodSync(join(dir, name), 0o755)
    }
    stub("sleep", ":")
    stub("node", `echo "CALL $*"; n=$(cat "${dir}/n" 2>/dev/null || echo 0); echo $((n+1)) > "${dir}/n"; codes=(${codes.join(" ")}); exit \${codes[$n]}`)
    try {
      const out = execFileSync("bash", ["-e", "-c", script], { env: { PATH: `${dir}:${process.env.PATH}`, ALERT_WEBHOOK_URL: hook }, encoding: "utf8" })
      return { code: 0, out }
    } catch (e) {
      return { code: e.status, out: e.stdout }
    }
  }
  const calls = (out) => out.match(/^CALL .*$/gm)

  it("sends no alert on one bad round, and alerts and fails when the second round fails too", () => {
    expect(calls(step([0], "https://hook.example/x").out)).toEqual(["CALL scripts/probes/probes.mjs --env production --alert-dry-run"])
    expect(step([1, 0], "https://hook.example/x").code).toBe(0)
    const down = step([1, 1], "https://hook.example/x")
    expect(down.code).toBe(1)
    expect(calls(down.out)[1]).toBe("CALL scripts/probes/probes.mjs --env production")
    expect(down.out).not.toContain("::warning::")
  })

  it("a missing webhook secret neither fails a healthy run nor passes silently", () => {
    const healthy = step([0], "")
    expect(healthy.code).toBe(0)
    expect(healthy.out).toContain("::warning::PROBES_ALERT_WEBHOOK_URL is not set")
    expect(step([1, 1], "").code).toBe(1)
  })
})
