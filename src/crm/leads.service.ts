import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { LeadStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { IsOptional } from "class-validator";
import { assertStateValues } from "../common/state-values.js";

export class CreateLeadDto {
  companyId!: string;
  name!: string;
  companyName?: string;
  company?: string;
  email?: string;
  phone?: string;
  status?: string;
  source?: string;
  sourceOther?: string;
  serviceCategory?: string;
  priority?: string;
  assignedToId?: string;
  assignedTo?: string;
  contactId?: string;
  notes?: string;
  tags?: string[];
}

export class ConvertLeadBody {
  contactId?: string;

  @IsOptional()
  contactName?: string;

  @IsOptional()
  contactEmail?: string;

  @IsOptional()
  contactPhone?: string;
}

/**
 * The database keeps the enum members (NEW, CLOSED_WON, ...) and they are not
 * changing. The API speaks the client's vocabulary instead: one source of truth
 * for the contract, and the database is never rewritten to match a screen.
 */
const LEAD_STATUS_OUT: Record<string, string> = {
  NEW: "new",
  CONTACTED: "contacted",
  QUALIFIED: "qualified",
  PROPOSAL: "proposal_sent",
  NEGOTIATION: "negotiation",
  CLOSED_WON: "won",
  CLOSED_LOST: "lost",
};

export function leadStatusOut(status?: string | null): string | null {
  if (!status) return null;
  return LEAD_STATUS_OUT[status] ?? status.toLowerCase();
}

function mapLead(lead: any) {
  return lead ? { ...lead, status: leadStatusOut(lead.status) } : lead;
}

export function normalizeBackendStatus(status?: string): LeadStatus {
  if (!status) return LeadStatus.NEW;
  const s = status.toUpperCase();
  if (s === "PROPOSAL_SENT" || s === "PROPOSAL") return LeadStatus.PROPOSAL;
  if (s === "WON" || s === "CLOSED_WON") return LeadStatus.CLOSED_WON;
  if (s === "LOST" || s === "CLOSED_LOST") return LeadStatus.CLOSED_LOST;
  if (Object.values(LeadStatus).includes(s as LeadStatus)) {
    return s as LeadStatus;
  }
  return LeadStatus.NEW;
}

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async create(data: CreateLeadDto, requestingUserCompanyId: string) {
    assertStateValues("Lead", data);
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a lead in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    if (data.contactId) {
      const contact = await this.prisma.customer.findFirst({
        where: { id: data.contactId, companyId: data.companyId, deletedAt: null },
      });
      if (!contact) {
        throw new BadRequestException("Referenced customer/contact does not exist or does not belong to your company");
      }
    }

    let assignedToId: string | null = null;
    const rawAssigned = data.assignedToId || data.assignedTo;
    if (rawAssigned && rawAssigned.trim() !== "") {
      const assignedUser = await this.prisma.user.findFirst({
        where: {
          id: rawAssigned.trim(),
          deletedAt: null,
          memberships: {
            is: {
              companyId: data.companyId,
              status: "ACTIVE",
            },
          },
        },
      });
      if (!assignedUser) {
        throw new BadRequestException("Assigned user does not exist or does not belong to your company");
      }
      assignedToId = assignedUser.id;
    }

    const created = await this.prisma.lead.create({
      data: {
        companyId: data.companyId,
        name: data.name,
        companyName: data.companyName ?? data.company ?? null,
        email: data.email ?? null,
        phone: data.phone ?? null,
        status: normalizeBackendStatus(data.status),
        source: data.source ?? null,
        sourceOther: data.sourceOther ?? null,
        serviceCategory: data.serviceCategory ?? null,
        priority: data.priority ?? "medium",
        assignedToId,
        contactId: data.contactId ?? null,
        notes: data.notes ?? null,
        tags: data.tags ?? Prisma.DbNull,
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        contact: { select: { id: true, firstName: true, lastName: true, accountName: true } },
      },
    });
    return mapLead(created);
  }

  async findAll(companyId: string, query?: { page?: number; limit?: number }, access?: AccessContext) {
    const baseWhere = { companyId, deletedAt: null };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "crm.leads", "assignedToId")
      : null;
    const where = scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere;
    const take = query?.limit ? Math.min(query.limit, 100) : undefined;
    const skip = query?.page && query?.limit ? (query.page - 1) * query.limit : undefined;

    const rows = await this.prisma.lead.findMany({
      where,
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        contact: { select: { id: true, firstName: true, lastName: true, accountName: true } },
      },
      orderBy: { createdAt: "desc" },
      ...(take ? { take } : {}),
      ...(skip ? { skip } : {}),
    });

    if (take !== undefined && query) {
      const total = await this.prisma.lead.count({ where });
      return {
        items: rows.map(mapLead),
        total,
        page: query.page ?? 1,
        limit: take,
      };
    }
    return rows.map(mapLead);
  }

  async findOne(id: string, companyId: string, access?: AccessContext) {
    const baseWhere = { id, companyId, deletedAt: null };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "crm.leads", "assignedToId")
      : null;
    const lead = await this.prisma.lead.findFirst({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        contact: { select: { id: true, firstName: true, lastName: true, accountName: true } },
      },
    });
    if (!lead) {
      throw new NotFoundException("Lead not found");
    }
    return mapLead(lead);
  }

  async update(id: string, data: Partial<CreateLeadDto>, companyId: string) {
    assertStateValues("Lead", data);
    const lead = await this.prisma.lead.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!lead) {
      throw new NotFoundException("Lead not found");
    }

    const companyNameVal = data.companyName !== undefined ? data.companyName : data.company;
    const assignedVal = data.assignedToId !== undefined ? data.assignedToId : data.assignedTo;

    if (data.contactId) {
      const contact = await this.prisma.customer.findFirst({
        where: { id: data.contactId, companyId, deletedAt: null },
      });
      if (!contact) {
        throw new BadRequestException("Referenced customer/contact does not exist or does not belong to your company");
      }
    }

    let assignedToId: string | null | undefined = undefined;
    if (assignedVal !== undefined) {
      if (assignedVal && assignedVal.trim() !== "") {
        const assignedUser = await this.prisma.user.findFirst({
          where: {
            id: assignedVal.trim(),
            deletedAt: null,
            memberships: {
              is: {
                companyId,
                status: "ACTIVE",
              },
            },
          },
        });
        if (!assignedUser) {
          throw new BadRequestException("Assigned user does not exist or does not belong to your company");
        }
        assignedToId = assignedUser.id;
      } else {
        assignedToId = null;
      }
    }

    const updated = await this.prisma.lead.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(companyNameVal !== undefined && { companyName: companyNameVal ?? null }),
        ...(data.email !== undefined && { email: data.email ?? null }),
        ...(data.phone !== undefined && { phone: data.phone ?? null }),
        ...(data.status !== undefined && { status: normalizeBackendStatus(data.status) }),
        ...(data.source !== undefined && { source: data.source ?? null }),
        ...(data.sourceOther !== undefined && { sourceOther: data.sourceOther ?? null }),
        ...(data.serviceCategory !== undefined && { serviceCategory: data.serviceCategory ?? null }),
        ...(data.priority !== undefined && { priority: data.priority ?? "medium" }),
        ...(assignedToId !== undefined && { assignedToId }),
        ...(data.contactId !== undefined && { contactId: data.contactId ?? null }),
        ...(data.notes !== undefined && { notes: data.notes ?? null }),
        ...(data.tags !== undefined && { tags: data.tags ?? Prisma.DbNull }),
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        contact: { select: { id: true, firstName: true, lastName: true, accountName: true } },
      },
    });
    return mapLead(updated);
  }

  async remove(id: string, companyId: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!lead) {
      throw new NotFoundException("Lead not found");
    }

    return this.prisma.lead.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  async convert(id: string, dto: ConvertLeadBody, companyId: string, actorId: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!lead) {
      throw new NotFoundException("Lead not found");
    }

    // the button says "convert to contact", so it makes the contact: a caller
    // that already has one sends its id and the lead is linked to that instead
    let contactId = dto.contactId ?? null;
    if (contactId) {
      const existing = await this.prisma.customer.findFirst({
        where: { id: contactId, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) {
        throw new BadRequestException("The contact you sent is not in this company");
      }
    } else {
      // the contact is named after the lead: a lead with a company name becomes a
      // company contact carrying that name, and a person's name is split across
      // first and last so the screen's title is the name, never the phone
      const companyName = (lead.companyName ?? "").trim();
      const personName = (lead.name ?? "").trim();
      // an empty companyName is not a name: || so the person's name is used
      const displayName = (dto.contactName || companyName || personName).trim();
      // a lead called "شركة ..." or "مصنع ..." is a company even without a
      // companyName field: its name stays whole instead of being split into a
      // first name "شركة"
      const BUSINESS_NAME = /^(شركة|شركه|مصنع|مطعم|مؤسسة|مؤسسه|معرض|مركز|مخبز|محل)\s/;
      const isCompany = Boolean(companyName) || BUSINESS_NAME.test(displayName);
      const [firstToken, ...restTokens] = displayName.split(/\s+/).filter(Boolean);
      const created = await this.prisma.customer.create({
        data: {
          companyId,
          type: isCompany ? "COMPANY" : "INDIVIDUAL",
          accountName: displayName || null,
          legalName: isCompany ? displayName : null,
          firstName: isCompany ? null : firstToken ?? null,
          lastName: isCompany ? null : restTokens.length > 0 ? restTokens.join(" ") : null,
          email: dto.contactEmail ?? lead.email ?? null,
          phone: dto.contactPhone ?? lead.phone ?? null,
          deletedAt: null,
        },
      });
      contactId = created.id;
    }

    // everything that was opened from this lead and has no contact yet belongs
    // to the contact the conversion just produced
    const linkedDeals = await this.prisma.deal.updateMany({
      where: { companyId, leadId: id, contactId: null, deletedAt: null },
      data: { contactId },
    });
    const leadDeals = await this.prisma.deal.findMany({
      where: { companyId, leadId: id, deletedAt: null },
      select: { id: true },
    });
    const dealIds = leadDeals.map((deal) => deal.id);
    let linkedQuotations = 0;
    let linkedContracts = 0;
    if (dealIds.length > 0) {
      const quotations = await this.prisma.crmQuotation.updateMany({
        where: { companyId, dealId: { in: dealIds }, contactId: null, deletedAt: null },
        data: { contactId },
      });
      const contracts = await this.prisma.crmContract.updateMany({
        where: { companyId, dealId: { in: dealIds }, contactId: null, deletedAt: null },
        data: { contactId },
      });
      linkedQuotations = quotations.count;
      linkedContracts = contracts.count;
    }

    const converted = await this.prisma.lead.update({
      where: { id },
      data: {
        status: LeadStatus.CLOSED_WON,
        contactId,
      },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "LEAD_CONVERTED",
      resourceType: "Lead",
      resourceId: id,
      before: { status: lead.status, contactId: lead.contactId },
      after: {
        status: converted.status,
        contactId,
        linkedDeals: linkedDeals.count,
        linkedQuotations,
        linkedContracts,
      },
    });

    const contact = await this.prisma.customer.findFirst({ where: { id: contactId } });
    return {
      lead: converted,
      contact,
      contactId,
      linked: {
        deals: linkedDeals.count,
        quotations: linkedQuotations,
        contracts: linkedContracts,
      },
    };
  }
}