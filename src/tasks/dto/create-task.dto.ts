import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsArray,
  IsDateString,
  Min,
} from "class-validator";

export class CreateTaskDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  status?: string; // "todo" | "in_progress" | "in_review" | "done"

  @IsOptional()
  @IsString()
  priority?: string; // "low" | "medium" | "high" | "urgent"

  @IsOptional()
  @IsString()
  type?: string; // "task" | "subtask"

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  sprintId?: string | null;

  @IsOptional()
  @IsString()
  assigneeId?: string | null;

  @IsOptional()
  @IsString()
  department?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedHours?: number;

  @IsOptional()
  @IsString()
  delayReason?: string;

  @IsOptional()
  @IsNumber()
  sequenceOrder?: number;

  @IsOptional()
  @IsString()
  claimedAt?: string | null;

  @IsOptional()
  @IsString()
  claimedBy?: string | null;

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
  serviceItemId?: string;

  @IsOptional()
  @IsArray()
  tags?: string[];

  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @IsOptional()
  @IsArray()
  attachments?: string[];

  @IsOptional()
  actor?: {
    userId?: string;
    userName?: string;
  };
}
