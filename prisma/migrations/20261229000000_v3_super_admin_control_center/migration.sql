-- AlterTable
ALTER TABLE "app_version_configs" ADD COLUMN     "maintenanceMode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "feature_flags" ADD COLUMN     "announcement" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "betaOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "iconName" TEXT NOT NULL DEFAULT 'extension',
ADD COLUMN     "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "minAppVersion" TEXT NOT NULL DEFAULT '8.0.0',
ADD COLUMN     "rolloutPercent" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "targetSegmentsJson" JSONB;

-- AlterTable
ALTER TABLE "notification_banners" ADD COLUMN     "clicks" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ctaLabel" TEXT,
ADD COLUMN     "ctaTarget" TEXT,
ADD COLUMN     "imageUrl" TEXT,
ADD COLUMN     "impressions" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'ALL',
ADD COLUMN     "placement" TEXT NOT NULL DEFAULT 'HOME_CAROUSEL',
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "subtitle" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "remote_config_revisions" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "note" TEXT NOT NULL DEFAULT '',
    "configJson" JSONB NOT NULL,
    "minAppVersion" TEXT NOT NULL DEFAULT '8.0.0',
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "publishedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "remote_config_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic_pages" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT NOT NULL DEFAULT '',
    "pageType" TEXT NOT NULL DEFAULT 'CUSTOM',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "language" TEXT NOT NULL DEFAULT 'ALL',
    "iconName" TEXT NOT NULL DEFAULT 'article',
    "showInQuickActions" BOOLEAN NOT NULL DEFAULT false,
    "showInMore" BOOLEAN NOT NULL DEFAULT true,
    "sectionsJson" JSONB NOT NULL,
    "themeJson" JSONB,
    "visibilityRulesJson" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dynamic_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "theme_presets" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'LIGHT',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "tokensJson" JSONB NOT NULL,
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "theme_presets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_campaigns" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "ctaLabel" TEXT NOT NULL DEFAULT 'Learn More',
    "creativeType" TEXT NOT NULL DEFAULT 'IMAGE',
    "creativeUrl" TEXT NOT NULL DEFAULT '',
    "creativeSizesJson" JSONB,
    "destinationType" TEXT NOT NULL DEFAULT 'INTERNAL',
    "destinationTarget" TEXT NOT NULL DEFAULT '',
    "targetScreensJson" JSONB,
    "targetPlansJson" JSONB,
    "targetCategoriesJson" JSONB,
    "targetCitiesJson" JSONB,
    "priority" INTEGER NOT NULL DEFAULT 10,
    "frequencyCap" INTEGER NOT NULL DEFAULT 5,
    "perUserLimit" INTEGER NOT NULL DEFAULT 20,
    "abVariant" TEXT NOT NULL DEFAULT 'A',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_placements" (
    "id" TEXT NOT NULL,
    "slotKey" TEXT NOT NULL,
    "screenKey" TEXT NOT NULL,
    "position" TEXT NOT NULL DEFAULT 'TOP',
    "widthDp" INTEGER NOT NULL DEFAULT 360,
    "heightDp" INTEGER NOT NULL DEFAULT 112,
    "frequencySeconds" INTEGER NOT NULL DEFAULT 30,
    "campaignId" TEXT,
    "displayRulesJson" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cms_articles" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'HELP',
    "language" TEXT NOT NULL DEFAULT 'en',
    "title" TEXT NOT NULL,
    "bodyMarkdown" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 10,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cms_articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_notifications" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "language" TEXT NOT NULL DEFAULT 'ALL',
    "ctaTarget" TEXT,
    "targetSegmentJson" JSONB,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "scheduledFor" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'BANNER',
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "tagsJson" JSONB,
    "uploadedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plan_configs" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "monthlyPrice" DECIMAL(10,2) NOT NULL,
    "yearlyPrice" DECIMAL(10,2) NOT NULL,
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "featuresJson" JSONB NOT NULL,
    "limitsJson" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plan_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_role_definitions" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "permissionsJson" JSONB NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_role_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_role_assignments" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "remote_config_revisions_version_key" ON "remote_config_revisions"("version");

-- CreateIndex
CREATE INDEX "remote_config_revisions_status_updatedAt_idx" ON "remote_config_revisions"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "dynamic_pages_slug_key" ON "dynamic_pages"("slug");

-- CreateIndex
CREATE INDEX "dynamic_pages_status_language_idx" ON "dynamic_pages"("status", "language");

-- CreateIndex
CREATE INDEX "theme_presets_status_idx" ON "theme_presets"("status");

-- CreateIndex
CREATE INDEX "ad_campaigns_status_priority_idx" ON "ad_campaigns"("status", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "ad_placements_slotKey_key" ON "ad_placements"("slotKey");

-- CreateIndex
CREATE INDEX "cms_articles_category_isPublished_idx" ON "cms_articles"("category", "isPublished");

-- CreateIndex
CREATE UNIQUE INDEX "cms_articles_slug_language_key" ON "cms_articles"("slug", "language");

-- CreateIndex
CREATE INDEX "admin_notifications_status_createdAt_idx" ON "admin_notifications"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_key_key" ON "media_assets"("key");

-- CreateIndex
CREATE INDEX "media_assets_category_createdAt_idx" ON "media_assets"("category", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plan_configs_code_key" ON "subscription_plan_configs"("code");

-- CreateIndex
CREATE UNIQUE INDEX "admin_role_definitions_code_key" ON "admin_role_definitions"("code");

-- CreateIndex
CREATE UNIQUE INDEX "admin_role_assignments_userId_roleId_key" ON "admin_role_assignments"("userId", "roleId");

-- AddForeignKey
ALTER TABLE "ad_placements" ADD CONSTRAINT "ad_placements_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ad_campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_role_assignments" ADD CONSTRAINT "admin_role_assignments_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "admin_role_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

