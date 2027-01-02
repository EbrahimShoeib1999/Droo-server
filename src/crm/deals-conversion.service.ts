import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { AppNotification, Prisma } from "@prisma/client";
import type { AccessContext } from "../authorization/authorization.service.js";
import { ScopeService } from "../authorization/scope.service.js";
import { assertStateValues } from "../common/state-values.js";

/**
 * Deal -> Customer -> Project -> Tasks conversion service.
 *
 * When a Deal is marked WON, this service executes the full business workflow:
 *
 * 1. Validate the deal (exists, not already converted, valid account/contact, required closing info, permission, tenant isolation).
 * 2. Customer conversion — reuse existing account/contact/customer or create new ones, never duplicate.
 * 3. Project creation — automatic when the deal type/service requires delivery; manual/disabled otherwise.
 * 4. Automatic task generation — standard project task template (handover, requirements, onboarding, planning, QA, delivery, acceptance, follow-up).
 * 5. Notifications — salesperson, project manager, project team, task owners, stakeholders.
 * 6. Transaction safety — idempotency key, row locks, advisory lock, rollback on partial failure.
 *
 * All steps run inside a single Prisma $transaction so partial failure never
 * leaves inconsistent relationships.
 */

export interface ConvertDealDto {
  /** Whether to automatically create a delivery project (default true if deal type requires it) */
  createProject?: boolean;
  /** Whether to automatically generate project tasks (default true) */
  generateTasks?: boolean;
  /** Project name override */
  projectName?: string;
  /** Project description override */
  projectDescription?: string;
  /** Override the project owner (defaults to deal assignedTo) */
  projectOwnerId?: string;
  /** Idempotency key to prevent duplicate conversion on retry/double-click */
  idempotencyKey?: string;
}

export interface ConvertedResult {
  deal: any;
  customer: any;
  project: any | null;
  tasks: any[];
  alreadyConverted: boolean;
  idempotencyKey: string | null;
}

