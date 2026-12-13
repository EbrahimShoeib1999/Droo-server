import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { IsBoolean, IsOptional } from "class-validator";
import { AttendanceNotificationsService } from "./attendance-notifications.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class UpdateNotificationPreferencesBody {
  @IsOptional()
  @IsBoolean()
  checkInReminder?: boolean;

  @IsOptional()
  @IsBoolean()
  checkOutReminder?: boolean;

  @IsOptional()
  @IsBoolean()
  lateWarning?: boolean;

  @IsOptional()
  @IsBoolean()
  breakReminder?: boolean;

  @IsOptional()
  @IsBoolean()
  dailyReportReminder?: boolean;

  @IsOptional()
  @IsBoolean()
  managerLateAlert?: boolean;

  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pushEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  inAppEnabled?: boolean;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("hr_core")
@Controller("hr/notifications")
export class AttendanceNotificationsController {
  constructor(private readonly service: AttendanceNotificationsService) {}

  @Get("preferences")
  @RequirePermission("people.view")
  async getPreferences(@CurrentUser() user: any) {
    return this.service.getPreferences(user.companyId, user.id);
  }

  @Put("preferences")
  @RequirePermission("people.view")
  @ResponseMessage("Notification preferences updated")
  async updatePreferences(
    @Body() body: UpdateNotificationPreferencesBody,
    @CurrentUser() user: any,
  ) {
    return this.service.updatePreferences(user.companyId, user.id, body);
  }

  // Admin endpoints for sending batch notifications
  @Post("send-late-alerts/:date")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Late alerts sent")
  async sendLateAlerts(
    @Param("date") date: string,
    @CurrentUser() user: any,
  ) {
    return this.service.sendDailyLateAlerts(user.companyId, new Date(date));
  }

  @Post("send-checkin-reminders/:date")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Check-in reminders sent")
  async sendCheckInReminders(
    @Param("date") date: string,
    @CurrentUser() user: any,
  ) {
    return this.service.sendDailyCheckInReminders(user.companyId, new Date(date));
  }

  @Post("send-checkout-reminders/:date")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Check-out reminders sent")
  async sendCheckOutReminders(
    @Param("date") date: string,
    @CurrentUser() user: any,
  ) {
    return this.service.sendDailyCheckOutReminders(user.companyId, new Date(date));
  }

  @Post("send-daily-report-reminders/:date")
  @RequirePermission("people.manage_employees")
  @ResponseMessage("Daily report reminders sent")
  async sendDailyReportReminders(
    @Param("date") date: string,
    @CurrentUser() user: any,
  ) {
    return this.service.sendDailyReportReminders(user.companyId, new Date(date));
  }
}