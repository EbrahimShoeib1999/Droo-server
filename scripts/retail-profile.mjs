/**
 * Retail profile — the acceptance run for the retail module.
 *
 * It drives the real HTTP API of a running server (no mocks, no service calls):
 * a product with a size and a colour, a receipt of ten pieces, a shift opened
 * with 500.00, a sale of three, a return of one, and a close. After each step
 * it reads the database to prove the three things the module promises:
 *
 *   1. selling three pieces lowers the stock by exactly three;
 *   2. the entry the sale posted is balanced, and its cost of goods is the
 *      purchase price of the pieces that left;
 *   3. the closing drawer equals opening + cash sales − cash refunds.
 *
 * Usage (server already running, database seeded with `db:seed` + `seed:demo`):
 *   node scripts/retail-profile.mjs [baseUrl]
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://127.0.0.1:3001/api/v1";
const EMAIL = "demo.owner@droo.local";
const PASSWORD = "Demo!Pass#2026";
const COMPANY_ID = "cmp-demo-sa";

// .env is read here because @prisma/client does not load it itself
try {
  for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
} catch {
  // no .env: the environment is expected to carry DATABASE_URL
}

const prisma = new PrismaClient();
let token = null;
const checks = [];

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  checks.push({ label, actual, expected, ok });
  console.log(`${ok ? "✔" : "✘"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (المتوقع ${JSON.stringify(expected)})`}`);
  return ok;
}

async function api(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text };
  }
  if (!response.ok) {
    const message = payload?.message ?? payload?.error ?? text;
    throw new Error(`${method} ${path} → ${response.status}: ${typeof message === "string" ? message : JSON.stringify(message)}`);
  }
  return payload?.data ?? payload;
}

async function main() {
  // 1. sign in as the demo owner
  const login = await api("POST", "/auth/login", { email: EMAIL, password: PASSWORD });
  token = login.accessToken;
  if (!token) throw new Error("login returned no access token");
  console.log(`[profile] signed in as ${EMAIL}`);

  // 2. the module gate: retail must be reachable on this tenant's plan
  const warehouses = await api("GET", "/retail/warehouses");
  const warehouse =
    warehouses.find((row) => row.isDefault) ??
    (await api("POST", "/retail/warehouses", { name: "معرض الرياض", code: "SHOWROOM", isDefault: true }));
  console.log(`[profile] warehouse ${warehouse.name} (${warehouse.code})`);

  // 3. a product with one size and one colour, cost 60.00, price 100.00
  const stamp = Date.now().toString().slice(-6);
  const product = await api("POST", "/retail/products", {
    name: "قميص كتان كلاسيك",
    nameAr: "قميص كتان كلاسيك",
    category: "قمصان",
    variants: [
      { size: "L", color: "أزرق", barcode: `TS-L-BL-${stamp}`, salePrice: 10_000, purchasePrice: 6_000 },
    ],
  });
  const variant = product.variants[0];
  console.log(`[profile] product ${product.name} / variant ${variant.size} ${variant.color} barcode ${variant.barcode}`);

  // 4. ten pieces arrive from the supplier
  await api("POST", "/retail/stock/receipts", {
    warehouseId: warehouse.id,
    lines: [{ variantId: variant.id, quantity: 10, unitCost: 6_000 }],
    note: "فاتورة مورّد أولى",
  });
  // the till shows the total before the money is taken, so the barcode lookup
  // has to answer with the tax rate the sale will carry
  const scanned = await api("GET", `/retail/variants/by-barcode/${encodeURIComponent(variant.barcode)}`);
  check("الباركود بيرجّع نسبة الضريبة للكاشير", scanned.taxRate, 150_000);

  const afterReceipt = await balanceOf(warehouse.id, variant.id);
  check("الرصيد بعد استلام ١٠", afterReceipt, 10);

  // 5. the drawer opens with 500.00 (a shift left open by an earlier run is
  // closed at what it should hold, so the profile can run again)
  const openShift = await api("GET", "/retail/shifts/current");
  if (openShift?.shift) {
    await api("POST", `/retail/shifts/${openShift.shift.id}/close`, { closingCash: openShift.expectedCash });
    console.log("[profile] closed a shift left open by an earlier run");
  }
  const shift = await api("POST", "/retail/shifts", { warehouseId: warehouse.id, openingCash: 50_000 });
  console.log(`[profile] shift opened with ${shift.openingCash} minor units`);

  // 6. sell three: 3 × 100.00 = 300.00 + 15% VAT = 345.00, paid 350.00 cash
  const sale = await api("POST", "/retail/sales", {
    lines: [{ variantId: variant.id, quantity: 3 }],
    cashPaid: 35_000,
  });
  console.log(`[profile] sale ${sale.number} total ${sale.total} cash ${sale.cashPaid} change ${sale.changeDue}`);
  check("إجمالي الفاتورة (٣ × ١٠٠ + ١٥٪)", sale.total, 34_500);
  check("الباقي للعميل", sale.changeDue, 500);

  const afterSale = await balanceOf(warehouse.id, variant.id);
  check("الرصيد بعد بيع ٣ (١٠ − ٣)", afterSale, 7);

  const soldMovement = await prisma.retailStockMovement.findFirst({
    where: { companyId: COMPANY_ID, refType: "sale", refId: sale.id },
  });
  check("حركة البيع مسجلة بكمية سالبة", soldMovement?.quantity, -3);
  check("تكلفة الحركة = سعر الشراء", soldMovement?.unitCost, 6_000);

  // 7. the entry the sale posted must balance, and carry the cost of goods
  const entry = await prisma.journalEntry.findUnique({
    where: { id: sale.journalEntryId },
    include: { items: { include: { account: true } } },
  });
  const debit = entry.items.reduce((sum, item) => sum + item.debit, 0);
  const credit = entry.items.reduce((sum, item) => sum + item.credit, 0);
  check("القيد مدين = دائن", debit === credit && debit > 0, true);
  check("إجمالي المدين", debit, 34_500 + 18_000); // النقدية ٣٤٥٠٠ + تكلفة المبيعات ٣ × ٦٠٠٠
  const cogsLine = entry.items.find((item) => /تكلفة/.test(item.description));
  check("تكلفة المبيعات في القيد = ٣ × ٦٠", cogsLine?.debit, 18_000);

  // 8. one piece comes back, cash refund
  const returned = await api("POST", `/retail/sales/${sale.id}/returns`, {
    lines: [{ saleLineId: sale.lines[0].id, quantity: 1 }],
    reason: "المقاس ضيق",
    refundMethod: "cash",
  });
  console.log(`[profile] return ${returned.number} refund ${returned.cashRefund}`);
  check("قيمة المرتجع (١٠٠ + ١٥٪)", returned.cashRefund, 11_500);

  const afterReturn = await balanceOf(warehouse.id, variant.id);
  check("الرصيد بعد إرجاع ١ (٧ + ١)", afterReturn, 8);

  const returnEntry = await prisma.journalEntry.findUnique({
    where: { id: returned.journalEntryId },
    include: { items: true },
  });
  const returnDebit = returnEntry.items.reduce((sum, item) => sum + item.debit, 0);
  const returnCredit = returnEntry.items.reduce((sum, item) => sum + item.credit, 0);
  check("قيد المرتجع مدين = دائن", returnDebit === returnCredit && returnDebit > 0, true);

  // 12. no negative stock: a sale of more than is there is refused
  const before = await balanceOf(warehouse.id, variant.id);
  let refused = null;
  try {
    await api("POST", "/retail/sales", { lines: [{ variantId: variant.id, quantity: before + 1 }], cashPaid: 10_000_000 });
  } catch (error) {
    refused = String(error.message);
  }
  check("البيع بأكثر من المتاح مرفوض", Boolean(refused && /الكمية المتاحة/.test(refused)), true);
  if (refused) console.log(`[profile] refused with: ${refused}`);
  check("الرصيد لم يتغير بعد الرفض", await balanceOf(warehouse.id, variant.id), before);

  // 9. close: opening + cash sales − cash refunds = 500 + 340 − 115 = 725
  const summary = await api("GET", `/retail/shifts/${shift.id}`);
  check("الكاش المتوقع في الدرج", summary.expectedCash, 50_000 + 34_500 - 11_500);

  const closed = await api("POST", `/retail/shifts/${shift.id}/close`, {
    closingCash: summary.expectedCash,
  });
  check("الفرق عند الإغلاق", closed.difference, 0);
  check(
    "الكاش الختامي = افتتاحي + نقدي − مرتجع",
    closed.closingCash,
    shift.openingCash + 34_500 - 11_500,
  );

  // 10. the receipt the 80 mm slip prints
  const receipt = await api("GET", `/retail/sales/${sale.id}/receipt`);
  check("الفاتورة فيها سطر واحد", receipt.lines.length, 1);
  check("اسم البائع على الفاتورة موجود", Boolean(receipt.seller.name), true);

  // 11. stock is the sum of its movements, always
  const movements = await prisma.retailStockMovement.findMany({
    where: { companyId: COMPANY_ID, warehouseId: warehouse.id, variantId: variant.id },
  });
  const sum = movements.reduce((total, row) => total + row.quantity, 0);
  check("مجموع الحركات = الرصيد", sum, afterReturn);

  const failed = checks.filter((row) => !row.ok);
  console.log(`\n[profile] ${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length > 0) {
    console.log(`[profile] FAILED: ${failed.map((row) => row.label).join(" | ")}`);
    process.exitCode = 1;
  }
}

async function balanceOf(warehouseId, variantId) {
  const row = await prisma.retailStockBalance.findUnique({
    where: { warehouseId_variantId: { warehouseId, variantId } },
  });
  return row?.quantity ?? 0;
}

main()
  .catch((error) => {
    console.error(`[profile] error: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
