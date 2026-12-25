-- Sign-in by email code (spec 05 §2).
-- (1) email_outbox: widen the template check with 'login_code' (SQLite: rebuild, same columns as 0025).
-- (2) login_codes: one row per requested code, hashed. An address that may not sign in this way gets a row too, with
--     user_id NULL and a hash no code can match, so the answers never say whether an account exists.
CREATE TABLE email_outbox_new (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL CHECK (template_id IN (
    'signup_otp','password_reset','kasir_invite','email_change_otp','application_status','security_alert',
    'application_submitted','admin_new_application','mengantar_key_otp','login_code'
  )),
  to_email_hash TEXT NOT NULL,
  to_email_encrypted TEXT,
  payload_encrypted TEXT,
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','failed','expired','suppressed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  lease_until INTEGER,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  provider_message_id TEXT,
  last_error_code TEXT
);
INSERT INTO email_outbox_new (id, template_id, to_email_hash, to_email_encrypted, payload_encrypted, expires_at, state, attempts, next_attempt_at, lease_until, created_at, sent_at, provider_message_id, last_error_code)
  SELECT id, template_id, to_email_hash, to_email_encrypted, payload_encrypted, expires_at, state, attempts, next_attempt_at, lease_until, created_at, sent_at, provider_message_id, last_error_code FROM email_outbox;
DROP TABLE email_outbox;
ALTER TABLE email_outbox_new RENAME TO email_outbox;
CREATE INDEX email_outbox_due ON email_outbox(state, next_attempt_at);
CREATE INDEX email_outbox_to ON email_outbox(to_email_hash, created_at);

CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  user_id TEXT,
  code_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,    -- tries, right or wrong; each is taken before its code is compared
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  revoked_at INTEGER,                     -- replaced by a newer code, or ended by a change of the account
  created_at INTEGER NOT NULL
);
CREATE INDEX login_codes_email ON login_codes(email_hash, created_at);
CREATE INDEX login_codes_user ON login_codes(user_id);
CREATE INDEX login_codes_created ON login_codes(created_at);
