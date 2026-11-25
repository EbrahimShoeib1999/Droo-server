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
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { EntitlementGuard } from "../entitlements/entitlement.guard";
import { RequireModule } from "../entitlements/require-module.decorator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { ResponseMessage } from "../common/decorators/response-message.decorator";
import { TasksService } from "./tasks.service";
import { CreateTaskDto } from "./dto/create-task.dto";
import { UpdateTaskDto } from "./dto/update-task.dto";
import { TaskFilterDto } from "./dto/task-filter.dto";
import { ConvertContractTasksDto } from "./dto/convert-contract-tasks.dto";
import { CreateTimeLogDto } from "./dto/create-time-log.dto";

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller("tasks")
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  @ResponseMessage("Tasks listed")
  async findAll(@CurrentUser() user: any, @Query() filter: TaskFilterDto) {
    return this.tasksService.findAll(user.companyId, filter);
  }

  @Post("convert-contract")
  @ResponseMessage("Contract converted to tasks")
  async convertContract(
    @CurrentUser() user: any,
    @Body() dto: ConvertContractTasksDto
  ) {
    return this.tasksService.convertContractToTasks(
      user.companyId,
      user.id,
      dto
    );
  }

  @Get(":id")
  @ResponseMessage("Task retrieved")
  async findOne(@CurrentUser() user: any, @Param("id") id: string) {
    return this.tasksService.findOne(user.companyId, id);
  }

  @Post()
  @ResponseMessage("Task created successfully")
  async create(@CurrentUser() user: any, @Body() dto: CreateTaskDto) {
    return this.tasksService.create(user.companyId, user.id, dto);
  }

  @Put(":id")
  @ResponseMessage("Task updated successfully")
  async update(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateTaskDto
  ) {
    return this.tasksService.update(
      user.companyId,
      user.id,
      id,
      dto
    );
  }

  @Delete(":id")
  @ResponseMessage("Task deleted successfully")
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    await this.tasksService.remove(user.companyId, id);
    return null;
  }

  @Post(":id/time-logs")
  @ResponseMessage("Time logged successfully")
  async createTimeLog(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: CreateTimeLogDto
  ) {
    return this.tasksService.createTimeLog(
      user.companyId,
      user.id,
      id,
      dto
    );
  }
}
