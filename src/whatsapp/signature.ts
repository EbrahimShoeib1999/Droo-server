import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta Cloud API signs every webhook POST with HMAC-SHA256 over the raw request
 * body, keyed by the app secret, sent as `X-Hub-Signature-256: sha256=<hex>`.
 * Verification is constant-time and never throws on malformed input.
 */
export function computeSignature(rawBody: Buffer | string, appSecret: string): string {
  const raw = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  return `sha256=${createHmac("sha256", appSecret).update(raw).digest("hex")}`;
}

export function verifySignature(
  rawBody: Buffer | string | undefined,
  signatureHeader: string | undefined,
  appSecret: string | undefined,
): boolean {
  if (!appSecret) return false;
  if (!rawBody || rawBody.length === 0) return false;
  if (!signatureHeader) return false;

  const provided = signatureHeader.trim();
  if (!/^sha256=[0-9a-f]{64}$/i.test(provided)) return false;

  const expected = computeSignature(rawBody, appSecret);
  const providedBuf = Buffer.from(provided.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expected.toLowerCase(), "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(providedBuf, expectedBuf);
}

/** Constant-time string compare for the GET subscription handshake. */
export function safeEqual(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
