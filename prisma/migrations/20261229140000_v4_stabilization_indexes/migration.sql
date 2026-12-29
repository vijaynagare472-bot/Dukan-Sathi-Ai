-- Additive Stabilization & 100k-Scale Composite Indexes Migration (Safe, Non-Destructive)

ALTER TABLE "payment_records" ADD COLUMN IF NOT EXISTS "couponCode" TEXT;
ALTER TABLE "payment_records" ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(12, 2);

CREATE INDEX IF NOT EXISTS "audit_logs_action_createdAt_idx" ON "audit_logs"("action", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_entityType_createdAt_idx" ON "audit_logs"("entityType", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "support_tickets_status_createdAt_idx" ON "support_tickets"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "error_diagnostics_appVersion_createdAt_idx" ON "error_diagnostics"("appVersion", "createdAt");
CREATE INDEX IF NOT EXISTS "error_diagnostics_createdAt_idx" ON "error_diagnostics"("createdAt");

CREATE INDEX IF NOT EXISTS "notification_banners_isActive_language_priority_idx" ON "notification_banners"("isActive", "language", "priority");

CREATE INDEX IF NOT EXISTS "ad_campaigns_status_startsAt_endsAt_idx" ON "ad_campaigns"("status", "startsAt", "endsAt");

CREATE INDEX IF NOT EXISTS "admin_notifications_status_language_publishedAt_idx" ON "admin_notifications"("status", "language", "publishedAt");
