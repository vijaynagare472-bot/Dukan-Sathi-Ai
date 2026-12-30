-- Additive non-destructive upgrade: promote legacy small icon dp defaults to full container slot sizes
UPDATE "dynamic_icon_configs" SET "widthDp" = 56, "heightDp" = 56
  WHERE "groupName" = 'QUICK_ACTION' AND "widthDp" <= 36 AND "heightDp" <= 36;

UPDATE "dynamic_icon_configs" SET "widthDp" = 40, "heightDp" = 40
  WHERE "groupName" = 'MORE_MODULE' AND "widthDp" <= 28 AND "heightDp" <= 28;

UPDATE "dynamic_icon_configs" SET "widthDp" = 32, "heightDp" = 32
  WHERE "groupName" = 'HEADER' AND "widthDp" <= 26 AND "heightDp" <= 26;

UPDATE "dynamic_icon_configs" SET "widthDp" = 28, "heightDp" = 28
  WHERE "groupName" = 'BOTTOM_NAV' AND "widthDp" <= 24 AND "heightDp" <= 24;
