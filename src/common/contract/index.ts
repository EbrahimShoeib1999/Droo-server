import { z } from "zod";

/**
 * D-Arrow Unified API Contract
 * ============================
 * مصدر الحقيقة الوحيد لشكل البيانات التي ينتقل بين الباك إند (Droo-server)
 * والفرونت إند (New-Droo). أي تعديل على حقل أو قيمة هنا يُعاد تطبيقهما على
 * الجانبين معًا بحيث لا يحدث أي تعارض.
 *
 *ملاحظة: هذا الملف يُعرّف الأنواع والعقود فقط. وحدات الباك إند تعيد صياغة
 *مخرجاتها لتتوافق معه تدريجياً module by module.
 */

/* ---------------------------------------------------------------
   الثوابت المشتركة (Enums)
   --------------------------------------------------------------- */

export const UserRoleSchema = z.enum([
  "platform_admin",
  "super_admin",
  "admin",
  "manager",
  "global_hr_manager",
  "employee",
  "viewer",
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const MembershipStatusSchema = z.enum([
  "ACTIVE",
  "SUSPENDED",
  "REMOVED",
]);
export type MembershipStatus = z.infer<typeof MembershipStatusSchema>;

/* ---------------------------------------------------------------
   الاستجابة الموحدة (تطابق ApiResponse في الفرونت إند)
   --------------------------------------------------------------- */

export const ApiResponseSchema = <T>(item: z.ZodType<T>) =>
  z.object({
    data: item,
    message: z.string(),
  });

export type ApiResponse<T> = { data: T; message: string };

export const PaginatedResponseSchema = <T>(item: z.ZodType<T>) =>
  z.object({
    data: z.array(item),
    total: z.number(),
    page: z.number(),
    pageSize: z.number(),
    totalPages: z.number(),
  });

export type PaginatedResponse<T> = {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

/* ---------------------------------------------------------------
   الكيان الأساسي (تظهر في كل موديل)
   --------------------------------------------------------------- */

export const BaseEntitySchema = z.object({
  id: z.string(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type BaseEntity = z.infer<typeof BaseEntitySchema>;

/* ---------------------------------------------------------------
   المستخدم (User) — موحد بين الباك إند والفرونت إند
   --------------------------------------------------------------- */

export const UserSchema = BaseEntitySchema.extend({
  email: z.string().email(),
  name: z.string(),
  nameAr: z.string().default(""),
  avatar: z.string().default(""),
  avatarUrl: z.string().optional(),
  role: UserRoleSchema,
  status: MembershipStatusSchema,
  companyId: z.string().nullable(),
  companyName: z.string().nullable(),
  branchId: z.string().nullable(),
  workLocationId: z.string().nullable(),
  locale: z.string().default("en"),
  country: z.string().nullable(),
  onboardingStatus: z.string().nullable(),
  isPlatformAdmin: z.boolean().default(false),
  platformRole: z.string().nullable(),
  /** معرفات البوابات المسموحة لهذه العضوية (تتوافق مع PortalId في الفرونت إند) */
  portalAccess: z.array(z.string()).nullable(),
  portalSubRoles: z.record(z.string(), z.unknown()).nullable(),
  customPermissions: z.array(z.string()).default([]),
});
export type User = z.infer<typeof UserSchema>;

/* ---------------------------------------------------------------
   إعدادات الشركة (Company Settings) — موحد
   --------------------------------------------------------------- */

export const LocalizationSchema = z.object({
  locale: z.string().default("en"),
  timezone: z.string().default("Asia/Riyadh"),
  dateFormat: z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]).default("DD/MM/YYYY"),
  timeFormat: z.enum(["12h", "24h"]).default("12h"),
});
export type Localization = z.infer<typeof LocalizationSchema>;

export const NotificationPreferencesSchema = z.object({
  email: z.boolean().default(true),
  push: z.boolean().default(true),
  inApp: z.boolean().default(true),
  allowedTypes: z.array(z.string()).default([]),
});
export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

export const CompanyProfileSchema = z.object({
  name: z.string().min(2),
  nameAr: z.string().default(""),
  logoUrl: z.string().url().optional().nullable(),
  address: z.string().optional(),
  commercialRegister: z.string().optional(),
  taxNumber: z.string().optional(),
  email: z.string().email().optional().nullable(),
  phone: z.string().optional(),
  website: z.string().url().optional().nullable(),
});
export type CompanyProfile = z.infer<typeof CompanyProfileSchema>;

export const CurrencySchema = z.object({
  code: z.string().length(3),
  symbol: z.string(),
  name: z.string(),
  isDefault: z.boolean().default(false),
});
export type Currency = z.infer<typeof CurrencySchema>;

export const TaxSettingsSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  rate: z.number().min(0).max(100),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type TaxSettings = z.infer<typeof TaxSettingsSchema>;

export const PaymentMethodSchema = z.object({
  id: z.string(),
  name: z.string(),
  details: z.string().optional(),
  isActive: z.boolean().default(true),
});
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const CompanySettingsSchema = z.object({
  companyProfile: CompanyProfileSchema,
  currencies: z.array(CurrencySchema),
  taxes: z.array(TaxSettingsSchema),
  paymentMethods: z.array(PaymentMethodSchema),
  notificationPreferences: NotificationPreferencesSchema,
  localization: LocalizationSchema,
});
export type CompanySettings = z.infer<typeof CompanySettingsSchema>;

/* ---------------------------------------------------------------
   تفضيلات المستخدم (User Preferences) — مستمدة من الإعدادات
   --------------------------------------------------------------- */

export const UserPreferencesSchema = z.object({
  theme: z.string().default("light"),
  language: z.string().default("en"),
  notifications: NotificationPreferencesSchema.default({
    email: true,
    push: true,
    inApp: true,
    allowedTypes: [],
  }),
});
export type UserPreferences = z.infer<typeof UserPreferencesSchema>;

/* ---------------------------------------------------------------
   خطأ واجهة برمجة التطبيقات (تطابق ApiError في الفرونت إند)
   --------------------------------------------------------------- */

export const ApiErrorSchema = z.object({
  message: z.string(),
  statusCode: z.number(),
  errors: z.record(z.string(), z.array(z.string())).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
