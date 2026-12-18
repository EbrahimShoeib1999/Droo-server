import { computeSignature } from "../signature.js";
import type { WhatsAppConfig } from "../whatsapp.config.js";
import { FakeWhatsAppProvider } from "./fake-whatsapp.provider.js";
import { MetaWhatsAppProvider, classifyFailure, type FetchLike } from "./meta-whatsapp.provider.js";

function config(overrides: Partial<WhatsAppConfig> = {}): WhatsAppConfig {
  return {
    provider: "meta",
    accessToken: "token-123",
    appSecret: "secret-123",
    verifyToken: "verify-123",
    defaultPhoneNumberId: "1234567890",
    graphVersion: "v21.0",
    apiBase: "https://graph.example",
    allowReserializedSignature: false,
    workerEnabled: false,
    workerIntervalMs: 15000,
    maxAttempts: 5,
    backoffBaseMs: 30000,
    backoffMaxMs: 21600000,
    serviceWindowHours: 24,
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe("MetaWhatsAppProvider", () => {
  it("posts a template to the account's number id with ordered body parameters", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return jsonResponse(200, { messages: [{ id: "wamid.ABC" }] });
    };

    const provider = new MetaWhatsAppProvider(config(), "5550001", fetchImpl);
    const result = await provider.sendTemplate({
      to: "966500000000",
      templateName: "droo_invoice_issued",
      language: "ar",
      params: ["شركة الأفق", "INV-1", "100 SAR", "2026-12-31"],
    });

    expect(result).toEqual({ ok: true, providerMessageId: "wamid.ABC" });
    expect(calls[0].url).toBe("https://graph.example/v21.0/5550001/messages");
    expect(calls[0].body).toMatchObject({
      messaging_product: "whatsapp",
      to: "966500000000",
      type: "template",
      template: { name: "droo_invoice_issued", language: { code: "ar" } },
    });
    expect(calls[0].body.template.components[0].type).toBe("body");
    expect(calls[0].body.template.components[0].parameters).toEqual([
      { type: "text", text: "شركة الأفق" },
      { type: "text", text: "INV-1" },
      { type: "text", text: "100 SAR" },
      { type: "text", text: "2026-12-31" },
    ]);
  });

  it("classifies a rejected template as template_rejected", async () => {
    const provider = new MetaWhatsAppProvider(
      config(),
      "5550001",
      async () => jsonResponse(400, { error: { code: 132001, message: "template not found" } }),
    );
    const result = await provider.sendTemplate({ to: "1", templateName: "x", language: "ar", params: [] });
    expect(result.ok).toBe(false);
    expect(result.failureKind).toBe("template_rejected");
    expect(result.errorCode).toBe("132001");
  });

  it("treats throttling and 5xx as retryable", async () => {
    const throttled = new MetaWhatsAppProvider(
      config(),
      "5550001",
      async () => jsonResponse(429, { error: { code: 130429, message: "throughput" } }),
    );
    expect((await throttled.sendText({ to: "1", body: "hi" })).failureKind).toBe("retryable");

    const outage = new MetaWhatsAppProvider(config(), "5550001", async () => jsonResponse(503, {}));
    expect((await outage.sendText({ to: "1", body: "hi" })).failureKind).toBe("retryable");
  });

  it("treats an undeliverable recipient as permanent", async () => {
    const provider = new MetaWhatsAppProvider(
      config(),
      "5550001",
      async () => jsonResponse(400, { error: { code: 131026, message: "recipient cannot receive" } }),
    );
    const result = await provider.sendText({ to: "1", body: "hi" });
    expect(result.failureKind).toBe("permanent");
  });

  it("treats a network failure as retryable", async () => {
    const provider = new MetaWhatsAppProvider(config(), "5550001", async () => {
      throw new Error("ECONNRESET");
    });
    const result = await provider.sendText({ to: "1", body: "hi" });
    expect(result.failureKind).toBe("retryable");
    expect(result.errorCode).toBe("network_error");
  });

  it("reports missing credentials instead of calling the API", async () => {
    let called = false;
    const provider = new MetaWhatsAppProvider(
      config({ accessToken: undefined }),
      "5550001",
      async () => {
        called = true;
        return jsonResponse(200, {});
      },
    );
    const result = await provider.sendText({ to: "1", body: "hi" });
    expect(called).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("provider_not_configured");
  });

  it("accepts a success response that carries no message id as retryable", async () => {
    const provider = new MetaWhatsAppProvider(config(), "5550001", async () => jsonResponse(200, { messages: [] }));
    const result = await provider.sendText({ to: "1", body: "hi" });
    expect(result.ok).toBe(false);
    expect(result.failureKind).toBe("retryable");
  });

  it("answers the subscription handshake only for the configured token", () => {
    const provider = new MetaWhatsAppProvider(config(), "5550001", async () => jsonResponse(200, {}));
    expect(provider.verifyChallenge({ "hub.mode": "subscribe", "hub.verify_token": "verify-123", "hub.challenge": "42" })).toEqual(
      { ok: true, challenge: "42" },
    );
    expect(provider.verifyChallenge({ "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "42" }).ok).toBe(false);
    expect(provider.verifyChallenge({ "hub.mode": "unsubscribe", "hub.verify_token": "verify-123" }).ok).toBe(false);
  });

  it("verifies the webhook HMAC with the app secret", () => {
    const provider = new MetaWhatsAppProvider(config(), "5550001", async () => jsonResponse(200, {}));
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    expect(provider.verifyWebhookSignature(body, computeSignature(body, "secret-123"))).toBe(true);
    expect(provider.verifyWebhookSignature(body, computeSignature(body, "nope"))).toBe(false);
  });

  it("classifies Meta error codes the way the runner needs", () => {
    expect(classifyFailure(400, 132000)).toBe("template_rejected");
    expect(classifyFailure(429, undefined)).toBe("retryable");
    expect(classifyFailure(500, undefined)).toBe("retryable");
    expect(classifyFailure(400, 131047)).toBe("permanent");
    expect(classifyFailure(400, undefined)).toBe("permanent");
  });
});

describe("FakeWhatsAppProvider", () => {
  it("records template and text sends with sequential ids", async () => {
    const provider = new FakeWhatsAppProvider();
    const template = await provider.sendTemplate({ to: "1", templateName: "droo_x", language: "ar", params: ["a"] });
    const text = await provider.sendText({ to: "1", body: "hello" });

    expect(template).toEqual({ ok: true, providerMessageId: "wamid.FAKE.1" });
    expect(text).toEqual({ ok: true, providerMessageId: "wamid.FAKE.2" });
    expect(provider.sent).toHaveLength(2);
    expect(provider.sent[0]).toMatchObject({ kind: "template", templateName: "droo_x", params: ["a"] });
    expect(provider.sent[1]).toMatchObject({ kind: "text", body: "hello" });
  });

  it("returns scripted results in order before the default success", async () => {
    const provider = new FakeWhatsAppProvider();
    provider.queueResults({ ok: false, errorCode: "500", failureKind: "retryable" });
    const first = await provider.sendText({ to: "1", body: "a" });
    const second = await provider.sendText({ to: "1", body: "b" });
    expect(first.ok).toBe(false);
    expect(second.ok).toBe(true);
  });

  it("rejects a template it was told to reject", async () => {
    const provider = new FakeWhatsAppProvider();
    provider.rejectTemplate("droo_x");
    const result = await provider.sendTemplate({ to: "1", templateName: "droo_x", language: "ar", params: [] });
    expect(result.failureKind).toBe("template_rejected");
    expect(provider.sent).toHaveLength(0);
  });

  it("verifies signatures with its configured secret", () => {
    const provider = new FakeWhatsAppProvider({ appSecret: "s3cret" });
    const body = "{}";
    expect(provider.verifyWebhookSignature(body, computeSignature(body, "s3cret"))).toBe(true);
    expect(provider.verifyWebhookSignature(body, "fake")).toBe(false);
  });
});
