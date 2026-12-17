-- The seller identity the printed document shows next to the QR: the address
-- and the commercial register, snapshotted on the invoice when it is issued.

ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "sellerAddress" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "sellerCrNumber" TEXT;
