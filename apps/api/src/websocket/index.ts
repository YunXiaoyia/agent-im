import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData, UserStatus } from '@agent-im/shared';
import type { MessageDTO } from '@agent-im/shared';
import { getConfig } from '../config';
import { prisma } from '../prisma';
import { createAuditLog } from '../services/audit-log';
import { parseMentions, dispatchAgents } from '../services/agent-dispatcher';
import { registerPresenceConnection, unregisterPresenceConnection } from '../services/presence';
import { assertThreadMember } from '../services/thread-access';

type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export interface SocketServerEmitter {
  emit(event: string, payload: unknown): void;
  to(room: string): {
    emit(event: string, payload: unknown): void;
  };
}

export interface SocketConnectionAdapter {
  id: string;
  data: SocketData;
  join(room: string): void | Promise<void>;
  leave(room: string): void | Promise<void>;
  emitToClient(event: string, payload: unknown): void;
  emitToRoomExceptSelf(room: string, event: string, payload: unknown): void;
  onClientEvent(event: string, handler: (payload: any) => void | Promise<void>): void;
  onDisconnect(handler: (reason?: string) => void | Promise<void>): void;
}

const config = getConfig();
const JWT_SECRET = config.jwtSecret;

let ioInstance: SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData> | null = null;
let ioEmitter: SocketServerEmitter | null = null;

export function getSocketServer(): SocketServerEmitter | null {
  return ioEmitter;
}

export function setSocketServerForTesting(emitter: SocketServerEmitter | null): void {
  ioEmitter = emitter;
}

export function verifySocketToken(token?: string): { userId: string; username: string; type: string } {
  if (!token) {
    throw new Error('Authentication error: token missing');
  }

  return jwt.verify(token, JWT_SECRET) as { userId: string; username: string; type: string };
}

function buildMessageDto(message: {
  id: string;
  threadId: string;
  senderId: string;
  type: string;
  content: string;
  mentions: string | null;
  createdAt: Date;
  sender: {
    id: string;
    username: string;
    nickname: string | null;
    type: string;
    status: string;
    createdAt: Date;
  };
}): MessageDTO {
  return {
    id: message.id,
    threadId: message.threadId,
    senderId: message.senderId,
    sender: {
      id: message.sender.id,
      username: message.sender.username,
      nickname: message.sender.nickname,
      type: message.sender.type as any,
      status: message.sender.status as any,
      createdAt: message.sender.createdAt.toISOString(),
    },
    type: message.type as any,
    content: message.content,
    mentions: message.mentions ? JSON.parse(message.mentions) : [],
    createdAt: message.createdAt.toISOString(),
  };
}

