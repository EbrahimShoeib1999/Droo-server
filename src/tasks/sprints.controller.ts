import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { EntitlementGuard } from "../entitlements/entitlement.guard";
import { RequireModule } from "../entitlements/require-module.decorator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { ResponseMessage } from "../common/decorators/response-message.decorator";
import { TasksService } from "./tasks.service";
import { CreateSprintDto, UpdateSprintDto } from "./dto/create-sprint.dto";

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller("sprints")
export class SprintsController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  @ResponseMessage("Sprints listed")
  async getSprints(@CurrentUser() user: any) {
    return this.tasksService.findSprints(user.companyId);
  }

  @Post()
  @ResponseMessage("Sprint created successfully")
  async createSprint(
    @CurrentUser() user: any,
    @Body() dto: CreateSprintDto
  ) {
    return this.tasksService.createSprint(user.companyId, dto);
  }

  @Put(":id")
  @ResponseMessage("Sprint updated successfully")
  async updateSprint(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateSprintDto
  ) {
    return this.tasksService.updateSprint(user.companyId, id, dto);
  }
}
