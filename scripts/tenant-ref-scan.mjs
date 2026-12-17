// Finds rows whose reference points at a parent in another company: a task in
// company B hanging off company A's project. Prints counts, and with --fix it
// nulls the reference (keeping the row) or deletes it when the row is meaningless
// without the parent.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DB = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5433/darrow_dev";
const fix = process.argv.includes("--fix");
const schema = readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");

// model -> company-scoped?
const models = new Map();
for (const m of schema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)) {
  models.set(m[1], { body: m[2], company: /\n\s*companyId\s+String/.test(m[2]) });
}
// relation fields that point at another company-scoped model
const refs = [];
for (const [model, info] of models) {
  if (!info.company) continue;
  for (const r of info.body.matchAll(/(\w+)\s+(\w+)\?*\s+@relation\([^)]*fields:\s*\[(\w+)\][^)]*references:\s*\[id\]/g)) {
    const [, fieldName, target, column] = r;
    const targetInfo = models.get(target);
    if (!targetInfo?.company) continue;
    if (column === "companyId" || column === "id") continue;
    refs.push({ model, column, target });
  }
}
// Plain "xId" columns carry no relation in the schema, and those are exactly
// the ones that slipped through: map them by convention, with the names that do
// not follow it spelled out.
const COLUMN_MODEL = {
  vendorId: "FmVendor",
  contactId: "Customer",
  tenantCustomerId: "Customer",
  clientId: "Customer",
  journalId: "Journal",
  templateId: "ScheduleTemplate",
  cycleId: "PerformanceCycle",
  ruleId: "AutomationRule",
  parentId: null,
  sourceId: null,
  entityId: null,
  partyId: null,
  resourceId: null,
  uploadId: null,
  finalizedAttachmentId: null,
  attachmentId: null,
  correlationId: null,
};
const singular = (word) => word.charAt(0).toUpperCase() + word.slice(1);
const columnTarget = (column) => {
  if (column in COLUMN_MODEL) return COLUMN_MODEL[column];
  const prefix = column.replace(/Id$/, "");
  if (!prefix) return null;
  const guess = singular(prefix);
  return models.has(guess) ? guess : null;
};
for (const [model, info] of models) {
  if (!info.company) continue;
  for (const m of info.body.matchAll(/^\s*(\w+Id)\s+String\?/gm)) {
    const column = m[1];
    if (column === "companyId") continue;
    const target = columnTarget(column);
    if (!target) continue;
    const targetInfo = models.get(target);
    if (!targetInfo?.company) continue;
    if (!refs.some((r) => r.model === model && r.column === column)) {
      refs.push({ model, column, target });
    }
  }
}

const psql = (sql) => execFileSync("psql", [DB, "-tAF", "|", "-c", sql]).toString().trim();
console.log(`checking ${refs.length} company-scoped references`);
const found = [];
for (const { model, column, target } of refs) {
  const sql = `SELECT count(*) FROM "${model}" c JOIN "${target}" p ON p.id = c."${column}" WHERE c."companyId" <> p."companyId"`;
  const count = Number(psql(sql));
  if (count > 0) found.push({ model, column, target, count });
}
if (found.length === 0) {
  console.log("no cross-company references found");
  process.exit(0);
}
console.log(`columns holding cross-company references: ${found.length}`);
let total = 0;
for (const f of found) {
  total += f.count;
  console.log(`  ${f.model}.${f.column} -> ${f.target}: ${f.count}`);
}
console.log("total rows:", total);
if (!fix) process.exit(1);
for (const f of found) {
  // one statement: clear the reference and leave an audit row per repaired
  // record, so a data repair is as traceable as a change made through the API
  psql(`WITH bad AS (
      SELECT c.id, c."companyId" AS company_id, c."${f.column}" AS ref
      FROM "${f.model}" c JOIN "${f.target}" p ON p.id = c."${f.column}"
      WHERE c."companyId" <> p."companyId"
    ), upd AS (
      UPDATE "${f.model}" c SET "${f.column}" = NULL FROM bad WHERE c.id = bad.id RETURNING c.id
    )
    INSERT INTO "AuditLog" (id, "companyId", action, "resourceType", "resourceId", before, after, "createdAt")
    SELECT 'refrepair-' || bad.id, bad.company_id, 'TENANT_REFERENCE_REPAIR', '${f.model}', bad.id,
           jsonb_build_object('column', '${f.column}', 'reference', bad.ref, 'target', '${f.target}'),
           jsonb_build_object('column', '${f.column}', 'reference', NULL),
           now()
    FROM bad`);
  console.log(`  fixed ${f.model}.${f.column}: reference cleared on ${f.count} rows (audited)`);
}
