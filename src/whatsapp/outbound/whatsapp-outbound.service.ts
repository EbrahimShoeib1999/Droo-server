import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { renderTemplate } from "../templates/template-renderer.js";
import { getTemplateDefinition } from "../templates/template-registry.js";
import { WHATSAPP_STORE, type WhatsAppStore } from "../store/whatsapp-store.interface.js";
import { normalizeWaId, type WhatsAppJobRecord } from "../whatsapp.types.js";
import { WhatsAppJobService } from "./whatsapp-job.service.js";

export interface OutboundContext {
  companyId: string;
  accountId?: string | null;
  /** Recipient WhatsApp id (a phone number in any format; it is normalised here). */
  to: string;
  sentByUserId?: string;
  /** Set when the message belongs to an existing conversation (a human reply). */
  conversationId?: string;
  /** Collapses duplicate enqueues (e.g. the same invoice reminder twice). */
  dedupeKey?: string;
}

export interface TemplateSendRequest extends OutboundContext {
  templateKey: string;
  vars: Record<string, unknown>;
  runAt?: Date;
}

export interface TextSendRequest extends OutboundContext {
  body: string;
  runAt?: Date;
}

/**
 * Business-initiated outbound messages. Every one of them is a registered
 * template with ordered variables; the text path exists only for bot answers and
 * for a human agent replying inside an open conversation.
 */
@Injectable()
export class WhatsAppOutboundService {
  constructor(
    @Inject(WHATSAPP_STORE) private readonly store: WhatsAppStore,
    private readonly jobs: WhatsAppJobService,
  ) {}

  private async resolveAccountId(companyId: string, accountId?: string | null): Promise<string | null> {
    if (accountId) {
      const account = await this.store.getAccount(companyId, accountId);
      if (!account) throw new NotFoundException("WhatsApp account not found for this company");
      return account.id;
    }
    const accounts = await this.store.listAccounts(companyId);
    const active = accounts.find((account) => account.status === "active") ?? accounts[0];
    return active ? active.id : null;
  }

  async sendTemplate(request: TemplateSendRequest): Promise<WhatsAppJobRecord> {
    const definition = getTemplateDefinition(request.templateKey);
    if (!definition) throw new BadRequestException(`Unknown WhatsApp template: ${request.templateKey}`);

    const rendered = renderTemplate(definition.key, request.vars);
    if (!rendered.ok) {
      throw new BadRequestException(
        rendered.reason === "missing_params"
          ? `Missing template variables: ${rendered.missing.join(", ")}`
          : `Unknown WhatsApp template: ${request.templateKey}`,
      );
    }

    const accountId = await this.resolveAccountId(request.companyId, request.accountId);
    if (!accountId) {
      throw new BadRequestException("No WhatsApp account is registered for this company (BLOCKED: Meta credentials)");
    }

    return this.jobs.enqueue({
      companyId: request.companyId,
      accountId,
      kind: "send_template",
      payload: {
        to: normalizeWaId(request.to),
        templateKey: definition.key,
        vars: request.vars as Record<string, unknown>,
        conversationId: request.conversationId ?? null,
        sentByUserId: request.sentByUserId ?? null,
      },
      runAt: request.runAt,
      dedupeKey: request.dedupeKey ?? null,
    });
  }

  async sendText(request: TextSendRequest): Promise<WhatsAppJobRecord> {
    const body = (request.body ?? "").trim();
    if (!body) throw new BadRequestException("Message body is empty");

    const accountId = await this.resolveAccountId(request.companyId, request.accountId);
    if (!accountId) {
      throw new BadRequestException("No WhatsApp account is registered for this company (BLOCKED: Meta credentials)");
    }

    return this.jobs.enqueue({
      companyId: request.companyId,
      accountId,
      kind: "send_text",
      payload: {
        to: normalizeWaId(request.to),
        body,
        conversationId: request.conversationId ?? null,
        sentByUserId: request.sentByUserId ?? null,
      },
      runAt: request.runAt,
      dedupeKey: request.dedupeKey ?? null,
    });
  }

  // ── the four business messages the brief names ────────────────────────────
  sendInvoice(
    context: OutboundContext & { invoiceNumber: string; amount: string; dueDate: string; customerName: string },
  ): Promise<WhatsAppJobRecord> {
    return this.sendTemplate({
      ...context,
      templateKey: "invoice_issued",
      vars: {
        customerName: context.customerName,
        invoiceNumber: context.invoiceNumber,
        amount: context.amount,
        dueDate: context.dueDate,
      },
    });
  }

  sendPaymentReceipt(
    context: OutboundContext & { receiptNumber: string; amount: string; paidOn: string; customerName: string },
  ): Promise<WhatsAppJobRecord> {
    return this.sendTemplate({
      ...context,
      templateKey: "payment_receipt",
      vars: {
        customerName: context.customerName,
        receiptNumber: context.receiptNumber,
        amount: context.amount,
        paidOn: context.paidOn,
      },
    });
  }

  sendCollectionReminder(
    context: OutboundContext & { invoiceNumber: string; amount: string; dueDate: string; customerName: string },
  ): Promise<WhatsAppJobRecord> {
    return this.sendTemplate({
      ...context,
      templateKey: "collection_reminder",
      vars: {
        customerName: context.customerName,
        invoiceNumber: context.invoiceNumber,
        amount: context.amount,
        dueDate: context.dueDate,
      },
    });
  }

  sendRentReminder(
    context: OutboundContext & { tenantName: string; unitCode: string; amount: string; dueDate: string },
  ): Promise<WhatsAppJobRecord> {
    return this.sendTemplate({
      ...context,
      templateKey: "rent_reminder",
      vars: {
        tenantName: context.tenantName,
        unitCode: context.unitCode,
        amount: context.amount,
        dueDate: context.dueDate,
      },
    });
  }

  sendViewingConfirmation(
    context: OutboundContext & { customerName: string; propertyName: string; unitCode: string; when: string },
  ): Promise<WhatsAppJobRecord> {
    return this.sendTemplate({
      ...context,
      templateKey: "viewing_confirmation",
      vars: {
        customerName: context.customerName,
        propertyName: context.propertyName,
        unitCode: context.unitCode,
        when: context.when,
      },
    });
  }

  sendBookingConfirmation(
    context: OutboundContext & { customerName: string; bookingRef: string; when: string; location: string },
  ): Promise<WhatsAppJobRecord> {
    return this.sendTemplate({
      ...context,
      templateKey: "booking_confirmation",
      vars: {
        customerName: context.customerName,
        bookingRef: context.bookingRef,
        when: context.when,
        location: context.location,
      },
    });
  }
}
