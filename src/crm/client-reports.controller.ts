import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsString, IsOptional, IsNumber, IsArray } from "class-validator";
import { ClientReportsService } from "./client-reports.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { RateLimit } from "../common/guards/rate-limit.guard.js";

export class CreateClientReportBody {
  @IsString()
  contactId!: string;

  @IsString()
  contactName!: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsString()
  dealTitle?: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  internalNotes?: string;

  @IsOptional()
  @IsString()
  reportType?: string;

  @IsString()
  content!: string;

  @IsOptional()
  @IsArray()
  keyOutcomes?: string[];

  @IsOptional()
  @IsArray()
  actionItems?: any[];

  @IsOptional()
  @IsString()
  clientMood?: string;

  @IsOptional()
  @IsNumber()
  satisfactionRating?: number;

  @IsOptional()
  @IsString()
  status?: string;
}

export class UpdateClientReportBody {
  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  contactName?: string;

  @IsOptional()
  @IsString()
  dealId?: string;

  @IsOptional()
  @IsString()
  dealTitle?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  internalNotes?: string;

  @IsOptional()
  @IsString()
  reportType?: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsArray()
  keyOutcomes?: string[];

  @IsOptional()
  @IsArray()
  actionItems?: any[];

  @IsOptional()
  @IsString()
  clientMood?: string;

  @IsOptional()
  @IsNumber()
  satisfactionRating?: number;

  @IsOptional()
  @IsString()
  status?: string;
}

@Controller("crm/client-reports")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class ClientReportsController {
  constructor(private readonly reportsService: ClientReportsService) {}

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Client reports fetched successfully")
  async findAll(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Query("contactId") contactId?: string,
    @Query("dealId") dealId?: string,
    @Query("authorId") authorId?: string,
    @Query("reportType") reportType?: string,
    @Query("clientMood") clientMood?: string
  ) {
    const userId = user.id || user.sub || "system";
    return this.reportsService.findAll(user.companyId, userId, {
      contactId,
      dealId,
      authorId,
      reportType,
      clientMood,
    });
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Client report fetched successfully")
  async findById(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string
  ) {
    const userId = user.id || user.sub || "system";
    return this.reportsService.findById(user.companyId, userId, id);
  }

  @Post()
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Client report created successfully")
  async create(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string; email?: string; name?: string },
    @Body() body: CreateClientReportBody
  ) {
    const author = {
      id: user.id || user.sub || "system",
      name: user.name || "User",
      email: user.email,
    };
    return this.reportsService.create(user.companyId, author, body);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Client report updated successfully")
  async update(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string,
    @Body() body: UpdateClientReportBody
  ) {
    const userId = user.id || user.sub || "system";
    return this.reportsService.update(user.companyId, userId, id, body);
  }

  @Patch(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Client report updated successfully")
  async patch(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string,
    @Body() body: UpdateClientReportBody
  ) {
    const userId = user.id || user.sub || "system";
    return this.reportsService.update(user.companyId, userId, id, body);
  }

  @Post(":id/approve")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Client report approved successfully")
  async approve(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string; name?: string },
    @Param("id") id: string
  ) {
    const reviewer = {
      id: user.id || user.sub || "system",
      name: user.name || "Reviewer",
    };
    const userId = user.id || user.sub || "system";
    return this.reportsService.approve(user.companyId, userId, id, reviewer);
  }

  @Post(":id/share")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Public link created successfully")
  async generateShareLink(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string,
    @Body("expiresInDays") expiresInDays?: number
  ) {
    const userId = user.id || user.sub || "system";
    return this.reportsService.generatePublicToken(user.companyId, userId, id, expiresInDays);
  }

  @Post(":id/revoke")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Public link revoked successfully")
  async revokeShareLink(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string
  ) {
    const userId = user.id || user.sub || "system";
    return this.reportsService.revokePublicToken(user.companyId, userId, id);
  }

  @Delete(":id")
  @RequirePermission("crm.delete")
  @ResponseMessage("Client report deleted successfully")
  async remove(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string
  ) {
    const userId = user.id || user.sub || "system";
    await this.reportsService.remove(user.companyId, userId, id);
    return { success: true };
  }
}

/**
 * Public controller for anonymous public client report viewing (WP-12).
 * Rate limited to 30 requests per minute.
 *
 * Gate A / F-08: public access REQUIRES a valid, non-revoked, non-expired
 * public token. The former tokenless `view/:companyId/:reportId` route was
 * removed (owner policy decision, Execution 3) — knowing a companyId and
 * reportId must never grant access to report content.
 */
@Controller("crm/public/client-reports")
export class PublicClientReportsController {
  constructor(private readonly reportsService: ClientReportsService) {}

  @Get(":token")
  @RateLimit({ max: 30, windowSeconds: 60 })
  @ResponseMessage("Public client report loaded")
  async getByToken(@Param("token") token: string) {
    return this.reportsService.findByPublicToken(token);
  }
}