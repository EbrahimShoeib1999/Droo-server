import { createNestApp } from "../dist/src/main.js";

/**
 * Vercel Serverless Function entry (thin wrapper).
 *
 * Statically imports the ALREADY-COMPILED ESM NestJS app from dist/ so Vercel's
 * builder bundles the compiled graph (decorator metadata is already emitted) and
 * pulls in the required runtime dependencies. The app is initialised once per
 * warm runtime and reused across requests.
 */

type ExpressInstance = (req: unknown, res: unknown) => void;

let instancePromise: Promise<ExpressInstance> | null = null;

async function getInstance(): Promise<ExpressInstance> {
  if (!instancePromise) {
    instancePromise = (async () => {
      const app = await createNestApp();
      return app.getHttpAdapter().getInstance() as ExpressInstance;
    })();
  }
  return instancePromise;
}

export default async function handler(req: unknown, res: unknown): Promise<void> {
  const instance = await getInstance();
  instance(req, res);
}