-- AlterTable
ALTER TABLE "business_settings" ADD COLUMN     "billLook" JSONB;

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "city" TEXT,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "lastName" TEXT,
ADD COLUMN     "middleName" TEXT,
ADD COLUMN     "ownerMobile" TEXT,
ADD COLUMN     "pinCode" TEXT,
ADD COLUMN     "upiId" TEXT;

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "clientUuid" TEXT;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "clientUuid" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "preferredLang" TEXT NOT NULL DEFAULT 'hi',
ADD COLUMN     "syncVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "whatsappOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappOptedOut" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "clientUuid" TEXT,
ADD COLUMN     "customCategory" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual';

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "clientUuid" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "hsn" TEXT,
ADD COLUMN     "photoPreset" TEXT,
ADD COLUMN     "photoUrl" TEXT,
ADD COLUMN     "syncVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "clientUuid" TEXT;

-- AlterTable
ALTER TABLE "sale_items" ADD COLUMN     "hsn" TEXT,
ADD COLUMN     "unit" TEXT;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "clientUuid" TEXT,
ADD COLUMN     "customerMobile" TEXT,
ADD COLUMN     "deliveryAddress" TEXT,
ADD COLUMN     "deliveryCharge" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "payBreakdown" JSONB,
ADD COLUMN     "roundOff" DECIMAL(8,2) NOT NULL DEFAULT 0,
ADD COLUMN     "syncVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "taxInclusive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tempBuyerName" TEXT;

