# 05 — IAM, Multi-Domain Security & Privacy Protection (`geraiexpress-cfv2`)

This contract enforces role permissions, Cloudflare Worker cryptography, Indonesian Personal Data Protection compliance (UU PDP No. 27/2022; implementing rules pending counsel review), and anti-COD-scam tracking privacy.

---

## 1. Role & Permission Matrix

| Capability | `Public (*.geraimitra.com)` | `Cashier (Operator)` | `Gerai Admin (Owner)` | `Super Admin (Platform)` |
|---|:---:|:---:|:---:|:---:|
| Publish rate check & create QR Pre-Booking (`INV` draft) | ✓ (Turnstile + IP limit) | ✓ | ✓ | – |
| Anonymous parcel tracking (initials + city only) | ✓ | ✓ (full for own outlet) | ✓ (full for own outlet) | ✓ (cross-outlet monitor) |
| Unlock the full recipient name after delivery | Requires last 4 digits of recipient phone | ✓ | ✓ | ✓ |
| Issue paid shipments, collect cash/QRIS, print label & receipt | – | ✓ | ✓ | **✗ (Never acts as outlet)** |
| Open/close own cash shift | – | ✓ | ✓ (all shifts in outlet) | Read summary |
| Scan pickup manifests & process `Meja Retur` | – | ✓ | ✓ | Read summary |
| View net discounted cost, margin/spread, & Mengantar balance | **✗** | **✗ (Stripped in API)** | **✓** | **✓** |
| Erase the personal data of an archived contact (`Hapus Data Pribadi`, §5) | **✗** | **✗** | **✓** | **✗** |
| Manage active couriers, mini-site, packing prices, staff, API/MCP keys | **✗** | **✗** | **✓** | – |
| Correct seller phone/email Mengantar refused (`registration_pending` only) | **✗** | **✗** | **✓ (current password)** | **✗** |
| Approve outlet → provision Mengantar seller account | **✗** | **✗** | **✗** | **✓ (Requires TOTP `aal2`)** |
| Configure per-outlet × courier discount/cashback, masking kill-switch & `masking_daily_quota` | **✗** | **✗** | **✗** | **✓ (TOTP + Audit reason)** |
| Restore a gerai's data to an earlier moment (ops call, off in production; never creates, pays or cancels a shipment) | **✗** | **✗** | **✗** | **✓ (`OPS_TOKEN` + fresh TOTP code + slug typed twice + Audit reason)** |
| Inspect cross-outlet COD phone risk history | **✗** | Sees 3-color badge only | Sees 3-color badge only | **✓ (`risk_review` + Audit; hashed-phone index, spec 01 §2.6)** |

---

## 2. Authentication, Host-Locked Sessions & Secret Wrapping

