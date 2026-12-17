-- Adding a value to an enum that does not exist yet must not abort the chain:
-- a fresh database built from these migrations predates the Bill enum.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BillStatus') THEN
    ALTER TYPE "BillStatus" ADD VALUE IF NOT EXISTS 'POSTED';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'InvoiceStatus') THEN
    ALTER TYPE "InvoiceStatus" ADD VALUE IF NOT EXISTS 'POSTED';
  END IF;
END $$;
