// D1 control plane (ADR-0006 §1). Columns, nullability and defaults mirror packages/db/migrations/control/*.sql
// (bidirectional drift test: apps/worker/test/migrations/schema-drift.test.ts).

import { sql } from "drizzle-orm"
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"

export const tenants = sqliteTable("tenants", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  logoR2Key: text("logo_r2_key"),
  contactWhatsapp: text("contact_whatsapp"),
  operatingHoursJson: text("operating_hours_json"),
  status: text("status", { enum: ["draft_application", "pending_review", "active", "suspended"] }).notNull().default("draft_application"),
  routingVersion: integer("routing_version").notNull().default(1),
  maskingEnabled: integer("masking_enabled").notNull().default(0),
  maskingDailyQuota: integer("masking_daily_quota"),
  tierCode: text("tier_code", { enum: ["silver", "gold", "platinum", "titanium"] }).notNull().default("silver"),
  customDomainEnabled: integer("custom_domain_enabled").notNull().default(0),
  apiEnabled: integer("api_enabled").notNull().default(0),
  ownerUserId: text("owner_user_id"),
  createdAt: integer("created_at").notNull(),
  approvedAt: integer("approved_at"),
  updatedAt: integer("updated_at").notNull(),
})

export const tenantMembers = sqliteTable(
  "tenant_members",
  {
    tenantId: text("tenant_id").notNull(),
    userId: text("user_id").notNull(),
    role: text("role", { enum: ["gerai_admin", "cashier"] }).notNull(),
    status: text("status", { enum: ["active", "revoked"] }).notNull().default("active"),
    createdAt: integer("created_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] }), index("tenant_members_user").on(t.userId)],
)

export const tenantSchemaVersions = sqliteTable("tenant_schema_versions", {
  tenantId: text("tenant_id").primaryKey(),
  schemaVersion: integer("schema_version").notNull(),
  state: text("state", { enum: ["ok", "migrating", "recovery"] }).notNull(),
  lastError: text("last_error"),
  updatedAt: integer("updated_at").notNull(),
})

export const tenantHostnames = sqliteTable(
  "tenant_hostnames",
  {
    hostname: text("hostname").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    kind: text("kind", { enum: ["platform_subdomain", "custom"] }).notNull(),
    role: text("role", { enum: ["primary", "redirect"] }).notNull().default("primary"),
    state: text("state", { enum: ["pending", "active", "failed", "moved", "suspended", "purged"] }).notNull(),
    cfCustomHostnameId: text("cf_custom_hostname_id"),
    cfStatus: text("cf_status"),
    cfSslStatus: text("cf_ssl_status"),
    verificationErrorsJson: text("verification_errors_json"),
    dnsBranch: text("dns_branch", { enum: ["subdomain", "root_primary", "www_primary"] }),
    requestId: text("request_id"),
    createdAt: integer("created_at").notNull(),
    activatedAt: integer("activated_at"),
    lastCheckedAt: integer("last_checked_at"),
    probeOkAt: integer("probe_ok_at"),
    deletedAt: integer("deleted_at"),
    sslMethod: text("ssl_method", { enum: ["http", "txt"] }),
    dnsRecordsJson: text("dns_records_json"),
    stateChangedAt: integer("state_changed_at"),
    probeFailures: integer("probe_failures").notNull().default(0),
  },
  (t) => [index("tenant_hostnames_tenant").on(t.tenantId), index("tenant_hostnames_state").on(t.kind, t.state, t.lastCheckedAt)],
)

export const customHostnameQuota = sqliteTable("custom_hostname_quota", {
  id: integer("id").primaryKey(),
  used: integer("used").notNull(),
  allocated: integer("allocated").notNull(),
  hardCap: integer("hard_cap"),
  checkedAt: integer("checked_at").notNull(),
})

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    at: integer("at").notNull(),
    actorType: text("actor_type", { enum: ["user", "super_admin", "system", "api_key"] }).notNull(),
    actorId: text("actor_id"),
    tenantId: text("tenant_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    reason: text("reason"),
    metadataJson: text("metadata_json"),
  },
  (t) => [index("audit_logs_tenant_at").on(t.tenantId, t.at), index("audit_logs_at").on(t.at)],
)

export const shipmentIndex = sqliteTable(
  "shipment_index",
  {
    tenantId: text("tenant_id").notNull(),
    slug: text("slug").notNull(),
    awbNumber: text("awb_number"),
    courierCode: text("courier_code"),
    status: text("status").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    version: integer("version").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.slug] }), index("shipment_index_awb").on(t.awbNumber), index("shipment_index_slug").on(t.slug)],
)