1. **Owned Authentication:**
   - Email-first 6-digit OTP verification in Bahasa Indonesia before password setup; an OTP expires after 10 minutes, at most 3 OTP emails per address per 15 minutes and 10 per IP per hour are sent (Cloudflare Email Sending, `docs/spec/12`), and 5 wrong entries lock that email's OTP for 15 minutes (`Terlalu banyak percobaan, coba lagi dalam 15 menit`); a confirmed email change or password change also ends the account's open reset links, because they were sent to the old mailbox or for the old password; staff join exclusively via single-use 7-day email invitations bound to a fixed role, which the owner can cancel while they are open (at most 20 invitation emails per gerai and 3 per address and gerai per hour). An invitation, OTP or reset request refused by the wider limit (gerai or IP) or by the OTP lock sends nothing and does not count against the address. An address in `email_suppressions` is refused with `422 EMAIL_SUPPRESSED` for sign-up, password reset, email change and invitation, after the limits and before any account lookup, so the answer says nothing about an account. **One gerai per account:** accepting an invitation answers `409 OTHER_GERAI` (after the password check; the invitation stays usable) while the account is an active member of another gerai that is not suspended, because login opens one gerai and there is no switcher. While a gerai is `pending_review` or `draft_application` its members reach only the public and `app_session` routes (registration status and re-submission, account, help): every `app_member` and `app_owner` route answers `403 NO_MEMBERSHIP` and its invitations cannot be opened or accepted. `GET /auth/me` reports such a membership with `active: false`; `/daftar` opens for a rejected applicant (prefilled) and sends an applicant under review, or a member of a suspended gerai, to `/daftar/status`.
   - Passwords hashed via Web Crypto `PBKDF2-SHA256` at **`100,000` iterations** (to be regression-tested in `workerd` at M1 against the current Cloudflare Workers WebCrypto iteration ceiling) with unique 16-byte random salts plus server pepper (`AUTH_SESSION_PEPPER`).
   - Super Admin accounts require **TOTP (`aal2`)** with recency checks on sensitive reads and mutations (re-TOTP when the last verification is older than 15 minutes).
   - **Admin access** (`Sistem & Audit › Akses Admin`, each `owner_recent` + reason + audit, never one's own account): add an existing account, reset TOTP, grant/revoke `risk_review`, and revoke access (`super_admins.status = 'disabled'`: owner sessions end and login is refused; the acting admin must still be active, so one active admin always remains). Adding the same account again re-activates it.
   - **Personal data on the console.** Application details answer both phone numbers masked (`0812-xxxx-7890`; under 12 digits only the last four). The owner's name, email and number are read only through `GET /gerai/:slug/kontak` (`Tampilkan Kontak`: `owner_recent`, audited before the answer). `Log Audit` never returns `metadata_json`: `apps/worker/src/admin/audit/detail.ts` names, per action, the keys that may be shown, so a new action shows no details until it is added there. No code writes an address or a number to an audit row, and one typed in the reason of an email lookup or release is redacted; other reasons are kept as typed.
   - **Super Admin self-service and backup second factor (DEC-246).** `/akun` on `owner.`: profile, password change (current password; all other `owner` and `app` sessions revoked), email change (current password + OTP to the new address), session list + revoke. On `app.` the password and email routes answer `403 SUPER_ADMIN_ACCOUNT` for an active Super Admin (that session has no TOTP and no audit row); the emailed password reset stays, because it needs the mailbox and does not remove TOTP. Each Super Admin holds at most one set of **8 single-use recovery codes** (`XXXX-XXXX`, alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, 40 bits, CSPRNG), stored only as `tokenHash(pepper, "totp_recovery", code)` in D1 `super_admin_recovery_codes`; the first set is issued when the first TOTP enrolment is confirmed, a new set needs the current password + recent TOTP and replaces the old one, and a TOTP reset by another admin deletes them. A code may replace the TOTP code at login (`POST /auth/totp/recovery`): it shares the TOTP lock (5 wrong → 15 min), is consumed atomically once, and is audited with the remaining count. Authenticator rotation is two-step: `rotate-start` (current password + recent TOTP) seals a new secret in a 10-minute AES-GCM ticket (purpose `totp_rotate`, bound to the user and to the active authenticator generation, so a ticket dies with any later swap) without touching the active secret; `rotate-confirm` swaps it only after a valid code from the new secret and revokes the other owner sessions. A recovery login with `resetTotp` returns such a ticket directly; the account never goes back to `pending` (a password alone could then enrol an authenticator).
2. **Domain-Isolated Cookies, CSRF & Bearer Separation:**
   - `app.geraiexpress.com` → `__Host-ge_app` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 7-day rolling max).
   - `owner.geraiexpress.com` → `__Host-ge_owner` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 12-hour max).
   - **Device cookie:** a sign-in also sets `__Host-ge_app_device` / `__Host-ge_owner_device` (same attributes, 400 days, `dev_ge_*_device` on local HTTP), a random id per browser and host that logout keeps. `known_devices` stores only its peppered hash. No cookie means a new device; the User-Agent is only the readable name in the email. A row written before the cookie existed (keyed by the User-Agent) is accepted once and replaced. Login and accepting an invitation with an existing account run the check; the demo account never alerts.
   - State-changing requests on `/api/app/*` and `/api/owner/*` enforce Hono `Origin` / CSRF verification.
   - Programmatic `/api/v1/*` and `/mcp` routes accept **`Authorization: Bearer` tokens exclusively** and ignore browser cookies completely.
   - **Cleanup:** the 02:00 WIB cron (`apps/worker/src/cron/prune`) deletes `sessions` (except each user's newest per gerai), `email_otps`, `password_resets` and `auth_throttle` rows that expired at least 30 days ago, at most 5,000 per table per run; each tenant object drops `receiver_score_cache` rows 30 days after their 24 h lifetime with its daily export. The same run, with the same 5,000 bound, also deletes (owner decision 2026-12-25; the periods are a product choice, not a legal minimum):
     - `email_outbox` rows in a terminal state (`sent`, `failed`, `expired`, `suppressed`) more than 90 days after creation. `queued` and `sending` rows stay, and so does the `app-submit:<id>:<submitted_at>` row of an application still `submitted`: the `*/5` cron sends the review emails again when that row is missing.
     - `invitations` more than 12 months (365 days) after they expired, used or not. After that nothing records who invited a Kasir; the membership itself is in `tenant_members`.
     - `known_devices` more than 12 months (365 days) after the last use (`last_seen_at`, control `0028`): a sign-in or the hourly renewal of an open `app` session. A device already known when `0028` ran counts from that moment. A deleted device sends the new-device email again at its next sign-in (gerai owners and Super Admins).
     - `owner_action_codes` and audit logs have no automatic deletion.
3. **Envelope Encryption for Mengantar Credentials (`AES-256-GCM`):**
   - Seller `apiKey` and `webhookSecret` values and the tenant's `encrypted_npwp` (DEC-218) are encrypted with `AES-256-GCM` (random 96-bit IV per ciphertext) using Worker secret `KEK_SECRET` before they are written to the tenant's `GeraiVaultDO` storage (ADR-0006); the platform's own NPWP in `platform_legal_profile` (D1) uses the same encryption, and so do the platform's Mengantar Partner secret and relay secret when a Super Admin saves them in D1 `platform_partner_config` (control `0020`; responses carry only a masked four-character tail).
   - **Read-only demo account (`apps/worker/src/demo/constants.ts`, DEC-255):** one shared login bound to reserved tenant `demo` (intentionally enabled in production as a public read-only showcase), which has its own isolated `GeraiVaultDO`, simulated rates and no live seller key. The server refuses every non-`GET` on `/api/app/*` with `403 DEMO_READ_ONLY` except login, logout, `POST /quotes` and a non-recording `POST /print`; its area search and geocoding are limited to 60 per minute per IP and 120 per minute for the whole account (`429`), because they spend the shared Mengantar read key and the public geocoder; the demo mini-site refuses `Kirim dari Rumah` submissions and its public MCP refuses `create_public_prebooking_inv`; demo rate checks never feed the discount verifier; `POST /api-keys` is refused and `/api/v1` + `/mcp` reject any `gx_live_` key belonging to `demo`; `seed-demo` refuses `409 DEMO_SLUG_CONFLICT` if slug `demo` belongs to any non-demo tenant. Login lockout and new-device alerts are skipped for this account and a password-reset request for it is refused. The workspace shows a `Mode Demo (Hanya Baca)` banner. The demo credentials are constants in the repository, so the account must never hold real data.
   - Plaintext keys are never returned to any UI or API response and are redacted from all upstream URL logs.

---

## 3. Public Tracking Privacy Benchmark (Anti-COD WhatsApp Scam)

Competitor reviews document widespread fraud where COD buyers receive scam WhatsApp transfer requests because public tracking endpoints expose recipient names, phones, or street addresses.

In `geraiexpress-cfv2`, public tracking is server-rendered on the mini-site (`GET /lacak?q=<INV or AWB>`, unlock `POST /lacak/:slug/buka`) and offered to agents through the public MCP tool `track_public_shipment_privacy_safe`; no `/api/public/*` JSON family exists (every `/api/` path on a tenant host is a 404, ADR-0002). Both paths **truncate PII on the server before rendering or serialization**:
- **Returned to anonymous visitors:** `INV`, AWB, courier, current status, status history (label and time), origin and destination district/city, and outlet contact (omitted for dropship, where the sender shows as store initials). The service code is returned only by the MCP tool; no hub scan, hub city or ETA is shown.
- **Masked on server:** sender and recipient names reduced to initials (`Rina Kartika` → `R*** K******`).
- **Physically omitted from anonymous JSON:** sender/recipient/driver phone numbers, street/RT/RW lines, COD Rupiah amount, item descriptions, and POD photo URLs.
- **Verified Unlock Gate:** Entering the **exact last 4 digits of the recipient's phone number** + Turnstile token under strict per-IP rate limiting unlocks the full recipient name of a **delivered** parcel, and nothing else today. No delivery note is shown: the stored `history` category is an English enum, not a consignee note. The POD photo that DEC-207 allows "if supplied by upstream" is **not built**: Mengantar returns `proofHistory[].photo` (order lookup by `order_id`) and, for JNE, `history[].proofUrl`, but the app does not read either field.

---

## 4. Automated CI Release Security Gates
Builds fail closed if:
1. Any `*.map` file is emitted into `dist/` client assets.
2. Static bundle scanning detects `SECRET`, `PARTNER`, `PRIVATE`, or key-shaped literals.
3. Any `/api/app/*` or `/api/owner/*` route lacks explicit auth + role-projection middleware.

---

## 5. Erasing a Contact's Personal Data (`Hapus Data Pribadi`, owner decision 2026-12-25)

`POST /api/app/contacts/{senders,recipients}/:id/erase`, `app_owner` only; no API key or MCP tool has it. The owner reaches it from `Kontak › Arsip` (`?jenis=arsip`, owner only).

1. **When.** Only an archived contact. Refused with `409`, a reason in Indonesian and the INV while one of its shipments has: a return not handed back (`RETURN_OPEN`), an issue, delivery or cancel that is not finished, or a draft that is paid or belongs to Paket Massal (`SHIPMENT_ACTIVE`), a claim, or an `rts` or `damaged` ticket, without an outcome (`CLAIM_OPEN`; an approved claim counts as open until it is paid), or COD money not yet paid to the sender (`COD_PAYOUT_OPEN`). An unpaid counter draft and a Paket Massal batch that has no INVs yet do not refuse: neither can be issued with the erased contact any more.
2. **What.** Irreversible. Name, phone, address, note, shop name and shop phone, WhatsApp verification and the saved Mengantar dropshipper reference leave the contact (spec 01 §2.2); its phone also leaves `receiver_score_cache` and `recipient_risk_index`. The contact stays archived and cannot be edited, verified or put on a parcel, and no contact list or contact search returns it. A repeat answers `already: true` and writes nothing.
3. **What stays.** Shipments keep the party data frozen at issue, and so do Paket Massal rows and `Kirim dari Rumah` pre-bookings; the confirmation says that old shipments keep theirs. Mengantar's own records, such as a saved dropshipper, are not touched.
4. **Audit.** One `contact.erase` row with the contact id and kind, never the old values.
5. **Backups.** Copies made before the erase still hold the old values until they age out. The nightly job deletes a gerai's daily export after 35 days, but only after a new export succeeds, and the second bucket relies on a rule set by hand, so the screen promises no number of days. A restore to a moment before the erase erases the contact again when the gerai is repaired.
