import { InMemoryWhatsAppStore } from "../testing/in-memory-whatsapp.store.js";
import type { WhatsAppConfig } from "../whatsapp.config.js";
import { JobFailure, WhatsAppJobService } from "./whatsapp-job.service.js";

function config(): WhatsAppConfig {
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
  };
}

describe("WhatsAppJobService", () => {
  it("backs off exponentially and stops at the ceiling", () => {
    const service = new WhatsAppJobService(new InMemoryWhatsAppStore(), config());
    expect(service.backoffMs(1)).toBe(30000);
    expect(service.backoffMs(2)).toBe(60000);
    expect(service.backoffMs(3)).toBe(120000);
    expect(service.backoffMs(10)).toBe(600000);
  });

  it("reschedules a retryable failure and reports it", async () => {
    const store = new InMemoryWhatsAppStore();
    const service = new WhatsAppJobService(store, config());
    const job = await store.createJob({ companyId: "co-1", kind: "send_text", payload: { to: "1" } });
    job.attempts = 1;

    const outcome = await service.handleFailure(job, { message: "boom", kind: "retryable" });

    expect(outcome).toBe("retried");
    const stored = store.jobs.find((entry) => entry.id === job.id)!;
    expect(stored.status).toBe("pending");
    expect(stored.lastError).toBe("boom");
    expect(stored.runAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("dead-letters a permanent failure immediately", async () => {
    const store = new InMemoryWhatsAppStore();
    const service = new WhatsAppJobService(store, config());
    const job = await store.createJob({ companyId: "co-1", kind: "send_text", payload: { to: "1" } });
    job.attempts = 1;

    expect(await service.handleFailure(job, { message: "nope", kind: "permanent" })).toBe("dead");
    expect(store.jobs[0].status).toBe("dead");
  });

  it("dead-letters once attempts are exhausted", async () => {
    const store = new InMemoryWhatsAppStore();
    const service = new WhatsAppJobService(store, config());
    const job = await store.createJob({ companyId: "co-1", kind: "send_text", payload: { to: "1" }, maxAttempts: 3 });
    job.attempts = 3;

    expect(await service.handleFailure(job, { message: "still failing", kind: "retryable" })).toBe("dead");
    expect(store.jobs[0].status).toBe("dead");
  });

  it("enqueues with the configured max attempts", async () => {
    const store = new InMemoryWhatsAppStore();
    const service = new WhatsAppJobService(store, config());
    const job = await service.enqueue({ companyId: "co-1", kind: "send_text", payload: { to: "1" } });
    expect(job.maxAttempts).toBe(3);
  });

  it("keeps JobFailure's kind on the error", () => {
    const failure = new JobFailure("x", "permanent");
    expect(failure.kind).toBe("permanent");
    expect(failure.message).toBe("x");
  });
});
