-- Additive FCM Device Tokens & Push Delivery Logs (Non-Destructive)

CREATE TABLE IF NOT EXISTS "device_push_tokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessId" TEXT,
    "token" TEXT NOT NULL,
    "tokenMasked" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'ANDROID',
    "deviceId" TEXT,
    "deviceName" TEXT NOT NULL DEFAULT '',
    "appVersion" TEXT NOT NULL DEFAULT '',
    "language" TEXT NOT NULL DEFAULT 'en',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "device_push_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "device_push_tokens_token_key" ON "device_push_tokens"("token");
CREATE INDEX IF NOT EXISTS "device_push_tokens_userId_isActive_idx" ON "device_push_tokens"("userId", "isActive");
CREATE INDEX IF NOT EXISTS "device_push_tokens_businessId_isActive_idx" ON "device_push_tokens"("businessId", "isActive");
CREATE INDEX IF NOT EXISTS "device_push_tokens_isActive_language_idx" ON "device_push_tokens"("isActive", "language");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'device_push_tokens_userId_fkey') THEN
        ALTER TABLE "device_push_tokens" ADD CONSTRAINT "device_push_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "notification_delivery_logs" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceTokenId" TEXT NOT NULL,
    "tokenMasked" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "providerMessageId" TEXT NOT NULL DEFAULT '',
    "errorCode" TEXT NOT NULL DEFAULT '',
    "errorMessage" TEXT NOT NULL DEFAULT '',
    "attemptCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "notification_delivery_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_delivery_logs_notificationId_deviceTokenId_key" ON "notification_delivery_logs"("notificationId", "deviceTokenId");
CREATE INDEX IF NOT EXISTS "notification_delivery_logs_notificationId_status_idx" ON "notification_delivery_logs"("notificationId", "status");

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_delivery_logs_notificationId_fkey') THEN
        ALTER TABLE "notification_delivery_logs" ADD CONSTRAINT "notification_delivery_logs_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "admin_notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_delivery_logs_deviceTokenId_fkey') THEN
        ALTER TABLE "notification_delivery_logs" ADD CONSTRAINT "notification_delivery_logs_deviceTokenId_fkey" FOREIGN KEY ("deviceTokenId") REFERENCES "device_push_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
