import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

@Injectable()
export class TaskValidationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Validates all entity relationships before creating or updating a task.
   * Throws BadRequestException immediately if any reference violates company ownership.
   */
  async validateTaskReferences(
    companyId: string,
    refs: {
      assigneeId?: string | null;
      parentId?: string | null;
      sprintId?: string | null;
      contractId?: string | null;
      dealId?: string | null;
      contactId?: string | null;
      projectId?: string | null;
      serviceItemId?: string | null;
    }
  ): Promise<void> {
    // 1. Validate Assignee belongs to company
    if (refs.assigneeId) {
      const membership = await this.prisma.companyMembership.findFirst({
        where: {
          userId: refs.assigneeId,
          companyId,
          status: "ACTIVE",
        },
      });
      if (!membership) {
        throw new BadRequestException({
          code: "INVALID_ASSIGNEE",
          message:
            "The assigned user does not exist or does not belong to your company organization.",
        });
      }
    }

    // 2. Validate Parent Task belongs to company (Prevent cross-tenant subtask nesting)
    if (refs.parentId) {
      const parentTask = await this.prisma.departmentTask.findFirst({
        where: {
          id: refs.parentId,
          companyId,
          deletedAt: null,
        },
      });
      if (!parentTask) {
        throw new BadRequestException({
          code: "INVALID_PARENT_TASK",
          message: "Referenced parent task not found in your company.",
        });
      }
    }

    // 3. Validate Sprint belongs to company
    if (refs.sprintId) {
      const sprint = await this.prisma.sprint.findFirst({
        where: {
          id: refs.sprintId,
          companyId,
          deletedAt: null,
        },
      });
      if (!sprint) {
        throw new BadRequestException({
          code: "INVALID_SPRINT",
          message: "Referenced sprint not found in your company.",
        });
      }
    }

    // 4. Validate Contract belongs to company
    if (refs.contractId) {
      const contract = await this.prisma.crmContract.findFirst({
        where: {
          id: refs.contractId,
          companyId,
          deletedAt: null,
        },
      });
      if (!contract) {
        throw new BadRequestException({
          code: "INVALID_CONTRACT",
          message: "Referenced contract not found in your company.",
        });
      }
    }

    // 5. Validate Deal belongs to company
    if (refs.dealId) {
      const deal = await this.prisma.deal.findFirst({
        where: {
          id: refs.dealId,
          companyId,
          deletedAt: null,
        },
      });
      if (!deal) {
        throw new BadRequestException({
          code: "INVALID_DEAL",
          message: "Referenced deal not found in your company.",
        });
      }
    }

    // 6. Validate Customer/Contact belongs to company
    if (refs.contactId) {
      const customer = await this.prisma.customer.findFirst({
        where: {
          id: refs.contactId,
          companyId,
          deletedAt: null,
        },
      });
      if (!customer) {
        throw new BadRequestException({
          code: "INVALID_CUSTOMER",
          message: "Referenced customer contact not found in your company.",
        });
      }
    }

    // 7. Validate Project belongs to company: a task hanging off another
    // tenant's project is corruption no screen would ever surface
    if (refs.projectId) {
      const project = await this.prisma.project.findFirst({
        where: { id: refs.projectId, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!project) {
        throw new BadRequestException({
          code: "INVALID_PROJECT",
          message: "Referenced project not found in your company.",
        });
      }
    }

    // 8. serviceItemId points at a product in this company's catalogue
    if (refs.serviceItemId) {
      const service = await this.prisma.product.findFirst({
        where: { id: refs.serviceItemId, companyId },
        select: { id: true },
      });
      if (!service) {
        throw new BadRequestException({
          code: "INVALID_SERVICE_ITEM",
          message: "Referenced service item not found in your company.",
        });
      }
    }
  }
}
