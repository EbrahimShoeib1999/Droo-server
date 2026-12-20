#!/usr/bin/env node
/**
 * The platform owner's whole job, on the real API, with a real account.
 *
 *   create a company -> enable a module -> put it on a subscription ->
 *   the company issues an invoice the platform can see -> suspend it ->
 *   the tenant is locked out but can still read why -> bring it back
 *
 * Every step prints PASS or FAIL with the evidence a reviewer can check: the
 * company id, the module key, the subscription status, the invoice number, and
 * the tenant's own status code at each point.
 *
 * Runs against a local API only. It needs a platform owner (the runner seeds one
 * from PLATFORM_ADMIN_EMAIL/PASSWORD and passes the same values here) and a
 * password for the tenant owner it creates. Nothing is deployed and nothing is
 * touched outside the database this API points at; the company it creates is
 * archived at the end and its id is printed so the database can be dropped.
 */
import assert from "node:assert/strict";

const API = process.env.DROO_TEST_API ?? "http://127.0.0.1:3999/api/v1";
const PLATFORM_EMAIL = process.env.DROO_PLATFORM_EMAIL;
const PLATFORM_PASSWORD = process.env.DROO_PLATFORM_PASSWORD;

const results = [];
const stamp = Date.now();
const OWNER = {
  email: `flow-owner-${stamp}@example.test`,
  password: `FlowOwner${stamp}!`,
  name: "مالك شركة الفلو",
};
const COMPANY_NAME = `شركة فلو صاحب المنصة ${stamp}`;
const COMPANY_CODE = `flow-${stamp}`;

async function call(path, { token, method = "GET", body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text: text.slice(0, 240) };
}

async function signIn(email, password) {
  const res = await call("/auth/login", { method: "POST", body: { email, password } });
  assert.equal(res.status, 200, `sign in ${email}: ${res.status} ${res.text}`);
  return res.json.data.accessToken;
}

async function step(name, run) {
  try {
    const evidence = await run();
    results.push({ name, ok: true, evidence });
    console.log(`PASS  ${name.padEnd(42)} ${evidence}`);
    return evidence;
  } catch (error) {
    results.push({ name, ok: false, evidence: error.message });
    console.log(`FAIL  ${name.padEnd(42)} ${error.message}`);
    return null;
  }
}

const rowsOf = (json) => {
  const payload = json?.data ?? json;
  if (Array.isArray(payload)) return payload;
  return payload?.items ?? payload?.data ?? payload?.rows ?? [];
};

