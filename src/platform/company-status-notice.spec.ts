import { closingNotice } from "./company-status-notice.js";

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