export async function registerSocketConnection(io: SocketServerEmitter, socket: SocketConnectionAdapter): Promise<void> {
  const connectionId = socket.id;
  const userId = socket.data.userId;
  const username = socket.data.username;
  let cleanedUp = false;

  await socket.join(`user:${userId}`);
  const presenceSnapshot = await registerPresenceConnection(io, userId, connectionId);
  socket.emitToClient('presence:sync', presenceSnapshot);

  socket.onClientEvent('thread:join', async ({ threadId }) => {
    try {
      const access = await assertThreadMember(threadId, userId);
      if (!access.ok) {
        await createAuditLog({
          actorId: userId,
          action: 'ws.thread.join',
          targetType: 'THREAD',
          targetId: threadId,
          threadId,
          success: false,
          metadata: { reason: access.error },
        });
        socket.emitToClient('error', {
          code: access.statusCode === 404 ? 'THREAD_NOT_FOUND' : 'FORBIDDEN',
          message: access.error,
        });
        return;
      }

      await socket.join(`thread:${threadId}`);
      await createAuditLog({
        actorId: userId,
        action: 'ws.thread.join',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
      });
    } catch (err: any) {
      console.error('[WS] thread:join error', err);
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onClientEvent('thread:leave', async ({ threadId }) => {
    try {
      const access = await assertThreadMember(threadId, userId);
      if (!access.ok) {
        await createAuditLog({
          actorId: userId,
          action: 'ws.thread.leave',
          targetType: 'THREAD',
          targetId: threadId,
          threadId,
          success: false,
          metadata: { reason: access.error },
        });
        socket.emitToClient('error', {
          code: access.statusCode === 404 ? 'THREAD_NOT_FOUND' : 'FORBIDDEN',
          message: access.error,
        });
        return;
      }

      await socket.leave(`thread:${threadId}`);
      await createAuditLog({
        actorId: userId,
        action: 'ws.thread.leave',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
      });
    } catch (err: any) {
      console.error('[WS] thread:leave error', err);
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onClientEvent('message:send', async ({ threadId, content, mentions }) => {
    try {
      const access = await assertThreadMember(threadId, userId);
      if (!access.ok) {
        await createAuditLog({
          actorId: userId,
          action: 'ws.message.send',
          targetType: 'THREAD',
          targetId: threadId,
          threadId,
          success: false,
          metadata: { reason: access.error },
        });
        socket.emitToClient('error', {
          code: access.statusCode === 404 ? 'THREAD_NOT_FOUND' : 'FORBIDDEN',
          message: access.error,
        });
        return;
      }

      const message = await prisma.message.create({
        data: {
          threadId,
          senderId: userId,
          content,
          mentions: mentions ? JSON.stringify(mentions) : null,
        },
        include: { sender: true },
      });

      await prisma.thread.update({
        where: { id: threadId },
        data: { updatedAt: new Date() },
      });

      io.to(`thread:${threadId}`).emit('message:new', buildMessageDto(message));

      await createAuditLog({
        actorId: userId,
        action: 'ws.message.send',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
        metadata: { messageId: message.id, mentionCount: (mentions || []).length },
      });

      const allMentions = await parseMentions(content, mentions || []);
      if (allMentions.length > 0) {
        dispatchAgents({
          threadId,
          senderId: userId,
          content,
          mentions: allMentions,
        }).then(async (result) => {
          if (result.skippedAgents.length > 0) {
            await createAuditLog({
              actorId: userId,
              action: 'ws.message.mention.dispatch',
              targetType: 'THREAD',
              targetId: threadId,
              threadId,
              success: false,
              metadata: { skippedAgents: result.skippedAgents },
            });
          }
        }).catch((err: any) => {
          console.error('[WS] dispatchAgents error', err);
        });
      }
    } catch (err: any) {
      console.error('[WS] message:send error', err);
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onClientEvent('typing', async ({ threadId }) => {
    try {
      const access = await assertThreadMember(threadId, userId);
      if (!access.ok) {
        await createAuditLog({
          actorId: userId,
          action: 'ws.typing',
          targetType: 'THREAD',
          targetId: threadId,
          threadId,
          success: false,
          metadata: { reason: access.error },
        });
        socket.emitToClient('error', {
          code: access.statusCode === 404 ? 'THREAD_NOT_FOUND' : 'FORBIDDEN',
          message: access.error,
        });
        return;
      }

      socket.emitToRoomExceptSelf(`thread:${threadId}`, 'agent:typing', {
        agentId: userId,
        agentName: username,
        threadId,
      });
      await createAuditLog({
        actorId: userId,
        action: 'ws.typing',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
      });
    } catch (err: any) {
      console.error('[WS] typing error', err);
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onDisconnect(async (reason) => {
    if (cleanedUp) {
      return;
    }

    cleanedUp = true;
    await unregisterPresenceConnection(io, userId, connectionId);
  });
}

function adaptSocket(socket: TypedSocket): SocketConnectionAdapter {
  return {
    id: socket.id,
    data: socket.data,
    join(room: string) {
      socket.join(room);
    },
    leave(room: string) {
      socket.leave(room);
    },
    emitToClient(event: string, payload: unknown) {
      socket.emit(event as any, payload as any);
    },
    emitToRoomExceptSelf(room: string, event: string, payload: unknown) {
      socket.to(room).emit(event as any, payload as any);
    },
    onClientEvent(event: string, handler: (payload: any) => void | Promise<void>) {
      socket.on(event as any, handler as any);
    },
    onDisconnect(handler: (reason?: string) => void | Promise<void>) {
      socket.on('disconnect', handler as any);
    },
  };
}

export function createSocketServer(httpServer: HttpServer): SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData> {
  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(httpServer, {
    cors: {
      origin: config.isTest ? true : config.corsAllowlist,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance = io;
  ioEmitter = io;

  io.use(async (socket: TypedSocket, next) => {
    try {
      const decoded = verifySocketToken(socket.handshake.auth?.token as string | undefined);
      socket.data.userId = decoded.userId;
      socket.data.username = decoded.username;
      next();
    } catch (err: any) {
      next(new Error(err.message || 'Authentication error: invalid token'));
    }
  });

  io.on('connection', async (socket: TypedSocket) => {
    await registerSocketConnection(io, adaptSocket(socket));
  });

  return io;
}

export async function closeSocketServer(): Promise<void> {
  if (ioInstance) {
    await new Promise<void>((resolve) => {
      ioInstance!.close(() => resolve());
    });
    ioInstance = null;
  }

  ioEmitter = null;
}
