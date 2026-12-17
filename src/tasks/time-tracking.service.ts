import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { dayBound } from "../common/date-bounds.js";

export interface TimeRangeQuery {
  from?: string;
  to?: string;
  projectId?: string;
  taskId?: string;
  userId?: string;
}

/**
 * Time tracking: a manual log (hours + minutes) or a running timer that becomes
 * a log when it stops. Every log carries the task, its project and the employee
 * behind the user, so task, project and person totals come from one table.
 */
@Injectable()
export class TimeTrackingService {
  constructor(private readonly prisma: PrismaService) {}

  private async employeeFor(companyId: string, userId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { companyId, userId, deletedAt: null },
      select: { id: true },
    });
    return employee?.id ?? null;
  }

  private async taskOf(companyId: string, taskId: string) {
    // the company always comes from the caller's membership, never from the body
    if (!taskId || typeof taskId !== "string" || taskId.trim().length === 0) {
      throw new BadRequestException("taskId is required: send the task's id in the JSON body");
    }
    const task = await this.prisma.departmentTask.findFirst({
      where: { id: taskId.trim(), companyId, deletedAt: null },
      select: { id: true, title: true, projectId: true },
    });
    if (!task) {
      throw new NotFoundException(
        `Task ${taskId} not found in company ${companyId} (a task of another company answers the same way)`,
      );
    }
    return task;
  }

  private split(minutes: number) {
    const safe = Math.max(0, Math.round(minutes));
    return { hours: Math.floor(safe / 60), minutes: safe % 60, totalMinutes: safe };
  }

  private range(query: TimeRangeQuery) {
    // "to=2026-12-17" means the end of the 17th, not its first millisecond:
    // the page asks for "up to today", so today's sessions have to be inside
    const where: any = {};
    const from = dayBound(query.from, "start");
    const to = dayBound(query.to, "end");
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = from;
      if (to) where.date.lte = to;
    }
    return where;
  }

  async start(
    companyId: string,
    userId: string,
    input: { taskId: string; description?: string; stopPrevious?: boolean },
  ) {
    const task = await this.taskOf(companyId, input.taskId);
    const running = await this.prisma.taskTimeLog.findFirst({
      where: { companyId, userId, isRunning: true },
    });
    if (running) {
      if (!input.stopPrevious) {
        throw new ConflictException(
          `A timer is already running on task ${running.taskId} (since ${running.startedAt?.toISOString()}); stop it first or send stopPrevious`,
        );
      }
      await this.stop(companyId, userId, { id: running.id });
    }
    const employeeId = await this.employeeFor(companyId, userId);
    const now = new Date();
    return this.prisma.taskTimeLog.create({
      data: {
        companyId,
        taskId: task.id,
        projectId: task.projectId ?? null,
        userId,
        employeeId,
        description: input.description ?? "",
        date: now,
        startedAt: now,
        isRunning: true,
        source: "timer",
        hours: 0,
        minutes: 0,
      },
    });
  }

  async stop(companyId: string, userId: string, input: { id?: string } = {}) {
    const running = await this.prisma.taskTimeLog.findFirst({
      where: { companyId, userId, isRunning: true, ...(input.id ? { id: input.id } : {}) },
    });
    if (!running) throw new NotFoundException("No timer is running");
    const endedAt = new Date();
    const startedAt = running.startedAt ?? running.createdAt;
    const elapsed = this.split((endedAt.getTime() - startedAt.getTime()) / 60000);
    const stopped = await this.prisma.taskTimeLog.update({
      where: { id: running.id },
      data: {
        endedAt,
        isRunning: false,
        hours: elapsed.hours,
        minutes: elapsed.minutes,
      },
    });
    await this.prisma.taskHistory.create({
      data: {
        companyId,
        taskId: running.taskId,
        action: "time_logged",
        field: "timeLogs",
        newValue: `${elapsed.hours}h ${elapsed.minutes}m`,
        userId,
      },
    });
    return { ...stopped, totalMinutes: elapsed.totalMinutes };
  }

  async running(companyId: string, userId: string) {
    const log = await this.prisma.taskTimeLog.findFirst({
      where: { companyId, userId, isRunning: true },
      include: { task: { select: { id: true, title: true, projectId: true } } },
    });
    if (!log) return null;
    const startedAt = log.startedAt ?? log.createdAt;
    return { ...log, elapsedMinutes: Math.max(0, Math.round((Date.now() - startedAt.getTime()) / 60000)) };
  }

  async logs(companyId: string, query: TimeRangeQuery & { limit?: number }) {
    const where: any = { companyId, ...this.range(query) };
    if (query.projectId) where.projectId = query.projectId;
    if (query.taskId) where.taskId = query.taskId;
    if (query.userId) where.userId = query.userId;
    const records = await this.prisma.taskTimeLog.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: Math.min(query.limit ?? 200, 500),
      include: {
        task: { select: { id: true, title: true, projectId: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    return records.map((log) => ({
      ...log,
      totalMinutes: (log.hours ?? 0) * 60 + (log.minutes ?? 0),
    }));
  }

  /** Totals per task, per project and per employee, from the same logs. */
  async summary(companyId: string, query: TimeRangeQuery) {
    const where: any = { companyId, ...this.range(query) };
    if (query.projectId) where.projectId = query.projectId;
    if (query.taskId) where.taskId = query.taskId;
    if (query.userId) where.userId = query.userId;

    const logs = await this.prisma.taskTimeLog.findMany({
      where,
      select: {
        id: true,
        taskId: true,
        projectId: true,
        userId: true,
        employeeId: true,
        hours: true,
        minutes: true,
        isRunning: true,
      },
    });
    const taskIds = [...new Set(logs.map((l) => l.taskId))];
    const projectIds = [...new Set(logs.map((l) => l.projectId).filter((id): id is string => !!id))];
    const userIds = [...new Set(logs.map((l) => l.userId))];
    const [tasks, projects, users] = await Promise.all([
      this.prisma.departmentTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, title: true, status: true, projectId: true } }),
      this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true, status: true } }),
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }),
    ]);
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    const projectById = new Map(projects.map((p) => [p.id, p]));
    const userById = new Map(users.map((u) => [u.id, u]));

    const byTask = new Map<string, { taskId: string; taskTitle: string; taskStatus: string | null; projectId: string | null; projectName: string | null; totalMinutes: number; entries: number; running: number }>();
    const byProject = new Map<string, { projectId: string | null; projectName: string | null; totalMinutes: number; entries: number; tasks: Set<string> }>();
    const byEmployee = new Map<string, { userId: string; userName: string; employeeId: string | null; totalMinutes: number; entries: number }>();
    let totalMinutes = 0;

    for (const log of logs) {
      const minutes = (log.hours ?? 0) * 60 + (log.minutes ?? 0);
      totalMinutes += minutes;
      const task = taskById.get(log.taskId);
      const projectId = log.projectId ?? task?.projectId ?? null;
      const projectName = projectId ? projectById.get(projectId)?.name ?? null : null;

      const taskRow = byTask.get(log.taskId) ?? {
        taskId: log.taskId,
        taskTitle: task?.title ?? "",
        taskStatus: task?.status ?? null,
        projectId,
        projectName,
        totalMinutes: 0,
        entries: 0,
        running: 0,
      };
      taskRow.totalMinutes += minutes;
      taskRow.entries += 1;
      if (log.isRunning) taskRow.running += 1;
      byTask.set(log.taskId, taskRow);

      const projectKey = projectId ?? "none";
      const projectRow = byProject.get(projectKey) ?? { projectId, projectName, totalMinutes: 0, entries: 0, tasks: new Set<string>() };
      projectRow.totalMinutes += minutes;
      projectRow.entries += 1;
      projectRow.tasks.add(log.taskId);
      byProject.set(projectKey, projectRow);

      const userRow = byEmployee.get(log.userId) ?? {
        userId: log.userId,
        userName: userById.get(log.userId)?.name ?? userById.get(log.userId)?.email ?? "",
        employeeId: log.employeeId ?? null,
        totalMinutes: 0,
        entries: 0,
      };
      userRow.totalMinutes += minutes;
      userRow.entries += 1;
      byEmployee.set(log.userId, userRow);
    }

    const withHours = (row: { totalMinutes: number }) => ({ ...row, hours: Math.round((row.totalMinutes / 60) * 100) / 100 });
    return {
      from: query.from ?? null,
      to: query.to ?? null,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      entries: logs.length,
      byTask: [...byTask.values()].map(withHours).sort((a, b) => b.totalMinutes - a.totalMinutes),
      byProject: [...byProject.values()].map((row) => ({ ...withHours(row), tasks: row.tasks.size })).sort((a, b) => b.totalMinutes - a.totalMinutes),
      byEmployee: [...byEmployee.values()].map(withHours).sort((a, b) => b.totalMinutes - a.totalMinutes),
    };
  }

  async remove(companyId: string, userId: string, id: string, isManager: boolean) {
    const log = await this.prisma.taskTimeLog.findFirst({ where: { id, companyId } });
    if (!log) throw new NotFoundException("Time log not found");
    if (log.userId !== userId && !isManager) {
      throw new BadRequestException("Only the person who logged the time can delete it");
    }
    if (log.isRunning) throw new BadRequestException("Stop the running timer before deleting it");
    await this.prisma.taskTimeLog.delete({ where: { id } });
    return { removed: true };
  }

  /** The task screen's own total: hours logged against one task. */
  async taskTotals(companyId: string, taskId: string) {
    const task = await this.taskOf(companyId, taskId);
    const logs = await this.prisma.taskTimeLog.findMany({
      where: { companyId, taskId },
      select: { hours: true, minutes: true, userId: true, isRunning: true, startedAt: true },
    });
    const totalMinutes = logs.reduce((sum, l) => sum + (l.hours ?? 0) * 60 + (l.minutes ?? 0), 0);
    const running = logs.find((l) => l.isRunning);
    return {
      taskId: task.id,
      taskTitle: task.title,
      projectId: task.projectId ?? null,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 100) / 100,
      entries: logs.length,
      people: new Set(logs.map((l) => l.userId)).size,
      runningSince: running?.startedAt ?? null,
    };
  }
}
