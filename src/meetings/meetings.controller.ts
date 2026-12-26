import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { MeetingsService } from "./meetings.service.js";

class CreateMeetingDto {
  @IsString()
  @MinLength(1)
  title!: string;

  @IsOptional()
  @IsString()
  team?: string;

  @IsOptional()
  @IsString()
  agenda?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsDateString()
  startAt!: string;

  @IsOptional()
  @IsString()
  startTime?: string;

  @IsOptional()
  @IsString()
  endTime?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  durationMinutes?: number;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  attendeeIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  reminderMinutesBefore?: number;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsIn(["scheduled", "cancelled"])
  status?: "scheduled" | "cancelled";

  // Echoed back by the client; organizerId is ignored (set from JWT actor),
  // remindedUserIds is managed via /:id/reminded and reset on reschedule.
  @IsOptional()
  @IsString()
  organizerId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  remindedUserIds?: string[];
}

class UpdateMeetingDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  team?: string;

  @IsOptional()
  @IsString()
  agenda?: string;

  @IsOptional()
  @IsDateString()
  startAt?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  durationMinutes?: number;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  attendeeIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  reminderMinutesBefore?: number;

  @IsOptional()
  @IsIn(["scheduled", "cancelled"])
  status?: "scheduled" | "cancelled";

  // Echoed back by the client; ignored here — reminders reset via update flow.
  @IsOptional()
  @IsString()
  organizerId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  remindedUserIds?: string[];
}


@ApiTags("Meetings")
@ApiBearerAuth("bearer")
@Controller("meetings")
@UseGuards(JwtAuthGuard, PermissionsGuard, EntitlementGuard)
@RequireModule("meetings")
export class MeetingsController {
  constructor(private readonly meetings: MeetingsService) {}

  @Get()
  @RequirePermission("meetings.view")
  @ApiOperation({ summary: "List company meetings" })
  async list(
    @CurrentUser() user: any,
    @Query("status") status?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("projectId") projectId?: string,
    @Query("customerId") customerId?: string,
  ) {
    return this.meetings.list(user.companyId, {
      status: status || undefined,
      from: from || undefined,
      to: to || undefined,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      projectId: projectId || undefined,
      customerId: customerId || undefined,
    });
  }

  @Get(":id")
  @RequirePermission("meetings.view")
  @ApiOperation({ summary: "Get meeting details" })
  async getById(@CurrentUser() user: any, @Param("id") id: string) {
    return this.meetings.getById(user.companyId, id);
  }

  @Post()
  @RequirePermission("meetings.manage")
  @ApiOperation({ summary: "Schedule a new meeting" })
  async create(@CurrentUser() user: any, @Body() dto: CreateMeetingDto) {
    const startAt = dto.startTime ?? dto.startAt;
    return this.meetings.create(user.companyId, user.userId || user.id, {
      ...dto,
      startAt,
      ...(dto.description !== undefined && { agenda: dto.description }),
    });
  }

  @Patch(":id")
  @RequirePermission("meetings.manage")
  @ApiOperation({ summary: "Update or cancel a meeting" })
  async update(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateMeetingDto,
  ) {
    return this.meetings.update(user.companyId, user.userId || user.id, user.role, id, dto);
  }

  @Post(":id/reminded")
  @RequirePermission("meetings.view")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Mark authenticated user as reminded for a meeting" })
  async markReminded(@CurrentUser() user: any, @Param("id") id: string) {
    return this.meetings.markReminded(user.companyId, user.userId || user.id, id);
  }

  @Delete(":id")
  @RequirePermission("meetings.manage")
  @ApiOperation({ summary: "Delete a meeting" })
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    return this.meetings.remove(user.companyId, user.userId || user.id, user.role, id);
  }
}
