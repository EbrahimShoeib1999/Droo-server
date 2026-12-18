import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  Max,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";
import { DailyReportStatus } from "@prisma/client";
import { DailyReportsService } from "./daily-reports.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class TaskSummaryRefBody {
  @IsString()
  id!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  projectTitle?: string;
}

export class CreateDailyReportBody {
  @IsString()
  employeeId!: string;

  @IsString()
  employeeName!: string;

  @IsOptional()
  @IsString()
  userPhotoUrl?: string;

  @IsString()
  attendanceId!: string;

  @IsOptional()
  @IsString()
  checkInTime?: string;

  @IsOptional()
  @IsString()
  checkOutTime?: string;

  @IsOptional()
  @IsNumber()
  totalHours?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TaskSummaryRefBody)
  tasksCompleted!: TaskSummaryRefBody[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TaskSummaryRefBody)
  tasksInProgress!: TaskSummaryRefBody[];

  @IsString()
  summary!: string;

  @IsOptional()
  @IsString()
  blockers?: string;

  @IsOptional()
  @IsString()
  planTomorrow?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(5)
  productivityRating?: number;

  @IsOptional()
  @IsBoolean()
  isSkipped?: boolean;

  @IsOptional()
  @IsString()
  skipReason?: string;
}

export class UpdateDailyReportBody {
  @IsOptional()
  @IsString()
  employeeName?: string;

  @IsOptional()
  @IsString()
  userPhotoUrl?: string;

  @IsOptional()
  @IsString()
  checkInTime?: string;

  @IsOptional()
  @IsString()
  checkOutTime?: string;

  @IsOptional()
  @IsNumber()
  totalHours?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TaskSummaryRefBody)
  tasksCompleted?: TaskSummaryRefBody[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TaskSummaryRefBody)
  tasksInProgress?: TaskSummaryRefBody[];

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsString()
  blockers?: string;

  @IsOptional()
  @IsString()
  planTomorrow?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(5)
  productivityRating?: number;

  @IsOptional()
  @IsBoolean()
  isSkipped?: boolean;

  @IsOptional()
  @IsString()
  skipReason?: string;
}

export class ReviewDailyReportBody {
  @IsOptional()
  @IsString()
  managerComment?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(5)
  managerRating?: number;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/daily-reports")
export class DailyReportsController {
  constructor(private readonly service: DailyReportsService) {}

  @Get()
  @RequirePermission("people.view")
  async list(
    @CurrentUser() user: any,
    @Query("mine") mine?: string,
    @Query("employeeId") employeeId?: string,
    @Query("startDate") startDate?: string,
    @Query("endDate") endDate?: string,
    @Query("status") status?: DailyReportStatus,
    @Query("hasBlockers") hasBlockers?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.service.list(user.companyId, {
      employeeId,
      ownerUserId: mine === "true" ? (user.id ?? user.userId ?? "") : undefined,
      startDate,
      endDate,
      status,
      hasBlockers: hasBlockers === "true",
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get(":id")
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.get(user.companyId, id);
  }

  @Get("employee/:employeeId/date/:date")
  @RequirePermission("people.view")
  async getByEmployeeAndDate(
    @Param("employeeId") employeeId: string,
    @Param("date") date: string,
    @CurrentUser() user: any,
  ) {
    return this.service.getByEmployeeAndDate(user.companyId, employeeId, date);
  }

  @Post()
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report created")
  async create(@Body() body: CreateDailyReportBody, @CurrentUser() user: any) {
    return this.service.create(user.companyId, user.id, body);
  }

  @Put(":id")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report updated")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateDailyReportBody,
    @CurrentUser() user: any,
  ) {
    return this.service.update(user.companyId, user.id, id, body, user);
  }

  @Post(":id/review")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report reviewed")
  async review(
    @Param("id") id: string,
    @Body() body: ReviewDailyReportBody,
    @CurrentUser() user: any,
  ) {
    return this.service.review(user.companyId, user.id, id, body);
  }

  @Delete(":id")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.remove(user.companyId, user.id, id);
  }
}