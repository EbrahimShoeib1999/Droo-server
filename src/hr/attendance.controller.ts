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
} from "@nestjs/common";
import { IsString, IsOptional } from "class-validator";
import { AttendanceService } from "./attendance.service";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { EntitlementGuard } from "../entitlements/entitlement.guard";
import { RequireModule } from "../entitlements/require-module.decorator";
import { RequirePermission } from "../auth/decorators/require-permission.decorator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";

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
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr")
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
    return { data: attendance, message: "Attendance recorded" };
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
        return { data: [], message: "Attendance listed" };
      }
      if (employeeId && employeeId !== callerEmployee.id) {
        throw new ForbiddenException(
          "Cannot view another employee's attendance without people.view_all_attendance permission",
        );
      }
      effectiveEmployeeId = callerEmployee.id;
    }
    const attendance = await this.attendanceService.findAll(user.companyId, effectiveEmployeeId);
    return { data: attendance, message: "Attendance listed" };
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
    return { data: attendance, message: "Attendance retrieved" };
  }

  @Put(":id")
  @RequirePermission("people.correct_attendance")
  async update(@Param("id") id: string, @Body() body: UpdateAttendanceBody, @CurrentUser() user: any) {
    const attendance = await this.attendanceService.update(id, body, user.companyId);
    return { data: attendance, message: "Attendance updated" };
  }
}
