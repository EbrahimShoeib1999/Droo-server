import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
  Query,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { SettingsService } from "./settings.service.js";
import type { CompanySettingsResponse, CreateCompanySettingsDto } from "./settings.service.js";

@Controller("settings")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  /** WP-10: Get company settings */
  @Get("company")
  @RequirePermission("company.view")
  @ResponseMessage("Company settings retrieved")
  async getCompanySettings(@CurrentUser() user: any) {
    if (!user.companyId) {
      throw new BadRequestException("Company ID not found in user context");
    }
    return this.settingsService.getCompanySettings(user.companyId);
  }

  /** WP-10: Update company settings (admin/super_admin only) */
  @Post("company")
  @RequirePermission("company.manage")
  @ResponseMessage("Company settings updated")
  async updateCompanySettings(
    @CurrentUser() user: any,
    @Body() dto: CreateCompanySettingsDto
  ) {
    if (!user.companyId) {
      throw new BadRequestException("Company ID not found in user context");
    }
    return this.settingsService.updateCompanySettings(user.companyId, dto);
  }

  /** WP-10: Get user preferences */
  @Get("user")
  @RequirePermission("company.view")
  @ResponseMessage("User preferences retrieved")
  async getUserPreferences(@CurrentUser() user: any) {
    if (!user.companyId) {
      throw new BadRequestException("Company ID not found in user context");
    }
    // For WP-10, user preferences are stored as part of company settings
    // with user-specific overrides. Return company settings as the base.
    return this.settingsService.getCompanySettings(user.companyId);
  }
}