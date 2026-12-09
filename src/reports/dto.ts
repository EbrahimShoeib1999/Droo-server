import { IsISO8601, IsOptional, IsString } from "class-validator";

export class DailyReportQueryDto {
  @IsOptional()
  @IsISO8601()
  date?: string;
}

export class PerformanceQueryDto {
  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  branchId?: string;
}