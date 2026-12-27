#!/usr/bin/env node
/**
 * check-route-authorization.ts
 *
 * Diagnostic (not a gate): print every controller route with its authorization
 * strategy and the routes that have no named permission rule. Exits 0 even when
 * routes lack rules so it can run during rollout.
 *
 * Strategy from source decorators on each handler (class-level rules inherit):
 *   @RequirePermission(a, b)   -> permission (all)
 *   @RequireAnyPermission(a,b) -> any_of
 *   @Public()                  -> public
 *   @AllowNoMembership()       -> onboarding
 *   @PlatformOnly()            -> platform_permission
 *   none                       -> self_service
 *
 * Usage: npx tsx scripts/check-route-authorization.ts [--json]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(process.cwd(), "src");
const isJson = process.argv.includes("--json");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.controller\.ts$/.test(entry)) out.push(full);
  }
  return out;
}

const HTTP = new Map([
  ["Get", "GET"], ["Post", "POST"], ["Put", "PUT"], ["Patch", "PATCH"], ["Delete", "DELETE"],
]);

interface Route {
  file: string;
  line: number;
  method: string;
  path: string;
  strategy: string;
  permission: string;
}

const DECORATOR_LINE = /^\s*@([A-Za-z_]+)/;

function extractPath(raw: string): string {
  const m = raw.match(/['"`]([^'"`]*)['"`]/);
  return m ? m[1] : "";
}

function extractStrings(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim().replace(/^["'`]|["'`]$/g, ""))
    .filter((s) => /^[A-Za-z0-9_.:-]+$/.test(s));
}

function analyze(file: string): Route[] {
  const lines = readFileSync(file, "utf8").split("\n");
  const routes: Route[] = [];
  let i = 0;
  let classPath = "";
  let classPermission: string[] = [];
  let classAny: string[] = [];
  let classStrategy = "self_service";

  while (i < lines.length) {
    if (!DECORATOR_LINE.test(lines[i])) {
      i += 1;
      continue;
    }

    // Collect the contiguous decorator block.
    const block: string[] = [];
    const start = i + 1;
    while (i < lines.length) {
      const l = lines[i];
      if (DECORATOR_LINE.test(l)) {
        block.push(l);
        i += 1;
        continue;
      }
      // Multi-line decorator args (continuation lines).
      if (block.length > 0 && /^\s*[),\]}]\s*$/.test(l)) {
        block.push(l);
        i += 1;
        continue;
      }
      break;
    }
    const blockText = block.join(" ");

    const controllerInBlock = blockText.match(/@Controller\s*\(([^)]*)\)/);
    if (controllerInBlock) {
      classPath = extractPath(controllerInBlock[1]);
      classPermission = [];
      classAny = [];
      classStrategy = "self_service";
      continue;
    }

    const classLevelReq = blockText.match(/@RequirePermission\s*\(([^)]*)\)/);
    const classLevelAny = blockText.match(/@RequireAnyPermission\s*\(([^)]*)\)/);
    if (classLevelReq && !blockText.includes("@Get(") && !blockText.includes("@Post(") &&
        !blockText.includes("@Put(") && !blockText.includes("@Patch(") && !blockText.includes("@Delete(")) {
      classPermission = extractStrings(classLevelReq[1]);
      classStrategy = "permission";
      continue;
    }
    if (classLevelAny && !blockText.includes("@Get(") && !blockText.includes("@Post(") &&
        !blockText.includes("@Put(") && !blockText.includes("@Patch(") && !blockText.includes("@Delete(")) {
      classAny = extractStrings(classLevelAny[1]);
      classStrategy = "any_of";
      continue;
    }

    const httpInBlock = blockText.match(/@(Get|Post|Put|Patch|Delete)\s*\(([^)]*)\)/);
    if (httpInBlock) {
      const method = HTTP.get(httpInBlock[1]) ?? "GET";
      const path = extractPath(httpInBlock[2]) || classPath || "/";
      const ownPermission = /RequirePermission\s*\(/.test(blockText)
        ? extractStrings(blockText.match(/RequirePermission\s*\(([^)]*)\)/)?.[1] ?? "")
        : [];
      const ownAny = /RequireAnyPermission\s*\(/.test(blockText)
        ? extractStrings(blockText.match(/RequireAnyPermission\s*\(([^)]*)\)/)?.[1] ?? "")
        : [];

      let strategy = "self_service";
      let perm = "";
      if (ownAny.length) {
        strategy = "any_of";
        perm = ownAny.join("|");
      } else if (ownPermission.length) {
        strategy = "permission";
        perm = ownPermission.join("|");
      } else if (classStrategy === "any_of" && classAny.length) {
        strategy = "any_of";
        perm = classAny.join("|");
      } else if (classStrategy === "permission" && classPermission.length) {
        strategy = "permission";
        perm = classPermission.join("|");
      } else if (/\bPublic\s*\(/.test(blockText)) {
        strategy = "public";
      } else if (/\bAllowNoMembership\s*\(/.test(blockText)) {
        strategy = "onboarding";
      } else if (/\bPlatformOnly\s*\(/.test(blockText)) {
        strategy = "platform_permission";
      }
      routes.push({
        file: relative(process.cwd(), file),
        line: start,
        method,
        path,
        strategy,
        permission: perm,
      });
    }
  }
  return routes;
}

function main(): void {
  const controllers = walk(ROOT).sort();
  const routes: Route[] = [];
  for (const file of controllers) routes.push(...analyze(file));

  const withoutRule = routes.filter((r) => r.strategy === "self_service" || r.strategy === "onboarding");

  if (isJson) {
    console.log(JSON.stringify({ controllers: controllers.length, routes, withoutRule }, null, 2));
    return;
  }

  console.log(`Controllers scanned: ${controllers.length}`);
  console.log(`Routes found: ${routes.length}`);
  console.log(`Routes without a named permission rule: ${withoutRule.length}`);
  console.log("");

  const byMethod = new Map<string, Route[]>();
  for (const route of routes) {
    const list = byMethod.get(route.method) ?? [];
    list.push(route);
    byMethod.set(route.method, list);
  }

  for (const [method, list] of byMethod) {
    console.log(`${method} (${list.length})`);
    for (const route of list) {
      const ok = route.strategy === "permission" || route.strategy === "any_of" ? "OK" : "??";
      console.log(`  ${ok} ${route.path}  [${route.strategy}] ${route.permission || "-"}  (${route.file}:${route.line})`);
    }
    console.log("");
  }

  if (withoutRule.length > 0) {
    console.log("Routes with no rule (informational, exit 0):");
    for (const route of withoutRule) {
      console.log(`  ${route.method} ${route.path}  [${route.strategy}] ${route.file}:${route.line}`);
    }
  }
}

main();
