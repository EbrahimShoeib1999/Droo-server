import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Vercel Serverless Function entry (thin wrapper).
 *
 * Loads the ALREADY-COMPILED ESM NestJS application from dist/ at runtime.
 * We deliberately import the compiled output (not the TypeScript source) so:
 *  - decorator metadata (emitDecoratorMetadata) is already baked into the JS;
 *  - Vercel's esbuild-based builder never has to resolve `.js` -> `.ts`;
 *  - the runtime dependency graph (node_modules, Prisma engine) is used as-is,
 *    exactly matching the /var/task layout the platform already runs.
 *
 * The app is initialised once per warm runtime and reused across requests.
 */

type ExpressInstance = (req: unknown, res: unknown) => void;

let instancePromise: Promise<ExpressInstance> | null = null;

function resolveDistEntry(): string {
  const candidates = [
    resolve(process.cwd(), "dist/src/main.js"),
    resolve(dirname(fileURLToPath(import.meta.url)), "..", "dist/src/main.js"),
    resolve(dirname(fileURLToPath(import.meta.url)), "dist/src/main.js"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Compiled entry not found. Looked in:\n${candidates.join("\n")}`,
  );
}

async function getInstance(): Promise<ExpressInstance> {
  if (!instancePromise) {
    instancePromise = (async () => {
      const entry = resolveDistEntry();
      const mod = (await import(pathToFileURL(entry).href)) as {
        createNestApp: () => Promise<{ getHttpAdapter: () => { getInstance: () => ExpressInstance } }>;
      };
      const app = await mod.createNestApp();
      return app.getHttpAdapter().getInstance();
    })();
  }
  return instancePromise;
}

export default async function handler(req: unknown, res: unknown): Promise<void> {
  const instance = await getInstance();
  instance(req, res);
}