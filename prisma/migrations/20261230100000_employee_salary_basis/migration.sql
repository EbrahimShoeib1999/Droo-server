CREATE TYPE "SalaryBasis" AS ENUM ('MONTHLY', 'DAILY', 'HOURLY');

ALTER TABLE "Employee"
  ADD COLUMN "salaryBasis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER';

ALTER TABLE "EmployeeSalaryHistory"
  ADD COLUMN "salaryBasis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER';

ALTER TABLE "EmploymentContract"
  ADD COLUMN "salaryBasis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER';

ALTER TABLE "PayrollPayslip"
  ADD COLUMN "salaryBasis" "SalaryBasis" NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER';
