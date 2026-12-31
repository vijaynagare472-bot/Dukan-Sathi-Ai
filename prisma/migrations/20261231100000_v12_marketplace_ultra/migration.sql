-- Additive v12 migration for All-India City-Wise Ad Auction Marketplace

ALTER TABLE "geo_locations"
  ADD COLUMN IF NOT EXISTS "pinCodesJson" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "mergedIntoId" TEXT;

ALTER TABLE "ad_auctions"
  ADD COLUMN IF NOT EXISTS "lateBidExtensionTriggerSec" INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS "extensionDurationSec" INTEGER NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS "maxExtensions" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "extensionsUsed" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "resultProcessingDurationSec" INTEGER NOT NULL DEFAULT 600,
  ADD COLUMN IF NOT EXISTS "resultProcessingEndsAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "autoWinnerConfirm" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "publicationScheduledAt" TIMESTAMP(3);

ALTER TABLE "marketplace_ads"
  ADD COLUMN IF NOT EXISTS "businessSubcategory" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "verifiedBadge" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gifUrlsJson" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "videoThumbnailsJson" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "showCallButton" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "showWhatsappButton" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "showDirections" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "openingTime" TEXT NOT NULL DEFAULT '09:00',
  ADD COLUMN IF NOT EXISTS "closingTime" TEXT NOT NULL DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS "weeklyHoliday" TEXT NOT NULL DEFAULT 'None',
  ADD COLUMN IF NOT EXISTS "isOpenOverride" TEXT NOT NULL DEFAULT 'AUTO',
  ADD COLUMN IF NOT EXISTS "offerTitle" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "offerDetailsJson" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS "buyXGetY" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "formSchemaVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "customFieldsJson" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS "likesCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "commentsCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "savesCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ratingAvg" DECIMAL(3,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "ratingsCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "ad_social_interactions" (
  "id" TEXT NOT NULL,
  "adId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "userName" TEXT NOT NULL DEFAULT '',
  "userAvatarUrl" TEXT,
  "liked" BOOLEAN NOT NULL DEFAULT false,
  "saved" BOOLEAN NOT NULL DEFAULT false,
  "rating" INTEGER,
  "reviewText" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ad_social_interactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ad_social_interactions_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ad_social_interactions_adId_userId_key" ON "ad_social_interactions"("adId", "userId");
CREATE INDEX IF NOT EXISTS "ad_social_interactions_userId_saved_idx" ON "ad_social_interactions"("userId", "saved");
CREATE INDEX IF NOT EXISTS "ad_social_interactions_adId_liked_idx" ON "ad_social_interactions"("adId", "liked");

CREATE TABLE IF NOT EXISTS "ad_comments" (
  "id" TEXT NOT NULL,
  "adId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "userName" TEXT NOT NULL DEFAULT '',
  "userAvatarUrl" TEXT,
  "parentId" TEXT,
  "text" TEXT NOT NULL,
  "likesCount" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "reportedReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ad_comments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ad_comments_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "ad_comments_adId_status_createdAt_idx" ON "ad_comments"("adId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "ad_comments_parentId_idx" ON "ad_comments"("parentId");

CREATE TABLE IF NOT EXISTS "ad_comment_likes" (
  "id" TEXT NOT NULL,
  "commentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ad_comment_likes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ad_comment_likes_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "ad_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ad_comment_likes_commentId_userId_key" ON "ad_comment_likes"("commentId", "userId");

CREATE TABLE IF NOT EXISTS "ad_marketplace_configs" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "pageBuilderJson" JSONB NOT NULL DEFAULT '{}',
  "formSchemaJson" JSONB NOT NULL DEFAULT '{}',
  "top5ConfigJson" JSONB NOT NULL DEFAULT '{}',
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ad_marketplace_configs_pkey" PRIMARY KEY ("id")
);
