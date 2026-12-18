import { z } from "zod";

/**
 * WhatsApp channel configuration.
 *
 * Deviation to note for the lead: `src/config/env.ts` declares "nothing else
 * reads process.env directly". That file is shared and not owned by this slice,
 * so the WhatsApp contract is validated here instead and the lead can fold these
 * keys into `src/config/env.ts` when convenient. No secret has a default and no
 * secret is ever logged or persisted.
 */

function boolFromEnv(defaultValue: boolean) {
  return z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value === "") return defaultValue;
      return value.toLowerCase() === "true";
    });
}

const WhatsAppEnvSchema = z.object({
  /** `fake` keeps every call in-process; `meta` requires the Cloud API credentials below. */
  WHATSAPP_PROVIDER: z.enum(["meta", "fake"]).default("fake"),
  WHATSAPP_ACCESS_TOKEN: z.string().min(1).optional(),
  WHATSAPP_APP_SECRET: z.string().min(1).optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().min(1).optional(),
  /** Default business phone number id, used when an account row carries none. */
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1).optional(),
  WHATSAPP_GRAPH_VERSION: z.string().min(1).default("v21.0"),
  WHATSAPP_API_BASE: z.string().min(1).default("https://graph.facebook.com"),
  /**
   * Meta signs the exact request bytes. When the HTTP layer has not captured the
   * raw body (Nest `rawBody: true`), re-serialising the parsed body cannot prove
   * authenticity, so this stays false and such webhooks are rejected.
   */
  WHATSAPP_ALLOW_RESERIALIZED_SIGNATURE: boolFromEnv(false),
  WHATSAPP_WORKER_ENABLED: boolFromEnv(true),
  WHATSAPP_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(15000),
  WHATSAPP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  WHATSAPP_BACKOFF_BASE_MS: z.coerce.number().int().min(1000).default(30000),
  WHATSAPP_BACKOFF_MAX_MS: z.coerce.number().int().min(60000).default(21600000),
  /** WhatsApp allows free-form replies only inside the 24h customer service window. */
  WHATSAPP_SERVICE_WINDOW_HOURS: z.coerce.number().int().min(1).max(72).default(24),
});

export interface WhatsAppConfig {
  provider: "meta" | "fake";
  accessToken?: string;
  appSecret?: string;
  verifyToken?: string;
  defaultPhoneNumberId?: string;
  graphVersion: string;
  apiBase: string;
  allowReserializedSignature: boolean;
  workerEnabled: boolean;
  workerIntervalMs: number;
  maxAttempts: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
  serviceWindowHours: number;
}

export const WHATSAPP_CONFIG = Symbol("WHATSAPP_CONFIG");

export function loadWhatsAppConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig {
  const parsed = WhatsAppEnvSchema.parse(env);
  return {
    provider: parsed.WHATSAPP_PROVIDER,
    accessToken: parsed.WHATSAPP_ACCESS_TOKEN,
    appSecret: parsed.WHATSAPP_APP_SECRET,
    verifyToken: parsed.WHATSAPP_VERIFY_TOKEN,
    defaultPhoneNumberId: parsed.WHATSAPP_PHONE_NUMBER_ID,
    graphVersion: parsed.WHATSAPP_GRAPH_VERSION,
    apiBase: parsed.WHATSAPP_API_BASE,
    allowReserializedSignature: parsed.WHATSAPP_ALLOW_RESERIALIZED_SIGNATURE,
    workerEnabled: parsed.WHATSAPP_WORKER_ENABLED,
    workerIntervalMs: parsed.WHATSAPP_WORKER_INTERVAL_MS,
    maxAttempts: parsed.WHATSAPP_MAX_ATTEMPTS,
    backoffBaseMs: parsed.WHATSAPP_BACKOFF_BASE_MS,
    backoffMaxMs: parsed.WHATSAPP_BACKOFF_MAX_MS,
    serviceWindowHours: parsed.WHATSAPP_SERVICE_WINDOW_HOURS,
  };
}

/** Names the missing keys so a misconfigured deployment fails with an actionable list. */
export function missingMetaCredentials(config: WhatsAppConfig): string[] {
  const missing: string[] = [];
  if (!config.accessToken) missing.push("WHATSAPP_ACCESS_TOKEN");
  if (!config.appSecret) missing.push("WHATSAPP_APP_SECRET");
  if (!config.verifyToken) missing.push("WHATSAPP_VERIFY_TOKEN");
  if (!config.defaultPhoneNumberId) missing.push("WHATSAPP_PHONE_NUMBER_ID");
  return missing;
}

export function isMetaConfigured(config: WhatsAppConfig): boolean {
  return missingMetaCredentials(config).length === 0;
}
