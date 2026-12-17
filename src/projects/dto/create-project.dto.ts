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

  @IsOptional()
  @IsString()
  slug?: string;

  /**
   * The screen sends the author it believes it is. It is accepted so the
   * request is not rejected, and ignored: the creator is the authenticated
   * caller, never a field the client can set.
   */
  @IsOptional()
  @IsString()
  createdBy?: string;

  @IsOptional()
  @IsString()
  category?: string;

  /** free-form extra fields the project form collects */
  @IsOptional()
  customFields?: Record<string, string>;

  /** user ids to add as project members; the creator is always added */
  @IsOptional()
  @IsArray()
  members?: string[];

  /** the screen's name for dueDate; both are accepted */
  @IsOptional()
  @IsDateString()
  endDate?: string | null;

  @IsOptional()
  @IsString()
  contactId?: string | null;

  @IsOptional()
  @IsString()
  dealId?: string | null;

  @IsOptional()
  @IsString()
  contractId?: string | null;

  @IsOptional()
  @IsString()
  activityType?: string | null;

  @IsOptional()
  budget?: number | null;

  @IsOptional()
  @IsString()
  currency?: string;
}