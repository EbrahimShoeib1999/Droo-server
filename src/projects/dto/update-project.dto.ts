import {
  IsString,
  IsOptional,
  IsArray,
  IsDateString,
  IsInt,
  Min,
  Max,
} from "class-validator";

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  priority?: string;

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
  @IsInt()
  @Min(0)
  @Max(100)
  progress?: number;

  @IsOptional()
  @IsDateString()
  archivedAt?: string | null;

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

  @IsOptional()
  customFields?: Record<string, string>;

  @IsOptional()
  @IsArray()
  members?: string[];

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