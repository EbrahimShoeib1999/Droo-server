import { IsString, IsOptional, IsArray } from "class-validator";

export class ConvertContractTasksDto {
  @IsString()
  contractId!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedServiceIds?: string[];
}
