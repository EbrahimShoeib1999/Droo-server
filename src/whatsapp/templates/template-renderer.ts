import {
  getTemplateDefinition,
  type WhatsAppTemplateDefinition,
  type WhatsAppTemplateKey,
} from "./template-registry.js";

export interface RenderSuccess {
  ok: true;
  definition: WhatsAppTemplateDefinition;
  params: string[];
  /** The sentence a human reads — used for the text fallback and for `generic_notice`. */
  sentence: string;
}

export interface RenderFailure {
  ok: false;
  reason: "unknown_template" | "missing_params";
  missing: string[];
}

export type RenderResult = RenderSuccess | RenderFailure;

/** Meta rejects parameters that carry newlines or tabs; collapse them to spaces. */
function sanitizeValue(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
}

/**
 * Turns `{ key, vars }` into the ordered parameter list the registered template
 * expects, and refuses to send a half-filled message.
 */
export function renderTemplate(key: string, vars: Record<string, unknown>): RenderResult {
  const definition = getTemplateDefinition(key);
  if (!definition) return { ok: false, reason: "unknown_template", missing: [] };

  const missing: string[] = [];
  const params = definition.params.map((spec) => {
    const raw = vars[spec.name];
    const value = raw === undefined || raw === null ? "" : sanitizeValue(String(raw));
    if (!value) {
      if (spec.required) missing.push(spec.name);
      return "";
    }
    return value.length > spec.maxLength ? value.slice(0, spec.maxLength) : value;
  });

  if (missing.length > 0) return { ok: false, reason: "missing_params", missing };

  const sentence = sanitizeValue(
    definition.composeSentence(Object.fromEntries(definition.params.map((spec, index) => [spec.name, params[index]]))),
  );

  return { ok: true, definition, params, sentence };
}

/** The variables `generic_notice` needs to stand in for any rejected template. */
export function genericNoticeVars(
  customerName: string,
  sentence: string,
): Record<string, string> {
  return { customerName, message: sentence };
}

export function templateKeyOrNull(value: string): WhatsAppTemplateKey | null {
  const definition = getTemplateDefinition(value);
  return definition ? (definition.key as WhatsAppTemplateKey) : null;
}
