import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { loadEnv } from "../config/env.js";
import { PrismaService } from "../common/prisma.service.js";

interface WsClient {
  socket: Socket;
  userId: string;
  companyId: string;
  buffer: Buffer;
}

const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeTextFrame(payload: string): Buffer {
  const data = Buffer.from(payload, "utf8");
  const len = data.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text frame
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function encodeControlFrame(opcode: number, payload: Buffer = Buffer.alloc(0)): Buffer {
  const len = Math.min(payload.length, 125);
  const header = Buffer.from([0x80 | opcode, len]);
  return Buffer.concat([header, payload.subarray(0, len)]);
}

@Injectable()
export class RealtimeGatewayService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGatewayService.name);
  private readonly clients = new Set<WsClient>();
  private attachedServer: any = null;
  private upgradeHandler: ((req: IncomingMessage, socket: Socket, head: Buffer) => void) | null = null;

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    const httpServer = this.httpAdapterHost?.httpAdapter?.getHttpServer?.();
    if (!httpServer || typeof httpServer.on !== "function") {
      return;
    }
    this.attachedServer = httpServer;
    this.upgradeHandler = (req: IncomingMessage, socket: Socket, head: Buffer) => {
      void this.handleUpgrade(req, socket, head);
    };
    httpServer.on("upgrade", this.upgradeHandler);
  }

  onModuleDestroy(): void {
    if (this.attachedServer && this.upgradeHandler) {
      this.attachedServer.off("upgrade", this.upgradeHandler);
    }
    for (const client of this.clients) {
      try {
        client.socket.destroy();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }

  private async handleUpgrade(req: IncomingMessage, socket: Socket, _head: Buffer): Promise<void> {
    const urlStr = req.url ?? "/";
    const parsed = new URL(urlStr, "http://localhost");
    if (parsed.pathname !== "/api/v1/ws") {
      return;
    }

    const wsKey = req.headers["sec-websocket-key"];
    if (typeof wsKey !== "string" || !wsKey) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }

    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === "string" && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : undefined;
    const token = parsed.searchParams.get("token") || bearerToken;
    if (!token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    let payload: { userId?: string; companyId?: string };
    try {
      const env = loadEnv();
      payload = await this.jwtService.verifyAsync(token, { secret: env.JWT_SECRET });
    } catch {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    if (!payload.userId || !payload.companyId) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }

    // Re-check the authenticated user's CURRENT status and company membership in
    // the database at upgrade time (the JWT may outlive a deletion/suspension).
    try {
      const [user, membership] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: payload.userId },
          select: { id: true, deletedAt: true },
        }),
        this.prisma.companyMembership.findUnique({
          where: { userId: payload.userId },
          select: { status: true, companyId: true },
        }),
      ]);
      if (!user || user.deletedAt) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      if (
        !membership ||
        membership.status !== "ACTIVE" ||
        membership.companyId !== payload.companyId
      ) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
    } catch (err) {
      this.logger.warn(
        `WS upgrade DB check failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    const acceptKey = createHash("sha1")
      .update(wsKey + WS_MAGIC)
      .digest("base64");

    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${acceptKey}`,
        "",
        "",
      ].join("\r\n"),
    );

    const client: WsClient = {
      socket,
      userId: payload.userId,
      companyId: payload.companyId,
      buffer: Buffer.alloc(0),
    };
    this.clients.add(client);

    socket.on("data", (chunk: Buffer) => this.handleData(client, chunk));
    socket.on("close", () => this.clients.delete(client));
    socket.on("error", () => {
      this.clients.delete(client);
      socket.destroy();
    });

    this.sendToClient(client, "ws:connected", {
      userId: client.userId,
      companyId: client.companyId,
    });
  }

  private handleData(client: WsClient, chunk: Buffer): void {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    while (client.buffer.length >= 2) {
      const firstByte = client.buffer[0];
      const secondByte = client.buffer[1];
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (client.buffer.length < 4) return;
        payloadLen = client.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (client.buffer.length < 10) return;
        payloadLen = Number(client.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (client.buffer.length < offset + maskLen + payloadLen) return;

      const mask = masked ? client.buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;
      const rawPayload = Buffer.from(client.buffer.subarray(offset, offset + payloadLen));
      client.buffer = client.buffer.subarray(offset + payloadLen);

      if (mask) {
        for (let i = 0; i < rawPayload.length; i++) {
          rawPayload[i] ^= mask[i % 4];
        }
      }

      if (opcode === 0x08) {
        client.socket.end(encodeControlFrame(0x08));
        this.clients.delete(client);
        return;
      }
      if (opcode === 0x09) {
        client.socket.write(encodeControlFrame(0x0a, rawPayload));
        continue;
      }
      if (opcode === 0x01) {
        try {
          const msg = JSON.parse(rawPayload.toString("utf8")) as { event?: string; data?: any };
          if (msg.event === "chat:typing" && msg.data?.conversationId) {
            void this.handleTyping(client, String(msg.data.conversationId));
          }
        } catch {
          // Ignore malformed client JSON
        }
      }
    }
  }

  private async handleTyping(client: WsClient, conversationId: string): Promise<void> {
    try {
      const conversation = await this.prisma.chatConversation.findFirst({
        where: { id: conversationId, companyId: client.companyId },
        select: { id: true },
      });
      if (!conversation) return;
      const participants = await this.prisma.chatParticipant.findMany({
        where: { conversationId },
        select: { userId: true },
      });
      const memberIds = participants.map((p) => p.userId);
      if (!memberIds.includes(client.userId)) return;
      this.emitToUsers(client.companyId, memberIds, "chat:typing", {
        conversationId,
        userId: client.userId,
      });
    } catch (err) {
      this.logger.debug(
        `typing check failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private sendToClient(client: WsClient, event: string, data: unknown): void {
    if (client.socket.destroyed) {
      this.clients.delete(client);
      return;
    }
    try {
      client.socket.write(encodeTextFrame(JSON.stringify({ event, data })));
    } catch (err) {
      this.logger.debug(`Failed WS write: ${err instanceof Error ? err.message : String(err)}`);
      this.clients.delete(client);
    }
  }

  emitToUsers(companyId: string, userIds: string[], event: string, data: unknown): void {
    const allowed = new Set(userIds);
    for (const client of this.clients) {
      if (client.companyId === companyId && allowed.has(client.userId)) {
        this.sendToClient(client, event, data);
      }
    }
  }

  emitToCompany(companyId: string, event: string, data: unknown): void {
    for (const client of this.clients) {
      if (client.companyId === companyId) {
        this.sendToClient(client, event, data);
      }
    }
  }
}
