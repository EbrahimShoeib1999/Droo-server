import { Module } from "@nestjs/common";
import { BranchesController } from "./branches.controller.js";
import { BranchesService } from "./branches.service.js";
import { AuditModule } from "../audit/audit.module.js";

@Module({
  imports: [AuditModule],
  controllers: [BranchesController],
  providers: [BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
