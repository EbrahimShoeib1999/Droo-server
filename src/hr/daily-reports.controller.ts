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
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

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
import { AttendanceService } from "./attendance.service.js";
import { readableEmployee } from "./own-records.js";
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

  @IsOptional()
  @IsBoolean()
  approved?: boolean;

  @IsOptional()
  @IsString()
  feedback?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(5)
  rating?: number;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/daily-reports")
export class DailyReportsController {
  constructor(
    private readonly service: DailyReportsService,
    private readonly attendance: AttendanceService,
  ) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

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
    const limitValue = limit ? Number(limit) : undefined;
    const offsetValue = offset ? Number(offset) : undefined;
    const scope = await readableEmployee(user, ["people.view_all_reports"], this.attendance, employeeId);
    if (!scope) return { records: [], total: 0, limit: limitValue ?? 50, offset: offsetValue ?? 0 };
    return this.service.list(user.companyId, {
      employeeId: scope.employeeId,
      ownerUserId: mine === "true" ? (user.id ?? user.userId ?? "") : undefined,
      startDate,
      endDate,
      status,
      hasBlockers: hasBlockers === "true",
      limit: limitValue,
      offset: offsetValue,
    });
  }

  @Get(":id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })
@ApiOperation({ summary: "عرض find One (id)", description: ":id" })

  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.getReadable(user, { id });
  }

  @Get("employee/:employeeId/date/:date")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get By Employee And Date (employee/:employeeId/date/:date)", description: "employee/:employeeId/date/:date" })
@ApiOperation({ summary: "عرض get By Employee And Date (employee/:employeeId/date/:date)", description: "employee/:employeeId/date/:date" })

  @RequirePermission("people.view")
  async getByEmployeeAndDate(
    @Param("employeeId") employeeId: string,
    @Param("date") date: string,
    @CurrentUser() user: any,
  ) {
    await readableEmployee(user, ["people.view_all_reports"], this.attendance, employeeId);
    return this.service.getByEmployeeAndDate(user.companyId, employeeId, date);
  }

  @Post()
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report created")
  async create(@Body() body: CreateDailyReportBody, @CurrentUser() user: any) {
    return this.service.create(user.companyId, user.id, body);
  }

  @Put(":id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report updated")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateDailyReportBody,
    @CurrentUser() user: any,
  ) {
    return this.service.update(user.companyId, user.id, id, body, user);
  }

  @Put(":id/review")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report reviewed")
  async reviewPut(
    @Param("id") id: string,
    @Body() body: ReviewDailyReportBody,
    @CurrentUser() user: any,
  ) {
    const normalized = {
      managerComment: body.managerComment ?? body.feedback,
      managerRating: body.managerRating ?? body.rating,
    };
    return this.service.review(user.companyId, user.id, id, normalized);
  }

  @Post(":id/review")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء review (id/review)", description: ":id/review" })
@ApiOperation({ summary: "إنشاء review (id/review)", description: ":id/review" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report reviewed")
  async review(
    @Param("id") id: string,
    @Body() body: ReviewDailyReportBody,
    @CurrentUser() user: any,
  ) {
    const normalized = {
      managerComment: body.managerComment ?? body.feedback,
      managerRating: body.managerRating ?? body.rating,
    };
    return this.service.review(user.companyId, user.id, id, normalized);
  }

  @Delete(":id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.service.remove(user.companyId, user.id, id);
  }
}