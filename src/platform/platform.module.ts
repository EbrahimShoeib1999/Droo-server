import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { PlatformController } from "./platform.controller";
import { PlatformAuditService } from "./platform-audit.service";

@Module({ controllers: [PlatformController], providers: [PrismaService, PlatformAuditService] })
export class PlatformModule {}
