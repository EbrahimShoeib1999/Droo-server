import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { PrismaService } from "../common/prisma.service.js";

/**
 * Minimal, production-safe job scheduling foundation.
 * A single 60s tick evaluates a registry of jobs; each job declares its own
 * interval. Every execution is persisted to PlatformJobRun (real history).
 * Jobs have genuine business value (trial expiration, stale session cleanup).
 */

export interface JobResult {
  processed: number;
}

interface JobDef {
  key: string;
  name: string;
  everySec: number;
  run: () => Promise<JobResult>;
}

export interface JobStatus {
  key: string;
  name: string;
  everySec: number;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: string | null;
  totalRuns: number;
}

@Injectable()
export class PlatformJobsService implements OnModuleInit {
  private readonly logger = new Logger("PlatformJobsService");
  private readonly enabled: Record<string, boolean> = {};
  private readonly lastRun: Record<string, number> = {};
  private readonly registry: JobDef[];

  constructor(private readonly prisma: PrismaService) {
    this.registry = [
      {
        key: "trial_expiration",
        name: "Trial Expiration Processing",
        everySec: 3600,
        run: async () => {
          const res = await this.prisma.trialClaim.updateMany({
            where: { status: "ACTIVE", expiresAt: { lt: new Date() } },
            data: { status: "EXPIRED" },
          });
          return { processed: res.count };
        },
      },
      {
        key: "stale_session_cleanup",
        name: "Stale Session Cleanup",
        everySec: 86400,
        run: async () => {
          const res = await this.prisma.refreshToken.deleteMany({
            where: { expiresAt: { lt: new Date() } },
          });
          return { processed: res.count };
        },
      },
    ];
    for (const j of this.registry) this.enabled[j.key] = true;
  }

  onModuleInit() {
    this.logger.log(`Platform jobs registered: ${this.registry.map((j) => j.key).join(", ")}`);
  }

  @Interval(60000)
  async tick() {
    const now = Date.now();
    for (const job of this.registry) {
      if (this.enabled[job.key] === false) continue;
      const last = this.lastRun[job.key] ?? 0;
      if (now - last >= job.everySec * 1000) {
        await this.execute(job, "SCHEDULER");
      }
    }
  }

  setEnabled(key: string, enabled: boolean): boolean {
    if (!(key in this.enabled)) return false;
    this.enabled[key] = enabled;
    return true;
  }

  isEnabled(key: string): boolean {
    return this.enabled[key] !== false;
  }

  async runNow(key: string, triggeredBy: string): Promise<JobResult | null> {
    const job = this.registry.find((j) => j.key === key);
    if (!job) return null;
    return this.execute(job, triggeredBy);
  }

  async listStatuses(): Promise<JobStatus[]> {
    const now = Date.now();
    return Promise.all(
      this.registry.map(async (job) => {
        const last = this.lastRun[job.key];
        const lastRun = await this.prisma.platformJobRun.findFirst({
          where: { jobKey: job.key },
          orderBy: { startedAt: "desc" },
          select: { status: true, startedAt: true },
        });
        const totalRuns = await this.prisma.platformJobRun.count({ where: { jobKey: job.key } });
        return {
          key: job.key,
          name: job.name,
          everySec: job.everySec,
          enabled: this.isEnabled(job.key),
          lastRunAt: lastRun?.startedAt?.toISOString() ?? null,
          nextRunAt: this.isEnabled(job.key) ? new Date(now + job.everySec * 1000).toISOString() : null,
          lastStatus: lastRun?.status ?? null,
          totalRuns,
        };
      }),
    );
  }

  async listRuns(jobKey?: string, limit = 50): Promise<unknown[]> {
    return this.prisma.platformJobRun.findMany({
      where: jobKey ? { jobKey } : {},
      take: Math.min(200, Math.max(1, limit)),
      orderBy: { startedAt: "desc" },
    });
  }

  private async execute(job: JobDef, triggeredBy: string): Promise<JobResult> {
    const started = Date.now();
    this.lastRun[job.key] = started;
    const run = await this.prisma.platformJobRun.create({
      data: { jobKey: job.key, jobName: job.name, status: "RUNNING", triggeredBy },
    });
    try {
      const result = await job.run();
      const finished = Date.now();
      await this.prisma.platformJobRun.update({
        where: { id: run.id },
        data: { status: "COMPLETED", finishedAt: new Date(finished), durationMs: finished - started },
      });
      this.logger.log(`Job ${job.key} completed: ${result.processed} processed`);
      return result;
    } catch (e) {
      const finished = Date.now();
      await this.prisma.platformJobRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          finishedAt: new Date(finished),
          durationMs: finished - started,
          errorMessage: e instanceof Error ? e.message : String(e),
        },
      });
      this.logger.error(`Job ${job.key} failed: ${String(e)}`);
      return { processed: 0 };
    }
  }
}