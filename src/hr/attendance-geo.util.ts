/**
 * Server-side attendance geo validation (People domain).
 *
 * These rules are ported from the legacy Firestore client logic
 * (`src/features/people/utils/geo.ts` + `attendance-geo-check.ts`) so the
 * backend — never the client — decides whether a punch is allowed, which
 * location matched, and the distance. The client only supplies raw coordinates
 * (or nothing); it can no longer assert `isWithinRange` / `isRemote`.
 */

export interface GeoCoords {
  lat: number;
  lng: number;
  accuracyMeters?: number;
}

export interface GeoTrail {
  lat?: number;
  lng?: number;
  locationId?: string;
  locationName?: string;
  distanceMeters?: number;
  accuracyMeters?: number;
}

export type GeoErrorCode =
  | "not_assigned"
  | "location_inactive"
  | "outside"
  | "permission_denied";

export interface GeoDecision {
  allowed: boolean;
  code?: GeoErrorCode;
  trail: GeoTrail;
  extra?: { distanceMeters?: number; radiusMeters?: number; locationName?: string };
}

/** Employee attendance configuration relevant to geo (subset of Employee). */
export interface GeoEmployeeConfig {
  employmentStatus: string;
  workType: string | null;
  workMode: string | null;
  allowRemoteTimer: boolean;
  attendanceCheckMode: string | null;
  requireGps: boolean;
  mandatoryGps: boolean;
  geofenceEnabled: boolean;
  workLocationId: string | null;
}

export interface GeoWorkLocation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  isActive: boolean;
  geofenceEnabled: boolean;
}

/** Earth-surface distance in meters (Haversine). */
export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isValidCoords(coords: unknown): coords is GeoCoords {
  if (!coords || typeof coords !== "object") return false;
  const c = coords as { lat?: unknown; lng?: unknown };
  return (
    typeof c.lat === "number" &&
    Number.isFinite(c.lat) &&
    c.lat >= -90 &&
    c.lat <= 90 &&
    typeof c.lng === "number" &&
    Number.isFinite(c.lng) &&
    c.lng >= -180 &&
    c.lng <= 180
  );
}

export function findMatchingWorkLocation(
  coords: GeoCoords,
  locations: GeoWorkLocation[],
): { location: GeoWorkLocation; distanceMeters: number } | null {
  let best: { location: GeoWorkLocation; distanceMeters: number } | null = null;
  for (const loc of locations) {
    if (!loc.isActive) continue;
    const distanceMeters = haversineMeters(coords, { lat: loc.lat, lng: loc.lng });
    if (distanceMeters <= loc.radiusMeters) {
      if (!best || distanceMeters < best.distanceMeters) {
        best = { location: loc, distanceMeters };
      }
    }
  }
  return best;
}

export function nearestWorkLocation(
  coords: GeoCoords,
  locations: GeoWorkLocation[],
): { location: GeoWorkLocation; distanceMeters: number } | null {
  const active = locations.filter((l) => l.isActive);
  if (active.length === 0) return null;
  return active.reduce<{ location: GeoWorkLocation; distanceMeters: number } | null>(
    (best, loc) => {
      const distanceMeters = haversineMeters(coords, { lat: loc.lat, lng: loc.lng });
      if (!best || distanceMeters < best.distanceMeters) {
        return { location: loc, distanceMeters };
      }
      return best;
    },
    null,
  );
}

/** A worker authorized off-site by work type / mode / remote-timer flag. */
export function isRemoteAuthorized(config: GeoEmployeeConfig): boolean {
  const workType = config.workType?.toLowerCase() ?? null;
  const workMode = config.workMode?.toLowerCase() ?? null;
  return (
    workType === "remote" ||
    workType === "field" ||
    config.allowRemoteTimer === true ||
    workMode === "remote" ||
    workMode === "field"
  );
}

/** Normalized (lowercase) check mode; DB stores the enum in UPPERCASE. */
function normalizedMode(config: GeoEmployeeConfig): string {
  const raw = config.attendanceCheckMode ?? null;
  const mode = raw ?? (isRemoteAuthorized(config) ? "flexible" : "geofence");
  return mode.toLowerCase();
}

export type CheckInBlockCode =
  | "employment_inactive"
  | "location_not_assigned"
  | "location_inactive";

/**
 * Pre-punch readiness (mirrors the legacy `resolveCheckInBlockReason`): explains
 * a blocked start without contradicting what the punch path enforces.
 * `knownLocations` is the company's active work-location set when readable.
 */
