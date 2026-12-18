import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { MODULE_CATALOG_LABELS } from "../../entitlements/module-catalog.data.js";
import { EntitlementService } from "../../entitlements/entitlement.service.js";
import { classifyIntent, extractUnitCode, normalizeArabicText, type BotIntent } from "./bot-intents.js";
import { TENANT_DATA_PORT, type TenantDataPort } from "./tenant-data.port.js";
import type { WhatsAppAccountRecord, WhatsAppContactRecord } from "../whatsapp.types.js";

export interface BotReply {
  intent: BotIntent;
  reply: string;
  /** True when a human must take over (the conversation is parked for an agent). */
  handoff: boolean;
}

export interface BotInput {
  account: WhatsAppAccountRecord;
  contact: WhatsAppContactRecord;
  text: string;
}

const LEASE_STATUS_AR: Record<string, string> = {
  draft: "مسودة",
  pending: "قيد التفعيل",
  active: "نشط",
  expired: "منتهي",
  terminated: "ملغي",
  renewed: "متجدد",
};

const OCCUPANCY_AR: Record<string, string> = {
  vacant: "فاضية",
  occupied: "مشغولة",
  reserved: "محجوزة",
  maintenance: "تحت الصيانة",
  blocked: "موقوفة",
};

const UNIT_TYPE_AR: Record<string, string> = {
  apartment: "شقة",
  villa: "فيلا",
  office: "مكتب",
  studio: "استوديو",
  shop: "محل",
  warehouse: "مستودع",
  land: "أرض",
};

const MAX_REPLY_LENGTH = 900;
const MAX_LISTED_MODULES = 8;

/**
 * The inbound bot.
 *
 * Boundaries, by design:
 * - it only states facts it read from the tenant's own records (contracts,
 *   installments, units, entitlements) — no prices, dates or promises of its own;
 * - anything it cannot ground, or any request for a person, parks the
 *   conversation for a human instead of guessing;
 * - it never negotiates, never quotes an unlisted fee and never confirms a
 *   booking it cannot see.
 */
@Injectable()
export class WhatsAppBotService {
  private readonly logger = new Logger(WhatsAppBotService.name);

  constructor(
    @Inject(TENANT_DATA_PORT) private readonly tenantData: TenantDataPort,
    @Optional() private readonly entitlements?: EntitlementService,
  ) {}

  async handle(input: BotInput): Promise<BotReply> {
    const text = (input.text ?? "").trim();
    if (!text) {
      return { intent: "unknown", reply: this.menuReply(), handoff: true };
    }

    const intent = classifyIntent(text);
    switch (intent) {
      case "opt_out":
        return {
          intent,
          reply: "تم إيقاف الرسائل على رقمك. لو حبيت ترجع تكلمنا ابعت أي رسالة.",
          handoff: false,
        };
      case "greeting":
        return { intent, reply: this.greetingReply(input.contact), handoff: false };
      case "thanks":
        return { intent, reply: "العفو 🌟 لو محتاج حاجة تانية أنا موجود.", handoff: false };
      case "handoff":
        return { intent, reply: this.handoffReply(), handoff: true };
      case "module_inquiry":
        return this.moduleReply(input, text);
      case "lease_status":
        return this.leaseReply(input);
      case "balance":
        return this.balanceReply(input);
      case "unit_inquiry":
        return this.unitReply(input, text);
      case "viewing":
        return this.viewingReply(input);
      default:
        return { intent: "unknown", reply: this.menuReply(), handoff: true };
    }
  }

  private clip(reply: string): string {
    return reply.length > MAX_REPLY_LENGTH ? `${reply.slice(0, MAX_REPLY_LENGTH - 1)}…` : reply;
  }

  private greetingReply(contact: WhatsAppContactRecord): string {
    const name = contact.profileName?.trim() ? ` ${contact.profileName.trim()}` : "";
    return this.clip(
      `أهلاً${name}! أنا المساعد الآلي. أقدر أساعدك في: حالة عقدك، مستحقاتك، تفاصيل وحدة، أو موعد معاينة. اكتب طلبك، أو اكتب «موظف» لو تحب تكلم حد من الفريق.`,
    );
  }

  private menuReply(): string {
    return this.clip(
      `مش متأكد إني فهمت طلبك. أقدر أساعدك في: حالة عقدك، مستحقاتك، تفاصيل وحدة، أو موعد معاينة. هحوّلك لموظف برضه لو تحب — اكتب «موظف».`,
    );
  }

  private handoffReply(): string {
    return "تمام، حوّلتك لموظف من الفريق وهيرد عليك في أقرب وقت.";
  }