export const alertState = sqliteTable("alert_state", {
  alertKey: text("alert_key").primaryKey(),
  lastSentAt: integer("last_sent_at").notNull(),
  count: integer("count").notNull().default(1),
})

export const emailOutbox = sqliteTable(
  "email_outbox",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id", {
      enum: ["signup_otp", "password_reset", "kasir_invite", "email_change_otp", "application_status", "security_alert", "application_submitted", "admin_new_application", "mengantar_key_otp", "login_code"],
    }).notNull(),
    toEmailHash: text("to_email_hash").notNull(),
    toEmailEncrypted: text("to_email_encrypted"),
    payloadEncrypted: text("payload_encrypted"),
    expiresAt: integer("expires_at").notNull(),
    state: text("state", { enum: ["queued", "sending", "sent", "failed", "expired", "suppressed"] }).notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    leaseUntil: integer("lease_until"),
    createdAt: integer("created_at").notNull(),
    sentAt: integer("sent_at"),
    providerMessageId: text("provider_message_id"),
    lastErrorCode: text("last_error_code"),
  },
  (t) => [index("email_outbox_due").on(t.state, t.nextAttemptAt), index("email_outbox_to").on(t.toEmailHash, t.createdAt)],
)

export const emailSuppressions = sqliteTable("email_suppressions", {
  toEmailHash: text("to_email_hash").primaryKey(),
  reason: text("reason").notNull(),
  createdAt: integer("created_at").notNull(),
})

export const platformLegalProfile = sqliteTable("platform_legal_profile", {
  id: integer("id").primaryKey(),
  legalName: text("legal_name"),
  brandName: text("brand_name").notNull().default("GeraiExpress"),
  entityType: text("entity_type").notNull().default("pt"),
  nib: text("nib"),
  encryptedNpwp: text("encrypted_npwp"),
  aktaNumber: text("akta_number"),
  aktaDate: text("akta_date"),
  skKemenkumhamNumber: text("sk_kemenkumham_number"),
  pseRegistrationNumber: text("pse_registration_number"),
  registeredAddress: text("registered_address"),
  correspondenceAddress: text("correspondence_address"),
  supportEmail: text("support_email"),
  supportWhatsapp: text("support_whatsapp"),
  privacyContactEmail: text("privacy_contact_email"),
  directorName: text("director_name"),
  updatedBy: text("updated_by"),
  updatedAt: integer("updated_at"),
})

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  status: text("status", { enum: ["active", "disabled"] }).notNull().default("active"),
  emailVerifiedAt: integer("email_verified_at").notNull(),
  passwordChangedAt: integer("password_changed_at").notNull(),
  lastLoginAt: integer("last_login_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
})

export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    hostContext: text("host_context", { enum: ["app", "owner"] }).notNull(),
    activeTenantId: text("active_tenant_id"),
    aal: text("aal", { enum: ["aal1", "aal2"] }).notNull().default("aal1"),
    totpVerifiedAt: integer("totp_verified_at"),
    deviceHash: text("device_hash"),
    userAgent: text("user_agent"),
    createdAt: integer("created_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    absoluteExpiresAt: integer("absolute_expires_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => [index("sessions_user").on(t.userId, t.revokedAt)],
)

