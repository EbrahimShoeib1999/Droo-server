/**
 * The unit lifecycle, in one place.
 *
 * `occupancyStatus` is the single state column. It is never written by a plain
 * PATCH: every change goes through a workflow endpoint that checks the move
 * against the table below and swaps the row with a compare-and-set, so two
 * callers racing on the same unit cannot both win.
 *
 * Legacy vocabulary: rows written before this slice hold "vacant"/"occupied"
 * (the old lease activation writes "occupied"). Reads normalise them; the next
 * write stores the canonical word.
 */
export const UNIT_STATUSES = [
  "available",
  "reserved",
  "sold",
  "rented",
  "maintenance",
  "unavailable",
] as const;

export type UnitStatus = (typeof UNIT_STATUSES)[number];

/** Statuses that mean the unit is taken (occupancy rate counts these). */
export const OCCUPIED_STATUSES: readonly UnitStatus[] = ["sold", "rented"];

const ALIASES: Record<string, UnitStatus> = {
  vacant: "available",
  available_for_rent: "available",
  occupied: "rented",
  leased: "rented",
  under_maintenance: "maintenance",
  hold: "maintenance",
  disabled: "unavailable",
};

export function isUnitStatus(value: unknown): value is UnitStatus {
  return typeof value === "string" && (UNIT_STATUSES as readonly string[]).includes(value);
}

/** Canonical form of a stored/legacy value; unknown values come back as-is. */
export function normalizeUnitStatus(value: string | null | undefined): string {
  if (!value) return "available";
  const lower = value.trim().toLowerCase();
  return ALIASES[lower] ?? lower;
}

export function unitStatusOf(value: string | null | undefined): UnitStatus {
  const normalized = normalizeUnitStatus(value);
  return (isUnitStatus(normalized) ? normalized : "available") as UnitStatus;
}

/**
 * Allowed moves. Sold is terminal here: a sale is reversed by cancelling the
 * sale contract (S3), which is a different workflow with its own approvals.
 */
export const UNIT_TRANSITIONS: Record<UnitStatus, readonly UnitStatus[]> = {
  available: ["reserved", "sold", "rented", "maintenance", "unavailable"],
  reserved: ["available", "sold", "rented"],
  sold: [],
  rented: ["available"],
  maintenance: ["available", "unavailable"],
  unavailable: ["available", "maintenance"],
};

export function allowedTransitions(from: string | null | undefined): readonly UnitStatus[] {
  return UNIT_TRANSITIONS[unitStatusOf(from)];
}

export function canTransition(from: string | null | undefined, to: UnitStatus): boolean {
  return UNIT_TRANSITIONS[unitStatusOf(from)].includes(to);
}

/** The stored value to match in a compare-and-set (keeps legacy rows matchable). */
export function storedStatus(unit: { occupancyStatus: string | null }): string {
  return unit.occupancyStatus ?? "available";
}
