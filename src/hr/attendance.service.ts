import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Type } from "class-transformer";
import { PrismaService } from "../common/prisma.service";
import { AttendanceLatePoliciesService } from "./attendance-late-policies.service";

export class CreateAttendanceDto {
  employeeId!: string;
  companyId!: string;

  @Type(() => Date)
  date?: Date;

  @Type(() => Date)
  checkIn?: Date;

  @Type(() => Date)
  checkOut?: Date;

  status?: string;
  location?: string;
  notes?: string;
}

export class UpdateAttendanceDto {
  @Type(() => Date)
  checkOut?: Date;
  status?: string;
  notes?: string;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly latePolicies: AttendanceLatePoliciesService,
  ) {}

  async findEmployeeByUserId(userId: string, companyId: string) {
    return this.prisma.employee.findFirst({
      where: { userId, companyId, deletedAt: null },
    });
  }

  async create(data: CreateAttendanceDto, requestingUserCompanyId: string, callerUser?: any) {
    // The user can only record attendance for employees in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot record attendance for a company you are not a member of");
    }

    const employee = await this.prisma.employee.findUnique({
      where: { id: data.employeeId, companyId: data.companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    // Verify self-service vs people.correct_attendance
    if (callerUser) {
      const callerUserId = callerUser.userId || callerUser.id;
      if (employee.userId !== callerUserId) {
        const hasCorrectPerm = callerUser.permissions?.includes("people.correct_attendance");
        if (!hasCorrectPerm) {
          throw new ForbiddenException(
            "Cannot record attendance for another employee without people.correct_attendance permission",
          );
        }
      }
    }

    // Parse date fields that arrive as ISO strings from JSON request bodies
    const parsedDate = data.date ? new Date(data.date) : new Date();
    const parsedCheckIn = data.checkIn ? new Date(data.checkIn) : null;
    const parsedCheckOut = data.checkOut ? new Date(data.checkOut) : null;

    const date = parsedDate;
    const existing = await this.prisma.attendance.findFirst({
      where: { employeeId: data.employeeId, date },
    });
    if (existing) {
      throw new BadRequestException("Attendance record already exists for this date");
    }

    let lateMinutes = 0;
    if (parsedCheckIn) {
      // Resolve the effective late policy (branch-specific > company-wide >
      // built-in default) instead of a hardcoded 9 AM start.
      const policy = await this.latePolicies.resolve(
        data.companyId,
        employee.branchId ?? null,
        date,
      );
      lateMinutes = this.latePolicies.computeLateMinutes(parsedCheckIn, policy, date);
    }

    return this.prisma.attendance.create({
      data: {
        employeeId: data.employeeId,
        companyId: data.companyId,
        date,
        checkIn: parsedCheckIn ?? null,
        checkOut: parsedCheckOut ?? null,
        status: data.status ?? "present",
        lateMinutes,
        location: data.location ?? null,
        notes: data.notes ?? null,
      },
      include: { employee: { include: { user: true } } },
    });
  }

  async findAll(companyId: string, employeeId?: string) {
    return this.prisma.attendance.findMany({
      where: {
        companyId,
        ...(employeeId ? { employeeId } : {}),
      },
      include: { employee: { include: { user: true } } },
      orderBy: { date: "desc" },
    });
  }

  async findOne(id: string, companyId: string) {
    const attendance = await this.prisma.attendance.findFirst({
      where: { id, companyId },
      include: { employee: { include: { user: true } } },
    });
    if (!attendance) {
      throw new NotFoundException("Attendance record not found");
    }
    return attendance;
  }

  async update(id: string, data: UpdateAttendanceDto, companyId: string) {
    const attendance = await this.prisma.attendance.findFirst({
      where: { id, companyId },
    });
    if (!attendance) {
      throw new NotFoundException("Attendance record not found");
    }

    return this.prisma.attendance.update({
      where: { id },
      data: {
        ...(data.checkOut !== undefined && { checkOut: data.checkOut ? new Date(data.checkOut) : null }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.notes !== undefined && { notes: data.notes }),
      },
    });
  }
}
