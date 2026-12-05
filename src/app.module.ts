import { Module } from "@nestjs/common";
import { EnvModule } from "./config/env.module.js";
import { HealthModule } from "./health/health.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { CompaniesModule } from "./companies/companies.module.js";
import { BranchesModule } from "./branches/branches.module.js";
import { HrModule } from "./hr/hr.module.js";
import { CrmModule } from "./crm/crm.module.js";
import { FinanceModule } from "./finance/finance.module.js";
import { TasksModule } from "./tasks/tasks.module.js";
import { ProjectsModule } from "./projects/projects.module.js";
import { UsersModule } from "./users/users.module.js";
import { AuditModule } from "./audit/audit.module.js";
import { SettingsModule } from "./settings/settings.module.js";
import { EntitlementsModule } from "./entitlements/entitlements.module.js";
import { ReconciliationModule } from "./reconciliation/reconciliation.module.js";
import { PlatformModule } from "./platform/platform.module.js";

@Module({
  imports: [
    EnvModule,
    HealthModule,
    AuthModule,
    CompaniesModule,
    BranchesModule,
    HrModule,
    CrmModule,
    FinanceModule,
    TasksModule,
    ProjectsModule,
    UsersModule,
    AuditModule,
    SettingsModule,
    EntitlementsModule,
    ReconciliationModule,
    PlatformModule,
  ],
})
export class AppModule {}
