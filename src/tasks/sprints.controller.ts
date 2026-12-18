import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { TasksService } from "./tasks.service.js";
import { CreateSprintDto, UpdateSprintDto } from "./dto/create-sprint.dto.js";

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller("sprints")
export class SprintsController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  @RequirePermission("tasks.view")
  @ResponseMessage("Sprints listed")
  async getSprints(@CurrentUser() user: any) {
    return this.tasksService.findSprints(user.companyId);
  }

  @Post()
  // A sprint is a planning commitment, not a read.
  @RequirePermission("tasks.create")
  @ResponseMessage("Sprint created successfully")
  async createSprint(
    @CurrentUser() user: any,
    @Body() dto: CreateSprintDto
  ) {
    return this.tasksService.createSprint(user.companyId, dto);
  }

  @Put(":id")
  @RequirePermission("tasks.edit")
  @ResponseMessage("Sprint updated successfully")
  async updateSprint(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateSprintDto
  ) {
    return this.tasksService.updateSprint(user.companyId, id, dto);
  }
}
