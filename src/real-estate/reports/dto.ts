import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsISO8601, IsOptional, IsString, MaxLength } from "class-validator";

/**
 * Query contracts for the six real-estate reports. Every filter here is the
 * same one the list endpoints take, so a screen that already filtered a list
 * can pass the same query string to the report over it.
 */

class RangeFiltersDto {
  @ApiPropertyOptional({ description: "First day of the range (YYYY-MM-DD).", example: "2026-01-01" })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: "Last day of the range, inclusive (YYYY-MM-DD).", example: "2026-12-31" })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: "Only units of this project (development path)." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  @ApiPropertyOptional({ description: "Only units of this property (management path)." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  propertyId?: string;

  @ApiPropertyOptional({ description: "Currency to report in; defaults to the company's currency." })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;
}

export class OccupancyQueryDto {
  @ApiPropertyOptional({ description: "Group the grid by project (default), property or building." })
  @IsOptional()
  @IsIn(["project", "property", "building"])
  groupBy?: "project" | "property" | "building";

  @ApiPropertyOptional({ description: "Only units of this project." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  @ApiPropertyOptional({ description: "Only units of this property." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  propertyId?: string;

  @ApiPropertyOptional({ description: "Only units of this building." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  buildingId?: string;
}

export class SalesReportQueryDto extends RangeFiltersDto {
  @ApiPropertyOptional({ description: "Group by month (default) or quarter." })
  @IsOptional()
  @IsIn(["month", "quarter"])
  groupBy?: "month" | "quarter";
}

export class CollectionReportQueryDto extends RangeFiltersDto {
  @ApiPropertyOptional({ description: "Group by month (default) or quarter." })
  @IsOptional()
  @IsIn(["month", "quarter"])
  groupBy?: "month" | "quarter";
}

export class ArrearsReportQueryDto {
  @ApiPropertyOptional({ description: "Age the debt as of this day (YYYY-MM-DD); defaults to today." })
  @IsOptional()
  @IsISO8601()
  asOf?: string;

  @ApiPropertyOptional({ description: "Group by project (default) or property." })
  @IsOptional()
  @IsIn(["project", "property"])
  groupBy?: "project" | "property";

  @ApiPropertyOptional({ description: "Only units of this project." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  projectId?: string;

  @ApiPropertyOptional({ description: "Only units of this property." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  propertyId?: string;

  @ApiPropertyOptional({ description: "Currency to report in; defaults to the company's currency." })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;
}

export class ProjectProfitabilityQueryDto extends RangeFiltersDto {}

export class OwnerStatementReportQueryDto {
  @ApiPropertyOptional({ description: "First day of the statement period (YYYY-MM-DD)." })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: "Last day of the statement period, inclusive (YYYY-MM-DD)." })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: "Only units of this property." })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  propertyId?: string;

  @ApiPropertyOptional({ description: "Currency of the statement; defaults to the company's currency." })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  currency?: string;
}
