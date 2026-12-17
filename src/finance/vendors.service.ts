import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { IsBoolean, IsEmail, IsOptional, IsString } from "class-validator";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";

export class CreateVendorDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class UpdateVendorDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/**
 * Vendors are the other side of a purchase: a bill points at one, and the name
 * on the bill comes from here instead of being retyped on every document.
 */
@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    companyId: string,
    filters: { search?: string; page?: number; limit?: number; active?: boolean } = {},
  ) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
    const where: any = { companyId };
    if (filters.active !== undefined) where.active = filters.active;
    if (filters.search) {
      const q = filters.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { specialty: { contains: q, mode: "insensitive" } },
      ];
    }

    const [records, total] = await Promise.all([
      this.prisma.fmVendor.findMany({
        where,
        orderBy: { name: "asc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.fmVendor.count({ where }),
    ]);

    return { records, items: records, total, page, limit };
  }

  async findOne(companyId: string, id: string) {
    const vendor = await this.prisma.fmVendor.findFirst({ where: { id, companyId } });
    if (!vendor) throw new NotFoundException("Vendor not found");
    return vendor;
  }

  async create(companyId: string, dto: CreateVendorDto, actorId?: string) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException("Vendor name is required");
    const duplicate = await this.prisma.fmVendor.findFirst({
      where: { companyId, name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
    if (duplicate) {
      throw new BadRequestException(`A vendor named "${name}" already exists`);
    }

    const vendor = await this.prisma.fmVendor.create({
      data: {
        companyId,
        name,
        specialty: dto.specialty ?? null,
        phone: dto.phone ?? null,
        email: dto.email ?? null,
        notes: dto.notes ?? null,
        active: dto.active ?? true,
      },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "VENDOR_CREATED",
      resourceType: "FmVendor",
      resourceId: vendor.id,
      after: { name: vendor.name, email: vendor.email, phone: vendor.phone },
    });

    return vendor;
  }

  async update(companyId: string, id: string, dto: UpdateVendorDto, actorId?: string) {
    const before = await this.findOne(companyId, id);
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) throw new BadRequestException("Vendor name cannot be empty");
      const duplicate = await this.prisma.fmVendor.findFirst({
        where: { companyId, id: { not: id }, name: { equals: name, mode: "insensitive" } },
        select: { id: true },
      });
      if (duplicate) throw new BadRequestException(`A vendor named "${name}" already exists`);
    }

    const vendor = await this.prisma.fmVendor.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name.trim() }),
        ...(dto.specialty !== undefined && { specialty: dto.specialty }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
        ...(dto.email !== undefined && { email: dto.email }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
        ...(dto.active !== undefined && { active: dto.active }),
      },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "VENDOR_UPDATED",
      resourceType: "FmVendor",
      resourceId: id,
      before: { name: before.name, email: before.email, phone: before.phone, active: before.active },
      after: { name: vendor.name, email: vendor.email, phone: vendor.phone, active: vendor.active },
    });

    return vendor;
  }

  /** A vendor with bills behind it is deactivated, never deleted: the history stays readable. */
  async remove(companyId: string, id: string, actorId?: string) {
    const vendor = await this.findOne(companyId, id);
    const bills = await this.prisma.bill.count({ where: { companyId, vendorId: id, deletedAt: null } });
    if (bills > 0) {
      const deactivated = await this.prisma.fmVendor.update({
        where: { id },
        data: { active: false },
      });
      await this.audit.record(companyId, actorId ?? "system", {
        action: "VENDOR_DEACTIVATED",
        resourceType: "FmVendor",
        resourceId: id,
        before: { active: vendor.active },
        after: { active: false, reason: `${bills} bills reference this vendor` },
      });
      return { removed: false, deactivated: true, bills, vendor: deactivated };
    }

    await this.prisma.fmVendor.delete({ where: { id } });
    await this.audit.record(companyId, actorId ?? "system", {
      action: "VENDOR_DELETED",
      resourceType: "FmVendor",
      resourceId: id,
      before: { name: vendor.name },
    });
    return { removed: true, deactivated: false, bills: 0 };
  }
}
