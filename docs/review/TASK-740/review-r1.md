# TASK-740 independent review (R3)

Reviewer: agy, Gemini 4 Neon XHigh, read-only (`git diff | sha256sum` unchanged before/after; diff given inline, no
tools), one round, 2026-12-09. No P1.

## Resolution

| # | Finding | Resolution |
|---|---------|------------|
| 1 | P2 the code is spent before the new key is checked, so a refused key burns it | code checked first, key checked next, code spent only once the key is accepted; key format checked before any work; `Kirim ulang kode` in the form; the form shows the server message (Worker test) |
| 2 | P2 parallel guesses pass the lock check before the fifth wrong entry writes it | each check takes one of five attempts in a single conditional `UPDATE … attempts < 5 RETURNING code_hash`; the fifth wrong entry retires the code and locks the user (Worker test: 10 parallel guesses → attempts 5, then 429) |
| 3 | P2 two requests racing in a no-code state both save a key | not a bypass: in those states (no key yet, or the stored key already refused) neither request needs a code, so the race grants nothing a single request could not; covered by the per-gerai check limit |
| 4 | P2 live Mengantar probes are unthrottled | 10 checks a minute per gerai (`mengantar-key-check:<tenant>`) before every stored-key probe and pasted-key check; the user lock is read before the probe |
| 5 | P3 spending does not re-check expiry | `spend` requires `expires_at > now`, user and tenant (Worker test: a newer code retires the older one) |
| 6 | P3 a new code retires codes of the user's other gerai | retire scoped by `tenant_id` |
| 7 | P3 429 shown under the key field | `TOO_MANY_ATTEMPTS`, `OTP_INVALID`, `KEY_CODE_REQUIRED` shown under the code field |
| 8 | P3 "email sudah terdaftar" + tutorial shown while registration is pending | both only for `existing_account_required`; neutral copy otherwise |
| 9 | P3 positional `INSERT … SELECT *` in migration 0025 | explicit 14-column list |
