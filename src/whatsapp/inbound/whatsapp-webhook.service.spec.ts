import { WhatsAppBotService } from "../bot/whatsapp-bot.service.js";
import type { TenantDataPort } from "../bot/tenant-data.port.js";
import { WhatsAppJobService } from "../outbound/whatsapp-job.service.js";
import { WhatsAppOutboundService } from "../outbound/whatsapp-outbound.service.js";
import { FakeWhatsAppProvider } from "../provider/fake-whatsapp.provider.js";
import type { WhatsAppProviderFactory } from "../provider/whatsapp-provider.factory.js";
import { computeSignature } from "../signature.js";
import { InMemoryWhatsAppStore } from "../testing/in-memory-whatsapp.store.js";
import type { WhatsAppConfig } from "../whatsapp.config.js";
import { WhatsAppWebhookService } from "./whatsapp-webhook.service.js";

const APP_SECRET = "webhook-secret";

function config(overrides: Partial<WhatsAppConfig> = {}): WhatsAppConfig {
  return {
    provider: "fake",
    appSecret: APP_SECRET,
    verifyToken: "verify-me",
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

const emptyTenantData: TenantDataPort = {
  getLeaseStatus: async () => null,
  getOutstandingBalance: async () => null,
  findUnit: async () => null,
  getUpcomingViewing: async () => null,
};

function payloadFor(
  phoneNumberId: string,
  messages: Array<Record<string, unknown>>,
  statuses: Array<Record<string, unknown>> = [],
) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba-1",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "500000", phone_number_id: phoneNumberId },
              contacts: [{ profile: { name: "أحمد" }, wa_id: "966500000001" }],
              ...(messages.length ? { messages } : {}),
              ...(statuses.length ? { statuses } : {}),
            },
          },
        ],
      },
    ],
  };
}

