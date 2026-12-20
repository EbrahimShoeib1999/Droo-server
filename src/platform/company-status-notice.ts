import type { PrismaClient } from "@prisma/client";

/**
 * The notice a tenant gets when the platform closes its account.
 *
 * Suspending a company used to be silent: the platform changed the status, wrote
 * an audit row, and the customer found out when a screen refused to load. This
 * writes the reason, what to do, and how to reach a human into the tenant's own
 * notifications - and it is written BEFORE the status changes, so the notice is
 * already there when the lock starts refusing every other route.
 *
 * `/notifications` is on the blocked-access allowlist (subscription-access.ts),
 * so a suspended tenant can still read it.
 */

/** A transaction client and the root client both satisfy this. */
export type NoticeClient = Pick<
  PrismaClient,
  "platformSetting" | "company" | "companyMembership" | "appNotification"
>;

export type ClosingStatus = "SUSPENDED" | "ARCHIVED";
export type ClosingSubscriptionStatus = "PAST_DUE" | "SUSPENDED" | "EXPIRED";

export interface ClosingNotice {
  title: string;
  message: string;
  type: string;
  params: Record<string, unknown>;
}

/** One Arabic sentence per reason, plus what the reader should do next. */
export function closingNotice(
  kind: "COMPANY_STATUS" | "SUBSCRIPTION_STATUS",
  next: string,
  details: { supportEmail?: string | null; supportWhatsapp?: string | null; supportPhone?: string | null } = {},
): ClosingNotice {
  const contact = details.supportWhatsapp ?? details.supportEmail ?? details.supportPhone ?? null;
  const reach = contact ? `تواصل معنا: ${contact}` : "كلّم مسؤول الشركة عندك.";

  if (kind === "COMPANY_STATUS") {
    if (next === "SUSPENDED") {
      return {
        title: "تم إيقاف حساب الشركة",
        message: `حساب الشركة اتوقف مؤقتًا، والشاشات مقفولة لحد ما الوضع يتظبط. ${reach}`,
        type: "account",
        params: { reason: "COMPANY_SUSPENDED", contact },
      };
    }
    return {
      title: "تم أرشفة حساب الشركة",
      message: `حساب الشركة اتأرشف، والوصول مقفول. لو ده مش متوقع، ${reach}`,
      type: "account",
      params: { reason: "COMPANY_ARCHIVED", contact },
    };
  }

  if (next === "PAST_DUE") {
    return {
      title: "دفعة الاشتراك متأخرة",
      message: `الاشتراك عليه دفعة متأخرة. الشاشات هتقفل لو ما اتسددتش. ${reach}`,
      type: "billing",
      params: { reason: "SUBSCRIPTION_PAST_DUE", contact },
    };
  }
  if (next === "EXPIRED") {
    return {
      title: "انتهى الاشتراك",
      message: `الاشتراك انتهى والوصول مقفول. ${reach}`,
      type: "billing",
      params: { reason: "SUBSCRIPTION_EXPIRED", contact },
    };
  }
  return {
    title: "الاشتراك موقوف",
    message: `الاشتراك موقوف والوصول مقفول. ${reach}`,
    type: "billing",
    params: { reason: "SUBSCRIPTION_SUSPENDED", contact },
  };
}

/** Reads the operator's support channels once, so the notice carries a real way to reach a human. */
async function supportContact(prisma: NoticeClient) {
  try {
    const rows = await prisma.platformSetting.findMany({
      where: { key: { in: ["supportEmail", "supportWhatsapp", "supportPhone"] } },
    });
    const value = (key: string) => rows.find((row) => row.key === key)?.value?.trim() || null;
    return {
      supportEmail: value("supportEmail"),
      supportWhatsapp: value("supportWhatsapp"),
      supportPhone: value("supportPhone"),
    };
  } catch {
    // A missing settings table must not stop the account from being closed.
    return { supportEmail: null, supportWhatsapp: null };
  }
}

/**
 * Writes the notice to the company's owner and admins. Returns how many people
 * received it, which is what the platform audit row and the tests report.
 */
export async function notifyCompanyClosing(
  prisma: NoticeClient,
  companyId: string,
  kind: "COMPANY_STATUS" | "SUBSCRIPTION_STATUS",
  next: string,
): Promise<number> {
  const contact = await supportContact(prisma);
  const notice = closingNotice(kind, next, contact);

  const [company, admins] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { ownerId: true } }),
    prisma.companyMembership.findMany({
      where: { companyId, status: "ACTIVE", role: { in: ["ADMIN"] } },
      select: { userId: true },
    }),
  ]);

  const recipients = new Set<string>();
  if (company?.ownerId) recipients.add(company.ownerId);
  for (const admin of admins) recipients.add(admin.userId);
  if (recipients.size === 0) return 0;

  await prisma.appNotification.createMany({
    data: [...recipients].map((userId) => ({
      companyId,
      userId,
      title: notice.title,
      message: notice.message,
      type: notice.type,
      params: notice.params as never,
    })),
  });
  return recipients.size;
}
