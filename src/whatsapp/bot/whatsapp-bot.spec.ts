import type { EntitlementService } from "../../entitlements/entitlement.service.js";
import type { WhatsAppAccountRecord, WhatsAppContactRecord } from "../whatsapp.types.js";
import type { TenantDataPort } from "./tenant-data.port.js";
import { WhatsAppBotService } from "./whatsapp-bot.service.js";

class StubTenantData implements TenantDataPort {
  lease: Awaited<ReturnType<TenantDataPort["getLeaseStatus"]>> = null;
  balance: Awaited<ReturnType<TenantDataPort["getOutstandingBalance"]>> = null;
  unit: Awaited<ReturnType<TenantDataPort["findUnit"]>> = null;
  viewing: Awaited<ReturnType<TenantDataPort["getUpcomingViewing"]>> = null;

  async getLeaseStatus() {
    return this.lease;
  }
  async getOutstandingBalance() {
    return this.balance;
  }
  async findUnit() {
    return this.unit;
  }
  async getUpcomingViewing() {
    return this.viewing;
  }
}

const account: WhatsAppAccountRecord = {
  id: "acct-1",
  companyId: "co-1",
  provider: "fake",
  phoneNumberId: "5550001",
  displayPhone: "",
  status: "active",
};

const contact: WhatsAppContactRecord = {
  id: "contact-1",
  companyId: "co-1",
  accountId: "acct-1",
  waId: "966500000001",
  profileName: "أحمد",
  blockedAt: null,
  lastInboundAt: new Date(),
};

function botWith(tenantData: StubTenantData, allowed: string[] = []) {
  const entitlements = {
    hasModuleAccess: async (_companyId: string, key: string) => allowed.includes(key),
  } as unknown as EntitlementService;
  return new WhatsAppBotService(tenantData, entitlements);
}

describe("WhatsAppBotService", () => {
  it("greets by name and explains what it can do", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "السلام عليكم" });
    expect(reply.intent).toBe("greeting");
    expect(reply.reply).toContain("أحمد");
    expect(reply.handoff).toBe(false);
  });

  it("answers a module question from the tenant's entitlements", async () => {
    const bot = botWith(new StubTenantData(), ["crm"]);
    const reply = await bot.handle({ account, contact, text: "عايز أعرف عن موديول إدارة العملاء" });
    expect(reply.intent).toBe("module_inquiry");
    expect(reply.reply).toContain("مفعّل");
    expect(reply.handoff).toBe(false);
  });

  it("hands off when the asked-about module is not enabled", async () => {
    const bot = botWith(new StubTenantData(), []);
    const reply = await bot.handle({ account, contact, text: "موديول العقارات إيه نظامه؟" });
    expect(reply.intent).toBe("module_inquiry");
    expect(reply.reply).toContain("غير مفعّل");
    expect(reply.handoff).toBe(true);
  });

  it("lists the enabled modules when no module is named", async () => {
    const bot = botWith(new StubTenantData(), ["crm", "tasks"]);
    const reply = await bot.handle({ account, contact, text: "إيه الموديولات المتاحة عندي؟" });
    expect(reply.reply).toContain("إدارة العملاء");
    expect(reply.handoff).toBe(false);
  });

  it("answers a lease question from the tenant's own contract", async () => {
    const tenantData = new StubTenantData();
    tenantData.lease = {
      code: "LSE-1001",
      unitCode: "A-102",
      status: "active",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      annualRent: "48,000.00 SAR",
      currency: "SAR",
    };
    const bot = botWith(tenantData);
    const reply = await bot.handle({ account, contact, text: "عايز أعرف حالة عقدي" });
    expect(reply.intent).toBe("lease_status");
    expect(reply.reply).toContain("LSE-1001");
    expect(reply.reply).toContain("A-102");
    expect(reply.reply).toContain("نشط");
    expect(reply.reply).toContain("2026-12-31");
    expect(reply.handoff).toBe(false);
  });

  it("hands off instead of guessing when no contract matches the number", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "حالة عقدي؟" });
    expect(reply.intent).toBe("lease_status");
    expect(reply.handoff).toBe(true);
    expect(reply.reply).toContain("موظف");
  });

  it("reports an outstanding balance with its installment count", async () => {
    const tenantData = new StubTenantData();
    tenantData.balance = {
      outstandingAmount: "8,000.00 SAR",
      currency: "SAR",
      installmentsDue: 2,
      nextDueDate: "2027-01-01",
    };
    const bot = botWith(tenantData);
    const reply = await bot.handle({ account, contact, text: "عليا متأخرات؟" });
    expect(reply.intent).toBe("balance");
    expect(reply.reply).toContain("8,000.00 SAR");
    expect(reply.reply).toContain("2");
    expect(reply.reply).toContain("2027-01-01");
  });

  it("says there is nothing due when the balance is zero", async () => {
    const tenantData = new StubTenantData();
    tenantData.balance = { outstandingAmount: "0.00 SAR", currency: "SAR", installmentsDue: 0, nextDueDate: null };
    const bot = botWith(tenantData);
    const reply = await bot.handle({ account, contact, text: "مستحقاتي؟" });
    expect(reply.reply).toContain("مفيش مستحقات");
  });

  it("describes a unit it can see, and never invents one it cannot", async () => {
    const tenantData = new StubTenantData();
    tenantData.unit = {
      code: "A-102",
      name: "شقة 102",
      projectName: "مشروع النخيل",
      unitType: "apartment",
      bedrooms: 3,
      area: 145,
      occupancyStatus: "vacant",
      askingRent: "4,000.00 SAR",
      currency: "SAR",
    };
    const bot = botWith(tenantData);
    const found = await bot.handle({ account, contact, text: "تفاصيل الوحدة A-102" });
    expect(found.reply).toContain("مشروع النخيل");
    expect(found.reply).toContain("3 غرف");
    expect(found.reply).toContain("4,000.00 SAR");

    tenantData.unit = null;
    const missing = await bot.handle({ account, contact, text: "تفاصيل الوحدة Z-999" });
    expect(missing.reply).toContain("Z-999");
    expect(missing.handoff).toBe(false);
  });

  it("asks for a unit code when none was given", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "عايز شقة" });
    expect(reply.intent).toBe("unit_inquiry");
    expect(reply.reply).toContain("كود الوحدة");
  });

  it("hands off viewing requests it cannot ground", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "عايز أحجز معاينة" });
    expect(reply.intent).toBe("viewing");
    expect(reply.handoff).toBe(true);
  });

  it("hands off when asked for a person", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "عايز أكلم موظف" });
    expect(reply.intent).toBe("handoff");
    expect(reply.handoff).toBe(true);
  });

  it("confirms an opt-out without handing off", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "الغاء الاشتراك" });
    expect(reply.intent).toBe("opt_out");
    expect(reply.handoff).toBe(false);
    expect(reply.reply).toContain("إيقاف");
  });

  it("hands off on anything it does not understand", async () => {
    const bot = botWith(new StubTenantData());
    const reply = await bot.handle({ account, contact, text: "asdkjh qwe zxc" });
    expect(reply.intent).toBe("unknown");
    expect(reply.handoff).toBe(true);
  });

  it("keeps every reply inside the message limit", async () => {
    const tenantData = new StubTenantData();
    tenantData.lease = {
      code: "L".repeat(80),
      unitCode: "U".repeat(80),
      status: "active",
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      annualRent: "1.00 SAR",
      currency: "SAR",
    };
    const bot = botWith(tenantData);
    const reply = await bot.handle({ account, contact, text: "حالة عقدي" });
    expect(reply.reply.length).toBeLessThanOrEqual(900);
  });
});
