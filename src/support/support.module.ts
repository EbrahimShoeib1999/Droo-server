import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { SupportController } from "./support.controller.js";

@Module({
  imports: [AuditModule],
  controllers: [SupportController],
  providers: [PrismaService],
})
export class SupportModule {}
