import { FakeWhatsAppProvider } from "../provider/fake-whatsapp.provider.js";
import type { WhatsAppProviderFactory } from "../provider/whatsapp-provider.factory.js";
import { InMemoryWhatsAppStore } from "../testing/in-memory-whatsapp.store.js";
import type { WhatsAppConfig } from "../whatsapp.config.js";
import { WhatsAppDispatcherService } from "./whatsapp-dispatcher.service.js";
import { WhatsAppJobService } from "./whatsapp-job.service.js";

function config(overrides: Partial<WhatsAppConfig> = {}): WhatsAppConfig {
  return {
    provider: "fake",
    graphVersion: "v21.0",
    apiBase: "https://graph.example",
    allowReserializedSignature: false,
    workerEnabled: false,
    workerIntervalMs: 15000,
    maxAttempts: 3,
    backoffBaseMs: 30000,
    backoffMaxMs: 600000,
    serviceWindowHours: 24,
    ...overrides,
  };
}

async function setup(overrides: Partial<WhatsAppConfig> = {}) {
  const store = new InMemoryWhatsAppStore();
  const cfg = config(overrides);
  const fake = new FakeWhatsAppProvider(cfg);
  const factory = {
    mode: "fake" as const,
    fakeProvider: fake,
    forAccount: () => fake,
    verifier: () => fake,
    isLive: () => false,
  } as unknown as WhatsAppProviderFactory;
  const jobs = new WhatsAppJobService(store, cfg);
  const dispatcher = new WhatsAppDispatcherService(store, cfg, factory, jobs);
  const account = await store.createAccount({ companyId: "co-1", phoneNumberId: "5550001" });
  return { store, cfg, fake, jobs, dispatcher, account };
}

