# 12 — Transactional Email (Cloudflare Email Sending only)

Owner of: every email GeraiExpress sends. Decision: DEC-227 (one provider, Cloudflare Email Sending; no second
provider wired in parallel). Method source: dotfiles skill `cloudflare-email-service`. Cloudflare pages read
2026-11-15: Pricing (updated 2026-06-09), Limits (2026-10-30), Local sending and Send bindings (2026-10-15).

---

## 1. Scope

Transactional only (Cloudflare permits no marketing or bulk mail on this service):

| Template id | Trigger | Recipient |
|---|---|---|
| `signup_otp` | `/daftar` step 1 | applicant email |
| `password_reset` | `/lupa-sandi`; the link is `/atur-sandi#<token>`, the token in the fragment so no server or log receives it (spec 05 §2) | account email |
| `login_code` | `/masuk/kode`: sign-in by email code (control `0031`); only for an address that may sign in this way (spec 05 §2). Names the time (WIB) and the device of the request and says the code is never to be given to anyone; the code is not in the subject or the preview text | account email |
| `kasir_invite` | owner invites a Kasir; the link is `/undangan#<token>` for the same reason | invitee email |
| `email_change_otp` | `Akun Saya › Ganti Email` | new email |
| `application_status` | a gerai is activated (by the system at registration, DEC-264, or by a Super Admin) or an application is rejected | owner email |
| `security_alert` | sign-in of an owner or Super Admin from a browser without a known device cookie, and any such sign-in with an email code, also of a Kasir (spec 05 §2); links to `/akun`, on `owner.` for a Super Admin (either host) and on `app.` for everyone else | account email |
| `application_submitted` | an outlet application enters the review queue (re-submission after a rejection, or a failed activation; control `0020`) | applicant email |
| `mengantar_key_otp` | the owner replaces a working Mengantar API key | account email |
| `admin_new_application` | every registration: `Gerai baru aktif` with a link to Detail Gerai, or `Pengajuan gerai baru` when it waits for review | each active Super Admin (at most 10) |

No receipts, shipment updates or promotions by email (receipts go to WhatsApp links; promotions are out of scope).

## 2. Account, domain and binding

- **Plan:** Workers Paid (required for sending to arbitrary recipients). 3,000 emails per month included, then
  USD 0.35 per 1,000 (Pricing page). New accounts start with a conservative daily quota that grows with good sending.
- **Sending domain:** `geraiexpress.com` onboarded to Email Sending (Cloudflare DNS; Cloudflare configures SPF and
  DKIM records). Add DMARC on `geraiexpress.com`: start `p=none` with `rua` reports for 2 weeks, then `p=quarantine`.
- **From:** `GeraiExpress <noreply@geraiexpress.com>`; `Reply-To: bantuan@geraiexpress.com` (Email Routing to the
  support inbox).
- **Binding:** `"send_email": [{ "name": "EMAIL", "allowed_sender_addresses": ["noreply@geraiexpress.com"] }]`.
  No API key exists for email.
- **Never** send from `geraimitra.com` or a tenant custom domain (tenant domains are customer-controlled; DEC-202).

## 3. Sending path

1. The auth flow writes an `email_outbox` row in D1 (`id`, `template_id`, `to_email_hash`, `to_email_encrypted`,
   `payload_encrypted` — AES-256-GCM with `KEK_SECRET`, holding the rendered variables including the plain OTP or
   invite link so a retry after a crash can rebuild the message —, `expires_at` (= the OTP/link expiry), `state`,
   `attempts`, `next_attempt_at`, `lease_until`, `created_at`, `sent_at`, `provider_message_id`, `last_error_code`) in
   the same D1 batch as the OTP hash/invite. `state` is `queued | sending | sent | failed | expired | suppressed`.
   `payload_encrypted` and `to_email_encrypted` are nulled on every terminal state (`sent`, `failed`, `expired`,
   `suppressed`). The daily cleanup deletes terminal rows 90 days after creation, except the receipt of an application
   still waiting for review (spec 05 §2 Cleanup).
2. `dispatchDue(env)` (`apps/worker/src/email/mailer.ts`) claims due rows with a 60 s lease — a row left `sending`
   by a crash is claimed again once its lease expires — and `sendOne` (the only caller of `env.EMAIL.send`) builds
   subject, `text` **and** `html` from the Indonesian template, sends, and records the result: `sent` always, any other state only while the row is still `sending`, so a
   row withdrawn during the send (`SUPERSEDED`) is not counted as a failure. It runs from the `*/5`
   Cron and through `waitUntil` right after an enqueue.
