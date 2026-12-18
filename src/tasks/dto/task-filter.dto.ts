import { IsOptional, IsString, IsArray, IsNumber, IsInt, Max, Min } from "class-validator";
import { Type } from "class-transformer";

export class TaskFilterDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  status?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  priority?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  type?: string[];

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  sprintId?: string | null;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsString()
  contractId?: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  projectId?: string | null;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  // The kanban board has no paging: it asks for the whole board in one call and
  // a cap below what it asks for made every board load answer 400 first.
  @Max(500)
  // no initializer: a default here would always win over the `limit` alias
  pageSize?: number;

  /**
   * `limit` is the size name the other list endpoints use, so a client that
   * asks for it gets a page instead of a 400 "property limit should not exist".
   * It is an alias for pageSize, never a second, unbounded page size.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @IsOptional()
  @IsString()
  sortBy?: string = "createdAt";

  @IsOptional()
  @IsString()
  sortOrder?: "asc" | "desc" = "desc";

  @IsOptional()
  @IsString()
  dueDate?: string;

  @IsOptional()
  overdueOnly?: boolean | string;

  @IsOptional()
  completedThisWeek?: boolean | string;
}
