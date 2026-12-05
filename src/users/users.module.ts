import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditModule } from "../audit/audit.module.js";
import { UsersController } from "./users.controller.js";
import { UsersService } from "./users.service.js";

@Module({
  imports: [AuditModule],
  controllers: [UsersController],
  providers: [UsersService, PrismaService],
  exports: [UsersService],
})
export class UsersModule {}