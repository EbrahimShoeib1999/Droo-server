import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery, ApiOkResponse } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { GlobalSearchQueryDto } from "./dto.js";
import { SearchService } from "./search.service.js";

@ApiTags("Search")
@ApiBearerAuth("bearer")
@Controller("search")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission("company.view")
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @ApiOperation({ summary: "Company-scoped global search (permission/entitlement-aware)" })
  @ApiQuery({ name: "q", required: true, type: String, description: "Search term (2-100 chars)" })
  @ApiQuery({ name: "types", required: false, type: [String], description: "Entity types filter" })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiOkResponse({ description: "Success (envelope { data, message })" })
  async search(
    @CurrentUser() user: any,
    @Query("q") q?: string,
    @Query("query") query?: string,
    @Query() dto?: GlobalSearchQueryDto,
  ) {
    const searchTerm = q ?? query ?? dto?.q ?? "";
    return this.searchService.search(user.companyId, searchTerm, dto?.types, dto?.page ?? 1, dto?.limit ?? 20, user.permissions);
  }
}
