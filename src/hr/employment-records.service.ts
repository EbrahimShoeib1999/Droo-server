import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { EmploymentContractType, SalaryBasis, PaymentMethod } from "@prisma/client";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";

export interface CreateContractInput {
  type: EmploymentContractType;
  startDate: string;
  endDate?: string | null;
  salary: number;
  salaryBasis?: SalaryBasis;
  paymentMethod?: PaymentMethod;
  currency?: string;
  notes?: string;
}

function dateOnly(value: string, field: string): Date {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${field} is not a valid date`);
  return date;
}

/** Contracts and the salary history behind them. Pay is visible to HR and to the person it belongs to. */
@Injectable()
export class EmploymentRecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  private async assertEmployeeScope(companyId: string, employeeId: string, access?: AccessContext) {
    if (!access || !this.scopes) return;
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId, deletedAt: null },
      select: { userId: true },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    await this.scopes.assertInScope(access, "people.employees", "userId", employee.userId);
  }

  private async readable(companyId: string, employeeId: string, user: any) {
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId, deletedAt: null },
    });
    if (!employee) throw new NotFoundException("Employee not found");
    const own = employee.userId === (user.userId || user.id);
    if (!own && !user.permissions?.includes("people.manage_employees") && !user.permissions?.includes("people.view_salary")) {
      throw new ForbiddenException("Cannot view another employee's contracts or salary");
    }
    return employee;
  }

  async salaryHistory(companyId: string, employeeId: string, user: any) {
    await this.readable(companyId, employeeId, user);
    return this.prisma.employeeSalaryHistory.findMany({
      where: { companyId, employeeId },
      orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
    });
  }

  async listContracts(companyId: string, employeeId: string, user: any) {
    await this.readable(companyId, employeeId, user);
    return this.prisma.employmentContract.findMany({
      where: { companyId, employeeId },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    });
  }

  /**
   * A new contract replaces the one in force and carries the salary: the old one
   * ends the day before, the employee record takes the new pay, and the change
   * lands in the salary history, all together.
   */
  async createContract(companyId: string, actorId: string, employeeId: string, input: CreateContractInput, access?: AccessContext) {
    await this.assertEmployeeScope(companyId, employeeId, access);
    const startDate = dateOnly(input.startDate, "startDate");
    const endDate = input.endDate ? dateOnly(input.endDate, "endDate") : null;
    if (endDate && endDate <= startDate) throw new BadRequestException("endDate must be after startDate");
    if (input.type === "FIXED_TERM" && !endDate) {
      throw new BadRequestException("A fixed-term contract needs an endDate");
    }
    // the record holds today's pay; a future contract would change it too early
    if (startDate.getTime() > Date.now()) {
      throw new BadRequestException("Register the contract on or after the day it starts");
    }

    const contract = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"contract:" + employeeId}))`;
      const employee = await tx.employee.findFirst({
        where: { id: employeeId, companyId, deletedAt: null },
      });
      if (!employee) throw new NotFoundException("Employee not found");
      if (employee.employmentStatus === "TERMINATED") {
        throw new BadRequestException("A terminated employee cannot get a new contract");
      }
      const currency = input.currency?.trim().toUpperCase() || employee.currency;
      const active = await tx.employmentContract.findFirst({
        where: { companyId, employeeId, status: "ACTIVE" },
      });
      if (active && active.startDate >= startDate) {
        throw new ConflictException("The new contract must start after the one in force");
      }
      if (active) {
        await tx.employmentContract.update({
          where: { id: active.id },
          data: {
            status: "ENDED",
            endDate: new Date(startDate.getTime() - 86400000),
            endedAt: new Date(),
            endedById: actorId,
            endReason: "Replaced by a new contract",
          },
        });
      }
      const created = await tx.employmentContract.create({
        data: {
          companyId,
          employeeId,
          type: input.type,
          startDate,
          endDate,
          salary: input.salary,
          salaryBasis: input.salaryBasis ?? employee.salaryBasis,
          paymentMethod: input.paymentMethod ?? employee.paymentMethod,
          currency,
          notes: input.notes?.trim() || null,
          createdById: actorId,
        },
      });
      const salaryBasis = input.salaryBasis ?? employee.salaryBasis;
      const paymentMethod = input.paymentMethod ?? employee.paymentMethod;
      if (employee.salary !== input.salary || employee.currency !== currency || employee.salaryBasis !== salaryBasis || employee.paymentMethod !== paymentMethod) {
        await tx.employee.update({
          where: { id: employeeId },
          data: { salary: input.salary, currency, salaryBasis, paymentMethod },
        });
        await tx.employeeSalaryHistory.create({
          data: {
            companyId,
            employeeId,
            previousSalary: employee.salary,
            newSalary: input.salary,
            salaryBasis,
            paymentMethod,
            currency,
            reason: "New contract",
            changedById: actorId,
            effectiveFrom: startDate,
          },
        });
      }
      return created;
    });
    await this.audit.record(companyId, actorId, {
      action: "EMPLOYMENT_CONTRACT_CREATED",
      resourceType: "EmploymentContract",
      resourceId: contract.id,
      after: { employeeId, type: contract.type, startDate: input.startDate, endDate: input.endDate ?? null },
    });
    return contract;
  }

  async endContract(
    companyId: string,
    actorId: string,
    employeeId: string,
    contractId: string,
    input: { endDate?: string; reason: string },
    access?: AccessContext,
  ) {
    await this.assertEmployeeScope(companyId, employeeId, access);
    const contract = await this.prisma.employmentContract.findFirst({
      where: { id: contractId, employeeId, companyId },
    });
    if (!contract) throw new NotFoundException("Contract not found");
    const endDate = input.endDate
      ? dateOnly(input.endDate, "endDate")
      : new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (endDate < contract.startDate) throw new BadRequestException("endDate must not be before startDate");
    const ended = await this.prisma.employmentContract.updateMany({
      where: { id: contractId, companyId, status: "ACTIVE" },
      data: {
        status: "ENDED",
        endDate,
        endedAt: new Date(),
        endedById: actorId,
        endReason: input.reason.trim(),
      },
    });
    if (ended.count !== 1) throw new ConflictException("This contract has already ended");
    await this.audit.record(companyId, actorId, {
      action: "EMPLOYMENT_CONTRACT_ENDED",
      resourceType: "EmploymentContract",
      resourceId: contractId,
      after: { employeeId, reason: input.reason.trim() },
    });
    return this.prisma.employmentContract.findUniqueOrThrow({ where: { id: contractId } });
  }
}
