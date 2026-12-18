import { randomUUID } from "node:crypto";
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { WHATSAPP_CONFIG, type WhatsAppConfig } from "../whatsapp.config.js";
import { WhatsAppProviderFactory } from "../provider/whatsapp-provider.factory.js";
import type { WhatsAppProvider } from "../provider/whatsapp-provider.interface.js";
import { WHATSAPP_STORE, type WhatsAppStore } from "../store/whatsapp-store.interface.js";
import { renderTemplate } from "../templates/template-renderer.js";
import { getTemplateDefinition, WHATSAPP_TEMPLATES } from "../templates/template-registry.js";
import type {
  WhatsAppAccountRecord,
  WhatsAppContactRecord,
  WhatsAppJobRecord,
} from "../whatsapp.types.js";
import { JobFailure, WhatsAppJobService } from "./whatsapp-job.service.js";

export interface TickResult {
  processed: number;
  sent: number;
  retried: number;
  dead: number;
}

const APPROVED_TEMPLATE_STATES = new Set(["approved", "active", "APPROVED"]);

/**
 * Runs the outbound queue: claims due jobs, sends through the configured
 * provider, applies the template → fallback → text policy, and records what was
 * actually sent on the conversation.
 */
@Injectable()
export class WhatsAppDispatcherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppDispatcherService.name);
  private readonly workerId = `wa-${process.pid}-${randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(WHATSAPP_STORE) private readonly store: WhatsAppStore,
    @Inject(WHATSAPP_CONFIG) private readonly config: WhatsAppConfig,
    private readonly providers: WhatsAppProviderFactory,
    private readonly jobs: WhatsAppJobService,
  ) {}

  onModuleInit(): void {
    if (!this.config.workerEnabled) {
      this.logger.log("WhatsApp outbound worker disabled (WHATSAPP_WORKER_ENABLED=false)");
      return;
    }
    // Under test the suite drives `tick()` explicitly: a background timer would
    // race the assertions and touch the database during e2e runs.
    if (process.env.NODE_ENV === "test") return;
    this.timer = setInterval(() => {
      void this.tick().catch((error: unknown) => {
        this.logger.error(`Worker tick failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, this.config.workerIntervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass over the queue. Exposed so tests can run it deterministically. */
  async tick(now: Date = new Date(), maxJobs = 10): Promise<TickResult> {
    const result: TickResult = { processed: 0, sent: 0, retried: 0, dead: 0 };
    if (this.running) return result;
    this.running = true;
    try {
      await this.store.reclaimStuckJobs(new Date(now.getTime() - 10 * 60 * 1000));
      for (let index = 0; index < maxJobs; index += 1) {
        const job = await this.store.claimNextDueJob(this.workerId, now);
        if (!job) break;
        result.processed += 1;
        const outcome = await this.processJob(job, now);
        if (outcome === "done") result.sent += 1;
        else if (outcome === "retried") result.retried += 1;
        else result.dead += 1;
      }
    } finally {
      this.running = false;
    }
    return result;
  }

  async processJob(job: WhatsAppJobRecord, now: Date = new Date()): Promise<"done" | "retried" | "dead"> {
    try {
      const account = job.accountId ? await this.store.getAccount(job.companyId, job.accountId) : null;
      if (!account) throw new JobFailure("whatsapp_account_missing", "permanent");
      const provider = this.providers.forAccount(account);

      if (job.kind === "send_template") {
        await this.sendTemplateJob(job, account, provider, now);
      } else if (job.kind === "send_text") {
        await this.sendTextJob(job, account, provider, now);
      } else if (job.kind === "sync_templates") {
        await this.syncTemplates(account);
      } else {
        throw new JobFailure(`unknown_job_kind:${job.kind}`, "permanent");
      }

      await this.store.completeJob(job.id);
      return "done";
    } catch (error) {
      const failure =
        error instanceof JobFailure
          ? { message: error.message, kind: error.kind }
          : {
              message: error instanceof Error ? error.message : String(error),
              kind: "retryable" as const,
            };
      const outcome = await this.jobs.handleFailure(job, failure);
      if (outcome === "dead") {
        await this.recordFailedMessage(job, failure.message);
        return "dead";
      }
      return "retried";
    }
  }

  private async sendTemplateJob(
    job: WhatsAppJobRecord,
    account: WhatsAppAccountRecord,
    provider: WhatsAppProvider,
    now: Date,
  ): Promise<void> {
    const to = String(job.payload["to"] ?? "");
    const templateKey = String(job.payload["templateKey"] ?? "");
    const vars = (job.payload["vars"] ?? {}) as Record<string, unknown>;
    if (!to) throw new JobFailure("missing_recipient", "permanent");

    const rendered = renderTemplate(templateKey, vars);
    if (!rendered.ok) {
      throw new JobFailure(
        rendered.reason === "missing_params"
          ? `template_render_failed:${rendered.missing.join(",")}`
          : `unknown_template:${templateKey}`,
        "permanent",
      );
    }

    if (!(await this.isTemplateUsable(account, rendered.definition.name, rendered.definition.language))) {
      await this.sendFallback(job, account, provider, rendered.sentence, rendered.definition.key, now);
      return;
    }

    const result = await provider.sendTemplate({
      to,
      templateName: rendered.definition.name,
      language: rendered.definition.language,
      params: rendered.params,
    });

    if (result.ok && result.providerMessageId) {
      await this.recordSent(job, account, {
        to,
        providerMessageId: result.providerMessageId,
        type: "template",
        body: rendered.sentence,
        templateName: rendered.definition.name,
        templateLanguage: rendered.definition.language,
        templateParams: rendered.params,
        now,
      });
      return;
    }

    if (result.failureKind === "template_rejected") {
      await this.sendFallback(
        job,
        account,
        provider,
        rendered.sentence,
        rendered.definition.key,
        now,
        result.errorMessage,
      );
      return;
    }

    throw new JobFailure(
      `send_failed:${result.errorCode ?? "unknown"}:${result.errorMessage ?? ""}`,
      result.failureKind === "retryable" ? "retryable" : "permanent",
    );
  }

  private async sendTextJob(
    job: WhatsAppJobRecord,
    account: WhatsAppAccountRecord,
    provider: WhatsAppProvider,
    now: Date,
  ): Promise<void> {
    const to = String(job.payload["to"] ?? "");
    const body = String(job.payload["body"] ?? "").trim();
    if (!to) throw new JobFailure("missing_recipient", "permanent");
    if (!body) throw new JobFailure("empty_body", "permanent");

    const contact = await this.ensureContact(account, to);
    if (!this.insideServiceWindow(contact, now)) {
      // Meta rejects free-form text outside the 24h window (error 131047).
      throw new JobFailure("outside_service_window", "permanent");
    }

    const result = await provider.sendText({ to, body });
    if (result.ok && result.providerMessageId) {
      await this.recordSent(job, account, {
        to,
        providerMessageId: result.providerMessageId,
        type: "text",
        body,
        now,
      });
      return;
    }
    throw new JobFailure(
      `send_failed:${result.errorCode ?? "unknown"}:${result.errorMessage ?? ""}`,
      result.failureKind === "retryable" ? "retryable" : "permanent",
    );
  }

  /**
   * Template policy: an unapproved/rejected/paused template never goes out. The
   * approved `generic_notice` template carries the same sentence; if even that is
   * unavailable, free-form text is used only inside the 24h service window.
   */
  private async sendFallback(
    job: WhatsAppJobRecord,
    account: WhatsAppAccountRecord,
    provider: WhatsAppProvider,
    sentence: string,
    failedTemplateKey: string,
    now: Date,
    reason?: string,
  ): Promise<void> {
    const to = String(job.payload["to"] ?? "");
    const vars = (job.payload["vars"] ?? {}) as Record<string, unknown>;
    // Templates name the recipient differently (customerName vs tenantName); the
    // generic notice takes whichever one this message carries.
    const customerName = String(vars["customerName"] ?? vars["tenantName"] ?? "").trim() || "عميلنا العزيز";
    const generic = WHATSAPP_TEMPLATES.generic_notice;
    const note = `${reason ?? "template_unavailable"}`;

    const genericRendered = renderTemplate("generic_notice", { customerName, message: sentence });
    if (genericRendered.ok && (await this.isTemplateUsable(account, generic.name, generic.language))) {
      const result = await provider.sendTemplate({
        to,
        templateName: generic.name,
        language: generic.language,
        params: genericRendered.params,
      });
      if (result.ok && result.providerMessageId) {
        await this.recordSent(job, account, {
          to,
          providerMessageId: result.providerMessageId,
          type: "template",
          body: sentence,
          templateName: generic.name,
          templateLanguage: generic.language,
          templateParams: genericRendered.params,
          now,
          note: `fallback_for:${failedTemplateKey}:${note}`,
        });
        return;
      }
    }

    const contact = await this.ensureContact(account, to);
    if (this.insideServiceWindow(contact, now)) {
      const textResult = await provider.sendText({ to, body: sentence });
      if (textResult.ok && textResult.providerMessageId) {
        await this.recordSent(job, account, {
          to,
          providerMessageId: textResult.providerMessageId,
          type: "text",
          body: sentence,
          now,
          note: `text_fallback_for:${failedTemplateKey}:${note}`,
        });
        return;
      }
    }

    throw new JobFailure(`template_rejected_no_fallback:${failedTemplateKey}:${note}`, "permanent");
  }

  private async syncTemplates(account: WhatsAppAccountRecord): Promise<void> {
    if (this.providers.mode !== "fake") {
      // Meta's template list lives behind the WABA API, which needs the business
      // account id and a system-user token: recorded as BLOCKED, not guessed.
      throw new JobFailure("template_sync_requires_waba_api (BLOCKED: Meta Business credentials)", "permanent");
    }
    for (const definition of Object.values(WHATSAPP_TEMPLATES)) {
      await this.store.upsertTemplate({
        companyId: account.companyId,
        accountId: account.id,
        name: definition.name,
        language: definition.language,
        category: definition.category,
        status: "approved",
      });
    }
  }

  private async isTemplateUsable(account: WhatsAppAccountRecord, name: string, language: string): Promise<boolean> {
    const status = await this.store.getTemplateStatus(account.id, name, language);
    if (!status) return true; // unknown locally: let Meta decide, its answer is classified
    return APPROVED_TEMPLATE_STATES.has(status);
  }

  private insideServiceWindow(contact: WhatsAppContactRecord, now: Date): boolean {
    if (!contact.lastInboundAt) return false;
    const windowMs = this.config.serviceWindowHours * 60 * 60 * 1000;
    return now.getTime() - new Date(contact.lastInboundAt).getTime() <= windowMs;
  }

  private async ensureContact(account: WhatsAppAccountRecord, waId: string): Promise<WhatsAppContactRecord> {
    const existing = await this.store.findContactByWaId(account.companyId, account.id, waId);
    if (existing) return existing;
    return this.store.upsertContact({ companyId: account.companyId, accountId: account.id, waId });
  }

  private async recordSent(
    job: WhatsAppJobRecord,
    account: WhatsAppAccountRecord,
    sent: {
      to: string;
      providerMessageId: string;
      type: "template" | "text";
      body: string;
      templateName?: string;
      templateLanguage?: string;
      templateParams?: string[];
      now: Date;
      note?: string;
    },
  ): Promise<void> {
    const contact = await this.store.upsertContact({
      companyId: account.companyId,
      accountId: account.id,
      waId: sent.to,
    });
    const payloadConversationId = job.payload["conversationId"];
    const conversation =
      typeof payloadConversationId === "string" && payloadConversationId
        ? ((await this.store.getConversation(account.companyId, payloadConversationId)) ??
          (await this.store.getOrCreateConversation({
            companyId: account.companyId,
            accountId: account.id,
            contactId: contact.id,
          })))
        : await this.store.getOrCreateConversation({
            companyId: account.companyId,
            accountId: account.id,
            contactId: contact.id,
          });

    await this.store.createMessage({
      companyId: account.companyId,
      accountId: account.id,
      conversationId: conversation.id,
      direction: "outbound",
      waMessageId: sent.providerMessageId,
      type: sent.type,
      body: sent.body,
      templateName: sent.templateName,
      templateLanguage: sent.templateLanguage,
      templateParams: sent.templateParams,
      status: "sent",
      sentByUserId: typeof job.payload["sentByUserId"] === "string" ? (job.payload["sentByUserId"] as string) : undefined,
      occurredAt: sent.now,
    });

    await this.store.updateConversation(account.companyId, conversation.id, {
      lastMessageAt: sent.now,
      lastMessagePreview: sent.body.slice(0, 140),
    });
  }

  private async recordFailedMessage(job: WhatsAppJobRecord, reason: string): Promise<void> {
    if (job.kind !== "send_template" && job.kind !== "send_text") return;
    const account = job.accountId ? await this.store.getAccount(job.companyId, job.accountId) : null;
    if (!account) return;
    const to = String(job.payload["to"] ?? "");
    if (!to) return;
    try {
      const contact = await this.store.upsertContact({
        companyId: account.companyId,
        accountId: account.id,
        waId: to,
      });
      const conversation = await this.store.getOrCreateConversation({
        companyId: account.companyId,
        accountId: account.id,
        contactId: contact.id,
      });
      await this.store.createMessage({
        companyId: account.companyId,
        accountId: account.id,
        conversationId: conversation.id,
        direction: "outbound",
        waMessageId: `local-failed-${job.id}`,
        type: job.kind === "send_template" ? "template" : "text",
        body: String(job.payload["body"] ?? ""),
        templateName: job.kind === "send_template" ? getTemplateDefinition(String(job.payload["templateKey"] ?? ""))?.name : undefined,
        status: "failed",
        errorMessage: reason,
      });
    } catch (error) {
      this.logger.warn(`Could not record failed message for job ${job.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
