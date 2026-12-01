import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Type } from "class-transformer";
import { PrismaService } from "../common/prisma.service";

export class CreateLeaveRequestDto {
  employeeId!: string;
  companyId!: string;
  type!: string;

  @Type(() => Date)
  startDate?: Date;

  @Type(() => Date)
  endDate?: Date;

  reason!: string;
}

export class UpdateLeaveRequestDto {
  status?: string;
}

@Injectable()
export class LeaveRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async findEmployeeByUserId(userId: string, companyId: string) {
    return this.prisma.employee.findFirst({
      where: { userId, companyId, deletedAt: null },
    });
  }

  async create(data: CreateLeaveRequestDto, requestingUserCompanyId: string, callerUser?: any) {
    // The user can only create leave requests for employees in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a leave request for a company you are not a member of");
    }

    const employee = await this.prisma.employee.findUnique({
      where: { id: data.employeeId, companyId: data.companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    // Verify self-service vs people.approve_leave / people.manage_employees
    if (callerUser) {
      const callerUserId = callerUser.userId || callerUser.id;
      if (employee.userId !== callerUserId) {
        const canApprove = callerUser.permissions?.includes("people.approve_leave");
        const canManage = callerUser.permissions?.includes("people.manage_employees");
        if (!canApprove && !canManage) {
          throw new ForbiddenException("Cannot create a leave request for another employee");
        }
      }
    }

    // Parse date fields that arrive as ISO strings from JSON request bodies
    const parsedStartDate = data.startDate ? new Date(data.startDate) : undefined;
    const parsedEndDate = data.endDate ? new Date(data.endDate) : undefined;

    if (parsedEndDate && parsedStartDate && parsedEndDate < parsedStartDate) {
      throw new BadRequestException("End date must be after start date");
    }

    return this.prisma.leaveRequest.create({
      data: {
        employeeId: data.employeeId,
        companyId: data.companyId,
        type: data.type as any,
        startDate: parsedStartDate ?? new Date(),
        endDate: parsedEndDate ?? new Date(),
        reason: data.reason,
        status: "PENDING",
      },
      include: { employee: { include: { user: true } } },
    });
  }

  async findAll(companyId: string, employeeId?: string, status?: string) {
    return this.prisma.leaveRequest.findMany({
      where: {
        companyId,
        ...(employeeId ? { employeeId } : {}),
        ...(status ? { status: status as any } : {}),
      },
      include: { employee: { include: { user: true } }, approvedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
    });
  }

  async findOne(id: string, companyId: string) {
    const leaveRequest = await this.prisma.leaveRequest.findFirst({
      where: { id, companyId },
      include: { employee: { include: { user: true } }, approvedBy: { select: { id: true, name: true, email: true } } },
    });
    if (!leaveRequest) {
      throw new NotFoundException("Leave request not found");
    }
    return leaveRequest;
  }

  async update(id: string, data: UpdateLeaveRequestDto, approvedByUserId: string, companyId: string) {
    const leaveRequest = await this.prisma.leaveRequest.findFirst({
      where: { id, companyId },
      include: { employee: true },
    });
    if (!leaveRequest) {
      throw new NotFoundException("Leave request not found");
    }

    // Invariant: Self-approval prevention
    if (leaveRequest.employee && leaveRequest.employee.userId === approvedByUserId) {
      throw new ForbiddenException("Cannot approve or reject your own leave request");
    }

    return this.prisma.leaveRequest.update({
      where: { id },
      data: {
        ...(data.status !== undefined && { status: data.status as any }),
        ...(data.status && data.status !== "PENDING" && { approvedById: approvedByUserId, approvedAt: new Date() }),
      },
    });
  }
}
