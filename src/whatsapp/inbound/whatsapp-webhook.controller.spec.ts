import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { configureApp } from "../../app-setup.js";
import { WhatsAppBotService } from "../bot/whatsapp-bot.service.js";
import type { TenantDataPort } from "../bot/tenant-data.port.js";
import { WhatsAppJobService } from "../outbound/whatsapp-job.service.js";
import { WhatsAppOutboundService } from "../outbound/whatsapp-outbound.service.js";
import { FakeWhatsAppProvider } from "../provider/fake-whatsapp.provider.js";
import type { WhatsAppProviderFactory } from "../provider/whatsapp-provider.factory.js";
import { computeSignature } from "../signature.js";
import { InMemoryWhatsAppStore } from "../testing/in-memory-whatsapp.store.js";
import { WHATSAPP_STORE } from "../store/whatsapp-store.interface.js";
import { WHATSAPP_CONFIG, type WhatsAppConfig } from "../whatsapp.config.js";
import { WhatsAppWebhookController } from "./whatsapp-webhook.controller.js";
import { WhatsAppWebhookService } from "./whatsapp-webhook.service.js";

const APP_SECRET = "controller-secret";

const emptyTenantData: TenantDataPort = {
  getLeaseStatus: async () => null,
  getOutstandingBalance: async () => null,
  findUnit: async () => null,
  getUpcomingViewing: async () => null,
};

async function boot(): Promise<{ app: INestApplication; store: InMemoryWhatsAppStore }> {
  const store = new InMemoryWhatsAppStore();
  const cfg: WhatsAppConfig = {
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
  };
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

  const moduleRef = await Test.createTestingModule({
    controllers: [WhatsAppWebhookController],
    providers: [
      WhatsAppWebhookService,
      { provide: WHATSAPP_STORE, useValue: store },
      { provide: WHATSAPP_CONFIG, useValue: cfg },
      { provide: "WHATSAPP_PROVIDER_FACTORY", useValue: factory },
      { provide: WhatsAppOutboundService, useValue: outbound },
      { provide: WhatsAppBotService, useValue: bot },
    ],
  })
    .overrideProvider(WhatsAppWebhookService)
    .useFactory({
      factory: () =>
        new WhatsAppWebhookService(store, cfg, factory as unknown as never, outbound, bot),
    })
    .compile();

  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  await store.createAccount({ companyId: "co-a", phoneNumberId: "555-A" });
  return { app, store };
}

function payload() {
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
              metadata: { display_phone_number: "500000", phone_number_id: "555-A" },
              contacts: [{ profile: { name: "أحمد" }, wa_id: "966500000001" }],
              messages: [{ from: "966500000001", id: "wamid.CTL.1", timestamp: "1766000000", type: "text", text: { body: "مرحبا" } }],
            },
          },
        ],
      },
    ],
  };
}

describe("WhatsAppWebhookController (HTTP)", () => {
  let app: INestApplication;
  let store: InMemoryWhatsAppStore;

  beforeAll(async () => {
    const booted = await boot();
    app = booted.app;
    store = booted.store;
  });

  afterAll(async () => {
    await app.close();
  });

  it("echoes the challenge for the subscription handshake", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/whatsapp/webhook")
      .query({ "hub.mode": "subscribe", "hub.verify_token": "verify-me", "hub.challenge": "1158201444" });

    expect(response.status).toBe(200);
    expect(response.text).toBe("1158201444");
  });

  it("refuses the handshake with the wrong verify token", async () => {
    const response = await request(app.getHttpServer())
      .get("/api/v1/whatsapp/webhook")
      .query({ "hub.mode": "subscribe", "hub.verify_token": "nope", "hub.challenge": "1" });

    expect(response.status).toBe(403);
  });

  it("rejects a webhook whose signature does not match the bytes received", async () => {
    const body = JSON.stringify(payload());
    const response = await request(app.getHttpServer())
      .post("/api/v1/whatsapp/webhook")
      .set("Content-Type", "application/json")
      .set("x-hub-signature-256", computeSignature(body, "wrong"))
      .send(body);

    expect(response.status).toBe(401);
    expect(store.messages).toHaveLength(0);
  });

  it("accepts a correctly signed webhook and stores the message", async () => {
    const body = JSON.stringify(payload());
    const response = await request(app.getHttpServer())
      .post("/api/v1/whatsapp/webhook")
      .set("Content-Type", "application/json")
      .set("x-hub-signature-256", computeSignature(body, APP_SECRET))
      .send(body);

    expect(response.status).toBe(200);
    expect(store.messages).toHaveLength(1);
    expect(store.messages[0]).toMatchObject({ companyId: "co-a", body: "مرحبا" });
    expect(store.jobs).toHaveLength(1);
  });
});
