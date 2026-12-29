-- Additive migration for Enterprise Notification Suite (segments, templates, quiet hours, rate limits, A/B, rich actions & engagement analytics)

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "notifyMarketing" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "notifyAlerts" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "notifyUpdates" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "notifyBilling" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "admin_notifications"
  ADD COLUMN IF NOT EXISTS "category" TEXT NOT NULL DEFAULT 'MARKETING',
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "iconName" TEXT,
  ADD COLUMN IF NOT EXISTS "actionsJson" JSONB,
  ADD COLUMN IF NOT EXISTS "translationsJson" JSONB,
  ADD COLUMN IF NOT EXISTS "segmentId" TEXT,
  ADD COLUMN IF NOT EXISTS "templateId" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduleMode" TEXT NOT NULL DEFAULT 'ABSOLUTE',
  ADD COLUMN IF NOT EXISTS "localSendTime" TEXT,
  ADD COLUMN IF NOT EXISTS "recurrenceRule" TEXT,
  ADD COLUMN IF NOT EXISTS "timezoneStrategy" TEXT NOT NULL DEFAULT 'SERVER',
  ADD COLUMN IF NOT EXISTS "respectQuietHours" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "quietStartHour" INTEGER NOT NULL DEFAULT 22,
  ADD COLUMN IF NOT EXISTS "quietEndHour" INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS "abEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "abVariantBTitle" TEXT,
  ADD COLUMN IF NOT EXISTS "abVariantBBody" TEXT,
  ADD COLUMN IF NOT EXISTS "abSplitPercent" INTEGER NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS "syncInApp" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "triggeredByEvent" TEXT,
  ADD COLUMN IF NOT EXISTS "approvalStatus" TEXT NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS "approvedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT,
  ADD COLUMN IF NOT EXISTS "holdUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveredCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "openCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "conversionCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "retryAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT;

CREATE INDEX IF NOT EXISTS "admin_notifications_approvalStatus_status_idx" ON "admin_notifications"("approvalStatus", "status");

ALTER TABLE "device_push_tokens"
  ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS "city" TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "device_push_tokens_isActive_city_idx" ON "device_push_tokens"("isActive", "city");

ALTER TABLE "notification_delivery_logs"
  ADD COLUMN IF NOT EXISTS "abVariant" TEXT NOT NULL DEFAULT 'A',
  ADD COLUMN IF NOT EXISTS "channelUsed" TEXT NOT NULL DEFAULT 'PUSH',
  ADD COLUMN IF NOT EXISTS "deviceTimezone" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "renderedTitle" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "renderedBody" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "scheduledDeliveryAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "openedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "clickedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "convertedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "notification_delivery_logs_status_scheduledDeliveryAt_idx" ON "notification_delivery_logs"("status", "scheduledDeliveryAt");

CREATE TABLE IF NOT EXISTS "notification_segments" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "rulesJson" JSONB NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_segments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "notification_templates" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'MARKETING',
  "language" TEXT NOT NULL DEFAULT 'ALL',
  "titleTemplate" TEXT NOT NULL,
  "bodyTemplate" TEXT NOT NULL,
  "ctaTarget" TEXT,
  "imageUrl" TEXT,
  "actionsJson" JSONB,
  "translationsJson" JSONB,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "notification_rate_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "maxPerHour" INTEGER NOT NULL DEFAULT 1000,
  "maxCampaignsPerHour" INTEGER NOT NULL DEFAULT 10,
  "quietStartHour" INTEGER NOT NULL DEFAULT 22,
  "quietEndHour" INTEGER NOT NULL DEFAULT 7,
  "requireApprovalForUrgent" BOOLEAN NOT NULL DEFAULT true,
  "undoHoldSeconds" INTEGER NOT NULL DEFAULT 30,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "notification_rate_settings_pkey" PRIMARY KEY ("id")
);
