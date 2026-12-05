import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  Query,
  ForbiddenException,
  HttpCode,
} from "@nestjs/common";
import { IsString, IsOptional, IsNumber } from "class-validator";
import { AttendanceService } from "./attendance.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class CreateAttendanceBody {
  @IsString()
  employeeId!: string;

  @IsString()
  companyId!: string;

  @IsOptional()
  date?: Date;

  @IsOptional()
  checkIn?: Date;

  @IsOptional()
  checkOut?: Date;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateAttendanceBody {
  @IsOptional()
  checkOut?: Date;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  shiftStatus?: string;

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsOptional()
  @IsNumber()
  accuracyMeters?: number;
}

export class CheckInBody {
  @IsOptional()
  @IsString()
  employeeId?: string;

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsOptional()
  @IsNumber()
  accuracyMeters?: number;
}

export class CheckOutBody {
  @IsOptional()
  @IsString()
  employeeId?: string;

  @IsOptional()
  @IsString()
  attendanceId?: string;

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsOptional()
  @IsNumber()
  accuracyMeters?: number;
}

export class BreakBody {
  @IsOptional()
  @IsString()
  attendanceId?: string;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/attendance")
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post()
  @RequirePermission("people.view")
  async create(@Body() body: CreateAttendanceBody, @CurrentUser() user: any) {
    const attendance = await this.attendanceService.create(
      { ...body, companyId: user.companyId },
      user.companyId,
      user,
    );
    return attendance;
  }

  @Get()
  @RequirePermission("people.view")
  async findAll(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
  ) {
    const hasViewAll = user?.permissions?.includes("people.view_all_attendance");
    let effectiveEmployeeId = employeeId;
    if (!hasViewAll) {
      const callerEmployee = await this.attendanceService.findEmployeeByUserId(
        user.userId || user.id,
        user.companyId,
      );
      if (!callerEmployee) {
        return [];
      }
      if (employeeId && employeeId !== callerEmployee.id) {
        throw new ForbiddenException(
          "Cannot view another employee's attendance without people.view_all_attendance permission",
        );
      }
      effectiveEmployeeId = callerEmployee.id;
    }
    const attendance = await this.attendanceService.findAll(user.companyId, effectiveEmployeeId);
    return attendance;
  }

  @Get("current")
  @RequirePermission("people.view")
  async current(@CurrentUser() user: any) {
    return this.attendanceService.getCurrent(user.companyId, user.userId || user.id);
  }

  @Get(":id")
  @RequirePermission("people.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    const attendance = await this.attendanceService.findOne(id, user.companyId);
    const hasViewAll = user?.permissions?.includes("people.view_all_attendance");
    const currentUserId = user.userId || user.id;
    if (!hasViewAll && attendance.employee?.userId !== currentUserId) {
      throw new ForbiddenException("Cannot view another employee's attendance record");
    }
    return attendance;
  }

  @Post("check-in")
  @RequirePermission("people.view")
  async checkIn(@Body() body: CheckInBody, @CurrentUser() user: any) {
    return this.attendanceService.checkIn(user.companyId, user, body);
  }

  @Post("check-out")
  @HttpCode(200)
  @RequirePermission("people.view")
  async checkOut(@Body() body: CheckOutBody, @CurrentUser() user: any) {
    return this.attendanceService.selfCheckOut(user.companyId, user, body);
  }

  @Post("break")
  @HttpCode(200)
  @RequirePermission("people.view")
  async breakStart(@Body() body: BreakBody, @CurrentUser() user: any) {
    return this.attendanceService.selfBreak(user.companyId, user, body);
  }

  @Put(":id")
  @RequirePermission("people.correct_attendance")
  async update(@Param("id") id: string, @Body() body: UpdateAttendanceBody, @CurrentUser() user: any) {
    const attendance = await this.attendanceService.update(id, body, user.companyId, user);
    return attendance;
  }
}
