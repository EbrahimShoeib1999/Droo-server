import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { SettingsService } from "./settings.service.js";
import { SettingsController } from "./settings.controller.js";

@Module({
  providers: [PrismaService, SettingsService],
  controllers: [SettingsController],
  exports: [SettingsService],
})
export class SettingsModule {}