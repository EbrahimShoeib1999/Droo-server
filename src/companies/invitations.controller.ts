import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { IsEmail, IsEnum, IsOptional, IsString } from "class-validator";
import { RoleSlug } from "@prisma/client";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { CompanyInvitationsService } from "./invitations.service.js";

class CreateInvitationBody {
  @IsEmail()
  email!: string;

  @IsEnum(RoleSlug)
  role!: RoleSlug;

  @IsOptional()
  portalAccess?: unknown;

  @IsOptional()
  portalSubRoles?: unknown;

  @IsOptional()
  @IsString()
  employeeId?: string;
}

@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller("companies/:companyId/invitations")
export class CompanyInvitationsController {
  constructor(private readonly invitations: CompanyInvitationsService) {}

  @Get()
  @RequirePermission("company.manage")
  async list(@Param("companyId") companyId: string, @CurrentUser() user: any) {
    return this.invitations.listPending(companyId, user.companyId);
  }

  @Post()
  @RequirePermission("company.manage")
  async create(
    @Param("companyId") companyId: string,
    @CurrentUser() user: any,
    @Body() body: CreateInvitationBody,
  ) {
    return this.invitations.create(companyId, {
      id: user.userId || user.id,
      companyId: user.companyId,
      name: user.name,
    }, body);
  }

  @Delete(":token")
  @RequirePermission("company.manage")
  async revoke(
    @Param("companyId") companyId: string,
    @Param("token") token: string,
    @CurrentUser() user: any,
  ) {
    return this.invitations.revoke(companyId, user.companyId, token);
  }

  @Delete()
  @RequirePermission("company.manage")
  async deleteAll(@Param("companyId") companyId: string, @CurrentUser() user: any) {
    return this.invitations.deleteAll(companyId, user.companyId);
  }
}
