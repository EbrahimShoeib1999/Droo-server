import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { holdsAny } from "./own-records.js";

/**
 * The attendance screens read /hr/attendance/notifications and
 * /hr/attendance/notification-preferences. Those paths used to fall through to
 * the attendance record route, so this controller is registered ahead of it and
 * serves them from the AttendanceNotification table. Per-type preferences are
 * stored as the muted list on NotificationPreference, which is the table the
 * rest of the notification settings already use.
 */
const TYPES = [
  ["lateCheckIn", "late_check_in"],
  ["missedCheckOut", "missed_check_out"],
  ["earlyCheckOut", "early_check_out"],
  ["breakViolation", "break_violation"],
  ["overtime", "overtime"],
  ["absence", "absence"],
] as const;

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@ApiTags("HR")
@ApiBearerAuth("bearer")
@Controller("hr/attendance")
export class AttendanceNotificationsCompatController {
  constructor(private readonly prisma: PrismaService) {}

  private actorId(user: any) {
    return String(user.id ?? user.userId ?? "");
  }

  private async employeeIdFor(user: any): Promise<string> {
    const employee = await this.prisma.employee.findFirst({
      where: { companyId: user.companyId, userId: this.actorId(user) },
      select: { id: true },
    });
    return employee?.id ?? "";
  }

  /** Which rows the caller may mark as read: their own, or all for who manages them. */
  private async writableRows(user: any): Promise<{ companyId: string; employeeId?: string }> {
    if (holdsAny(user, "people.manage_employees")) return { companyId: user.companyId };
    return { companyId: user.companyId, employeeId: await this.employeeIdFor(user) };
  }

  @Get("notifications")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض list (notifications)", description: "notifications" })
@ApiOperation({ summary: "عرض list (notifications)", description: "notifications" })

  @RequirePermission("people.view")
  @ResponseMessage("Attendance notifications listed")
  async list(
    @CurrentUser() user: any,
    @Query("employeeId") employeeId?: string,
    @Query("isRead") isRead?: string,
    @Query("type") type?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    const where: any = { companyId: user.companyId };
    if (employeeId) where.employeeId = employeeId;
    if (type) where.type = type;
    if (isRead !== undefined && isRead !== "") where.isRead = isRead === "true";
    return this.prisma.attendanceNotification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit ? Math.min(Number(limit) || 50, 200) : 50,
      skip: offset ? Number(offset) || 0 : 0,
    });
  }

  @Get("notifications/unread-count")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض unread Count (notifications/unread-count)", description: "notifications/unread-count" })
@ApiOperation({ summary: "عرض unread Count (notifications/unread-count)", description: "notifications/unread-count" })

  @RequirePermission("people.view")
  @ResponseMessage("Unread attendance notifications counted")
  async unreadCount(@CurrentUser() user: any) {
    const count = await this.prisma.attendanceNotification.count({
      where: { companyId: user.companyId, isRead: false },
    });
    return { count };
  }

  @Post("notifications/mark-all-read")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء mark All Read (notifications/mark-all-read)", description: "notifications/mark-all-read" })
