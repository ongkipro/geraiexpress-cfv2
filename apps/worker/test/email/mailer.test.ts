import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { decryptString } from "../../src/crypto/aead"
import { dispatchDue, LEASE_MS, MAX_ATTEMPTS, RETRY_DELAYS_MS, type MailEnv } from "../../src/email/mailer"
import { enqueueEmailStatement } from "../../src/email/outbox"
import { renderTemplate, type TemplateId } from "../../src/email/templates"

type Sent = { from: unknown; to: unknown; subject: string; text?: string; html?: string; replyTo?: unknown }

// Fake send_email binding: records messages, or throws `{ code }` errors from a script.
function fakeEmail(script: (string | null)[] = []) {
  const sent: Sent[] = []
  let call = 0
  const binding = {
    async send(m: Sent) {
      const code = script[call++] ?? null
      if (code) throw Object.assign(new Error(code), { code })
      sent.push(m)
      return { messageId: `msg-${sent.length}` }
    },
  } as unknown as SendEmail
  return { sent, binding }
}

const T0 = 1_900_000_000_000
const mailEnv = (binding: SendEmail): MailEnv => ({ DB: env.DB, EMAIL: binding, KEK_SECRET: env.KEK_SECRET, MAIL_FROM: env.MAIL_FROM, GX_ENV: "local" })

async function enqueue(id: string, opts: { to?: string; expiresIn?: number; templateId?: TemplateId; now?: number } = {}) {
  const { statement } = await enqueueEmailStatement(env, {
    id,
    templateId: opts.templateId ?? "signup_otp",
    toEmail: opts.to ?? "Ani@Contoh.test",
    vars: { code: "482915" },
    expiresAt: (opts.now ?? T0) + (opts.expiresIn ?? 10 * 60_000),
    now: opts.now ?? T0,
  })
  await statement.run()
}

const row = (id: string) => env.DB.prepare("SELECT state, attempts, next_attempt_at, payload_encrypted, to_email_encrypted, last_error_code, provider_message_id FROM email_outbox WHERE id = ?").bind(id).first<Record<string, unknown>>()

