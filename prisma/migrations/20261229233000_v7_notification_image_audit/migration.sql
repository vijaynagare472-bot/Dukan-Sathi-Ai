-- Additive migration: track per-device notification image URL, render status & image download errors

ALTER TABLE "notification_delivery_logs"
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "imageStatus" TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "imageError" TEXT NOT NULL DEFAULT '';
