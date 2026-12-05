import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
  ForbiddenException,
} from "@nestjs/common";
import { IsString, IsOptional } from "class-validator";
import { CompaniesService } from "./companies.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { AllowNoMembership } from "../auth/decorators/allow-no-membership.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";

export class CreateCompanyBody {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  primaryActivity?: string;

  @IsOptional()
  @IsString()
  defaultCurrency?: string;

  @IsOptional()
  settings?: Record<string, unknown>;
}

export class UpdateCompanyBody {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  primaryActivity?: string;

  @IsOptional()
  @IsString()
  defaultCurrency?: string;

  @IsOptional()
  settings?: Record<string, unknown>;
}

@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller("companies")
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Post()
  @AllowNoMembership()
  async create(@Body() body: CreateCompanyBody, @CurrentUser() user: any) {
    return this.companiesService.create(body, user.userId || user.id);
  }

  @Get()
  @RequirePermission("company.view")
  async findAll(@CurrentUser() user: any) {
    return this.companiesService.findAll(user.companyId);
  }

  @Get(":id")
  @RequirePermission("company.view")
  async findOne(@Param("id") id: string, @CurrentUser() user: any) {
    return this.companiesService.findOne(id, user.companyId);
  }

  @Put(":id")
  @RequirePermission("company.manage")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateCompanyBody,
    @CurrentUser() user: any,
  ) {
    return this.companiesService.update(id, body, user.companyId);
  }

  @Delete(":id")
  @RequirePermission("company.manage")
  async remove(@Param("id") id: string, @CurrentUser() user: any) {
    await this.companiesService.remove(id, user.companyId);
    return { removed: true };
  }

  @Get(":id/memberships")
  @RequirePermission("company.manage")
  async getMemberships(@Param("id") companyId: string, @CurrentUser() user: any) {
    // Only allow viewing memberships of the user's own company
    if (companyId !== user.companyId) {
      throw new ForbiddenException("Cannot view memberships of another company");
    }
    return this.companiesService.getMemberships(companyId);
  }
}