async function main() {
  assert.ok(PLATFORM_EMAIL && PLATFORM_PASSWORD, "set DROO_PLATFORM_EMAIL / DROO_PLATFORM_PASSWORD (the runner does)");
  const platform = await signIn(PLATFORM_EMAIL, PLATFORM_PASSWORD);
  console.log(`platform owner: ${PLATFORM_EMAIL}\n`);

  const company = await step("1. create a company (platform API)", async () => {
    const res = await call("/platform/companies", {
      token: platform,
      method: "POST",
      body: {
        name: COMPANY_NAME,
        code: COMPANY_CODE,
        planCode: "STARTER",
        defaultCurrency: "SAR",
        ownerEmail: OWNER.email,
        ownerName: OWNER.name,
        ownerPassword: OWNER.password,
        trialDays: 0,
      },
    });
    assert.equal(res.status, 201, `${res.status} ${res.text}`);
    const data = res.json.data;
    assert.ok(data.id, "the platform returns the new company id");
    assert.equal(data.status, "ACTIVE", `a company created with trialDays 0 is ACTIVE, got ${data.status}`);
    return `id=${data.id} status=${data.status} plan=${data.plan?.code ?? "STARTER"}`;
  });
  if (!company) throw new Error("without a company the rest of the journey cannot run");
  const companyId = company.match(/id=([^\s]+)/)[1];

  const tenant = await signIn(OWNER.email, OWNER.password);

  await step("2. the tenant can already work", async () => {
    const res = await call("/tasks", { token: tenant });
    assert.equal(res.status, 200, `GET /tasks as the new owner: ${res.status} ${res.text}`);
    return `GET /tasks -> ${res.status}`;
  });

  await step("3. enable a module for this company", async () => {
    const before = await call(`/platform/company-modules/${companyId}`, { token: platform });
    assert.equal(before.status, 200, `read company modules: ${before.status} ${before.text}`);
    const res = await call(`/platform/company-modules/${companyId}/chat/enable`, {
      token: platform,
      method: "POST",
      body: { isEnabled: true },
    });
    assert.ok([200, 201].includes(res.status), `enable chat: ${res.status} ${res.text}`);
    const after = await call(`/platform/company-modules/${companyId}`, { token: platform });
    const modules = rowsOf(after.json);
    const chat = modules.find((row) => (row.moduleKey ?? row.key) === "chat");
    assert.ok(chat, "the module list now contains chat");
    assert.equal(chat.isEnabled ?? chat.enabled, true, "chat is enabled");
    return `chat enabled (modules listed: ${modules.length})`;
  });

  await step("4. put the company on a subscription", async () => {
    const res = await call(`/platform/subscriptions/${companyId}`, {
      token: platform,
      method: "PUT",
      body: { status: "ACTIVE", billingInterval: "MONTHLY", reason: "flow proof" },
    });
    assert.equal(res.status, 200, `change subscription: ${res.status} ${res.text}`);
    const data = res.json.data;
    assert.equal(data.status, "ACTIVE", `subscription is ACTIVE, got ${data.status}`);
    return `subscription ${data.status} · plan ${data.plan?.code ?? "?"}`;
  });

  await step("4a. upgrade STARTER -> PRO and the plan's modules follow", async () => {
    const plans = await call("/platform/plans", { token: platform });
    assert.equal(plans.status, 200, `list plans: ${plans.status} ${plans.text}`);
    const rows = rowsOf(plans.json);
    const pro = rows.find((row) => row.code === "PRO");
    assert.ok(pro, `a PRO plan exists (codes: ${rows.map((row) => row.code).join(",")})`);

    const accessOf = async (key) => {
      const res = await call(`/platform/companies/${companyId}/effective-access`, { token: platform });
      assert.equal(res.status, 200, `effective access: ${res.status} ${res.text}`);
      return rowsOf(res.json).find((row) => row.moduleKey === key);
    };

    const facilitiesBefore = await accessOf("facilities");
    assert.ok(facilitiesBefore, "facilities appears in the effective access list");
    assert.equal(facilitiesBefore.allowed, false, `facilities is closed on STARTER, got ${JSON.stringify(facilitiesBefore)}`);
    assert.equal(facilitiesBefore.reason, "PLAN_NOT_INCLUDED", `and says why: ${facilitiesBefore.reason}`);

    const upgraded = await call(`/platform/companies/${companyId}/plan`, {
      token: platform,
      method: "PATCH",
      body: { planCode: pro.code, reason: "flow proof: upgrade" },
    });
    assert.equal(upgraded.status, 200, `upgrade plan: ${upgraded.status} ${upgraded.text}`);

    const facilitiesAfter = await accessOf("facilities");
    assert.equal(facilitiesAfter.allowed, true, `facilities opens on PRO, got ${JSON.stringify(facilitiesAfter)}`);

    // What PRO still does not include stays closed: the upgrade is not "everything".
    const retail = await accessOf("retail");
    assert.equal(retail.allowed, false, `retail stays closed on PRO, got ${JSON.stringify(retail)}`);
    assert.equal(retail.reason, "PLAN_NOT_INCLUDED", `and says why: ${retail.reason}`);
    return `facilities PLAN_NOT_INCLUDED -> allowed · retail still ${retail.reason} · plan PRO`;
  });

  const invoice = await step("5. the company creates an invoice", async () => {
    const customer = await call("/crm/customers", {
      token: tenant,
      method: "POST",
      body: { fullName: `عميل الفلو ${stamp}`, phone: "0500000000", type: "INDIVIDUAL" },
    });
    assert.ok([200, 201].includes(customer.status), `create customer: ${customer.status} ${customer.text}`);
    const customerId = (customer.json.data ?? customer.json).id;

    const created = await call("/finance/invoices", {
      token: tenant,
      method: "POST",
      body: {
        companyId,
        customerId,
        currency: "SAR",
        items: [{ description: "خدمة اختبار الفلو", quantity: 1, unitPrice: 100000, taxRate: 15 }],
      },
    });
    assert.ok([200, 201].includes(created.status), `create invoice: ${created.status} ${created.text}`);
    const inv = created.json.data ?? created.json;
    assert.ok(inv.id, "the invoice exists and carries an id");
    assert.equal(Number(inv.grandTotal), 115000, `1000.00 + 15% = 1150.00 in minor units, got ${inv.grandTotal}`);
    // The number is assigned when the invoice is issued, so a draft has none yet.
    return `invoice id=${inv.id} status=${inv.status} total=${inv.grandTotal} number=${inv.invoiceNumber ?? "(assigned on issue)"}`;
  });

  await step("6. the platform sees that invoice", async () => {
    const res = await call(`/platform/invoices?limit=100`, { token: platform });
    assert.equal(res.status, 200, `list platform invoices: ${res.status} ${res.text}`);
    const rows = rowsOf(res.json);
    const mine = rows.find((row) => row.companyId === companyId);
    assert.ok(mine, `an invoice for ${companyId} is listed (${rows.length} rows)`);
    const id = invoice ? invoice.match(/id=([^\s]+)/)[1] : null;
    if (id) assert.equal(mine.id, id, "the platform lists the same invoice id");
    return `invoice ${mine.invoiceNumber ?? "(draft, no number yet)"} · ${mine.status} · ${mine.grandTotal}`;
  });

  await step("7. suspend the company", async () => {
    const res = await call(`/platform/companies/${companyId}/status`, {
      token: platform,
      method: "PATCH",
      body: { status: "SUSPENDED" },
    });
    assert.equal(res.status, 200, `suspend: ${res.status} ${res.text}`);
    assert.equal(res.json.data.status, "SUSPENDED", "the company is SUSPENDED");
    return `company ${res.json.data.status}`;
  });

  await step("8. the tenant is locked out, and told why", async () => {
    const blocked = await call("/tasks", { token: tenant });
    assert.equal(blocked.status, 403, `GET /tasks while suspended: ${blocked.status}`);
    const code = blocked.json?.message?.code ?? blocked.json?.code;
    assert.equal(code, "COMPANY_SUSPENDED", `the refusal names the reason, got ${code}`);

    const notices = await call("/notifications", { token: tenant });
    assert.equal(notices.status, 200, `the suspended tenant still reads /notifications: ${notices.status}`);
    const rows = rowsOf(notices.json);
    const notice = rows.find((row) => row.params?.reason === "COMPANY_SUSPENDED" || String(row.title).includes("إيقاف"));
    assert.ok(notice, `the suspension notice is there (${rows.length} rows)`);
    return `/tasks 403 ${code} · notice «${notice.title}»`;
  });

  await step("9. bring the company back", async () => {
    const res = await call(`/platform/companies/${companyId}/status`, {
      token: platform,
      method: "PATCH",
      body: { status: "ACTIVE" },
    });
    assert.equal(res.status, 200, `reactivate: ${res.status} ${res.text}`);
    const working = await call("/tasks", { token: tenant });
    assert.equal(working.status, 200, `GET /tasks after reactivation: ${working.status}`);
    return `company ACTIVE · GET /tasks ${working.status}`;
  });

  await step("10. archive the proof company (cleanup)", async () => {
    const res = await call(`/platform/companies/${companyId}/status`, {
      token: platform,
      method: "PATCH",
      body: { status: "ARCHIVED" },
    });
    assert.equal(res.status, 200, `archive: ${res.status} ${res.text}`);
    return `company ${res.json.data.status} · id=${companyId}`;
  });

  const failed = results.filter((row) => !row.ok);
  console.log(`\n${results.length - failed.length}/${results.length} steps passed`);
  console.log(`company id for cleanup: ${companyId}`);
  if (failed.length > 0) {
    console.log(`failed: ${failed.map((row) => row.name).join(" · ")}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`FLOW ABORTED: ${error.message}`);
  process.exitCode = 1;
});
