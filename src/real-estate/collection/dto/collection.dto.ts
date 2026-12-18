import { Type } from "class-transformer";
import { IsBoolean, IsDateString, IsIn, IsNumber, IsOptional, IsString, Min, MinLength } from "class-validator";

export const PAYMENT_METHODS = ["cash", "bank_transfer", "cheque", "card", "online", "other"] as const;
export const INSTALLMENT_STATUSES = ["pending", "partial", "paid", "void"] as const;
export const LATE_FEE_TYPES = ["percent", "fixed"] as const;

export class RecordPaymentDto {
  @IsString()
  @MinLength(1)
  leaseId!: string;

  @IsString()
  amount!: string;

  @IsOptional()
  @IsIn(PAYMENT_METHODS as unknown as string[])
  method?: string;

  @IsOptional()
  @IsString()
  reference?: string;

  @IsOptional()
  @IsDateString()
  paidAt?: string;

  /** Mandatory: the screen generates it once when the payment form opens. */
  @IsString()
  @MinLength(8)
  idempotencyKey!: string;
}

export class ReversePaymentDto {
  @IsString()
  @MinLength(3)
  reason!: string;
}

export class DepositMovementDto {
  @IsString()
  amount!: string;

  @IsString()
  @MinLength(3)
  reason!: string;
}

export class CreateLateFeePolicyDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  graceDays?: number;

  @IsIn(LATE_FEE_TYPES as unknown as string[])
  feeType!: string;

  @IsString()
  feeValue!: string;

  @IsOptional()
  @IsString()
  maxFee?: string;

  @IsOptional()
  @IsIn(["installment", "total", "both"])
  appliesTo?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateLateFeePolicyDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  graceDays?: number;

  @IsOptional()
  @IsIn(LATE_FEE_TYPES as unknown as string[])
  feeType?: string;

  @IsOptional()
  @IsString()
  feeValue?: string;

  @IsOptional()
  @IsString()
  maxFee?: string;

  @IsOptional()
  @IsIn(["installment", "total", "both"])
  appliesTo?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class SendReminderDto {
  @IsString()
  @MinLength(1)
  leaseId!: string;

  @IsOptional()
  @IsString()
  note?: string;
}
