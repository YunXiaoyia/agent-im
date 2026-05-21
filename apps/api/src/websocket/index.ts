import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData } from '@agent-im/shared';
import type { MessageDTO } from '@agent-im/shared';
import { parseMentions, dispatchAgents } from '../services/agent-dispatcher';

type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';

let ioInstance: SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData> | null = null;

export function getSocketServer(): SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData> | null {
  return ioInstance;
}

export function createSocketServer(httpServer: HttpServer): SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData> {
  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(httpServer, {
    cors: { origin: true, credentials: true },
    transports: ['websocket', 'polling'],
  });
  ioInstance = io;

  io.use(async (socket: TypedSocket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        return next(new Error('Authentication error: token missing'));
      }
      const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; username: string; type: string };
      socket.data.userId = decoded.userId;
      socket.data.username = decoded.username;
      next();
    } catch (err) {
      next(new Error('Authentication error: invalid token'));
    }
  });

  io.on('connection', async (socket: TypedSocket) => {
    const userId = socket.data.userId;
    const username = socket.data.username;

    // Mark user ONLINE
    await prisma.user.update({
      where: { id: userId },
      data: { status: 'ONLINE' },
    });

    // Broadcast user:status to all clients
    io.emit('user:status', { userId, status: 'ONLINE' as any });

    // Join personal room for targeted events
    socket.join(`user:${userId}`);

    socket.on('thread:join', async ({ threadId }) => {
      try {
        const thread = await prisma.thread.findUnique({
          where: { id: threadId },
          include: { members: true },
        });
        if (!thread) {
          socket.emit('error', { code: 'THREAD_NOT_FOUND', message: 'Thread not found' });
          return;
        }
        const isMember = thread.members.some((m) => m.userId === userId);
        if (!isMember) {
          socket.emit('error', { code: 'FORBIDDEN', message: 'Not a member of this thread' });
          return;
        }
        socket.join(`thread:${threadId}`);
      } catch (err: any) {
        console.error('[WS] thread:join error', err);
        socket.emit('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
      }
    });

    socket.on('thread:leave', ({ threadId }) => {
      socket.leave(`thread:${threadId}`);
    });

    socket.on('message:send', async ({ threadId, content, mentions }) => {
      try {
        const thread = await prisma.thread.findUnique({
          where: { id: threadId },
          include: { members: true },
        });
        if (!thread) {
          socket.emit('error', { code: 'THREAD_NOT_FOUND', message: 'Thread not found' });
          return;
        }
        const isMember = thread.members.some((m) => m.userId === userId);
        if (!isMember) {
          socket.emit('error', { code: 'FORBIDDEN', message: 'Not a member of this thread' });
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

        const messageDto: MessageDTO = {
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
          mentions: mentions || [],
          createdAt: message.createdAt.toISOString(),
        };

        io.to(`thread:${threadId}`).emit('message:new', messageDto);

        // Parse mentions and dispatch agents (fire-and-forget to not block WS response)
        const allMentions = await parseMentions(content, mentions || []);
        if (allMentions.length > 0) {
          dispatchAgents({
            threadId,
            senderId: userId,
            content,
            mentions: allMentions,
          }).catch((err: any) => {
            console.error('[WS] dispatchAgents error', err);
          });
        }
      } catch (err: any) {
        console.error('[WS] message:send error', err);
        socket.emit('error', { code: 'INTERNAL_ERROR', message: err.message || 'Internal error' });
      }
    });

    socket.on('typing', ({ threadId }) => {
      socket.to(`thread:${threadId}`).emit('agent:typing', {
        agentId: userId,
        agentName: username,
        threadId,
      });
    });

    socket.on('disconnect', async () => {
      await prisma.user.update({
        where: { id: userId },
        data: { status: 'OFFLINE' },
      });
      io.emit('user:status', { userId, status: 'OFFLINE' as any });
    });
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
}
