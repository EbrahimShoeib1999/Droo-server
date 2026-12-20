import { closingNotice, notifyCompanyClosing } from "./company-status-notice.js";
import { blockedAccessMessage } from "../entitlements/subscription-access.js";

/**
 * The sentence a customer reads when the platform closes their account. It has
 * to say what happened, what to do, and how to reach a human - and it is the only
 * thing they can read once every other screen refuses.
 */
describe("closingNotice", () => {
  it("says the company is suspended and how to reach a human", () => {
    const notice = closingNotice("COMPANY_STATUS", "SUSPENDED", { supportWhatsapp: "+201000000000" });
    expect(notice.params.reason).toBe("COMPANY_SUSPENDED");
    expect(notice.message).toContain("+201000000000");
    // Arabic sentence, not a code: the reader is a person, not the client.
    expect(/[\u0600-\u06FF]/.test(notice.title)).toBe(true);
  });

  it("falls back to the company administrator when the platform set no support channel", () => {
    const notice = closingNotice("COMPANY_STATUS", "ARCHIVED", {});
    expect(notice.params.reason).toBe("COMPANY_ARCHIVED");
    expect(notice.message).toContain("مسؤول الشركة");
    expect(notice.message).not.toContain("null");
  });

  it("separates a late payment from a suspension: different fact, different sentence", () => {
    const pastDue = closingNotice("SUBSCRIPTION_STATUS", "PAST_DUE", {});
    const suspended = closingNotice("SUBSCRIPTION_STATUS", "SUSPENDED", {});
    const expired = closingNotice("SUBSCRIPTION_STATUS", "EXPIRED", {});
    expect(pastDue.params.reason).toBe("SUBSCRIPTION_PAST_DUE");
    expect(suspended.params.reason).toBe("SUBSCRIPTION_SUSPENDED");
    expect(expired.params.reason).toBe("SUBSCRIPTION_EXPIRED");
    expect(new Set([pastDue.message, suspended.message, expired.message]).size).toBe(3);
  });
});

describe("the notice is part of the same write", () => {
  const client = (overrides: Record<string, any> = {}) =>
    ({
      platformSetting: { findMany: jest.fn().mockResolvedValue([]) },
      company: { findUnique: jest.fn().mockResolvedValue({ ownerId: "owner-1" }) },
      companyMembership: { findMany: jest.fn().mockResolvedValue([{ userId: "admin-1" }]) },
      appNotification: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
      ...overrides,
    }) as any;

  it("writes through whatever client the caller passes: a transaction works like the root", async () => {
    const tx = client();
    const delivered = await notifyCompanyClosing(tx, "c1", "COMPANY_STATUS", "SUSPENDED");
    expect(delivered).toBe(2);
    expect(tx.appNotification.createMany).toHaveBeenCalledTimes(1);
    const rows = tx.appNotification.createMany.mock.calls[0][0].data;
    expect(rows.map((row: any) => row.userId).sort()).toEqual(["admin-1", "owner-1"]);
  });

  it("uses the operator's phone when that is the only channel configured", () => {
    const notice = closingNotice("COMPANY_STATUS", "SUSPENDED", { supportPhone: "+20221234567" });
    expect(notice.message).toContain("+20221234567");
  });

  it("delivers to nobody when the company has no owner and no active admin", async () => {
    const tx = client({
      company: { findUnique: jest.fn().mockResolvedValue({ ownerId: null }) },
      companyMembership: { findMany: jest.fn().mockResolvedValue([]) },
    });
    expect(await notifyCompanyClosing(tx, "c1", "COMPANY_STATUS", "SUSPENDED")).toBe(0);
    expect(tx.appNotification.createMany).not.toHaveBeenCalled();
  });
});

describe("every blocking reason keeps its own code", () => {
  it("a suspended subscription is not an expired one", () => {
    expect(blockedAccessMessage("SUBSCRIPTION_SUSPENDED").code).toBe("SUBSCRIPTION_SUSPENDED");
    expect(blockedAccessMessage("SUBSCRIPTION_EXPIRED").code).toBe("SUBSCRIPTION_EXPIRED");
    expect(blockedAccessMessage("SUBSCRIPTION_SUSPENDED").message).not.toBe(
      blockedAccessMessage("SUBSCRIPTION_EXPIRED").message,
    );
  });
});