describe("WhatsAppDispatcherService", () => {
  it("sends a template job and records the outbound message on a new conversation", async () => {
    const { store, fake, dispatcher, account } = await setup();
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_template",
      payload: {
        to: "966500000001",
        templateKey: "invoice_issued",
        vars: { customerName: "شركة الأفق", invoiceNumber: "INV-1", amount: "100 SAR", dueDate: "2026-12-31" },
      },
    });

    const result = await dispatcher.tick();

    expect(result).toEqual({ processed: 1, sent: 1, retried: 0, dead: 0 });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]).toMatchObject({ kind: "template", templateName: "droo_invoice_issued", to: "966500000001" });

    expect(store.messages).toHaveLength(1);
    expect(store.messages[0]).toMatchObject({ direction: "outbound", status: "sent", type: "template" });
    expect(store.messages[0].body).toContain("INV-1");
    expect(store.conversations).toHaveLength(1);
    expect(store.jobs[0].status).toBe("done");
  });

  it("never sends a template the account has not had approved", async () => {
    const { store, fake, dispatcher, account } = await setup();
    await store.upsertTemplate({
      companyId: "co-1",
      accountId: account.id,
      name: "droo_invoice_issued",
      language: "ar",
      status: "rejected",
    });
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_template",
      payload: {
        to: "966500000001",
        templateKey: "invoice_issued",
        vars: { customerName: "شركة الأفق", invoiceNumber: "INV-1", amount: "100 SAR", dueDate: "2026-12-31" },
      },
    });

    await dispatcher.tick();

    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].templateName).toBe("droo_generic_notice");
    expect(fake.sent[0].params?.[1]).toContain("INV-1");
    expect(store.jobs[0].status).toBe("done");
  });

  it("falls back to the generic template when the provider rejects the template", async () => {
    const { store, fake, dispatcher, account } = await setup();
    fake.queueResults({
      ok: false,
      errorCode: "132001",
      errorMessage: "template does not exist",
      failureKind: "template_rejected",
    });
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_template",
      payload: {
        to: "966500000001",
        templateKey: "rent_reminder",
        vars: { tenantName: "أحمد", unitCode: "A-102", amount: "4,000 SAR", dueDate: "2027-01-01" },
      },
    });

    await dispatcher.tick();

    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].templateName).toBe("droo_generic_notice");
    expect(store.messages[0].body).toContain("A-102");
    expect(store.jobs[0].status).toBe("done");
  });

  it("uses free-form text only inside the 24h window when no template works", async () => {
    const { store, fake, dispatcher, account } = await setup();
    await store.upsertTemplate({
      companyId: "co-1",
      accountId: account.id,
      name: "droo_generic_notice",
      language: "ar",
      status: "disabled",
    });
    await store.upsertContact({
      companyId: "co-1",
      accountId: account.id,
      waId: "966500000001",
      lastInboundAt: new Date(),
    });
    fake.queueResults({
      ok: false,
      errorCode: "132015",
      errorMessage: "template paused",
      failureKind: "template_rejected",
    });
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_template",
      payload: {
        to: "966500000001",
        templateKey: "collection_reminder",
        vars: { customerName: "شركة الأفق", invoiceNumber: "INV-9", amount: "500 SAR", dueDate: "2026-12-20" },
      },
    });

    await dispatcher.tick();

    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].kind).toBe("text");
    expect(fake.sent[0].body).toContain("INV-9");
  });

  it("dead-letters instead of sending free-form text outside the window", async () => {
    const { store, fake, dispatcher, account } = await setup();
    await store.upsertTemplate({
      companyId: "co-1",
      accountId: account.id,
      name: "droo_generic_notice",
      language: "ar",
      status: "disabled",
    });
    fake.rejectTemplate("droo_collection_reminder");
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_template",
      payload: {
        to: "966500000001",
        templateKey: "collection_reminder",
        vars: { customerName: "شركة الأفق", invoiceNumber: "INV-9", amount: "500 SAR", dueDate: "2026-12-20" },
      },
    });

    const result = await dispatcher.tick();

    expect(result.dead).toBe(1);
    expect(fake.sent).toHaveLength(0);
    expect(store.jobs[0].status).toBe("dead");
    expect(store.jobs[0].lastError).toContain("template_rejected_no_fallback");
    // The inbox still shows what failed to go out.
    expect(store.messages.at(-1)).toMatchObject({ direction: "outbound", status: "failed" });
  });

  it("retries a transient provider failure with backoff", async () => {
    const { store, fake, dispatcher, account } = await setup();
    fake.queueResults({ ok: false, errorCode: "130429", errorMessage: "throughput", failureKind: "retryable" });
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_template",
      payload: {
        to: "966500000001",
        templateKey: "invoice_issued",
        vars: { customerName: "x", invoiceNumber: "INV-1", amount: "1 SAR", dueDate: "2026-12-31" },
      },
    });

    const result = await dispatcher.tick();

    expect(result.retried).toBe(1);
    expect(store.jobs[0].status).toBe("pending");
    expect(store.jobs[0].attempts).toBe(1);
    expect(store.jobs[0].runAt.getTime()).toBeGreaterThan(Date.now());
    expect(store.messages).toHaveLength(0);
  });

  it("dead-letters after the last attempt", async () => {
    const { store, fake, dispatcher, account } = await setup({ maxAttempts: 1 });
    fake.queueResults({ ok: false, errorCode: "500", failureKind: "retryable" });
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_text",
      payload: { to: "966500000001", body: "hello" },
      maxAttempts: 1,
    });
    await store.upsertContact({
      companyId: "co-1",
      accountId: account.id,
      waId: "966500000001",
      lastInboundAt: new Date(),
    });

    const result = await dispatcher.tick();
    expect(result.dead).toBe(1);
    expect(store.jobs[0].status).toBe("dead");
  });

  it("refuses free-form text outside the 24h window", async () => {
    const { store, fake, dispatcher, account } = await setup();
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_text",
      payload: { to: "966500000001", body: "hello" },
    });

    const result = await dispatcher.tick();

    expect(result.dead).toBe(1);
    expect(fake.sent).toHaveLength(0);
    expect(store.jobs[0].lastError).toBe("outside_service_window");
  });

  it("sends a text reply inside the window", async () => {
    const { store, fake, dispatcher, account } = await setup();
    await store.upsertContact({
      companyId: "co-1",
      accountId: account.id,
      waId: "966500000001",
      lastInboundAt: new Date(),
    });
    await store.createJob({
      companyId: "co-1",
      accountId: account.id,
      kind: "send_text",
      payload: { to: "966500000001", body: "أهلاً بك" },
    });

    const result = await dispatcher.tick();

    expect(result.sent).toBe(1);
    expect(fake.sent[0]).toMatchObject({ kind: "text", body: "أهلاً بك" });
  });

  it("marks the sync_templates job's templates approved in fake mode", async () => {
    const { store, dispatcher, account } = await setup();
    await store.createJob({ companyId: "co-1", accountId: account.id, kind: "sync_templates", payload: {} });

    const result = await dispatcher.tick();

    expect(result.sent).toBe(1);
    expect(store.templates.length).toBeGreaterThan(0);
    expect(store.templates.every((template) => template.status === "approved")).toBe(true);
  });

  it("dead-letters an unknown job kind", async () => {
    const { store, dispatcher, account } = await setup();
    await store.createJob({ companyId: "co-1", accountId: account.id, kind: "explode", payload: {} });
    const result = await dispatcher.tick();
    expect(result.dead).toBe(1);
  });

  it("does not run two ticks at once", async () => {
    const { store, dispatcher, account } = await setup();
    await store.createJob({ companyId: "co-1", accountId: account.id, kind: "send_text", payload: { to: "1", body: "x" } });
    const [first, second] = await Promise.all([dispatcher.tick(), dispatcher.tick()]);
    expect(first.processed + second.processed).toBeLessThanOrEqual(1);
  });
});
