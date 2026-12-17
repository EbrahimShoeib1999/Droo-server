// The ZATCA QR is a byte format, so it is checked byte by byte here: the five
// tags, the one-byte lengths, the two-decimal amounts, and the refusals.
// Run: npm run check:zatca-qr
import {
  decodeZatcaQr,
  encodeZatcaQr,
  verifyZatcaQr,
  zatcaTags,
  zatcaTimestamp,
} from "../dist/src/finance/zatca-qr.js";

const failures = [];
const check = (name, condition, detail) => {
  if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
};
const throws = (name, fn, fragment) => {
  try {
    fn();
    failures.push(`${name} — no error raised`);
  } catch (error) {
    const message = String(error?.message ?? error);
    if (fragment && !message.includes(fragment)) failures.push(`${name} — unexpected message: ${message}`);
  }
};

const input = {
  sellerName: "شركة رمال للتجارة",
  vatNumber: "300000000000003",
  issuedAt: new Date("2026-12-17T20:04:08.259Z"),
  totalWithVat: 115000,
  vatTotal: 15000,
};
const code = encodeZatcaQr(input);
const tags = decodeZatcaQr(code);

check("five tags", tags.length === 5, `got ${tags.length}`);
check("tag order 1..5", tags.map((t) => t.tag).join(",") === "1,2,3,4,5", tags.map((t) => t.tag).join(","));
check("tag 1 seller name", tags[0].value === input.sellerName, tags[0].value);
check("tag 2 VAT number", tags[1].value === "300000000000003", tags[1].value);
check("tag 3 timestamp", tags[2].value === "2026-12-17T20:04:08Z", tags[2].value);
check("tag 4 total with VAT", tags[3].value === "1150.00", tags[3].value);
check("tag 5 VAT total", tags[4].value === "150.00", tags[4].value);
check("base64", /^[A-Za-z0-9+/]+={0,2}$/.test(code), code);

// one length byte per value, counted in UTF-8 bytes (Arabic is two bytes a letter)
const bytes = Buffer.from(code, "base64");
let offset = 0;
let wellFormed = true;
for (const tag of tags) {
  if (bytes[offset] !== tag.tag) wellFormed = false;
  const length = bytes[offset + 1];
  const value = bytes.subarray(offset + 2, offset + 2 + length).toString("utf8");
  if (value !== tag.value) wellFormed = false;
  offset += 2 + length;
}
check("TLV lengths match the bytes", wellFormed && offset === bytes.length, `${offset} of ${bytes.length}`);

check("the same invoice gives the same code", encodeZatcaQr(input) === code);
check("verify accepts the stored code", verifyZatcaQr(code, input).valid);
check(
  "verify refuses a different total",
  !verifyZatcaQr(code, { ...input, totalWithVat: 115001 }).valid,
);
check(
  "verify refuses a different timestamp",
  !verifyZatcaQr(code, { ...input, issuedAt: new Date("2026-12-17T20:04:09.000Z") }).valid,
);
check("timestamp drops milliseconds", zatcaTimestamp(new Date("2026-02-21T12:13:57.999Z")) === "2026-02-21T12:13:57Z");
check("tags are readable without the helper", zatcaTags(input).length === 5);

throws("no seller name", () => encodeZatcaQr({ ...input, sellerName: "  " }), "Seller name");
throws("VAT number too short", () => encodeZatcaQr({ ...input, vatNumber: "30000000000000" }), "15 digits");
throws("VAT number not starting with 3", () => encodeZatcaQr({ ...input, vatNumber: "100000000000003" }), "15 digits");
throws("VAT number not ending with 3", () => encodeZatcaQr({ ...input, vatNumber: "300000000000004" }), "15 digits");
throws("a value longer than one length byte", () => encodeZatcaQr({ ...input, sellerName: "ا".repeat(200) }), "255 bytes");

if (failures.length > 0) {
  console.error("[zatca-qr] FAIL");
  for (const failure of failures) console.error("  -", failure);
  process.exit(1);
}
console.log("[zatca-qr] PASS — five tags, one length byte each, two-decimal amounts, refusals hold");
