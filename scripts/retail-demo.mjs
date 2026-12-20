/**
 * A believable retail demo for the screenshots: a clean catalogue of a small
 * clothing shop, stocked and open for business.
 *
 * It clears what earlier runs left behind (this is the demo database, not a
 * tenant's) and then writes real products with real Arabic names — the barcode
 * carries the identifier, never the name on the shelf.
 */
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";

const API = process.env.API_URL ?? "http://127.0.0.1:3001/api/v1";
const COMPANY_ID = "cmp-demo-sa";
const EMAIL = "demo.owner@droo.local";
const PASSWORD = process.env.DROO_DEMO_PASSWORD ?? "Demo!Pass#2026";

try {
  for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
} catch {
  // environment carries DATABASE_URL
}

const prisma = new PrismaClient();

async function api(path, { method = "GET", body, token } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} → ${response.status} ${text.slice(0, 200)}`);
  const payload = text ? JSON.parse(text) : null;
  return payload?.data ?? payload;
}

const CATALOGUE = [
  {
    name: "قميص كتان كلاسيك",
    category: "قمصان",
    price: 24_900,
    cost: 14_000,
    variants: [
      { size: "L", color: "أزرق", barcode: "6221001001" },
      { size: "M", color: "أزرق", barcode: "6221001002" },
      { size: "L", color: "أبيض", barcode: "6221001003" },
    ],
  },
  {
    name: "بنطلون قماش سليم فيت",
    category: "بناطيل",
    price: 39_900,
    cost: 24_500,
    variants: [
      { size: "32", color: "كحلي", barcode: "6221002001" },
      { size: "34", color: "كحلي", barcode: "6221002002" },
    ],
  },
  {
    name: "جاكيت شتوي مبطن",
    category: "جاكيتات",
    price: 89_000,
    cost: 55_000,
    variants: [
      { size: "L", color: "أسود", barcode: "6221003001" },
      { size: "XL", color: "أسود", barcode: "6221003002" },
    ],
  },
  {
    name: "تيشيرت قطن أساسي",
    category: "تيشيرتات",
    price: 9_900,
    cost: 5_200,
    variants: [
      { size: "M", color: "رمادي", barcode: "6221004001" },
      { size: "L", color: "رمادي", barcode: "6221004002" },
      { size: "L", color: "أسود", barcode: "6221004003" },
    ],
  },
  {
    name: "حزام جلد طبيعي",
    category: "إكسسوارات",
    price: 14_900,
    cost: 8_000,
    variants: [{ size: "مقاس واحد", color: "بني", barcode: "6221005001" }],
  },
];

async function main() {
  // 1. clear the demo tenant's retail data, children first
  await prisma.$transaction([
    prisma.retailReturnLine.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailReturn.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailSaleLine.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailSale.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailShift.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailStockCountLine.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailStockCount.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailTransferLine.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailTransfer.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailStockMovement.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailStockBalance.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailVariant.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.retailProduct.deleteMany({ where: { companyId: COMPANY_ID } }),
    prisma.documentSequence.deleteMany({ where: { companyId: COMPANY_ID, type: { startsWith: "retail_" } } }),
  ]);
  console.log("[demo] cleared the previous retail rows");

  const login = await api("/auth/login", { method: "POST", body: { email: EMAIL, password: PASSWORD } });
  const token = login.accessToken;

  const warehouses = await api("/retail/warehouses", { token });
  let warehouse = warehouses.find((row) => row.isDefault) ?? warehouses[0];
  if (!warehouse) {
    warehouse = await api("/retail/warehouses", { method: "POST", token, body: { name: "معرض الرياض", code: "SHOWROOM", isDefault: true } });
  }
  let second = (await api("/retail/warehouses", { token })).find((row) => row.id !== warehouse.id);
  if (!second) {
    second = await api("/retail/warehouses", { method: "POST", token, body: { name: "فرع جدة", code: "JEDDAH" } });
  }

  for (const item of CATALOGUE) {
    const product = await api("/retail/products", {
      method: "POST",
      token,
      body: {
        name: item.name,
        nameAr: item.name,
        category: item.category,
        variants: item.variants.map((variant) => ({
          size: variant.size,
          color: variant.color,
          barcode: variant.barcode,
          salePrice: item.price,
          purchasePrice: item.cost,
        })),
      },
    });
    await api("/retail/stock/receipts", {
      method: "POST",
      token,
      body: {
        warehouseId: warehouse.id,
        lines: product.variants.map((variant) => ({ variantId: variant.id, quantity: 12, unitCost: item.cost })),
        note: "تشكيلة الموسم",
      },
    });
    console.log(`[demo] ${item.name} — ${product.variants.length} مقاس، ١٢ لكل واحد`);
  }

  if (second) {
    const products = await api("/retail/products", { token });
    const first = products.find((row) => row.name === "جاكيت شتوي مبطن");
    if (first) {
      const transfer = await api("/retail/transfers", {
        method: "POST",
        token,
        body: {
          fromWarehouseId: warehouse.id,
          toWarehouseId: second.id,
          lines: first.variants.map((variant) => ({ variantId: variant.id, quantity: 3 })),
          note: "توزيع على الفرع التاني",
        },
      });
      await api(`/retail/transfers/${transfer.id}/send`, { method: "POST", token });
      await api(`/retail/transfers/${transfer.id}/receive`, { method: "POST", token });
      console.log(`[demo] transfer ${transfer.code} sent and received`);
    }
  }

  await api("/retail/shifts", { method: "POST", token, body: { warehouseId: warehouse.id, openingCash: 50_000 } });
  console.log("[demo] shift opened with 500.00");
}

main()
  .catch((error) => {
    console.error(`[demo] failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