function textMessage(id = "wamid.IN.1", body = "حالة عقدي") {
  return {
    from: "966500000001",
    id,
    timestamp: "1766000000",
    type: "text",
    text: { body },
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
  const outbound = new WhatsAppOutboundService(store, jobs);
  const bot = new WhatsAppBotService(emptyTenantData);
  const webhook = new WhatsAppWebhookService(store, cfg, factory, outbound, bot);
  const accountA = await store.createAccount({ companyId: "co-a", phoneNumberId: "555-A" });
  const accountB = await store.createAccount({ companyId: "co-b", phoneNumberId: "555-B" });
  return { store, cfg, fake, webhook, accountA, accountB, jobs, outbound };
}

function signed(payload: unknown) {
  const rawBody = JSON.stringify(payload);
  return { rawBody, signatureHeader: computeSignature(rawBody, APP_SECRET) };
}

describe("WhatsAppWebhookService", () => {
  it("rejects a request whose signature does not match the raw body", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage()]);

    const outcome = await webhook.handle(payload, {
      rawBody: JSON.stringify(payload),
      signatureHeader: computeSignature(JSON.stringify(payload), "wrong-secret"),
    });

    expect(outcome.status).toBe(401);
    expect(store.messages).toHaveLength(0);
    expect(store.webhookEvents[0]).toMatchObject({ signatureValid: false, error: "invalid_signature" });
  });

  it("rejects an unsigned request", async () => {
    const { webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage()]);
    expect((await webhook.handle(payload, { rawBody: JSON.stringify(payload) })).status).toBe(401);
  });

  it("accepts a signed request and stores the message for the owning tenant", async () => {
    const { store, webhook, accountA } = await setup();
    const payload = payloadFor("555-A", [textMessage("wamid.IN.1", "مرحبا")]);

    const outcome = await webhook.handle(payload, signed(payload));

    expect(outcome.status).toBe(200);
    expect(outcome.body.messages).toBe(1);
    expect(store.messages).toHaveLength(1);
    expect(store.messages[0]).toMatchObject({
      companyId: "co-a",
      accountId: accountA.id,
      direction: "inbound",
      body: "مرحبا",
      status: "received",
      botHandled: true,
    });
    expect(store.contacts[0]).toMatchObject({ companyId: "co-a", waId: "966500000001", profileName: "أحمد" });
    expect(store.conversations[0]).toMatchObject({ companyId: "co-a", status: "open", unreadCount: 1 });
  });

  it("routes each business number to its own tenant, never from the body", async () => {
    const { store, webhook, accountB } = await setup();
    const payload = payloadFor("555-B", [textMessage()]);

    await webhook.handle(payload, signed(payload));

    expect(store.messages).toHaveLength(1);
    expect(store.messages[0].companyId).toBe("co-b");
    expect(store.messages[0].accountId).toBe(accountB.id);
  });

  it("ignores a number that is not registered, and records why", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-UNKNOWN", [textMessage()]);

    const outcome = await webhook.handle(payload, signed(payload));

    expect(outcome.status).toBe(200);
    expect(outcome.body.unknownAccounts).toBe(1);
    expect(store.messages).toHaveLength(0);
    expect(store.webhookEvents[0]).toMatchObject({ error: "unknown_account" });
  });

  it("ignores messages for a disabled number", async () => {
    const { store, webhook, accountA } = await setup();
    await store.updateAccountStatus("co-a", accountA.id, "disabled");
    const payload = payloadFor("555-A", [textMessage()]);

    const outcome = await webhook.handle(payload, signed(payload));

    expect(outcome.body.unknownAccounts).toBe(1);
    expect(store.messages).toHaveLength(0);
    expect(store.webhookEvents[0]).toMatchObject({ error: "account_inactive" });
  });

  it("deduplicates a redelivered message id", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage("wamid.DUP")]);

    await webhook.handle(payload, signed(payload));
    const second = await webhook.handle(payload, signed(payload));

    expect(second.body.duplicates).toBe(1);
    expect(store.messages).toHaveLength(1);
    expect(store.jobs).toHaveLength(1);
  });

  it("enqueues exactly one bot reply per inbound message", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage("wamid.REPLY")]);

    await webhook.handle(payload, signed(payload));

    expect(store.jobs).toHaveLength(1);
    expect(store.jobs[0]).toMatchObject({ kind: "send_text", companyId: "co-a" });
    expect(store.jobs[0].dedupeKey).toBe(`bot:${store.accounts[0].id}:wamid.REPLY`);
    expect(String(store.jobs[0].payload.body)).toContain("موظف");
  });

  it("parks the conversation for a human when the bot hands off", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage("wamid.HANDOFF", "asdkjh qwe")]);

    await webhook.handle(payload, signed(payload));

    expect(store.conversations[0].status).toBe("pending_human");
  });

  it("blocks a contact that asks to opt out and keeps the confirmation", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage("wamid.OPT", "الغاء الاشتراك")]);

    await webhook.handle(payload, signed(payload));

    expect(store.contacts[0].blockedAt).toBeInstanceOf(Date);
    expect(store.jobs).toHaveLength(1);
  });

  it("stores a media message without asking the bot to answer", async () => {
    const { store, webhook } = await setup();
    const payload = payloadFor("555-A", [
      { from: "966500000001", id: "wamid.IMG", timestamp: "1766000000", type: "image", image: { id: "media-1", mime_type: "image/jpeg" } },
    ]);

    await webhook.handle(payload, signed(payload));

    expect(store.messages[0]).toMatchObject({ type: "image", body: "[image]" });
    expect(store.jobs).toHaveLength(0);
  });

  it("applies delivery status callbacks to the outbound message", async () => {
    const { store, webhook, accountA } = await setup();
    await store.upsertContact({ companyId: "co-a", accountId: accountA.id, waId: "966500000001" });
    const conversation = await store.getOrCreateConversation({
      companyId: "co-a",
      accountId: accountA.id,
      contactId: store.contacts[0].id,
    });
    await store.createMessage({
      companyId: "co-a",
      accountId: accountA.id,
      conversationId: conversation.id,
      direction: "outbound",
      waMessageId: "wamid.OUT.1",
      status: "sent",
    });
    const payload = payloadFor("555-A", [], [
      { id: "wamid.OUT.1", status: "delivered", timestamp: "1766000100", recipient_id: "966500000001" },
    ]);

    const outcome = await webhook.handle(payload, signed(payload));

    expect(outcome.body.statuses).toBe(1);
    expect(store.messages[0].status).toBe("delivered");
  });

  it("acknowledges an empty or unrelated payload without writing anything", async () => {
    const { store, webhook } = await setup();
    const payload = { object: "whatsapp_business_account", entry: [] };
    const outcome = await webhook.handle(payload, signed(payload));
    expect(outcome.status).toBe(200);
    expect(store.messages).toHaveLength(0);
    expect(store.webhookEvents).toHaveLength(0);
  });

  it("refuses a re-serialised body when raw-body fallback is off", async () => {
    const { webhook } = await setup();
    const payload = payloadFor("555-A", [textMessage()]);
    const reserialised = JSON.stringify(payload);
    const outcome = await webhook.handle(payload, {
      signatureHeader: computeSignature(reserialised, APP_SECRET),
    });
    expect(outcome.status).toBe(401);
  });

  it("answers the subscription handshake with the configured token", async () => {
    const { webhook } = await setup();
    expect(webhook.verifyChallenge({ "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "abc" })).toEqual({
      ok: true,
      challenge: "abc",
    });
    expect(webhook.verifyChallenge({ "hub.mode": "subscribe", "hub.verify_token": "no", "hub.challenge": "abc" }).ok).toBe(false);
  });
});
