-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "districtName" TEXT,
ADD COLUMN     "geoLocationId" TEXT,
ADD COLUMN     "stateName" TEXT,
ADD COLUMN     "villageName" TEXT;

-- AlterTable
ALTER TABLE "dynamic_icon_configs" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "marketing_campaigns" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "remote_media_daily_stats" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "geo_locations" (
    "id" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'CITY',
    "country" TEXT NOT NULL DEFAULT 'India',
    "state" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "village" TEXT,
    "normalizedKey" TEXT NOT NULL,
    "defaultSlotCapacity" INTEGER NOT NULL DEFAULT 50,
    "startingBid" DECIMAL(12,2) NOT NULL DEFAULT 500,
    "minBidIncrement" DECIMAL(12,2) NOT NULL DEFAULT 50,
    "villageAuctionsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "geo_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_payment_gateway_configs" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "mode" TEXT NOT NULL DEFAULT 'BOTH',
    "razorpayEnabled" BOOLEAN NOT NULL DEFAULT true,
    "razorpayKeyId" TEXT,
    "upiEnabled" BOOLEAN NOT NULL DEFAULT true,
    "upiId" TEXT NOT NULL DEFAULT '',
    "upiPayeeName" TEXT NOT NULL DEFAULT 'Dukan Sathi Marketplace',
    "upiQrUrl" TEXT,
    "upiInstructions" TEXT NOT NULL DEFAULT 'Pay via UPI and submit the 12-digit UTR/reference ID for verification.',
    "requireUpiScreenshot" BOOLEAN NOT NULL DEFAULT true,
    "paymentDeadlineHours" INTEGER NOT NULL DEFAULT 24,
    "winnerConfirmHours" INTEGER NOT NULL DEFAULT 48,
    "allowedGeoLevelsJson" JSONB NOT NULL DEFAULT '["STATE","DISTRICT","CITY"]',
    "termsAndConditions" TEXT NOT NULL DEFAULT 'Advertisements must comply with local laws and platform moderation rules.',
    "refundPolicy" TEXT NOT NULL DEFAULT 'Duplicate slot bookings and cancelled auctions are refunded after verification.',
    "notificationCooldownSec" INTEGER NOT NULL DEFAULT 120,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_payment_gateway_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_auctions" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "geoLocationId" TEXT NOT NULL,
    "geoLevel" TEXT NOT NULL DEFAULT 'CITY',
    "normalizedGeoKey" TEXT NOT NULL,
    "roundNumber" INTEGER NOT NULL DEFAULT 1,
    "slotCapacity" INTEGER NOT NULL DEFAULT 50,
    "startingBid" DECIMAL(12,2) NOT NULL,
    "minBidIncrement" DECIMAL(12,2) NOT NULL,
    "adDurationDays" INTEGER NOT NULL DEFAULT 30,
    "lifecycleStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "paymentDeadlineAt" TIMESTAMP(3),
    "paymentRequired" BOOLEAN NOT NULL DEFAULT true,
    "pausedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledReason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_auctions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketplace_ads" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "geoLocationId" TEXT NOT NULL,
    "geoLevel" TEXT NOT NULL DEFAULT 'CITY',
    "normalizedGeoKey" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "village" TEXT,
    "pinCode" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "businessCategory" TEXT NOT NULL,
    "businessDescription" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "businessAddress" TEXT NOT NULL,
    "logoUrl" TEXT,
    "coverImageUrl" TEXT NOT NULL,
    "bannerImageUrl" TEXT,
    "mediaGalleryJson" JSONB NOT NULL DEFAULT '[]',
    "videoUrlsJson" JSONB NOT NULL DEFAULT '[]',
    "mobile" TEXT NOT NULL,
    "whatsappNumber" TEXT NOT NULL,
    "email" TEXT,
    "website" TEXT,
    "mapLink" TEXT,
    "title" TEXT NOT NULL,
    "offerHeadline" TEXT NOT NULL,
    "offerDescription" TEXT NOT NULL,
    "productDetails" TEXT NOT NULL DEFAULT '',
    "originalPrice" DECIMAL(12,2),
    "offerPrice" DECIMAL(12,2),
    "discountPercent" INTEGER,
    "offerStartsAt" TIMESTAMP(3),
    "offerExpiresAt" TIMESTAMP(3),
    "termsAndConditions" TEXT,
    "lifecycleStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "currentRank" INTEGER,
    "highestBidAmount" DECIMAL(12,2),
    "slotNumber" INTEGER,
    "rejectionReason" TEXT,
    "adminAuditNote" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "impressionsCount" INTEGER NOT NULL DEFAULT 0,
    "uniqueViewsCount" INTEGER NOT NULL DEFAULT 0,
    "clicksCount" INTEGER NOT NULL DEFAULT 0,
    "whatsappClicksCount" INTEGER NOT NULL DEFAULT 0,
    "callClicksCount" INTEGER NOT NULL DEFAULT 0,
    "websiteClicksCount" INTEGER NOT NULL DEFAULT 0,
    "mapClicksCount" INTEGER NOT NULL DEFAULT 0,
    "videoViewsCount" INTEGER NOT NULL DEFAULT 0,
    "offerInteractionsCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketplace_ads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_auction_bids" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "adId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "serverSequence" INTEGER NOT NULL DEFAULT 0,
    "serverTimestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientRequestId" TEXT,
    "rankAtPlacement" INTEGER,
    "isValid" BOOLEAN NOT NULL DEFAULT true,
    "suspiciousFlag" BOOLEAN NOT NULL DEFAULT false,
    "suspiciousReason" TEXT,

    CONSTRAINT "ad_auction_bids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_slot_reservations" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "slotNumber" INTEGER NOT NULL,
    "adId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bidAmount" DECIMAL(12,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROVISIONAL',
    "paymentStatus" TEXT NOT NULL DEFAULT 'UNPAID',
    "adminConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "conflictNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_slot_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_payment_transactions" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "adId" TEXT NOT NULL,
    "reservationId" TEXT,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "razorpaySignature" TEXT,
    "upiReferenceId" TEXT,
    "upiPayerVpa" TEXT,
    "upiScreenshotUrl" TEXT,
    "verifiedByAdminId" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "isDuplicateConflict" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_payment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_refund_requests" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "auctionId" TEXT,
    "adId" TEXT,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REFUND_REQUESTED',
    "refundReference" TEXT,
    "razorpayRefundId" TEXT,
    "approvedByAdminId" TEXT,
    "rejectedReason" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_refund_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_slot_requests" (
    "id" TEXT NOT NULL,
    "geoLocationId" TEXT NOT NULL,
    "auctionId" TEXT,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cityName" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "contactNumber" TEXT NOT NULL,
    "requestedSlots" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approvedSlotsAdded" INTEGER NOT NULL DEFAULT 0,
    "adminNote" TEXT,
    "reviewedByAdminId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_slot_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_performance_events" (
    "id" TEXT NOT NULL,
    "adId" TEXT NOT NULL,
    "cityNormalizedKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "viewerBusinessId" TEXT,
    "viewerUserId" TEXT,
    "dayKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_performance_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_notification_rules" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "titleEn" TEXT NOT NULL,
    "bodyEn" TEXT NOT NULL,
    "titleHi" TEXT NOT NULL,
    "bodyHi" TEXT NOT NULL,
    "titleMr" TEXT NOT NULL,
    "bodyMr" TEXT NOT NULL,
    "cooldownSec" INTEGER NOT NULL DEFAULT 120,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_notification_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_notification_throttles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_notification_throttles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_moderation_reports" (
    "id" TEXT NOT NULL,
    "adId" TEXT NOT NULL,
    "reporterUserId" TEXT,
    "reason" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reviewedByAdminId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ad_moderation_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ad_business_categories" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BUSINESS',
    "nameEn" TEXT NOT NULL,
    "nameHi" TEXT NOT NULL,
    "nameMr" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ad_business_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "geo_locations_normalizedKey_key" ON "geo_locations"("normalizedKey");

-- CreateIndex
CREATE INDEX "geo_locations_level_state_district_city_idx" ON "geo_locations"("level", "state", "district", "city");

-- CreateIndex
CREATE INDEX "geo_locations_isActive_level_idx" ON "geo_locations"("isActive", "level");

-- CreateIndex
CREATE INDEX "ad_auctions_normalizedGeoKey_lifecycleStatus_idx" ON "ad_auctions"("normalizedGeoKey", "lifecycleStatus");

-- CreateIndex
CREATE INDEX "ad_auctions_geoLocationId_roundNumber_idx" ON "ad_auctions"("geoLocationId", "roundNumber");

-- CreateIndex
CREATE INDEX "ad_auctions_lifecycleStatus_endsAt_idx" ON "ad_auctions"("lifecycleStatus", "endsAt");

-- CreateIndex
CREATE INDEX "marketplace_ads_normalizedGeoKey_lifecycleStatus_currentRan_idx" ON "marketplace_ads"("normalizedGeoKey", "lifecycleStatus", "currentRank");

-- CreateIndex
CREATE INDEX "marketplace_ads_auctionId_currentRank_idx" ON "marketplace_ads"("auctionId", "currentRank");

-- CreateIndex
CREATE INDEX "marketplace_ads_businessId_createdAt_idx" ON "marketplace_ads"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "ad_auction_bids_auctionId_amount_serverTimestamp_serverSequ_idx" ON "ad_auction_bids"("auctionId", "amount", "serverTimestamp", "serverSequence");

-- CreateIndex
CREATE INDEX "ad_auction_bids_userId_serverTimestamp_idx" ON "ad_auction_bids"("userId", "serverTimestamp");

-- CreateIndex
CREATE UNIQUE INDEX "ad_auction_bids_auctionId_clientRequestId_key" ON "ad_auction_bids"("auctionId", "clientRequestId");

-- CreateIndex
CREATE INDEX "ad_slot_reservations_auctionId_slotNumber_status_idx" ON "ad_slot_reservations"("auctionId", "slotNumber", "status");

-- CreateIndex
CREATE INDEX "ad_slot_reservations_adId_status_idx" ON "ad_slot_reservations"("adId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ad_payment_transactions_idempotencyKey_key" ON "ad_payment_transactions"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ad_payment_transactions_razorpayOrderId_key" ON "ad_payment_transactions"("razorpayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "ad_payment_transactions_razorpayPaymentId_key" ON "ad_payment_transactions"("razorpayPaymentId");

-- CreateIndex
CREATE INDEX "ad_payment_transactions_auctionId_status_idx" ON "ad_payment_transactions"("auctionId", "status");

-- CreateIndex
CREATE INDEX "ad_payment_transactions_businessId_createdAt_idx" ON "ad_payment_transactions"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "ad_payment_transactions_upiReferenceId_idx" ON "ad_payment_transactions"("upiReferenceId");

-- CreateIndex
CREATE UNIQUE INDEX "ad_refund_requests_idempotencyKey_key" ON "ad_refund_requests"("idempotencyKey");

-- CreateIndex
CREATE INDEX "ad_refund_requests_status_createdAt_idx" ON "ad_refund_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ad_refund_requests_businessId_createdAt_idx" ON "ad_refund_requests"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "ad_slot_requests_status_createdAt_idx" ON "ad_slot_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ad_slot_requests_geoLocationId_status_idx" ON "ad_slot_requests"("geoLocationId", "status");

-- CreateIndex
CREATE INDEX "ad_performance_events_adId_dayKey_eventType_idx" ON "ad_performance_events"("adId", "dayKey", "eventType");

-- CreateIndex
CREATE INDEX "ad_performance_events_cityNormalizedKey_dayKey_idx" ON "ad_performance_events"("cityNormalizedKey", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "ad_notification_rules_eventKey_key" ON "ad_notification_rules"("eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "ad_notification_throttles_userId_auctionId_eventKey_key" ON "ad_notification_throttles"("userId", "auctionId", "eventKey");

-- CreateIndex
CREATE INDEX "ad_moderation_reports_status_createdAt_idx" ON "ad_moderation_reports"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ad_business_categories_kind_nameEn_key" ON "ad_business_categories"("kind", "nameEn");

-- AddForeignKey
ALTER TABLE "ad_auctions" ADD CONSTRAINT "ad_auctions_geoLocationId_fkey" FOREIGN KEY ("geoLocationId") REFERENCES "geo_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_ads" ADD CONSTRAINT "marketplace_ads_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "ad_auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_ads" ADD CONSTRAINT "marketplace_ads_geoLocationId_fkey" FOREIGN KEY ("geoLocationId") REFERENCES "geo_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_auction_bids" ADD CONSTRAINT "ad_auction_bids_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "ad_auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_auction_bids" ADD CONSTRAINT "ad_auction_bids_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_slot_reservations" ADD CONSTRAINT "ad_slot_reservations_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "ad_auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_slot_reservations" ADD CONSTRAINT "ad_slot_reservations_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_payment_transactions" ADD CONSTRAINT "ad_payment_transactions_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "ad_auctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_payment_transactions" ADD CONSTRAINT "ad_payment_transactions_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_refund_requests" ADD CONSTRAINT "ad_refund_requests_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "ad_payment_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_slot_requests" ADD CONSTRAINT "ad_slot_requests_geoLocationId_fkey" FOREIGN KEY ("geoLocationId") REFERENCES "geo_locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_slot_requests" ADD CONSTRAINT "ad_slot_requests_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "ad_auctions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_performance_events" ADD CONSTRAINT "ad_performance_events_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_moderation_reports" ADD CONSTRAINT "ad_moderation_reports_adId_fkey" FOREIGN KEY ("adId") REFERENCES "marketplace_ads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

