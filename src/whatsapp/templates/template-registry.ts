/**
 * The registered WhatsApp templates this product sends.
 *
 * Rule from the slice brief: outbound business messages go out as *templates*
 * (name + ordered variables), never as free-form text, because free-form text is
 * only allowed inside the 24h customer service window. The Meta template name
 * here is what has to exist (and be approved) in the WhatsApp Business Account;
 * the `textFallback` is what a human would have read, and is only used inside
 * that window when the template cannot be used.
 */

export type WhatsAppTemplateKey =
  | "invoice_issued"
  | "payment_receipt"
  | "collection_reminder"
  | "rent_reminder"
  | "viewing_confirmation"
  | "booking_confirmation"
  | "generic_notice";

export interface TemplateParamSpec {
  name: string;
  label: string;
  required: boolean;
  maxLength: number;
}

export interface WhatsAppTemplateDefinition {
  key: WhatsAppTemplateKey;
  /** Registered Meta template name. */
  name: string;
  language: string;
  category: "UTILITY" | "MARKETING";
  params: readonly TemplateParamSpec[];
  /** Approved template to use when this one is rejected. */
  fallbackKey?: WhatsAppTemplateKey;
  /** The sentence the customer should read; also the value of `generic_notice.message`. */
  composeSentence: (vars: Record<string, string>) => string;
}

const param = (name: string, label: string, maxLength = 120): TemplateParamSpec => ({
  name,
  label,
  required: true,
  maxLength,
});

export const WHATSAPP_TEMPLATES: Record<WhatsAppTemplateKey, WhatsAppTemplateDefinition> = {
  invoice_issued: {
    key: "invoice_issued",
    name: "droo_invoice_issued",
    language: "ar",
    category: "UTILITY",
    params: [
      param("customerName", "اسم العميل", 60),
      param("invoiceNumber", "رقم الفاتورة", 40),
      param("amount", "المبلغ", 40),
      param("dueDate", "تاريخ الاستحقاق", 20),
    ],
    fallbackKey: "generic_notice",
    composeSentence: (v) =>
      `عزيزنا ${v.customerName}، صدرت لك فاتورة رقم ${v.invoiceNumber} بمبلغ ${v.amount} وتُستحق في ${v.dueDate}.`,
  },
  payment_receipt: {
    key: "payment_receipt",
    name: "droo_payment_receipt",
    language: "ar",
    category: "UTILITY",
    params: [
      param("customerName", "اسم العميل", 60),
      param("receiptNumber", "رقم الإيصال", 40),
      param("amount", "المبلغ", 40),
      param("paidOn", "تاريخ السداد", 20),
    ],
    fallbackKey: "generic_notice",
    composeSentence: (v) =>
      `تم استلام مبلغ ${v.amount} من ${v.customerName} بتاريخ ${v.paidOn}. رقم الإيصال ${v.receiptNumber}. شكرًا لك.`,
  },
  collection_reminder: {
    key: "collection_reminder",
    name: "droo_collection_reminder",
    language: "ar",
    category: "UTILITY",
    params: [
      param("customerName", "اسم العميل", 60),
      param("invoiceNumber", "رقم الفاتورة", 40),
      param("amount", "المبلغ", 40),
      param("dueDate", "تاريخ الاستحقاق", 20),
    ],
    fallbackKey: "generic_notice",
    composeSentence: (v) =>
      `تذكير ودّي: فاتورة رقم ${v.invoiceNumber} بمبلغ ${v.amount} مستحقة على ${v.customerName} بتاريخ ${v.dueDate}.`,
  },
  rent_reminder: {
    key: "rent_reminder",
    name: "droo_rent_reminder",
    language: "ar",
    category: "UTILITY",
    params: [
      param("tenantName", "اسم المستأجر", 60),
      param("unitCode", "كود الوحدة", 30),
      param("amount", "المبلغ", 40),
      param("dueDate", "تاريخ الاستحقاق", 20),
    ],
    fallbackKey: "generic_notice",
    composeSentence: (v) =>
      `عزيزنا ${v.tenantName}، إيجار الوحدة ${v.unitCode} بمبلغ ${v.amount} مستحق في ${v.dueDate}.`,
  },
  viewing_confirmation: {
    key: "viewing_confirmation",
    name: "droo_viewing_confirmation",
    language: "ar",
    category: "UTILITY",
    params: [
      param("customerName", "اسم العميل", 60),
      param("propertyName", "اسم المشروع", 80),
      param("unitCode", "كود الوحدة", 30),
      param("when", "موعد المعاينة", 40),
    ],
    fallbackKey: "generic_notice",
    composeSentence: (v) =>
      `تم تأكيد معاينة ${v.customerName} للوحدة ${v.unitCode} في ${v.propertyName} يوم ${v.when}.`,
  },
  booking_confirmation: {
    key: "booking_confirmation",
    name: "droo_booking_confirmation",
    language: "ar",
    category: "UTILITY",
    params: [
      param("customerName", "اسم العميل", 60),
      param("bookingRef", "رقم الحجز", 40),
      param("when", "موعد الحجز", 40),
      param("location", "المكان", 120),
    ],
    fallbackKey: "generic_notice",
    composeSentence: (v) =>
      `تم تأكيد حجز ${v.customerName} برقم ${v.bookingRef} يوم ${v.when} في ${v.location}.`,
  },
  generic_notice: {
    key: "generic_notice",
    name: "droo_generic_notice",
    language: "ar",
    category: "UTILITY",
    params: [param("customerName", "اسم العميل", 60), param("message", "نص الرسالة", 500)],
    composeSentence: (v) => v.message ?? "",
  },
};

export function getTemplateDefinition(key: string): WhatsAppTemplateDefinition | null {
  return (WHATSAPP_TEMPLATES as Record<string, WhatsAppTemplateDefinition>)[key] ?? null;
}

export function findTemplateByName(name: string, language?: string): WhatsAppTemplateDefinition | null {
  return (
    Object.values(WHATSAPP_TEMPLATES).find(
      (definition) =>
        definition.name === name && (language === undefined || definition.language === language),
    ) ?? null
  );
}

export const WHATSAPP_TEMPLATE_KEYS = Object.keys(WHATSAPP_TEMPLATES) as WhatsAppTemplateKey[];
