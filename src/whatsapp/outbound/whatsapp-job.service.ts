import { Inject, Injectable, Logger } from "@nestjs/common";
import { WHATSAPP_CONFIG, type WhatsAppConfig } from "../whatsapp.config.js";
import { WHATSAPP_STORE, type CreateJobInput, type WhatsAppStore } from "../store/whatsapp-store.interface.js";
import type { WhatsAppJobRecord } from "../whatsapp.types.js";

/** A job failure the runner can classify: retry later, or give up now. */
export class JobFailure extends Error {
  constructor(
    message: string,
    readonly kind: "retryable" | "permanent",
  ) {
    super(message);
    this.name = "JobFailure";
  }
}

/**
 * Postgres-backed outbound queue (the project has no Redis/BullMQ, by decision).
 *
 * - one row per pending send, claimed with a conditional update so two workers
 *   cannot take the same job;
 * - exponential backoff between attempts;
 * - a dead-letter state instead of infinite retries;
 * - stuck `processing` rows are reclaimed, so a crashed worker does not park a
 *   message forever.
 */
@Injectable()
export class WhatsAppJobService {
  private readonly logger = new Logger(WhatsAppJobService.name);

  constructor(
    @Inject(WHATSAPP_STORE) private readonly store: WhatsAppStore,
    @Inject(WHATSAPP_CONFIG) private readonly config: WhatsAppConfig,
  ) {}

  async enqueue(input: CreateJobInput): Promise<WhatsAppJobRecord> {
    return this.store.createJob({ ...input, maxAttempts: input.maxAttempts ?? this.config.maxAttempts });
  }

  /** 30s, 60s, 2m, 4m ... capped, computed from the attempt number already taken. */
  backoffMs(attempts: number): number {
    const exponent = Math.max(attempts - 1, 0);
    const delay = this.config.backoffBaseMs * 2 ** exponent;
    return Math.min(delay, this.config.backoffMaxMs);
  }

  /**
   * Records the failure and decides the next state. Returns what happened so the
   * caller can write a failed message row only when the job is truly dead.
   */
  async handleFailure(
    job: WhatsAppJobRecord,
    failure: { message: string; kind: "retryable" | "permanent" },
  ): Promise<"retried" | "dead"> {
    const exhausted = job.attempts >= job.maxAttempts;
    if (failure.kind === "permanent" || exhausted) {
      await this.store.deadLetterJob(job.id, failure.message);
      this.logger.warn(`Job ${job.id} (${job.kind}) dead after ${job.attempts} attempt(s): ${failure.message}`);
      return "dead";
    }
    const runAt = new Date(Date.now() + this.backoffMs(job.attempts));
    await this.store.rescheduleJob(job.id, runAt, failure.message);
    return "retried";
  }
}
