import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../../audit/audit.service.js";
import { PrismaService } from "../../common/prisma.service.js";
import { WhatsAppJobService } from "../outbound/whatsapp-job.service.js";
import { WhatsAppOutboundService } from "../outbound/whatsapp-outbound.service.js";
import { WhatsAppProviderFactory } from "../provider/whatsapp-provider.factory.js";
import { WHATSAPP_STORE, type WhatsAppStore } from "../store/whatsapp-store.interface.js";
import { WHATSAPP_TEMPLATES } from "../templates/template-registry.js";
import { WHATSAPP_CONFIG, isMetaConfigured, missingMetaCredentials, type WhatsAppConfig } from "../whatsapp.config.js";

export interface RegisterAccountInput {
  phoneNumberId: string;
  displayPhone?: string;
  wabaId?: string;
}

const ACCOUNT_STATUSES = new Set(["active", "disabled"]);

/** Tenant-facing configuration and inbox operations. Every call is company-scoped. */
@Injectable()
export class WhatsAppAdminService {
  constructor(
    @Inject(WHATSAPP_STORE) private readonly store: WhatsAppStore,
    @Inject(WHATSAPP_CONFIG) private readonly config: WhatsAppConfig,
    private readonly outbound: WhatsAppOutboundService,
    private readonly jobs: WhatsAppJobService,
    private readonly providers: WhatsAppProviderFactory,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Channel health, including exactly which credentials are missing (never their values). */
  channelStatus() {
    return {
      provider: this.config.provider,
      live: this.providers.isLive(),
      missingCredentials: this.config.provider === "meta" ? missingMetaCredentials(this.config) : [],
      metaConfigured: isMetaConfigured(this.config),
      serviceWindowHours: this.config.serviceWindowHours,
      workerEnabled: this.config.workerEnabled,
    };
  }

  async listAccounts(companyId: string) {
    return this.store.listAccounts(companyId);
  }

  async registerAccount(companyId: string, actorId: string, input: RegisterAccountInput) {
    const phoneNumberId = (input.phoneNumberId ?? "").trim();
    if (!phoneNumberId) throw new BadRequestException("phoneNumberId is required");

    const existing = await this.store.findAccountByPhoneNumberId(phoneNumberId);
    if (existing) {
      throw new BadRequestException("This WhatsApp business number is already registered");
    }

    const account = await this.store.createAccount({
      companyId,
      provider: this.config.provider,
      phoneNumberId,
      displayPhone: input.displayPhone?.trim() ?? "",
      wabaId: input.wabaId?.trim() || undefined,
    });

    await this.audit.record(companyId, actorId, {
      action: "whatsapp.account.create",
      resourceType: "WaAccount",
      resourceId: account.id,
      after: { phoneNumberId: account.phoneNumberId, displayPhone: account.displayPhone, provider: account.provider },
    });

    return account;
  }

  async setAccountStatus(companyId: string, actorId: string, accountId: string, status: string) {
    if (!ACCOUNT_STATUSES.has(status)) {
      throw new BadRequestException(`status must be one of: ${[...ACCOUNT_STATUSES].join(", ")}`);
    }
    const before = await this.store.getAccount(companyId, accountId);
    if (!before) throw new NotFoundException("WhatsApp account not found");

    const updated = await this.store.updateAccountStatus(companyId, accountId, status);
    await this.audit.record(companyId, actorId, {
      action: "whatsapp.account.status",
      resourceType: "WaAccount",
      resourceId: accountId,
      before: { status: before.status },
      after: { status },
    });
    return updated;
  }

  /** The registered templates this product sends, with their approval state per account. */
  async listTemplates(companyId: string) {
    const accounts = await this.store.listAccounts(companyId);
    const definitions = Object.values(WHATSAPP_TEMPLATES);
    return Promise.all(
      definitions.map(async (definition) => {
        const statuses = await Promise.all(
          accounts.map(async (account) => ({
            accountId: account.id,
            status: await this.store.getTemplateStatus(account.id, definition.name, definition.language),
          })),
        );
        return {
          key: definition.key,
          name: definition.name,
          language: definition.language,
          category: definition.category,
          params: definition.params.map((param) => param.name),
          fallbackKey: definition.fallbackKey ?? null,
          accountStatuses: statuses,
        };
      }),
    );
  }

  async syncTemplates(companyId: string, actorId: string) {
    const accounts = await this.store.listAccounts(companyId);
    if (accounts.length === 0) throw new BadRequestException("No WhatsApp account is registered for this company");
    const account = accounts[0];

    const queued = await this.jobs.enqueue({ companyId, accountId: account.id, kind: "sync_templates", payload: {} });
    await this.audit.record(companyId, actorId, {
      action: "whatsapp.templates.sync",
      resourceType: "WaTemplate",
      resourceId: account.id,
      after: { jobId: queued.id },
    });
    return queued;
  }

  async listConversations(companyId: string, status?: string, limit?: number) {
    return this.store.listConversations(companyId, { status, limit });
  }

  async getMessages(companyId: string, conversationId: string, limit?: number) {
    const conversation = await this.store.getConversation(companyId, conversationId);
    if (!conversation) throw new NotFoundException("Conversation not found");
    const messages = await this.store.listMessages(companyId, conversationId, { limit });
    return { conversation, messages: messages.reverse() };
  }

  async reply(companyId: string, actorId: string, conversationId: string, body: string) {
    const conversation = await this.store.getConversation(companyId, conversationId);
    if (!conversation) throw new NotFoundException("Conversation not found");
    const contact = await this.store.getContact(companyId, conversation.contactId);
    if (!contact) throw new NotFoundException("Conversation contact not found");

    const job = await this.outbound.sendText({
      companyId,
      accountId: conversation.accountId,
      to: contact.waId,
      body,
      conversationId,
      sentByUserId: actorId,
    });

    await this.store.updateConversation(companyId, conversationId, {
      status: "open",
      unreadCount: 0,
      assignedUserId: conversation.assignedUserId ?? actorId,
    });

    return job;
  }

  async assign(companyId: string, conversationId: string, userId: string) {
    const membership = await this.prisma.companyMembership.findFirst({ where: { companyId, userId } });
    if (!membership) throw new BadRequestException("User is not a member of this company");
    const updated = await this.store.updateConversation(companyId, conversationId, { assignedUserId: userId });
    if (!updated) throw new NotFoundException("Conversation not found");
    return updated;
  }

  async close(companyId: string, conversationId: string) {
    const updated = await this.store.updateConversation(companyId, conversationId, { status: "closed", unreadCount: 0 });
    if (!updated) throw new NotFoundException("Conversation not found");
    return updated;
  }

  async sendTemplate(
    companyId: string,
    actorId: string,
    input: { to: string; templateKey: string; vars?: Record<string, unknown>; accountId?: string },
  ) {
    const job = await this.outbound.sendTemplate({
      companyId,
      accountId: input.accountId,
      to: input.to,
      templateKey: input.templateKey,
      vars: input.vars ?? {},
      sentByUserId: actorId,
    });
    await this.audit.record(companyId, actorId, {
      action: "whatsapp.message.send",
      resourceType: "WaJob",
      resourceId: job.id,
      after: { templateKey: input.templateKey, to: input.to },
    });
    return job;
  }

  async jobCounts(companyId: string) {
    const [pending, dead, done] = await Promise.all([
      this.store.countJobs(companyId, "pending"),
      this.store.countJobs(companyId, "dead"),
      this.store.countJobs(companyId, "done"),
    ]);
    return { pending, dead, done };
  }
}

export function requireCompany(companyId: string | undefined): string {
  if (!companyId) throw new ForbiddenException("Company context required");
  return companyId;
}
