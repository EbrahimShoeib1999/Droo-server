import { BadRequestException } from "@nestjs/common";
import { assertKnownParams, containsAny, parseDate, parseListQuery } from "./list-query.js";

function errorsOf(fn: () => void): Record<string, string[]> {
  try {
    fn();
    fail("expected a BadRequestException");
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return ((error as BadRequestException).getResponse() as { errors: Record<string, string[]> }).errors;
  }
  throw new Error("unreachable");
}

describe("parseListQuery", () => {
  const allowed = ["createdAt", "name", "amount"] as const;

  it("defaults to page 1, 20 rows and createdAt:desc", () => {
    const query = parseListQuery({}, allowed);
    expect(query.page).toBe(1);
    expect(query.limit).toBe(20);
    expect(query.skip).toBe(0);
    expect(query.take).toBe(20);
    expect(query.sort).toEqual({ field: "createdAt", direction: "desc" });
    expect(query.q).toBeUndefined();
  });

  it("computes skip from the page and caps the limit at 100", () => {
    const query = parseListQuery({ page: "3", limit: "250" }, allowed);
    expect(query.page).toBe(3);
    expect(query.limit).toBe(100);
    expect(query.skip).toBe(200);
  });

  it("reads a sort field and direction", () => {
    const query = parseListQuery({ sort: "amount:asc" }, allowed);
    expect(query.sort).toEqual({ field: "amount", direction: "asc" });
  });

  it("defaults a sort without a direction to ascending", () => {
    expect(parseListQuery({ sort: "name" }, allowed).sort).toEqual({ field: "name", direction: "asc" });
  });

  it("rejects a sort field outside the allowlist", () => {
    const errors = errorsOf(() => parseListQuery({ sort: "password:asc" }, allowed));
    expect(errors.sort[0]).toContain("not allowed");
    expect(errors.sort[0]).toContain("createdAt, name, amount");
  });

  it("rejects a bad sort direction", () => {
    expect(errorsOf(() => parseListQuery({ sort: "name:sideways" }, allowed)).sort[0]).toContain(
      "asc or desc",
    );
  });

  it("rejects a page below 1 and a non-integer page", () => {
    expect(errorsOf(() => parseListQuery({ page: "0" }, allowed)).page[0]).toContain("1 or greater");
    expect(errorsOf(() => parseListQuery({ page: "1.5" }, allowed)).page[0]).toContain("integer");
  });

  it("trims q and drops a blank one", () => {
    expect(parseListQuery({ q: "  villa " }, allowed).q).toBe("villa");
    expect(parseListQuery({ q: "   " }, allowed).q).toBeUndefined();
  });
});

describe("assertKnownParams", () => {
  it("accepts only the listed parameters", () => {
    expect(() => assertKnownParams({ page: "1", status: "paid" }, ["page", "status"])).not.toThrow();
  });

  it("rejects an unknown parameter instead of ignoring it", () => {
    const errors = errorsOf(() => assertKnownParams({ statuss: "paid" }, ["status"]));
    expect(errors.statuss[0]).toContain("unknown parameter");
    expect(errors.statuss[0]).toContain("status");
  });
});

describe("containsAny", () => {
  it("builds case-insensitive contains filters", () => {
    expect(containsAny("acme", ["nameEn", "code"])).toEqual([
      { nameEn: { contains: "acme", mode: "insensitive" } },
      { code: { contains: "acme", mode: "insensitive" } },
    ]);
  });

  it("returns undefined for a missing term", () => {
    expect(containsAny(undefined, ["nameEn"])).toBeUndefined();
  });
});

describe("parseDate", () => {
  it("parses a date-only value as UTC midnight", () => {
    expect(parseDate("2026-01-31", "from")?.toISOString()).toBe("2026-01-31T00:00:00.000Z");
  });

  it("returns undefined when absent", () => {
    expect(parseDate(undefined, "from")).toBeUndefined();
  });

  it("rejects a value that is not a date", () => {
    expect(errorsOf(() => parseDate("not-a-date", "from")).from[0]).toContain("ISO date");
  });
});
