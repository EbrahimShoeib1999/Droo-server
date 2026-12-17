ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "timezone" TEXT NOT NULL DEFAULT 'Africa/Cairo';

-- the currency a company books in is the reliable signal for its wall clock
UPDATE "Company" SET "timezone" = 'Asia/Riyadh'  WHERE upper(coalesce("defaultCurrency", '')) = 'SAR';
UPDATE "Company" SET "timezone" = 'Asia/Dubai'   WHERE upper(coalesce("defaultCurrency", '')) = 'AED';
UPDATE "Company" SET "timezone" = 'Asia/Bahrain' WHERE upper(coalesce("defaultCurrency", '')) = 'BHD';
UPDATE "Company" SET "timezone" = 'Asia/Kuwait'  WHERE upper(coalesce("defaultCurrency", '')) = 'KWD';
UPDATE "Company" SET "timezone" = 'Asia/Qatar'   WHERE upper(coalesce("defaultCurrency", '')) = 'QAR';
UPDATE "Company" SET "timezone" = 'Asia/Muscat'  WHERE upper(coalesce("defaultCurrency", '')) = 'OMR';
UPDATE "Company" SET "timezone" = 'Africa/Cairo' WHERE upper(coalesce("defaultCurrency", '')) = 'EGP';