describe("email outbox + sendMail (TASK-104, spec 12 §3)", () => {
  beforeEach(async () => {
    await env.DB.batch([env.DB.prepare("DELETE FROM email_outbox"), env.DB.prepare("DELETE FROM email_suppressions")])
  })

  it("stores address and payload encrypted; sends text + html in Indonesian; nulls the payload on sent", async () => {
    await enqueue("e1")
    const raw = await row("e1")
    expect(String(raw?.payload_encrypted)).not.toContain("482915")
    expect(await decryptString(env.KEK_SECRET, String(raw?.payload_encrypted), "email")).toContain("482915")
    const { sent, binding } = fakeEmail()
    expect(await dispatchDue(mailEnv(binding), T0)).toMatchObject({ sent: 1 })
    expect(sent[0]).toMatchObject({ to: "ani@contoh.test", subject: "Kode verifikasi GeraiExpress: 482915", from: { email: "noreply@geraiexpress.com", name: "GeraiExpress" }, replyTo: "bantuan@geraiexpress.com" })
    expect(sent[0]?.text).toContain("482915")
    expect(sent[0]?.html).toContain("482915")
    // The help address stands in every mail, also while the company profile has none.
    expect(sent[0]?.html).toContain('href="mailto:bantuan@geraiexpress.com"')
    expect(sent[0]?.text).toContain("Email: bantuan@geraiexpress.com")
    expect(await row("e1")).toMatchObject({ state: "sent", attempts: 1, payload_encrypted: null, to_email_encrypted: null, provider_message_id: "msg-1" })
  })

  it("a row that cannot render (bad link) is terminal and never blocks the rest of the batch", async () => {
    const { statement } = await enqueueEmailStatement(env, { id: "bad0", templateId: "password_reset", toEmail: "a@contoh.test", vars: { link: "https://evil.example/x" }, expiresAt: T0 + 60_000, now: T0 - 1 })
    await statement.run()
    await enqueue("good1")
    const { sent, binding } = fakeEmail()
    expect(await dispatchDue(mailEnv(binding), T0)).toMatchObject({ sent: 1, failed: 1 })
    expect(await row("bad0")).toMatchObject({ state: "failed", last_error_code: "E_RENDER", payload_encrypted: null })
    expect(sent).toHaveLength(1)
  })

  it("hostOrigin normalises case, trailing dot and default port (email links)", async () => {
    const { hostOrigin } = await import("../../src/http/request")
    const o = (host: string, url = "https://app.geraiexpress.com/x") => hostOrigin(new Request(url, { headers: { host } }))
    expect(o("App.GeraiExpress.COM.")).toBe("https://app.geraiexpress.com")
    expect(o("app.geraiexpress.com:443")).toBe("https://app.geraiexpress.com")
    expect(o("app.geraiexpress.localhost:8787", "http://app.geraiexpress.localhost:8787/x")).toBe("http://app.geraiexpress.localhost:8787")
  })

  it("retries transient errors at 30 s / 2 min / 5 min and stops after 4 attempts", async () => {
    await enqueue("e2", { expiresIn: 60 * 60_000 })
    const { binding } = fakeEmail(["E_INTERNAL_SERVER_ERROR", "E_RATE_LIMIT_EXCEEDED", "E_INTERNAL_SERVER_ERROR", "E_INTERNAL_SERVER_ERROR"])
    const e = mailEnv(binding)
    let t = T0
    await dispatchDue(e, t)
    expect(await row("e2")).toMatchObject({ state: "queued", attempts: 1, next_attempt_at: t + RETRY_DELAYS_MS[0] })
    // Not due yet → nothing happens.
    expect(await dispatchDue(e, t + RETRY_DELAYS_MS[0] - 1)).toMatchObject({ sent: 0, retry: 0 })
    t += RETRY_DELAYS_MS[0]
    await dispatchDue(e, t)
    expect(await row("e2")).toMatchObject({ attempts: 2, next_attempt_at: t + RETRY_DELAYS_MS[1] })
    t += RETRY_DELAYS_MS[1]
    await dispatchDue(e, t)
    expect(await row("e2")).toMatchObject({ attempts: 3, next_attempt_at: t + RETRY_DELAYS_MS[2] })
    t += RETRY_DELAYS_MS[2]
    await dispatchDue(e, t)
    expect(await row("e2")).toMatchObject({ state: "failed", attempts: MAX_ATTEMPTS, payload_encrypted: null, last_error_code: "E_INTERNAL_SERVER_ERROR" })
  })

  it("never sends after expires_at (expired OTP is not sent) and a retry that would land after expiry expires instead", async () => {
    await enqueue("e3", { expiresIn: 10 * 60_000 })
    const { sent, binding } = fakeEmail()
    expect(await dispatchDue(mailEnv(binding), T0 + 10 * 60_000)).toMatchObject({ expired: 1, sent: 0 })
    expect(sent).toHaveLength(0)
    expect(await row("e3")).toMatchObject({ state: "expired", payload_encrypted: null })

    await enqueue("e4", { expiresIn: 20_000 })
    const failing = fakeEmail(["E_INTERNAL_SERVER_ERROR"])
    expect(await dispatchDue(mailEnv(failing.binding), T0)).toMatchObject({ expired: 1 })
    expect(await row("e4")).toMatchObject({ state: "expired", payload_encrypted: null })
  })

  it("crash between claim and send: the lease expires and the row is sent once", async () => {
    await enqueue("e5")
    // Simulate a dispatcher that claimed the row and died before sending.
    await env.DB.prepare("UPDATE email_outbox SET state = 'sending', lease_until = ? WHERE id = 'e5'").bind(T0 + LEASE_MS).run()
    const { sent, binding } = fakeEmail()
    expect(await dispatchDue(mailEnv(binding), T0 + 1_000)).toMatchObject({ sent: 0 }) // lease still held
    expect(await dispatchDue(mailEnv(binding), T0 + LEASE_MS)).toMatchObject({ sent: 1 })
    expect(await dispatchDue(mailEnv(binding), T0 + LEASE_MS + 1)).toMatchObject({ sent: 0 })
    expect(sent).toHaveLength(1)
  })

  it("suppressed / hard-bounced recipients are terminal and later mail to them is not attempted", async () => {
    await enqueue("e6", { to: "pantul@contoh.test" })
    const { binding } = fakeEmail(["E_RECIPIENT_SUPPRESSED"])
    expect(await dispatchDue(mailEnv(binding), T0)).toMatchObject({ suppressed: 1 })
    expect(await row("e6")).toMatchObject({ state: "suppressed", payload_encrypted: null })
    await enqueue("e7", { to: "PANTUL@contoh.test" })
    const second = fakeEmail()
    expect(await dispatchDue(mailEnv(second.binding), T0 + 1)).toMatchObject({ suppressed: 1 })
    expect(second.sent).toHaveLength(0)
  })

  it("a row withdrawn while it is being sent keeps SUPERSEDED when the send fails, and is `sent` when it went out", async () => {
    const withdraw = "UPDATE email_outbox SET state = 'expired', payload_encrypted = NULL, to_email_encrypted = NULL, last_error_code = 'SUPERSEDED' WHERE id = ?"
    const during = (id: string, code: string | null) =>
      ({ send: async () => { await env.DB.prepare(withdraw).bind(id).run(); if (code) throw Object.assign(new Error(code), { code }); return { messageId: "msg-w" } } }) as unknown as SendEmail
    await enqueue("w1")
    await dispatchDue(mailEnv(during("w1", "E_SENDER_NOT_VERIFIED")), T0)
    expect(await row("w1")).toMatchObject({ state: "expired", last_error_code: "SUPERSEDED" })
    await enqueue("w2")
    await dispatchDue(mailEnv(during("w2", null)), T0)
    expect(await row("w2")).toMatchObject({ state: "sent", last_error_code: null, provider_message_id: "msg-w" })
  })

  it("the sent event carries the delivery latency; rows expired by the sweep are reported too", async () => {
    const [lines, warned] = [vi.spyOn(console, "log"), vi.spyOn(console, "warn")]
    try {
      const now = Date.now()
      await enqueue("l1", { now: now - 5_000 })
      await enqueue("l2", { now: now - 60_000, expiresIn: 1_000 })
      await dispatchDue(mailEnv(fakeEmail().binding), now)
      const events = [...lines.mock.calls, ...warned.mock.calls].map((c) => String(c[0])).filter((l) => l.includes('"email.outbox"')).map((l) => JSON.parse(l) as { labels: { outcome: string }; attrs: Record<string, unknown> })
      const sent = events.find((x) => x.labels.outcome === "sent")!
      expect(sent.attrs.latencyMs).toBeGreaterThanOrEqual(5_000)
      expect(sent.attrs.latencyMs).toBeLessThan(35_000)
      expect(events.find((x) => x.labels.outcome === "expired")?.attrs).toEqual({ rows: 1 })
    } finally {
      lines.mockRestore()
      warned.mockRestore()
    }
  })

  it("permanent request errors fail without retry", async () => {
    await enqueue("e8")
    const { binding } = fakeEmail(["E_SENDER_NOT_VERIFIED"])
    expect(await dispatchDue(mailEnv(binding), T0)).toMatchObject({ failed: 1 })
    expect(await row("e8")).toMatchObject({ state: "failed", attempts: 1 })
  })
})

