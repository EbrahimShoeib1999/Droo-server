export type BotIntent =
  | "greeting"
  | "module_inquiry"
  | "lease_status"
  | "balance"
  | "unit_inquiry"
  | "viewing"
  | "handoff"
  | "opt_out"
  | "thanks"
  | "unknown";

/** Arabic normalisation: strip diacritics/tatweel, unify alef/ya/ta-marbuta, drop punctuation. */
export function normalizeArabicText(input: string): string {
  return (input ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const KEYWORDS: Array<{ intent: BotIntent; words: string[] }> = [
  {
    intent: "opt_out",
    words: ["الغاء الاشتراك", "ايقاف الرسائل", "الغاء الرسائل", "لا ترسل", "unsubscribe", "stop messages", "opt out"],
  },
  {
    intent: "handoff",
    words: ["موظف", "بشري", "مسؤول", "ممثل خدمه", "خدمه العملاء", "human", "agent", "representative", "support"],
  },
  {
    intent: "thanks",
    words: ["شكرا", "مشكور", "جزاك الله", "thanks", "thank you"],
  },
  {
    intent: "viewing",
    words: ["معاينه", "زياره", "موعد المعاينه", "viewing", "appointment", "site visit", "زيارة"],
  },
  {
    intent: "balance",
    words: ["متاخر", "متاخرات", "مستحق", "مستحقات", "رصيد", "فاتوره", "دفعه", "اقساط", "قسط", "balance", "outstanding", "due", "invoice", "installment"],
  },
  {
    intent: "module_inquiry",
    words: ["موديول", "مودول", "باقه", "باقات", "اشتراك", "سعر", "اسعار", "تكلفه", "ميزات", "module", "plan", "pricing", "price", "feature"],
  },
  {
    intent: "unit_inquiry",
    words: ["وحده", "شقه", "فيلا", "مكتب", "دور", "متاح", "unit", "apartment", "villa", "office", "available"],
  },
  {
    intent: "lease_status",
    words: ["عقد", "عقود", "ايجار", "lease", "contract", "tenancy"],
  },
  {
    intent: "greeting",
    words: ["السلام عليكم", "مرحبا", "مرحبتين", "هلا", "اهلا", "صباح الخير", "مساء الخير", "hello", "hi", "hey"],
  },
];

/**
 * Rule-based intent routing: deterministic, reviewable and cheap. No model is
 * involved, so the bot cannot invent an answer — anything unmatched hands off.
 */
export function classifyIntent(text: string): BotIntent {
  const normalized = normalizeArabicText(text);
  if (!normalized) return "unknown";
  for (const rule of KEYWORDS) {
    if (rule.words.some((word) => normalized.includes(normalizeArabicText(word)))) {
      return rule.intent;
    }
  }
  return "unknown";
}

/** A unit code the customer may have typed, e.g. `A-102`, `B204`, `12`. */
export function extractUnitCode(text: string): string | null {
  const match = (text ?? "").match(/\b([A-Za-z]{0,3}-?\d{1,6})\b/);
  return match ? match[1].toUpperCase() : null;
}
