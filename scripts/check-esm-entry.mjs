#!/usr/bin/env node
/**
 * Post-build guard: proves the deployed entry point is a real ES module and
 * never loads ESM-only packages (e.g. @nestjs/core) through require().
 *
 * Runs automatically after `npm run build` (see package.json "build").
 * Exits non-zero on any violation so Vercel/CI fails the build instead of
 * shipping a CommonJS bundle that throws ERR_REQUIRE_ESM at runtime.
 *
 * Two independent concerns are checked:
 *  1. Entrypoint static-import architecture — api/index.ts must not statically
 *     import or re-export from the repository's compiled dist/ directory.
 *     A dynamic import() with a non-literal path keeps dist/src/main.js as a
 *     separate ESM file loaded at runtime (ESM all the way down) and prevents
 *     Vercel's esbuild from CommonJS-converting the NestJS graph.
 *  2. Generated runtime module format — dist/src/main.js must be ESM and must
 *     not require() ESM-only NestJS packages. A passing entrypoint check is
 *     NOT treated as proof that dist/src/main.js is ESM-compatible.
 *
 * No credentials, tokens or environment values are printed.
 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as ts from "typescript";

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

// ---------------------------------------------------------------------------
// 1) package.json must declare ESM.
// ---------------------------------------------------------------------------
function checkPackageType() {
  const pkg = readJson("package.json");
  if (pkg.type === "module") {
    pass('package.json "type" is "module"');
  } else {
    fail(`package.json "type" must be "module" (found ${JSON.stringify(pkg.type)})`);
  }
}

// ---------------------------------------------------------------------------
// 2) tsconfig must emit NodeNext ESM.
// ---------------------------------------------------------------------------
function checkTsconfig() {
  const tsconfig = readJson("tsconfig.json");
  const co = tsconfig.compilerOptions ?? {};
  if (co.module === "NodeNext" && co.moduleResolution === "NodeNext") {
    pass("tsconfig module/moduleResolution are NodeNext");
  } else {
    fail(`tsconfig module/moduleResolution must be NodeNext (found ${co.module}/${co.moduleResolution})`);
  }
}

// ---------------------------------------------------------------------------
// Helpers for the static-dist-import guard (TypeScript compiler API).
// ---------------------------------------------------------------------------

/**
 * Returns the string literal text of a module specifier when the node is a
 * static ImportDeclaration or ExportDeclaration, otherwise undefined.
 * Dynamic `import()` calls are CallExpression nodes and are intentionally
 * not matched here — they are not static imports.
 */
function getStaticModuleSpecifier(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return specifierText(node.moduleSpecifier);
  }
  return undefined;
}

function specifierText(spec) {
  if (!spec) return undefined;
  if (ts.isStringLiteral(spec)) return spec.text;
  if (ts.isNoSubstitutionTemplateLiteral(spec)) return spec.text;
  return undefined;
}

function isUnderDist(absPath, distDir) {
  const target = absPath.endsWith(sep) ? absPath.slice(0, -1) : absPath;
  const base = distDir.endsWith(sep) ? distDir.slice(0, -1) : distDir;
  return target === base || target.startsWith(base + sep);
}

/**
 * Scans a single source file for static imports / re-exports whose specifier
 * resolves into the repository root dist/ directory.
 *
 * Returns an array of { kind, specifier, resolved, line }.
 *
 * False positives avoided:
 *   - External package imports (non-relative specifiers) are skipped.
 *   - Normal local source imports that do not resolve under root dist/ are skipped.
 *   - Filenames that merely contain the word "dist" but resolve outside
 *     root dist/ are skipped.
 *   - Dynamic `import()` calls are not ImportDeclaration/ExportDeclaration
 *     nodes and are skipped.
 */
