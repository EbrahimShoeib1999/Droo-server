import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException } from "@nestjs/common";
import { createHash, createHmac } from "node:crypto";
import { Readable } from "node:stream";
import type { StorageAdapter, StorageFileResult } from "./storage.interface.js";
import { loadEnv } from "../config/env.js";

/**
 * S3-compatible object storage adapter (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces).
 * Uses Node's built-in crypto + fetch with AWS Signature V4 — zero extra SDK dependencies.
 */
@Injectable()
export class S3StorageAdapter implements StorageAdapter {
  private readonly logger = new Logger(S3StorageAdapter.name);
  private readonly bucket: string;
  private readonly region: string;
  private readonly endpoint: string;
  private readonly accessKey: string;
  private readonly secretKey: string;

  constructor() {
    const env = loadEnv();
    this.bucket = env.STORAGE_BUCKET ?? "";
    this.region = env.STORAGE_REGION || "auto";
    this.endpoint = (env.STORAGE_ENDPOINT ?? "").replace(/\/+$/, "");
    this.accessKey = env.STORAGE_ACCESS_KEY ?? "";
    this.secretKey = env.STORAGE_SECRET_KEY ?? "";

    if (!this.bucket || !this.endpoint || !this.accessKey || !this.secretKey) {
      this.logger.warn(
        "S3StorageAdapter selected but STORAGE_BUCKET/STORAGE_ENDPOINT/STORAGE_ACCESS_KEY/STORAGE_SECRET_KEY are incomplete",
      );
    }
  }

  private assertConfigured(): void {
    if (!this.bucket || !this.endpoint || !this.accessKey || !this.secretKey) {
      throw new InternalServerErrorException("Object storage is not configured");
    }
  }

  /**
   * Safely normalize an object-storage key.
   *
   * Rejects (BadRequestException) any key that could escape the intended prefix
   * or address an absolute/ambiguous path:
   * - non-string / empty
   * - invalid percent-encoding
   * - null bytes or backslashes
   * - absolute paths (leading "/")
   * - empty, "." or ".." segments (traversal, repeated slashes)
   *
   * Legitimate nested keys (e.g. "crm/c1/file.txt") are preserved. Decoding is
   * performed first so encoded traversal ("%2e%2e") is caught as well.
   */
  private normalizeKey(key: string): string {
    if (typeof key !== "string" || key.length === 0) {
      throw new BadRequestException("Invalid storage key");
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(key);
    } catch {
      throw new BadRequestException("Invalid storage key encoding");
    }
    if (decoded.includes("\0") || decoded.includes("\\")) {
      throw new BadRequestException("Invalid storage key");
    }
    if (decoded.startsWith("/")) {
      throw new BadRequestException("Absolute storage keys are not allowed");
    }
    const segments = decoded.split("/");
    const safe: string[] = [];
    for (const segment of segments) {
      if (segment === "" || segment === "." || segment === "..") {
        throw new BadRequestException("Invalid storage key segment");
      }
      safe.push(segment);
    }
    return safe.join("/");
  }

  private buildUrl(key: string): URL {
    const cleanKey = this.normalizeKey(key)
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    return new URL(`${this.endpoint}/${encodeURIComponent(this.bucket)}/${cleanKey}`);
  }

  private signHeaders(
    method: string,
    url: URL,
    payloadHash: string,
    extraHeaders: Record<string, string> = {},
  ): Record<string, string> {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const service = "s3";

    const headers: Record<string, string> = {
      host: url.host,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      ...extraHeaders,
    };

    const sortedKeys = Object.keys(headers)
      .map((k) => k.toLowerCase())
      .sort();
    const canonicalHeaders = sortedKeys
      .map((k) => {
        const origKey = Object.keys(headers).find((h) => h.toLowerCase() === k)!;
        return `${k}:${headers[origKey].trim()}\n`;
      })
      .join("");
    const signedHeaders = sortedKeys.join(";");

    const canonicalRequest = [
      method,
      url.pathname,
      url.search ? url.search.slice(1) : "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const scope = `${dateStamp}/${this.region}/${service}/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      createHash("sha256").update(canonicalRequest).digest("hex"),
    ].join("\n");

    const kDate = createHmac("sha256", `AWS4${this.secretKey}`).update(dateStamp).digest();
    const kRegion = createHmac("sha256", kDate).update(this.region).digest();
    const kService = createHmac("sha256", kRegion).update(service).digest();
    const kSigning = createHmac("sha256", kService).update("aws4_request").digest();
    const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

    headers.Authorization = `AWS4-HMAC-SHA256 Credential=${this.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return headers;
  }

  async saveFile(key: string, buffer: Buffer, mimeType?: string): Promise<StorageFileResult> {
    this.assertConfigured();
    const url = this.buildUrl(key);
    const payloadHash = createHash("sha256").update(buffer).digest("hex");
    const extra: Record<string, string> = {};
    if (mimeType) extra["content-type"] = mimeType;
    const headers = this.signHeaders("PUT", url, payloadHash, extra);

    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: new Uint8Array(buffer),
    });
    if (!res.ok) {
      throw new InternalServerErrorException(`Storage upload failed (${res.status})`);
    }
    return { key: this.normalizeKey(key), sizeBytes: buffer.length };
  }

  async getFileBuffer(key: string): Promise<Buffer> {
    this.assertConfigured();
    const url = this.buildUrl(key);
    const payloadHash = createHash("sha256").update("").digest("hex");
    const headers = this.signHeaders("GET", url, payloadHash);
    const res = await fetch(url, { method: "GET", headers });
    if (res.status === 404) throw new NotFoundException(`File not found: ${key}`);
    if (!res.ok) throw new InternalServerErrorException(`Storage read failed (${res.status})`);
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }

  async getFileStream(key: string): Promise<NodeJS.ReadableStream> {
    const buffer = await this.getFileBuffer(key);
    return Readable.from(buffer);
  }

  async deleteFile(key: string): Promise<void> {
    this.assertConfigured();
    const url = this.buildUrl(key);
    const payloadHash = createHash("sha256").update("").digest("hex");
    const headers = this.signHeaders("DELETE", url, payloadHash);
    const res = await fetch(url, { method: "DELETE", headers });
    if (!res.ok && res.status !== 404) {
      throw new InternalServerErrorException(`Storage delete failed (${res.status})`);
    }
  }

  async fileExists(key: string): Promise<boolean> {
    this.assertConfigured();
    const url = this.buildUrl(key);
    const payloadHash = createHash("sha256").update("").digest("hex");
    const headers = this.signHeaders("HEAD", url, payloadHash);
    const res = await fetch(url, { method: "HEAD", headers });
    return res.ok;
  }
}
