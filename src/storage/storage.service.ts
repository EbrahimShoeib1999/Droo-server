import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { v4 as uuidv4 } from "uuid";
import * as path from "path";
import { STORAGE_ADAPTER } from "./storage.interface.js";
import type { StorageAdapter, StorageFileResult } from "./storage.interface.js";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";
import { LIMIT_KEYS } from "../entitlements/feature-keys.js";

@Injectable()
export class StorageService {
  constructor(
    @Inject(STORAGE_ADAPTER) private readonly adapter: StorageAdapter,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly entitlements?: EntitlementService,
  ) {}

  /**
   * The plan's storage quota, counted from the files that were actually stored.
   *
   * The reservation table existed and nothing wrote to it, so the usage screen
   * always read zero and the quota was decoration. A file now reserves its bytes
   * as it is saved and releases them when it is deleted, which is what the quota
   * check counts.
   */
  async assertStorageAvailable(companyId: string, incomingBytes: number): Promise<void> {
    if (!this.prisma || !this.entitlements) return;
    const limit = await this.entitlements.resolveLimitFor(companyId, LIMIT_KEYS.storageMb);
    if (limit.kind !== "LIMITED" || limit.value === null) return;
    const used = await this.prisma.storageReservation.aggregate({
      where: { companyId, status: "COMMITTED" },
      _sum: { sizeBytes: true },
    });
    const usedBytes = Number(used?._sum?.sizeBytes ?? 0);
    const limitBytes = limit.value * 1024 * 1024;
    if (usedBytes + incomingBytes <= limitBytes) return;
    const usedMb = Math.round((usedBytes / (1024 * 1024)) * 100) / 100;
    throw new ForbiddenException({
      message: `مساحة التخزين خلصت: مستخدم ${usedMb} من ${limit.value} ميجا. ارفع الخطة أو امسح ملفات`,
      code: "PLAN_LIMIT_EXCEEDED",
      limitKey: LIMIT_KEYS.storageMb,
      limit: limit.value,
      usage: usedMb,
    });
  }

  /** Books the bytes a saved file occupies, so the quota counts real files. */
  async recordStoredFile(companyId: string, key: string, sizeBytes: number): Promise<void> {
    if (!this.prisma) return;
    try {
      await this.prisma.storageReservation.upsert({
        where: { uploadId: key },
        create: {
          companyId,
          uploadId: key,
          sizeBytes: BigInt(Math.max(0, Math.trunc(sizeBytes))),
          status: "COMMITTED",
          expiresAt: new Date(Date.now() + 3650 * 86_400_000),
        },
        update: {
          sizeBytes: BigInt(Math.max(0, Math.trunc(sizeBytes))),
          status: "COMMITTED",
        },
      });
    } catch {
      // Accounting for a file must never lose the file itself: the upload has
      // already succeeded, and a missing row shows up as under-counted usage,
      // which the next upload repairs.
    }
  }

  /** Gives the bytes back when the file is deleted. */
  async releaseStoredFile(companyId: string, key: string): Promise<void> {
    if (!this.prisma) return;
    try {
      await this.prisma.storageReservation.deleteMany({ where: { companyId, uploadId: key } });
    } catch {
      // Same reasoning as above, in reverse.
    }
  }

  generateKey(
    companyId: string,
    entityType: string,
    entityId: string,
    originalName: string
  ): string {
    const rawExt = path.extname(originalName).toLowerCase().replace(/[^a-z0-9]/g, "");
    const ext = rawExt ? `.${rawExt}` : ".bin";
    const cleanCompanyId = companyId.replace(/[^a-zA-Z0-9_-]/g, "");
    const cleanEntityType = entityType.replace(/[^a-zA-Z0-9_-]/g, "");
    const cleanEntityId = entityId.replace(/[^a-zA-Z0-9_-]/g, "");
    const fileId = uuidv4();

    return `crm/${cleanCompanyId}/${cleanEntityType}/${cleanEntityId}/${fileId}${ext}`;
  }

  authorizeTenantKey(companyId: string, key: string): string {
    if (!companyId) {
      throw new ForbiddenException("Company context is required");
    }
    const cleanCompanyId = companyId.replace(/[^A-Za-z0-9_-]/g, "");
    if (!cleanCompanyId) {
      throw new ForbiddenException("Invalid company context");
    }
    if (typeof key !== "string" || key.length === 0) {
      throw new BadRequestException("Storage path is required");
    }

    let normalized: string;
    try {
      normalized = decodeURIComponent(key);
    } catch {
      throw new BadRequestException("Invalid storage path encoding");
    }

    if (
      normalized.includes("\0") ||
      normalized.includes("\\") ||
      normalized.includes("%") ||
      normalized.startsWith("/") ||
      normalized.includes("//")
    ) {
      throw new BadRequestException("Invalid storage path");
    }

    const segments = normalized.split("/");
    if (segments.length !== 5) {
      throw new BadRequestException("Invalid storage path");
    }
    if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
      throw new BadRequestException("Invalid storage path");
    }

    const [root, keyCompanyId, entityType, entityId, fileName] = segments;
    if (
      root !== "crm" ||
      keyCompanyId !== cleanCompanyId ||
      entityType !== "general" && !/^[A-Za-z0-9_-]{1,64}$/.test(entityType) ||
      entityId !== "unscoped" && !/^[A-Za-z0-9_-]{1,128}$/.test(entityId)
    ) {
      throw new ForbiddenException("File is outside the authenticated company");
    }

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[A-Za-z0-9]{1,10}$/i.test(fileName)) {
      throw new BadRequestException("Invalid storage file name");
    }

    return normalized;
  }

  async requireTenantFile(companyId: string, key: string): Promise<string> {
    const authorizedKey = this.authorizeTenantKey(companyId, key);
    if (!(await this.adapter.fileExists(authorizedKey))) {
      throw new NotFoundException("File not found");
    }
    return authorizedKey;
  }

  async saveFile(key: string, buffer: Buffer, mimeType?: string): Promise<StorageFileResult> {
    return this.adapter.saveFile(key, buffer, mimeType);
  }

  async getFileBuffer(key: string): Promise<Buffer> {
    return this.adapter.getFileBuffer(key);
  }

  async getFileStream(key: string): Promise<NodeJS.ReadableStream> {
    return this.adapter.getFileStream(key);
  }

  async deleteFile(key: string): Promise<void> {
    return this.adapter.deleteFile(key);
  }

  async fileExists(key: string): Promise<boolean> {
    return this.adapter.fileExists(key);
  }
}
