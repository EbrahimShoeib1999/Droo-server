import { BadRequestException } from "@nestjs/common";

/**
 * ZATCA (Saudi Zakat, Tax and Customs Authority) e-invoicing QR.
 *
 * The QR is Base64 over a TLV list of five tags, each value UTF-8, each length
 * one byte:
 *   1 seller name, 2 seller VAT number, 3 issue timestamp (ISO 8601, e.g.
 *   2022-02-21T12:13:57Z), 4 invoice total including VAT, 5 VAT total.
 * Tags 6-9 belong to the phase-2 integration and are not produced here.
 *
 * Amounts are printed with two decimals, which is what ZATCA reads back; the
 * stored invoice keeps integer minor units, so the QR is generated from the
 * stored row and never from what a screen happens to display.
 */
export interface ZatcaQrInput {
  sellerName: string;
  vatNumber: string;
  issuedAt: Date;
  /** Invoice total including VAT, in minor units (halalas). */
  totalWithVat: number;
  /** VAT total, in minor units (halalas). */
  vatTotal: number;
}

export interface ZatcaQrTag {
  tag: number;
  value: string;
}

/** 15 digits, starting and ending with 3, is the Saudi VAT registration shape. */
const SAUDI_VAT_NUMBER = /^3\d{13}3$/;

/** A Saudi commercial register is 10 digits. */
const SAUDI_COMMERCIAL_REGISTER = /^\d{10}$/;

export function isSaudiVatNumber(value: string | null | undefined): boolean {
  return SAUDI_VAT_NUMBER.test((value ?? "").trim());
}

export function assertSaudiVatNumber(value: string | null | undefined, label = "VAT number"): string {
  const vat = (value ?? "").trim();
  if (!vat) {
    throw new BadRequestException(`${label} is required before a tax invoice can be issued`);
  }
  if (!SAUDI_VAT_NUMBER.test(vat)) {
    throw new BadRequestException(
      `${label} must be 15 digits, starting and ending with 3 (ZATCA format)`,
    );
  }
  return vat;
}

/**
 * ZATCA requires the seller's registration on the invoice. The commercial
 * register is the usual one; a Baladi (municipal) licence is accepted in its
 * place, so any non-empty registration passes, and a digits-only value has to
 * be the 10-digit commercial register.
 */
export function assertSellerRegistration(
  value: string | null | undefined,
  label = "Commercial register",
): string {
  const registration = (value ?? "").trim();
  if (!registration) {
    throw new BadRequestException(
      `${label} (or a Baladi licence number) is required before a tax invoice can be issued`,
    );
  }
  if (/^\d+$/.test(registration) && !SAUDI_COMMERCIAL_REGISTER.test(registration)) {
    throw new BadRequestException(`${label} must be 10 digits`);
  }
  return registration;
}

/** ISO 8601 with a Z suffix and whole seconds: 2022-02-21T12:13:57Z. */
export function zatcaTimestamp(date: Date): string {
  return `${date.toISOString().slice(0, 19)}Z`;
}

/** Minor units to the two-decimal amount the QR carries: 115000 -> "1150.00". */
export function zatcaAmount(minorUnits: number): string {
  return (minorUnits / 100).toFixed(2);
}

function tlv(tag: number, value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > 255) {
    throw new BadRequestException(`ZATCA QR tag ${tag} is longer than 255 bytes`);
  }
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

/** The five tag values in order, as they will be written into the QR. */
export function zatcaTags(input: ZatcaQrInput): ZatcaQrTag[] {
  const sellerName = (input.sellerName ?? "").trim();
  if (!sellerName) {
    throw new BadRequestException("Seller name is required before a tax invoice can be issued");
  }
  return [
    { tag: 1, value: sellerName },
    { tag: 2, value: assertSaudiVatNumber(input.vatNumber, "Seller VAT number") },
    { tag: 3, value: zatcaTimestamp(input.issuedAt) },
    { tag: 4, value: zatcaAmount(input.totalWithVat) },
    { tag: 5, value: zatcaAmount(input.vatTotal) },
  ];
}

export function encodeZatcaQr(input: ZatcaQrInput): string {
  return Buffer.concat(zatcaTags(input).map((t) => tlv(t.tag, t.value))).toString("base64");
}

/** Read a stored QR back, so an inspector (or a test) can see what it says. */
export function decodeZatcaQr(base64: string): ZatcaQrTag[] {
  const bytes = Buffer.from((base64 ?? "").trim(), "base64");
  const tags: ZatcaQrTag[] = [];
  let offset = 0;
  while (offset + 2 <= bytes.length) {
    const tag = bytes[offset];
    const length = bytes[offset + 1];
    const start = offset + 2;
    const end = start + length;
    if (end > bytes.length) break;
    tags.push({ tag, value: bytes.subarray(start, end).toString("utf8") });
    offset = end;
  }
  return tags;
}

/**
 * Re-generate the QR from the stored invoice and compare it with the stored
 * string. Same fields in, same string out: that is what makes the code on the
 * paper checkable against the record.
 */
export function verifyZatcaQr(
  stored: string,
  input: ZatcaQrInput,
): { valid: boolean; tags: ZatcaQrTag[] } {
  return { valid: encodeZatcaQr(input) === (stored ?? "").trim(), tags: decodeZatcaQr(stored) };
}
