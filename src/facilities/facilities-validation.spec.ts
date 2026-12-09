import { ValidationPipe } from "@nestjs/common";
import { CreateFacilityBody, UpdateFacilityBody } from "./facilities.controller.js";

/**
 * Facilities PATCH/POST body validation (whitelist + forbidNonWhitelisted must
 * reject unknown fields and enforce the status enum).
 */
describe("facilities DTO validation", () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });

  it("accepts a valid partial update", async () => {
    const out = await pipe.transform({ name: "HQ", status: "operational" }, { type: "body", metatype: UpdateFacilityBody });
    expect(out).toEqual({ name: "HQ", status: "operational" });
  });

  it("rejects unknown fields on update", async () => {
    await expect(
      pipe.transform({ name: "HQ", companyId: "evil" }, { type: "body", metatype: UpdateFacilityBody }),
    ).rejects.toBeDefined();
  });

  it("rejects an invalid status on update", async () => {
    await expect(
      pipe.transform({ status: "hacked" }, { type: "body", metatype: UpdateFacilityBody }),
    ).rejects.toBeDefined();
  });

  it("accepts optional create fields (status, notes)", async () => {
    const out = await pipe.transform(
      { name: "HQ", kind: "building", status: "closed", notes: "n" },
      { type: "body", metatype: CreateFacilityBody },
    );
    expect(out).toMatchObject({ name: "HQ", status: "closed", notes: "n" });
  });

  it("rejects unknown fields on create", async () => {
    await expect(
      pipe.transform({ name: "HQ", bogus: 1 }, { type: "body", metatype: CreateFacilityBody }),
    ).rejects.toBeDefined();
  });
});