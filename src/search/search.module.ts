import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { SearchController } from "./search.controller.js";
import { SearchService } from "./search.service.js";

@Module({
  imports: [EntitlementsModule],
  controllers: [SearchController],
  providers: [SearchService, PrismaService],
  exports: [SearchService],
})
export class SearchModule {}