export const emailOtps = sqliteTable(
  "email_otps",
  {
    id: text("id").primaryKey(),
    purpose: text("purpose", { enum: ["signup", "email_change"] }).notNull(),
    emailHash: text("email_hash").notNull(),
    userId: text("user_id"),
    emailEncrypted: text("email_encrypted").notNull(),
    codeHash: text("code_hash").notNull(),
    ipHash: text("ip_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: integer("expires_at").notNull(),
    consumedAt: integer("consumed_at"),
    ticketHash: text("ticket_hash"),
    ticketExpiresAt: integer("ticket_expires_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("email_otps_email").on(t.emailHash, t.purpose, t.createdAt), index("email_otps_ip").on(t.ipHash, t.createdAt), uniqueIndex("email_otps_ticket").on(t.ticketHash)],
)

/** Sign-in by email code (0031): `user_id` is NULL for an address that may not sign in this way. */
export const loginCodes = sqliteTable(
  "login_codes",
  {
    id: text("id").primaryKey(),
    emailHash: text("email_hash").notNull(),
    userId: text("user_id"),
    codeHash: text("code_hash").notNull(),
    ipHash: text("ip_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: integer("expires_at").notNull(),
    consumedAt: integer("consumed_at"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("login_codes_email").on(t.emailHash, t.createdAt), index("login_codes_user").on(t.userId), index("login_codes_created").on(t.createdAt)],
)

export const passwordResets = sqliteTable(
  "password_resets",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    expiresAt: integer("expires_at").notNull(),
    consumedAt: integer("consumed_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("password_resets_user").on(t.userId, t.createdAt)],
)

export const invitations = sqliteTable(
  "invitations",
  {
    tokenHash: text("token_hash").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    emailHash: text("email_hash").notNull(),
    email: text("email").notNull(),
    role: text("role", { enum: ["cashier", "gerai_admin"] }).notNull(),
    invitedBy: text("invited_by").notNull(),
    expiresAt: integer("expires_at").notNull(),
    consumedAt: integer("consumed_at"),
    consumedBy: text("consumed_by"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("invitations_tenant").on(t.tenantId, t.createdAt)],
)

export const authThrottle = sqliteTable("auth_throttle", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStartedAt: integer("window_started_at").notNull(),
  lockedUntil: integer("locked_until"),
})

export const knownDevices = sqliteTable(
  "known_devices",
  {
    userId: text("user_id").notNull(),
    deviceHash: text("device_hash").notNull(),
    firstSeenAt: integer("first_seen_at").notNull(),
    lastSeenAt: integer("last_seen_at"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deviceHash] })],
)

export const superAdmins = sqliteTable("super_admins", {
  userId: text("user_id").primaryKey(),
  totpSecretEncrypted: text("totp_secret_encrypted"),
  totpState: text("totp_state", { enum: ["pending", "active", "reset"] }).notNull().default("pending"),
  totpLastStep: integer("totp_last_step"),
  enrolledBy: text("enrolled_by"),
  enrolledAt: integer("enrolled_at"),
  status: text("status", { enum: ["active", "disabled"] }).notNull().default("active"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  riskReview: integer("risk_review").notNull().default(0),
})

// DEC-246: single-use Super Admin recovery codes (peppered hash only).
export const superAdminRecoveryCodes = sqliteTable(
  "super_admin_recovery_codes",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    codeHash: text("code_hash").notNull(),
    usedAt: integer("used_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("super_admin_recovery_codes_user").on(t.userId, t.usedAt)],
)

export const tenantApplications = sqliteTable(
  "tenant_applications",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull().unique(),
    applicantUserId: text("applicant_user_id").notNull(),
    state: text("state", { enum: ["draft", "submitted", "approved", "rejected"] }).notNull(),
    businessName: text("business_name").notNull(),
    contactWhatsapp: text("contact_whatsapp").notNull(),
    sellerEmail: text("seller_email").notNull(),
    outletJson: text("outlet_json").notNull(),
    consentMengantarAt: integer("consent_mengantar_at"),
    submittedAt: integer("submitted_at"),
    decidedAt: integer("decided_at"),
    decidedBy: text("decided_by"),
    decisionNonce: text("decision_nonce"),
    decisionReason: text("decision_reason"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [index("tenant_applications_state").on(t.state, t.submittedAt)],
)

export const tenantOnboarding = sqliteTable("tenant_onboarding", {
  tenantId: text("tenant_id").primaryKey(),
  environment: text("environment", { enum: ["sandbox", "production"] }).notNull(),
  onboardingState: text("onboarding_state").notNull(),
  sellerId: text("seller_id"),
  externalUserId: text("external_user_id").notNull(),
  lastErrorCode: text("last_error_code"),
  updatedAt: integer("updated_at").notNull(),
  // DEC-271: Mengantar's verification outcome for a Partner-registered seller (`sellers/list`), null until read.
  sellerKycStatus: text("seller_kyc_status", { enum: ["unverified", "pending", "verified", "rejected"] }),
  sellerEmailVerified: integer("seller_email_verified", { mode: "boolean" }),
  sellerPhoneVerified: integer("seller_phone_verified", { mode: "boolean" }),
  sellerActive: integer("seller_active", { mode: "boolean" }),
  sellerCheckedAt: integer("seller_checked_at"),
})

export const webhookRoutes = sqliteTable(
  "webhook_routes",
  {
    tokenHash: text("token_hash").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    keyVersion: integer("key_version").notNull(),
    state: text("state", { enum: ["active", "rotating", "revoked"] }).notNull(),
    createdAt: integer("created_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (t) => [index("webhook_routes_tenant").on(t.tenantId, t.state)],
)

export const courierServiceCatalog = sqliteTable(
  "courier_service_catalog",
  {
    serviceCode: text("service_code").primaryKey(),
    courierCode: text("courier_code").notNull(),
    courierName: text("courier_name").notNull(),
    displayName: text("display_name").notNull(),
    serviceClass: text("service_class", { enum: ["regular", "cargo"] }).notNull(),
    pickupCapability: text("pickup_capability", { enum: ["pickup_and_drop_off", "pickup_only", "drop_off_only"] }).notNull(),
    codSupported: integer("cod_supported").notNull(),
    minWeightGram: integer("min_weight_gram"),
    maxWeightGram: integer("max_weight_gram"),
    advisoryMaxWeightGram: integer("advisory_max_weight_gram"),
    roundingToleranceGram: integer("rounding_tolerance_gram").notNull().default(300),
    isActive: integer("is_active").notNull().default(1),
    sortOrder: integer("sort_order").notNull(),
    note: text("note"),
    updatedAt: integer("updated_at").notNull(),
    minCodIdr: integer("min_cod_idr"),
    maxCodIdr: integer("max_cod_idr"),
    minGoodsValueIdr: integer("min_goods_value_idr"),
    maxGoodsValueIdr: integer("max_goods_value_idr"),
    dgSupported: integer("dg_supported").notNull().default(0),
    bookingEco: integer("booking_eco").notNull().default(0),
  },
  (t) => [index("courier_service_catalog_courier").on(t.courierCode, t.sortOrder)],
)

export const platformPricingPolicy = sqliteTable("platform_pricing_policy", {
  id: integer("id").primaryKey(),
  defaultDiscountBps: integer("default_discount_bps").notNull(),
  minDiscountBps: integer("min_discount_bps").notNull(),
  maxDiscountBps: integer("max_discount_bps").notNull(),
  applySlaMinutes: integer("apply_sla_minutes").notNull(),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by"),
})

export const courierDiscountPolicy = sqliteTable("courier_discount_policy", {
  courierCode: text("courier_code").primaryKey(),
  defaultDiscountBps: integer("default_discount_bps").notNull(),
  minDiscountBps: integer("min_discount_bps").notNull(),
  maxDiscountBps: integer("max_discount_bps").notNull(),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by"),
})

export const partnerDiscountSchedule = sqliteTable("partner_discount_schedule", {
  courierCode: text("courier_code").primaryKey(),
  masterDiscountBps: integer("master_discount_bps").notNull(),
  extraPromoBps: integer("extra_promo_bps").notNull().default(0),
  extraPromoNote: text("extra_promo_note"),
  platformMarginBps: integer("platform_margin_bps").notNull().default(500),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by"),
})

// TASK-740: 6-digit codes for owner actions on the gerai (replacing a working Mengantar API key); migration 0025.
export const ownerActionCodes = sqliteTable("owner_action_codes", {
  id: text("id").primaryKey(),
  purpose: text("purpose", { enum: ["mengantar_key"] }).notNull(),
  userId: text("user_id").notNull(),
  tenantId: text("tenant_id").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at").notNull(),
  consumedAt: integer("consumed_at"),
  createdAt: integer("created_at").notNull(),
})

// TASK-739: Mengantar's public base discount per service (reference only; migration 0024).
export const mengantarBaseDiscounts = sqliteTable("mengantar_base_discounts", {
  serviceCode: text("service_code").primaryKey(),
  minBps: integer("min_bps").notNull(),
  maxBps: integer("max_bps").notNull(),
  label: text("label"),
  prevMinBps: integer("prev_min_bps"),
  prevMaxBps: integer("prev_max_bps"),
  changedAt: integer("changed_at"),
  observedAt: integer("observed_at").notNull(),
})

export const tenantDiscountRules = sqliteTable(
  "tenant_discount_rules",
  {
    tenantId: text("tenant_id").notNull(),
    serviceCode: text("service_code").notNull(),
    courierCode: text("courier_code").notNull(),
    serviceClass: text("service_class", { enum: ["regular", "cargo"] }).notNull(),
    assignedBps: integer("assigned_bps").notNull(),
    cashbackBps: integer("cashback_bps").notNull().default(0),
    effectiveFrom: integer("effective_from").notNull(),
    applyChannel: text("apply_channel", { enum: ["mengantar_team", "partner_api"] }).notNull().default("mengantar_team"),
    requestedAt: integer("requested_at").notNull(),
    requestSentAt: integer("request_sent_at"),
    appliedAt: integer("applied_at"),
    verifiedAt: integer("verified_at"),
    verificationState: text("verification_state", { enum: ["belum_diterapkan", "sesuai", "selisih"] }).notNull().default("belum_diterapkan"),
    observedBps: integer("observed_bps"),
    observedAt: integer("observed_at"),
    nextCheckAt: integer("next_check_at"),
    checkStep: integer("check_step").notNull().default(0),
    alertedAt: integer("alerted_at"),
    updatedAt: integer("updated_at").notNull(),
    updatedBy: text("updated_by"),
    isOffered: integer("is_offered"),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.serviceCode] }), index("tenant_discount_rules_due").on(t.nextCheckAt), index("tenant_discount_rules_state").on(t.verificationState, t.requestedAt)],
)

export const recipientRiskIndex = sqliteTable(
  "recipient_risk_index",
  {
    phoneHmac: text("phone_hmac").notNull(),
    tenantId: text("tenant_id").notNull(),
    deliveredCount: integer("delivered_count").notNull(),
    rtsCount: integer("rts_count").notNull(),
    lastEventAt: integer("last_event_at").notNull(),
    version: integer("version").notNull(),
  },
  (t) => [primaryKey({ columns: [t.phoneHmac, t.tenantId] })],
)

// TASK-309 daily counters pushed from each tenant object's outbox.
export const tenantDailyStats = sqliteTable(
  "tenant_daily_stats",
  {
    tenantId: text("tenant_id").notNull(),
    day: text("day").notNull(),
    shipments: integer("shipments").notNull(),
    codShipments: integer("cod_shipments").notNull(),
    counterPaidIdr: integer("counter_paid_idr").notNull(),
    cancelled: integer("cancelled").notNull(),
    version: integer("version").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.day] }), index("tenant_daily_stats_day").on(t.day)],
)

// TASK-503 API keys.
export const tenantApiKeys = sqliteTable(
  "tenant_api_keys",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    scopesJson: text("scopes_json").notNull(),
    dailyIssueCapIdr: integer("daily_issue_cap_idr"),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    lastUsedAt: integer("last_used_at"),
    revokedAt: integer("revoked_at"),
    revokedBy: text("revoked_by"),
  },
  (t) => [index("tenant_api_keys_tenant").on(t.tenantId, t.revokedAt)],
)

export const publicApiEvents = sqliteTable(
  "public_api_events",
  {
    tenantId: text("tenant_id").notNull(),
    minute: integer("minute").notNull(),
    outcome: text("outcome").notNull(),
    route: text("route").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.minute, t.outcome, t.route] }), index("public_api_events_minute").on(t.minute), index("public_api_events_outcome_minute").on(t.outcome, t.minute, t.tenantId, t.count)],
)

