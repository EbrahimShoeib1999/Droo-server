/**
 * Retail posting — the end-to-end proof that the shelf and the books agree.
 *
 * It drives the real HTTP API of a running server (no mocks) and reads the
 * database for the numbers the screens never show: what the inventory account
 * holds after each step. The scenario is the one the money review measured,
 * with the same shape:
 *
 *   receive 10 at 75.00  →  sell 3  →  return 1  →  count finds one missing
 *
 * and the two promises it has to prove:
 *
 *   1. the inventory account equals the physical quantity × 75.00, exactly;
 *   2. the inventory account is never negative, at any moment.
 *
 * It also proves the drawer posts (opening cash, and the over/short at close)
 * and that a transfer keeps the shop's total whole while the goods are on the
 * road, because both were silent before.
 *
 * Usage (server running on a freshly seeded database):
 *   node scripts/verify-retail-posting.mjs
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";

const BASE = process.env.API_URL ?? "http://127.0.0.1:3999/api/v1";
const EMAIL = process.env.DROO_DEMO_EMAIL ?? "demo.owner@droo.local";
const PASSWORD = process.env.DROO_DEMO_PASSWORD ?? "Demo!Pass#2026";

// @prisma/client does not read .env itself
try {
  for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
} catch {
  // no .env: the environment carries DATABASE_URL
}

const prisma = new PrismaClient();
let token = null;
let companyId = null;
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

/** What the ledger says one account holds, from posted entries only. */
async function ledgerBalance(accountId) {
  const items = await prisma.journalItem.findMany({
    where: { accountId, entry: { status: "POSTED", companyId } },
    select: { debit: true, credit: true },
  });
  return items.reduce((sum, item) => sum + item.debit - item.credit, 0);
}

/** The running balance of one account, entry by entry, in the order they posted. */
async function ledgerWalk(accountId) {
  const items = await prisma.journalItem.findMany({
    where: { accountId, entry: { status: "POSTED", companyId } },
    select: { debit: true, credit: true, entry: { select: { createdAt: true, journalNumber: true, reference: true } } },
    orderBy: { entry: { createdAt: "asc" } },
  });
  let running = 0;
  let lowest = 0;
  for (const item of items) {
    running += item.debit - item.credit;
    if (running < lowest) lowest = running;
  }
  return { running, lowest, count: items.length };
}

async function balanceOf(warehouseId, variantId) {
  const row = await prisma.retailStockBalance.findUnique({
    where: { warehouseId_variantId: { warehouseId, variantId } },
  });
  return row?.quantity ?? 0;
}

