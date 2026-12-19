import type { Request, Response } from "express";

/**
 * The refresh token lives in an httpOnly cookie, not in the page.
 *
 * It used to be a JavaScript cookie: any XSS could read it and walk away with a
 * full session, because a refresh token outlives the access token by weeks. An
 * httpOnly cookie is not readable from `document.cookie`, and the browser sends
 * it only to the auth routes, so the token never passes through application code.
 *
 * Two knobs, both environment-driven:
 *   AUTH_COOKIE_NAME      cookie name (default droo_rt)
 *   AUTH_COOKIE_SAMESITE  lax (default) | none | strict
 *
 * Why lax by default: the app and the API are normally served from the same
 * registrable site (app.example.com + api.example.com), and lax is enough there
 * while still blocking cross-site POSTs. A deployment that really is cross-site
 * (app on one domain, API on another - including two different *.vercel.app
 * hosts, since vercel.app is a public suffix) has to set
 * AUTH_COOKIE_SAMESITE=none; browsers only accept that together with Secure, so
 * `none` forces Secure on even when the request arrives over http.
 */

export const REFRESH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME?.trim() || "droo_rt";

/** Only the auth routes receive the cookie: it is useless to any other handler. */
const COOKIE_PATH = "/api/v1/auth";

type SameSite = "lax" | "strict" | "none";

function sameSite(): SameSite {
  const raw = (process.env.AUTH_COOKIE_SAMESITE ?? "lax").trim().toLowerCase();
  return raw === "none" || raw === "strict" ? raw : "lax";
}

/**
 * Secure whenever the cookie could travel in clear text otherwise. A `none`
 * cookie without Secure is rejected by every browser, and local http would lose
 * the cookie entirely, so the flag follows the deployment rather than a constant.
 */
function isSecure(req?: Request): boolean {
  if (sameSite() === "none") return true;
  if (process.env.NODE_ENV === "production") return true;
  const proto = req?.headers["x-forwarded-proto"];
  return typeof proto === "string" && proto.split(",")[0].trim() === "https";
}

function baseAttributes(req?: Request): string[] {
  const parts = [
    `Path=${COOKIE_PATH}`,
    "HttpOnly",
    `SameSite=${sameSite() === "none" ? "None" : sameSite() === "strict" ? "Strict" : "Lax"}`,
  ];
  if (isSecure(req)) parts.push("Secure");
  return parts;
}

/** Sets the rotated refresh token. The value is the only part a caller supplies. */
export function setRefreshCookie(res: Response, token: string, ttlMs: number, req?: Request): void {
  const header = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    ...baseAttributes(req),
    `Max-Age=${Math.max(1, Math.floor(ttlMs / 1000))}`,
  ].join("; ");
  res.append("Set-Cookie", header);
}

/** Expires the cookie now: logout has to leave nothing behind. */
export function clearRefreshCookie(res: Response, req?: Request): void {
  const header = [
    `${REFRESH_COOKIE_NAME}=`,
    ...baseAttributes(req),
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ].join("; ");
  res.append("Set-Cookie", header);
}

/** Reads the cookie without adding a parser dependency. */
export function readRefreshCookie(req: Request): string | null {
  const header = req?.headers?.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (name !== REFRESH_COOKIE_NAME) continue;
    const value = part.slice(index + 1).trim();
    return value ? decodeURIComponent(value) : null;
  }
  return null;
}

/**
 * Temporary compatibility for clients that cannot hold a cookie (a native app,
 * a script). Off unless the deployment turns it on: the whole point of the change
 * is that the token stops travelling in a readable body.
 */
export function refreshTokenInBody(): boolean {
  return (process.env.AUTH_REFRESH_IN_BODY ?? "").trim().toLowerCase() === "true";
}
