import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { AgencyModule } from "./agency.module.js";
import { PrismaModule } from "../common/prisma.module.js";
import { AgencyService } from "./agency.service.js";
import { AgencyContentService } from "./agency-content.service.js";
import { AgencyPipelineService } from "./agency-pipeline.service.js";
import { AgencyReportsService } from "./agency-reports.service.js";
import { AgencyRetainersService } from "./agency-retainers.service.js";
import { AgencyTimeService } from "./agency-time.service.js";

describe("AgencyModule wiring", () => {
  it("resolves every agency provider, including the finance invoice service it bills through", async () => {
    // PrismaModule is @Global in the app, so AgencyModule never lists it; an
    // isolated testing module does not inherit globals and needs it explicitly.
    const moduleRef = await Test.createTestingModule({ imports: [PrismaModule, AgencyModule] }).compile();
    expect(moduleRef.get(AgencyService)).toBeInstanceOf(AgencyService);
    expect(moduleRef.get(AgencyContentService)).toBeInstanceOf(AgencyContentService);
    expect(moduleRef.get(AgencyTimeService)).toBeInstanceOf(AgencyTimeService);
    expect(moduleRef.get(AgencyRetainersService)).toBeInstanceOf(AgencyRetainersService);
    expect(moduleRef.get(AgencyPipelineService)).toBeInstanceOf(AgencyPipelineService);
    expect(moduleRef.get(AgencyReportsService)).toBeInstanceOf(AgencyReportsService);
    await moduleRef.close();
  });
});
