/**
 * When a paid period that has run out actually closes the door.
 *
 * A subscription row says ACTIVE until someone changes it, and the end of the
 * period it paid for is a date on the row, not an event: without a policy the
 * company kept full access forever after the last invoice it paid. The policy
 * is deliberately a setting, not a constant, because the switch decides whether
 * live tenants get locked out — the platform reviews the dry run first, then
 * turns it on.
 *
 * Defaults are the safe side of that decision: enforcement OFF, seven days of
 * grace. With enforcement off nothing changes for anyone, and the platform can
 * see who would be closed (`GET /platform/subscriptions/period-end-dry-run`)
 * before it flips the switch.
 */
export interface SubscriptionPolicy {
  /** When false, a period that has ended does not block (previous behaviour). */
  enforcePeriodEnd: boolean;
  /** Days a company keeps access after currentPeriodEnd before it is closed. */
  graceDays: number;
}

export const SUBSCRIPTION_POLICY_SETTING_KEYS = {
  enforcePeriodEnd: "subscription.enforcePeriodEnd",
  graceDays: "subscription.graceDays",
} as const;

export const DEFAULT_SUBSCRIPTION_POLICY: SubscriptionPolicy = {
  enforcePeriodEnd: false,
  graceDays: 7,
};

/** The longest grace a setting may ask for: a year, so a typo cannot park a tenant forever. */
const MAX_GRACE_DAYS = 365;

export function parsePolicy(rows: Array<{ key: string; value: string }> | null | undefined): SubscriptionPolicy {
  const byKey = new Map((rows ?? []).map((r) => [r.key, r.value]));
  const rawEnforce = byKey.get(SUBSCRIPTION_POLICY_SETTING_KEYS.enforcePeriodEnd);
  const rawGrace = byKey.get(SUBSCRIPTION_POLICY_SETTING_KEYS.graceDays);

  const enforce =
    rawEnforce === undefined || rawEnforce === null
      ? DEFAULT_SUBSCRIPTION_POLICY.enforcePeriodEnd
      : ["true", "1", "yes", "on"].includes(String(rawEnforce).trim().toLowerCase());

  let graceDays = DEFAULT_SUBSCRIPTION_POLICY.graceDays;
  if (rawGrace !== undefined && rawGrace !== null && String(rawGrace).trim() !== "") {
    const parsed = Number(rawGrace);
    if (Number.isFinite(parsed) && parsed >= 0) {
      graceDays = Math.min(MAX_GRACE_DAYS, Math.trunc(parsed));
    }
  }

  return { enforcePeriodEnd: enforce, graceDays };
}

/**
 * One in-process copy for sixty seconds.
 *
 * The policy is read on the hot path of every guarded request (through the
 * subscription gate), so it cannot be a query each time; a minute of staleness
 * on a switch an operator flips by hand is invisible, and a write to the
 * setting drops the copy immediately.
 */
const CACHE_TTL_MS = 60_000;
let cached: { policy: SubscriptionPolicy; at: number } | null = null;

export function invalidateSubscriptionPolicyCache(): void {
  cached = null;
}

export async function loadSubscriptionPolicy(prisma: any): Promise<SubscriptionPolicy> {
  const now = Date.now();
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.policy;
  let policy = DEFAULT_SUBSCRIPTION_POLICY;
  try {
    if (typeof prisma?.platformSetting?.findMany === "function") {
      const rows = await prisma.platformSetting.findMany({
        where: { key: { in: Object.values(SUBSCRIPTION_POLICY_SETTING_KEYS) } },
        select: { key: true, value: true },
      });
      policy = parsePolicy(rows as Array<{ key: string; value: string }>);
    }
  } catch {
    // A database hiccup must not close every tenant: fall back to the safe
    // default (no enforcement) and let the next read try again.
    policy = DEFAULT_SUBSCRIPTION_POLICY;
  }
  cached = { policy, at: now };
  return policy;
}

/** The moment access closes for a period that ended: the row's own grace, else the policy's days. */
export function graceDeadline(
  currentPeriodEnd: Date | null | undefined,
  graceEndsAt: Date | null | undefined,
  graceDays: number,
): Date | null {
  if (graceEndsAt) return graceEndsAt;
  if (!currentPeriodEnd) return null;
  return new Date(currentPeriodEnd.getTime() + Math.max(0, graceDays) * 86_400_000);
}
