import {
  Body,
  Controller,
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
import {
  IsBoolean,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from "class-validator";
import { Type } from "class-transformer";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";
import { ListQueryDto } from "../common/dto/list-query.dto.js";
import { AgencyTimeService } from "./agency-time.service.js";

class TimeListQueryDto extends ListQueryDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  contentItemId?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  billable?: boolean;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

class TimeSummaryQueryDto {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

class CreateTimeEntryBody {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  taskId?: string;

  @IsOptional()
  @IsString()
  contentItemId?: string;

  @IsDateString()
  startedAt!: string;

  @IsOptional()
  @IsDateString()
  endedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  minutes?: number;

  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  hourlyRate?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class StartTimerBody {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  taskId?: string;

  @IsOptional()
  @IsString()
  contentItemId?: string;

  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  hourlyRate?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

class UpdateTimeEntryBody {
  @IsOptional()
  @IsDateString()
  startedAt?: string;

  @IsOptional()
  @IsDateString()
  endedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  minutes?: number;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  taskId?: string;

  @IsOptional()
  @IsString()
  contentItemId?: string;

  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  hourlyRate?: number;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

/**
 * Time is the cost side of every agency margin, so it is recorded here against
 * the project or the content item it was spent on, with a rate when the work is
 * billable.
 */
@ApiTags("Agency")
@ApiBearerAuth("bearer")
@Controller("agency")
@RequireModule("agency")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
export class AgencyTimeController {
  constructor(private readonly time: AgencyTimeService) {}

  @Get("time-entries")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "List logged time" })
  async list(@CurrentUser() user: any, @Query() query: TimeListQueryDto) {
    return this.time.list(user.companyId, query);
  }

  @Get("time-entries/summary")
  @RequirePermission("marketing.view")
  @ApiOperation({ summary: "Logged and billable time per person" })
  async summary(@CurrentUser() user: any, @Query() query: TimeSummaryQueryDto) {
    return this.time.summary(user.companyId, query);
  }

  @Post("time-entries")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Time logged")
  async create(@CurrentUser() user: any, @Body() dto: CreateTimeEntryBody) {
    return this.time.create(user.companyId, user.userId || user.id, dto);
  }

  @Post("time-entries/start")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Timer started")
  async startTimer(@CurrentUser() user: any, @Body() dto: StartTimerBody) {
    return this.time.startTimer(user.companyId, user.userId || user.id, dto);
  }

  @Post("time-entries/:id/stop")
  @RequirePermission("marketing.manage")
  @HttpCode(HttpStatus.OK)
  @ResponseMessage("Timer stopped")
  async stopTimer(@CurrentUser() user: any, @Param("id") id: string) {
    return this.time.stopTimer(user.companyId, user.userId || user.id, id);
  }

  @Patch("time-entries/:id")
  @RequirePermission("marketing.manage")
  @ResponseMessage("Time entry updated")
  async update(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Body() dto: UpdateTimeEntryBody,
  ) {
    return this.time.update(user.companyId, user.userId || user.id, id, dto);
  }
}
