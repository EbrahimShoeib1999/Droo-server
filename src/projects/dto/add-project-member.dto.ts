import { IsString, IsOptional, IsIn } from "class-validator";

export class AddProjectMemberDto {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsIn(["owner", "manager", "member", "viewer"])
  role?: string;
}