import { IsNumber, IsString, IsOptional, IsDateString, Min } from "class-validator";

export class CreateTimeLogDto {
  @IsNumber()
  @Min(0)
  hours!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minutes?: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsDateString()
  date?: string;
}
