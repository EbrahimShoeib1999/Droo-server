import { IsDateString, IsIn, IsOptional, IsString, MinLength } from "class-validator";

export const MAINTENANCE_STATUSES = ["new", "assigned", "in_progress", "completed", "cancelled"] as const;
export const MAINTENANCE_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const MAINTENANCE_CATEGORIES = ["plumbing", "electrical", "hvac", "structural", "general"] as const;
export const PAID_BY = ["owner", "tenant", "company"] as const;

export class CreateMaintenanceRequestDto {
  @IsOptional()
  @IsString()
  unitId?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsString()
  @MinLength(3)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_CATEGORIES as unknown as string[])
  category?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_PRIORITIES as unknown as string[])
  priority?: string;

  @IsOptional()
  @IsString()
  reportedByName?: string;

  @IsOptional()
  @IsString()
  reportedByPhone?: string;

  @IsOptional()
  @IsIn(["tenant", "owner", "staff"])
  reportedByType?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  @IsOptional()
  @IsString()
  costAmount?: string;

  @IsOptional()
  @IsIn(PAID_BY as unknown as string[])
  paidBy?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;
}

export class UpdateMaintenanceRequestDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_CATEGORIES as unknown as string[])
  category?: string;

  @IsOptional()
  @IsIn(MAINTENANCE_PRIORITIES as unknown as string[])
  priority?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  @IsOptional()
  @IsString()
  unitId?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  costAmount?: string;

  @IsOptional()
  @IsIn(PAID_BY as unknown as string[])
  paidBy?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsString()
  resolution?: string;
}

export class MaintenanceStatusDto {
  @IsIn(MAINTENANCE_STATUSES as unknown as string[])
  status!: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  costAmount?: string;
}