async function accountIdOf(code) {
  const account = await prisma.account.findFirst({
    where: { companyId, code, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!account) throw new Error(`دليل الحسابات مفيهوش حساب ${code}`);
  return account.id;
}

async function main() {
  // 1. sign in, and learn which tenant this session belongs to
  const login = await api("POST", "/auth/login", { email: EMAIL, password: PASSWORD });
  token = login.accessToken;
  if (!token) throw new Error("login returned no access token");
  const user = await prisma.user.findFirst({ where: { email: EMAIL }, select: { id: true } });
  const membership = await prisma.companyMembership.findFirst({ where: { userId: user.id }, select: { companyId: true } });
  companyId = membership?.companyId;
  if (!companyId) throw new Error("the signed-in user has no company");
  console.log(`[posting] signed in as ${EMAIL} on company ${companyId}`);

  const inventoryAccount = await accountIdOf("1300");
  const cashAccount = await accountIdOf("1110");
  const shrinkageAccount = await accountIdOf("5400");
  const cashShortAccount = await accountIdOf("6900");
  const openingAccount = await accountIdOf("3400");

  // 2. the retail module has to be on the tenant's plan before any screen opens
  let warehouses;
  try {
    warehouses = await api("GET", "/retail/warehouses");
  } catch (error) {
    if (!/403/.test(String(error.message))) throw error;
    const platformEmail = process.env.DROO_PLATFORM_EMAIL;
    const platformPassword = process.env.DROO_PLATFORM_PASSWORD;
    if (!platformEmail || !platformPassword) throw error;
    const saved = token;
    token = (await api("POST", "/auth/login", { email: platformEmail, password: platformPassword })).accessToken;
    // STARTER does not carry retail: the tenant has to be on a plan that does
    await api("PATCH", `/platform/companies/${companyId}/plan`, { planCode: "ENTERPRISE" });
    await api("POST", `/platform/company-modules/${companyId}/retail/enable`, { isEnabled: true });
    token = saved;
    console.log("[posting] retail module enabled on this tenant's plan");
    warehouses = await api("GET", "/retail/warehouses");
  }
  const warehouse =
    warehouses.find((row) => row.isDefault) ??
    (await api("POST", "/retail/warehouses", { name: "معرض الرياض", code: "SHOWROOM", isDefault: true }));

  const stamp = Date.now().toString().slice(-6);
  const product = await api("POST", "/retail/products", {
    name: "منتج قياس الترحيل",
    nameAr: "منتج قياس الترحيل",
    category: "قياس",
    variants: [
      { size: "M", color: "أسود", barcode: `POST-M-BK-${stamp}`, salePrice: 10_000, purchasePrice: 0 },
    ],
  });
  const variant = product.variants[0];
  console.log(`[posting] variant ${variant.barcode} (cost starts at 0, the receipt sets it)`);

  const inventoryBefore = await ledgerBalance(inventoryAccount);

  // 3. ten pieces arrive at 75.00 = 750.00
  const received = await api("POST", "/retail/stock/receipts", {
    warehouseId: warehouse.id,
    lines: [{ variantId: variant.id, quantity: 10, unitCost: 7_500 }],
    note: "فاتورة مورّد قياس",
  });
  check("الرصيد بعد الاستلام", await balanceOf(warehouse.id, variant.id), 10);

  const receiptMovement = await prisma.retailStockMovement.findFirst({
    where: { companyId, variantId: variant.id, kind: "RECEIPT" },
    orderBy: { occurredAt: "desc" },
  });
  check("حركة الاستلام اترحلت لقيد", Boolean(receiptMovement?.journalEntryId), true);
  check("قيمة الاستلام في الدفاتر (١٠ × ٧٥)", (await ledgerBalance(inventoryAccount)) - inventoryBefore, 75_000);
  check("سعر شراء الصنف بقى ٧٥", (await prisma.retailVariant.findUnique({ where: { id: variant.id } })).purchasePrice, 7_500);

  // 4. the drawer opens with 1,000.00 and the books have to see it
  const cashBeforeShift = await ledgerBalance(cashAccount);
  const openingBefore = await ledgerBalance(openingAccount);
  const shift = await api("POST", "/retail/shifts", { warehouseId: warehouse.id, openingCash: 100_000 });
  check("نقد الافتتاح دخل الصندوق", (await ledgerBalance(cashAccount)) - cashBeforeShift, 100_000);
  // equity is a credit balance: debit minus credit is negative by 100,000 here
  check("مقابله أرصدة افتتاحية (دائن)", (await ledgerBalance(openingAccount)) - openingBefore, -100_000);
  check("الوردية شايلة رقم قيد الافتتاح", Boolean(shift.openingJournalEntryId), true);

  // 5. sell three: cost of goods 3 × 75 = 225.00
  const sale = await api("POST", "/retail/sales", {
    lines: [{ variantId: variant.id, quantity: 3 }],
    cashPaid: 50_000,
  });
  check("الرصيد بعد بيع ٣", await balanceOf(warehouse.id, variant.id), 7);
  check("المخزون في الدفاتر بعد البيع (٧٥٠ − ٢٢٥)", (await ledgerBalance(inventoryAccount)) - inventoryBefore, 52_500);

  // 6. one piece comes back: cost back on the shelf
  const returned = await api("POST", `/retail/sales/${sale.id}/returns`, {
    lines: [{ saleLineId: sale.lines[0].id, quantity: 1 }],
    reason: "المقاس مش مناسب",
    refundMethod: "cash",
  });
  check("الرصيد بعد المرتجع", await balanceOf(warehouse.id, variant.id), 8);
  check("المخزون في الدفاتر بعد المرتجع", (await ledgerBalance(inventoryAccount)) - inventoryBefore, 60_000);

  // 7. the count finds one piece missing
  const count = await api("POST", "/retail/counts", { warehouseId: warehouse.id, note: "جرد قياس الترحيل" });
  await api("POST", `/retail/counts/${count.id}/lines`, {
    lines: [{ variantId: variant.id, countedQty: 7 }],
  });
  await api("POST", `/retail/counts/${count.id}/apply`);

  const physical = await balanceOf(warehouse.id, variant.id);
  check("الرصيد بعد الجرد (٨ − ١)", physical, 7);

  const countMovement = await prisma.retailStockMovement.findFirst({
    where: { companyId, variantId: variant.id, kind: "COUNT" },
    orderBy: { occurredAt: "desc" },
  });
  check("حركة الجرد اترحلت لقيد", Boolean(countMovement?.journalEntryId), true);
  check("تكلفة حركة الجرد = سعر الشراء", countMovement?.unitCost, 7_500);

  const ledgerInventory = (await ledgerBalance(inventoryAccount)) - inventoryBefore;
  check("المخزون في الدفاتر = الكمية الفعلية × ٧٥", ledgerInventory, physical * 7_500);
  check("قيمة العجز في الدفاتر (١ × ٧٥)", (await ledgerBalance(shrinkageAccount)), 7_500);

  // 8. no inventory account ever went negative
  const walk = await ledgerWalk(inventoryAccount);
  check("أقل رصيد وصله حساب المخزون", walk.lowest, 0);
  check("حساب المخزون مش بالسالب في أي لحظة", walk.lowest >= 0, true);

  // 9. the drawer closes short by 10.00, with a reason
  const summary = await api("GET", `/retail/shifts/${shift.id}`);
  const cashBeforeClose = await ledgerBalance(cashAccount);
  const shortBefore = await ledgerBalance(cashShortAccount);
  const closed = await api("POST", `/retail/shifts/${shift.id}/close`, {
    closingCash: summary.expectedCash - 1_000,
    note: "فرق في العد",
  });
  check("الفرق عند الإغلاق", closed.difference, -1_000);
  check("العجز دخل مصروفًا", (await ledgerBalance(cashShortAccount)) - shortBefore, 1_000);
  check("الصندوق نقص بقيمة العجز", (await ledgerBalance(cashAccount)) - cashBeforeClose, -1_000);
  check("الوردية شايلة رقم قيد الفرق", Boolean(closed.differenceJournalEntryId), true);
  const cashLedger = await ledgerBalance(cashAccount);
  const drawer = await prisma.retailShift.findUnique({ where: { id: shift.id } });
  check("الصندوق في الدفاتر = الدرج بعد الإغلاق", cashLedger - cashBeforeShift, drawer.closingCash);

  // 10. a transfer to a second warehouse: the shop's total stays whole
  const second = await api("POST", "/retail/warehouses", { name: "مخزن التحويل", code: `TR-${stamp}` });
  const transfer = await api("POST", "/retail/transfers", {
    fromWarehouseId: warehouse.id,
    toWarehouseId: second.id,
    lines: [{ variantId: variant.id, quantity: 4 }],
    note: "تحويل قياس",
  });
  await api("POST", `/retail/transfers/${transfer.id}/send`);

  const sourceAfterSend = await balanceOf(warehouse.id, variant.id);
  const balancesAfterSend = await api("GET", `/retail/stock/balances?warehouseId=${warehouse.id}`);
  const sourceRow = balancesAfterSend.find((row) => row.variantId === variant.id);
  const inTransitRows = await api("GET", "/retail/stock/in-transit");
  const inTransitForVariant = inTransitRows
    .filter((row) => row.variantId === variant.id)
    .reduce((sum, row) => sum + row.quantity, 0);

  check("المخزن المُرسِل نزل بـ٤", sourceAfterSend, 3);
  check("البضاعة في الطريق ظاهرة على الرصيد", sourceRow?.inTransit, 4);
  check("في الطريق في شاشة المخزون", inTransitForVariant, 4);
  check("إجمالي المخزون ما نزلش (٣ + ٤)", sourceAfterSend + inTransitForVariant, 7);

  const transferMovements = await prisma.retailStockMovement.findMany({
    where: { companyId, refType: "transfer", refId: transfer.id },
  });
  check("حركات التحويل من غير قيود", transferMovements.map((row) => row.journalEntryId ?? null), [null]);

  const inventoryBeforeReceive = await ledgerBalance(inventoryAccount);
  await api("POST", `/retail/transfers/${transfer.id}/receive`);
  check("المخزن المستقبِل بقى فيه ٤", await balanceOf(second.id, variant.id), 4);
  check("التحويل ما غيّرش قيمة المخزون", (await ledgerBalance(inventoryAccount)) - inventoryBeforeReceive, 0);

  const inTransitAfter = await api("GET", "/retail/stock/in-transit");
  check("مفيش حاجة في الطريق بعد الاستلام", inTransitAfter.filter((row) => row.variantId === variant.id).length, 0);

  // 11. the invariant again, now across two warehouses
  const totalPhysical = (await balanceOf(warehouse.id, variant.id)) + (await balanceOf(second.id, variant.id));
  const finalLedger = (await ledgerBalance(inventoryAccount)) - inventoryBefore;
  check("إجمالي الكمية الفعلية", totalPhysical, 7);
  check("المخزون في الدفاتر = الإجمالي × ٧٥", finalLedger, totalPhysical * 7_500);
  check("حساب المخزون لسه مش بالسالب", (await ledgerWalk(inventoryAccount)).lowest >= 0, true);

  const failed = checks.filter((row) => !row.ok);
  console.log(`\n[posting] ${checks.length - failed.length}/${checks.length} checks passed`);
  if (failed.length > 0) {
    console.log(`[posting] FAILED: ${failed.map((row) => row.label).join(" | ")}`);
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(`[posting] error: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
