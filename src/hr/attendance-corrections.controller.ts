import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsDateString, IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import {
  AttendanceCorrectionsService,
  type CorrectionStatus,
} from "./attendance-corrections.service.js";

export class CreateAttendanceCorrectionBody {
  @IsDateString()
  checkIn!: string;

  @IsDateString()
  checkOut!: string;

  @IsString()
  @MaxLength(1000)
  reason!: string;
}

export class DecideAttendanceCorrectionBody {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class ListAttendanceCorrectionsQuery {
  @IsOptional()
  @IsIn(["PENDING", "APPROVED", "REJECTED"])
  status?: CorrectionStatus;
}

@ApiTags("HR")
@ApiBearerAuth("bearer")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/attendance-corrections")
export class AttendanceCorrectionsController {
  constructor(private readonly corrections: AttendanceCorrectionsService) {}

  @Get("mine")
  @ApiOperation({ summary: "The caller's own correction requests" })
  listMine(@CurrentUser() user: any) {
    return this.corrections.listMine(user.companyId, user.userId || user.id);
  }

  @Post()
  @ApiOperation({ summary: "Ask for a missing or wrong punch to be corrected" })
  create(@CurrentUser() user: any, @Body() body: CreateAttendanceCorrectionBody) {
    return this.corrections.createMine(user.companyId, user.userId || user.id, body);
  }

  @Get()
  @RequirePermission("people.correct_attendance")
  @ApiOperation({ summary: "Correction requests of the company" })
  list(
    @CurrentUser() user: any,
    @Query() query: ListAttendanceCorrectionsQuery,
    @Access() access?: AccessContext,
  ) {
    return this.corrections.list(user.companyId, query.status, access);
  }

  @Post(":id/approve")
  @HttpCode(200)
  @RequirePermission("people.correct_attendance")
  @ApiOperation({ summary: "Approve a correction and apply it to the attendance record" })
  approve(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: DecideAttendanceCorrectionBody,
    @Access() access?: AccessContext,
  ) {
    return this.corrections.decide(
      user.companyId,
      user.userId || user.id,
      id,
      "APPROVED",
      body.comment,
      access,
    );
  }

  @Post(":id/reject")
  @HttpCode(200)
  @RequirePermission("people.correct_attendance")
  @ApiOperation({ summary: "Reject a correction" })
  reject(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() body: DecideAttendanceCorrectionBody,
    @Access() access?: AccessContext,
  ) {
    return this.corrections.decide(
      user.companyId,
      user.userId || user.id,
      id,
      "REJECTED",
      body.comment,
      access,
    );
  }
}