-- AlterTable
ALTER TABLE "staff" ADD COLUMN     "clientUuid" TEXT;

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "clientUuid" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "avatarUrl" TEXT,
ADD COLUMN     "firstName" TEXT,
ADD COLUMN     "googleSub" TEXT,
ADD COLUMN     "lastName" TEXT,
ADD COLUMN     "middleName" TEXT;

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_ledger_entries" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "clientUuid" TEXT,
    "idempotencyKey" TEXT,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" TEXT,
    "note" TEXT,
    "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_drawer_entries" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "saleId" TEXT,
    "clientUuid" TEXT,
    "kind" TEXT NOT NULL,
    "denom" INTEGER NOT NULL,
    "delta" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_drawer_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_operations" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "opId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "clientUuid" TEXT,
    "serverId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'APPLIED',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_payment_orders" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "saleId" TEXT,
    "razorpayOrderId" TEXT,
    "razorpayQrId" TEXT,
    "razorpayPaymentId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "upiId" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "verifiedViaWebhook" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_payment_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_shop_configs" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL DEFAULT '',
    "wabaId" TEXT NOT NULL DEFAULT '',
    "displayPhoneNumber" TEXT NOT NULL DEFAULT '',
    "verifiedName" TEXT NOT NULL DEFAULT '',
    "accessTokenEnc" TEXT NOT NULL DEFAULT '',
    "connectionStatus" TEXT NOT NULL DEFAULT 'DISCONNECTED',
    "autoBillSend" BOOLEAN NOT NULL DEFAULT true,
    "autoPaymentReminder" BOOLEAN NOT NULL DEFAULT true,
    "reminderIntervalDays" INTEGER NOT NULL DEFAULT 3,
    "invoiceTemplateName" TEXT NOT NULL DEFAULT 'dukan_sathi_invoice_delivery',
    "reminderTemplateName" TEXT NOT NULL DEFAULT 'dukan_sathi_payment_reminder',
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_shop_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_templates" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "metaTemplateName" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'hi',
    "category" TEXT NOT NULL DEFAULT 'UTILITY',
    "approvalStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
    "bodyPreview" TEXT NOT NULL DEFAULT '',
    "variables" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_messages" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT,
    "saleId" TEXT,
    "recipientPhone" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'OUTBOUND',
    "templateName" TEXT NOT NULL DEFAULT '',
    "bodyPreview" TEXT NOT NULL DEFAULT '',
    "providerMessageId" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "errorCode" TEXT NOT NULL DEFAULT '',
    "errorMessage" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_webhook_events" (
    "id" TEXT NOT NULL,
    "eventDedupeKey" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL DEFAULT '',
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL DEFAULT '',
    "customerMobile" TEXT NOT NULL DEFAULT '',
    "errorRefId" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'general',
    "feature" TEXT NOT NULL DEFAULT 'general',
    "problemDescription" TEXT NOT NULL,
    "additionalDetails" TEXT NOT NULL DEFAULT '',
    "appVersion" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedStaff" TEXT NOT NULL DEFAULT '',
    "adminReply" TEXT NOT NULL DEFAULT '',
    "internalNotes" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "error_diagnostics" (
    "id" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "feature" TEXT NOT NULL DEFAULT 'general',
    "category" TEXT NOT NULL DEFAULT 'general',
    "internalMessage" TEXT NOT NULL,
    "appVersion" TEXT NOT NULL DEFAULT '',
    "deviceInfo" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "error_diagnostics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "featureId" TEXT NOT NULL,
    "featureName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "subscriptionRequirement" TEXT NOT NULL DEFAULT 'FREE',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("featureId")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "discountType" TEXT NOT NULL DEFAULT 'PERCENT',
    "discountValue" DECIMAL(10,2) NOT NULL,
    "applicablePlan" TEXT,
    "maxUses" INTEGER NOT NULL DEFAULT 100,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_records" (
    "id" TEXT NOT NULL,
    "referrerBusinessId" TEXT NOT NULL,
    "referredBusinessId" TEXT NOT NULL,
    "referralCode" TEXT NOT NULL,
    "rewardDays" INTEGER NOT NULL DEFAULT 15,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_banners" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INFO',
    "targetRole" TEXT NOT NULL DEFAULT 'ALL',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_banners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_version_configs" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "minVersion" TEXT NOT NULL DEFAULT '8.0.0',
    "latestVersion" TEXT NOT NULL DEFAULT '8.0.0',
    "forceUpdate" BOOLEAN NOT NULL DEFAULT false,
    "releaseNotes" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_version_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_tokens_userId_idx" ON "refresh_tokens"("userId");

-- CreateIndex
CREATE INDEX "customer_ledger_entries_businessId_customerId_entryDate_idx" ON "customer_ledger_entries"("businessId", "customerId", "entryDate");

-- CreateIndex
CREATE UNIQUE INDEX "customer_ledger_entries_businessId_clientUuid_key" ON "customer_ledger_entries"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "customer_ledger_entries_businessId_idempotencyKey_key" ON "customer_ledger_entries"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "cash_drawer_entries_businessId_createdAt_idx" ON "cash_drawer_entries"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "cash_drawer_entries_businessId_clientUuid_key" ON "cash_drawer_entries"("businessId", "clientUuid");

-- CreateIndex
CREATE INDEX "sync_operations_businessId_createdAt_idx" ON "sync_operations"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "sync_operations_businessId_idempotencyKey_key" ON "sync_operations"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "sale_payment_orders_requestId_key" ON "sale_payment_orders"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "sale_payment_orders_razorpayOrderId_key" ON "sale_payment_orders"("razorpayOrderId");

-- CreateIndex
CREATE INDEX "sale_payment_orders_businessId_status_idx" ON "sale_payment_orders"("businessId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_shop_configs_businessId_key" ON "whatsapp_shop_configs"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_templates_businessId_templateKey_language_key" ON "whatsapp_templates"("businessId", "templateKey", "language");

-- CreateIndex
CREATE INDEX "whatsapp_messages_providerMessageId_idx" ON "whatsapp_messages"("providerMessageId");

-- CreateIndex
CREATE INDEX "whatsapp_messages_businessId_createdAt_idx" ON "whatsapp_messages"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_businessId_idempotencyKey_key" ON "whatsapp_messages"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_webhook_events_eventDedupeKey_key" ON "whatsapp_webhook_events"("eventDedupeKey");

-- CreateIndex
CREATE INDEX "support_tickets_businessId_status_idx" ON "support_tickets"("businessId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "support_tickets_businessId_idempotencyKey_key" ON "support_tickets"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "error_diagnostics_refId_key" ON "error_diagnostics"("refId");

-- CreateIndex
CREATE INDEX "error_diagnostics_businessId_createdAt_idx" ON "error_diagnostics"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE UNIQUE INDEX "referral_records_referredBusinessId_key" ON "referral_records"("referredBusinessId");

-- CreateIndex
CREATE INDEX "referral_records_referrerBusinessId_idx" ON "referral_records"("referrerBusinessId");

-- CreateIndex
CREATE UNIQUE INDEX "app_version_configs_platform_key" ON "app_version_configs"("platform");

-- CreateIndex
CREATE UNIQUE INDEX "categories_businessId_clientUuid_key" ON "categories"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "customers_businessId_clientUuid_key" ON "customers"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_businessId_clientUuid_key" ON "expenses"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "products_businessId_clientUuid_key" ON "products"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_businessId_clientUuid_key" ON "purchases"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "sales_businessId_clientUuid_key" ON "sales"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "sales_businessId_idempotencyKey_key" ON "sales"("businessId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "staff_businessId_clientUuid_key" ON "staff"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_businessId_clientUuid_key" ON "suppliers"("businessId", "clientUuid");

-- CreateIndex
CREATE UNIQUE INDEX "users_googleSub_key" ON "users"("googleSub");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ledger_entries" ADD CONSTRAINT "customer_ledger_entries_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_ledger_entries" ADD CONSTRAINT "customer_ledger_entries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_drawer_entries" ADD CONSTRAINT "cash_drawer_entries_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_drawer_entries" ADD CONSTRAINT "cash_drawer_entries_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sync_operations" ADD CONSTRAINT "sync_operations_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_payment_orders" ADD CONSTRAINT "sale_payment_orders_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_shop_configs" ADD CONSTRAINT "whatsapp_shop_configs_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "error_diagnostics" ADD CONSTRAINT "error_diagnostics_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

