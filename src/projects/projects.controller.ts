import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ProjectsService } from "./projects.service.js";
import { CreateProjectDto } from "./dto/create-project.dto.js";
import { UpdateProjectDto } from "./dto/update-project.dto.js";
import { ProjectFilterDto } from "./dto/project-filter.dto.js";
import { CreateMilestoneDto } from "./dto/create-milestone.dto.js";
import { UpdateMilestoneDto } from "./dto/update-milestone.dto.js";
import { AddProjectMemberDto } from "./dto/add-project-member.dto.js";
import { Access } from "../authorization/access.decorator.js";
import type { AccessContext } from "../authorization/authorization.service.js";

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("projects")
@Controller("projects")
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  @RequirePermission("projects.view")
  @ResponseMessage("Projects listed")
  async findAll(@CurrentUser() user: any, @Query() filter: ProjectFilterDto, @Access() access?: AccessContext) {
    return this.projectsService.findAll(user.companyId, filter, access);
  }

  @Post()
  @RequirePermission("projects.manage")
  @ResponseMessage("Project created successfully")
  async create(@CurrentUser() user: any, @Body() dto: CreateProjectDto) {
    return this.projectsService.create(user.companyId, user.id, dto);
  }

  @Get(":id")
  @RequirePermission("projects.view")
  @ResponseMessage("Project retrieved")
  async findOne(@CurrentUser() user: any, @Param("id") id: string, @Access() access?: AccessContext) {
    return this.projectsService.findOne(user.companyId, id, access);
  }

  @Put(":id")
  @RequirePermission("projects.manage")
  @ResponseMessage("Project updated successfully")
  async update(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return this.projectsService.update(user.companyId, user.id, id, dto);
  }

  @Delete(":id")
  @RequirePermission("projects.delete")
  @ResponseMessage("Project deleted successfully")
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    await this.projectsService.remove(user.companyId, user.id, id);
    return null;
  }

  @Get(":id/members")
  @RequirePermission("projects.view")
  @ResponseMessage("Project members listed")
  async listMembers(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projectsService.listMembers(user.companyId, id);
  }

  @Post(":id/members")
  @RequirePermission("projects.manage")
  @ResponseMessage("Project member added")
  async addMember(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: AddProjectMemberDto,
  ) {
    return this.projectsService.addMember(user.companyId, user.id, id, dto);
  }

  @Delete(":id/members/:userId")
  @RequirePermission("projects.manage")
  @ResponseMessage("Project member removed")
  async removeMember(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("userId") memberUserId: string,
  ) {
    await this.projectsService.removeMember(user.companyId, user.id, id, memberUserId);
    return null;
  }

  @Get(":id/milestones")
  @RequirePermission("projects.view")
  @ResponseMessage("Project milestones listed")
  async listMilestones(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projectsService.listMilestones(user.companyId, id);
  }

  @Post(":id/milestones")
  @RequirePermission("projects.manage")
  @ResponseMessage("Milestone added")
  async addMilestone(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateMilestoneDto,
  ) {
    return this.projectsService.addMilestone(user.companyId, user.id, id, dto);
  }

  @Put(":id/milestones/:milestoneId")
  @RequirePermission("projects.manage")
  @ResponseMessage("Milestone updated")
  async updateMilestone(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("milestoneId") milestoneId: string,
    @Body() dto: UpdateMilestoneDto,
  ) {
    return this.projectsService.updateMilestone(
      user.companyId,
      user.id,
      id,
      milestoneId,
      dto,
    );
  }

  @Delete(":id/milestones/:milestoneId")
  @RequirePermission("projects.delete")
  @ResponseMessage("Milestone removed")
  async removeMilestone(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Param("milestoneId") milestoneId: string,
  ) {
    await this.projectsService.removeMilestone(user.companyId, user.id, id, milestoneId);
    return null;
  }

  @Get(":id/tasks")
  @RequirePermission("projects.view")
  @ResponseMessage("Project tasks listed")
  async listTasks(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projectsService.listTasks(user.companyId, id);
  }

  @Get(":id/sprints")
  @RequirePermission("projects.view")
  @ResponseMessage("Project sprints listed")
  async listSprints(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projectsService.listSprints(user.companyId, id);
  }

  @Get(":id/stats")
  @RequirePermission("projects.view")
  @ResponseMessage("Project stats retrieved")
  async stats(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projectsService.stats(user.companyId, id);
  }
}