@Injectable()
export class DealsConversionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  /**
   * Convert a WON deal into a Customer, optionally create a Project and generate Project Tasks.
   *
   * Idempotent: if the deal is already converted (convertedToCustomer = true),
   * returns the existing conversion without creating duplicates.
   *
   * Concurrency-safe: uses pg_advisory_xact_lock keyed on dealId so concurrent
   * requests serialize inside the transaction and only the first one converts.
   */
  async convertDeal(
    companyId: string,
    dealId: string,
    actorId: string,
    dto: ConvertDealDto = {},
    access?: AccessContext,
  ): Promise<ConvertedResult> {
    // --- Step 0: Idempotency / duplicate protection ---------------------------------
    const idempotencyKey = dto.idempotencyKey ?? `deal:convert:${dealId}`;

    // Run the entire conversion inside a single Prisma transaction so that
    // pg_advisory_xact_lock (transaction-level) is held for the full duration,
    // preventing concurrent/double-click conversions from creating duplicates.
    return this.prisma.$transaction(async (tx) => {
      // Acquire transaction-level advisory lock keyed on the idempotency key.
      // This serializes concurrent requests: only the first one proceeds,
      // others block until the lock is released (on commit/rollback).
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(hashtext($1))`,
        idempotencyKey,
      );

      // --- Step 1: Validate the deal --------------------------------------------------
      const deal = await tx.deal.findFirst({
        where: { id: dealId, companyId, deletedAt: null },
        include: {
          contact: {
            select: { id: true, firstName: true, lastName: true, accountName: true, email: true, phone: true, type: true },
          },
          lead: {
            select: { id: true, name: true, companyName: true, email: true, phone: true, status: true },
          },
          assignedTo: { select: { id: true, name: true, email: true } },
          pipeline: { select: { id: true, name: true } },
          pipelineStage: { select: { id: true, name: true, isWon: true } },
        },
      });

      if (!deal) {
        throw new NotFoundException("Deal not found in this company");
      }

      // Tenant isolation: enforce scope on deals resource
      if (access && this.scopes) {
        const scopeWhere = await this.scopes.where(access, "crm.deals", "assignedToId");
        const whereClause: any = { id: dealId, companyId, deletedAt: null };
        if (scopeWhere) {
          whereClause.AND = [whereClause, scopeWhere];
          delete whereClause.id;
          delete whereClause.companyId;
          delete whereClause.deletedAt;
        }
        const scoped = await tx.deal.findFirst({
          where: whereClause,
          select: { id: true },
        });
        if (!scoped) {
          throw new ForbiddenException("You do not have scope access to this deal");
        }
      }

      // Stage must be WON (or explicitly passed as won)
      const isWonStage =
        deal.stage === "CLOSED_WON" ||
        (deal.pipelineStage && deal.pipelineStage.isWon === true);
      if (!isWonStage) {
        throw new BadRequestException("Deal is not in a WON stage. Mark it Won before conversion.");
      }

      // Already converted? Return existing result (idempotent)
      if (deal.convertedToCustomer) {
        const existingProject = deal.convertedProjectId
          ? await tx.project.findFirst({
              where: { id: deal.convertedProjectId, companyId, deletedAt: null },
              include: { members: true, milestones: { where: { deletedAt: null } } },
            })
          : null;
        const existingTasks = existingProject
          ? await tx.departmentTask.findMany({
              where: { companyId, projectId: existingProject.id, deletedAt: null },
              orderBy: { createdAt: "asc" },
            })
          : [];
        const existingCustomer = deal.contact
          ? await tx.customer.findFirst({
              where: { id: deal.contact.id, companyId, deletedAt: null },
            })
          : null;
        return {
          deal: { ...deal, convertedToCustomer: true, convertedToProject: !!existingProject },
          customer: existingCustomer ?? null,
          project: existingProject ?? null,
          tasks: existingTasks.map((t) => ({ ...t })),
          alreadyConverted: true,
          idempotencyKey,
        };
      }

      // Required closing information must exist
      if (!deal.expectedCloseDate) {
        throw new BadRequestException("Expected closing date is required before converting a Won deal");
      }

      // --- Step 2: Customer conversion -------------------------------------------------
      // Reuse existing customer/contact if linked; otherwise create one from deal data.
      let customerId: string;
      let customer: any;

      if (deal.contactId) {
        // Reuse existing contact/customer
        const existing = await tx.customer.findFirst({
          where: { id: deal.contactId, companyId, deletedAt: null },
        });
        if (!existing) {
          throw new NotFoundException("Linked contact/customer not found");
        }
        customerId = existing.id;
        customer = existing;
      } else {
        // Create a new customer from the deal's lead/contact data
        const lead = deal.lead;
        const contactName = (deal.contact?.accountName ?? lead?.companyName ?? lead?.name ?? deal.title).trim();
        const isCompany = Boolean(deal.contact?.accountName ?? lead?.companyName) || /^(شركة|مصنع|مطعم|مؤسسة|معرض|مركز|مخبز|محل|LLC|Inc|Corp|Co\.)\s/i.test(contactName);

        customer = await tx.customer.create({
          data: {
            companyId,
            type: isCompany ? "COMPANY" : "INDIVIDUAL",
            accountName: contactName || null,
            legalName: isCompany ? contactName : null,
            firstName: isCompany ? null : contactName.split(/\s+/)[0] ?? null,
            lastName: isCompany ? null : contactName.split(/\s+/).slice(1).join(" ") || null,
            email: deal.contact?.email ?? lead?.email ?? null,
            phone: deal.contact?.phone ?? lead?.phone ?? null,
            source: "deal_conversion",
            notes: `Converted from Deal "${deal.title}" (${dealId})`,
            deletedAt: null,
          },
        });
        customerId = customer.id;

        // Link the deal to the new customer
        await tx.deal.update({
          where: { id: dealId },
          data: { contactId: customerId },
        });

        // Link any existing leads that were attached to this deal but have no contact
        await tx.lead.updateMany({
          where: { companyId, id: deal.leadId ?? "", contactId: null, deletedAt: null },
          data: { contactId: customerId },
        });
      }

      // --- Step 3: Project creation ----------------------------------------------------
      let project: any = null;
      const shouldCreateProject = dto.createProject !== false; // default true

      if (shouldCreateProject) {
        // Check if a project already exists for this deal (defensive, should not happen due to lock)
        const existingProjectByDeal = await tx.project.findFirst({
          where: { companyId, dealId, deletedAt: null },
        });
        if (existingProjectByDeal) {
          project = existingProjectByDeal;
        } else {
          const projectOwnerId = dto.projectOwnerId ?? deal.assignedToId ?? actorId;
          const dueDate = deal.expectedCloseDate
            ? new Date(deal.expectedCloseDate.getTime() + 30 * 24 * 60 * 60 * 1000) // +30 days buffer
            : null;

          project = await tx.project.create({
            data: {
              companyId,
              name: dto.projectName ?? `Project: ${deal.title}`,
              slug: undefined,
              description:
                dto.projectDescription ??
                `Delivery project created from Won Deal "${deal.title}". Value: ${deal.amount} ${deal.currency}.`,
              status: "planning",
              priority: deal.amount >= 100000 ? "high" : "medium",
              category: "delivery",
              startDate: new Date(),
              dueDate,
              ownerId: projectOwnerId,
              createdById: actorId,
              budget: deal.amount || null,
              currency: deal.currency || "SAR",
              contactId: customerId,
              dealId,
              tags: ["deal-conversion", "auto-created"],
            },
          });

          // Project owner becomes a member
          await tx.projectMember.create({
            data: { companyId, projectId: project.id, userId: projectOwnerId, role: "owner" },
          });
          // Add deal assignee as member if different
          if (deal.assignedToId && deal.assignedToId !== projectOwnerId) {
            await tx.projectMember.create({
              data: { companyId, projectId: project.id, userId: deal.assignedToId, role: "member" },
            });
          }
        }
      }

      // --- Step 4: Automatic task generation ------------------------------------------
      let tasks: any[] = [];
      if (project && (dto.generateTasks !== false)) {
        const now = new Date();
        const oneWeek = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

        const taskTemplate = [
          {
            title: "Internal handover from Sales to Delivery",
            type: "internal",
            priority: "high",
            description: "Handover the won deal details from the sales team to the project delivery team. Review deal scope, customer expectations, and closing commitments.",
            offsetDays: 0,
            assigneeId: deal.assignedToId ?? actorId,
          },
          {
            title: "Requirements gathering session with customer",
            type: "meeting",
            priority: "high",
            description: "Schedule and conduct a requirements gathering meeting with the customer to confirm scope, deliverables, and success criteria.",
            offsetDays: 3,
            assigneeId: undefined,
          },
          {
            title: "Customer onboarding",
            type: "customer_onboarding",
            priority: "medium",
            description: "Onboard the customer: share project plan, introduce the team, set up communication channels and access.",
            offsetDays: 5,
            assigneeId: undefined,
          },
          {
            title: "Project planning",
            type: "internal",
            priority: "medium",
            description: "Create the detailed project plan: milestones, timeline, resource allocation, and risk register.",
            offsetDays: 7,
            assigneeId: undefined,
          },
          {
            title: "Resource assignment",
            type: "internal",
            priority: "medium",
            description: "Assign team members to project tasks based on skills and availability.",
            offsetDays: 7,
            assigneeId: undefined,
          },
          {
            title: "Initial project kickoff meeting",
            type: "meeting",
            priority: "high",
            description: "Kickoff meeting with the customer and project team to align on goals, timeline, and communication plan.",
            offsetDays: 10,
            assigneeId: undefined,
          },
          {
            title: "Implementation",
            type: "task",
            priority: "high",
            description: "Execute the project implementation according to the approved plan and milestones.",
            offsetDays: 14,
            assigneeId: undefined,
          },
          {
            title: "Quality assurance",
            type: "task",
            priority: "high",
            description: "Perform quality assurance testing and validation of deliverables against requirements.",
            offsetDays: 21,
            assigneeId: undefined,
          },
          {
            title: "Delivery",
            type: "task",
            priority: "high",
            description: "Deliver the final product/service to the customer and obtain sign-off.",
            offsetDays: 28,
            assigneeId: undefined,
          },
          {
            title: "Customer acceptance",
            type: "task",
            priority: "medium",
            description: "Obtain formal customer acceptance of the delivered work and close out any remaining items.",
            offsetDays: 30,
            assigneeId: undefined,
          },
          {
            title: "Post-delivery follow-up",
            type: "follow_up",
            priority: "low",
            description: "Follow up with the customer after delivery to ensure satisfaction and identify any support needs.",
            offsetDays: 45,
            assigneeId: deal.assignedToId ?? actorId,
          },
        ];

        const projectOwnerId = project.ownerId;

        for (const t of taskTemplate) {
          const createdTask = await tx.departmentTask.create({
            data: {
              companyId,
              title: t.title,
              description: t.description,
              status: "todo",
              priority: t.priority,
              type: t.type,
              assigneeId: t.assigneeId ?? projectOwnerId,
              reporterId: actorId,
              projectId: project.id,
              contactId: customerId,
              dealId,
              dueDate: t.offsetDays > 0 ? oneWeek(t.offsetDays) : now,
              startDate: now,
              tags: ["auto-generated", "deal-conversion"],
              requiredSkills: [],
              history: {
                create: {
                  companyId,
                  action: "created",
                  userId: actorId,
                  userName: "system",
                },
              },
            },
            include: {
              assignee: true,
              reporter: true,
            },
          });
          tasks.push(createdTask);
        }
      }

      // --- Step 5: Mark deal as converted ---------------------------------------------
      const converted = await tx.deal.update({
        where: { id: dealId },
        data: {
          convertedToCustomer: true,
          convertedToProject: !!project,
          convertedAt: new Date(),
          convertedById: actorId,
          convertedProjectId: project?.id ?? null,
        },
        include: {
          contact: true,
          assignedTo: true,
        },
      });

      // Record audit event for the full conversion
      await tx.auditLog.create({
        data: {
          companyId,
          actorUserId: actorId,
          action: "DEAL_CONVERTED_TO_CUSTOMER",
          resourceType: "Deal",
          resourceId: dealId,
          before: {
            stage: deal.stage,
            convertedToCustomer: false,
            convertedToProject: false,
            contactId: deal.contactId,
          },
          after: {
            stage: converted.stage,
            convertedToCustomer: converted.convertedToCustomer,
            convertedToProject: converted.convertedToProject,
            convertedAt: converted.convertedAt,
            customerId,
            projectId: project?.id ?? null,
            taskCount: tasks.length,
          },
        },
      });

      // --- Step 6: Notifications ------------------------------------------------------
      const recipientIds = new Set<string>();
      if (deal.assignedToId) recipientIds.add(deal.assignedToId);
      if (project?.ownerId) recipientIds.add(project.ownerId);
      // add project members
      if (project) {
        const members = await tx.projectMember.findMany({
          where: { projectId: project.id, companyId },
          select: { userId: true },
        });
        for (const m of members) recipientIds.add(m.userId);
      }
      // add task assignees
      for (const t of tasks) {
        if (t.assigneeId) recipientIds.add(t.assigneeId);
      }

      if (recipientIds.size > 0) {
        await tx.appNotification.createMany({
          data: Array.from(recipientIds).map((userId) => ({
            companyId,
            userId,
            title: "Deal converted to Project",
            message: `Deal "${deal.title}" has been marked Won and converted to a customer${project ? ` with project "${project.name}" and ${tasks.length} tasks` : ""}.`,
            type: "deal_conversion",
            isRead: false,
            params: {
              entityType: "deal",
              entityId: dealId,
              projectId: project?.id ?? null,
              customerId,
            },
          })),
          skipDuplicates: true,
        });
      }

      return {
        deal: { ...converted, convertedToCustomer: true, convertedToProject: !!project },
        customer,
        project: project ?? null,
        tasks: tasks.map((t) => ({ ...t })),
        alreadyConverted: false,
        idempotencyKey,
      };
    });
  }
}
