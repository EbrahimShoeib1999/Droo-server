import { IsArray, IsIn, IsInt, IsOptional, IsString, Max, Min } from "class-validator";
import { SEARCHABLE_TYPES, SearchEntityType } from "./search.service.js";

export class GlobalSearchQueryDto {
  @IsString()
  @Min(2)
  @Max(100)
  q!: string;

  @IsOptional()
  @IsArray()
  @IsIn(SEARCHABLE_TYPES as unknown as string[], { each: true })
  types?: SearchEntityType[];

  @IsOptional()
  @IsInt()
  @Min(1)
  // F-09: bound the page so `page * limit` cannot drive an unbounded query.
  @Max(100)
  page?: number = 1;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}