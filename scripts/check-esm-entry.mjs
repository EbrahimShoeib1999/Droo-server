#!/usr/bin/env node
/**
 * Post-build guard: proves the deployed entry point is a real ES module and
 * never loads ESM-only packages (e.g. @nestjs/core) through require().
 *
 * Runs automatically after `npm run build` (see package.json "build").
 * Exits non-zero on any violation so Vercel/CI fails the build instead of
 * shipping a CommonJS bundle that throws ERR_REQUIRE_ESM at runtime.
 *
 * No credentials, tokens or environment values are printed.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

const failures = [];
const pass = (msg) => console.log(`[esm-check] PASS  ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.error(`[esm-check] FAIL  ${msg}`);
};

function readJson(rel) {
  return JSON.parse(readFileSync(resolve(root, rel), "utf8"));
}

// 1) package.json must declare ESM.
const pkg = readJson("package.json");
if (pkg.type === "module") {
  pass('package.json "type" is "module"');
} else {
  fail(`package.json "type" must be "module" (found ${JSON.stringify(pkg.type)})`);
}

// 2) tsconfig must emit NodeNext ESM.
const tsconfig = readJson("tsconfig.json");
const co = tsconfig.compilerOptions ?? {};
if (co.module === "NodeNext" && co.moduleResolution === "NodeNext") {
  pass("tsconfig module/moduleResolution are NodeNext");
} else {
  fail(`tsconfig module/moduleResolution must be NodeNext (found ${co.module}/${co.moduleResolution})`);
}

// 3) Resolve the final runtime entry (default: dist/src/main.js).
const entryRel = "dist/src/main.js";
const entryAbs = resolve(root, entryRel);
if (!existsSync(entryAbs)) {
  fail(`entry not found: ${entryRel} (build did not produce it)`);
} else {
  const code = readFileSync(entryAbs, "utf8");

  // 3a) No require() of ESM-only packages anywhere in the entry.
  const requireCalls = code.match(/\brequire\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g) ?? [];
  const forbidden = requireCalls.filter((c) => /@nestjs\/core|@nestjs\/common|@nestjs\/platform/.test(c));
  if (forbidden.length === 0) {
    pass(`no require() of @nestjs/* in ${entryRel}`);
  } else {
    fail(`${entryRel} uses require() for ESM-only packages: ${forbidden.join(", ")}`);
  }

  // 3b) The entry must actually use ESM syntax.
  if (/^\s*import\s/m.test(code) || /^\s*export\s/m.test(code)) {
    pass(`${entryRel} uses ESM import/export syntax`);
  } else {
    fail(`${entryRel} has no ESM import/export — it is not an ES module`);
  }

  // 3c) No bare require() at all (belt and suspenders for a pure-ESM graph).
  if (requireCalls.length === 0) {
    pass(`${entryRel} contains no require() calls`);
  } else {
    fail(`${entryRel} contains ${requireCalls.length} require() call(s): ${requireCalls.join(", ")}`);
  }
}

if (failures.length > 0) {
  console.error(`\n[esm-check] ${failures.length} check(s) failed — refusing to ship a CommonJS entry.`);
  process.exit(1);
}

console.log("\n[esm-check] All checks passed — entry point is ESM and require-free.");