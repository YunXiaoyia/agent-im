import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import {
  AgentInvocationOrigin,
  ClientToServerEvents,
  CoordinatorRunV2DTO,
  HumanGateV2DTO,
  InterServerEvents,
  RunLogV2DTO,
  RunMessageV2DTO,
  ServerToClientEvents,
  SocketData,
} from '@agent-im/shared';
import { getConfig } from '../config';
import { createAuditLog } from '../services/audit-log';
import { cancelInvocation, getInvocation, sendUserMessage } from '../services/agent-dispatcher';
import { cancelCollaborationRun, createCollaborationRun } from '../services/collaboration-service';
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

export function emitCoordinatorV2Update(run: CoordinatorRunV2DTO, changed: Array<'run' | 'document' | 'task' | 'gate' | 'backend' | 'provider' | 'report'>): void {
  ioEmitter?.to(`coordinator-v2:${run.id}`).emit('coordinator-v2:update', { run, changed });
}

export function emitCoordinatorV2Message(runId: string, message: RunMessageV2DTO): void {
  ioEmitter?.to(`coordinator-v2:${runId}`).emit('coordinator-v2:message', { runId, message });
}

export function emitCoordinatorV2Log(runId: string, log: RunLogV2DTO): void {
  ioEmitter?.to(`coordinator-v2:${runId}`).emit('coordinator-v2:log', { runId, log });
}

export function emitCoordinatorV2Gate(runId: string, gate: HumanGateV2DTO): void {
  ioEmitter?.to(`coordinator-v2:${runId}`).emit('coordinator-v2:gate', { runId, gate });
}

export function verifySocketToken(token?: string): { userId: string; username: string; type: string } {
  if (!token) {
    throw new Error('Authentication error: token missing');
  }

  return jwt.verify(token, JWT_SECRET) as { userId: string; username: string; type: string };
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

  socket.onClientEvent('message:send', async ({ threadId, content, mentions, clientRequestId }) => {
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

      const result = await sendUserMessage({
        threadId,
        senderId: userId,
        content,
        explicitMentions: mentions || [],
        requestKey: clientRequestId || null,
        origin: AgentInvocationOrigin.WS,
      });

      if (result.created) {
        io.to(`thread:${threadId}`).emit('message:new', result.message);
      }

      await createAuditLog({
        actorId: userId,
        action: 'ws.message.send',
        targetType: 'THREAD',
        targetId: threadId,
        threadId,
        metadata: {
          messageId: result.message.id,
          mentionCount: result.parsedMentions.length,
          invocationIds: result.dispatch.invocationIds,
          requestKey: result.requestKey,
        },
      });

      if (result.dispatch.skippedAgents.length > 0) {
        await createAuditLog({
          actorId: userId,
          action: 'ws.message.mention.dispatch',
          targetType: 'THREAD',
          targetId: threadId,
          threadId,
          success: false,
          metadata: { skippedAgents: result.dispatch.skippedAgents },
        });
      }
    } catch (err: any) {
      console.error('[WS] message:send error', err);
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onClientEvent('invocation:cancel', async ({ invocationId }) => {
    try {
      const invocation = await getInvocation(invocationId);
      if (!invocation) {
        socket.emitToClient('error', { code: 'INVOCATION_NOT_FOUND', message: 'Invocation not found' });
        return;
      }

      const access = await assertThreadMember(invocation.threadId, userId);
      if (!access.ok) {
        socket.emitToClient('error', {
          code: access.statusCode === 404 ? 'THREAD_NOT_FOUND' : 'FORBIDDEN',
          message: access.error,
        });
        return;
      }

      const result = await cancelInvocation(invocationId, userId);
      if (!result.ok) {
        socket.emitToClient('error', {
          code: result.statusCode === 404 ? 'INVOCATION_NOT_FOUND' : 'INTERNAL_ERROR',
          message: result.error,
        });
        return;
      }

      await createAuditLog({
        actorId: userId,
        action: 'ws.invocation.cancel',
        targetType: 'INVOCATION',
        targetId: invocationId,
        threadId: invocation.threadId,
        metadata: { state: result.invocation?.state || null },
      });
    } catch (err: any) {
      console.error('[WS] invocation:cancel error', err);
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onClientEvent('collaboration:start', async (payload) => {
    try {
      const access = await assertThreadMember(payload.threadId, userId);
      if (!access.ok) {
        socket.emitToClient('error', {
          code: access.statusCode === 404 ? 'THREAD_NOT_FOUND' : 'FORBIDDEN',
          message: access.error,
        });
        return;
      }

      const result = await createCollaborationRun({
        threadId: payload.threadId,
        initiatorId: userId,
        targets: payload.targets || [],
        question: payload.question,
        callbackTo: payload.callbackTo,
        context: payload.context,
        triggerType: payload.triggerType as any,
        searchEvidenceRefs: payload.searchEvidenceRefs || [],
        overrideReason: payload.overrideReason,
        idempotencyKey: payload.idempotencyKey,
        timeoutMs: payload.timeoutMs,
        taskMetadata: payload.taskMetadata,
        loopPolicy: payload.loopPolicy,
      });

      socket.emitToClient('collaboration:update', { collaboration: result.collaboration });
    } catch (err: any) {
      socket.emitToClient('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
    }
  });

  socket.onClientEvent('collaboration:cancel', async ({ collaborationId }) => {
    try {
      const collaboration = await cancelCollaborationRun(collaborationId, userId);
      if (!collaboration) {
        socket.emitToClient('error', { code: 'COLLABORATION_NOT_FOUND', message: 'Collaboration not found' });
        return;
      }
      socket.emitToClient('collaboration:update', { collaboration });
    } catch (err: any) {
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
        invocationId: `typing:${userId}:${threadId}`,
        agentId: userId,
        agentName: username,
        threadId,
        active: true,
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
