/**
 * The stock count, exercised as an action: open a sheet, write what is on the
 * shelf, apply it, and read the balance the system now holds.
 *
 * The sheet is the one path where a person types a quantity, so it is also the
 * one path that could quietly break the rule that stock comes from movements.
 */
const API = process.env.API_URL ?? "http://127.0.0.1:3001/api/v1";

async function api(path, { method = "GET", body, token } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} → ${response.status} ${text.slice(0, 300)}`);
  const payload = text ? JSON.parse(text) : null;
  return payload?.data ?? payload;
}

async function main() {
  const login = await api("/auth/login", { method: "POST", body: { email: "demo.owner@droo.local", password: process.env.DROO_DEMO_PASSWORD ?? "Demo!Pass#2026" } });
  const token = login.accessToken;
  const warehouses = await api("/retail/warehouses", { token });
  const warehouse = warehouses.find((row) => row.isDefault) ?? warehouses[0];

  const balances = await api(`/retail/stock/balances?warehouseId=${warehouse.id}`, { token });
  const target = balances[0];
  const before = target.quantity;
  console.log(`[count] ${target.variant.product.name} — النظام بيقول ${before}`);

  const count = await api("/retail/counts", { method: "POST", token, body: { warehouseId: warehouse.id, note: "جرد أسبوعي" } });
  console.log(`[count] ورقة ${count.code} فيها ${count.lines.length} سطر`);

  const counted = before - 2;
  await api(`/retail/counts/${count.id}/lines`, {
    method: "POST",
    token,
    body: { lines: [{ variantId: target.variantId, countedQty: counted }] },
  });
  await api(`/retail/counts/${count.id}/apply`, { method: "POST", token });

  const after = (await api(`/retail/stock/balances?warehouseId=${warehouse.id}`, { token })).find(
    (row) => row.variantId === target.variantId,
  );
  const movements = await api(`/retail/stock/movements?warehouseId=${warehouse.id}&variantId=${target.variantId}`, { token });
  const countMovement = movements.find((row) => row.kind === "COUNT");

  console.log(`[count] بعد التطبيق: ${after.quantity} (متوقع ${counted})`);
  console.log(`[count] حركة الجرد: ${countMovement?.quantity} من نوع ${countMovement?.kind}`);
  console.log(
    after.quantity === counted && countMovement?.quantity === -2
      ? "[count] PASS — الجرد عدّل الرصيد عن طريق حركة مسجلة"
      : "[count] FAIL",
  );
}

main().catch((error) => {
  console.error(`[count] failed: ${error.message}`);
  process.exitCode = 1;
});
