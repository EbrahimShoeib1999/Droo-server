import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { Prisma } from "@prisma/client";

export interface AttendanceNotificationPreferences {
  checkInReminder: boolean;
  checkOutReminder: boolean;
  lateWarning: boolean;
  breakReminder: boolean;
  dailyReportReminder: boolean;
  managerLateAlert: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  inAppEnabled: boolean;
}

@Injectable()
export class AttendanceNotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async getPreferences(companyId: string, userId: string): Promise<AttendanceNotificationPreferences> {
    const pref = await this.prisma.notificationPreference.findUnique({
      where: { companyId_userId: { companyId, userId } },
    });
    if (!pref) {
      return this.getDefaultPreferences();
    }
    return {
      checkInReminder: true,
      checkOutReminder: true,
      lateWarning: true,
      breakReminder: true,
      dailyReportReminder: true,
      managerLateAlert: true,
      emailEnabled: pref.emailEnabled,
      pushEnabled: pref.pushEnabled,
      inAppEnabled: pref.inAppEnabled,
    };
  }

  async updatePreferences(companyId: string, userId: string, prefs: Partial<AttendanceNotificationPreferences>) {
    const current = await this.getPreferences(companyId, userId);
    const merged = { ...current, ...prefs };
    await this.prisma.notificationPreference.upsert({
      where: { companyId_userId: { companyId, userId } },
      update: {
        emailEnabled: merged.emailEnabled,
        pushEnabled: merged.pushEnabled,
        inAppEnabled: merged.inAppEnabled,
        updatedAt: new Date(),
      },
      create: {
        companyId,
        userId,
        emailEnabled: merged.emailEnabled,
        pushEnabled: merged.pushEnabled,
        inAppEnabled: merged.inAppEnabled,
      },
    });
    return merged;
  }

  private getDefaultPreferences(): AttendanceNotificationPreferences {
    return {
      checkInReminder: true,
      checkOutReminder: true,
      lateWarning: true,
      breakReminder: true,
      dailyReportReminder: true,
      managerLateAlert: true,
      emailEnabled: true,
      pushEnabled: true,
      inAppEnabled: true,
    };
  }

  async sendLateAlert(companyId: string, employeeId: string, lateMinutes: number, date: Date) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } },
        manager: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } }
      },
    });
    if (!employee) return;

    // Notify employee
    const empPrefs = await this.getPreferences(companyId, employee.userId);
    if (empPrefs.lateWarning && empPrefs.inAppEnabled) {
      await this.createNotification(
        companyId,
        employee.userId,
        "ATTENDANCE_LATE_WARNING",
        `You checked in ${lateMinutes} minutes late on ${date.toLocaleDateString()}.`,
        { employeeId, lateMinutes, date: date.toISOString() }
      );
    }

    // Notify manager
    if (employee.manager?.userId) {
      const mgrPrefs = await this.getPreferences(companyId, employee.manager.userId);
      if (mgrPrefs.managerLateAlert && mgrPrefs.inAppEnabled) {
        await this.createNotification(
          companyId,
          employee.manager.userId,
          "ATTENDANCE_LATE_ALERT",
          `${employee.user?.name || employee.user?.email} checked in ${lateMinutes} minutes late.`,
          { employeeId, lateMinutes, date: date.toISOString() }
        );
      }
    }
  }

  async sendCheckInReminder(companyId: string, employeeId: string, date: Date) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });
    if (!employee) return;

    const prefs = await this.getPreferences(companyId, employee.userId);
    if (prefs.checkInReminder && prefs.inAppEnabled) {
      await this.createNotification(
        companyId,
        employee.userId,
        "ATTENDANCE_CHECKIN_REMINDER",
        `Don't forget to check in for ${date.toLocaleDateString()}.`,
        { employeeId, date: date.toISOString() }
      );
    }
  }

  async sendCheckOutReminder(companyId: string, employeeId: string, date: Date) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });
    if (!employee) return;

    const prefs = await this.getPreferences(companyId, employee.userId);
    if (prefs.checkOutReminder && prefs.inAppEnabled) {
      await this.createNotification(
        companyId,
        employee.userId,
        "ATTENDANCE_CHECKOUT_REMINDER",
        `Don't forget to check out for ${date.toLocaleDateString()}.`,
        { employeeId, date: date.toISOString() }
      );
    }
  }

  async sendBreakReminder(companyId: string, employeeId: string) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });
    if (!employee) return;

    const prefs = await this.getPreferences(companyId, employee.userId);
    if (prefs.breakReminder && prefs.inAppEnabled) {
      await this.createNotification(
        companyId,
        employee.userId,
        "ATTENDANCE_BREAK_REMINDER",
        "Time for your scheduled break.",
        { employeeId }
      );
    }
  }

  async sendDailyReportReminder(companyId: string, employeeId: string, date: Date) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });
    if (!employee) return;

    const prefs = await this.getPreferences(companyId, employee.userId);
    if (prefs.dailyReportReminder && prefs.inAppEnabled) {
      await this.createNotification(
        companyId,
        employee.userId,
        "DAILY_REPORT_REMINDER",
        `Submit your daily report for ${date.toLocaleDateString()}.`,
        { employeeId, date: date.toISOString() }
      );
    }
  }

  async sendCorrectionAlert(companyId: string, employeeId: string, correctedByUserId: string, changes: Record<string, { from: unknown; to: unknown }>) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });
    if (!employee) return;

    const prefs = await this.getPreferences(companyId, employee.userId);
    if (prefs.inAppEnabled) {
      await this.createNotification(
        companyId,
        employee.userId,
        "ATTENDANCE_CORRECTION",
        "Your attendance record has been updated by a manager.",
        { employeeId, changes, correctedBy: correctedByUserId }
      );
    }
  }

  private async createNotification(companyId: string, userId: string, type: string, message: string, payload: object) {
    await this.prisma.appNotification.create({
      data: {
        companyId,
        userId,
        title: type.replace(/_/g, " "),
        message,
        type,
        params: payload,
      },
    });
  }

  // Batch methods for scheduled jobs
  async sendDailyLateAlerts(companyId: string, date: Date) {
    const lateInclude = {
      employee: {
        include: {
          user: {
            select: {
              id: true,
              email: true,
              name: true,
              nameAr: true,
              phone: true,
              avatarUrl: true,
              isPlatformAdmin: true,
              platformRole: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          manager: {
            include: {
              user: {
                select: {
                  id: true,
                  email: true,
                  name: true,
                  nameAr: true,
                  phone: true,
                  avatarUrl: true,
                  isPlatformAdmin: true,
                  platformRole: true,
                  createdAt: true,
                  updatedAt: true,
                },
              },
            },
          },
        },
      },
    };

    const attendances = await this.prisma.attendance.findMany({
      where: { companyId, date, lateMinutes: { gt: 0 } },
      include: lateInclude,
    });

    for (const att of attendances) {
      await this.sendLateAlert(companyId, att.employeeId, att.lateMinutes, date);
    }
    return { sent: attendances.length };
  }

  async sendDailyCheckInReminders(companyId: string, date: Date) {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });

    for (const emp of employees) {
      await this.sendCheckInReminder(companyId, emp.id, date);
    }
    return { sent: employees.length };
  }

  async sendDailyCheckOutReminders(companyId: string, date: Date) {
    const openSessions = await this.prisma.attendance.findMany({
      where: { companyId, date, checkOut: null, checkIn: { not: null } },
      include: { employee: { include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
    });

    for (const session of openSessions) {
      await this.sendCheckOutReminder(companyId, session.employeeId, date);
    }
    return { sent: openSessions.length };
  }

  async sendDailyReportReminders(companyId: string, date: Date) {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } }
      },
    });

    for (const emp of employees) {
      const existing = await this.prisma.dailyReport.findFirst({
        where: { companyId, employeeId: emp.id, date },
      });
      if (!existing) {
        await this.sendDailyReportReminder(companyId, emp.id, date);
      }
    }
    return { sent: employees.length };
  }
}
