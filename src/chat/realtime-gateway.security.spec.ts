import { RealtimeGatewayService } from "./realtime-gateway.service.js";

/**
 * WebSocket security: typing events must only reach conversation participants,
 * and a conversation from another tenant must be ignored.
 */
describe("RealtimeGatewayService typing membership", () => {
  function makeService(prisma: any) {
    const httpAdapterHost: any = { httpAdapter: { getHttpServer: () => null } };
    const jwtService: any = {};
    return new RealtimeGatewayService(httpAdapterHost, jwtService, prisma);
  }

  const client = { socket: { destroyed: false } as any, userId: "u1", companyId: "c1", buffer: Buffer.alloc(0) };

  it("ignores typing for a conversation that is not in the client's company", async () => {
    const prisma: any = {
      chatConversation: { findFirst: jest.fn().mockResolvedValue(null) },
      chatParticipant: { findMany: jest.fn() },
    };
    const svc = makeService(prisma);
    const emit = jest.spyOn(svc, "emitToUsers").mockImplementation(() => undefined);
    await (svc as any).handleTyping(client, "conv-x");
    expect(prisma.chatParticipant.findMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not broadcast typing when the sender is not a participant", async () => {
    const prisma: any = {
      chatConversation: { findFirst: jest.fn().mockResolvedValue({ id: "conv-1" }) },
      chatParticipant: { findMany: jest.fn().mockResolvedValue([{ userId: "u2" }]) },
    };
    const svc = makeService(prisma);
    const emit = jest.spyOn(svc, "emitToUsers").mockImplementation(() => undefined);
    await (svc as any).handleTyping(client, "conv-1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("broadcasts typing only to conversation participants when sender is a member", async () => {
    const prisma: any = {
      chatConversation: { findFirst: jest.fn().mockResolvedValue({ id: "conv-1" }) },
      chatParticipant: {
        findMany: jest.fn().mockResolvedValue([{ userId: "u1" }, { userId: "u2" }]),
      },
    };
    const svc = makeService(prisma);
    const emit = jest.spyOn(svc, "emitToUsers").mockImplementation(() => undefined);
    await (svc as any).handleTyping(client, "conv-1");
    expect(emit).toHaveBeenCalledTimes(1);
    const [companyId, userIds, event] = emit.mock.calls[0];
    expect(companyId).toBe("c1");
    expect(userIds).toEqual(["u1", "u2"]);
    expect(event).toBe("chat:typing");
  });
});