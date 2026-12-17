-- Company contact details the companies screens bind to, plus onboarding
-- timestamps. All nullable (or defaulted) so existing rows stay valid.
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "nameAr" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "email" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "phone" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "onboardingStartedAt" TIMESTAMP(3);
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "onboardingCompletedAt" TIMESTAMP(3);

-- Existing companies started onboarding when they were created.
UPDATE "Company" SET "onboardingStartedAt" = "createdAt" WHERE "onboardingStartedAt" IS NULL;

-- Last successful authentication, written by the login path.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastLogin" TIMESTAMP(3);
