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
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequireFeature } from "../entitlements/require-feature.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { assertStateValues } from "../common/state-values.js";
import { dayBound } from "../common/date-bounds.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

/**
 * Performance review rounds. The people screen lists cycles, creates one,
 * reads its appraisals, and reads the signed-in employee's own appraisals.
 */
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("performance-cycles")
@RequireFeature("hr_core.performance")
export class PerformanceCyclesController {
  constructor(private readonly prisma: PrismaService) {}

  private toDate(value: any, fallback?: Date, edge: "start" | "end" = "start"): Date {
    if (value) {
      const d = dayBound(String(value), edge);
      if (d && !Number.isNaN(d.getTime())) return d;
    }
    return fallback ?? new Date();
  }

  @Get()
  @RequirePermission("people.view")
  @ResponseMessage("Performance cycles listed")
  async list(@CurrentUser() user: any) {
    return this.prisma.performanceCycle.findMany({
      where: { companyId: user.companyId },
      orderBy: { start: "desc" },
    });
  }

  @Post()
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
  @RequirePermission("people.view")
  @ResponseMessage("Appraisals listed")
  async listAppraisals(@Param("id") id: string, @CurrentUser() user: any) {
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!cycle) throw new NotFoundException("Performance cycle not found");
    return this.prisma.performanceAppraisal.findMany({
      where: { cycleId: id, companyId: user.companyId },
      orderBy: { updatedAt: "desc" },
    });
  }

  @Put(":id/appraisals/:employeeId")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Appraisal saved")
  async saveAppraisal(
    @Param("id") id: string,
    @Param("employeeId") employeeId: string,
    @Body() body: any,
    @CurrentUser() user: any,
  ) {
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!cycle) throw new NotFoundException("Performance cycle not found");
    await assertTenantRefs(user.companyId, [
      { value: employeeId, model: this.prisma.employee, label: "employee", softDelete: true },
    ]);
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