// Super Admin Mengantar Partner API runtime configuration (secrets encrypted under KEK_SECRET; fallback to Worker env).
export const platformPartnerConfig = sqliteTable("platform_partner_config", {
  id: integer("id").primaryKey(),
  partnerId: text("partner_id"),
  partnerOrigin: text("partner_origin"),
  publicOrigin: text("public_origin"),
  partnerSecretEncrypted: text("partner_secret_encrypted"),
  partnerSecretTail: text("partner_secret_tail"),
  relayUrl: text("relay_url"),
  relaySecretEncrypted: text("relay_secret_encrypted"),
  relaySecretTail: text("relay_secret_tail"),
  updatedBy: text("updated_by"),
  updatedAt: integer("updated_at"),
})

// Restore of a real gerai (docs/runbooks/backups-and-restore.md); an open row (not `released`) keeps the gerai on hold.
export const tenantRestores = sqliteTable(
  "tenant_restores",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    state: text("state", { enum: ["holding", "held", "restoring", "restored", "repaired", "undoing", "undone", "releasing", "released"] }).notNull(),
    priorStatus: text("prior_status", { enum: ["active", "suspended"] }).notNull(),
    reason: text("reason").notNull(),
    requestedBy: text("requested_by").notNull(),
    targetAt: integer("target_at"),
    holdAt: integer("hold_at"),
    snapshotKey: text("snapshot_key"),
    snapshotChecksum: text("snapshot_checksum"),
    undoBookmark: text("undo_bookmark"),
    marker: text("marker"),
    lastError: text("last_error"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    releasedAt: integer("released_at"),
  },
  (t) => [uniqueIndex("tenant_restores_open").on(t.tenantId).where(sql`state != 'released'`)],
)

