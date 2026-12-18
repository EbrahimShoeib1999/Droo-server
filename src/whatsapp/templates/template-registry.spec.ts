import { genericNoticeVars, renderTemplate } from "./template-renderer.js";
import { WHATSAPP_TEMPLATES, WHATSAPP_TEMPLATE_KEYS, getTemplateDefinition } from "./template-registry.js";

describe("WhatsApp template registry", () => {
  it("registers the seven templates the slice promises", () => {
    expect(WHATSAPP_TEMPLATE_KEYS.sort()).toEqual(
      [
        "booking_confirmation",
        "collection_reminder",
        "generic_notice",
        "invoice_issued",
        "payment_receipt",
        "rent_reminder",
        "viewing_confirmation",
      ].sort(),
    );
  });

  it("gives every template a droo_ name, the Arabic language and unique parameter names", () => {
    for (const definition of Object.values(WHATSAPP_TEMPLATES)) {
      expect(definition.name.startsWith("droo_")).toBe(true);
      expect(definition.language).toBe("ar");
      const names = definition.params.map((param) => param.name);
      expect(new Set(names).size).toBe(names.length);
      expect(names.length).toBeGreaterThan(0);
    }
  });

  it("ends every fallback chain at an approved generic template", () => {
    for (const definition of Object.values(WHATSAPP_TEMPLATES)) {
      let current = definition;
      const seen = new Set<string>([current.key]);
      while (current.fallbackKey) {
        const next = getTemplateDefinition(current.fallbackKey);
        expect(next).not.toBeNull();
        expect(seen.has(next!.key)).toBe(false);
        seen.add(next!.key);
        current = next!;
      }
    }
  });

  it("renders ordered parameters for a complete variable set", () => {
    const rendered = renderTemplate("invoice_issued", {
      customerName: "شركة الأفق",
      invoiceNumber: "INV-1001",
      amount: "1,250.00 SAR",
      dueDate: "2026-12-31",
    });
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) return;
    expect(rendered.params).toEqual(["شركة الأفق", "INV-1001", "1,250.00 SAR", "2026-12-31"]);
    expect(rendered.sentence).toContain("INV-1001");
  });

  it("refuses to render with a missing variable and names it", () => {
    const rendered = renderTemplate("invoice_issued", { customerName: "شركة الأفق", invoiceNumber: "INV-1001" });
    expect(rendered.ok).toBe(false);
    if (rendered.ok) return;
    expect(rendered.reason).toBe("missing_params");
    expect(rendered.missing).toEqual(["amount", "dueDate"]);
  });

  it("rejects an unknown template key", () => {
    const rendered = renderTemplate("nope", {});
    expect(rendered.ok).toBe(false);
    if (rendered.ok) return;
    expect(rendered.reason).toBe("unknown_template");
  });

  it("flattens newlines and trims long values to the parameter limit", () => {
    const rendered = renderTemplate("invoice_issued", {
      customerName: "شركة\nالأفق\t",
      invoiceNumber: "INV-1001",
      amount: "10 SAR",
      dueDate: "2026-12-31",
    });
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) return;
    expect(rendered.params[0]).toBe("شركة الأفق");

    const long = renderTemplate("generic_notice", { customerName: "x", message: "ا".repeat(900) });
    expect(long.ok).toBe(true);
    if (!long.ok) return;
    expect(long.params[1].length).toBe(500);
  });

  it("builds generic_notice variables that carry the original sentence", () => {
    const vars = genericNoticeVars("شركة الأفق", "نص الرسالة");
    const rendered = renderTemplate("generic_notice", vars);
    expect(rendered.ok).toBe(true);
    if (!rendered.ok) return;
    expect(rendered.params).toEqual(["شركة الأفق", "نص الرسالة"]);
  });
});