  private async moduleReply(input: BotInput, text: string): Promise<BotReply> {
    if (!this.entitlements) {
      return { intent: "module_inquiry", reply: this.handoffReply(), handoff: true };
    }
    const normalized = normalizeArabicText(text);
    const matched = Object.entries(MODULE_CATALOG_LABELS).find(([key, label]) => {
      const names = [key, label.name, label.nameAr].map((value) => normalizeArabicText(value));
      return names.some((name) => name.length > 1 && normalized.includes(name));
    });

    try {
      if (matched) {
        const [key, label] = matched;
        const allowed = await this.entitlements.hasModuleAccess(input.account.companyId, key);
        return {
          intent: "module_inquiry",
          reply: this.clip(
            allowed
              ? `موديول «${label.nameAr}» مفعّل على حساب شركتك ✅ — تقدر تستخدمه من لوحة درو.`
              : `موديول «${label.nameAr}» غير مفعّل على حساب شركتك حاليًا. لو تحب نفعّله، هحوّلك لموظف المبيعات.`,
          ),
          handoff: !allowed,
        };
      }

      const enabled: string[] = [];
      for (const [key, label] of Object.entries(MODULE_CATALOG_LABELS)) {
        if (await this.entitlements.hasModuleAccess(input.account.companyId, key)) enabled.push(label.nameAr);
        if (enabled.length >= MAX_LISTED_MODULES) break;
      }
      if (enabled.length === 0) {
        return {
          intent: "module_inquiry",
          reply: "مفيش موديولات مفعّلة على حسابكم مسجّلة عندي. هحوّلك لموظف يراجع معاك.",
          handoff: true,
        };
      }
      return {
        intent: "module_inquiry",
        reply: this.clip(`الموديولات المفعّلة على حسابكم: ${enabled.join("، ")}. اكتب اسم الموديول اللي تسأل عنه.`),
        handoff: false,
      };
    } catch (error) {
      this.logger.warn(`Module inquiry failed: ${error instanceof Error ? error.message : String(error)}`);
      return { intent: "module_inquiry", reply: this.handoffReply(), handoff: true };
    }
  }

  private async leaseReply(input: BotInput): Promise<BotReply> {
    const lease = await this.tenantData.getLeaseStatus(input.account.companyId, input.contact.waId);
    if (!lease) {
      return {
        intent: "lease_status",
        reply: "مفيش عقد مسجّل على رقمك في النظام، فمش هقدر أأكد حالة العقد. هحوّلك لموظف يراجع معاك.",
        handoff: true,
      };
    }
    const status = LEASE_STATUS_AR[lease.status] ?? lease.status;
    return {
      intent: "lease_status",
      reply: this.clip(
        `عقدك ${lease.code} — الوحدة ${lease.unitCode}: الحالة ${status}، من ${lease.startDate} إلى ${lease.endDate}، الإيجار السنوي ${lease.annualRent}.`,
      ),
      handoff: false,
    };
  }

  private async balanceReply(input: BotInput): Promise<BotReply> {
    const balance = await this.tenantData.getOutstandingBalance(input.account.companyId, input.contact.waId);
    if (!balance) {
      return {
        intent: "balance",
        reply: "مفيش عقد نشط مسجّل على رقمك، فمش هقدر أذكر مبالغ. هحوّلك لموظف يراجع معاك.",
        handoff: true,
      };
    }
    if (balance.installmentsDue === 0) {
      return { intent: "balance", reply: "مفيش مستحقات عليك حاليًا ✅", handoff: false };
    }
    const next = balance.nextDueDate ? `، أقرب استحقاق ${balance.nextDueDate}` : "";
    return {
      intent: "balance",
      reply: this.clip(`المستحق عليك: ${balance.outstandingAmount} على ${balance.installmentsDue} قسط${next}.`),
      handoff: false,
    };
  }

  private async unitReply(input: BotInput, text: string): Promise<BotReply> {
    const code = extractUnitCode(text);
    if (!code) {
      return {
        intent: "unit_inquiry",
        reply: "اكتب كود الوحدة اللي تسأل عنها (مثال: A-102) وأنا أقولك تفاصيلها.",
        handoff: false,
      };
    }
    const unit = await this.tenantData.findUnit(input.account.companyId, code);
    if (!unit) {
      return {
        intent: "unit_inquiry",
        reply: `مفيش وحدة بالكود «${code}» عندنا. راجع الكود أو اكتب «موظف» وحد من الفريق يساعدك.`,
        handoff: false,
      };
    }
    const type = UNIT_TYPE_AR[unit.unitType] ?? unit.unitType;
    const occupancy = OCCUPANCY_AR[unit.occupancyStatus] ?? unit.occupancyStatus;
    const rooms = unit.bedrooms ? `، ${unit.bedrooms} غرف` : "";
    const area = unit.area ? `، ${unit.area} م²` : "";
    const rent = unit.askingRent ? `، الإيجار المطلوب ${unit.askingRent}` : "";
    return {
      intent: "unit_inquiry",
      reply: this.clip(
        `الوحدة ${unit.code} (${unit.name}) في ${unit.projectName}: ${type}${rooms}${area}، الحالة ${occupancy}${rent}.`,
      ),
      handoff: false,
    };
  }

  private async viewingReply(input: BotInput): Promise<BotReply> {
    const viewing = await this.tenantData.getUpcomingViewing(input.account.companyId, input.contact.waId);
    if (!viewing) {
      return {
        intent: "viewing",
        reply: "مفيش معاينة محجوزة على رقمك. هحوّلك لموظف يحدد معاك ميعاد.",
        handoff: true,
      };
    }
    return {
      intent: "viewing",
      reply: this.clip(`معاينتك محجوزة يوم ${viewing.when} للوحدة ${viewing.unitCode} في ${viewing.propertyName}.`),
      handoff: false,
    };
  }
}
