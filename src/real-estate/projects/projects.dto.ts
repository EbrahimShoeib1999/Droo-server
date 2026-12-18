import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { ListQueryDto } from "../../common/dto/list-query.dto.js";
import { IsIsoDateValue, IsMoneyValue } from "../units/validators.js";

export const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"] as const;
export const PHASE_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"] as const;
export const MILESTONE_STATUSES = ["pending", "in_progress", "done", "cancelled"] as const;
export const CONTRACTOR_STATUSES = ["active", "completed", "cancelled"] as const;

export const PROJECT_SORT_FIELDS = [
  "nameEn",
  "code",
  "status",
  "startDate",
  "expectedEndDate",
  "budgetAmount",
  "progressPercent",
  "createdAt",
  "updatedAt",
] as const;

export const BUILDING_SORT_FIELDS = ["nameEn", "code", "createdAt"] as const;

export class CreateProjectBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @IsString()
  @MaxLength(160)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(PROJECT_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  district?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @IsOptional()
  @IsIsoDateValue()
  startDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  expectedEndDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  actualEndDate?: string;

  @IsOptional()
  @IsMoneyValue()
  budgetAmount?: number | string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, { message: "currency must be a 3-letter code" })
  currency?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  progressPercent?: number;

  @IsOptional()
  @IsString()
  projectManagerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateProjectBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(PROJECT_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  district?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @IsOptional()
  @IsIsoDateValue()
  startDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  expectedEndDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  actualEndDate?: string;

  @IsOptional()
  @IsMoneyValue()
  budgetAmount?: number | string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, { message: "currency must be a 3-letter code" })
  currency?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  progressPercent?: number;

  @IsOptional()
  @IsString()
  projectManagerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  /** Money finance already booked on this project, when it is maintained there. */
  @IsOptional()
  @IsMoneyValue()
  actualCost?: number | string;
}

export class ProjectListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsIn(PROJECT_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  includeArchived?: boolean;
}

export class CreatePhaseBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @IsString()
  @MaxLength(160)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  sequence?: number;

  @IsOptional()
  @IsIn(PHASE_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsIsoDateValue()
  startDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  endDate?: string;

  @IsOptional()
  @IsMoneyValue()
  budgetAmount?: number | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  progressPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdatePhaseBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  sequence?: number;

  @IsOptional()
  @IsIn(PHASE_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsIsoDateValue()
  startDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  endDate?: string;

  @IsOptional()
  @IsMoneyValue()
  budgetAmount?: number | string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  progressPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class CreateBuildingBody {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @IsString()
  @MaxLength(160)
  nameEn!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  /** Exactly one parent: a managed property, or a development project. */
  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  phaseId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  locationNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  sharedFacilities?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateBuildingBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  phaseId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  locationNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  sharedFacilities?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class BuildingListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  phaseId?: string;
}

export class CreateFloorBody {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameAr?: string;

  @IsInt()
  @Min(-10)
  @Max(200)
  level!: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateFloorBody {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameAr?: string;

  @IsOptional()
  @IsInt()
  @Min(-10)
  @Max(200)
  level?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateMilestoneBody {
  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsIsoDateValue()
  dueDate?: string;

  @IsOptional()
  @IsIsoDateValue()
  completedAt?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1000)
  weight?: number;

  @IsOptional()
  @IsIn(MILESTONE_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateMilestoneBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsIsoDateValue()
  dueDate?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1000)
  weight?: number;

  @IsOptional()
  @IsIn(MILESTONE_STATUSES as unknown as string[])
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class CreateContractorBody {
  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  contactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsMoneyValue()
  contractValue?: number | string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, { message: "currency must be a 3-letter code" })
  currency?: string;

  @IsOptional()
  @IsIn(CONTRACTOR_STATUSES as unknown as string[])
  status?: string;
}

export class UpdateContractorBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  scope?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  contactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsMoneyValue()
  contractValue?: number | string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, { message: "currency must be a 3-letter code" })
  currency?: string;

  @IsOptional()
  @IsIn(CONTRACTOR_STATUSES as unknown as string[])
  status?: string;
}

export class AddProjectDocumentBody {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  @MaxLength(1000)
  url!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  type?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  size?: number;
}
