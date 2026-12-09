-- TASK-742 / DEC-271: Mengantar's verification outcome for Partner-registered sellers (Partner docs 2.1.0,
-- `sellers/list`): KYC status, email and phone verified, active flag, and when GeraiExpress last read them.
-- Expand-only: nullable columns, read by the new Worker only.
ALTER TABLE tenant_onboarding ADD COLUMN seller_kyc_status TEXT CHECK (seller_kyc_status IN ('unverified', 'pending', 'verified', 'rejected'));
ALTER TABLE tenant_onboarding ADD COLUMN seller_email_verified INTEGER;
ALTER TABLE tenant_onboarding ADD COLUMN seller_phone_verified INTEGER;
ALTER TABLE tenant_onboarding ADD COLUMN seller_active INTEGER;
ALTER TABLE tenant_onboarding ADD COLUMN seller_checked_at INTEGER;
