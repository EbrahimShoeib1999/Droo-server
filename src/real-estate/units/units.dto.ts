import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
  ValidateNested,
} from "class-validator";
import { ListQueryDto } from "../../common/dto/list-query.dto.js";
import { UNIT_STATUSES } from "./unit-status.js";
import { IsIsoDateValue, IsMoneyValue } from "./validators.js";

/** Documented unit taxonomy; anything else is a 400 that lists the values. */
export const UNIT_TYPES = [
  "apartment",
  "studio",
  "duplex",
  "penthouse",
  "villa",
  "townhouse",
  "chalet",
  "office",
  "shop",
  "retail",
  "warehouse",
  "land",
  "parking",
  "other",
] as const;

export const OPERATIONAL_STATUSES = ["active", "inactive"] as const;

export const UNIT_SORT_FIELDS = [
  "code",
  "name",
  "area",
  "askingRent",
  "suggestedSalePrice",
  "occupancyStatus",
  "createdAt",
  "updatedAt",
] as const;

class UnitFields {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  code?: string;

  @IsString()
  @MaxLength(160)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsIn(UNIT_TYPES as unknown as string[])
  unitType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  usageClassification?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  area?: number;

  @IsOptional()
  @IsIn(["m2", "ft2"])
  areaUnit?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  bedrooms?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  bathrooms?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(200)
  roomsCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  parkingSpaces?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  layoutNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  finishingCondition?: string;

  @IsOptional()
  @IsBoolean()
  furnished?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  amenities?: string[];

  /** Image URLs or storage keys; the file itself is uploaded by the storage module. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  images?: string[];

  @IsOptional()
  @IsIn(OPERATIONAL_STATUSES as unknown as string[])
  operationalStatus?: string;

  @IsOptional()
  @IsMoneyValue()
  askingRent?: number | string;

  @IsOptional()
  @IsMoneyValue()
  suggestedSalePrice?: number | string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, { message: "currency must be a 3-letter code" })
  currency?: string;

  @IsOptional()
  @IsIsoDateValue()
  availabilityDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  availabilityNote?: string;

  @IsOptional()
  @IsString()
  buildingId?: string;

  @IsOptional()
  @IsString()
  floorId?: string;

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

export class CreateUnitBody extends UnitFields {}

export class UpdateUnitBody {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nameAr?: string;

  @IsOptional()
  @IsIn(UNIT_TYPES as unknown as string[])
  unitType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  usageClassification?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  area?: number;

  @IsOptional()
  @IsIn(["m2", "ft2"])
  areaUnit?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  bedrooms?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  bathrooms?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(200)
  roomsCount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  parkingSpaces?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  layoutNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  finishingCondition?: string;

  @IsOptional()
  @IsBoolean()
  furnished?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  amenities?: string[];

  /** Image URLs or storage keys; the file itself is uploaded by the storage module. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  images?: string[];

  @IsOptional()
  @IsIn(OPERATIONAL_STATUSES as unknown as string[])
  operationalStatus?: string;

  @IsOptional()
  @IsMoneyValue()
  askingRent?: number | string;

  @IsOptional()
  @IsMoneyValue()
  suggestedSalePrice?: number | string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/, { message: "currency must be a 3-letter code" })
  currency?: string;

  @IsOptional()
  @IsIsoDateValue()
  availabilityDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  availabilityNote?: string;

  @IsOptional()
  @IsString()
  buildingId?: string;

  @IsOptional()
  @IsString()
  floorId?: string;

  /**
   * Accepted only so the rejection can name the workflow that owns the change.
   * A plain PATCH never moves a unit's state.
   */
  @IsOptional()
  @IsString()
  occupancyStatus?: string;

  /** Same rule: the hold is a workflow (`/hold`, `/release-hold`). */
  @IsOptional()
  @IsBoolean()
  maintenanceHold?: boolean;
}

export class BulkUnitRow extends UnitFields {}

export class BulkCreateUnitsBody {
  @IsOptional()
  @IsString()
  buildingId?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  phaseId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BulkUnitRow)
  units!: BulkUnitRow[];
}

export class UnitStatusBody {
  @IsString()
  status!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  /** Optional guard: fail if the unit is no longer in this state. */
  @IsOptional()
  @IsString()
  expectedStatus?: string;
}

export class UnitHoldBody {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Query string of `GET /real-estate/units`; unknown parameters are a 400. */
export class UnitListQueryDto extends ListQueryDto {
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
  buildingId?: string;

  @IsOptional()
  @IsString()
  floorId?: string;

  @IsOptional()
  @IsIn(UNIT_TYPES as unknown as string[])
  unitType?: string;

  /** Canonical states plus the legacy words still stored on older rows. */
  @IsOptional()
  @IsIn([...UNIT_STATUSES, "vacant", "occupied"])
  occupancyStatus?: string;

  @IsOptional()
  @IsIn(OPERATIONAL_STATUSES as unknown as string[])
  operationalStatus?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  furnished?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  bedrooms?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minRent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxRent?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minArea?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxArea?: number;

  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  includeArchived?: boolean;
}

/** Query string of `GET /real-estate/availability`. */
export class AvailabilityQueryDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  propertyId?: string;

  @IsOptional()
  @IsString()
  buildingId?: string;

  @IsOptional()
  @IsIsoDateValue()
  from?: string;

  @IsOptional()
  @IsIsoDateValue()
  to?: string;
}