function scanStaticDistImports(fileAbsPath, options = {}) {
  const rootDir = options.rootDir || root;
  const localDistDir = resolve(rootDir, "dist");
  if (!existsSync(fileAbsPath)) return [];
  const code = readFileSync(fileAbsPath, "utf8");
  const sourceFile = ts.createSourceFile(fileAbsPath, code, ts.ScriptTarget.Latest, true);
  const hits = [];

  function visit(node) {
    const specifier = getStaticModuleSpecifier(node);
    if (specifier !== undefined) {
      consider(specifier, node);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return hits;

  function consider(specifier, node) {
    // External package imports are never relative to the repository dist/.
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) return;

    const resolved = resolve(dirname(fileAbsPath), specifier);
    if (!isUnderDist(resolved, localDistDir)) return;

    const { line } = ts.getLineAndCharacterOfPosition(sourceFile, node.pos);
    hits.push({
      kind: ts.isImportDeclaration(node) ? "import" : "export",
      specifier,
      resolved,
      line: line + 1,
    });
  }
}

// ---------------------------------------------------------------------------
// 3a) Entrypoint static-dist-import guard (Problem A).
// ---------------------------------------------------------------------------
function checkEntrypointStaticDistImports() {
  const entryRel = "api/index.ts";
  const entryAbs = resolve(root, entryRel);
  const hits = scanStaticDistImports(entryAbs);
  if (hits.length === 0) {
    pass(`${entryRel} has no static imports/re-exports from the repository dist/ directory`);
  } else {
    const detail = hits
      .map((h) => `${h.kind} "${h.specifier}" -> ${h.resolved} (line ${h.line})`)
      .join("; ");
    fail(`${entryRel} statically imports/re-exports from repository dist/: ${detail}`);
  }
}

// ---------------------------------------------------------------------------
// 3b) Generated runtime module format (Problem B).
// ---------------------------------------------------------------------------
function checkRuntimeModuleFormat() {
  const entryRel = "dist/src/main.js";
  const entryAbs = resolve(root, entryRel);
  if (!existsSync(entryAbs)) {
    fail(`entry not found: ${entryRel} (build did not produce it)`);
    return;
  }
  const code = readFileSync(entryAbs, "utf8");

  // 3b-i) No require() of ESM-only packages anywhere in the entry.
  const requireCalls = code.match(/\brequire\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g) ?? [];
  const forbidden = requireCalls.filter((c) => /@nestjs\/core|@nestjs\/common|@nestjs\/platform/.test(c));
  if (forbidden.length === 0) {
    pass(`no require() of @nestjs/* in ${entryRel}`);
  } else {
    fail(`${entryRel} uses require() for ESM-only packages: ${forbidden.join(", ")}`);
  }

  // 3b-ii) The entry must actually use ESM syntax.
  if (/^\s*import\s/m.test(code) || /^\s*export\s/m.test(code)) {
    pass(`${entryRel} uses ESM import/export syntax`);
  } else {
    fail(`${entryRel} has no ESM import/export — it is not an ES module`);
  }

  // 3b-iii) No bare require() at all (belt and suspenders for a pure-ESM graph).
  if (requireCalls.length === 0) {
    pass(`${entryRel} contains no require() calls`);
  } else {
    fail(`${entryRel} contains ${requireCalls.length} require() call(s): ${requireCalls.join(", ")}`);
  }
}

// ---------------------------------------------------------------------------
// Aggregate runner (testable) and CLI entry.
// ---------------------------------------------------------------------------

function runAllChecks() {
  failures.length = 0;
  checkPackageType();
  checkTsconfig();
  checkEntrypointStaticDistImports();
  checkRuntimeModuleFormat();
  return { failures: [...failures] };
}

function runCli() {
  const result = runAllChecks();
  if (result.failures.length > 0) {
    console.error(`\n[esm-check] ${result.failures.length} check(s) failed — refusing to ship a CommonJS entry.`);
    process.exit(1);
  }
  console.log("\n[esm-check] All checks passed — entry point is ESM and require-free.");
}

// Only run the CLI when this file is executed directly (not when imported
// by a test suite).
const selfPath = fileURLToPath(import.meta.url);
const isMain = selfPath === resolve(process.argv[1] ?? "");
if (isMain) {
  runCli();
}

export { scanStaticDistImports, checkEntrypointStaticDistImports, checkRuntimeModuleFormat, runAllChecks, root };