@ApiOperation({ summary: "إنشاء mark All Read (notifications/mark-all-read)", description: "notifications/mark-all-read" })

  @RequirePermission("people.view")
  @ResponseMessage("All attendance notifications marked as read")
  async markAllRead(@CurrentUser() user: any) {
    const res = await this.prisma.attendanceNotification.updateMany({
      where: { ...(await this.writableRows(user)), isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updated: res.count };
  }

  @Post("notifications/bulk")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء bulk Create (notifications/bulk)", description: "notifications/bulk" })
@ApiOperation({ summary: "إنشاء bulk Create (notifications/bulk)", description: "notifications/bulk" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Attendance notifications created")
  async bulkCreate(@Body() body: any, @CurrentUser() user: any) {
    const rows: any[] = Array.isArray(body) ? body : Array.isArray(body?.items) ? body.items : [];
    if (rows.length === 0) return [];
    const created: any[] = [];
    for (const row of rows) {
      created.push(await this.createOne(row, user));
    }
    return created;
  }

  @Post("notifications")
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (notifications)", description: "notifications" })
@ApiOperation({ summary: "إنشاء create (notifications)", description: "notifications" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Attendance notification created")
  async create(@Body() body: any, @CurrentUser() user: any) {
    return this.createOne(body, user);
  }

  private async createOne(body: any, user: any) {
    const employeeId = String(body?.employeeId ?? "");
    const employee = employeeId
      ? await this.prisma.employee.findFirst({
          where: { id: employeeId, companyId: user.companyId },
          select: { id: true, firstName: true, lastName: true },
        })
      : null;
    if (!employee) throw new NotFoundException("Employee not found");
    const date = body?.attendanceDate ? new Date(String(body.attendanceDate)) : new Date();
    return this.prisma.attendanceNotification.create({
      data: {
        companyId: user.companyId,
        employeeId: employee.id,
        employeeName:
          String(body?.employeeName ?? "") ||
          `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim(),
        type: String(body?.type ?? "late_check_in"),
        message: String(body?.message ?? ""),
        severity: String(body?.severity ?? "medium"),
        attendanceDate: Number.isNaN(date.getTime()) ? new Date() : date,
        checkInTime: body?.checkInTime ? String(body.checkInTime) : null,
        checkOutTime: body?.checkOutTime ? String(body.checkOutTime) : null,
        expectedCheckIn: body?.expectedCheckIn ? String(body.expectedCheckIn) : null,
        expectedCheckOut: body?.expectedCheckOut ? String(body.expectedCheckOut) : null,
        lateMinutes:
          body?.lateMinutes === undefined || body?.lateMinutes === null
            ? null
            : Number(body.lateMinutes),
        createdBy: this.actorId(user),
      },
    });
  }

  @Get("notifications/:id")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get (notifications/:id)", description: "notifications/:id" })
@ApiOperation({ summary: "عرض get (notifications/:id)", description: "notifications/:id" })

  @RequirePermission("people.view")
  @ResponseMessage("Attendance notification fetched")
  async get(@Param("id") id: string, @CurrentUser() user: any) {
    const row = await this.prisma.attendanceNotification.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!row) throw new NotFoundException("Attendance notification not found");
    return row;
  }

  @Patch("notifications/:id/read")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي mark Read (notifications/:id/read)", description: "notifications/:id/read" })
@ApiOperation({ summary: "تعديل جزئي mark Read (notifications/:id/read)", description: "notifications/:id/read" })

  @RequirePermission("people.view")
  @ResponseMessage("Attendance notification marked as read")
  async markRead(@Param("id") id: string, @CurrentUser() user: any) {
    const row = await this.prisma.attendanceNotification.findFirst({
      where: { ...(await this.writableRows(user)), id },
    });
    if (!row) throw new NotFoundException("Attendance notification not found");
    return this.prisma.attendanceNotification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
    });
  }

  @Put("notifications/:id")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (notifications/:id)", description: "notifications/:id" })
@ApiOperation({ summary: "تعديل update (notifications/:id)", description: "notifications/:id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Attendance notification updated")
  async update(@Param("id") id: string, @Body() body: any, @CurrentUser() user: any) {
    const row = await this.prisma.attendanceNotification.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!row) throw new NotFoundException("Attendance notification not found");
    return this.prisma.attendanceNotification.update({
      where: { id },
      data: {
        message: body?.message === undefined ? undefined : String(body.message),
        severity: body?.severity === undefined ? undefined : String(body.severity),
        isRead: body?.isRead === undefined ? undefined : Boolean(body.isRead),
      },
    });
  }

  @Delete("notifications/:id")
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (notifications/:id)", description: "notifications/:id" })
@ApiOperation({ summary: "حذف remove (notifications/:id)", description: "notifications/:id" })

  @RequirePermission("people.manage_employees")
  @ResponseMessage("Attendance notification deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    const row = await this.prisma.attendanceNotification.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!row) throw new NotFoundException("Attendance notification not found");
    await this.prisma.attendanceNotification.delete({ where: { id } });
    return { id, deleted: true };
  }

  @Get("notification-preferences")
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get Preferences (notification-preferences)", description: "notification-preferences" })
@ApiOperation({ summary: "عرض get Preferences (notification-preferences)", description: "notification-preferences" })

  @RequirePermission("people.view")
  @ResponseMessage("Notification preferences fetched")
  async getPreferences(@CurrentUser() user: any) {
    const userId = this.actorId(user);
    const pref = await this.prisma.notificationPreference.findUnique({
      where: { companyId_userId: { companyId: user.companyId, userId } },
    });
    const muted: string[] = (pref?.mutedTypes as string[]) ?? [];
    const out: any = { employeeId: await this.employeeIdFor(user) };
    for (const [field, type] of TYPES) out[field] = !muted.includes(type);
    out.emailEnabled = pref?.emailEnabled ?? true;
    out.pushEnabled = pref?.pushEnabled ?? true;
    out.inAppEnabled = pref?.inAppEnabled ?? true;
    return out;
  }

  @Patch("notification-preferences")
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي update Preferences (notification-preferences)", description: "notification-preferences" })
@ApiOperation({ summary: "تعديل جزئي update Preferences (notification-preferences)", description: "notification-preferences" })

  @RequirePermission("people.view")
  @ResponseMessage("Notification preferences updated")
  async updatePreferences(@Body() body: any, @CurrentUser() user: any) {
    const userId = this.actorId(user);
    const current = await this.prisma.notificationPreference.findUnique({
      where: { companyId_userId: { companyId: user.companyId, userId } },
    });
    const muted = new Set<string>((current?.mutedTypes as string[]) ?? []);
    for (const [field, type] of TYPES) {
      if (body?.[field] === undefined) continue;
      if (body[field]) muted.delete(type);
      else muted.add(type);
    }
    const data = {
      emailEnabled: body?.emailEnabled === undefined ? undefined : Boolean(body.emailEnabled),
      pushEnabled: body?.pushEnabled === undefined ? undefined : Boolean(body.pushEnabled),
      inAppEnabled: body?.inAppEnabled === undefined ? undefined : Boolean(body.inAppEnabled),
      mutedTypes: Array.from(muted),
    };
    await this.prisma.notificationPreference.upsert({
      where: { companyId_userId: { companyId: user.companyId, userId } },
      update: data,
      create: {
        companyId: user.companyId,
        userId,
        emailEnabled: data.emailEnabled ?? true,
        pushEnabled: data.pushEnabled ?? true,
        inAppEnabled: data.inAppEnabled ?? true,
        mutedTypes: data.mutedTypes,
      },
    });
    return this.getPreferences(user);
  }
}
