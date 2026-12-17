/**
 * The company's wall clock. Attendance, shifts and the working day are read in
 * the company's timezone: a punch at 09:05 in Cairo is 07:05 UTC, and reading
 * the UTC hour would call the same employee 125 minutes late.
 */
export const DEFAULT_COMPANY_TIMEZONE = "Africa/Cairo";

export function wallClockMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return (hour % 24) * 60 + minute;
}

/** YYYY-MM-DD in the company's timezone. */
export function dayKeyIn(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** 0 = Sunday .. 6 = Saturday, in the company's timezone. */
export function weekdayIn(date: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

export async function companyTimeZone(prisma: any, companyId: string): Promise<string> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { timezone: true },
  });
  return company?.timezone || DEFAULT_COMPANY_TIMEZONE;
}

/** A company's default wall clock from the currency it books in. */
export function timeZoneForCurrency(currency: string | null | undefined): string {
  const map: Record<string, string> = {
    SAR: "Asia/Riyadh",
    AED: "Asia/Dubai",
    BHD: "Asia/Bahrain",
    KWD: "Asia/Kuwait",
    QAR: "Asia/Qatar",
    OMR: "Asia/Muscat",
    EGP: "Africa/Cairo",
    JOD: "Asia/Amman",
    LBP: "Asia/Beirut",
    IQD: "Asia/Baghdad",
    MAD: "Africa/Casablanca",
    TND: "Africa/Tunis",
  };
  return map[(currency ?? "").toUpperCase()] ?? DEFAULT_COMPANY_TIMEZONE;
}
