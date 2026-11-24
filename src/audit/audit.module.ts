import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "./audit.service";
import { AuditController } from "./audit.controller";

@Module({
  providers: [PrismaService, AuditService],
  controllers: [AuditController],
  exports: [AuditService],
})
export class AuditModule {}