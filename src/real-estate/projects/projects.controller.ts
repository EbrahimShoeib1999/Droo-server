import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../../entitlements/entitlement.guard.js";
import { RequireModule } from "../../entitlements/require-module.decorator.js";
import { RequirePermission } from "../../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../../auth/decorators/current-user.decorator.js";
import { ProjectsService } from "./projects.service.js";
import {
  AddProjectDocumentBody,
  BuildingListQueryDto,
  CreateBuildingBody,
  CreateContractorBody,
  CreateFloorBody,
  CreateMilestoneBody,
  CreatePhaseBody,
  CreateProjectBody,
  ProjectListQueryDto,
  UpdateBuildingBody,
  UpdateContractorBody,
  UpdateFloorBody,
  UpdateMilestoneBody,
  UpdatePhaseBody,
  UpdateProjectBody,
} from "./projects.dto.js";

@ApiTags("Real Estate — Projects")
@ApiBearerAuth("bearer")
@Controller("real-estate")
@RequireModule("real_estate")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  private actor(user: any): string {
    return user.userId ?? user.id;
  }

  // ------------------------------------------------------------- projects

  @Get("projects")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List development projects with unit/building counters" })
  listProjects(@CurrentUser() user: any, @Query() query: ProjectListQueryDto) {
    return this.projects.listProjects(user.companyId, query);
  }

  @Post("projects")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a development project" })
  createProject(@CurrentUser() user: any, @Body() dto: CreateProjectBody) {
    return this.projects.createProject(user.companyId, this.actor(user), dto);
  }

  @Get("projects/:id")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "Project detail: phases, counters, progress, budget vs actual" })
  getProject(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.getProject(user.companyId, id);
  }

  @Patch("projects/:id")
  @RequirePermission("real_estate.create")
  updateProject(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateProjectBody) {
    return this.projects.updateProject(user.companyId, this.actor(user), id, dto);
  }

  @Delete("projects/:id")
  @RequirePermission("real_estate.delete")
  @ApiOperation({ summary: "Archive a project (409 while it still holds phases/buildings/units)" })
  archiveProject(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.archiveProject(user.companyId, this.actor(user), id);
  }

  // --------------------------------------------------------------- phases

  @Get("projects/:projectId/phases")
  @RequirePermission("real_estate.view")
  listPhases(@CurrentUser() user: any, @Param("projectId") projectId: string) {
    return this.projects.listPhases(user.companyId, projectId);
  }

  @Post("projects/:projectId/phases")
  @RequirePermission("real_estate.create")
  createPhase(
    @CurrentUser() user: any,
    @Param("projectId") projectId: string,
    @Body() dto: CreatePhaseBody,
  ) {
    return this.projects.createPhase(user.companyId, this.actor(user), projectId, dto);
  }

  @Patch("phases/:id")
  @RequirePermission("real_estate.create")
  updatePhase(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdatePhaseBody) {
    return this.projects.updatePhase(user.companyId, this.actor(user), id, dto);
  }

  @Delete("phases/:id")
  @RequirePermission("real_estate.delete")
  archivePhase(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.archivePhase(user.companyId, this.actor(user), id);
  }

  // ------------------------------------------------------------ buildings

  @Get("buildings")
  @RequirePermission("real_estate.view")
  @ApiOperation({ summary: "List buildings by property, project, or phase" })
  listBuildings(@CurrentUser() user: any, @Query() query: BuildingListQueryDto) {
    return this.projects.listBuildings(user.companyId, query);
  }

  @Post("buildings")
  @RequirePermission("real_estate.create")
  @ApiOperation({ summary: "Create a building under a property or a project" })
  createBuilding(@CurrentUser() user: any, @Body() dto: CreateBuildingBody) {
    return this.projects.createBuilding(user.companyId, this.actor(user), dto);
  }

  @Patch("buildings/:id")
  @RequirePermission("real_estate.create")
  updateBuilding(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateBuildingBody) {
    return this.projects.updateBuilding(user.companyId, this.actor(user), id, dto);
  }

  @Delete("buildings/:id")
  @RequirePermission("real_estate.delete")
  archiveBuilding(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.archiveBuilding(user.companyId, this.actor(user), id);
  }

  // --------------------------------------------------------------- floors

  @Get("buildings/:buildingId/floors")
  @RequirePermission("real_estate.view")
  listFloors(@CurrentUser() user: any, @Param("buildingId") buildingId: string) {
    return this.projects.listFloors(user.companyId, buildingId);
  }

  @Post("buildings/:buildingId/floors")
  @RequirePermission("real_estate.create")
  createFloor(
    @CurrentUser() user: any,
    @Param("buildingId") buildingId: string,
    @Body() dto: CreateFloorBody,
  ) {
    return this.projects.createFloor(user.companyId, this.actor(user), buildingId, dto);
  }

  @Patch("floors/:id")
  @RequirePermission("real_estate.create")
  updateFloor(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateFloorBody) {
    return this.projects.updateFloor(user.companyId, this.actor(user), id, dto);
  }

  @Delete("floors/:id")
  @RequirePermission("real_estate.delete")
  archiveFloor(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.archiveFloor(user.companyId, this.actor(user), id);
  }

  // ----------------------------------------------------------- milestones

  @Get("projects/:projectId/milestones")
  @RequirePermission("real_estate.view")
  listMilestones(@CurrentUser() user: any, @Param("projectId") projectId: string) {
    return this.projects.listMilestones(user.companyId, projectId);
  }

  @Post("projects/:projectId/milestones")
  @RequirePermission("real_estate.create")
  createMilestone(
    @CurrentUser() user: any,
    @Param("projectId") projectId: string,
    @Body() dto: CreateMilestoneBody,
  ) {
    return this.projects.createMilestone(user.companyId, this.actor(user), projectId, dto);
  }

  @Patch("milestones/:id")
  @RequirePermission("real_estate.create")
  updateMilestone(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateMilestoneBody) {
    return this.projects.updateMilestone(user.companyId, this.actor(user), id, dto);
  }

  @Post("milestones/:id/complete")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("real_estate.create")
  completeMilestone(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.completeMilestone(user.companyId, this.actor(user), id);
  }

  @Delete("milestones/:id")
  @RequirePermission("real_estate.delete")
  archiveMilestone(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.archiveMilestone(user.companyId, this.actor(user), id);
  }

  // ---------------------------------------------------------- contractors

  @Get("projects/:projectId/contractors")
  @RequirePermission("real_estate.view")
  listContractors(@CurrentUser() user: any, @Param("projectId") projectId: string) {
    return this.projects.listContractors(user.companyId, projectId);
  }

  @Post("projects/:projectId/contractors")
  @RequirePermission("real_estate.create")
  createContractor(
    @CurrentUser() user: any,
    @Param("projectId") projectId: string,
    @Body() dto: CreateContractorBody,
  ) {
    return this.projects.createContractor(user.companyId, this.actor(user), projectId, dto);
  }

  @Patch("contractors/:id")
  @RequirePermission("real_estate.create")
  updateContractor(@CurrentUser() user: any, @Param("id") id: string, @Body() dto: UpdateContractorBody) {
    return this.projects.updateContractor(user.companyId, this.actor(user), id, dto);
  }

  @Delete("contractors/:id")
  @RequirePermission("real_estate.delete")
  archiveContractor(@CurrentUser() user: any, @Param("id") id: string) {
    return this.projects.archiveContractor(user.companyId, this.actor(user), id);
  }

  // ------------------------------------------------------------ documents

  @Get("projects/:projectId/documents")
  @RequirePermission("real_estate.view")
  listDocuments(@CurrentUser() user: any, @Param("projectId") projectId: string) {
    return this.projects.listDocuments(user.companyId, projectId);
  }

  @Post("projects/:projectId/documents")
  @RequirePermission("real_estate.create")
  addDocument(
    @CurrentUser() user: any,
    @Param("projectId") projectId: string,
    @Body() dto: AddProjectDocumentBody,
  ) {
    return this.projects.addDocument(user.companyId, this.actor(user), projectId, dto);
  }

  @Delete("projects/:projectId/documents/:documentId")
  @RequirePermission("real_estate.delete")
  removeDocument(
    @CurrentUser() user: any,
    @Param("projectId") projectId: string,
    @Param("documentId") documentId: string,
  ) {
    return this.projects.removeDocument(user.companyId, this.actor(user), projectId, documentId);
  }
}
