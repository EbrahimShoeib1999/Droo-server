/**
 * Vercel Serverless Function entry (thin wrapper).
 *
 * Dynamically imports the ALREADY-COMPILED ESM NestJS app from dist/ at runtime.
 * Using a dynamic import with a non-literal path prevents Vercel's esbuild bundler
 * from statically following and CommonJS-converting the ESM dist graph into the
 * entrypoint bundle, which would emit require("@nestjs/core") and throw
 * ERR_REQUIRE_ESM against ESM-only NestJS packages. dist/src/main.js stays as a
 * separate ESM file and is loaded via import() — ESM all the way down.
 */

type ExpressInstance = (req: unknown, res: unknown) => void;

// Non-literal path so esbuild cannot statically analyse or bundle dist/src/main.js
// into the (possibly CJS) entrypoint bundle. It stays a separate ESM file.
const DIST_ENTRY = "../dist/src/main.js";

let instancePromise: Promise<ExpressInstance> | null = null;

async function getInstance(): Promise<ExpressInstance> {
  if (!instancePromise) {
    instancePromise = (async () => {
      const mod = await import(DIST_ENTRY);
      const app = await mod.createNestApp();
      return app.getHttpAdapter().getInstance() as ExpressInstance;
    })();
  }
  return instancePromise;
}

export default async function handler(req: unknown, res: unknown): Promise<void> {
  try {
    const instance = await getInstance();
    instance(req, res);
  } catch (error) {
    // If NestJS could not initialize, return a clear 500 instead of a raw crash.
    const resWithStatus = res as { statusCode?: number; end?: (chunk?: string) => void; setHeader?: (name: string, value: string) => void };
    resWithStatus.statusCode = 500;
    resWithStatus.setHeader?.("Content-Type", "application/json");
    resWithStatus.end?.(
      JSON.stringify({
        statusCode: 500,
        message: "Internal server error — NestJS application failed to initialize",
        error: error instanceof Error ? error.message : String(error),
      })
    );
  }
}