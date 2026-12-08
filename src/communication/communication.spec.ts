import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ChatService } from "../chat/chat.service.js";
import { MeetingsService } from "../meetings/meetings.service.js";

describe("Communication domain services", () => {
  it("NotificationsService.markRead enforces companyId + userId ownership", async () => {
    const prisma: any = {
      appNotification: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const svc = new NotificationsService(prisma);
    await expect(svc.markRead("comp-1", "user-2", "notif-1")).rejects.toThrow(NotFoundException);
    expect(prisma.appNotification.findFirst).toHaveBeenCalledWith({
      where: { id: "notif-1", companyId: "comp-1", userId: "user-2" },
    });
  });

  it("ChatService.sendMessage blocks non-participants and readOnly non-admins", async () => {
    const prisma: any = {
      chatConversation: {
        findFirst: jest.fn().mockResolvedValue({
          id: "c1",
          companyId: "comp-1",
          readOnly: true,
          participants: [{ userId: "u1" }],
        }),
      },
    };
    const realtime: any = { emitToUsers: jest.fn(), emitToCompany: jest.fn() };
    const notifications: any = { create: jest.fn() };
    const svc = new ChatService(prisma, realtime, notifications);

    await expect(
      svc.sendMessage("comp-1", "outsider", "EMPLOYEE", "c1", { body: "hi" }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      svc.sendMessage("comp-1", "u1", "EMPLOYEE", "c1", { body: "hi" }),
    ).rejects.toThrow(ForbiddenException);
  });

  it("MeetingsService.update blocks non-organizer EMPLOYEE from modifying meeting", async () => {
    const prisma: any = {
      meeting: {
        findFirst: jest.fn().mockResolvedValue({
          id: "m1",
          companyId: "comp-1",
          organizerId: "u1",
          status: "scheduled",
        }),
      },
    };
    const audit: any = { log: jest.fn() };
    const notifications: any = { create: jest.fn() };
    const svc = new MeetingsService(prisma, audit, notifications);

    await expect(
      svc.update("comp-1", "u2", "EMPLOYEE", "m1", { title: "Hijacked" }),
    ).rejects.toThrow(ForbiddenException);
  });
});
