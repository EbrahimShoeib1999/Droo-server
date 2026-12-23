import { ForbiddenException,
  Body,
  Controller,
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
import { IsArray, IsBoolean, IsOptional, IsString } from "class-validator";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { NotificationsService } from "./notifications.service.js";

class UpdatePreferencesDto {
  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  email?: boolean;

  @IsOptional()
  @IsBoolean()
  pushEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  push?: boolean;

  @IsOptional()
  @IsBoolean()
  inAppEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  inApp?: boolean;

  @IsOptional()
  @IsBoolean()
  chatMentionsOnly?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  mutedTypes?: string[];
}

@ApiTags("Notifications")
@ApiBearerAuth("bearer")
@Controller("notifications")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: "List notifications for the authenticated user" })
  async list(
    @CurrentUser() user: any,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("unreadOnly") unreadOnly?: string,
    @Query("type") type?: string,
  ) {
    return this.notifications.listForUser(user.companyId, user.userId || user.id, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      unreadOnly: unreadOnly === "true",
      type: type || undefined,
    });
  }

  @Post()
  // Raising a notification is a working-member action, but "working member" is
  // not one atom: HR, CRM and task roles all qualify, a read-only role does not.
  // The list is explicit so a new role is added here on purpose.
  @ApiOperation({ summary: "Create a notification for the current user" })
  async create(@CurrentUser() user: any, @Body() body: any) {
    const permissions: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
    const canNotify = [
      "tasks.edit",
      "people.manage_employees",
      "crm.manage_tasks",
      "crm.manage_contacts",
      "users.manage_roles",
      "company.manage",
    ].some((atom) => permissions.includes(atom));
    if (!canNotify) {
      throw new ForbiddenException({
        message: "مش عندك صلاحية إنشاء إشعار",
        code: "MISSING_PERMISSION",
        required: "notifications.send",
      });
    }
    const recipientId = String(body?.userId ?? user.userId ?? user.id);
    await this.notifications.assertSameCompanyRecipient(user.companyId, recipientId, user.userId ?? user.id);
    return this.notifications.create({
      companyId: user.companyId,
      userId: recipientId,
      title: String(body?.title ?? ""),
      message: String(body?.message ?? body?.body ?? ""),
      type: body?.type ? String(body.type) : undefined,
      titleKey: body?.titleKey ? String(body.titleKey) : undefined,
      bodyKey: body?.bodyKey ? String(body.bodyKey) : undefined,
      params: body?.params && typeof body.params === "object" ? body.params : undefined,
      link: body?.link ? String(body.link) : undefined,
    });
  }

  @Get("unread-count")
  @ApiOperation({ summary: "Get unread notification count" })
  async unreadCount(@CurrentUser() user: any) {
    return this.notifications.getUnreadCount(user.companyId, user.userId || user.id);
  }

  @Patch(":id/read")
  @ApiOperation({ summary: "Mark a notification as read" })
  async markRead(@CurrentUser() user: any, @Param("id") id: string) {
    return this.notifications.markRead(user.companyId, user.userId || user.id, id);
  }

  @Post("read-all")
  @ApiOperation({ summary: "Mark all notifications as read" })
  @HttpCode(HttpStatus.OK)
  async markAllRead(@CurrentUser() user: any) {
    return this.notifications.markAllRead(user.companyId, user.userId || user.id);
  }

  @Get("preferences")
  @ApiOperation({ summary: "Get notification preferences for the authenticated user" })
  async getPreferences(@CurrentUser() user: any) {
    return this.notifications.getPreferences(user.companyId, user.userId || user.id);
  }

  @Patch("preferences")
  @ApiOperation({ summary: "Update notification preferences for the authenticated user" })
  async updatePreferences(@CurrentUser() user: any, @Body() dto: UpdatePreferencesDto) {
    const normalized = {
      emailEnabled: dto.emailEnabled ?? dto.email,
      pushEnabled: dto.pushEnabled ?? dto.push,
      inAppEnabled: dto.inAppEnabled ?? dto.inApp,
      chatMentionsOnly: dto.chatMentionsOnly,
      mutedTypes: dto.mutedTypes,
    };
    return this.notifications.updatePreferences(user.companyId, user.userId || user.id, normalized);
  }
}
