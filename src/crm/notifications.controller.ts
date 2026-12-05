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
}

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
@Controller("crm/notifications")
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ResponseMessage("Notifications retrieved")
  async findAll(@CurrentUser() user: any) {
    return this.notificationsService.findAll(user.companyId, user.userId);
  }

  @Get("unread-count")
  @ResponseMessage("Unread count retrieved")
  async getUnreadCount(@CurrentUser() user: any) {
    return this.notificationsService.getUnreadCount(user.companyId, user.userId);
  }

  @Post()
  @ResponseMessage("Notification created")
  async create(
    @Body() body: CreateNotificationBody,
    @CurrentUser() user: any
  ) {
    return this.notificationsService.create(body, user.companyId);
  }

  @Post("mark-all-read")
  @ResponseMessage("All notifications marked as read")
  async markAllAsRead(@CurrentUser() user: any) {
    return this.notificationsService.markAllAsRead(user.companyId, user.userId);
  }

  @Patch(":id/read")
  @ResponseMessage("Notification marked as read")
  async markAsReadPatch(
    @Param("id") id: string,
    @CurrentUser() user: any
  ) {
    return this.notificationsService.markAsRead(id, user.companyId, user.userId);
  }

  @Put(":id/read")
  @ResponseMessage("Notification marked as read")
  async markAsReadPut(
    @Param("id") id: string,
    @CurrentUser() user: any
  ) {
    return this.notificationsService.markAsRead(id, user.companyId, user.userId);
  }

  @Delete(":id")
  @ResponseMessage("Notification deleted")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    return this.notificationsService.remove(id, user.companyId, user.userId);
  }

  // -- WP-10: Notification migration endpoints --
  // Gate A / F-02 & F-03: tenant context is derived exclusively from the
  // authenticated caller. A client-supplied companyId is only accepted when it
  // matches the caller's own company; it is never an authorization source.

  @Get("user-info")
  @ResponseMessage("User info retrieved")
  async getUserInfo(@Query() query: { userId: string; companyId?: string }, @CurrentUser() user: any) {
    return this.notificationsService.getUserInfo(query.userId, user.companyId, query.companyId);
  }

  @Get("admins")
  @ResponseMessage("Admin emails retrieved")
  async getAdmins(@Query() query: { companyId?: string }, @CurrentUser() user: any) {
    return this.notificationsService.getAdmins(user.companyId, user.userId, query.companyId);
  }
}