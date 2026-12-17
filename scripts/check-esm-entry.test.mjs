#!/usr/bin/env node
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  scanStaticDistImports,
  runAllChecks,
  root,
} from "./check-esm-entry.mjs";

function withTempRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), "esm-check-test-"));
  try {
    mkdirSync(join(dir, "api"), { recursive: true });
    mkdirSync(join(dir, "dist", "src"), { recursive: true });
    mkdirSync(join(dir, "src"), { recursive: true });
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("scanStaticDistImports", () => {
  it("flags static import from repository dist/", () => {
    withTempRepo((dir) => {
      const file = join(dir, "api", "index.ts");
      writeFileSync(
        file,
        'import { createNestApp } from "../dist/src/main.js";\n',
        "utf8",
      );
      const hits = scanStaticDistImports(file, { rootDir: dir });
      assert.equal(hits.length, 1);
      assert.equal(hits[0].kind, "import");
      assert.equal(hits[0].specifier, "../dist/src/main.js");
      assert.equal(hits[0].line, 1);
    });
  });

  it("flags static re-export from repository dist/", () => {
    withTempRepo((dir) => {
      const file = join(dir, "api", "index.ts");
      writeFileSync(
        file,
        'export { createNestApp } from "../dist/src/main.js";\n',
        "utf8",
      );
      const hits = scanStaticDistImports(file, { rootDir: dir });
      assert.equal(hits.length, 1);
      assert.equal(hits[0].kind, "export");
      assert.equal(hits[0].specifier, "../dist/src/main.js");
    });
  });

  it("ignores dynamic import() calls including non-literal and literal paths", () => {
    withTempRepo((dir) => {
      const file = join(dir, "api", "index.ts");
      writeFileSync(
        file,
        [
          'const DIST_ENTRY = "../dist/src/main.js";',
          "export async function load() {",
          "  const a = await import(DIST_ENTRY);",
          '  const b = await import("../dist/src/main.js");',
          "  return { a, b };",
          "}",
        ].join("\n"),
        "utf8",
      );
      const hits = scanStaticDistImports(file, { rootDir: dir });
      assert.equal(hits.length, 0);
    });
  });

  it("ignores external packages, normal local imports, comments, and non-dist names", () => {
    withTempRepo((dir) => {
      const file = join(dir, "api", "index.ts");
      writeFileSync(
        file,
        [
          '// import { x } from "../dist/src/main.js";',
          'import { NestFactory } from "@nestjs/core";',
          'import { helper } from "./my-dist-helper.js";',
          'import { cfg } from "../src/config.js";',
          'const note = "../dist/src/main.js";',
        ].join("\n"),
        "utf8",
      );
      const hits = scanStaticDistImports(file, { rootDir: dir });
      assert.equal(hits.length, 0);
    });
  });
});

describe("repository ESM checks", () => {
  it("passes all ESM checks on the real repository after build", () => {
    const result = runAllChecks();
    assert.deepEqual(result.failures, []);
    assert.equal(
      scanStaticDistImports(resolve(root, "api/index.ts")).length,
      0,
    );
  });
});
