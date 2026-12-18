import { computeSignature, safeEqual, verifySignature } from "./signature.js";

describe("WhatsApp webhook signature verification", () => {
  const secret = "app-secret-for-tests";
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "waba-1" }] });

  it("accepts a signature computed over the exact raw body", () => {
    expect(verifySignature(body, computeSignature(body, secret), secret)).toBe(true);
  });

  it("accepts a Buffer raw body", () => {
    const buffer = Buffer.from(body, "utf8");
    expect(verifySignature(buffer, computeSignature(buffer, secret), secret)).toBe(true);
  });

  it("rejects a body that changed after signing", () => {
    const signature = computeSignature(body, secret);
    const tampered = body.replace("waba-1", "waba-2");
    expect(verifySignature(tampered, signature, secret)).toBe(false);
  });

  it("rejects a signature made with another secret", () => {
    expect(verifySignature(body, computeSignature(body, "other-secret"), secret)).toBe(false);
  });

  it("rejects missing, empty and malformed headers", () => {
    expect(verifySignature(body, undefined, secret)).toBe(false);
    expect(verifySignature(body, "", secret)).toBe(false);
    expect(verifySignature(body, "sha256=nothex", secret)).toBe(false);
    expect(verifySignature(body, "md5=abc", secret)).toBe(false);
  });

  it("rejects everything when no app secret is configured", () => {
    expect(verifySignature(body, computeSignature(body, secret), undefined)).toBe(false);
  });

  it("rejects an empty raw body", () => {
    expect(verifySignature("", computeSignature("", secret), secret)).toBe(false);
    expect(verifySignature(undefined, computeSignature(body, secret), secret)).toBe(false);
  });

  it("compares subscription tokens without short-circuiting on length", () => {
    expect(safeEqual("token", "token")).toBe(true);
    expect(safeEqual("token", "token2")).toBe(false);
    expect(safeEqual(undefined, "token")).toBe(false);
    expect(safeEqual("token", undefined)).toBe(false);
  });
});
