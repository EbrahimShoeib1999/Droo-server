import type { Request, Response } from "express";
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  readRefreshCookie,
  refreshTokenInBody,
  setRefreshCookie,
} from "./refresh-cookie.js";

/**
 * The refresh token has to be unreachable from the page, and it has to survive a
 * round trip through the browser. These tests pin the two properties that make
 * that true: HttpOnly on every Set-Cookie, and a parser that reads exactly our
 * cookie and nothing else.
 */
function fakeResponse() {
  const headers: string[] = [];
  return {
    append: (name: string, value: string) => {
      expect(name).toBe("Set-Cookie");
      headers.push(value);
    },
    headers,
  } as unknown as Response & { headers: string[] };
}

const request = (cookie?: string) => ({ headers: cookie ? { cookie } : {} }) as unknown as Request;

describe("refresh cookie", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("sets an HttpOnly cookie on the auth path with the token in it", () => {
    delete process.env.AUTH_COOKIE_SAMESITE;
    delete process.env.NODE_ENV;
    const res = fakeResponse();
    setRefreshCookie(res, "tok-123", 60_000, request());
    const header = (res as any).headers[0];
    expect(header.startsWith(`${REFRESH_COOKIE_NAME}=tok-123`)).toBe(true);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Path=/api/v1/auth");
    expect(header).toContain("Max-Age=60");
    expect(header).toContain("SameSite=Lax");
  });

  it("defaults production refresh cookies to cross-site Secure mode", () => {
    process.env.NODE_ENV = "production";
    delete process.env.AUTH_COOKIE_SAMESITE;
    const res = fakeResponse();
    setRefreshCookie(res, "tok", 60_000, request());
    const header = (res as any).headers[0];
    expect(header).toContain("SameSite=None");
    expect(header).toContain("Secure");
  });

  it("forces Secure when the cookie has to be cross-site", () => {
    process.env.AUTH_COOKIE_SAMESITE = "none";
    delete process.env.NODE_ENV;
    const res = fakeResponse();
    setRefreshCookie(res, "tok", 60_000, request());
    const header = (res as any).headers[0];
    expect(header).toContain("SameSite=None");
    expect(header).toContain("Secure");
  });

  it("expires the cookie on logout, leaving no value behind", () => {
    const res = fakeResponse();
    clearRefreshCookie(res, request());
    const header = (res as any).headers[0];
    expect(header.startsWith(`${REFRESH_COOKIE_NAME}=;`)).toBe(true);
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("Expires=Thu, 01 Jan 1970");
  });

  it("reads our cookie out of a header that carries others", () => {
    const req = request(`theme=dark; ${REFRESH_COOKIE_NAME}=abc.def; other=1`);
    expect(readRefreshCookie(req)).toBe("abc.def");
  });

  it("returns null when the cookie is absent or empty, never a guess", () => {
    expect(readRefreshCookie(request())).toBeNull();
    expect(readRefreshCookie(request("theme=dark"))).toBeNull();
    expect(readRefreshCookie(request(`${REFRESH_COOKIE_NAME}=`))).toBeNull();
  });

  it("keeps the token out of the body unless the deployment opts in", () => {
    delete process.env.AUTH_REFRESH_IN_BODY;
    expect(refreshTokenInBody()).toBe(false);
    process.env.AUTH_REFRESH_IN_BODY = "true";
    expect(refreshTokenInBody()).toBe(true);
  });
});
