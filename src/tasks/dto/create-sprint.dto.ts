import { IsString, IsNotEmpty, IsDateString, IsOptional } from "class-validator";

export class CreateSprintDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  @IsOptional()
  @IsString()
  status?: string; // "planned" | "active" | "completed"

  @IsOptional()
  @IsString()
  scope?: string; // "department" | "company"

  @IsOptional()
  @IsString()
  goal?: string;

  /** the project this sprint belongs to; optional, company-scoped sprints exist too */
  @IsOptional()
  @IsString()
  projectId?: string | null;
}

export class UpdateSprintDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  scope?: string;

  @IsOptional()
  @IsString()
  goal?: string;

  @IsOptional()
  @IsString()
  projectId?: string | null;
}
