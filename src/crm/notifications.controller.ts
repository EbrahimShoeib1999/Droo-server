import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
  Query,
} from "@nestjs/common";
import { IsString, IsOptional, IsBoolean } from "class-validator";
import { NotificationsService } from "./notifications.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateNotificationBody {
  @IsString()
  userId!: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsString()
  title!: string;

  @IsString()
  body!: string;

  @IsOptional()
  @IsString()
  entityType?: string;

  @IsOptional()
  @IsString()
  entityId?: string;

  @IsOptional()
  @IsBoolean()
  read?: boolean;

  // the values the screen needs for its own translation
  @IsOptional()
  params?: Record<string, unknown>;
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
@Controller("crm/notifications")
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  /**
   * JWT payloads have varied over time (`userId`, `id`, `sub`). Normalize to a
   * single actor id so notification ownership and creation RBAC never silently
   * receive `undefined`.
   */
  private actorId(user: any): string {
    return user?.userId || user?.id || user?.sub;
  }

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Notifications retrieved")
  async findAll(
    @CurrentUser() user: any,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("unreadOnly") unreadOnly?: string,
    @Query("type") type?: string,
  ) {
    return this.notificationsService.findAll(user.companyId, this.actorId(user), {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      unreadOnly: unreadOnly === "true" || unreadOnly === "1",
      type: type || undefined,
    });
  }

  @Get("unread-count")
  @RequirePermission("crm.view")
  @ResponseMessage("Unread count retrieved")
  async getUnreadCount(@CurrentUser() user: any) {
    return this.notificationsService.getUnreadCount(user.companyId, this.actorId(user));
  }

  @Post()
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Notification created")
  async create(
    @Body() body: CreateNotificationBody,
    @CurrentUser() user: any
  ) {
    return this.notificationsService.create(body, user.companyId, this.actorId(user));
  }

  @Post("mark-all-read")
  @RequirePermission("crm.view")
  @ResponseMessage("All notifications marked as read")
  async markAllAsRead(@CurrentUser() user: any) {
    return this.notificationsService.markAllAsRead(user.companyId, this.actorId(user));
  }

  @Patch(":id/read")
  @RequirePermission("crm.view")
  @ResponseMessage("Notification marked as read")
  async markAsReadPatch(
    @Param("id") id: string,
    @CurrentUser() user: any
  ) {
    return this.notificationsService.markAsRead(id, user.companyId, this.actorId(user));
  }

  @Put(":id/read")
  @RequirePermission("crm.view")
  @ResponseMessage("Notification marked as read")
  async markAsReadPut(
    @Param("id") id: string,
    @CurrentUser() user: any
  ) {
    return this.notificationsService.markAsRead(id, user.companyId, this.actorId(user));
  }

  @Delete(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Notification deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.notificationsService.remove(id, user.companyId, this.actorId(user));
  }

  // -- WP-10: Notification migration endpoints --
  // Gate A / F-02 & F-03: tenant context is derived exclusively from the
  // authenticated caller. A client-supplied companyId is only accepted when it
  // matches the caller's own company; it is never an authorization source.

  @Get("user-info")
  @RequirePermission("crm.view")
  @ResponseMessage("User info retrieved")
  async getUserInfo(@Query() query: { userId: string; companyId?: string }, @CurrentUser() user: any) {
    return this.notificationsService.getUserInfo(query.userId, user.companyId, query.companyId);
  }

  @Get("admins")
  @RequirePermission("crm.view")
  @ResponseMessage("Admin emails retrieved")
  async getAdmins(@Query() query: { companyId?: string }, @CurrentUser() user: any) {
    return this.notificationsService.getAdmins(user.companyId, this.actorId(user), query.companyId);
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Notification retrieved")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.notificationsService.findOne(user.companyId, this.actorId(user), id);
  }

}