/** DEC-404: public copy of the gerai that asked to be listed on `/gerai-terdekat`. */
export const geraiDirectory = sqliteTable("gerai_directory", {
  tenantId: text("tenant_id").primaryKey(),
  listed: integer("listed").notNull().default(0),
  name: text("name"),
  street: text("street"),
  district: text("district"),
  city: text("city"),
  latitude: real("latitude"),
  longitude: real("longitude"),
  updatedAt: integer("updated_at").notNull(),
})

/** DEC-411: failed buttons and pages of the gerai workspace per WIB day. Counts and codes only, kept 30 days. */
export const actionFailures = sqliteTable(
  "action_failures",
  {
    day: text("day").notNull(),
    tenantId: text("tenant_id").notNull(),
    action: text("action").notNull(),
    kind: text("kind", { enum: ["rusak", "layanan", "ditolak"] }).notNull(),
    code: text("code").notNull(),
    count: integer("count").notNull().default(1),
    lastAt: integer("last_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.tenantId, t.action, t.kind, t.code] })],
)

/** DEC-412: our own copy of Mengantar's areas, one set per official kecamatan (`kec`). Public data, no tenant. */
export const areas = sqliteTable(
  "areas",
  {
    kec: text("kec").notNull(),
    id: text("id").notNull(),
    kelurahan: text("kelurahan"),
    kecamatan: text("kecamatan"),
    city: text("city"),
    province: text("province"),
    zip: text("zip"),
    word: text("word").notNull(),
  },
  (t) => [primaryKey({ columns: [t.kec, t.id] }), index("areas_word").on(t.word), index("areas_zip").on(t.zip)],
)

/** When each kecamatan was last read from Mengantar; the row `*` exists once all of them have been. */
export const areaSync = sqliteTable("area_sync", {
  kec: text("kec").primaryKey(),
  readAt: integer("read_at").notNull(),
  whole: integer("whole").notNull(),
})