describe("Indonesian templates (snapshot)", () => {
  const legal = { legalName: null, supportEmail: null }
  const cases = [
    ["signup_otp", { code: "482915" }],
    ["password_reset", { link: "https://app.geraiexpress.com/atur-sandi#tok" }],
    ["kasir_invite", { link: "https://app.geraiexpress.com/undangan#tok", outletName: "Berkah Jaya", inviterName: "Bu Ani" }],
    ["email_change_otp", { code: "112233" }],
    ["application_status", { outletName: "Berkah Jaya", decision: "approved", link: "https://app.geraiexpress.com/masuk" }],
    ["login_code", { code: "48291507", when: "25 Des 2026, 10.05 WIB", device: "Chrome di Windows" }],
    ["security_alert", { when: "16 Nov 2026 09.15 WIB", device: "Chrome di Windows", link: "https://app.geraiexpress.com/akun" }],
  ] as const
  it.each(cases)("%s", (id, vars) => {
    const r = renderTemplate(id, vars as never, legal)
    expect(r.text.length).toBeGreaterThan(20)
    expect(r.html).toContain('lang="id"')
    expect(r).toMatchSnapshot()
  })
  it("the sign-in code says what it is for, from where, until when, and never to give it away (both parts)", () => {
    const r = renderTemplate("login_code", { code: "48291507", when: "25 Des 2026, 10.05 WIB", device: "Chrome di Windows" }, legal)
    expect(r.subject).toBe("Kode masuk GeraiExpress")
    // The part a lock screen or an inbox list shows carries no code.
    expect(/<div style="display:none[^>]*>([^<]*)</.exec(r.html)![1]).toMatch(/^Berlaku 10 menit\. Jangan berikan/)
    expect(r.text.slice(0, 160)).not.toMatch(/\d{4}/)
    for (const part of [r.text, r.html]) {
      for (const line of [
        "4829 1507",
        "Berlaku 10 menit",
        "25 Des 2026, 10.05 WIB",
        "Chrome di Windows",
        "Jangan berikan kode ini kepada siapa pun, termasuk yang mengaku dari GeraiExpress atau Mengantar. Kami tidak pernah memintanya.",
        "Bukan Anda yang meminta? Abaikan email ini.",
      ]) expect(part).toContain(line)
    }
  })
  it("rejected application shows the reason; legal footer renders only filled fields", () => {
    const r = renderTemplate("application_status", { outletName: "X", decision: "rejected", reason: "Foto titik jemput belum jelas", link: "https://app.geraiexpress.com/daftar" }, { legalName: "PT Contoh Sejahtera", supportEmail: null })
    expect(r.subject).toBe("Pengajuan X belum dapat disetujui")
    expect(r.text).toContain("Alasan: Foto titik jemput belum jelas")
    expect(r.text).toContain("PT Contoh Sejahtera")
    expect(r.text).not.toContain("Email:")
    for (const part of [r.text, r.html]) for (const u of ["https://geraiexpress.com/hubungi-kami", "https://geraiexpress.com/panduan"]) expect(part).toContain(u)
    const own = renderTemplate("application_status", { outletName: "Gerai Contoh", decision: "approved", link: "https://app.geraiexpress.com/masuk" }, legal)
    expect(own.subject).toBe("Gerai Contoh sudah aktif")
    expect(own.html).not.toMatch(/gerai gerai/i)
  })
  it("refuses links outside geraiexpress hosts and escapes HTML", () => {
    expect(() => renderTemplate("password_reset", { link: "https://evil.example/x" }, legal)).toThrow()
    expect(renderTemplate("kasir_invite", { link: "https://app.geraiexpress.com/undangan#t", outletName: "<b>X</b>", inviterName: "A" }, legal).html).toContain("&lt;b&gt;X&lt;/b&gt;")
  })
  it("keeps every rendered template under 30 KB, free of unsafe tags, and pointing only to geraiexpress.com", () => {
    const allCases = [
      ["signup_otp", { code: "482915" }],
      ["password_reset", { link: "https://app.geraiexpress.com/atur-sandi#tok" }],
      ["kasir_invite", { link: "https://app.geraiexpress.com/undangan#tok", outletName: "Berkah Jaya", inviterName: "Bu Ani" }],
      ["email_change_otp", { code: "112233" }],
      ["mengantar_key_otp", { code: "654321", outletName: "Berkah Jaya" }],
      ["login_code", { code: "48291507", when: "25 Des 2026, 10.05 WIB", device: "Chrome di Windows" }],
      ["application_status", { outletName: "Berkah Jaya", decision: "approved", slug: "berkahjaya", link: "https://app.geraiexpress.com/masuk" }],
      ["application_status", { outletName: "Berkah Jaya", decision: "rejected", reason: "Foto titik jemput belum jelas", link: "https://app.geraiexpress.com/daftar" }],
      ["security_alert", { when: "16 Nov 2026 09.15 WIB", device: "Chrome di Windows", link: "https://app.geraiexpress.com/akun" }],
      ["application_submitted", { outletName: "Berkah Jaya", slug: "berkahjaya", link: "https://app.geraiexpress.com/daftar" }],
      ["admin_new_application", { outletName: "Berkah Jaya", slug: "berkahjaya", areaLabel: "Dago, Coblong, Kota Bandung", link: "https://owner.geraiexpress.com/gerai/berkahjaya", active: false }],
      ["admin_new_application", { outletName: "Berkah Jaya", slug: "berkahjaya", areaLabel: "Dago, Coblong, Kota Bandung", link: "https://owner.geraiexpress.com/gerai/berkahjaya", active: true }],
    ] as const
    const fullLegal = { legalName: "PT Contoh Kirim Nusantara", supportEmail: "bantuan@geraiexpress.com" }
    for (const [id, vars] of allCases) {
      const r = renderTemplate(id, vars as never, fullLegal)
      expect(new TextEncoder().encode(r.html).byteLength, id).toBeLessThan(30 * 1024)
      expect(r.html, id).not.toMatch(/<script|<form|@font-face|width="1"[^>]*height="1"/i)
      for (const m of r.html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        expect(m[1], `${id} url ${m[1]}`).toMatch(/^(https:\/\/([a-z0-9-]+\.)*geraiexpress\.com\/|mailto:bantuan@geraiexpress\.com$|https:\/\/www\.(instagram|facebook|threads)\.com\/@?geraiexpress\.id\/?$)/)
      }
    }
  })
})
