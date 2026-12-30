-- Additive v8 migration: Banners slider/GIF/MP4, Marketing Campaigns, Rich Ads & Frequency Controls,
-- Dynamic GIF Icon Manager, Media metadata/dedupe, and Time-bucketed Analytics + Failure tracking.

ALTER TABLE "notification_banners"
  ADD COLUMN IF NOT EXISTS "mediaType" TEXT NOT NULL DEFAULT 'IMAGE',
  ADD COLUMN IF NOT EXISTS "fallbackImageUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "clickActionType" TEXT NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN IF NOT EXISTS "displayOrder" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "aspectRatio" TEXT NOT NULL DEFAULT '16:5',
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
  ADD COLUMN IF NOT EXISTS "scheduledFor" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "campaignId" TEXT,
  ADD COLUMN IF NOT EXISTS "mediaErrors" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "notification_banners_status_displayOrder_idx" ON "notification_banners"("status", "displayOrder");

CREATE TABLE IF NOT EXISTS "marketing_campaigns" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "targetPlansJson" JSONB,
  "targetLanguagesJson" JSONB,
  "abTestingEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "marketing_campaigns_status_startsAt_endsAt_idx" ON "marketing_campaigns"("status", "startsAt", "endsAt");

ALTER TABLE "ad_campaigns"
  ADD COLUMN IF NOT EXISTS "campaignId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceType" TEXT NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN IF NOT EXISTS "format" TEXT NOT NULL DEFAULT 'NATIVE_CARD',
  ADD COLUMN IF NOT EXISTS "fallbackImageUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "cooldownSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "repeatAfterScroll" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "dismissible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "rememberDismissed" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "maxTotalImpressions" INTEGER,
  ADD COLUMN IF NOT EXISTS "dismissals" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "mediaErrors" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "ad_placements"
  ADD COLUMN IF NOT EXISTS "displayOrder" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "maxImpressions" INTEGER,
  ADD COLUMN IF NOT EXISTS "startsAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "endsAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "targetSegmentsJson" JSONB,
  ADD COLUMN IF NOT EXISTS "backgroundHex" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "borderHex" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "borderRadius" INTEGER NOT NULL DEFAULT 18;

ALTER TABLE "media_assets"
  ADD COLUMN IF NOT EXISTS "title" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "widthPx" INTEGER,
  ADD COLUMN IF NOT EXISTS "heightPx" INTEGER,
  ADD COLUMN IF NOT EXISTS "durationMs" INTEGER,
  ADD COLUMN IF NOT EXISTS "sha256" TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "media_assets_sha256_idx" ON "media_assets"("sha256");

CREATE TABLE IF NOT EXISTS "dynamic_icon_configs" (
  "id" TEXT NOT NULL,
  "iconKey" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "groupName" TEXT NOT NULL DEFAULT 'QUICK_ACTION',
  "defaultIconName" TEXT NOT NULL DEFAULT 'extension',
  "assetId" TEXT,
  "mediaUrl" TEXT NOT NULL DEFAULT '',
  "mediaType" TEXT NOT NULL DEFAULT 'DEFAULT',
  "widthDp" INTEGER NOT NULL DEFAULT 28,
  "heightDp" INTEGER NOT NULL DEFAULT 28,
  "animationSpeed" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  "displayMode" TEXT NOT NULL DEFAULT 'CONTAIN',
  "animationEnabled" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "sizeBytes" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dynamic_icon_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "dynamic_icon_configs_iconKey_key" ON "dynamic_icon_configs"("iconKey");
CREATE INDEX IF NOT EXISTS "dynamic_icon_configs_groupName_iconKey_idx" ON "dynamic_icon_configs"("groupName", "iconKey");

CREATE TABLE IF NOT EXISTS "dynamic_icon_revisions" (
  "id" TEXT NOT NULL,
  "iconKey" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "mediaUrl" TEXT NOT NULL DEFAULT '',
  "mediaType" TEXT NOT NULL DEFAULT 'DEFAULT',
  "widthDp" INTEGER NOT NULL DEFAULT 28,
  "heightDp" INTEGER NOT NULL DEFAULT 28,
  "animationSpeed" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  "displayMode" TEXT NOT NULL DEFAULT 'CONTAIN',
  "animationEnabled" BOOLEAN NOT NULL DEFAULT true,
  "changedByUserId" TEXT,
  "note" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dynamic_icon_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "dynamic_icon_revisions_iconKey_createdAt_idx" ON "dynamic_icon_revisions"("iconKey", "createdAt");

CREATE TABLE IF NOT EXISTS "remote_media_daily_stats" (
  "id" TEXT NOT NULL,
  "dayKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "placementKey" TEXT NOT NULL DEFAULT 'ALL',
  "campaignId" TEXT NOT NULL DEFAULT '',
  "impressions" INTEGER NOT NULL DEFAULT 0,
  "uniqueApprox" INTEGER NOT NULL DEFAULT 0,
  "clicks" INTEGER NOT NULL DEFAULT 0,
  "conversions" INTEGER NOT NULL DEFAULT 0,
  "dismissals" INTEGER NOT NULL DEFAULT 0,
  "mediaErrors" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "remote_media_daily_stats_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "remote_media_daily_stats_dayKey_kind_targetId_placementKey_key" ON "remote_media_daily_stats"("dayKey", "kind", "targetId", "placementKey");
CREATE INDEX IF NOT EXISTS "remote_media_daily_stats_dayKey_kind_idx" ON "remote_media_daily_stats"("dayKey", "kind");
CREATE INDEX IF NOT EXISTS "remote_media_daily_stats_campaignId_dayKey_idx" ON "remote_media_daily_stats"("campaignId", "dayKey");
