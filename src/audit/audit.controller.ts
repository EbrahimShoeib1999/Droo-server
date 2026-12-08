import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { AuditService } from "./audit.service.js";

interface CreateAuditDto {
  action: string;
  resourceType: string;
  resourceId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
}

interface AuditLogResponse {
  id: string;
  companyId?: string;
  actorUserId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  createdAt: string;
}

@Controller("audit")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  /** WP-10: Create a new audit log entry */
  @Post()
  @RequirePermission("company.manage")
  @ResponseMessage("Audit log created")
  async create(
    @Body() dto: CreateAuditDto,
    @CurrentUser() user: any
  ) {
    // Derive companyId exclusively from authenticated context — NEVER trust client-supplied companyId
    const companyId = user.companyId;
    if (!companyId) {
      throw new BadRequestException("companyId not found in user context");
    }

    // Derive actorUserId exclusively from authenticated context — NEVER trust actorUserId supplied by frontend
    const actorUserId = user.id;
    if (!actorUserId) {
      throw new BadRequestException("actorUserId not found in user context");
    }

    // Enforce: actor must belong to the company they are creating audit for.
    // Gate B1: uses a public service method instead of accessing private internals.
    await this.auditService.assertActiveMembership(companyId, actorUserId);

    const result = await this.auditService.record(
      companyId,
      actorUserId,
      dto
    );

    return result;
  }

  /** WP-10: Get recent audit logs for the user's company */
  @Get("recent")
  @RequirePermission("company.view")
  @ResponseMessage("Recent audit logs retrieved")
  async getRecent(
    @CurrentUser() user: any,
    @Query() options: {
      limit?: number;
      offset?: number;
      actorUserId?: string;
      action?: string;
      resourceType?: string;
      startDate?: string;
      endDate?: string;
    }
  ) {
    const companyId = user.companyId;
    if (!companyId) {
      throw new BadRequestException("companyId not found in user context");
    }

    const startDate = options.startDate ? new Date(options.startDate) : undefined;
    const endDate = options.endDate ? new Date(options.endDate) : undefined;

    return this.auditService.getCompanyLogs(companyId, {
      limit: options.limit ?? 50,
      offset: options.offset ?? 0,
      actorUserId: options.actorUserId,
      action: options.action,
      resourceType: options.resourceType,
      startDate,
      endDate,
    });
  }

  /** WP-10: Get audit logs for a specific company (admin only) */
  @Get("company/:companyId")
  @RequirePermission("company.view")
  @ResponseMessage("Company audit logs retrieved")
  async getCompanyLogs(
    @Param("companyId") companyId: string,
    @CurrentUser() user: any,
    @Query() options: {
      limit?: number;
      offset?: number;
      actorUserId?: string;
      action?: string;
      resourceType?: string;
      startDate?: string;
      endDate?: string;
    }
  ) {
    // Enforce: users can only access their own company's audit logs
    if (companyId !== user.companyId) {
      throw new BadRequestException("Cannot access another company's audit logs");
    }

    const startDate = options.startDate ? new Date(options.startDate) : undefined;
    const endDate = options.endDate ? new Date(options.endDate) : undefined;

    return this.auditService.getCompanyLogs(companyId, {
      limit: options.limit ?? 50,
      offset: options.offset ?? 0,
      actorUserId: options.actorUserId,
      action: options.action,
      resourceType: options.resourceType,
      startDate,
      endDate,
    });
  }
}
