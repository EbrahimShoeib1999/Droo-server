import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequireFeature } from "../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Access } from "../authorization/access.decorator.js";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { AttendanceService } from "./attendance.service.js";
import { readableEmployee } from "./own-records.js";
import { PrismaService } from "../common/prisma.service.js";
import { assertStateValues } from "../common/state-values.js";
import { dayBound } from "../common/date-bounds.js";

/**
 * Performance review rounds. The people screen lists cycles, creates one,
 * reads its appraisals, and reads the signed-in employee's own appraisals.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("performance-cycles")
@RequireFeature("hr_core.performance")
export class PerformanceCyclesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly scopes: ScopeService,
  ) {}

  private toDate(value: any, fallback?: Date, edge: "start" | "end" = "start"): Date {
    if (value) {
      const d = dayBound(String(value), edge);
      if (d && !Number.isNaN(d.getTime())) return d;
    }
    return fallback ?? new Date();
  }

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (العامة)" })
@ApiOperation({ summary: "عرض list (العامة)" })

  @RequirePermission("people.view")
  @ResponseMessage("Performance cycles listed")
  async list(@CurrentUser() user: any) {
    return this.prisma.performanceCycle.findMany({
      where: { companyId: user.companyId },
      orderBy: { start: "desc" },
    });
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
  @ResponseMessage("Performance cycle created")
  async create(@Body() body: any, @CurrentUser() user: any) {
    assertStateValues("PerformanceCycle", body);
    const start = this.toDate(body?.start);
    const end = this.toDate(body?.end, new Date(start.getTime() + 365 * 86400000), "end");
    return this.prisma.performanceCycle.create({
      data: {
        companyId: user.companyId,
        name: String(body?.name ?? "دورة تقييم جديدة"),
        type: String(body?.type ?? "annual"),
        start,
        end,
        status: String(body?.status ?? "draft"),
        createdBy: String(user.id ?? user.userId ?? ""),
      },
    });
  }

  @Get("me/appraisals")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض mine (me/appraisals)", description: "me/appraisals" })
@ApiOperation({ summary: "عرض mine (me/appraisals)", description: "me/appraisals" })

  @RequirePermission("people.view")
  @ResponseMessage("My appraisals listed")
  async mine(@CurrentUser() user: any) {
    const employee = await this.prisma.employee.findFirst({
      where: { companyId: user.companyId, userId: user.id ?? user.userId },
      select: { id: true },
    });
    if (!employee) return [];
    const rows = await this.prisma.performanceAppraisal.findMany({
      where: { companyId: user.companyId, employeeId: employee.id },
      include: { cycle: true },
      orderBy: { updatedAt: "desc" },
    });
    return rows.map((r) => ({
      id: r.id,
      cycleId: r.cycleId,
      employeeId: r.employeeId,
      grade: r.grade ?? undefined,
      points: r.points ?? undefined,
      updatedBy: r.updatedBy ?? undefined,
      updatedAt: r.updatedAt,
      cycleName: r.cycle?.name ?? "",
      cycleType: r.cycle?.type ?? "",
    }));
  }

  @Get(":id/appraisals")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list Appraisals (id/appraisals)", description: ":id/appraisals" })
@ApiOperation({ summary: "عرض list Appraisals (id/appraisals)", description: ":id/appraisals" })

  @RequirePermission("people.view")
  @ResponseMessage("Appraisals listed")
  async listAppraisals(@Param("id") id: string, @CurrentUser() user: any) {
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!cycle) throw new NotFoundException("Performance cycle not found");
    const scope = await readableEmployee(user, ["people.view_performance"], this.attendance);
    if (!scope) return [];
    return this.prisma.performanceAppraisal.findMany({
      where: { cycleId: id, companyId: user.companyId, employeeId: scope.employeeId },
      orderBy: { updatedAt: "desc" },
    });
  }

  @Put(":id/appraisals/:employeeId")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل save Appraisal (id/appraisals/:employeeId)", description: ":id/appraisals/:employeeId" })
@ApiOperation({ summary: "تعديل save Appraisal (id/appraisals/:employeeId)", description: ":id/appraisals/:employeeId" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Appraisal saved")
  async saveAppraisal(
    @Param("id") id: string,
    @Param("employeeId") employeeId: string,
    @Body() body: any,
    @CurrentUser() user: any,
    @Access() access?: AccessContext,
  ) {
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!cycle) throw new NotFoundException("Performance cycle not found");
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId: user.companyId, deletedAt: null },
      select: { userId: true },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    if (access) await this.scopes.assertInScope(access, "people.performance", "userId", employee.userId);
    const points = body?.points === undefined || body?.points === null ? null : Number(body.points);
    return this.prisma.performanceAppraisal.upsert({
      where: { cycleId_employeeId: { cycleId: id, employeeId } },
      update: {
        grade: body?.grade === undefined ? undefined : String(body.grade),
        points: points === null ? undefined : points,
        updatedBy: String(user.id ?? user.userId ?? ""),
      },
      create: {
        companyId: user.companyId,
        cycleId: id,
        employeeId,
        grade: body?.grade === undefined ? null : String(body.grade),
        points,
        updatedBy: String(user.id ?? user.userId ?? ""),
      },
    });
  }
}
