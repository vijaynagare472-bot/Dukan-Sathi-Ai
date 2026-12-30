-- Additive v9 migration: Banner fitMode (CONTAIN vs COVER) & showTextOverlay for unclipped Home Page slider rendering
ALTER TABLE "notification_banners"
  ADD COLUMN IF NOT EXISTS "fitMode" TEXT NOT NULL DEFAULT 'CONTAIN',
  ADD COLUMN IF NOT EXISTS "showTextOverlay" BOOLEAN NOT NULL DEFAULT false;
