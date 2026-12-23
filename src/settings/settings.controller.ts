import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { SettingsService } from "./settings.service.js";
import type {
  CompanySettings,
  CreateCompanySettingsDto,
  UserPreferences,
} from "./settings.service.js";

/**
 * D-Arrow Settings Controller
 *
 * API contract (frontend source of truth:
 * New-Droo/src/features/settings/api/settings-api.ts):
 *   GET    /settings/company  -> CompanySettings (flat)
 *   POST   /settings/company  -> body CompanySettings (flat) -> CompanySettings
 *   GET    /settings/user     -> UserPreferences
 *
 * The ResponseEnvelopeInterceptor wraps results in { data, message }, so the
 * handler returns the flat payload object directly (it becomes `response.data`).
 */
@Controller("settings")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  /** WP-10: Get company settings (flat contract shape). */
  @Get("company")
  @RequirePermission("company.view")
  @ResponseMessage("Company settings retrieved")
  async getCompanySettings(@CurrentUser() user: any): Promise<CompanySettings> {
    if (!user.companyId) {
      throw new BadRequestException("Company ID not found in user context");
    }
    return this.settingsService.getCompanySettings(user.companyId);
  }

  /** WP-10: Update company settings (admin/super_admin only). Accepts flat body. */
  @Post("company")
  @RequirePermission("company.manage")
  @ResponseMessage("Company settings updated")
  async updateCompanySettings(
    @CurrentUser() user: any,
    @Body() dto: CreateCompanySettingsDto,
  ): Promise<CompanySettings> {
    if (!user.companyId) {
      throw new BadRequestException("Company ID not found in user context");
    }
    return this.settingsService.updateCompanySettings(user.companyId, dto);
  }

  /** WP-10: Get user preferences. */
  @Get("user")
  @RequirePermission("company.view")
  @ResponseMessage("User preferences retrieved")
  async getUserPreferences(@CurrentUser() user: any): Promise<UserPreferences> {
    return this.settingsService.getUserPreferences(user.userId || user.id);
  }
}
