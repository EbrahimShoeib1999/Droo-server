import {
  BadRequestException,
  NotFoundException,
  Injectable,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { Prisma } from "@prisma/client";
import { z } from "zod";

/**
 * D-Arrow Settings Service
 *
 * API contract (frontend source of truth:
 * New-Droo/src/features/settings/api/settings-api.ts):
 *   GET    /settings/company  -> CompanySettings (flat)
 *   POST   /settings/company  -> body CompanySettings (flat) -> CompanySettings
 *   GET    /settings/user     -> UserPreferences
 *
 * Flat company-settings shape:
 *   { name, nameAr?, logo?, timezone?, locale?, workWeekStart? }
 * User preferences:
 *   { theme?, language?, notifications?: { email, push } }
 *
 * Internally, `Company.settings` (Json) keeps a nested structure so other
 * modules (billing reads companyProfile.currencies.taxes...) keep working.
 * This service maps between the flat API contract and the nested storage
 * shape, leniently preserving any extra keys already stored.
 */

/** ---------------------------------------------------------------
 *  Flat API contract shapes (frontend source of truth).
 *  --------------------------------------------------------------- */

export interface CompanySettings {
  name: string;
  nameAr?: string;
  logo?: string;
  timezone?: string;
  locale?: string;
  workWeekStart?: number;
}

export interface UserPreferences {
  theme?: string;
  language?: string;
  notifications?: { email: boolean; push: boolean };
}

export interface CreateCompanySettingsDto {
  name?: string;
  nameAr?: string;
  logo?: string;
  timezone?: string;
  locale?: string;
  workWeekStart?: number;
}

/** Minimal validation for the flat write body. */
const CreateCompanySettingsSchema = z
  .object({
    name: z.string().min(2, "Company name is required").optional(),
    nameAr: z.string().optional(),
    logo: z.string().url("Invalid logo URL").optional().or(z.literal("")),
    timezone: z.string().optional(),
    locale: z.string().optional(),
    workWeekStart: z.number().int().min(1).max(7).optional(),
  })
  .strict();

/** ---------------------------------------------------------------
 *  Internal nested storage shape (preserved for other modules).
 *  --------------------------------------------------------------- */

interface NestedCompanyProfile {
  name?: string;
  nameAr?: string;
  logoUrl?: string;
  address?: string;
  commercialRegister?: string;
  taxNumber?: string;
  email?: string;
  phone?: string;
  website?: string;
  [key: string]: unknown;
}

interface NestedLocalization {
  locale?: string;
  timezone?: string;
  dateFormat?: string;
  timeFormat?: string;
  [key: string]: unknown;
}

interface NestedSettings {
  companyProfile?: NestedCompanyProfile;
  currencies?: unknown[];
  taxes?: unknown[];
  paymentMethods?: unknown[];
  notificationPreferences?: unknown;
  localization?: NestedLocalization;
  workWeekStart?: number;
  [key: string]: unknown;
}

const EMPTY_NESTED: NestedSettings = {
  companyProfile: {},
  localization: {},
};

/** ---------------------------------------------------------------
 *  Mapping helpers
 *  --------------------------------------------------------------- */

function asNestedSettings(value: unknown): NestedSettings {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as NestedSettings;
  }
  return { ...EMPTY_NESTED };
}

function nestedToFlat(nested: NestedSettings): CompanySettings {
  const cp = nested.companyProfile ?? {};
  const loc = nested.localization ?? {};
  return {
    name: (typeof cp.name === "string" ? cp.name : "") as string,
    nameAr:
      typeof cp.nameAr === "string" && cp.nameAr.length > 0
        ? cp.nameAr
        : undefined,
    logo:
      typeof cp.logoUrl === "string" && cp.logoUrl.length > 0
        ? cp.logoUrl
        : undefined,
    timezone:
      typeof loc.timezone === "string" && loc.timezone.length > 0
        ? loc.timezone
        : undefined,
    locale:
      typeof loc.locale === "string" && loc.locale.length > 0
        ? loc.locale
        : undefined,
    workWeekStart:
      typeof nested.workWeekStart === "number"
        ? nested.workWeekStart
        : undefined,
  };
}

function flatToNested(
  flat: CreateCompanySettingsDto,
  current: NestedSettings,
): NestedSettings {
  const cp: NestedCompanyProfile = {
    ...(current.companyProfile ?? {}),
  };
  const loc: NestedLocalization = {
    ...(current.localization ?? {}),
  };
  if (flat.name !== undefined) cp.name = flat.name;
  if (flat.nameAr !== undefined) cp.nameAr = flat.nameAr;
  if (flat.logo !== undefined) cp.logoUrl = flat.logo ?? undefined;
  if (flat.timezone !== undefined) loc.timezone = flat.timezone;
  if (flat.locale !== undefined) loc.locale = flat.locale;

  return {
    ...current,
    companyProfile: cp,
    localization: loc,
    ...(flat.workWeekStart !== undefined
      ? { workWeekStart: flat.workWeekStart }
      : {}),
  };
}

/** Default flat company settings (used when nothing is stored yet). */
function getDefaultFlatSettings(): CompanySettings {
  return {
    name: "",
    nameAr: undefined,
    logo: undefined,
    timezone: "Asia/Riyadh",
    locale: "en",
    workWeekStart: undefined,
  };
}

/** Default user preferences (honest defaults; no dedicated storage table). */
function getDefaultUserPreferences(locale?: string): UserPreferences {
  return {
    theme: "light",
    language: locale || "en",
    notifications: { email: true, push: true },
  };
}

/** ---------------------------------------------------------------
 *  Settings service
 *  --------------------------------------------------------------- */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Get company settings in the flat API contract shape. */
  async getCompanySettings(companyId: string): Promise<CompanySettings> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { settings: true },
    });

    const nested = asNestedSettings(company?.settings ?? undefined);
    return nestedToFlat(nested);
  }

  /** Update company settings from the flat API contract body. */
  async updateCompanySettings(
    companyId: string,
    dto: CreateCompanySettingsDto,
  ): Promise<CompanySettings> {
    const parsed = CreateCompanySettingsSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException(
        "Invalid settings data: " +
          parsed.error.issues.map((i) => i.message).join(", "),
      );
    }

    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
    });

    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const current = asNestedSettings(company.settings);
    const merged = flatToNested(parsed.data, current);

    await this.prisma.company.update({
      where: { id: companyId },
      data: { settings: merged as Prisma.InputJsonValue },
    });

    return nestedToFlat(merged);
  }

  /** Get user preferences. No dedicated storage table exists; derive honest
   *  defaults from the user/company context. */
  async getUserPreferences(
    userId: string,
    locale?: string,
  ): Promise<UserPreferences> {
    let userLocale = locale;
    if (!userLocale) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { locale: true },
      });
      userLocale = user?.locale ?? undefined;
    }
    return getDefaultUserPreferences(userLocale);
  }
}
