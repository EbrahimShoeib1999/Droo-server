import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { WhatsAppAdminService, requireCompany } from "./whatsapp-admin.service.js";

interface RequestUser {
  userId: string;
  companyId?: string;
}

class RegisterAccountBody {
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  phoneNumberId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  displayPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  wabaId?: string;
}

class AccountStatusBody {
  @IsString()
  status!: string;
}

class SendTemplateBody {
  @IsString()
  to!: string;

  @IsString()
  templateKey!: string;

  @IsOptional()
  vars?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  accountId?: string;
}

@ApiTags("WhatsApp")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, EntitlementGuard)
@RequireModule("whatsapp")
@Controller("whatsapp")
export class WhatsAppSettingsController {
  constructor(private readonly admin: WhatsAppAdminService) {}

  @Get("status")
  @RequirePermission("whatsapp.view")
  @ApiOperation({ summary: "WhatsApp channel health (provider, missing credentials, queue)" })
  async status(@CurrentUser() user: RequestUser) {
    const companyId = requireCompany(user.companyId);
    return { ...this.admin.channelStatus(), jobs: await this.admin.jobCounts(companyId) };
  }

  @Get("accounts")
  @RequirePermission("whatsapp.view")
  @ApiOperation({ summary: "Business numbers registered for this company" })
  async accounts(@CurrentUser() user: RequestUser) {
    return this.admin.listAccounts(requireCompany(user.companyId));
  }

  @Post("accounts")
  @RequirePermission("whatsapp.manage")
  @ApiOperation({ summary: "Register a WhatsApp business number for this company" })
  async register(@CurrentUser() user: RequestUser, @Body() body: RegisterAccountBody) {
    return this.admin.registerAccount(requireCompany(user.companyId), user.userId, body);
  }

  @Patch("accounts/:id/status")
  @RequirePermission("whatsapp.manage")
  @ApiOperation({ summary: "Enable or disable a registered number" })
  async setStatus(
    @CurrentUser() user: RequestUser,
    @Param("id") id: string,
    @Body() body: AccountStatusBody,
  ) {
    return this.admin.setAccountStatus(requireCompany(user.companyId), user.userId, id, body.status);
  }

  @Get("templates")
  @RequirePermission("whatsapp.view")
  @ApiOperation({ summary: "Registered message templates and their approval state" })
  async templates(@CurrentUser() user: RequestUser) {
    return this.admin.listTemplates(requireCompany(user.companyId));
  }

  @Post("templates/sync")
  @RequirePermission("whatsapp.templates")
  @ApiOperation({ summary: "Re-sync template approval state from the provider" })
  async syncTemplates(@CurrentUser() user: RequestUser) {
    return this.admin.syncTemplates(requireCompany(user.companyId), user.userId);
  }

  @Post("messages")
  @RequirePermission("whatsapp.send")
  @ApiOperation({ summary: "Send a business template message (queued, retried, template-fallback aware)" })
  async send(@CurrentUser() user: RequestUser, @Body() body: SendTemplateBody) {
    const companyId = requireCompany(user.companyId);
    return this.admin.sendTemplate(companyId, user.userId, body);
  }
}
