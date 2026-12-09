-- TASK-740: replacing a working Mengantar API key needs a 6-digit code sent to the owner's login email.
-- (1) email_outbox: widen the template check with 'mengantar_key_otp' (SQLite: rebuild, same columns as 0020).
-- (2) owner_action_codes: one row per code, hashed, bound to the user and the gerai.
CREATE TABLE email_outbox_new (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL CHECK (template_id IN (
    'signup_otp','password_reset','kasir_invite','email_change_otp','application_status','security_alert',
    'application_submitted','admin_new_application','mengantar_key_otp'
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

CREATE TABLE owner_action_codes (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('mengantar_key')),
  user_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX owner_action_codes_user ON owner_action_codes(user_id, purpose, created_at);
