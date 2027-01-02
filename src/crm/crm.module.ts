import { Module } from "@nestjs/common";
import { StorageModule } from "../storage/storage.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { CustomersController } from "./customers.controller.js";
import { CustomersService } from "./customers.service.js";
import { LeadsController } from "./leads.controller.js";
import { LeadsService } from "./leads.service.js";
import { DealsController } from "./deals.controller.js";
import { DealsService } from "./deals.service.js";
import { DealsConversionService } from "./deals-conversion.service.js";
import { ActivitiesController } from "./activities.controller.js";
import { ActivitiesService } from "./activities.service.js";
import { NotificationsController } from "./notifications.controller.js";
import { NotificationsService } from "./notifications.service.js";
import { ContractsController } from "./contracts.controller.js";
import { ContractsService } from "./contracts.service.js";
import { QuotationsController } from "./quotations.controller.js";
import { QuotationsService } from "./quotations.service.js";
import { CrmTasksController } from "./crm-tasks.controller.js";
import { CrmTasksService } from "./crm-tasks.service.js";
import { NotesController } from "./notes.controller.js";
import { NotesService } from "./notes.service.js";
import { AttachmentsController } from "./attachments.controller.js";
import { AttachmentsService } from "./attachments.service.js";
import {
  ClientReportsController,
  PublicClientReportsController,
} from "./client-reports.controller.js";
import { ClientReportsService } from "./client-reports.service.js";
import { ContactClassificationsController } from "./contact-classifications.controller.js";
import { ContactClassificationsService } from "./contact-classifications.service.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";

@Module({
  imports: [StorageModule, EntitlementsModule, AuditModule],
  controllers: [
    CustomersController,
    LeadsController,
    DealsController,
    ActivitiesController,
    NotificationsController,
    ContractsController,
    QuotationsController,
    CrmTasksController,
    NotesController,
    AttachmentsController,
    ClientReportsController,
    PublicClientReportsController,
    ContactClassificationsController,
  ],
  providers: [
    CustomersService,
    LeadsService,
    DealsService,
    DealsConversionService,
    ActivitiesService,
    NotificationsService,
    ContractsService,
    QuotationsService,
    CrmTasksService,
    NotesService,
    AttachmentsService,
    ClientReportsService,
    ContactClassificationsService,
    PermissionsGuard,
  ],
  exports: [
    CustomersService,
    LeadsService,
    DealsService,
    DealsConversionService,
    ActivitiesService,
    NotificationsService,
    ContractsService,
    QuotationsService,
    CrmTasksService,
    NotesService,
    AttachmentsService,
    ClientReportsService,
    ContactClassificationsService,
  ],
})
export class CrmModule {}
