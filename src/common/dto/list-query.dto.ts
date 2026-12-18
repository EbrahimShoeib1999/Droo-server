import { BadRequestException } from "@nestjs/common";
import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

/**
 * Shared list contract for every paginated endpoint (docs/API_PAGINATION.md).
 *
 * `sort` is `field:asc|desc` and is validated against a per-resource whitelist:
 * an unknown field is a 400, never a silent fallback, because a screen that asks
 * for a sort the server ignores looks broken to the person using it.
 */
export class ListQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: "Free-text search over the resource's text fields" })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({ description: "field:asc|desc, e.g. createdAt:desc" })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  sort?: string;

  get skip(): number {
    return ((this.page ?? 1) - 1) * (this.limit ?? 20);
  }

  get take(): number {
    return this.limit ?? 20;
  }
}

export interface SortSpec {
  field: string;
  direction: "asc" | "desc";
}

/** Parses `field:asc|desc`, rejecting anything outside `allowed`. */
export function parseSort(sort: string | undefined, allowed: readonly string[], fallback = "createdAt:desc"): SortSpec {
  const raw = (sort ?? "").trim() || fallback;
  const [field, direction] = raw.split(":");
  if (!field || !allowed.includes(field)) {
    throw new BadRequestException({
      message: "Invalid sort field",
      errors: { sort: [`sort must be one of: ${allowed.map((f) => `${f}:asc|desc`).join(", ")}`] },
    });
  }
  const dir = (direction ?? "asc").toLowerCase();
  if (dir !== "asc" && dir !== "desc") {
    throw new BadRequestException({
      message: "Invalid sort direction",
      errors: { sort: ["direction must be asc or desc"] },
    });
  }
  return { field, direction: dir };
}

/** Prisma `orderBy` from a parsed sort spec. */
export function orderByOf(spec: SortSpec): Record<string, "asc" | "desc"> {
  return { [spec.field]: spec.direction };
}

export class ListStatusFilter {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  status?: string;
}
