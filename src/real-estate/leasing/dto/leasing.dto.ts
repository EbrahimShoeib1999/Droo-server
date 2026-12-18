import { Type } from "class-transformer";
import { IsArray, IsDateString, IsIn, IsNumber, IsOptional, IsString, MinLength } from "class-validator";

export const PAYMENT_FREQUENCIES = ["monthly", "quarterly", "semi_annual", "annual"] as const;
export const LEASE_STATUSES = ["draft", "active", "expired", "terminated", "renewed"] as const;
export const INSPECTION_TYPES = ["move_in", "move_out"] as const;

export class CreateLeaseDto {
  @IsString()
  @MinLength(1)
  unitId!: string;

  @IsString()
  @MinLength(1)
  tenantName!: string;

  @IsOptional()
  @IsString()
  tenantPhone?: string;

  @IsOptional()
  @IsString()
  tenantEmail?: string;

  @IsOptional()
  @IsString()
  tenantCustomerId?: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  /** Decimal as a string per the API contract ("1250.00"). */
  @IsString()
  annualRent!: string;

  @IsOptional()
  @IsIn(PAYMENT_FREQUENCIES as unknown as string[])
  paymentFrequency?: string;

  @IsOptional()
  @IsString()
  depositAmount?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  terms?: string;
}

export class UpdateLeaseDto {
  @IsOptional()
  @IsString()
  tenantName?: string;

  @IsOptional()
  @IsString()
  tenantPhone?: string;

  @IsOptional()
  @IsString()
  tenantEmail?: string;

  @IsOptional()
  @IsString()
  tenantCustomerId?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  annualRent?: string;

  @IsOptional()
  @IsIn(PAYMENT_FREQUENCIES as unknown as string[])
  paymentFrequency?: string;

  @IsOptional()
  @IsString()
  depositAmount?: string;

  @IsOptional()
  @IsString()
  terms?: string;
}

export class TerminateLeaseDto {
  @IsDateString()
  terminatedAt!: string;

  @IsString()
  @MinLength(3)
  reason!: string;
}

export class RenewLeaseDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  annualRent?: string;

  /** Yearly increase applied to the previous rent when annualRent is omitted. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  escalationPercent?: number;

  @IsOptional()
  @IsString()
  depositAmount?: string;

  @IsOptional()
  @IsString()
  terms?: string;
}

export class CreateLeaseInspectionDto {
  @IsString()
  unitId!: string;

  @IsOptional()
  @IsString()
  leaseId?: string;

  @IsIn(INSPECTION_TYPES as unknown as string[])
  inspectionType!: string;

  @IsOptional()
  @IsDateString()
  inspectedAt?: string;

  @IsOptional()
  @IsArray()
  checklist?: unknown[];

  @IsOptional()
  @IsArray()
  meterReadings?: unknown[];

  @IsOptional()
  @IsArray()
  issues?: unknown[];

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  inspectorId?: string;
}
