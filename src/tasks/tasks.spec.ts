import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { TasksService, mapTaskToResponse } from "./tasks.service";
import { TaskValidationService } from "./tasks-validator.service";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../audit/audit.service";

describe("TasksService (Unit)", () => {
  let service: TasksService;
  let validator: TaskValidationService;
  let prisma: PrismaService;

  const mockPrisma: any = {
    departmentTask: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    crmContract: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    companyMembership: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    sprint: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    taskComment: {
      findMany: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    taskTimeLog: {
      create: jest.fn(),
    },
    taskHistory: {
      create: jest.fn(),
    },
    $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: "contract-1" }]),
    $transaction: jest.fn((callback: any) => {
      if (typeof callback === "function") {
        return callback(mockPrisma);
      }
      return Promise.all(callback);
    }),
  };

  const mockAuditService: any = {
    record: jest.fn().mockResolvedValue({ id: "audit-1" }),
    assertActiveMembership: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TasksService,
        TaskValidationService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<TasksService>(TasksService);
    validator = module.get<TaskValidationService>(TaskValidationService);
    prisma = module.get<PrismaService>(PrismaService);

    jest.clearAllMocks();
  });

  describe("mapTaskToResponse", () => {
    it("should correctly map a database task to frontend format", () => {
      const rawTask = {
        id: "task-1",
        title: "Test Task",
        description: "Test Desc",
        status: "todo",
        priority: "high",
        type: "task",
        parentId: null,
        sprintId: "sprint-1",
        assigneeId: "user-1",
        assignee: {
          id: "user-1",
          name: "Test User",
          nameAr: "مستخدم تجريبي",
          email: "user@test.com",
          avatar: "avatar.png",
        },
        reporterId: "reporter-1",
        department: "tech",
        estimatedHours: 5,
        delayReason: null,
        sequenceOrder: 1,
        claimedAt: null,
        claimedBy: null,
        contractId: "contract-1",
        dealId: "deal-1",
        contactId: "contact-1",
        serviceItemId: "srv-1",
        tags: ["dev", "frontend"],
        dueDate: new Date("2026-12-01T00:00:00.000Z"),
        startDate: new Date("2026-11-20T00:00:00.000Z"),
        completedAt: null,
        commentsCount: 2,
        attachments: [{ id: "att-1" }],
        timeLogs: [
          {
            id: "tl-1",
            userId: "user-1",
            hours: 2,
            minutes: 30,
            description: "Work",
            date: new Date("2026-11-20T10:00:00.000Z"),
          },
        ],
        history: [
          {
            id: "h-1",
            action: "created",
            field: "status",
            oldValue: null,
            newValue: "todo",
            userId: "user-1",
            userName: "Test User",
            timestamp: new Date("2026-11-20T09:00:00.000Z"),
          },
        ],
        createdAt: new Date("2026-11-20T09:00:00.000Z"),
        updatedAt: new Date("2026-11-20T09:00:00.000Z"),
      };

      const res = mapTaskToResponse(rawTask);

      expect(res.id).toBe("task-1");
      expect(res.title).toBe("Test Task");
      expect(res.assignee?.name).toBe("Test User");
      expect(res.attachments).toEqual(["/api/tasks/attachments/att-1/download"]);
      expect(res.timeLogs).toHaveLength(1);
      expect(res.history).toHaveLength(1);
      expect(res.commentsCount).toBe(2);
    });
  });

  describe("TaskValidationService", () => {
    it("should reject an assignee that does not belong to the company", async () => {
      mockPrisma.companyMembership.findFirst.mockResolvedValue(null);

      await expect(
        validator.validateTaskReferences("comp-1", { assigneeId: "foreign-user" })
      ).rejects.toThrow(BadRequestException);
    });

    it("should accept an assignee that belongs to the company", async () => {
      mockPrisma.companyMembership.findFirst.mockResolvedValue({
        id: "mem-1",
        userId: "user-1",
        companyId: "comp-1",
        status: "ACTIVE",
      });

      await expect(
        validator.validateTaskReferences("comp-1", { assigneeId: "user-1" })
      ).resolves.toBeUndefined();
    });

    it("should reject a parent task that does not belong to the company", async () => {
      mockPrisma.departmentTask.findFirst.mockResolvedValue(null);

      await expect(
        validator.validateTaskReferences("comp-1", { parentId: "foreign-parent" })
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("TasksService.create", () => {
    it("should create a task with history entry when references are valid", async () => {
      mockPrisma.companyMembership.findFirst.mockResolvedValue({
        id: "mem-1",
        userId: "user-1",
        companyId: "comp-1",
        status: "ACTIVE",
      });

      mockPrisma.departmentTask.create.mockResolvedValue({
        id: "task-100",
        companyId: "comp-1",
        title: "New Task",
        description: "Desc",
        status: "todo",
        priority: "medium",
        type: "task",
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await service.create("comp-1", "user-1", {
        title: "New Task",
        description: "Desc",
        assigneeId: "user-1",
      });

      expect(res.id).toBe("task-100");
      expect(res.title).toBe("New Task");
      expect(mockPrisma.departmentTask.create).toHaveBeenCalled();
    });
  });

  describe("TasksService.convertContractToTasks", () => {
    it("should throw NotFoundException if contract does not exist", async () => {
      mockPrisma.crmContract.findFirst.mockResolvedValue(null);

      await expect(
        service.convertContractToTasks("comp-1", "user-1", { contractId: "missing" })
      ).rejects.toThrow(NotFoundException);
    });

    it("should skip already-converted services idempotently", async () => {
      mockPrisma.crmContract.findFirst.mockResolvedValue({
        id: "contract-1",
        companyId: "comp-1",
        form: {
          services: [
            {
              id: "srv-1",
              name: "Service 1",
              isConverted: true,
              convertedTaskId: "task-prev",
            },
          ],
        },
      });

      const res = (await service.convertContractToTasks("comp-1", "user-1", {
        contractId: "contract-1",
      })) as any;

      expect(res.alreadyConverted).toBe(true);
      expect(res.tasks).toHaveLength(0);
    });
  });
});
