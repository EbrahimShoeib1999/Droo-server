-- Tax rates are stored as percent x 10000 (14% = 140000): POST /finance/tax-rates
-- multiplies the incoming percentage by 10000. The demo seed wrote the VAT row as
-- 1400, which the invoice calculation read as 0.14%, so 3,000 EGP carried 4.20 of
-- tax instead of 420. Bring any row still on the old scale up to the API's scale.
-- Rows already on the x10000 scale (>= 10000) are left alone.
UPDATE "TaxRate"
SET "rate" = "rate" * 100,
    "updatedAt" = now()
WHERE "rate" = 1400;
