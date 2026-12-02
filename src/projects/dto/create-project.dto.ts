import {
  IsString,
  IsOptional,
  IsArray,
  IsDateString,
  MinLength,
} from "class-validator";

export class CreateProjectDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  status?: string; // "planning" | "active" | "on_hold" | "completed" | "cancelled"

  @IsOptional()
  @IsString()
  priority?: string; // "low" | "medium" | "high" | "urgent"

  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsString()
  ownerId?: string | null;

  @IsOptional()
  @IsString()
  department?: string | null;

  @IsOptional()
  @IsArray()
  tags?: string[];
}