3. Retry: transient errors back off (30 s, 2 min, 5 min; max 4 attempts) and **never after `expires_at`** (an expired
   OTP is not sent; the user requests a new one). `E_RECIPIENT_SUPPRESSED` and hard bounces are terminal and shown as
   `Email tidak dapat menerima pesan. Periksa alamat email.` A suppressed address is refused with that text when a
   code, reset link or invitation is asked for (`422 EMAIL_SUPPRESSED`), so nothing claims an email was sent.
4. OTP rate limits (spec 05 §2) apply before the outbox: max 3 emails per address per 15 min and 10 per 24 h for each kind (sign-up
   code, email-change code, sign-in code, reset link; the 15-minute count of an email change is per account), and 10 per IP per hour over all of them.
5. The OTP is verified against its hash + pepper; its plain value exists only inside `payload_encrypted` until sent or
   expired and is never written to production logs (logs carry `to_email_hash`). Locally, `wrangler dev` writes the
   simulated message to local files — acceptable for development only (§5).

## 4. Content rules (deliverability)

- Indonesian subject, honest and short, e.g. `Kode verifikasi GeraiExpress: 482915` (code also in the body).
- Plain-text part always present; HTML is simple (no images required, no URL shorteners, links only to
  `geraiexpress.com` hosts, plus the official social accounts in the footer).
- Footer: `Butuh bantuan?` with two links (`/hubungi-kami`, `/panduan`), the support address and legal name from
  `platform_legal_profile` (DEC-218; without one, `bantuan@geraiexpress.com`), and one short line saying why the user received it. Never "reply to this email": a
  reply quotes the code.
- Words: one thing to do, then the limit, then the warning; each said once. Titles in title case (DEC-410).
- No tracking pixels; no attachments.
- Layout (DEC-378): soft page, one white column, a header band whose colour carries the meaning (blue code or link, green
  active, amber waiting or to fix, red security) and never carries it alone; one button; the code is the largest thing.
  The wordmark is a transparent PNG cut from the SVG source (`scripts/brand/sync-logo.mjs`), because Gmail and Outlook do not
  draw SVG; white letters replace it in dark mode. The mail stays complete with images blocked and without `<style>`.

## 5. Local development

`wrangler dev` simulates the binding by default: messages are logged and saved to local files, nothing is sent. Tests
assert on the outbox row and the logged message. A `remote: true` binding (real sending) is used only for the
deliverability gate below, with addresses the team owns.

## 6. Deliverability gate (before the first real signup — M1 exit, owner approval for the DNS change)

Pass all of these on the production sending domain, record evidence in `BUILD-LOG.md`:

1. SPF and DKIM `pass`, DMARC `pass` (aligned) in the received headers of each test message.
2. Inbox (not spam/promotions) for `signup_otp` and `password_reset` at Gmail, Outlook.com and Yahoo, two sends each.
3. Delivery time under 60 s for every OTP test.
4. A mail-tester style score of at least 9/10.

If any check fails, fix the cause (DNS, content, sender name) and re-run; DEC-227 is re-opened only with recorded
evidence that Cloudflare Email Sending cannot pass after fixes. Adding a second provider in parallel is not allowed.

## 7. Operations

- Watch the Email Service analytics (delivered, bounced, suppressed) weekly in pilot; alert when the bounce rate of a
  day exceeds 5 % or when sends hit the daily quota (request an increase through Cloudflare's limit form before the
  public launch).
- Suppression list: an address suppressed after a hard bounce stays suppressed until the user changes their email or a
  Super Admin releases it: `Sistem & Audit › Kesehatan & Relay › Email 7 hari › Buka blokir alamat ini` (KONSOL-15,
  `owner_recent` + reason, once per address per 24 h, audit `email.release` with a 12-character hash prefix). It removes
  only our own row and sends nothing: the next mail is tried again and a new bounce blocks the address again. The mail
  service can keep its own block, which this does not lift (runbook `email-deliverability.md`).
- `Cek email seseorang` answers what happened to the mails to one address (template, state, cause, times; 90 days) by
  address hash. It needs `owner_recent` and a reason and is audited as `email.lookup` before the read; no answer or audit
  row holds the address, a code or a link. A lost mail = failed, expired unsent, or bounced; one withdrawn for a newer
  mail (`SUPERSEDED`) is not.
