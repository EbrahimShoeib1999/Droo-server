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
import { ApiTags, ApiBearerAuth, ApiOperation, ApiBody, ApiParam, ApiQuery, ApiResponse } from "@nestjs/swagger";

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

@ApiTags("CRM")
@ApiBearerAuth("bearer")
@Controller("crm/client-reports")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class ClientReportsController {
  constructor(private readonly reportsService: ClientReportsService) {}

  @Get()
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find All (العامة)" })
@ApiOperation({ summary: "عرض find All (العامة)" })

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
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض find By Id (id)", description: ":id" })
@ApiOperation({ summary: "عرض find By Id (id)", description: ":id" })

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
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء create (العامة)" })
@ApiOperation({ summary: "إنشاء create (العامة)" })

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
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })
@ApiOperation({ summary: "تعديل update (id)", description: ":id" })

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
@ApiResponse({ status: 200, description: "Resource updated successfully" })
@ApiResponse({ status: 400, description: "Validation error" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "تعديل جزئي patch (id)", description: ":id" })
@ApiOperation({ summary: "تعديل جزئي patch (id)", description: ":id" })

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
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء approve (id/approve)", description: ":id/approve" })
@ApiOperation({ summary: "إنشاء approve (id/approve)", description: ":id/approve" })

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
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء generate Share Link (id/share)", description: ":id/share" })
@ApiOperation({ summary: "إنشاء generate Share Link (id/share)", description: ":id/share" })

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
@ApiResponse({ status: 201, description: "Resource created successfully" })
@ApiResponse({ status: 400, description: "Validation error - invalid fields" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiResponse({ status: 409, description: "Conflict - duplicate resource" })
@ApiOperation({ summary: "إنشاء revoke Share Link (id/revoke)", description: ":id/revoke" })
@ApiOperation({ summary: "إنشاء revoke Share Link (id/revoke)", description: ":id/revoke" })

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
@ApiResponse({ status: 200, description: "Resource deleted successfully" })
@ApiResponse({ status: 204, description: "Resource deleted successfully (no content)" })
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiResponse({ status: 403, description: "Forbidden" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })
@ApiOperation({ summary: "حذف remove (id)", description: ":id" })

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
@ApiResponse({ status: 200, description: "Successful response" })
@ApiResponse({ status: 401, description: "Unauthorized - missing or invalid bearer token" })
@ApiResponse({ status: 403, description: "Forbidden - insufficient permissions" })
@ApiResponse({ status: 404, description: "Resource not found" })
@ApiOperation({ summary: "عرض get By Token (token)", description: ":token" })
@ApiOperation({ summary: "عرض get By Token (token)", description: ":token" })

  @RateLimit({ max: 30, windowSeconds: 60 })
  @ResponseMessage("Public client report loaded")
  async getByToken(@Param("token") token: string) {
    return this.reportsService.findByPublicToken(token);
  }
}