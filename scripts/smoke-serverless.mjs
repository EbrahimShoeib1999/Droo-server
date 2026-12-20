#!/usr/bin/env node
/**
 * Local smoke test for the Vercel serverless handler.
 *
 * Exercises the SAME runtime path as api/index.ts: dynamically import the
 * COMPILED ESM app from dist/ (resolved via process.cwd(), exactly like the
 * deployed handler), initialise it once, and serve real HTTP requests over a
 * real socket. No credentials, tokens or environment values are printed.
 */
import http from "node:http";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function resolveDistEntry() {
  const candidates = [
    resolve(process.cwd(), "dist/src/main.js"),
    resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist/src/main.js"),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error(`dist/src/main.js not found in ${candidates.join(", ")}`);
}

let instancePromise = null;
async function getInstance() {
  if (!instancePromise) {
    instancePromise = (async () => {
      const entry = resolveDistEntry();
      const mod = await import(pathToFileURL(entry).href);
      const app = await mod.createNestApp();
      return app.getHttpAdapter().getInstance();
    })();
  }
  return instancePromise;
}

async function handler(req, res) {
  const instance = await getInstance();
  instance(req, res);
}

function request(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path, method: headers.method ?? "GET", headers: headers.headers ?? {} },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`[smoke] ${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

let httpServer;
try {
  await getInstance();
  check("serverless app initialises (ESM graph loads, no ERR_REQUIRE_ESM)", true);

  httpServer = http.createServer((req, res) => handler(req, res));
  await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
  const port = httpServer.address().port;

  const health = await request(port, "/api/v1/health");
  check("GET /api/v1/health → 2xx", health.status >= 200 && health.status < 300, `status ${health.status}`);
  let parsed = null;
  try { parsed = JSON.parse(health.body); } catch { /* ignore */ }
  check("health JSON valid & data.status=ok", parsed?.data?.status === "ok", parsed ? `data.status=${parsed.data.status}` : "unparseable");

  const nf = await request(port, "/api/v1/does-not-exist");
  check("unknown route → 404", nf.status === 404, `status ${nf.status}`);

  const allowed = (process.env.CORS_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (allowed.length > 0) {
    const cors = await request(port, "/api/v1/health", { headers: { Origin: allowed[0] } });
    const echoed = cors.headers["access-control-allow-origin"];
    check("CORS echoes allowed origin", echoed === allowed[0], `acao=${echoed ?? "none"}`);
  }

  const publishedOrigin = "https://droo-seven.vercel.app";
  const publishedCors = await request(port, "/api/v1/health", {
    headers: { Origin: publishedOrigin },
  });
  check(
    "CORS allows published Vercel origin",
    publishedCors.headers["access-control-allow-origin"] === publishedOrigin,
    `acao=${publishedCors.headers["access-control-allow-origin"] ?? "none"}`,
  );

  const blocked = await request(port, "/api/v1/health", {
    headers: { Origin: "https://evil.example" },
  });
  check(
    "CORS does not allow arbitrary origin",
    !blocked.headers["access-control-allow-origin"],
    `acao=${blocked.headers["access-control-allow-origin"] ?? "none"}`,
  );

  let seqOk = true;
  for (let i = 0; i < 3; i++) {
    const r = await request(port, "/api/v1/health");
    if (r.status !== 200) seqOk = false;
  }
  check("multiple sequential requests succeed", seqOk);

  const mod = await import(pathToFileURL(resolveDistEntry()).href);
  const a = await mod.createNestApp();
  const b = await mod.createNestApp();
  check("app not reinitialised per request (singleton)", a === b);
} catch (err) {
  check("serverless app initialises (ESM graph loads, no ERR_REQUIRE_ESM)", false, err?.message ?? String(err));
} finally {
  if (httpServer) await new Promise((r) => httpServer.close(r));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n[smoke] ${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length === 0 ? 0 : 1);