export function resolveCheckInBlockReason(
  config: GeoEmployeeConfig,
  assignedIds: string[],
  knownLocations: GeoWorkLocation[] | null,
): CheckInBlockCode | null {
  if (config.employmentStatus === "terminated" || config.employmentStatus === "suspended") {
    return "employment_inactive";
  }
  const remoteAuthorized = isRemoteAuthorized(config);
  const mode = normalizedMode(config);
  if (mode === "flexible" || remoteAuthorized) return null;
  if (assignedIds.length === 0) return "location_not_assigned";
  if (
    knownLocations != null &&
    !assignedIds.some((id) => knownLocations.some((l) => l.id === id && l.isActive))
  ) {
    return "location_inactive";
  }
  return null;
}

export interface EvaluateGeoInput {
  config: GeoEmployeeConfig;
  /** Active, same-company assigned locations resolved by the caller. */
  assigned: GeoWorkLocation[];
  /** Count of raw assignment references (EmployeeWorkLocation rows). */
  rawAssignedCount: number;
  /** All active company locations, for the single-location fallback. */
  activeCompanyLocations: GeoWorkLocation[];
  /** Raw client coordinates, if any. */
  coords?: unknown;
}

/**
 * Decide whether a punch is allowed and produce the geo trail. Pure: performs no
 * I/O. The caller resolves `assigned` / `activeCompanyLocations` from the DB
 * (already scoped to the employee's company).
 */
export function evaluateGeo(input: EvaluateGeoInput): GeoDecision {
  const { config, assigned, rawAssignedCount, activeCompanyLocations } = input;
  const remoteAuthorized = isRemoteAuthorized(config);
  const mode = normalizedMode(config);

  // Resolve effective assigned list with the legacy fallback chain.
  let effective = assigned;
  if (effective.length === 0 && config.workLocationId) {
    const match = activeCompanyLocations.find((l) => l.id === config.workLocationId);
    if (match) effective = [match];
  }
  if (
    effective.length === 0 &&
    !remoteAuthorized &&
    rawAssignedCount === 0 &&
    activeCompanyLocations.length === 1
  ) {
    effective = [activeCompanyLocations[0]];
  }

  // Flexible / remote-authorized-without-fence: allowed anywhere; capture a
  // best-effort trail when coordinates are supplied.
  if (mode === "flexible" || (remoteAuthorized && effective.length === 0)) {
    const coords = isValidCoords(input.coords) ? input.coords : undefined;
    if (!coords) return { allowed: true, trail: {} };
    const pool = effective.length ? effective : activeCompanyLocations;
    const nearest = nearestWorkLocation(coords, pool);
    return {
      allowed: true,
      trail: {
        lat: coords.lat,
        lng: coords.lng,
        ...(coords.accuracyMeters !== undefined && { accuracyMeters: coords.accuracyMeters }),
        ...(nearest && {
          locationId: nearest.location.id,
          locationName: nearest.location.name,
          distanceMeters: Math.round(nearest.distanceMeters),
        }),
      },
    };
  }

  if (effective.length === 0) {
    return {
      allowed: false,
      code: rawAssignedCount > 0 ? "location_inactive" : "not_assigned",
      trail: {},
    };
  }

  const isGpsMandatory = config.requireGps === true || config.mandatoryGps === true;
  const isGeofenceDisabled =
    config.geofenceEnabled === false ||
    effective.every((l) => l.geofenceEnabled === false);

  if (isGeofenceDisabled) {
    const loc = effective[0];
    return {
      allowed: true,
      trail: {
        lat: loc.lat,
        lng: loc.lng,
        locationId: loc.id,
        locationName: loc.name,
        distanceMeters: 0,
      },
    };
  }

  const coords = isValidCoords(input.coords) ? input.coords : undefined;
  if (!coords) {
    if (isGpsMandatory) {
      return { allowed: false, code: "permission_denied", trail: {} };
    }
    const loc = effective[0];
    return {
      allowed: true,
      trail: {
        lat: loc.lat,
        lng: loc.lng,
        locationId: loc.id,
        locationName: loc.name,
        distanceMeters: 0,
      },
    };
  }

  const match = findMatchingWorkLocation(coords, effective);
  if (!match) {
    const nearest = nearestWorkLocation(coords, effective);
    return {
      allowed: false,
      code: "outside",
      trail: {
        lat: coords.lat,
        lng: coords.lng,
        ...(coords.accuracyMeters !== undefined && { accuracyMeters: coords.accuracyMeters }),
      },
      extra: nearest
        ? {
            distanceMeters: Math.round(nearest.distanceMeters),
            radiusMeters: nearest.location.radiusMeters,
            locationName: nearest.location.name,
          }
        : undefined,
    };
  }

  return {
    allowed: true,
    trail: {
      lat: coords.lat,
      lng: coords.lng,
      ...(coords.accuracyMeters !== undefined && { accuracyMeters: coords.accuracyMeters }),
      locationId: match.location.id,
      locationName: match.location.name,
      distanceMeters: Math.round(match.distanceMeters),
    },
  };
}